# TF 离线记录设计

## 接线

TF 卡使用 STM32H750 的 SDMMC2 4-bit 总线：

- PB14: SDMMC2_D0
- PB15: SDMMC2_D1
- PB3: SDMMC2_D2
- PB4: SDMMC2_D3
- PD6: SDMMC2_CK
- PD7: SDMMC2_CMD

## 触发逻辑

MQTT 状态由 ESP32-S3 判断，然后通过 USART3 发给 STM32：

```json
{"type":"mqtt_status","device_id":"CHICKEN_001","mqtt_connected":0,"mqtt_down_ms":20000,"offline_logging":1,"wifi_status":"connected"}
```

- MQTT 正常：`offline_logging=0`
- MQTT 断开超过 20 秒：`offline_logging=1`
- MQTT 恢复：STM32 停止离线记录

## 文件结构

当前 FatFS 未启用长文件名，使用 8.3 文件名：

```text
/OFFLINE/CK00001.JSL
/OFFLINE/CK00002.JSL
```

每个文件都是 JSON Lines。第一行是文件头，后续每行是一条 `telemetry` 采集记录：

```json
{"type":"offline_header","proto":1,"device_id":"CHICKEN_001","file_index":1,"record_type":"telemetry"}
{"type":"telemetry","proto":1,"bh1750_ok":1,"lux_x10":891,"sht31_ok":1,"temp_x100":2368,"humi_x100":5745,"bmp280_ok":1,"bmp_temp_x100":2360,"press_pa":100812,"ds18b20_ok":1,"ext_temp_x100":2300,"co2":null,"nh3":null,"led_pwm1":0,"led_pwm2":0,"led_pwm3":0,"fan_pwm":0,"relay1":0,"relay2":0,"relay3":0,"mqtt_connected":0,"offline_logging":1,"mqtt_down_ms":21000,"tf_ready":1,"tf_count":1,"tf_errors":0,"tf_stage":0,"tf_err":0,"tf_file":1,"tf_file_count":1,"run_mode":"manual"}
```

## 轮转规则

- STM32 每秒最多写入一条 telemetry。
- 单文件最多写入 3600 条 telemetry，不含第一行 header。
- 文件满后自动选择下一个未使用的 `CKxxxxx.JSL`。
- `tf_file_count` 只统计 telemetry 行，不统计 header。

## 后续可选优化

- 启用 RTC 或 ESP32 下发时间后，可按日期切分目录。
- 启用 FatFS 长文件名后，可改为 `/OFFLINE/CHICKEN_001_YYYYMMDD.jsonl`。
