# backend

Node.js 后端项目目录。

## 推荐技术栈

- Node.js 20+
- Express
- MySQL
- JWT
- bcrypt
- mqtt.js
- Socket.IO
- PM2

## 模块规划

- `auth`：登录、注册、JWT 鉴权。
- `users`：用户、角色、权限。
- `devices`：设备注册、在线状态、固件版本。
- `telemetry`：实时数据接收、历史数据查询。
- `alarms`：报警规则、报警记录、报警处理。
- `controls`：远程控制命令下发、控制日志。
- `configs`：阈值、目标值、运行模式、上传周期。
- `presets`：育雏期、成长期、产蛋期、夜间模式等预设。
- `ota`：固件上传、升级任务、进度记录。
- `mqtt`：MQTT 订阅和发布。
- `websocket`：实时数据、报警、OTA 进度推送。
- `reports`：日报、周报、月报和导出。

## 后续初始化建议

```bash
npm init -y
npm install express mysql2 dotenv jsonwebtoken bcryptjs mqtt socket.io cors helmet morgan multer
npm install -D nodemon
```

## MQTT 约定

当前后端已经接入 Mosquitto：

- 遥测上报：`chicken-house/{device_id}/telemetry`
- 控制下发：`chicken-house/{device_id}/commands`

详细协议见 `docs/MQTT协议.md`。
