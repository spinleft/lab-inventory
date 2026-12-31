# 客户端

桌面、安卓和浏览器使用同一套 [Longbridge Native Shell](https://github.com/longbridge/nsh) 界面。客户端联网访问现有服务器，所有设备共享服务器上的资产和库存记录。新版本需要手动下载安装。

## 下载与升级

在 [GitHub Releases](https://github.com/spinleft/lab-inventory/releases) 中选择对应平台。以下是使用 Native Shell 的版本的文件名。

| 平台 | 文件 |
| --- | --- |
| Windows x64 | `lab-inventory-<版本>-windows-x86_64.zip`，构建机安装 Inno Setup 6 时另有 `-setup.exe` |
| macOS Apple Silicon | `lab-inventory-<版本>-macos-aarch64.dmg` |
| macOS Intel | `lab-inventory-<版本>-macos-x86_64.dmg` |
| Linux x64 | `lab-inventory-<版本>-linux-x86_64.deb` 或 `.AppImage` |
| Android 8 及以上 | `lab-inventory-<版本>-android-<架构>.apk` |

Windows 便携包需完整解压后启动 `Lab Inventory.exe`。macOS 应用使用临时签名，Windows 构建未配置发布者证书，系统可能提示无法验证开发者。Linux 需要 GTK 4.14 及以上，原生扫码页面还使用 WebKitGTK 6.0。

安卓通常选择 `arm64`。32 位 ARM 设备选 `arm`，x86-64 模拟器选 `x86_64`。不确定时选 `universal`，包含上述三种架构。当前没有 32 位 x86 包。

文件名带 `-debug` 的 APK 使用调试密钥，只适合测试。不同构建环境的签名可能不一致。安卓覆盖升级需要沿用原签名并递增构建号，详见[发版说明](releasing.md#安卓签名)。

## 首次连接

1. 在“连接服务端”填写完整地址，例如 `https://inventory.example.com`。应用会补上 `/api/v1`。
2. 点击“保存并继续”检查连接，使用现有账号登录。手机访问局域网服务器时需填写服务器的域名或局域网地址。
3. 通过顶栏确认当前实验室。获授权的账号可以切换到其他本地或联邦实验室。

浏览器首次升级会迁移同源旧版的服务地址、主题与实验室选择。原生端要重新设置地址并登录。地址和偏好保存在本机，在账号菜单的“服务端设置”中可以更换或重置。

浏览器仍受同源策略约束。前后端跨域时需要在后端允许前端的来源，部署时建议通过同一域名转发 `/api/`。桌面与安卓端使用 NSH 的[原生网络栈](https://nsh.dev/docs/networking)，无需额外配置浏览器来源。Android、Linux 和 Windows 的客户端在内存中保留会话，退出应用后需要重新登录。

## 导航和设备功能

- 宽度小于 768 时，底部显示当前角色可用的常用页面和“更多”。宽屏侧栏按工作台和实验室管理分组，使用 Cmd+K 或 Ctrl+K 可以搜索页面。
- 扫码时请允许摄像头权限。浏览器需要 HTTPS 或 localhost。无法使用摄像头时也可粘贴二维码内容。
- 下载附件时，桌面端选择保存位置，安卓端通过系统分享面板选择目标，网页端使用浏览器下载。后端默认允许单个附件最大 50 MiB。

## 从源码构建

先安装[前端开发工具](../frontend/README.md#开始开发)，再在仓库根目录执行

```bash
cd frontend
npm ci
npm run build:desktop
```

产物位于 `frontend/.nsh/` 中的对应平台目录。可用构建变量预填默认后端地址。

```bash
VITE_DEFAULT_API_BASE_URL=https://inventory.example.com/api/v1 npm run build:desktop
```

安卓另需 JDK 17、Android SDK 平台 36、Build Tools 36.0.0、NDK 和 Rust 安卓目标。将 `ANDROID_HOME` 和 `ANDROID_NDK_HOME` 指向本机 SDK 和 NDK。在 `frontend/` 下按目标架构构建。

```bash
rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android
npm run build:android -- --abi arm64-v8a
npm run build:android -- --abi arm64-v8a,armeabi-v7a,x86_64
```

APK 输出到 `frontend/.nsh/android/`。平台工具、签名和打包选项见 [NSH 打包文档](https://nsh.dev/docs/packaging)。项目暂未分发 iOS 安装包。
