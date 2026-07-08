import test from 'node:test';
import assert from 'node:assert/strict';

import {
  findCurrentPresetSlot,
  isMinuteInPresetSlot,
  parsePresetTimeToMinute,
  presetCurrentSlotRows
} from '../src/preset-current-slot.js';

test('parsePresetTimeToMinute supports 24:00 as end of day', () => {
  assert.equal(parsePresetTimeToMinute('00:00'), 0);
  assert.equal(parsePresetTimeToMinute('22:00'), 1320);
  assert.equal(parsePresetTimeToMinute('24:00'), 1440);
});

test('isMinuteInPresetSlot matches the active two-hour slot', () => {
  const slot = { start: '22:00', end: '24:00' };

  assert.equal(isMinuteInPresetSlot(1320, slot), true);
  assert.equal(isMinuteInPresetSlot(1439, slot), true);
  assert.equal(isMinuteInPresetSlot(0, slot), false);
});

test('findCurrentPresetSlot returns the slot for the current minute', () => {
  const slots = [
    { name: '深夜', start: '00:00', end: '02:00' },
    { name: '夜间', start: '22:00', end: '24:00' }
  ];

  assert.equal(findCurrentPresetSlot(slots, 1330).name, '夜间');
});

test('presetCurrentSlotRows displays only current slot values', () => {
  const scheme = {
    slots: [{
      name: '夜间低光',
      start: '22:00',
      end: '24:00',
      target_lux: 126,
      led_max: 62,
      fan_pwm: 38,
      fan_temp_threshold: 29,
      relay1: true,
      relay2: false,
      relay3: true
    }]
  };

  assert.deepEqual(presetCurrentSlotRows(scheme, 1330), [
    '当前时段：22:00 - 24:00（夜间低光）',
    '目标光照：126 lux',
    'LED亮度：62%',
    '风扇功率：38%',
    '风扇阈值：29.0℃',
    '继电器：R1导通 / R2断开 / R3导通'
  ]);
});
