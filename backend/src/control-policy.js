const MANUAL_COMMAND_TYPES = new Set([
  'manual_control',
  'fan_pwm',
  'lighting',
  'relay'
]);

const ACTUATOR_PAYLOAD_FIELDS = [
  'fan_pwm',
  'led_pwm1',
  'led_pwm2',
  'led_pwm3',
  'relay1',
  'relay2',
  'relay3'
];

export function normalizeRunMode(value) {
  const mode = String(value || '').trim().toLowerCase();
  return ['manual', 'auto', 'remote', 'preset'].includes(mode) ? mode : null;
}

export function getRequestedRunMode(command = {}) {
  return normalizeRunMode(command.payload?.run_mode ?? command.run_mode);
}

export function isPresetScheduleCommand(command = {}) {
  return String(command.command_type || '').trim() === 'preset_schedule'
    || getRequestedRunMode(command) === 'preset';
}

export function isManualControlCommand(command = {}) {
  const commandType = String(command.command_type || '').trim();
  if (MANUAL_COMMAND_TYPES.has(commandType)) return true;
  if (commandType === 'run_mode') return false;
  if (commandType === 'preset_pause' || commandType === 'preset_resume') return false;

  const payload = command.payload || {};
  return ACTUATOR_PAYLOAD_FIELDS.some((field) => Object.hasOwn(payload, field));
}

export function shouldBlockManualCommand({ currentRunMode, command } = {}) {
  return normalizeRunMode(currentRunMode) === 'preset' && isManualControlCommand(command);
}
