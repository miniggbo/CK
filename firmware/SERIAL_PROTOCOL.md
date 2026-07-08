# STM32 / ESP32 USART3 JSONL Protocol

## Transport

- Link: STM32H750 USART3 <-> ESP32-S3 Serial1
- Baud: 115200
- Format: 8 data bits, no parity, 1 stop bit
- Frame: one compact JSON object per line, terminated by `\n`; `\r\n` is accepted
- Protocol version field: `proto: 1`

## Wiring

- STM32 PC10 / USART3_TX -> ESP32-S3 IO48 / RX
- STM32 PC11 / USART3_RX <- ESP32-S3 IO47 / TX
- Common GND required

## STM32 To ESP32: Telemetry

Sent once per second by STM32.

```json
{"type":"telemetry","proto":1,"bh1750_ok":1,"lux_x10":891,"sht31_ok":1,"temp_x100":2368,"humi_x100":5745,"bmp280_ok":1,"bmp_temp_x100":2360,"press_pa":100812,"ds18b20_ok":1,"ext_temp_x100":2300,"co2":null,"nh3":null,"led_pwm1":0,"led_pwm2":0,"led_pwm3":0,"fan_pwm":0,"relay1":0,"relay2":0,"relay3":0,"mqtt_connected":1,"offline_logging":0,"mqtt_down_ms":0,"tf_ready":1,"tf_count":0,"tf_errors":0,"tf_stage":0,"tf_err":0,"tf_file":0,"tf_file_count":0,"run_mode":"manual"}
```

Scale factors:

- `lux_x10`: lux multiplied by 10
- `temp_x100`, `bmp_temp_x100`, `ext_temp_x100`: Celsius multiplied by 100
- `humi_x100`: relative humidity percent multiplied by 100
- `press_pa`: pressure in Pa
- PWM fields: percent, `0..100`
- Relay fields: `0` off, `1` on

## ESP32 To STM32: MQTT Status

Sent every 2 seconds by ESP32.

```json
{"type":"mqtt_status","device_id":"CHICKEN_001","mqtt_connected":0,"mqtt_down_ms":20000,"offline_logging":1,"wifi_status":"connected"}
```

STM32 starts TF offline logging when `offline_logging` is `1`, and stops when MQTT reconnects.

## ESP32 To STM32: Actuator Command

Commands are JSON objects forwarded from MQTT to STM32. Missing fields keep their previous state.

```json
{"source":"mqtt","received_ms":123456,"led_pwm1":0,"led_pwm2":0,"led_pwm3":0,"fan_pwm":0,"relay1":0,"relay2":0,"relay3":0}
```

Boot defaults use the same actuator fields with `source:"boot_defaults"`.

## STM32 To ESP32: WiFi Config Command

KEY2 long press on STM32 sends WiFi configuration commands to ESP32.

Start captive portal:

```json
{"type":"wifi_config","action":"start"}
```

Clear saved WiFi credentials and then start captive portal:

```json
{"type":"wifi_config","action":"reset"}
```

## Compatibility Rules

- Receivers must ignore unknown fields.
- Senders should keep line length below 768 bytes.
- Numeric booleans use `0` and `1`.
- Offline TF files use the same `telemetry` records, preceded by one `offline_header` line.
