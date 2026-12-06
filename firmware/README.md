# ESP32-S3 电机固件

[Arduino 工程](ESP32S3_DM542_AccelSwing/) · [接线图](../app/public/manual-images/wiring.png) · [用户指南](../docs/USER_GUIDE.md)

当前源码对应版本 **1.17.4**。功能覆盖脉冲及方向输出、使能后 300 ms 等待、三个运动模式、局域网控制、OTA、事件日志和待机。Windows 版配套恢复镜像由 [固件清单](../app/flash/firmware.json) 标记。

## 使用 Arduino IDE 编译

macOS 支持使用 Arduino IDE 直接编译并经 USB 上传。先完成上载与配网，再用 Mac 电机面板连接。同一草图也可用于 Windows。

1. 安装 [Arduino IDE 2](https://www.arduino.cc/en/software)。按 [Espressif 安装指引](https://docs.espressif.com/projects/arduino-esp32/en/latest/installing.html) 添加 Espressif 板卡包，在开发板管理器选 **esp32 3.3.7**。
2. 打开 [ESP32S3_DM542_AccelSwing.ino](ESP32S3_DM542_AccelSwing/ESP32S3_DM542_AccelSwing.ino)。让同目录下的两个头文件和 `partitions.csv` 与主程序在同一草图目录。
3. 选择 **ESP32S3 Dev Module**、**4 MB Flash**、**DIO**、**Hardware CDC and JTAG**、**USB CDC On Boot: Enabled**。板子必须与这些设置相符。
4. 点击「验证」。上传自行编译的固件前，可在自己的工作副本里设置 `WIFI_SSID`、`WIFI_PASSWORD` 和 `OTA_PASSWORD`。后者同时用于控制与 OTA。提交前移除真实凭据。Windows 烧录窗口使用随包的恢复镜像，Windows 软件控制密码需与实际固件一致。

## Windows USB 恢复

![USB 恢复烧录窗口](../app/public/manual-images/usb-flash.png)

1. 断开机械负载，并为 ESP32 连接 USB 数据线。打开 Windows 便携软件的「ESP 烧录」，选择扫描到的目标串口。
2. 填写你自己的 2.4 GHz 网络与设备名，再确认写入。若串口缺失，核对 Windows 设备管理器、线材和板子的下载模式。
3. 烧录完成后重启 ESP32，回到主面板扫描并核对版本。烧录前备份可导出的配置，确认目标板为 ESP32-S3 4 MB。

| Flash 地址 | 内容 |
| --- | --- |
| `0x0` | Bootloader |
| `0x8000` | 分区表 |
| `0xe000` | OTA 启动数据 |
| `0x10000` | 电机应用 |
| `0x3ef000` | 界面生成的 Wi-Fi/设备名配置 |

草图的分区表保留两个 OTA 应用槽。烧录文件来自 [app/flash](../app/flash/)。首次使用前核对固件引脚和驱动器使能逻辑，低速空载试验。固件通过局域网提供控制与 OTA，请隔离测试网络并避免把端口暴露到互联网。
