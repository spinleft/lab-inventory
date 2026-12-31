# Lab Inventory 前端

浏览器、桌面端和安卓端共用 [Longbridge Native Shell](https://github.com/longbridge/nsh) TSX 代码。应用入口是 `native/App.tsx`，平台配置和权限在 `native/nsh.json`。业务模块与路由见[架构说明](../docs/architecture.md#前端代码组织)。

## 开始开发

安装 Node.js 22+、稳定版 Rust 和 [Native Shell CLI 0.12.0](https://github.com/longbridge/nsh/releases/tag/v0.12.0)。按照[安装说明](https://nsh.dev/docs/installation)把 `nsh` 加入 PATH，也可以将完整 SDK 放在 `frontend/.nsh/sdk/`，脚本会优先调用其中的 `bin/nsh`。首次运行需要联网下载相应平台组件。移动端通过 `nsh-extra` 分享附件，生成该扩展的类型声明需要 Rust。

在 `frontend/` 目录执行

```bash
npm ci
npm run typecheck
npm run dev
```

在浏览器中访问 <http://127.0.0.1:5173>。本地后端和数据库的启动方法见[开发文档](../docs/development.md)。桌面开发运行 `npm run dev:desktop`。

## 测试与构建

| 命令 | 用途 |
| --- | --- |
| `npm test` | 校验打包脚本并运行 NSH 业务与界面测试 |
| `npm run test:e2e` | 打包后用 Playwright 验证桌面、平板、手机视口，再用 NSH 在浏览器中检查界面 |
| `npm run build` | 重新生成 Web 静态目录 `dist/` |
| `npm run build:desktop` | 按本机系统写入 `.nsh/macos/`、`.nsh/windows/` 或 `.nsh/linux/` |
| `npm run build:android` | 生成安卓包到 `.nsh/android/` |
| `npm run build:ios` | 在配好 Xcode 与签名的 Mac 上构建 iOS 包到 `.nsh/ios/`，当前不发版 |

浏览器测试需要 Chrome 或 Chromium。先运行 `npx playwright install chromium`，也可设置 `PLAYWRIGHT_CHANNEL=chrome` 复用已安装的 Chrome。平台依赖和发布格式见[客户端文档](../docs/clients.md)。

## 服务器设置

应用优先使用设备保存的地址，Web 端其次读取 `config.js`，随后使用构建时的 `VITE_DEFAULT_API_BASE_URL`，回退地址为 `http://127.0.0.1:8000/api/v1`。首次使用需在连接页面检查地址并保存。容器支持用 `API_BASE_URL` 和 `API_UPSTREAM` 在启动时配置同源反向代理，详见[配置文档](../docs/configuration.md#前端配置)。

Web 端首次升级会读取同源旧版的服务地址、主题和实验室选择。原生端使用 NSH 自己的应用存储，升级后需要重新设置地址并登录。
