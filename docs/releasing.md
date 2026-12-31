# 发版

给维护者看的:怎么发一个新版本。

## 版本号

遵循 [语义化版本](https://semver.org/lang/zh-CN/)。0.x 阶段次版本号可以带不兼容变更,主版本号保持 0。

发布流程会核对下表中的版本号，三份清单均需与 tag 一致。

| 文件 | 字段 |
| --- | --- |
| `backend/Cargo.toml` | `version` |
| `frontend/package.json` | `version` |
| `frontend/native/nsh.json` | 顶层 `version` |
| git tag | `v<版本号>` |

每次发版同时递增 `frontend/native/nsh.json` 的 `build`。安卓将其用作 versionCode，覆盖安装需要比已发布版本更高的值。

同步更新 `.env.example`、`docker-compose.yml` 和 `docker-compose.external.yml` 中的 `LAB_INVENTORY_VERSION` 默认值，确保新部署使用同一版本的前后端镜像。镜像发布前可以[在本地构建](deployment.md#自己构建镜像)。

## 流程

### 1. 确认 main 是绿的

[Actions 页面](https://github.com/spinleft/lab-inventory/actions)上 CI 全过。

### 2. 改版本号

```bash
VERSION=0.2.0

export VERSION
node --input-type=module <<'JS'
import { readFileSync, writeFileSync } from "node:fs";
const cargo = "backend/Cargo.toml";
writeFileSync(cargo, readFileSync(cargo, "utf8").replace(/^version = .*$/m, 'version = "' + process.env.VERSION + '"'));
const file = "frontend/native/nsh.json";
const app = JSON.parse(readFileSync(file, "utf8"));
app.version = process.env.VERSION;
app.build++;
writeFileSync(file, JSON.stringify(app, null, 2) + "\n");
JS
(cd frontend && npm version "$VERSION" --no-git-tag-version && npm test)
(cd backend && cargo check --quiet)
```

### 3. 写 CHANGELOG

在 `CHANGELOG.md` 顶上加一节。标题格式必须是 `## [<版本号>] - <日期>`——发布流程会用这个格式把对应内容抠出来当 Release 说明。

**带数据库迁移的版本要明确写出来**,回滚时用得着。

### 4. 提交并打 tag

```bash
git add -A
git commit -m "发布 $VERSION"
git tag "v$VERSION"
git push origin main "v$VERSION"
```

### 5. 等 CI

推 tag 会触发 `.github/workflows/release.yml`:

1. **prepare** —— 核对版本号一致,建一个草稿 Release,正文取自 CHANGELOG
2. **images** —— 构建并推送 `lab-inventory-backend` 和 `lab-inventory-frontend` 到 GHCR
3. **server-artifacts** —— Linux 后端二进制包
4. **web-artifacts** —— 前端静态包
5. **desktop** —— Windows / macOS(两种架构)/ Linux 安装包
6. **android** —— APK
7. **publish** —— 前面全过之后,把草稿 Release 转正

中途某个任务挂了,草稿 Release 会带着已经上传的产物停在那里。修好之后在 Actions 页面重跑失败的任务即可,不用删 tag——上传用的是 `--clobber`,重复上传会覆盖。

### 6. 验证

```bash
# 镜像能拉
docker pull ghcr.io/spinleft/lab-inventory-backend:0.2.0
docker pull ghcr.io/spinleft/lab-inventory-frontend:0.2.0

# 起一套干净的验证
mkdir /tmp/verify && cd /tmp/verify
curl -O https://raw.githubusercontent.com/spinleft/lab-inventory/v0.2.0/docker-compose.yml
curl -o .env https://raw.githubusercontent.com/spinleft/lab-inventory/v0.2.0/.env.example
# 填上必填项,COOKIE_SECURE=false
docker compose up -d
curl http://localhost:8080/api/v1/health_check
```

对照[客户端列表](clients.md#下载与升级)检查桌面端、三个架构及通用 APK，以及服务端和 Web 静态包。Windows 始终提供 ZIP，构建机安装 Inno Setup 6 时另有安装程序。

## 安卓签名

构建使用 NSH 生成的 APK。配置发布密钥后，工作流对每个架构和通用包重新签名。未设置 `ANDROID_KEYSTORE_BASE64` 时只产出带 `-debug.apk` 后缀的测试包，调试签名可能随构建环境变化。

已有发布密钥时请沿用，首次发版且尚无密钥时才需要生成。

### 1. 生成密钥库

在你自己的机器上(不是 CI 上)执行:

```bash
keytool -genkeypair -v \
  -keystore release.jks \
  -alias lab-inventory \
  -keyalg RSA -keysize 2048 \
  -validity 10000
```

`keytool` 随 JDK 一起装,装了 Android Studio 或任意 JDK 17 就有。

它会问几个问题:

- **口令**:自己定,记牢。密钥库口令和密钥口令可以设成同一个(直接回车表示沿用密钥库口令)
- **姓名/组织/城市/国家**:随便填,只写进证书里给用户看,不影响功能。可以填实验室或课题组的名字
- 最后确认时输入 `y`

`-validity 10000` 是 27 年。**别设短**:证书过期后就没法再发新版本了,而安卓不允许换密钥。

### 2. 转成 base64

GitHub secret 只能存文本,所以把二进制的密钥库编码一下:

```bash
# Linux / macOS / Git Bash
base64 < release.jks | tr -d '\r\n' > release.jks.base64
```

```powershell
# Windows PowerShell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("release.jks")) | Set-Content release.jks.base64 -NoNewline
```

保存 base64 文本时去掉换行。

### 3. 添加 GitHub secret

仓库页面 → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**,加四条:

| Secret                        | 值                                          |
| ----------------------------- | ------------------------------------------- |
| `ANDROID_KEYSTORE_BASE64`   | `release.jks.base64` 的**全部内容** |
| `ANDROID_KEYSTORE_PASSWORD` | 第 1 步设的密钥库口令                       |
| `ANDROID_KEY_ALIAS`         | `lab-inventory`(第 1 步 `-alias` 的值)  |
| `ANDROID_KEY_PASSWORD`      | 第 1 步设的密钥口令(同上就填一样的)         |

发布签名需要全部四项。配置了密钥库但缺少别名或口令时，签名步骤会失败。

### 4. 保管好密钥库

把 `release.jks` 和两个口令存进密码管理器,或者离线备份。

**丢了就换不回来了。** 安卓用签名证书来认定"这是同一个应用的更新",换了密钥,已经装了旧版的用户升级时会报签名冲突,只能卸载重装(本地数据会丢)。

同时:`release.jks`、`release.jks.base64` **绝对不要提交进 git**。用完把本地的 base64 文件删掉。

### CI 签名与验证

工作流将发布密钥解码到临时目录，用 Android Build Tools 的 `apksigner sign` 重新签名，随后对每个输出文件执行 `apksigner verify --print-certs`。密钥文件会在该步骤结束时清理。

发版后确认正式 APK 没有 `-debug` 后缀，校验证书与上一版一致，再在真机上验证覆盖安装、登录、扫码和附件分享。

```bash
"$ANDROID_HOME/build-tools/36.0.0/apksigner" verify --print-certs lab-inventory-0.2.0-android-universal.apk
```

## 手动触发

补发或者重跑时,Actions 页面上手动运行"发布"工作流,填 tag 名(比如 `v0.2.0`)。

## 发版检查清单

- [ ] main 上 CI 全绿
- [ ] 各处版本号一致
- [ ] CHANGELOG 写了,标题格式对
- [ ] 有数据库迁移的话,CHANGELOG 里标注了
- [ ] tag 已推送
- [ ] 发布工作流全过,Release 已转正
- [ ] 镜像能拉,干净环境能起
- [ ] Release 产物齐全
