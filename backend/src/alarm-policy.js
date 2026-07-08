import { query } from './db.js';

const DEFAULT_THRESHOLDS = {
  temperature: { warning: 32, critical: 35, unit: '℃', label: '鸡舍温度' },
  humidity: { warning: 80, critical: 90, unit: '%', label: '鸡舍湿度' },
  co2: { warning: 1000, critical: 1500, unit: 'ppm', label: 'CO2' },
  nh3: { warning: 15, critical: 25, unit: 'ppm', label: 'NH3' }
};

let currentThresholds = null;

export function setAlarmThresholds(customThresholds) {
  currentThresholds = customThresholds || null;
}

export function getAlarmThresholds(overridesForRun = null) {
  const base = { ...DEFAULT_THRESHOLDS };
  const thresholdSources = [currentThresholds, overridesForRun].filter(Boolean);
  for (const thresholds of thresholdSources) {
    for (const [metric, overrides] of Object.entries(thresholds)) {
      if (base[metric]) {
        base[metric] = { ...base[metric], ...overrides };
      }
    }
  }
  return base;
}

function getRules(overridesForRun = null) {
  const t = getAlarmThresholds(overridesForRun);
  return [
    { metric: 'temperature', alarm_type: 'temperature_high', ...t.temperature },
    { metric: 'humidity', alarm_type: 'humidity_high', ...t.humidity },
    { metric: 'co2', alarm_type: 'co2_high', ...t.co2 },
    { metric: 'nh3', alarm_type: 'nh3_high', ...t.nh3 }
  ];
}

const SENSOR_FLAGS = [
  { field: 'sht31_ok', label: 'SHT31 温湿度传感器' },
  { field: 'bh1750_ok', label: 'BH1750 光照传感器' },
  { field: 'bmp280_ok', label: 'BMP280 气压传感器' },
  { field: 'ds18b20_ok', label: 'DS18B20 温度传感器' }
];

function toNumber(value) {
  if (value === undefined || value === null || value === '') return null;
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function normalizeRawJson(rawJson) {
  if (!rawJson) return {};
  if (typeof rawJson === 'object') return rawJson;
  try {
    return JSON.parse(rawJson);
  } catch {
    return {};
  }
}

function isFaultValue(value) {
  return value === false || value === 0 || value === '0' || String(value).toLowerCase() === 'false';
}

function buildThresholdMessage(rule, level, value, threshold) {
  const levelText = level === 'critical' ? '严重超限' : '超过预警值';
  return `${rule.label}${levelText}：${value}${rule.unit}，阈值 ${threshold}${rule.unit}`;
}

export function buildAlarmEvents(telemetry, { thresholds = null } = {}) {
  const occurredAt = telemetry.reported_at || new Date();
  const events = [];
  const rules = getRules(thresholds);

  for (const rule of rules) {
    const value = toNumber(telemetry[rule.metric]);
    if (value === null) continue;

    const level = value >= rule.critical ? 'critical' : value >= rule.warning ? 'warning' : null;
    if (!level) continue;

    const threshold = level === 'critical' ? rule.critical : rule.warning;
    events.push({
      device_id: telemetry.device_id,
      alarm_type: rule.alarm_type,
      level,
      metric: rule.metric,
      value,
      threshold_value: threshold,
      message: buildThresholdMessage(rule, level, value, threshold),
      occurred_at: occurredAt
    });
  }

  const rawJson = normalizeRawJson(telemetry.raw_json);
  for (const sensor of SENSOR_FLAGS) {
    if (!(sensor.field in rawJson) || !isFaultValue(rawJson[sensor.field])) continue;
    events.push({
      device_id: telemetry.device_id,
      alarm_type: 'sensor_fault',
      level: 'warning',
      metric: sensor.field,
      value: 0,
      threshold_value: 1,
      message: `${sensor.label}状态异常，请检查采集链路`,
      occurred_at: occurredAt
    });
  }

  return events;
}

function alarmKey(alarm) {
  return `${alarm.metric || ''}:${alarm.alarm_type || ''}`;
}

function getPresentNormalMetrics(telemetry, { thresholds = null } = {}) {
  const rawJson = normalizeRawJson(telemetry.raw_json);
  const normal = new Set();
  const rules = getRules(thresholds);

  for (const rule of rules) {
    if (!(rule.metric in rawJson)) continue;
    const value = toNumber(rawJson[rule.metric]);
    if (value === null) continue;
    if (value < rule.warning) {
      normal.add(rule.metric);
    }
  }

  for (const sensor of SENSOR_FLAGS) {
    if (!(sensor.field in rawJson)) continue;
    if (!isFaultValue(rawJson[sensor.field])) {
      normal.add(sensor.field);
    }
  }

  return normal;
}

export async function processTelemetryAlarms(telemetry, { queryFn = query, thresholds = null } = {}) {
  const events = buildAlarmEvents(telemetry, { thresholds });
  const eventKeys = new Set(events.map(alarmKey));
  const presentNormalMetrics = getPresentNormalMetrics(telemetry, { thresholds });

  const activeRows = await queryFn(
    `SELECT id, device_id, alarm_type, metric
     FROM alarms
     WHERE device_id = :device_id
       AND status = 'unhandled'`,
    { device_id: telemetry.device_id }
  );

  const activeByKey = new Map((activeRows || []).map((row) => [alarmKey(row), row]));

  for (const event of events) {
    if (activeByKey.has(alarmKey(event))) continue;
    await queryFn(
      `INSERT INTO alarms (
         device_id, alarm_type, level, metric, value, threshold_value,
         message, status, occurred_at
       )
       VALUES (
         :device_id, :alarm_type, :level, :metric, :value, :threshold_value,
         :message, 'unhandled', :occurred_at
       )`,
      event
    );
  }

  for (const row of activeRows || []) {
    if (eventKeys.has(alarmKey(row))) continue;
    if (!presentNormalMetrics.has(row.metric)) continue;
    await queryFn(
      `UPDATE alarms
       SET status = 'handled',
           handled_note = '自动恢复',
           handled_at = :handledAt
       WHERE id = :alarmId
         AND status = 'unhandled'`,
      {
        alarmId: row.id,
        handledAt: telemetry.reported_at || new Date()
      }
    );
  }

  const countRows = await queryFn(
    `SELECT COUNT(*) AS active_count
     FROM alarms
     WHERE device_id = :device_id
       AND status = 'unhandled'`,
    { device_id: telemetry.device_id }
  );
  const activeCount = Number(countRows?.[0]?.active_count || 0);

  await queryFn(
    `UPDATE device_status
     SET alarm_count = :activeCount
     WHERE device_id = :device_id`,
    {
      device_id: telemetry.device_id,
      activeCount
    }
  );

  return {
    device_id: telemetry.device_id,
    activeCount,
    createdCount: events.filter((event) => !activeByKey.has(alarmKey(event))).length,
    recoveredCount: (activeRows || []).filter((row) => !eventKeys.has(alarmKey(row))).length,
    events
  };
}
