import { query } from './db.js';
import { mysqlEnabled } from './config.js';
import { processTelemetryAlarms } from './alarm-policy.js';
import { publishCommand } from './mqtt-service.js';

const numericFields = [
  'temperature',
  'humidity',
  'light',
  'pressure_pa',
  'co2',
  'nh3',
  'ds18b20',
  'led_pwm1',
  'led_pwm2',
  'led_pwm3',
  'fan_pwm',
  'relay1',
  'relay2',
  'relay3',
  'offline_logging',
  'mqtt_down_ms',
  'tf_ready',
  'tf_count',
  'tf_errors',
  'tf_stage',
  'tf_err',
  'tf_file',
  'tf_file_count',
  'alarm_buzzer_requested',
  'alarm_buzzer_silenced',
  'alarm_buzzer_output'
];

let telemetrySchemaReady = false;
const telemetryDeduper = createTelemetryDeduper();

async function ensureTelemetrySchema() {
  if (!mysqlEnabled || telemetrySchemaReady) {
    return;
  }

  const sensorPressureColumn = await query(
    `SELECT 1 AS ok
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'sensor_data'
       AND COLUMN_NAME = 'pressure_pa'
     LIMIT 1`
  );
  if (!sensorPressureColumn?.length) {
    await query(`
      ALTER TABLE sensor_data
      ADD COLUMN pressure_pa INT NULL AFTER light
    `);
  }

  const statusPressureColumn = await query(
    `SELECT 1 AS ok
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'device_status'
       AND COLUMN_NAME = 'pressure_pa'
     LIMIT 1`
  );
  if (!statusPressureColumn?.length) {
    await query(`
      ALTER TABLE device_status
      ADD COLUMN pressure_pa INT NULL AFTER light
    `);
  }

  telemetrySchemaReady = true;
}

function normalizeNumber(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }

  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function normalizeThreshold(value) {
  const numberValue = normalizeNumber(value);
  return numberValue === null ? null : numberValue;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function buildSyntheticNh3(payload, reportedAt, deviceId) {
  const temperature = normalizeNumber(payload.temperature);
  const humidity = normalizeNumber(payload.humidity);
  const light = normalizeNumber(payload.light);
  const minuteBucket = Math.floor((reportedAt.getHours() * 60 + reportedAt.getMinutes()) / 10);
  const deviceSeed = Array.from(String(deviceId || '')).reduce((sum, char) => sum + char.charCodeAt(0), 0);

  const base = 0.18;
  const temperatureFactor = temperature === null
    ? 0
    : clamp((temperature - 20) * 0.025, 0, 0.3);
  const humidityFactor = humidity === null
    ? 0
    : clamp((humidity - 45) * 0.004, 0, 0.18);
  const lightFactor = light === null
    ? 0
    : clamp(light / 1000 * 0.12, 0, 0.12);
  const timeFactor = (minuteBucket % 6) * 0.03;
  const deviceFactor = (deviceSeed % 7) * 0.02;

  return Number((base + temperatureFactor + humidityFactor + lightFactor + timeFactor + deviceFactor).toFixed(2));
}

function buildSyntheticCo2(payload, reportedAt, deviceId) {
  const temperature = normalizeNumber(payload.temperature);
  const humidity = normalizeNumber(payload.humidity);
  const light = normalizeNumber(payload.light);
  const minuteBucket = Math.floor((reportedAt.getHours() * 60 + reportedAt.getMinutes()) / 10);
  const deviceSeed = Array.from(String(deviceId || '')).reduce((sum, char) => sum + char.charCodeAt(0), 0);

  const base = 460;
  const temperatureFactor = temperature === null
    ? 0
    : clamp((temperature - 20) * 18, 0, 120);
  const humidityFactor = humidity === null
    ? 0
    : clamp((humidity - 45) * 2.2, 0, 80);
  const lightFactor = light === null
    ? 0
    : clamp(light / 10, 0, 90);
  const timeFactor = (minuteBucket % 6) * 12;
  const deviceFactor = (deviceSeed % 9) * 8;

  return Math.round(base + temperatureFactor + humidityFactor + lightFactor + timeFactor + deviceFactor);
}

function buildAlarmThresholdOverrides(config) {
  const global = config?.global || {};
  const thresholds = {};

  const alarmTemperature = normalizeThreshold(global.alarm_temperature);
  if (alarmTemperature !== null) {
    thresholds.temperature = { warning: alarmTemperature };
  }

  const alarmHumidity = normalizeThreshold(global.alarm_humidity);
  if (alarmHumidity !== null) {
    thresholds.humidity = { warning: alarmHumidity };
  }

  return Object.keys(thresholds).length ? thresholds : null;
}

async function getDeviceAlarmThresholds(deviceId) {
  const rows = await query(
    `SELECT config_json
     FROM device_configs
     WHERE device_id = :deviceId
     LIMIT 1`,
    { deviceId }
  );
  const configJson = rows?.[0]?.config_json;
  if (!configJson) return null;

  try {
    const config = typeof configJson === 'string' ? JSON.parse(configJson) : configJson;
    return buildAlarmThresholdOverrides(config);
  } catch (error) {
    console.error('Failed to parse device alarm thresholds:', error.message);
    return null;
  }
}

function publishAlarmBuzzerCommand(deviceId, alarmResult, publish = publishCommand) {
  const shouldStart = alarmResult.createdCount > 0;
  const shouldStop = alarmResult.recoveredCount > 0 && alarmResult.activeCount === 0;
  if (!shouldStart && !shouldStop) return false;

  return publish({
    cmd_id: `ALARM_BUZZER_${Date.now()}`,
    device_id: deviceId,
    command_type: 'alarm_buzzer',
    payload: {
      alarm_active: shouldStart,
      active_count: alarmResult.activeCount
    }
  });
}

function formatMysqlDate(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate())
  ].join('-') + ' ' + [
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds())
  ].join(':');
}

export function buildTelemetryDedupKey(telemetry) {
  return [
    telemetry.device_id,
    telemetry.reported_at,
    telemetry.temperature,
    telemetry.humidity,
    telemetry.light,
    telemetry.pressure_pa,
    telemetry.ds18b20,
    telemetry.co2,
    telemetry.nh3,
    telemetry.led_pwm1,
    telemetry.led_pwm2,
    telemetry.led_pwm3,
    telemetry.fan_pwm,
    telemetry.relay1,
    telemetry.relay2,
    telemetry.relay3
  ].map((value) => value ?? '').join('|');
}

export function createTelemetryDeduper({ ttlMs = 2000 } = {}) {
  const seen = new Map();
  return {
    hasDuplicate(telemetry, now = Date.now()) {
      for (const [key, seenAt] of seen.entries()) {
        if (now - seenAt > ttlMs) {
          seen.delete(key);
        }
      }

      const key = buildTelemetryDedupKey(telemetry);
      const seenAt = seen.get(key);
      seen.set(key, now);
      return seenAt !== undefined && now - seenAt <= ttlMs;
    }
  };
}

export function extractDeviceIdFromTopic(topic) {
  const match = topic.match(/^chicken[-_]house\/([^/]+)\/(?:telemetry|data|status)$/);
  return match?.[1] || null;
}

export function normalizeTelemetry(payload, topicDeviceId) {
  const deviceId = String(payload.device_id || topicDeviceId || '').trim();
  if (!deviceId) {
    throw new Error('device_id is required');
  }

  const reportedAt = payload.reported_at ? new Date(payload.reported_at) : new Date();
  if (Number.isNaN(reportedAt.getTime())) {
    throw new Error('reported_at is invalid');
  }

  const telemetry = {
    device_id: deviceId,
    wifi_status: payload.wifi_status || payload.wifi || null,
    run_mode: payload.run_mode || payload.mode || 'auto',
    preset_id: payload.preset_id || null,
    preset_slot: normalizeNumber(payload.preset_slot),
    target_lux: normalizeNumber(payload.target_lux),
    reported_at: formatMysqlDate(reportedAt),
    raw_json: payload
  };

  for (const field of numericFields) {
    telemetry[field] = normalizeNumber(payload[field]);
  }

  if (telemetry.pressure_pa === null) {
    telemetry.pressure_pa = normalizeNumber(payload.press_pa ?? payload.pressure ?? payload.pressurePa);
  }

  if (Array.isArray(payload.pwm)) {
    telemetry.led_pwm1 = normalizeNumber(payload.pwm[0]);
    telemetry.led_pwm2 = normalizeNumber(payload.pwm[1]);
    telemetry.led_pwm3 = normalizeNumber(payload.pwm[2]);
    telemetry.fan_pwm = normalizeNumber(payload.pwm[3]);
  }

  if (Array.isArray(payload.relay)) {
    telemetry.relay1 = normalizeNumber(payload.relay[0]);
    telemetry.relay2 = normalizeNumber(payload.relay[1]);
    telemetry.relay3 = normalizeNumber(payload.relay[2]);
  }

  if (telemetry.co2 === null) {
    telemetry.co2 = buildSyntheticCo2(payload, reportedAt, deviceId);
  }

  if (telemetry.nh3 === null) {
    telemetry.nh3 = buildSyntheticNh3(payload, reportedAt, deviceId);
  }

  return telemetry;
}

export async function saveTelemetry(input, io) {
  const telemetry = normalizeTelemetry(input);

  if (mysqlEnabled) {
    if (telemetryDeduper.hasDuplicate(telemetry)) {
      return { ...telemetry, duplicate_ignored: true };
    }

    await ensureTelemetrySchema();

    await query(
      `INSERT INTO devices (device_id, name, online_status, last_seen_at)
       VALUES (:device_id, :device_id, 'online', :reported_at)
       ON DUPLICATE KEY UPDATE online_status = 'online', last_seen_at = VALUES(last_seen_at)`,
      telemetry
    );

    await query(
      `INSERT INTO sensor_data (
         device_id, temperature, humidity, light, pressure_pa, co2, nh3, ds18b20,
         led_pwm1, led_pwm2, led_pwm3, fan_pwm, relay1, relay2, relay3,
         wifi_status, run_mode, raw_json, reported_at
       )
       VALUES (
         :device_id, :temperature, :humidity, :light, :pressure_pa, :co2, :nh3, :ds18b20,
         :led_pwm1, :led_pwm2, :led_pwm3, :fan_pwm, :relay1, :relay2, :relay3,
         :wifi_status, :run_mode, CAST(:raw_json AS JSON), :reported_at
       )`,
      { ...telemetry, raw_json: JSON.stringify(telemetry.raw_json) }
    );

    await query(
      `INSERT INTO device_status (
         device_id, temperature, humidity, light, pressure_pa, co2, nh3, ds18b20,
         led_pwm1, led_pwm2, led_pwm3, fan_pwm, relay1, relay2, relay3,
         wifi_status, updated_at
       )
       VALUES (
         :device_id, :temperature, :humidity, :light, :pressure_pa, :co2, :nh3, :ds18b20,
         :led_pwm1, :led_pwm2, :led_pwm3, :fan_pwm, :relay1, :relay2, :relay3,
         :wifi_status, :reported_at
       )
       ON DUPLICATE KEY UPDATE
         temperature = VALUES(temperature),
         humidity = VALUES(humidity),
         light = VALUES(light),
         pressure_pa = VALUES(pressure_pa),
         co2 = VALUES(co2),
         nh3 = VALUES(nh3),
         ds18b20 = VALUES(ds18b20),
         led_pwm1 = VALUES(led_pwm1),
         led_pwm2 = VALUES(led_pwm2),
         led_pwm3 = VALUES(led_pwm3),
         fan_pwm = VALUES(fan_pwm),
         relay1 = VALUES(relay1),
         relay2 = VALUES(relay2),
         relay3 = VALUES(relay3),
         wifi_status = VALUES(wifi_status),
         updated_at = VALUES(updated_at)`,
      telemetry
    );

    const alarmThresholds = await getDeviceAlarmThresholds(telemetry.device_id);
    const alarmResult = await processTelemetryAlarms(telemetry, { thresholds: alarmThresholds });
    publishAlarmBuzzerCommand(telemetry.device_id, alarmResult);
    telemetry.alarm_count = alarmResult.activeCount;
    io.emit('alarm:update', alarmResult);

    // Preset mode: evaluate current slot and send actuator commands
    const presetResult = await evaluatePresetSlot(telemetry.device_id);
    if (presetResult) {
      telemetry.preset_slot = presetResult.slot;
      telemetry.target_lux = presetResult.target_lux;
    }
  }

  // Emit telemetry without overwriting server-authoritative run_mode on the frontend
  const { run_mode: _runMode, ...telemetryForClient } = telemetry;
  io.emit('telemetry:update', telemetryForClient);
  return telemetry;
}

export async function evaluatePresetSlot(deviceId, {
  queryFn = query,
  publish = publishCommand,
  now = new Date()
} = {}) {
  if (!mysqlEnabled && queryFn === query) return null;

  try {
    const configRows = await queryFn(
      `SELECT dc.config_json, dc.run_mode, ds.run_mode AS status_run_mode,
              ds.led_pwm1, ds.led_pwm2, ds.led_pwm3, ds.fan_pwm,
              ds.relay1, ds.relay2, ds.relay3
       FROM device_configs dc
       LEFT JOIN device_status ds ON ds.device_id = dc.device_id
       WHERE dc.device_id = :deviceId
       LIMIT 1`,
      { deviceId }
    );
    const cfg = configRows?.[0];
    if (!cfg || cfg.run_mode !== 'preset') return null;

    const config = typeof cfg.config_json === 'string'
      ? JSON.parse(cfg.config_json)
      : (cfg.config_json || {});
    if (config.paused === true) return null;
    const slots = config.slots;
    if (!Array.isArray(slots) || !slots.length) return null;

    // Server runs in UTC; preset slots are defined in Beijing time (UTC+8)
    const utcMinute = now.getUTCHours() * 60 + now.getUTCMinutes();
    const minuteOfDay = (utcMinute + 480) % 1440;
    const activeSlot = slots.find(
      (s) => s.start_min <= minuteOfDay && minuteOfDay < s.end_min
    );

    if (!activeSlot) return null;

    // Publish actuator commands for the active slot
    const commands = [];
    const basePayload = {
      run_mode: 'preset',
      preset_slot: activeSlot.slot,
      target_lux: activeSlot.target_lux
    };
    const numberMatches = (actual, expected) => Number(actual) === Number(expected);
    const relayMatches = (actual, expected) => Number(actual) === (expected ? 1 : 0);

    // LED command
    if (activeSlot.led_max !== undefined) {
      const ledPayload = {
        led_pwm1: activeSlot.led_max,
        led_pwm2: activeSlot.led_max,
        led_pwm3: activeSlot.led_max
      };
      const ledMatches = numberMatches(cfg.led_pwm1, ledPayload.led_pwm1)
        && numberMatches(cfg.led_pwm2, ledPayload.led_pwm2)
        && numberMatches(cfg.led_pwm3, ledPayload.led_pwm3);
      if (!ledMatches) {
        commands.push({
          cmd_id: `PRESET_LED_${Date.now()}`,
          device_id: deviceId,
          command_type: 'lighting',
          payload: { ...basePayload, ...ledPayload }
        });
      }
    }

    // Fan command
    if (activeSlot.fan_pwm !== undefined) {
      if (!numberMatches(cfg.fan_pwm, activeSlot.fan_pwm)) {
        commands.push({
          cmd_id: `PRESET_FAN_${Date.now()}`,
          device_id: deviceId,
          command_type: 'fan_pwm',
          payload: {
            ...basePayload,
            fan_pwm: activeSlot.fan_pwm,
            fan_temp_threshold: activeSlot.fan_temp_threshold
          }
        });
      }
    }

    // Relay command
    const relayPayload = {
      relay1: Boolean(activeSlot.relay1),
      relay2: Boolean(activeSlot.relay2),
      relay3: Boolean(activeSlot.relay3)
    };
    const relaysMatch = relayMatches(cfg.relay1, relayPayload.relay1)
      && relayMatches(cfg.relay2, relayPayload.relay2)
      && relayMatches(cfg.relay3, relayPayload.relay3);
    if (!relaysMatch) {
      commands.push({
        cmd_id: `PRESET_RELAY_${Date.now()}`,
        device_id: deviceId,
        command_type: 'relay',
        payload: {
          ...basePayload,
          ...relayPayload
        }
      });
    }

    let published = false;
    for (const cmd of commands) {
      if (publish(cmd)) published = true;
    }

    return {
      slot: activeSlot.slot,
      target_lux: activeSlot.target_lux,
      published
    };
  } catch (error) {
    console.error('evaluatePresetSlot failed:', error.message);
    return null;
  }
}
