# JEF 电机测试

用 Windows 或 macOS 版连接 ESP32-S3，测试 DM542 步进电机驱动、调整运动参数，并查看设备状态。仓库提供独立软件、ESP32-S3 固件、接线图及配套测试。

[下载 Windows 版](https://github.com/JEFLEE-Studio/JEF-Motor-Test/releases/tag/v1.4.1) · [下载 macOS 预览版](https://github.com/JEFLEE-Studio/JEF-Motor-Test/releases/tag/v1.5.0) · [图文操作指南](docs/USER_GUIDE.md) · [烧录与编译固件](firmware/README.md) · [从源码构建](docs/BUILDING.md) · [问题反馈](https://github.com/JEFLEE-Studio/JEF-Motor-Test/issues)

![电机测试面板，使用模拟设备数据](app/public/manual-images/panel.png)

## 版本与适用环境

| 组件 | 版本或要求 |
| --- | --- |
| Windows 便携软件 | 1.4.1，Windows 10 / 11 x64，.NET Framework 4.8。内嵌页面需要 Edge WebView2，缺少时打开默认浏览器。 |
| macOS 预览版 | 1.5.0，macOS 13.5 或更新版本，分别提供 Apple 芯片和 Intel ZIP。[安装说明](docs/MACOS.md) |
| 电机面板 | 1.30.3。1.17.3 已联网固件可用，USB 恢复使用 1.17.4。 |
| 固件 | ESP32-S3 4 MB，仓库提供 1.17.4 完整 Arduino 工程。ESP32-S3 Super Mini 可使用原生 USB。 |
| 电机与驱动器 | DM542 脉冲/方向驱动器、匹配的步进电机及电源。其他驱动器需按其说明核对信号电平、接法和使能极性。 |

## 能做什么

| 功能 | 典型用途 |
| --- | --- |
| 局域网发现与手动连接 | 快速查找本地 ESP32，确认 IP、版本、Wi-Fi 信号与在线状态。 |
| 位置、连续旋转、柔和摇摆 | 分别测试定位、持续运转及往复运动。可以设置脉冲、速度、加速度、减速比和摇摆参数。 |
| 回零、参数预设与停止 | 管理测试参数，核对位置和运行状态。首次通电使用低速、短行程。 |
| 日志和资源状态 | 查看设备事件、运行时间、内存、CPU、看门狗和待机状态，具体能力取决于固件。 |
| USB 恢复与 OTA | Windows 上通过 USB 烧录配套固件并写入自己的 2.4 GHz Wi-Fi 配置，之后可在可信局域网内进行兼容 OTA。 |

## 接线与首次使用

![ESP32-S3、DM542 和步进电机接线示意](app/public/manual-images/wiring.png)

1. 断电接线，先核对驱动器型号、输入接法、电源额定值和电机线圈。固件信号用 GPIO4（STEP）、GPIO5（DIR）与 GPIO6（ENABLE）。图示直连适用于支持 3.3 V 共阴极输入的驱动器，其余型号按规格选择接口电路。驱动器电源独立供电。
2. 按上方链接下载对应系统的版本，核对 SHA-256 后启动。Mac 的首次打开和芯片选择见 [安装说明](docs/MACOS.md)。
3. 新板可在 Windows 通过「ESP 烧录」配置 2.4 GHz Wi-Fi，也可在 Mac 用 Arduino IDE 烧录。已有兼容固件时，电脑和设备接到同一局域网，点「扫描设备」，或输入 ESP32 的 IPv4 地址。
4. 先在无负载或受控条件下试低速小角度，再核对方向、每圈脉冲数和减速比。设备面板的「急停」是软件控制，设备测试现场应具备独立断电与必要的物理防护。

[连接步骤与故障排查](docs/USER_GUIDE.md) · [接线原图](app/public/manual-images/wiring.png)

## USB 烧录

![Windows ESP32 USB 烧录窗口示意](app/public/manual-images/usb-flash.png)

通过支持数据传输的 USB 线连接 ESP32-S3。确认串口、板型、Flash 容量和 Wi-Fi 配置再写入。当前恢复镜像按 4 MB 分区表生成，烧录会改写板内固件及对应配置分区。[详细烧录与分区说明](firmware/README.md)

## 代码与资料

| 位置 | 内容 |
| --- | --- |
| [app/](app/) | Node.js 本机服务、操作界面、ESP32 通信、Windows 串口烧录、嵌入式图文说明书。 |
| [firmware/](firmware/) | ESP32-S3 Arduino 源代码、事件日志、待机/看门狗模块及分区表。 |
| [native/](native/) | Windows 便携启动器、WebView2 外壳与本机 Wi-Fi 配置接口。 |
| [cloud/](cloud/) | 自行部署用的隔离桥接服务源代码与服务模板。 |
| [docs/](docs/) | 安装、运行、接线与构建说明，离线 HTML、说明书数据及图片生成源文件。 |
| [tests/](tests/) | 软件和协议的合成数据回归，无需实物电机。 |

从源码启动需要 [Node.js 24](https://nodejs.org/en/download)。桌面打包、烧录工具依赖、回归命令与服务配置详见 [构建说明](docs/BUILDING.md)。现成 Windows 包和 Word 手册可从 [发行页](https://github.com/JEFLEE-Studio/JEF-Motor-Test/releases) 获取。

## 数据与网络

本机控制服务绑定回环地址。Windows 按当前用户加密保存设备密码，Mac 桌面版使用登录钥匙串。Wi-Fi 恢复配置由用户录入，烧录期间用于生成配置分区，最终写入 ESP32 的 Flash。局域网协议和 OTA 应用于可信、隔离网络。出厂测试口令应按需自定义，设备控制服务和固件端口不要映射到公网。[安全说明](SECURITY.md)

## 更新与协作

[更新日志](app/CHANGELOG.md) · [贡献指南](CONTRIBUTING.md) · [第三方组件与许可](THIRD_PARTY.md) · [JEF Assistant](https://github.com/JEFLEE-Studio/JEF-Assistant)

项目原创代码采用 [Apache-2.0](LICENSE)。第三方组件沿用各自许可。
