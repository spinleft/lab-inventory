# 开发

本地开发环境、测试、代码约定。

## 环境准备

| 工具 | 版本 | 用途 |
| --- | --- | --- |
| Rust | 后端需要 1.85+（edition 2024），前端建议使用稳定版 | 后端及 NSH 原生扩展构建 |
| Node.js | 22+ | 前端依赖与 npm 脚本 |
| Longbridge Native Shell CLI | 0.12.0 | 运行、检查、测试与打包前端 |
| Docker | 任意近期版本 | 跑 Postgres 和 Redis |
| sqlx-cli | 0.8.x | 数据库迁移、查询缓存 |

```bash
cargo install sqlx-cli --version 0.8.6 --no-default-features --features rustls,postgres --locked
```

版本要跟 `backend/Cargo.toml` 里的 sqlx 大版本对上,否则生成的 `.sqlx` 缓存格式不兼容。

按 [Native Shell 安装说明](https://nsh.dev/docs/installation) 安装 [v0.12.0](https://github.com/longbridge/nsh/releases/tag/v0.12.0)，确认 `nsh --version` 输出对应版本。首次执行时 CLI 会按需下载平台运行时和类型检查工具。移动端的文件分享用到 `nsh-extra` 扩展，原生构建和扩展类型生成需要 Rust 工具链。各平台的构建环境见[客户端文档](clients.md)。

## 起依赖

```bash
cd backend
cp .env.example .env      # sqlx 的编译期校验要从这里读连接串
./scripts/init_db.sh      # 起 Postgres 容器、建库、跑迁移
./scripts/init_redis.sh   # 起 Redis 容器
```

`backend/.env` 不在版本库里。没有它的话,`cargo build` 会因为连不上数据库而没法做编译期的 SQL 校验;临时绕过可以用 `SQLX_OFFLINE=true`,那样读的是仓库里的 `.sqlx` 查询缓存。

Windows 上用 PowerShell 版本:`.\scripts\init_db.ps1`、`.\scripts\init_redis.ps1`。

容器已经在跑时,跳过起容器只跑迁移:

```bash
SKIP_DOCKER=true ./scripts/init_db.sh
```

## 跑起来

```bash
# 从项目根目录启动后端，监听 127.0.0.1:8000
cd backend
cargo run
```

另开一个终端，从项目根目录启动前端。

```bash
cd frontend
npm ci
npm run dev
```

浏览器打开 <http://127.0.0.1:5173>。首次使用时，在连接页面检查后端地址 `http://127.0.0.1:8000/api/v1`，点击“保存并继续”。如需调试原生桌面界面，在 `frontend/` 下运行 `npm run dev:desktop`。

默认账号是 `root`,密码是迁移脚本里种的那个(公开在源码里,见 `backend/migrations/20260430000000_initial_schema.sql`)。本地环境不强制改;生产配置会拒绝用出厂密码启动。

## 测试

```bash
# 后端。需要 Postgres 在跑:每个用例会自己建一个独立的库,跑完删掉
cd backend
cargo test

# 前端业务逻辑与界面测试
cd ../frontend
npm test

# Playwright 和 NSH 的真实浏览器测试
npx playwright install chromium
npm run test:e2e
```

端到端测试先生成 Web 包，在桌面、平板和手机视口中检查部署配置、登录、导航与扫码，再运行 NSH Web 界面测试。已安装 Chrome 时也可设置 `PLAYWRIGHT_CHANNEL=chrome`。NSH 的浏览器测试需要可用的本机 Chrome 或 Chromium。

前端业务和界面测试使用 `nsh/test`。在 `frontend/` 下可按文件或用例名称运行测试。

```bash
nsh test native/management/model.test.ts
nsh test native/management/pages.test.ts --filter 参数类型
```

业务逻辑测试直接校验输入与请求结构。界面测试用 `open()` 设置视口、存储和模拟 API，通过 `app.press()`、`app.type()` 执行操作，用 `app.requests()` 核对路径与请求体。模拟请求无需启动后端。

在 `backend/` 下可单独运行后端用例。

```bash
cargo test --test api bootstrap                 # 一个文件
cargo test --test api the_initial_root_password # 一个用例
TEST_LOG=1 cargo test --test api bootstrap      # 带日志
```

## 提交前

CI 会卡这几项,本地先跑一遍能省一轮往返:

```bash
cd backend
cargo fmt
cargo clippy --all-targets -- -D warnings
cargo test

cd ../frontend
npm run typecheck
npm test
npm run test:e2e
npm run build
```

## 数据库

### 加一个迁移

```bash
cd backend
sqlx migrate add <描述性名字>
```

会在 `migrations/` 下生成一个带时间戳的空文件。写完之后:

```bash
sqlx migrate run
```

**已经提交进仓库的迁移不要再改内容。** sqlx 记录每个迁移的校验和,改了之后所有已有数据库都会拒绝继续迁移。要改就再加一个迁移。

### 查询缓存(`.sqlx`)

`sqlx::query!` 宏在编译期连数据库校验 SQL。但 Docker 构建和 CI 的 lint 任务都没有数据库,它们读的是提交进仓库的 `backend/.sqlx/`。

**改了任何 `query!` 里的 SQL,都要重新生成:**

```bash
cd backend
cargo sqlx prepare -- --all-targets
git add .sqlx
```

忘了这一步的话,CI 的"检查 .sqlx 是否为最新"任务会失败。

### 不用宏的查询

代码里同时用了 `sqlx::query!`(编译期校验)和 `sqlx::query`(运行时)。动态拼条件的地方用后者,其余优先用前者。

## 前端依赖与生成文件

在 `frontend/` 下使用 `npm ci` 安装锁定的 JavaScript 依赖。修改依赖时一起提交 `package.json` 和 `package-lock.json`。扩展由 `native/nsh.json` 声明，实际版本记录在 `native/nsh.lock`。应用运行所需的权限也由 `nsh.json` 声明。

`native/tsconfig.json` 继承 NSH 生成的类型配置。新检出仓库后如果编辑器找不到 `nsh` 模块，先运行 `npm run typecheck` 生成 `native/.nsh/` 下的声明，生成物无需提交。

## 代码结构

```
backend/
  src/
    domain/          领域类型。每个文件一个,带 parse 校验,把无效值挡在类型系统外面
    routes/          按资源分目录,每个目录里:
                       create/get/list/update/delete.rs  各个 handler
                       model.rs                          请求/响应结构
                       queries.rs                        SQL
                       service.rs                        编排逻辑
    authentication/  登录、密码、中间件、访客注册
    access_control.rs  权限判定,集中在一处
    file_storage/    附件存储
    label_printing/  标签光栅化和打印机通信
    bootstrap.rs     启动时的迁移和 root 密码保护
    configuration.rs 配置结构
    startup.rs       路由注册和中间件装配
  migrations/        数据库迁移
  tests/api/         集成测试,按资源分文件

frontend/
  native/
    App.tsx          挂载应用、登录状态、页面分发和数据刷新
    routes.ts        路由、权限和导航元数据
    shell.tsx        桌面与移动端布局
    ui.tsx           公共组件
    api.ts           请求客户端
    stock/           资产与库存
    management/      管理和审计
    workflows/       借用、扫码、附件与打印
    *.test.ts(x)     与模块同目录的测试
```

### 加一个前端模块

1. 在 `frontend/native/` 的对应模块中先写失败测试，覆盖用户操作、权限和请求路径。
2. 在 `permissions.ts` 定义权限函数，在 `routes.ts` 登记路径、名称、图标、分组、权限与搜索关键词。
3. 实现 `types.ts` 中的 `Page` 接口。用 `ctx.api` 请求数据，实验室资源通过 `ctx.collection()` 拼接路径。使用 `ui.tsx` 的共享组件并检查明暗主题和窄屏布局。
4. 在 `App.tsx` 的 `modulePage` 或所属模块的 `index.ts` 接入页面。确认测试通过后再整理代码，运行类型检查与构建。

## 约定

- **注释解释"为什么",不解释"是什么"。** 代码说得清的事不用重复。约束、权衡、坑,才值得写下来。
- **领域类型挡住无效值。** 新的字符串/数值字段优先在 `domain/` 里建一个带 `parse` 的类型,而不是到处传裸 `String`。
- **权限判定集中在 `access_control.rs`。** handler 里只调用,不自己拼条件。
- **测试跟着行为走。** 加一个接口就在 `tests/api/` 里加对应用例,包括权限被拒的情况。
- 后端注释和文档字符串用英文,面向用户的文案(UI、错误提示、本目录下的文档)用中文。

## 常见问题

**`cargo build` 报 SQL 相关的编译错误**
数据库没起,或者迁移没跑全:

```bash
cd backend
SKIP_DOCKER=true ./scripts/init_db.sh
```

**测试报连不上数据库**
测试用的是 `backend/configuration/base.yaml` 里的超级用户口令(`postgres`/`password`)去建库。确认 Postgres 容器起着,端口是 5432。

**前端报 CORS 错误**
后端的 `cors_allowed_origins` 里要有 `http://127.0.0.1:5173`。`base.yaml` 里默认有,改过就补回去。
