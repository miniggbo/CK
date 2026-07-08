import test from 'node:test';
import assert from 'node:assert/strict';

import { mergeManualControlWithStatus } from '../src/manual-control-sync.js';

test('keeps recently edited manual control values when telemetry reports old actuator state', () => {
  const result = mergeManualControlWithStatus({
    current: {
      fan: 0,
      led1: 60,
      led2: 0,
      led3: 0,
      relay1: true,
      relay2: false,
      relay3: false
    },
    status: {
      fan_pwm: 0,
      led_pwm1: 0,
      led_pwm2: 0,
      led_pwm3: 0,
      relay1: 0,
      relay2: 0,
      relay3: 0
    },
    pendingUntil: {
      led1: 2000,
      relay1: 2000
    },
    now: 1000
  });

  assert.equal(result.led1, 60);
  assert.equal(result.relay1, true);
  assert.equal(result.led2, 0);
  assert.equal(result.relay2, false);
});

test('syncs manual controls from status after pending window expires', () => {
  const result = mergeManualControlWithStatus({
    current: {
      fan: 30,
      led1: 60,
      led2: 20,
      led3: 10,
      relay1: true,
      relay2: true,
      relay3: true
    },
    status: {
      fan_pwm: 0,
      led_pwm1: 0,
      led_pwm2: 0,
      led_pwm3: 0,
      relay1: 0,
      relay2: 0,
      relay3: 0
    },
    pendingUntil: {
      fan: 500,
      led1: 500,
      relay1: 500
    },
    now: 1000
  });

  assert.deepEqual(result, {
    fan: 0,
    led1: 0,
    led2: 0,
    led3: 0,
    relay1: false,
    relay2: false,
    relay3: false
  });
});
