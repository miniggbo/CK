import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDefaultPresetConfig,
  buildPresetResponse,
  normalizePresetConfig
} from '../src/preset-policy.js';

test('normalizes editable preset slot fields', () => {
  const result = normalizePresetConfig({
    slots: [
      {
        slot: 2,
        name: 'Morning',
        start: '06:00',
        end: '08:00',
        target_lux: '420',
        led_max: '75',
        fan_pwm: '45',
        fan_temp_threshold: '29',
        relay1: true,
        relay2: 0,
        relay3: 1
      }
    ]
  });

  assert.equal(result.slots.length, 1);
  assert.deepEqual(result.slots[0], {
    slot: 2,
    name: 'Morning',
    start: '06:00',
    end: '08:00',
    start_min: 360,
    end_min: 480,
    target_lux: 420,
    led_max: 75,
    fan_pwm: 45,
    fan_temp_threshold: 29,
    relay1: true,
    relay2: false,
    relay3: true
  });
});

test('builds a 12 slot default preset config', () => {
  const result = buildDefaultPresetConfig({
    targetLux: 520,
    ledMax: 80,
    fanPwm: 50,
    fanTempThreshold: 28
  });

  assert.equal(result.slots.length, 12);
  assert.equal(result.slots[3].start, '06:00');
  assert.equal(result.slots[3].end, '08:00');
  assert.equal(result.slots[3].target_lux, 338);
  assert.equal(result.slots[3].led_max, 80);
});

test('builds preset API response with parsed config_json', () => {
  const result = buildPresetResponse({
    id: 7,
    name: 'Custom',
    scene: 'custom-1',
    description: 'Shared custom preset',
    config_json: JSON.stringify({
      slots: [
        {
          slot: 0,
          start: '00:00',
          end: '02:00',
          target_lux: 0,
          led_max: 0,
          fan_pwm: 25,
          fan_temp_threshold: 30
        }
      ]
    }),
    enabled: 1,
    updated_at: '2026-07-06 12:00:00'
  });

  assert.equal(result.id, 7);
  assert.equal(result.name, 'Custom');
  assert.equal(result.config_json.slots.length, 1);
  assert.equal(result.enabled, true);
});
