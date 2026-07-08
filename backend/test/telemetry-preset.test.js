import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluatePresetSlot } from '../src/telemetry-service.js';

test('evaluates preset using device_configs run_mode as authoritative state', async () => {
  const published = [];
  const result = await evaluatePresetSlot('CHICKEN_001', {
    now: new Date('2026-07-06T14:30:00.000Z'), // 22:30 Beijing time
    publish: (command) => {
      published.push(command);
      return true;
    },
    queryFn: async () => [{
      run_mode: 'preset',
      status_run_mode: 'manual',
      config_json: {
        slots: [{
          slot: 11,
          start_min: 1320,
          end_min: 1440,
          target_lux: 0,
          led_max: 0,
          fan_pwm: 0,
          relay1: false,
          relay2: false,
          relay3: true
        }]
      }
    }]
  });

  assert.equal(result.slot, 11);
  assert.equal(result.published, true);
  assert.equal(published.length, 3);
  assert.deepEqual(published.at(-1).payload, {
    run_mode: 'preset',
    preset_slot: 11,
    target_lux: 0,
    relay1: false,
    relay2: false,
    relay3: true
  });
});

test('does not republish preset actuator commands when device state already matches active slot', async () => {
  const published = [];
  const result = await evaluatePresetSlot('CHICKEN_001', {
    now: new Date('2026-07-06T16:30:00.000Z'), // 00:30 Beijing time
    publish: (command) => {
      published.push(command);
      return true;
    },
    queryFn: async () => [{
      run_mode: 'preset',
      led_pwm1: 0,
      led_pwm2: 0,
      led_pwm3: 0,
      fan_pwm: 28,
      relay1: 0,
      relay2: 0,
      relay3: 0,
      config_json: {
        slots: [{
          slot: 0,
          start_min: 0,
          end_min: 120,
          target_lux: 0,
          led_max: 0,
          fan_pwm: 28,
          relay1: false,
          relay2: false,
          relay3: false
        }]
      }
    }]
  });

  assert.equal(result.slot, 0);
  assert.equal(result.published, false);
  assert.equal(published.length, 0);
});
