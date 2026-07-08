# ESP32-S3 MQTT Bridge

ESP32-S3 负责把 STM32H750 通过 USART3 发来的传感器 JSON 转换为平台 MQTT 遥测数据，并订阅云端控制指令后转发给 STM32。

## 接线

- ESP32-S3 IO48/RX -> STM32 PC10/USART3_TX
- ESP32-S3 IO47/TX -> STM32 PC11/USART3_RX
- ESP32-S3 IO10 -> WS2812 / WS282 状态灯 DIN
- ESP32-S3 IO11 -> STM32 BOOT0，经 1k 电阻
- ESP32-S3 IO12 -> STM32 NRST，经 1k 电阻

## 内置配置

当前版本已经把 Wi-Fi 和 MQTT 设备账号写入 `src/main.cpp`，可以直接编译烧录。

如果后面要更换 Wi-Fi 或 MQTT 账号，直接修改 `src/main.cpp` 顶部的 `CK_*` 配置。

## MQTT

发布遥测：

```text
chicken_house/CHICKEN_001/data
chicken-house/CHICKEN_001/telemetry
```

订阅控制：

```text
chicken_house/CHICKEN_001/cmd
chicken-house/CHICKEN_001/commands
```

ESP32-S3 会同时兼容新旧 topic，避免服务器当前环境变量和文档标准不一致导致 Web 收不到数据。

当前 ESP32 会把 STM32 的字段转换为：

- `temp_x100` -> `temperature`
- `humi_x100` -> `humidity`
- `lux_x10` -> `light`
- `ext_temp_x100` -> `ds18b20`

CO2、NH3、PWM、继电器状态暂不伪造。等 STM32 上报真实字段后再加入 MQTT payload。

ESP32-S3 还会每 30 秒发送一次 MQTT 心跳。心跳只包含设备编号、Wi-Fi 状态和运行模式，未采集到的传感器字段保持为空，用于让 Web 平台确认 ESP32 已联网，不伪造环境数据。

## 状态灯

- 红灯快闪：Wi-Fi 未连接
- 黄灯快闪：Wi-Fi 已连接，MQTT 未连接
- 绿灯慢闪：MQTT 已连接

## 编译上传

在 VSCode PlatformIO 中打开 `firmware/ESP32S3`，执行：

```text
PlatformIO: Build
PlatformIO: Upload
PlatformIO: Monitor
```

串口监视器波特率：`115200`。
