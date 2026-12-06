# JEF 电机测试 macOS 预览版

v1.5.0 支持 Apple 芯片和 Intel Mac，最低要求 macOS 13.5。菜单栏启动本机电机面板，兼容已联网的 ESP32-S3 电机固件 1.17.3 和 1.17.4。

[macOS v1.5.0 下载](https://github.com/JEFLEE-Studio/JEF-Motor-Test/releases/tag/v1.5.0) · [Windows v1.4.1 下载](https://github.com/JEFLEE-Studio/JEF-Motor-Test/releases/tag/v1.4.1) · [固件编译与烧录](../firmware/README.md)

## 安装

1. 在「 → 关于本机」确认芯片。Apple 芯片下载 `macos-arm64.zip`，Intel 处理器下载 `macos-x64.zip`。
2. 如需核对下载文件，在终端执行 `shasum -a 256 文件名.zip`，对比发行页的 `SHA256SUMS-macOS.txt`。
3. 解压，把 **JEF Motor Test.app** 拖到「应用程序」，双击打开。它会在菜单栏显示「JEF 电机」，并用默认浏览器打开本机面板。
4. 预览包使用临时签名，尚未进行 Apple 公证。如果系统阻止打开，在核对下载来源和哈希后，可开「系统设置 → 隐私与安全性」，使用对该应用的「仍要打开」。

## 连接与使用

![电机测试面板示意，使用合成设备数据](../app/public/manual-images/panel.png)

1. 让 Mac 和已配网的 ESP32 连接同一个可信局域网。若 macOS 询问本地网络权限，允许后再点「扫描设备」。
2. 选中设备或手动输入 ESP32 的 IPv4 地址，再输入固件的设备控制密码。连接只读取状态，电机在收到明确的运动指令后才动作。
3. 先按 [接线图](../app/public/manual-images/wiring.png) 和驱动器说明核对安装，再用低速小行程试机。软件急停通过设备发送指令，台架应具备独立断电和必要的机械防护。
4. 勾选「记住密码」可保存到当前用户的 macOS 登录钥匙串。若钥匙串请求确认，按提示授权。主题配置位于 `~/Library/Application Support/JEF Motor Test/`。
5. 确认电机已停止后，从系统菜单栏选择「退出 JEF 电机测试」。退出或断网不会替代对电机的停机指令。

## USB 烧录与验证范围

Mac 版的控制对象是已联网的 ESP32。新板请使用 [Arduino IDE 编译和烧录](../firmware/README.md#使用-arduino-ide-编译)，或使用 Windows 便携版的 USB 恢复功能。Mac 版不读取系统 Wi-Fi 密码。扫描无结果时检查本地网络权限、路由器隔离设置，然后尝试手动输入设备 IP。

两种架构分别验证了应用打包和本机面板启动，协议测试使用模拟设备。实体 Mac 的钥匙串授权、本地网络权限弹窗和实物电机运行仍待人工确认。
