import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getRequestedRunMode,
  isManualControlCommand,
  isPresetScheduleCommand,
  shouldBlockManualCommand
} from '../src/control-policy.js';

test('detects preset schedule commands', () => {
  assert.equal(isPresetScheduleCommand({ command_type: 'preset_schedule' }), true);
  assert.equal(isPresetScheduleCommand({ command_type: 'fan_pwm' }), false);
});

test('detects manual actuator commands', () => {
  assert.equal(isManualControlCommand({ command_type: 'fan_pwm' }), true);
  assert.equal(isManualControlCommand({ command_type: 'lighting' }), true);
  assert.equal(isManualControlCommand({ command_type: 'relay' }), true);
  assert.equal(isManualControlCommand({ command_type: 'run_mode', payload: { run_mode: 'manual' } }), false);
  assert.equal(isManualControlCommand({ command_type: 'preset_pause' }), false);
  assert.equal(isManualControlCommand({ command_type: 'preset_resume' }), false);
});

test('preset_pause and preset_resume are never blocked', () => {
  assert.equal(shouldBlockManualCommand({ currentRunMode: 'preset', command: { command_type: 'preset_pause' } }), false);
  assert.equal(shouldBlockManualCommand({ currentRunMode: 'preset', command: { command_type: 'preset_resume' } }), false);
});

test('blocks manual actuator commands while preset mode is active', () => {
  assert.equal(shouldBlockManualCommand({ currentRunMode: 'preset', command: { command_type: 'fan_pwm' } }), true);
  assert.equal(shouldBlockManualCommand({ currentRunMode: 'manual', command: { command_type: 'fan_pwm' } }), false);
  assert.equal(
    shouldBlockManualCommand({ currentRunMode: 'preset', command: { command_type: 'run_mode', payload: { run_mode: 'manual' } } }),
    false
  );
});

test('extracts requested run mode from command payload', () => {
  assert.equal(getRequestedRunMode({ command_type: 'preset_schedule', payload: { run_mode: 'preset' } }), 'preset');
  assert.equal(getRequestedRunMode({ command_type: 'run_mode', payload: { run_mode: 'manual' } }), 'manual');
  assert.equal(getRequestedRunMode({ command_type: 'fan_pwm', payload: { fan_pwm: 30 } }), null);
});
