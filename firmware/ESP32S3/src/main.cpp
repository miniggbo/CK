#include <Arduino.h>
#include <ArduinoJson.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <PubSubClient.h>
#include <WebServer.h>
#include <WiFi.h>
#include <Adafruit_NeoPixel.h>
#include <math.h>
#include <string.h>
#include <time.h>

#define CK_WIFI_SSID "your-wifi-ssid"
#define CK_WIFI_PASSWORD "your-wifi-password"
#define CK_DEVICE_ID "CHICKEN_001"
#define CK_MQTT_HOST "your-mqtt-host"
#define CK_MQTT_PORT 1883
#define CK_MQTT_USERNAME "your-mqtt-username"
#define CK_MQTT_PASSWORD "your-mqtt-password"
#define CK_TELEMETRY_INTERVAL_MS 5000
#define DEBUG_STM32_RAW_BYTES 0

static constexpr int STM32_UART_RX_PIN = 48;  // ESP32-S3 IO48 receives STM32 PC10/USART3_TX
static constexpr int STM32_UART_TX_PIN = 47;  // ESP32-S3 IO47 sends to STM32 PC11/USART3_RX
static constexpr int STM32_NRST_CTRL_PIN = 12;
static constexpr int STM32_BOOT0_CTRL_PIN = 11;
static constexpr int WIFI_STATUS_LED_PIN = 10;

static constexpr uint32_t STM32_UART_BAUD = 115200;
static constexpr size_t RX_LINE_MAX = 768;
static constexpr size_t MQTT_PACKET_MAX = 2048;
static constexpr uint32_t MQTT_HEARTBEAT_INTERVAL_MS = 30000;
static constexpr uint32_t MQTT_OFFLINE_LOG_START_MS = 20000;
static constexpr uint32_t STM32_MQTT_STATUS_INTERVAL_MS = 2000;
static constexpr uint32_t WIFI_CONNECT_TIMEOUT_MS = 15000;
static constexpr uint32_t WIFI_RETRY_INTERVAL_MS = 5000;
static constexpr uint32_t WIFI_SCAN_CACHE_MS = 30000;
static constexpr byte DNS_PORT = 53;

static const char *WIFI_PREF_NAMESPACE = "wifi";
static const char *WIFI_PREF_SSID = "ssid";
static const char *WIFI_PREF_PASSWORD = "password";
static const char *CONFIG_AP_SSID = "LGL_CHICKEN_001";
static const IPAddress CONFIG_AP_IP(192, 168, 4, 1);
static const IPAddress CONFIG_AP_GATEWAY(192, 168, 4, 1);
static const IPAddress CONFIG_AP_NETMASK(255, 255, 255, 0);

static char rxLine[RX_LINE_MAX];
static size_t rxLen = 0;
static uint32_t lastTelemetryPublishMs = 0;
static uint32_t lastHeartbeatPublishMs = 0;
static uint32_t lastWifiAttemptMs = 0;
static uint32_t lastMqttAttemptMs = 0;
static uint32_t lastStatusBlinkMs = 0;
static uint32_t lastStm32DataMs = 0;
static uint32_t lastStm32WarningMs = 0;
static uint32_t lastNetworkStatusMs = 0;
static uint32_t mqttDisconnectedSinceMs = 0;
static uint32_t lastStm32MqttStatusMs = 0;
static uint32_t lastStm32DataGapNoticeMs = 0;
static uint32_t lastPresetApplyMs = 0;
static uint32_t wifiConnectStartMs = 0;
static uint8_t statusBlinkPhase = 0;
static bool offlineLoggingActive = false;
static bool gapDefaultStateSent = false;
static bool configPortalActive = false;
static bool wifiConnecting = false;
static bool wifiWasConnected = false;
static bool ntpConfigured = false;
#if DEBUG_STM32_RAW_BYTES
static bool stm32RawLineOpen = false;
#endif

static char telemetryTopic[96];
static char legacyTelemetryTopic[96];
static char commandTopic[96];
static char legacyCommandTopic[96];
static char mqttClientId[96];

static WiFiClient wifiClient;
static PubSubClient mqttClient(wifiClient);
static Adafruit_NeoPixel statusPixel(1, WIFI_STATUS_LED_PIN, NEO_GRB + NEO_KHZ800);
static Preferences wifiPrefs;
static WebServer configServer(80);
static DNSServer dnsServer;
static String savedWifiSsid;
static String savedWifiPassword;
static String portalStatusMessage;
static String cachedWifiOptions;
static uint32_t lastWifiScanMs = 0;
static bool wifiScanInProgress = false;

struct SensorSnapshot
{
  bool hasSht31 = false;
  bool hasBh1750 = false;
  bool hasBmp280 = false;
  bool hasDs18b20 = false;
  float temperature = NAN;
  float humidity = NAN;
  float light = NAN;
  float co2 = NAN;
  float nh3 = NAN;
  float bmpTemperature = NAN;
  float pressurePa = NAN;
  float ds18b20 = NAN;
  float ledPwm1 = NAN;
  float ledPwm2 = NAN;
  float ledPwm3 = NAN;
  float fanPwm = NAN;
  int relay1 = -1;
  int relay2 = -1;
  int relay3 = -1;
  char runMode[12] = "auto";
  char presetId[32] = "";
  int presetSlot = -1;
  int targetLux = 0;
  int offlineLogging = 0;
  uint32_t mqttDownMs = 0;
  int tfReady = -1;
  uint32_t tfCount = 0;
  uint32_t tfErrors = 0;
  int tfStage = 0;
  int tfErr = 0;
  int tfFile = 0;
  uint32_t tfFileCount = 0;
  int alarmBuzzerRequested = 0;
  int alarmBuzzerSilenced = 0;
  int alarmBuzzerOutput = 0;
  uint32_t updatedAtMs = 0;
};

static SensorSnapshot latestSensor;

struct PresetSlot
{
  uint16_t startMin = 0;
  uint16_t endMin = 120;
  uint16_t targetLux = 0;
  uint8_t ledMax = 0;
  uint8_t fanPwm = 0;
  int16_t fanTempThreshold = 30;
  uint8_t relay1 = 0;
  uint8_t relay2 = 0;
  uint8_t relay3 = 0;
};

struct PresetSchedule
{
  bool active = false;
  char presetId[32] = "";
  char presetName[48] = "";
  uint8_t slotCount = 0;
  int8_t lastSlot = -1;
  uint8_t lastLed = 255;
  uint8_t lastFan = 255;
  PresetSlot slots[12];
};

static PresetSchedule activePreset;
static bool presetPaused = false;

static void setStatusColor(uint8_t red, uint8_t green, uint8_t blue)
{
  statusPixel.setPixelColor(0, statusPixel.Color(red, green, blue));
  statusPixel.show();
}

static void updateStatusLed()
{
  uint32_t now = millis();
  if (now - lastStatusBlinkMs < 250)
  {
    return;
  }

  lastStatusBlinkMs = now;
  statusBlinkPhase++;

  if (offlineLoggingActive)
  {
    bool on = (statusBlinkPhase % 4) < 2;
    setStatusColor(on ? 44 : 4, 0, on ? 64 : 8);
    return;
  }

  if (configPortalActive)
  {
    bool on = (statusBlinkPhase % 8) < 4;
    setStatusColor(0, 0, on ? 64 : 8);
    return;
  }

  if (wifiConnecting)
  {
    bool on = (statusBlinkPhase % 2) == 0;
    setStatusColor(on ? 52 : 0, on ? 36 : 0, 0);
    return;
  }

  if (WiFi.status() != WL_CONNECTED)
  {
    bool on = (statusBlinkPhase % 2) == 0;
    setStatusColor(on ? 52 : 0, on ? 36 : 0, 0);
    return;
  }

  if (!mqttClient.connected())
  {
    bool on = (statusBlinkPhase % 2) == 0;
    setStatusColor(on ? 48 : 0, on ? 32 : 0, 0);
    return;
  }

  bool on = (statusBlinkPhase % 6) < 3;
  setStatusColor(0, on ? 36 : 4, 0);
}

static bool configLooksReady()
{
  return strlen(CK_MQTT_HOST) > 0;
}

static void startConfigPortal(const String &message);
static void startStationConnect(const String &reason);

static void loadSavedWifiConfig()
{
  wifiPrefs.begin(WIFI_PREF_NAMESPACE, true);
  savedWifiSsid = wifiPrefs.getString(WIFI_PREF_SSID, "");
  savedWifiPassword = wifiPrefs.getString(WIFI_PREF_PASSWORD, "");
  wifiPrefs.end();
}

static void saveWifiConfig(const String &ssid, const String &password)
{
  wifiPrefs.begin(WIFI_PREF_NAMESPACE, false);
  wifiPrefs.putString(WIFI_PREF_SSID, ssid);
  wifiPrefs.putString(WIFI_PREF_PASSWORD, password);
  wifiPrefs.end();
  savedWifiSsid = ssid;
  savedWifiPassword = password;
}

static void clearWifiConfig()
{
  wifiPrefs.begin(WIFI_PREF_NAMESPACE, false);
  wifiPrefs.remove(WIFI_PREF_SSID);
  wifiPrefs.remove(WIFI_PREF_PASSWORD);
  wifiPrefs.end();
  savedWifiSsid = "";
  savedWifiPassword = "";
}

static String htmlEscape(const String &value)
{
  String escaped = value;
  escaped.replace("&", "&amp;");
  escaped.replace("<", "&lt;");
  escaped.replace(">", "&gt;");
  escaped.replace("\"", "&quot;");
  escaped.replace("'", "&#39;");
  return escaped;
}

static String currentWifiStatusText()
{
  if (configPortalActive)
  {
    return portalStatusMessage.length() > 0 ? portalStatusMessage : "配网模式已开启";
  }
  if (WiFi.status() == WL_CONNECTED)
  {
    return String("已连接：") + WiFi.SSID() + "，IP：" + WiFi.localIP().toString();
  }
  if (wifiConnecting)
  {
    return String("正在连接：") + savedWifiSsid;
  }
  return "未连接 WiFi";
}

static void cacheWifiScanResults(int networkCount)
{
  wifiScanInProgress = false;
  lastWifiScanMs = millis();

  if (networkCount <= 0)
  {
    cachedWifiOptions = "<option value=\"\">未扫描到 WiFi，可手动输入 SSID</option>";
    WiFi.scanDelete();
    return;
  }

  String options;
  options.reserve(1400);
  for (int i = 0; i < networkCount; i++)
  {
    String ssid = WiFi.SSID(i);
    options += "<option value=\"";
    options += htmlEscape(ssid);
    options += "\">";
    options += htmlEscape(ssid);
    options += " · ";
    options += WiFi.RSSI(i);
    options += " dBm";
    if (WiFi.encryptionType(i) == WIFI_AUTH_OPEN)
    {
      options += " · 开放";
    }
    options += "</option>";
  }

  cachedWifiOptions = options;
  WiFi.scanDelete();
}

static void requestWifiScan(bool force)
{
  uint32_t now = millis();
  if (wifiScanInProgress)
  {
    return;
  }

  if (!force && cachedWifiOptions.length() > 0 && (now - lastWifiScanMs) < WIFI_SCAN_CACHE_MS)
  {
    return;
  }

  WiFi.scanDelete();
  if (WiFi.scanNetworks(true) == WIFI_SCAN_RUNNING)
  {
    wifiScanInProgress = true;
  }
}

static void runBlockingWifiScan()
{
  wifiScanInProgress = false;
  cachedWifiOptions = "";
  WiFi.scanDelete();
  Serial.println("WiFi scan started by config portal");
  int networkCount = WiFi.scanNetworks(false, true);
  Serial.print("WiFi scan complete, networks=");
  Serial.println(networkCount);
  cacheWifiScanResults(networkCount);
}

static void updateWifiScanCache()
{
  if (!wifiScanInProgress)
  {
    return;
  }

  int networkCount = WiFi.scanComplete();
  if (networkCount == WIFI_SCAN_RUNNING)
  {
    return;
  }

  cacheWifiScanResults(networkCount);
}

static String wifiOptionsForPage()
{
  if (cachedWifiOptions.length() > 0)
  {
    return cachedWifiOptions;
  }
  if (wifiScanInProgress)
  {
    return "<option value=\"\">正在扫描 WiFi，请稍候</option>";
  }
  return "<option value=\"\">请先点击“扫描 WiFi”</option>";
}

static String renderConfigPage()
{
  String options = wifiOptionsForPage();

  String page;
  page.reserve(7200);
  page += F("<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">");
  page += F("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">");
  page += F("<title>智能鸡舍 WiFi 配网</title><style>");
  page += F(":root{color-scheme:light;--ink:#20242a;--soft:#6f7782;--line:#d9dee6;--panel:#ffffff;--field:#f7f9fc;--bg:#f1f4f8;--accent:#0f8b8d;--accent2:#e4572e;--deep:#243447}");
  page += F("*{box-sizing:border-box}body{margin:0;background:linear-gradient(180deg,#ffffff 0%,var(--bg) 70%,#e8edf3 100%);color:var(--ink);font-family:\"Microsoft YaHei\",\"PingFang SC\",\"Noto Sans SC\",sans-serif;line-height:1.45}");
  page += F("main{width:min(720px,100%);margin:0 auto;padding:22px 16px 34px}.top{padding:20px 2px 14px}.kicker{font-size:12px;font-weight:900;letter-spacing:.08em;color:var(--accent);text-transform:uppercase}");
  page += F("h1{font-size:30px;line-height:1.12;margin:7px 0 10px;font-weight:900}.device{display:inline-flex;gap:8px;align-items:center;padding:7px 10px;border:1px solid var(--line);border-radius:999px;background:#fff;font-size:14px;color:var(--soft)}");
  page += F(".status{margin-top:12px;border:1px solid #b7dfe0;background:#edfafa;border-radius:8px;padding:12px 13px;font-size:15px}.status b{display:block;color:#086466;font-size:12px;margin-bottom:3px}");
  page += F(".panel{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:16px;box-shadow:0 18px 38px rgba(36,52,71,.10)}.grid{display:grid;gap:14px}.sectionTitle{font-size:15px;font-weight:900;margin:0 0 10px}");
  page += F("label{display:block;font-size:13px;font-weight:850;color:#343b45;margin:0 0 7px}select,input{width:100%;height:48px;border:1px solid #c8d0da;border-radius:7px;padding:0 12px;font-size:16px;background:var(--field);color:var(--ink);outline:none}");
  page += F("select:focus,input:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(15,139,141,.14)}.row{display:grid;gap:13px}.actions{display:grid;grid-template-columns:1fr;gap:10px;margin-top:16px}");
  page += F("button,.scanBtn{display:inline-flex;align-items:center;justify-content:center;height:48px;border:0;border-radius:7px;font-size:16px;font-weight:900;color:#fff;background:linear-gradient(180deg,#12a6a8,#0f7779);box-shadow:0 8px 18px rgba(15,139,141,.20);text-decoration:none}button.secondary{background:linear-gradient(180deg,#f06a3d,#cf4521);box-shadow:0 8px 18px rgba(22, 115, 236, 0.18)}");
  page += F(".hint{margin:14px 1px 0;color:var(--soft);font-size:14px}.mini{font-size:12px;color:var(--soft);margin-top:6px}.footer{margin-top:14px;color:#7d8692;font-size:12px;text-align:center}@media(min-width:620px){main{padding-top:34px}.row{grid-template-columns:1fr 1fr}.actions{grid-template-columns:1.2fr .8fr}h1{font-size:34px}}");
  page += F("</style><script>function useScan(v){if(v){document.getElementById('ssid').value=v;document.getElementById('password').focus();}}</script></head><body><main>");
  page += F("<div class=\"top\"><div class=\"kicker\">Smart Coop Setup</div><h1>智能鸡舍 WiFi 配网</h1><div class=\"device\">设备编号 <strong>");
  page += CK_DEVICE_ID;
  page += F("</strong></div><div class=\"status\"><b>当前状态</b>");
  page += htmlEscape(currentWifiStatusText());
  page += F("</div></div><section class=\"panel\"><p class=\"sectionTitle\">连接路由器 WiFi</p><div class=\"grid\">");
  page += F("<a class=\"scanBtn\" href=\"/scan\">扫描 WiFi</a><form method=\"post\" action=\"/save\"><div><label for=\"scan\">扫描到的 WiFi</label><select id=\"scan\" onchange=\"useScan(this.value)\"><option value=\"\">选择 WiFi</option>");
  page += options;
  page += F("</select><p class=\"mini\">没有看到目标网络时，再点一次“扫描 WiFi”。</p></div><div class=\"row\"><div><label for=\"ssid\">SSID</label><input id=\"ssid\" name=\"ssid\" maxlength=\"32\" required autocomplete=\"off\" value=\"");
  page += htmlEscape(savedWifiSsid);
  page += F("\"></div><div><label for=\"password\">WiFi 密码</label><input id=\"password\" name=\"password\" type=\"password\" maxlength=\"64\" autocomplete=\"current-password\" placeholder=\"开放网络可留空\"></div></div>");
  page += F("<div class=\"actions\"><button type=\"submit\">连接</button></div></form>");
  page += F("<form method=\"post\" action=\"/clear\"><div class=\"actions\"><button class=\"secondary\" type=\"submit\">清除配置</button></div></form>");
  page += F("<p class=\"hint\">如果连接失败，请重新扫描 WiFi、重新选择网络，或检查密码。</p></div></section><p class=\"footer\">LGL_CHICKEN_001 · 192.168.4.1</p></main></body></html>");
  return page;
}

static void sendConfigPage()
{
  configServer.send(200, "text/html; charset=utf-8", renderConfigPage());
}

static void redirectToConfigPage()
{
  configServer.sendHeader("Location", String("http://") + CONFIG_AP_IP.toString() + "/", true);
  configServer.send(302, "text/plain; charset=utf-8", "redirect");
}

static void stopConfigPortal()
{
  if (!configPortalActive)
  {
    return;
  }

  dnsServer.stop();
  configServer.stop();
  WiFi.softAPdisconnect(true);
  configPortalActive = false;
}

static void startStationConnect(const String &reason)
{
  stopConfigPortal();
  mqttClient.disconnect();
  if (savedWifiSsid.length() == 0)
  {
    startConfigPortal("没有保存 WiFi，请在此页面完成配网");
    return;
  }

  portalStatusMessage = reason;
  wifiConnecting = true;
  wifiConnectStartMs = millis();
  lastWifiAttemptMs = 0;
  WiFi.mode(WIFI_STA);
  WiFi.disconnect(true, true);
  delay(100);
  Serial.print("Connecting saved WiFi: ");
  Serial.println(savedWifiSsid);
  WiFi.begin(savedWifiSsid.c_str(), savedWifiPassword.c_str());
}

static void startConfigPortal(const String &message)
{
  mqttClient.disconnect();
  wifiConnecting = false;
  portalStatusMessage = message;

  WiFi.mode(WIFI_AP_STA);
  WiFi.disconnect(false, false);
  WiFi.softAPdisconnect(true);
  delay(100);
  WiFi.softAPConfig(CONFIG_AP_IP, CONFIG_AP_GATEWAY, CONFIG_AP_NETMASK);
  WiFi.softAP(CONFIG_AP_SSID);

  dnsServer.start(DNS_PORT, "*", CONFIG_AP_IP);

  configServer.on("/", HTTP_GET, sendConfigPage);
  configServer.on("/scan", HTTP_GET, []() {
    runBlockingWifiScan();
    redirectToConfigPage();
  });
  configServer.on("/generate_204", HTTP_GET, redirectToConfigPage);
  configServer.on("/gen_204", HTTP_GET, redirectToConfigPage);
  configServer.on("/hotspot-detect.html", HTTP_GET, sendConfigPage);
  configServer.on("/connecttest.txt", HTTP_GET, redirectToConfigPage);
  configServer.on("/ncsi.txt", HTTP_GET, redirectToConfigPage);
  configServer.on("/save", HTTP_POST, []() {
    String ssid = configServer.arg("ssid");
    String password = configServer.arg("password");
    ssid.trim();
    if (ssid.length() == 0)
    {
      portalStatusMessage = "SSID 不能为空";
      sendConfigPage();
      return;
    }

    saveWifiConfig(ssid, password);
    configServer.send(200, "text/html; charset=utf-8",
                      "<!doctype html><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                      "<title>正在连接</title><p>配置已保存，正在连接 WiFi。若连接失败，设备会重新进入配网页。</p>");
    delay(300);
    startStationConnect("已保存配置，正在连接 WiFi");
  });
  configServer.on("/clear", HTTP_POST, []() {
    clearWifiConfig();
    portalStatusMessage = "已清除 WiFi 配置，请重新选择网络";
    sendConfigPage();
  });
  configServer.onNotFound([]() {
    if (configServer.hostHeader() != CONFIG_AP_IP.toString())
    {
      redirectToConfigPage();
      return;
    }
    sendConfigPage();
  });
  configServer.begin();
  configPortalActive = true;
  cachedWifiOptions = "";
  lastWifiScanMs = 0;

  Serial.print("WiFi config portal started, AP=");
  Serial.print(CONFIG_AP_SSID);
  Serial.print(" IP=");
  Serial.println(CONFIG_AP_IP);
}

static void processConfigPortal()
{
  if (!configPortalActive)
  {
    return;
  }

  dnsServer.processNextRequest();
  updateWifiScanCache();
  configServer.handleClient();
}

static void handleWifiConfigCommand(const char *action)
{
  if (strcmp(action, "reset") == 0)
  {
    clearWifiConfig();
    startConfigPortal("已清除 WiFi 配置，请重新配网");
    return;
  }

  if (strcmp(action, "start") == 0)
  {
    startConfigPortal("已通过 KEY2 进入配网模式");
  }
}

static void sendMqttStatusToStm32()
{
  uint32_t now = millis();
  if (now - lastStm32MqttStatusMs < STM32_MQTT_STATUS_INTERVAL_MS)
  {
    return;
  }

  lastStm32MqttStatusMs = now;

  bool connected = mqttClient.connected();
  if (connected)
  {
    mqttDisconnectedSinceMs = 0;
  }
  else if (mqttDisconnectedSinceMs == 0)
  {
    mqttDisconnectedSinceMs = now;
  }

  uint32_t downMs = connected ? 0 : now - mqttDisconnectedSinceMs;
  bool wifiConfiguredForOfflineLog = savedWifiSsid.length() > 0 && !configPortalActive;
  bool offlineLogging = wifiConfiguredForOfflineLog && !connected && downMs >= MQTT_OFFLINE_LOG_START_MS;
  offlineLoggingActive = offlineLogging;

  JsonDocument doc;
  doc["type"] = "mqtt_status";
  doc["device_id"] = CK_DEVICE_ID;
  doc["mqtt_connected"] = connected ? 1 : 0;
  doc["mqtt_down_ms"] = downMs;
  doc["offline_logging"] = offlineLogging ? 1 : 0;
  if (configPortalActive)
  {
    doc["wifi_status"] = "config_portal";
  }
  else if (savedWifiSsid.length() == 0)
  {
    doc["wifi_status"] = "not_configured";
  }
  else
  {
    doc["wifi_status"] = WiFi.status() == WL_CONNECTED ? "connected" : "disconnected";
  }

  serializeJson(doc, Serial1);
  Serial1.print('\n');

  if (offlineLogging)
  {
    Serial.print("Offline TF logging trigger sent to STM32, mqtt_down_ms=");
    Serial.println(downMs);
  }
}

static void sendDefaultActuatorStateToStm32()
{
  JsonDocument doc;
  doc["source"] = "boot_defaults";
  doc["command_type"] = "default_state";
  doc["received_ms"] = millis();
  doc["led_pwm1"] = 0;
  doc["led_pwm2"] = 0;
  doc["led_pwm3"] = 0;
  doc["fan_pwm"] = 0;
  doc["relay1"] = 0;
  doc["relay2"] = 0;
  doc["relay3"] = 0;

  serializeJson(doc, Serial1);
  Serial1.print('\n');

  // 重置跟踪变量，确保 STM32 恢复后预设一定会重新下发
  activePreset.lastSlot = -1;
  activePreset.lastLed = 255;
  activePreset.lastFan = 255;

  Serial.println("Sent default actuator state to STM32: all LEDs 0%, fan off, relays off");
  gapDefaultStateSent = true;
}

static uint16_t parseMinuteOfDay(const char *text, uint16_t fallback)
{
  if (text == nullptr || strlen(text) < 4)
  {
    return fallback;
  }

  int hour = 0;
  int minute = 0;
  if (sscanf(text, "%d:%d", &hour, &minute) != 2)
  {
    return fallback;
  }
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59)
  {
    return fallback;
  }
  return static_cast<uint16_t>(hour * 60 + minute);
}

static uint16_t currentMinuteOfDay()
{
  struct tm timeinfo;
  if (getLocalTime(&timeinfo, 20))
  {
    return static_cast<uint16_t>(timeinfo.tm_hour * 60 + timeinfo.tm_min);
  }

  return static_cast<uint16_t>((millis() / 60000UL) % 1440UL);
}

static int8_t findPresetSlot(uint16_t minuteOfDay)
{
  for (uint8_t index = 0; index < activePreset.slotCount; index++)
  {
    const PresetSlot &slot = activePreset.slots[index];
    if (slot.startMin <= slot.endMin)
    {
      if (minuteOfDay >= slot.startMin && minuteOfDay < slot.endMin)
      {
        return static_cast<int8_t>(index);
      }
    }
    else if (minuteOfDay >= slot.startMin || minuteOfDay < slot.endMin)
    {
      return static_cast<int8_t>(index);
    }
  }

  return activePreset.slotCount > 0 ? 0 : -1;
}

static uint8_t computePresetLed(const PresetSlot &slot)
{
  if (slot.targetLux == 0 || slot.ledMax == 0)
  {
    return 0;
  }

  if (isnan(latestSensor.light))
  {
    return slot.ledMax;
  }

  if (latestSensor.light >= slot.targetLux)
  {
    return 0;
  }

  float deficitRatio = (static_cast<float>(slot.targetLux) - latestSensor.light) / static_cast<float>(slot.targetLux);
  int led = static_cast<int>(ceilf(deficitRatio * slot.ledMax));
  if (led < 0)
  {
    led = 0;
  }
  if (led > slot.ledMax)
  {
    led = slot.ledMax;
  }
  return static_cast<uint8_t>(led);
}

static uint8_t computePresetFan(const PresetSlot &slot)
{
  uint8_t fan = slot.fanPwm;
  if (!isnan(latestSensor.temperature))
  {
    if (latestSensor.temperature >= static_cast<float>(slot.fanTempThreshold + 2))
    {
      fan = fan < 80 ? 80 : fan;
    }
    else if (latestSensor.temperature >= static_cast<float>(slot.fanTempThreshold))
    {
      fan = fan < 60 ? 60 : fan;
    }
  }
  return fan;
}

static void applyPresetSchedule(bool force)
{
  if (!activePreset.active || activePreset.slotCount == 0 || presetPaused)
  {
    return;
  }

  uint32_t now = millis();
  if (!force && lastPresetApplyMs != 0 && now - lastPresetApplyMs < 30000)
  {
    return;
  }

  int8_t slotIndex = findPresetSlot(currentMinuteOfDay());
  if (slotIndex < 0)
  {
    return;
  }

  const PresetSlot &slot = activePreset.slots[slotIndex];
  uint8_t led = computePresetLed(slot);
  uint8_t fan = computePresetFan(slot);

  if (!force && slotIndex == activePreset.lastSlot && led == activePreset.lastLed && fan == activePreset.lastFan)
  {
    lastPresetApplyMs = now;
    return;
  }

  JsonDocument doc;
  doc["source"] = "preset_schedule";
  doc["command_type"] = "preset_apply";
  doc["run_mode"] = "preset";
  doc["preset_id"] = activePreset.presetId;
  doc["preset_name"] = activePreset.presetName;
  doc["preset_slot"] = slotIndex;
  doc["target_lux"] = slot.targetLux;
  doc["led_pwm1"] = led;
  doc["led_pwm2"] = led;
  doc["led_pwm3"] = led;
  doc["fan_pwm"] = fan;
  doc["relay1"] = slot.relay1;
  doc["relay2"] = slot.relay2;
  doc["relay3"] = slot.relay3;
  doc["received_ms"] = now;

  serializeJson(doc, Serial1);
  Serial1.print('\n');

  activePreset.lastSlot = slotIndex;
  activePreset.lastLed = led;
  activePreset.lastFan = fan;
  lastPresetApplyMs = now;

  Serial.print("Preset applied slot=");
  Serial.print(slotIndex);
  Serial.print(" led=");
  Serial.print(led);
  Serial.print(" fan=");
  Serial.println(fan);
}

static bool loadPresetSchedule(JsonDocument &commandDoc)
{
  JsonObject payload = commandDoc["payload"].as<JsonObject>();
  if (payload.isNull())
  {
    return false;
  }

  JsonArray slots = payload["slots"].as<JsonArray>();
  if (slots.isNull() || slots.size() == 0)
  {
    return false;
  }

  memset(&activePreset, 0, sizeof(activePreset));
  snprintf(activePreset.presetId, sizeof(activePreset.presetId), "%s", payload["preset_id"] | "preset");
  snprintf(activePreset.presetName, sizeof(activePreset.presetName), "%s", payload["preset_name"] | "preset");
  activePreset.slotCount = slots.size() > 12 ? 12 : static_cast<uint8_t>(slots.size());
  activePreset.lastSlot = -1;
  activePreset.lastLed = 255;
  activePreset.lastFan = 255;

  for (uint8_t index = 0; index < activePreset.slotCount; index++)
  {
    JsonObject item = slots[index].as<JsonObject>();
    PresetSlot &slot = activePreset.slots[index];
    slot.startMin = item["start_min"] | parseMinuteOfDay(item["start"] | "", static_cast<uint16_t>(index * 120));
    slot.endMin = item["end_min"] | parseMinuteOfDay(item["end"] | "", static_cast<uint16_t>(((index + 1) * 120) % 1440));
    slot.targetLux = item["target_lux"] | 0;
    slot.ledMax = item["led_max"] | 0;
    slot.fanPwm = item["fan_pwm"] | 0;
    slot.fanTempThreshold = item["fan_temp_threshold"] | 30;
    slot.relay1 = item["relay1"] | 0;
    slot.relay2 = item["relay2"] | 0;
    slot.relay3 = item["relay3"] | 0;
  }

  activePreset.active = true;
  presetPaused = false;
  lastPresetApplyMs = 0;
  Serial.print("Preset schedule loaded: ");
  Serial.print(activePreset.presetId);
  Serial.print(" slots=");
  Serial.println(activePreset.slotCount);
  applyPresetSchedule(true);
  return true;
}

static void forwardControlCommandToStm32(JsonDocument &commandDoc)
{
  const char *commandType = commandDoc["command_type"] | "";
  JsonObject payload = commandDoc["payload"].as<JsonObject>();
  JsonDocument out;

  out["source"] = "mqtt";
  out["command_type"] = commandType;
  out["cmd_id"] = commandDoc["cmd_id"] | "";
  out["received_ms"] = millis();

  if (!payload.isNull())
  {
    for (JsonPair kv : payload)
    {
      out[kv.key()] = kv.value();
    }
  }

  // 预设暂停时，将手动执行器命令改写为 preset_control，绕过 STM32 的预设模式封锁
  if (presetPaused && (strcmp(commandType, "fan_pwm") == 0 ||
                       strcmp(commandType, "lighting") == 0 ||
                       strcmp(commandType, "relay") == 0 ||
                       strcmp(commandType, "manual_control") == 0))
  {
    out["command_type"] = "preset_control";
  }

  if (strcmp(commandType, "run_mode") == 0)
  {
    const char *runMode = out["run_mode"] | "";
    if (strcmp(runMode, "manual") == 0 || strcmp(runMode, "auto") == 0)
    {
      activePreset.active = false;
      activePreset.slotCount = 0;
      presetPaused = false;
    }
  }

  serializeJson(out, Serial1);
  Serial1.print('\n');
  Serial.print("Forwarded command to STM32: ");
  serializeJson(out, Serial);
  Serial.println();
}

static void ensureWifi()
{
  if (!configLooksReady() || configPortalActive)
  {
    return;
  }

  uint32_t now = millis();

  if (WiFi.status() == WL_CONNECTED)
  {
    if (!wifiWasConnected)
    {
      Serial.print("WiFi connected, ip=");
      Serial.println(WiFi.localIP());
    }
    wifiConnecting = false;
    wifiWasConnected = true;
    return;
  }

  wifiWasConnected = false;

  if (wifiConnecting)
  {
    if (now - wifiConnectStartMs >= WIFI_CONNECT_TIMEOUT_MS)
    {
      wifiConnecting = false;
      startConfigPortal("WiFi 连接失败，请重新选择 WiFi 或检查密码");
    }
    return;
  }

  if (savedWifiSsid.length() == 0)
  {
    startConfigPortal("没有保存 WiFi，请在此页面完成配网");
    return;
  }

  if (lastWifiAttemptMs != 0 && now - lastWifiAttemptMs < WIFI_RETRY_INTERVAL_MS)
  {
    return;
  }

  lastWifiAttemptMs = now;
  startStationConnect("正在连接已保存 WiFi");
}

static void reportNetworkStatus()
{
  uint32_t now = millis();
  if (now - lastNetworkStatusMs < 5000)
  {
    return;
  }

  lastNetworkStatusMs = now;
  Serial.print("NET status: wifi=");
  Serial.print(static_cast<int>(WiFi.status()));
  if (WiFi.status() == WL_CONNECTED)
  {
    Serial.print(" ip=");
    Serial.print(WiFi.localIP());
    Serial.print(" rssi=");
    Serial.print(WiFi.RSSI());
  }
  Serial.print(" mqtt=");
  Serial.print(mqttClient.connected() ? "connected" : "disconnected");
  if (!mqttClient.connected())
  {
    Serial.print(" mqtt_state=");
    Serial.print(mqttClient.state());
  }
  Serial.println();
}

static void mqttCallback(char *topic, uint8_t *payload, unsigned int length)
{
  Serial.print("MQTT command received on ");
  Serial.print(topic);
  Serial.print(": ");

  if (length >= MQTT_PACKET_MAX - 2)
  {
    Serial.println("payload too large, dropped");
    return;
  }

  char command[MQTT_PACKET_MAX];
  memcpy(command, payload, length);
  command[length] = '\0';
  Serial.println(command);

  JsonDocument doc;
  DeserializationError error = deserializeJson(doc, command);
  if (error)
  {
    Serial.print("Invalid command JSON: ");
    Serial.println(error.c_str());
    return;
  }

  const char *commandType = doc["command_type"] | "";
  if (strcmp(commandType, "preset_schedule") == 0)
  {
    if (!loadPresetSchedule(doc))
    {
      Serial.println("Invalid preset_schedule payload, dropped");
    }
    return;
  }

  if (strcmp(commandType, "preset_pause") == 0)
  {
    presetPaused = true;
    JsonDocument offCmd;
    offCmd["source"] = "preset_pause";
    offCmd["command_type"] = "preset_control";
    offCmd["received_ms"] = millis();
    offCmd["fan_pwm"] = 0;
    offCmd["led_pwm1"] = 0;
    offCmd["led_pwm2"] = 0;
    offCmd["led_pwm3"] = 0;
    offCmd["relay1"] = 0;
    offCmd["relay2"] = 0;
    offCmd["relay3"] = 0;
    serializeJson(offCmd, Serial1);
    Serial1.print('\n');
    Serial.println("Preset paused, all actuators off");
    return;
  }

  if (strcmp(commandType, "preset_resume") == 0)
  {
    presetPaused = false;
    lastPresetApplyMs = 0;
    applyPresetSchedule(true);
    Serial.println("Preset resumed");
    return;
  }

  forwardControlCommandToStm32(doc);
}

static void ensureMqtt()
{
  if (configPortalActive || WiFi.status() != WL_CONNECTED || mqttClient.connected())
  {
    return;
  }

  if (!ntpConfigured)
  {
    configTime(8 * 3600, 0, "ntp.aliyun.com", "pool.ntp.org", "time.nist.gov");
    ntpConfigured = true;
    Serial.println("NTP time sync configured");
  }

  uint32_t now = millis();
  if (now - lastMqttAttemptMs < 5000)
  {
    return;
  }

  lastMqttAttemptMs = now;
  Serial.print("Connecting MQTT ");
  Serial.print(CK_MQTT_HOST);
  Serial.print(':');
  Serial.println(CK_MQTT_PORT);

  bool connected = false;
  if (strlen(CK_MQTT_USERNAME) > 0)
  {
    connected = mqttClient.connect(mqttClientId, CK_MQTT_USERNAME, CK_MQTT_PASSWORD);
  }
  else
  {
    connected = mqttClient.connect(mqttClientId);
  }

  if (!connected)
  {
    Serial.print("MQTT connect failed, state=");
    Serial.println(mqttClient.state());
    return;
  }

  Serial.println("MQTT connected");
  lastHeartbeatPublishMs = 0;
  if (mqttClient.subscribe(commandTopic, 1))
  {
    Serial.print("Subscribed command topic: ");
    Serial.println(commandTopic);
  }
  else
  {
    Serial.println("Subscribe command topic failed");
  }

  if (mqttClient.subscribe(legacyCommandTopic, 1))
  {
    Serial.print("Subscribed legacy command topic: ");
    Serial.println(legacyCommandTopic);
  }
  else
  {
    Serial.println("Subscribe legacy command topic failed");
  }
}

static bool parseStm32SensorLine(const char *line, SensorSnapshot &snapshot)
{
  JsonDocument doc;
  DeserializationError error = deserializeJson(doc, line);
  if (error)
  {
    Serial.print("STM32 JSON parse failed: ");
    Serial.println(error.c_str());
    return false;
  }

  auto readOkFlag = [](JsonVariantConst value) -> bool {
    if (value.isNull())
    {
      return false;
    }
    if (value.is<bool>())
    {
      return value.as<bool>();
    }
    if (value.is<int>())
    {
      return value.as<int>() != 0;
    }
    if (value.is<const char *>())
    {
      const char *text = value.as<const char *>();
      return strcmp(text, "1") == 0 || strcmp(text, "true") == 0 || strcmp(text, "ok") == 0;
    }
    return false;
  };

  snapshot.hasBh1750 = readOkFlag(doc["bh1750_ok"]);
  snapshot.hasSht31 = readOkFlag(doc["sht31_ok"]);
  snapshot.hasBmp280 = readOkFlag(doc["bmp280_ok"]);
  snapshot.hasDs18b20 = readOkFlag(doc["ds18b20_ok"]);
  snprintf(snapshot.runMode, sizeof(snapshot.runMode), "%s", doc["run_mode"] | "auto");
  snprintf(snapshot.presetId, sizeof(snapshot.presetId), "%s", doc["preset_id"] | "");
  snapshot.presetSlot = doc["preset_slot"] | -1;
  snapshot.targetLux = doc["target_lux"] | 0;
  snapshot.offlineLogging = doc["offline_logging"] | 0;
  snapshot.mqttDownMs = doc["mqtt_down_ms"] | 0;
  snapshot.tfReady = doc["tf_ready"].isNull() ? -1 : (doc["tf_ready"] | 0);
  snapshot.tfCount = doc["tf_count"] | 0;
  snapshot.tfErrors = doc["tf_errors"] | 0;
  snapshot.tfStage = doc["tf_stage"] | 0;
  snapshot.tfErr = doc["tf_err"] | 0;
  snapshot.tfFile = doc["tf_file"] | 0;
  snapshot.tfFileCount = doc["tf_file_count"] | 0;
  snapshot.alarmBuzzerRequested = doc["alarm_buzzer_requested"] | 0;
  snapshot.alarmBuzzerSilenced = doc["alarm_buzzer_silenced"] | 0;
  snapshot.alarmBuzzerOutput = doc["alarm_buzzer_output"] | 0;

  if (!doc["temperature"].isNull())
  {
    snapshot.temperature = doc["temperature"].as<float>();
  }
  else if (snapshot.hasSht31)
  {
    snapshot.temperature = (doc["temp_x100"] | 0) / 100.0f;
  }

  if (!doc["humidity"].isNull())
  {
    snapshot.humidity = doc["humidity"].as<float>();
  }
  else if (snapshot.hasSht31)
  {
    snapshot.humidity = (doc["humi_x100"] | 0) / 100.0f;
  }

  if (!doc["light"].isNull())
  {
    snapshot.light = doc["light"].as<float>();
  }
  else if (snapshot.hasBh1750)
  {
    snapshot.light = (doc["lux_x10"] | 0) / 10.0f;
  }

  if (!doc["ds18b20"].isNull())
  {
    snapshot.ds18b20 = doc["ds18b20"].as<float>();
  }
  else if (snapshot.hasDs18b20)
  {
    snapshot.ds18b20 = (doc["ext_temp_x100"] | 0) / 100.0f;
  }

  if (snapshot.hasBmp280)
  {
    snapshot.bmpTemperature = (doc["bmp_temp_x100"] | 0) / 100.0f;
    snapshot.pressurePa = doc["press_pa"] | 0;
  }

  snapshot.co2 = doc["co2"].isNull() ? NAN : doc["co2"].as<float>();
  snapshot.nh3 = doc["nh3"].isNull() ? NAN : doc["nh3"].as<float>();
  snapshot.ledPwm1 = doc["led_pwm1"].isNull() ? NAN : doc["led_pwm1"].as<float>();
  snapshot.ledPwm2 = doc["led_pwm2"].isNull() ? NAN : doc["led_pwm2"].as<float>();
  snapshot.ledPwm3 = doc["led_pwm3"].isNull() ? NAN : doc["led_pwm3"].as<float>();
  snapshot.fanPwm = doc["fan_pwm"].isNull() ? NAN : doc["fan_pwm"].as<float>();
  snapshot.relay1 = doc["relay1"].isNull() ? -1 : (doc["relay1"] | 0);
  snapshot.relay2 = doc["relay2"].isNull() ? -1 : (doc["relay2"] | 0);
  snapshot.relay3 = doc["relay3"].isNull() ? -1 : (doc["relay3"] | 0);

  snapshot.updatedAtMs = millis();
  lastStm32DataMs = snapshot.updatedAtMs;
  return true;
}

static void writeNumberOrNull(JsonDocument &doc, const char *key, float value)
{
  if (isnan(value))
  {
    doc[key] = nullptr;
    return;
  }

  doc[key] = roundf(value * 100.0f) / 100.0f;
}

static bool publishTelemetry(const SensorSnapshot &snapshot)
{
  if (!mqttClient.connected())
  {
    Serial.println("MQTT not connected, telemetry skipped");
    return false;
  }

  JsonDocument doc;
  doc["device_id"] = CK_DEVICE_ID;
  doc["wifi_status"] = WiFi.status() == WL_CONNECTED ? "connected" : "disconnected";
  doc["run_mode"] = snapshot.runMode;
  doc["preset_id"] = snapshot.presetId;
  doc["preset_slot"] = snapshot.presetSlot;
  doc["target_lux"] = snapshot.targetLux;
  doc["offline_logging"] = snapshot.offlineLogging;
  doc["mqtt_down_ms"] = snapshot.mqttDownMs;

  if (snapshot.tfReady < 0)
  {
    doc["tf_ready"] = nullptr;
  }
  else
  {
    doc["tf_ready"] = snapshot.tfReady;
  }
  doc["tf_count"] = snapshot.tfCount;
  doc["tf_errors"] = snapshot.tfErrors;
  doc["tf_stage"] = snapshot.tfStage;
  doc["tf_err"] = snapshot.tfErr;
  doc["tf_file"] = snapshot.tfFile;
  doc["tf_file_count"] = snapshot.tfFileCount;
  doc["alarm_buzzer_requested"] = snapshot.alarmBuzzerRequested;
  doc["alarm_buzzer_silenced"] = snapshot.alarmBuzzerSilenced;
  doc["alarm_buzzer_output"] = snapshot.alarmBuzzerOutput;

  writeNumberOrNull(doc, "temperature", snapshot.temperature);
  writeNumberOrNull(doc, "humidity", snapshot.humidity);
  writeNumberOrNull(doc, "light", snapshot.light);
  writeNumberOrNull(doc, "pressure_pa", snapshot.pressurePa);
  writeNumberOrNull(doc, "co2", snapshot.co2);
  writeNumberOrNull(doc, "nh3", snapshot.nh3);
  writeNumberOrNull(doc, "ds18b20", snapshot.ds18b20);
  writeNumberOrNull(doc, "led_pwm1", snapshot.ledPwm1);
  writeNumberOrNull(doc, "led_pwm2", snapshot.ledPwm2);
  writeNumberOrNull(doc, "led_pwm3", snapshot.ledPwm3);
  writeNumberOrNull(doc, "fan_pwm", snapshot.fanPwm);

  if (snapshot.relay1 < 0)
  {
    doc["relay1"] = nullptr;
  }
  else
  {
    doc["relay1"] = snapshot.relay1;
  }

  if (snapshot.relay2 < 0)
  {
    doc["relay2"] = nullptr;
  }
  else
  {
    doc["relay2"] = snapshot.relay2;
  }

  if (snapshot.relay3 < 0)
  {
    doc["relay3"] = nullptr;
  }
  else
  {
    doc["relay3"] = snapshot.relay3;
  }

  char payload[MQTT_PACKET_MAX];
  size_t payloadLen = serializeJson(doc, payload, sizeof(payload));
  if (payloadLen == 0 || payloadLen >= sizeof(payload))
  {
    Serial.println("Telemetry JSON serialization failed");
    return false;
  }

  bool okStandard = mqttClient.publish(telemetryTopic, reinterpret_cast<const uint8_t *>(payload), payloadLen, false);
  bool okLegacy = mqttClient.publish(legacyTelemetryTopic, reinterpret_cast<const uint8_t *>(payload), payloadLen, false);
  Serial.print(okStandard || okLegacy ? "Telemetry published: " : "Telemetry publish failed: ");
  Serial.println(payload);
  return okStandard || okLegacy;
}

static void publishHeartbeatIfNeeded()
{
  if (!mqttClient.connected())
  {
    return;
  }

  if (latestSensor.updatedAtMs == 0)
  {
    return;
  }

  uint32_t now = millis();
  if (lastHeartbeatPublishMs != 0 && now - lastHeartbeatPublishMs < MQTT_HEARTBEAT_INTERVAL_MS)
  {
    return;
  }

  lastHeartbeatPublishMs = now;
  publishTelemetry(latestSensor);
}

static void handleStm32Line(const char *line)
{
  Serial.print("\nSTM32 LINE: ");
  Serial.println(line);

  JsonDocument commandDoc;
  DeserializationError commandError = deserializeJson(commandDoc, line);
  if (!commandError)
  {
    const char *type = commandDoc["type"] | "";
    if (strcmp(type, "wifi_config") == 0)
    {
      const char *action = commandDoc["action"] | "";
      handleWifiConfigCommand(action);
      return;
    }
  }

  uint32_t previousStm32DataMs = lastStm32DataMs;
  SensorSnapshot parsed;
  if (!parseStm32SensorLine(line, parsed))
  {
    return;
  }

  uint32_t now = millis();
  if (previousStm32DataMs == 0 || now - previousStm32DataMs > 3000)
  {
    gapDefaultStateSent = false;
  }

  latestSensor = parsed;
  if (activePreset.active && !presetPaused)
  {
    applyPresetSchedule(false);
  }

  Serial.print("STM32 parsed: temp=");
  Serial.print(latestSensor.temperature);
  Serial.print(" hum=");
  Serial.print(latestSensor.humidity);
  Serial.print(" light=");
  Serial.print(latestSensor.light);
  Serial.print(" ds18b20=");
  Serial.print(latestSensor.ds18b20);
  Serial.print(" mqtt=");
  Serial.println(mqttClient.connected() ? "connected" : "disconnected");

  if (lastTelemetryPublishMs == 0 || now - lastTelemetryPublishMs >= CK_TELEMETRY_INTERVAL_MS)
  {
    lastTelemetryPublishMs = now;
    publishTelemetry(latestSensor);
  }
}

static void pollStm32Uart()
{
  while (Serial1.available() > 0)
  {
    char ch = static_cast<char>(Serial1.read());

#if DEBUG_STM32_RAW_BYTES
    uint8_t byteValue = static_cast<uint8_t>(ch);
    if (!stm32RawLineOpen)
    {
      Serial.print("STM32 RAW:");
      stm32RawLineOpen = true;
    }
    Serial.print(' ');
    if (byteValue < 0x10)
    {
      Serial.print('0');
    }
    Serial.print(byteValue, HEX);
    Serial.print('(');
    if (byteValue >= 32 && byteValue <= 126)
    {
      Serial.print(ch);
    }
    else if (ch == '\r')
    {
      Serial.print("\\r");
    }
    else if (ch == '\n')
    {
      Serial.print("\\n");
    }
    else
    {
      Serial.print('.');
    }
    Serial.print(')');
#endif

    if (ch == '\r')
    {
      continue;
    }

    if (ch == '\n')
    {
#if DEBUG_STM32_RAW_BYTES
      stm32RawLineOpen = false;
#endif
      rxLine[rxLen] = '\0';
      if (rxLen > 0)
      {
        handleStm32Line(rxLine);
      }
      rxLen = 0;
      continue;
    }

    if (rxLen < (RX_LINE_MAX - 1))
    {
      rxLine[rxLen++] = ch;
    }
    else
    {
      rxLen = 0;
      Serial.println("STM32 JSON line too long, dropped");
    }
  }
}

static void reportStm32UartStatus()
{
  uint32_t now = millis();
  if (lastStm32DataMs != 0 || now < 8000 || now - lastStm32WarningMs < 5000)
  {
    return;
  }

  lastStm32WarningMs = now;
  Serial.println("No STM32 UART data yet. Check STM32 PC10/TX -> ESP32 IO48/RX, GND, and USART3 115200.");
}

static void initStm32ControlPins()
{
  pinMode(STM32_BOOT0_CTRL_PIN, OUTPUT);
  digitalWrite(STM32_BOOT0_CTRL_PIN, LOW);

  // Keep NRST high impedance in normal mode. Drive it low only during future OTA/reset flows.
  pinMode(STM32_NRST_CTRL_PIN, INPUT_PULLUP);
}

void setup()
{
  Serial.begin(115200);
  Serial1.begin(STM32_UART_BAUD, SERIAL_8N1, STM32_UART_RX_PIN, STM32_UART_TX_PIN);

  initStm32ControlPins();
  statusPixel.begin();
  statusPixel.clear();
  statusPixel.show();

  snprintf(telemetryTopic, sizeof(telemetryTopic), "chicken_house/%s/data", CK_DEVICE_ID);
  snprintf(legacyTelemetryTopic, sizeof(legacyTelemetryTopic), "chicken-house/%s/telemetry", CK_DEVICE_ID);
  snprintf(commandTopic, sizeof(commandTopic), "chicken_house/%s/cmd", CK_DEVICE_ID);
  snprintf(legacyCommandTopic, sizeof(legacyCommandTopic), "chicken-house/%s/commands", CK_DEVICE_ID);
  snprintf(mqttClientId, sizeof(mqttClientId), "ck-s3-%s-%08x", CK_DEVICE_ID, static_cast<unsigned int>(ESP.getEfuseMac()));

  mqttClient.setServer(CK_MQTT_HOST, CK_MQTT_PORT);
  mqttClient.setCallback(mqttCallback);
  mqttClient.setBufferSize(MQTT_PACKET_MAX);
  mqttClient.setKeepAlive(30);

  delay(500);
  Serial.println("ESP32-S3 smart coop MQTT bridge started");
  Serial.print("Device ID: ");
  Serial.println(CK_DEVICE_ID);
  Serial.print("Telemetry topic: ");
  Serial.println(telemetryTopic);
  Serial.print("Legacy telemetry topic: ");
  Serial.println(legacyTelemetryTopic);
  Serial.print("Command topic: ");
  Serial.println(commandTopic);
  Serial.print("Legacy command topic: ");
  Serial.println(legacyCommandTopic);

  if (!configLooksReady())
  {
    Serial.println("MQTT config is incomplete.");
  }

  loadSavedWifiConfig();
  if (savedWifiSsid.length() > 0)
  {
    startStationConnect("启动时连接已保存 WiFi");
  }
  else
  {
    startConfigPortal("没有保存 WiFi，请在此页面完成配网");
  }

  delay(300);
  sendDefaultActuatorStateToStm32();
}

void loop()
{
  processConfigPortal();
  ensureWifi();
  ensureMqtt();
  mqttClient.loop();
  sendMqttStatusToStm32();
  applyPresetSchedule(false);
  publishHeartbeatIfNeeded();
  pollStm32Uart();
  if (lastStm32DataMs != 0)
  {
    uint32_t now = millis();
    if ((now - lastStm32DataMs > 3000) && !gapDefaultStateSent)
    {
      Serial.println("STM32 data gap detected, sending default actuator state");
      sendDefaultActuatorStateToStm32();
    }
  }
  reportStm32UartStatus();
  reportNetworkStatus();
  updateStatusLed();
}
