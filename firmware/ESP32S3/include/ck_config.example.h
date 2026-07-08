#pragma once

// Copy this file to include/ck_config.h and fill in your local secrets.
// Do not commit include/ck_config.h.

#define CK_WIFI_SSID "your-wifi-ssid"
#define CK_WIFI_PASSWORD "your-wifi-password"

#define CK_DEVICE_ID "CHICKEN_001"

#define CK_MQTT_HOST "your-mqtt-host"
#define CK_MQTT_PORT 1883
#define CK_MQTT_USERNAME "your-mqtt-device-username"
#define CK_MQTT_PASSWORD "your-mqtt-device-password"

// Publish at most once per interval even if STM32 sends data every second.
#define CK_TELEMETRY_INTERVAL_MS 5000
