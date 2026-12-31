# 架构

代码结构、数据模型和权限模型。想动代码的话,配合 [开发文档](development.md) 看。

## 总体

```
┌─────────────────────────────────────────────┐
│  前端 (Longbridge Native Shell + TSX)       │
│  浏览器 / 桌面端 / 移动端                   │
│  共享视图、状态、路由和接口调用             │
└──────────────────┬──────────────────────────┘
                   │ REST + 会话 Cookie
┌──────────────────▼──────────────────────────┐
│  后端 (Rust + actix-web)                     │
│                                              │
│  routes/         HTTP 层                     │
│  access_control  权限判定                    │
│  domain/         领域类型与校验              │
│  file_storage/   附件                        │
│  label_printing/ 打印机协议                  │
└─────┬────────────────────────┬───────────────┘
      │ sqlx                   │
┌─────▼──────┐        ┌────────▼────────┐
│ PostgreSQL │        │      Redis      │
│ 业务数据    │        │      会话       │
└────────────┘        └─────────────────┘
```

## 数据模型

### 两层库存

这是整个系统最核心的建模决定:

```
Asset(资产)                  一类东西的定义
  ├─ 名称、分类、计量单位
  ├─ 自定义参数值(焦距、波长……)
  └─ tracking_mode: quantity | serialized
        │
        └── InventoryItem(库存实物)  实际存在的东西
              ├─ 位置、状态
              ├─ quantity 模式:数量 + 批次号
              └─ serialized 模式:序列号,一物一条
```

`tracking_mode` 在资产上定死,库存条目必须跟它一致——这一条是靠把 `tracking_mode` 放进外键里保证的,应用层写错也插不进去。两种模式的操作语义完全不同:数量模式支持拆分/合并,序列号模式则要求每条记录唯一对应一个实物。

### 实验室隔离

几乎每张业务表都有 `laboratory_id`,并且有跨表一致性约束——比如库存条目的 `laboratory_id` 必须跟它所属资产的一致,位置也必须属于同一个实验室。这些约束落在数据库上,而不只是在应用层判断:

```sql
-- 库存条目上的位置不可能是别的实验室的位置:外键带上了 laboratory_id
FOREIGN KEY (location_id, laboratory_id)
    REFERENCES locations (location_id, laboratory_id),
-- 同理,它的资产必须同实验室,而且记账方式必须一致
FOREIGN KEY (asset_id, laboratory_id, tracking_mode)
    REFERENCES assets (asset_id, laboratory_id, tracking_mode)
    ON DELETE CASCADE
```

计量单位、资产分类、位置也都是按实验室隔离的。新建的实验室是一张白纸,要自己建这些基础数据。

### 树形结构

位置和资产分类都用 PostgreSQL 的 `ltree` 存路径,配合 GiST 索引,查子树时不用递归:

```sql
SELECT * FROM locations WHERE path <@ 'building4.room113';
```

### 自定义参数

```
AssetParameterType(参数定义)      焦距、波长、量程……
  ├─ data_type: number | text | enum | range | boolean | date
  ├─ unit(数值型)
  └─ options(枚举型)
        │
        ├── 绑定到 AssetCategory ── 这个分类下的资产才有这个参数
        └── AssetParameterValue ── 具体某个资产的取值
```

数值型参数带单位,检索时会做单位换算(查"焦距 > 10cm"能匹配到填了 100mm 的资产)。

### 附件

附件是两步走的,为的是让上传和挂载解耦:

```
FileUpload(临时)  ──挂载──▶  File + AttachmentAssignment(正式)
   有效期 60 分钟                  挂到某个资产或某个库存条目
```

没挂载的上传会过期清理。文件按 sha256 去重,同一个文件传两次只占一份空间。

### 联邦

```
federation_local_nodes         本实例的身份(单行表,node_id 永不改变)
federation_remote_nodes        已配对的对端 + 共享密钥 + TLS 证书指纹
federation_laboratory_trusts   实验室级授权:本地实验室 → 远端实验室
federation_request_nonces      防重放
federation_guest_links         远端用户在本地的影子账号
federation_borrow_requests     远程借用申请
```

详见 [联邦文档](federation.md)。

## 权限模型

### 角色

| 角色 | 绑定实验室 | 范围 |
| --- | --- | --- |
| `root` | 否 | 一切。唯一能管理其他系统管理员的角色 |
| `super_admin` | 否 | 跨实验室的一切,除了管理 root |
| `lab_admin` | 是 | 本实验室的一切:用户、资产、库存、打印机、联邦 |
| `user` | 是 | 本实验室的日常操作:增删改资产和库存、打标签、借用 |
| `guest` | 是 | 本实验室只读 + 提交借用申请 |

### 两条路径

权限的第一道关是路径本身:

- `/api/v1/local/*` —— `reject_non_laboratory_users` 中间件,只放行绑定了实验室的用户
- `/api/v1/admin/*` —— `reject_non_system_admins` 中间件,只放行 root 和 super_admin

系统管理员走 `/local` 会被拒(他们不属于任何实验室),实验室用户走 `/admin` 也会被拒。这样"你能操作哪个实验室"在路由层就定下来了,handler 里不用反复判断。

### 判定集中在一处

所有细粒度判断都在 `backend/src/access_control.rs` 里,handler 只调用不自己拼:

```rust
if !actor.can_write_laboratory_resource(laboratory_id) {
    return Err(Error::Forbidden(...));
}
```

前端的 `frontend/native/permissions.ts` 决定用户能看到哪些入口和操作。服务端会独立校验每次请求的权限。

### 看不见的东西返回 404

跨实验室访问别人的资源返回 **404 而不是 403**。403 等于承认"这个 id 存在但你没权限",能被用来探测别的实验室有哪些资源。

### 谁能管谁

| 操作者 | 能管理 |
| --- | --- |
| root | 所有人 |
| super_admin | 除 root 外的所有人 |
| lab_admin | 本实验室内的 lab_admin、user、guest |
| 任何人 | 自己(改自己的密码和资料) |

## 后端代码组织

```
backend/src/
  domain/           领域类型。一个文件一个类型,带 parse 校验
  routes/<资源>/
    create.rs get.rs list.rs update.rs delete.rs   handler,一个动作一个文件
    model.rs        请求/响应结构
    queries.rs      SQL
    service.rs      编排逻辑
  authentication/   登录、密码、中间件、访客注册
  access_control.rs 权限判定
  file_storage/     附件存储抽象(目前只有本地实现)
  label_printing/   光栅编码、状态解析、TCP 传输
  idempotency/      幂等键
  audit.rs          审计日志
  bootstrap.rs      启动时的迁移和 root 密码保护
  configuration.rs  配置结构
  startup.rs        路由注册和中间件装配
  telemetry.rs      结构化日志
```

### 领域类型

无效值在类型系统边界外就被挡住,而不是靠 handler 里散落的 if:

```rust
pub struct UnitCode(String);

impl UnitCode {
    pub fn parse(s: String) -> Result<UnitCode, String> {
        // 长度、字符集、非空……
    }
}
```

handler 拿到的一定是已经校验过的值,后面的代码不用再防御。

### 错误处理

每个 handler 有自己的错误枚举,实现 `ResponseError` 把变体映射到状态码:

```rust
impl ResponseError for CreateAssetError {
    fn status_code(&self) -> StatusCode {
        match self {
            ValidationError(_) => StatusCode::BAD_REQUEST,
            Forbidden(_)       => StatusCode::FORBIDDEN,
            ConflictError(_)   => StatusCode::CONFLICT,
            UnexpectedError(_) => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }
}
```

内部错误的细节只进日志,不进响应体。

## 前端代码组织

```
frontend/native/
  nsh.json           应用标识、窗口、权限与平台配置
  App.tsx            启动、认证、导航、实验室选择及页面生命周期
  routes.ts          路由、可见性、导航分组和搜索关键词
  shell.tsx          桌面侧栏、移动端底栏、命令面板与账号菜单
  types.ts           页面接口 Page 与上下文 Context
  ui.tsx             共享按钮、表单、徽标和布局组件
  theme.json         明暗主题
  api.ts             HTTP 客户端、会话处理和错误映射
  scope.ts           本地与联邦实验室的资源路径
  browser.js         Web 宿主桥接运行时配置与旧版偏好
  entry.tsx          登录、访客注册、服务端设置
  account.tsx        账号、密码、偏好和访客邀请
  dashboard.tsx      库存概览与常用入口
  stock/             资产与库存列表、详情、筛选和编辑
  management/        实验室、用户、分类、位置、单位、参数、联邦与审计
  workflows/         借用、附件、标签打印及扫码
```

### 模块注册

`routes.ts` 为路由、侧边栏、移动端入口和命令面板提供统一的页面元数据。每条路由的 `allow` 判定决定当前账号能否访问。桌面端可按 Ctrl+K 或 ⌘K 搜索。

`App.tsx` 的 `modulePage` 在权限检查后选择页面。页面通过 `Context` 获取用户和实验室范围，调用 `ctx.collection()` 构造实验室资源路径。系统管理员访问所选实验室时走 `/admin/laboratories/{id}/…`，实验室成员访问本地资源走 `/local/…`，跨实例查询走 `/federation/nodes/…`。进入管理页时切回本地实验室。

### 后端地址

服务端设置保存在 NSH 的 `Storage` 中。Web 端由 `browser.js` 读取 `config.js` 注入的 `window.__LAB_INVENTORY_CONFIG__.apiBaseUrl`，并在首次升级时迁移原浏览器中的地址、实验室选择和主题。用户保存的地址优先，其次是 Web 运行时配置和打包时的 `VITE_DEFAULT_API_BASE_URL`。均未设置时，连接页面提供默认值 `http://127.0.0.1:8000/api/v1`。

## 状态与会话

- 会话存在 Redis,Cookie 是 HttpOnly + SameSite=Lax,24 小时有效
- 密码用 Argon2id(m=15000, t=2, p=1)
- 前端用 NSH 信号更新页面和弹窗。页面在 `load()` 中获取数据，在 `render()` 中显示结果，写入后通过 `ctx.refresh()` 重新读取。页面离开时可通过 `dispose()` 释放资源。
- HTTP 客户端使用凭据模式发送请求。Android、Linux 和 Windows 在当前客户端内维护会话 Cookie。切换服务器会重新创建客户端，受保护接口返回 401 时引导重新登录。

## 测试

- **后端集成测试**(`backend/tests/api/`)是主力。每个用例起一个真实的 app 实例、建一个独立的数据库,跑完删掉。覆盖正常路径、权限被拒、跨实验室隔离
- **后端单元测试**跟在被测模块里,覆盖领域类型的校验和协议编码这类纯逻辑
- **前端逻辑与界面测试**使用 `nsh/test`，与模块放在同一目录。测试可指定设备、视口、主题、初始存储和接口响应，并检查实际发出的请求。
- **Web 端到端测试**通过 NSH 的 Web 目标在真实浏览器中运行。具体命令见[开发文档](development.md#测试)。
