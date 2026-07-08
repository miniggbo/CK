import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildAlarmEvents,
  processTelemetryAlarms,
  setAlarmThresholds,
  getAlarmThresholds
} from '../src/alarm-policy.js';

test('builds critical and warning alarm events from telemetry thresholds', () => {
  const events = buildAlarmEvents({
    device_id: 'CHICKEN_001',
    temperature: 36.2,
    humidity: 82,
    co2: 1300,
    nh3: 12,
    reported_at: '2026-07-06 10:00:00'
  });

  assert.deepEqual(events.map((event) => [event.metric, event.level]), [
    ['temperature', 'critical'],
    ['humidity', 'warning'],
    ['co2', 'warning']
  ]);
  assert.equal(events[0].alarm_type, 'temperature_high');
  assert.equal(events[0].threshold_value, 35);
});

test('sensor fault flags create warning alarm events', () => {
  const events = buildAlarmEvents({
    device_id: 'CHICKEN_001',
    temperature: 28,
    raw_json: {
      sht31_ok: 0,
      bh1750_ok: true,
      bmp280_ok: false
    }
  });

  assert.deepEqual(events.map((event) => event.metric), ['sht31_ok', 'bmp280_ok']);
  assert.equal(events[0].alarm_type, 'sensor_fault');
});

test('processTelemetryAlarms inserts new alarms, skips duplicates, and auto recovers cleared metrics', async () => {
  const inserted = [];
  const updated = [];
  const activeRows = [
    {
      id: 7,
      device_id: 'CHICKEN_001',
      alarm_type: 'humidity_high',
      metric: 'humidity'
    }
  ];

  async function queryStub(sql, params) {
    if (sql.includes('COUNT(*) AS active_count')) {
      return [{ active_count: 1 }];
    }
    if (sql.includes('FROM alarms') && sql.includes("status = 'unhandled'")) {
      return activeRows;
    }
    if (sql.includes('INSERT INTO alarms')) {
      inserted.push(params);
      return { insertId: inserted.length };
    }
    if (sql.includes("handled_note = '自动恢复'")) {
      updated.push(params);
      return { affectedRows: 1 };
    }
    if (sql.includes('UPDATE device_status')) {
      return { affectedRows: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  }

  const result = await processTelemetryAlarms({
    device_id: 'CHICKEN_001',
    temperature: 36,
    humidity: 60,
    raw_json: { temperature: 36, humidity: 60 },
    reported_at: '2026-07-06 10:00:00'
  }, { queryFn: queryStub });

  assert.equal(inserted.length, 1);
  assert.equal(inserted[0].metric, 'temperature');
  assert.equal(updated.length, 1);
  assert.equal(updated[0].alarmId, 7);
  assert.equal(result.activeCount, 1);
});

test('auto recovery does NOT trigger when metric is missing from telemetry payload', async () => {
  const inserted = [];
  const updated = [];
  const activeRows = [
    {
      id: 8,
      device_id: 'CHICKEN_001',
      alarm_type: 'humidity_high',
      metric: 'humidity'
    },
    {
      id: 9,
      device_id: 'CHICKEN_001',
      alarm_type: 'co2_high',
      metric: 'co2'
    }
  ];

  async function queryStub(sql, params) {
    if (sql.includes('COUNT(*) AS active_count')) {
      return [{ active_count: 2 }];
    }
    if (sql.includes('FROM alarms') && sql.includes("status = 'unhandled'")) {
      return activeRows;
    }
    if (sql.includes('INSERT INTO alarms')) {
      inserted.push(params);
      return { insertId: inserted.length };
    }
    if (sql.includes("handled_note = '自动恢复'")) {
      updated.push(params);
      return { affectedRows: 1 };
    }
    if (sql.includes('UPDATE device_status')) {
      return { affectedRows: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  }

  const result = await processTelemetryAlarms({
    device_id: 'CHICKEN_001',
    temperature: 28,
    raw_json: { temperature: 28 }
  }, { queryFn: queryStub });

  assert.equal(inserted.length, 0);
  assert.equal(updated.length, 0);
  assert.equal(result.activeCount, 2);
});

test('auto recovery only triggers for metrics explicitly present and back to normal', async () => {
  const inserted = [];
  const updated = [];
  const activeRows = [
    {
      id: 10,
      device_id: 'CHICKEN_001',
      alarm_type: 'temperature_high',
      metric: 'temperature'
    },
    {
      id: 11,
      device_id: 'CHICKEN_001',
      alarm_type: 'humidity_high',
      metric: 'humidity'
    },
    {
      id: 12,
      device_id: 'CHICKEN_001',
      alarm_type: 'nh3_high',
      metric: 'nh3'
    }
  ];

  async function queryStub(sql, params) {
    if (sql.includes('COUNT(*) AS active_count')) {
      const recovered = updated.length;
      return [{ active_count: 3 - recovered }];
    }
    if (sql.includes('FROM alarms') && sql.includes("status = 'unhandled'")) {
      return activeRows;
    }
    if (sql.includes('INSERT INTO alarms')) {
      inserted.push(params);
      return { insertId: inserted.length };
    }
    if (sql.includes("handled_note = '自动恢复'")) {
      updated.push(params);
      return { affectedRows: 1 };
    }
    if (sql.includes('UPDATE device_status')) {
      return { affectedRows: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  }

  const result = await processTelemetryAlarms({
    device_id: 'CHICKEN_001',
    temperature: 40,
    humidity: 55,
    co2: 800,
    raw_json: { temperature: 40, humidity: 55, co2: 800 }
  }, { queryFn: queryStub });

  assert.equal(inserted.length, 0);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].alarmId, 11);
  assert.equal(result.activeCount, 2);
});

test('sensor fault auto recovery only when flag is explicitly present and normal', async () => {
  const inserted = [];
  const updated = [];
  const activeRows = [
    {
      id: 13,
      device_id: 'CHICKEN_001',
      alarm_type: 'sensor_fault',
      metric: 'sht31_ok'
    },
    {
      id: 14,
      device_id: 'CHICKEN_001',
      alarm_type: 'sensor_fault',
      metric: 'bh1750_ok'
    }
  ];

  async function queryStub(sql, params) {
    if (sql.includes('COUNT(*) AS active_count')) {
      const recovered = updated.length;
      return [{ active_count: 2 - recovered }];
    }
    if (sql.includes('FROM alarms') && sql.includes("status = 'unhandled'")) {
      return activeRows;
    }
    if (sql.includes('INSERT INTO alarms')) {
      inserted.push(params);
      return { insertId: inserted.length };
    }
    if (sql.includes("handled_note = '自动恢复'")) {
      updated.push(params);
      return { affectedRows: 1 };
    }
    if (sql.includes('UPDATE device_status')) {
      return { affectedRows: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  }

  const result = await processTelemetryAlarms({
    device_id: 'CHICKEN_001',
    temperature: 28,
    raw_json: {
      temperature: 28,
      sht31_ok: true,
      bmp280_ok: true
    }
  }, { queryFn: queryStub });

  assert.equal(updated.length, 1);
  assert.equal(updated[0].alarmId, 13);
  assert.equal(result.activeCount, 1);
});

test('custom thresholds override defaults and change alarm evaluation', () => {
  setAlarmThresholds({
    temperature: { warning: 30, critical: 33 },
    humidity: { warning: 75, critical: 85 }
  });

  const thresholds = getAlarmThresholds();
  assert.equal(thresholds.temperature.warning, 30);
  assert.equal(thresholds.temperature.critical, 33);
  assert.equal(thresholds.humidity.warning, 75);
  assert.equal(thresholds.humidity.critical, 85);
  assert.equal(thresholds.co2.warning, 1000);
  assert.equal(thresholds.nh3.warning, 15);

  const events = buildAlarmEvents({
    device_id: 'CHICKEN_001',
    temperature: 31,
    humidity: 78,
    reported_at: '2026-07-06 10:00:00'
  });

  assert.equal(events.length, 2);
  assert.deepEqual(events.map((e) => [e.metric, e.level]), [
    ['temperature', 'warning'],
    ['humidity', 'warning']
  ]);

  setAlarmThresholds(null);
  const resetThresholds = getAlarmThresholds();
  assert.equal(resetThresholds.temperature.warning, 32);
  assert.equal(resetThresholds.temperature.critical, 35);
});

test('per-device preset thresholds override alarm evaluation for one telemetry run', () => {
  const events = buildAlarmEvents({
    device_id: 'CHICKEN_001',
    temperature: 23,
    humidity: 61,
    raw_json: { temperature: 23, humidity: 61 },
    reported_at: '2026-07-07 22:00:00'
  }, {
    thresholds: {
      temperature: { warning: 20 },
      humidity: { warning: 80 }
    }
  });

  assert.equal(events.length, 1);
  assert.equal(events[0].metric, 'temperature');
  assert.equal(events[0].level, 'warning');
  assert.equal(events[0].threshold_value, 20);

  const defaultEvents = buildAlarmEvents({
    device_id: 'CHICKEN_001',
    temperature: 23,
    humidity: 61,
    raw_json: { temperature: 23, humidity: 61 },
    reported_at: '2026-07-07 22:00:00'
  });

  assert.equal(defaultEvents.length, 0);
});
