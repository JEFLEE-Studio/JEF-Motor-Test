# 软件构建与测试

## 从源码启动

安装 [Node.js 24 LTS](https://nodejs.org/en/download)，打开 PowerShell 并运行：

```powershell
git clone https://github.com/JEFLEE-Studio/JEF-Motor-Test.git
Set-Location JEF-Motor-Test
$env:MOTOR_TEST_DATA_DIR = Join-Path $PWD 'motor-data'
$env:MOTOR_TEST_PORT = '4798'
node app/server.mjs
```

浏览器访问 [127.0.0.1:4798](http://127.0.0.1:4798/)，按 Ctrl+C 停止服务。本机网页与服务没有 npm 运行时依赖。设备密码持久化、Windows Wi-Fi 配置及 USB 烧录依赖 Windows。

## 构建 Windows x64 EXE

准备 Python 3、Windows .NET Framework 4.8 的 64 位 C# 编译器，并按下面路径放置依赖。依赖文件从上游发行入口获取。

| 文件位置 | 来源 |
| --- | --- |
| `.deps/node/node.exe`、`.deps/node/LICENSE` | [Node.js 24 Windows x64 ZIP](https://nodejs.org/dist/v24.22.1/) |
| `.deps/webview2/` | 解压 [WebView2 SDK 1.0.2903.40 NuGet 包](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.2903.40)，保留 `lib/net462/`、`runtimes/win-x64/native/` 和 `LICENSE.txt`。 |
| `app/flash/esptool.exe`、`app/flash/esptool-source.zip` | [esptool 5.3.1](https://github.com/espressif/esptool/releases/tag/v5.3.1) 的 Windows x64 工具与同版本原始源码 ZIP。解压工具包后仅将 `esptool.exe` 放入此位置。此路径也用于源码启动时的 USB 烧录。 |

```powershell
python build.py
```

成品在 `release/`，构建清单和 SHA-256 在 `build/`。打包脚本只收集明确列出的电机模块文件。将 `MOTOR_TEST_HOME` 指向专用测试目录，可在隔离配置下验证成品。

## 回归与文档

```powershell
node --test tests/*.test.mjs
```

测试使用临时目录及合成服务，覆盖设备协议、界面控制和串口流程。默认无需接电机或调用真实烧录。实际接线后，从低速和小行程开始验收。

若要运行浏览器回归或重拍演示图，安装 Playwright。可把 `MOTOR_TEST_BROWSER` 设为已有的 Chromium 或 Edge 路径，也可以为 Playwright 安装 Chromium。下面的命令在仓库根目录执行：

```powershell
npm install --no-save --no-package-lock playwright
npx playwright install chromium
node tests/appearance-browser.mjs
node tests/usb-flash-browser.mjs
node capture.mjs
```

浏览器检查与合成设备截图输出到 `build/`。

软件内嵌 HTML 与 [离线 HTML](user-guide.html) 随仓库提供。更新说明书时，可安装 `python-docx` 和 Pillow，通过 `docs/build_manual.py` 输出 Word 和离线 HTML。现有图片位于 `app/public/manual-images/`，`docs/draw_images.py` 可重画接线等示意图。固件的编译和硬件参数见 [固件文档](../firmware/README.md)。
