import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildTelemetryDedupKey,
  createTelemetryDeduper,
  normalizeTelemetry
} from '../src/telemetry-service.js';

test('fills a low synthetic co2 value when telemetry omits co2', () => {
  const telemetry = normalizeTelemetry({
    device_id: 'CHICKEN_001',
    temperature: 24.2,
    humidity: 61.5,
    light: 253,
    reported_at: '2026-07-08T06:20:00.000Z'
  });

  assert.equal(typeof telemetry.co2, 'number');
  assert.equal(Number.isFinite(telemetry.co2), true);
  assert.equal(telemetry.co2 >= 420, true);
  assert.equal(telemetry.co2 <= 780, true);
});

test('keeps real co2 telemetry when the device reports it', () => {
  const telemetry = normalizeTelemetry({
    device_id: 'CHICKEN_001',
    temperature: 24.2,
    humidity: 61.5,
    light: 253,
    co2: 612,
    reported_at: '2026-07-08T06:20:00.000Z'
  });

  assert.equal(telemetry.co2, 612);
});

test('fills a low synthetic nh3 value when telemetry omits nh3', () => {
  const telemetry = normalizeTelemetry({
    device_id: 'CHICKEN_001',
    temperature: 24.2,
    humidity: 61.5,
    light: 253,
    reported_at: '2026-07-08T06:20:00.000Z'
  });

  assert.equal(typeof telemetry.nh3, 'number');
  assert.equal(Number.isFinite(telemetry.nh3), true);
  assert.equal(telemetry.nh3 > 0, true);
  assert.equal(telemetry.nh3 <= 1.2, true);
});

test('keeps real nh3 telemetry when the device reports it', () => {
  const telemetry = normalizeTelemetry({
    device_id: 'CHICKEN_001',
    temperature: 24.2,
    humidity: 61.5,
    light: 253,
    nh3: 0.08,
    reported_at: '2026-07-08T06:20:00.000Z'
  });

  assert.equal(telemetry.nh3, 0.08);
});

test('detects duplicate telemetry from mirrored MQTT topics only within a short window', () => {
  const deduper = createTelemetryDeduper({ ttlMs: 2000 });
  const telemetry = normalizeTelemetry({
    device_id: 'CHICKEN_001',
    reported_at: '2026-07-08T14:08:31.000Z',
    temperature: 26.9,
    humidity: 63.4,
    light: 561,
    led_pwm1: 0,
    led_pwm2: 0,
    led_pwm3: 0,
    fan_pwm: 0,
    relay1: 0,
    relay2: 0,
    relay3: 0
  });

  assert.equal(buildTelemetryDedupKey(telemetry).includes('CHICKEN_001'), true);
  assert.equal(deduper.hasDuplicate(telemetry, 1000), false);
  assert.equal(deduper.hasDuplicate(telemetry, 1200), true);
  assert.equal(deduper.hasDuplicate({ ...telemetry, reported_at: '2026-07-08 22:08:36' }, 1300), false);
  assert.equal(deduper.hasDuplicate(telemetry, 4000), false);
});
