# 远程桥接部署

此目录提供自建部署用的 Node.js 桥接源码和 Linux systemd 模板。桥接端在能访问 ESP32 的 Windows 电脑运行。云端与桥接端均只监听回环地址，通过 SSH 转发连接。设备和桥接电脑需在同一局域网。

| 环境变量 | 值 |
| --- | --- |
| `MOTOR_APP_ROOT` | 本机或服务器上的独立 `app/` 绝对路径。 |
| `MOTOR_DATA_DIR` | 当前进程用户专用的可写目录。 |
| `MOTOR_BRIDGE_TOKEN_FILE` | 服务两端配置相同的 64 位十六进制随机令牌文件。按用户限制读取权限。 |

Linux 侧执行 `node cloud/entry.mjs`，回环端口为 14799。Windows 侧执行 `node cloud/entry.mjs bridge`，回环端口为 14801。用 SSH 反向转发将服务器回环端口 14800 接到 Windows 回环端口 14801，再通过受控的本地 SSH 转发访问服务器端 14799。可将 `app/public/manual.html` 复制到部署副本的 `app/public/panel-manual.html`，确保云端使用说明中的原面板手册链接可用。

首次安装请根据自己的 Node 路径、目录和运行用户调整 [systemd 模板](jef-motor-test.service)，以及登录用户的 SSH 配置。USB 烧录从 Windows 独立软件现场操作。[软件构建](../docs/BUILDING.md)
