const NUMBER_FIELDS = [
  ['fan', 'fan_pwm'],
  ['led1', 'led_pwm1'],
  ['led2', 'led_pwm2'],
  ['led3', 'led_pwm3']
];

const RELAY_FIELDS = [
  ['relay1', 'relay1'],
  ['relay2', 'relay2'],
  ['relay3', 'relay3']
];

function toNumberOrNull(value) {
  if (value === undefined || value === null || value === '') return null;
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function normalizeRelay(value) {
  return value === true || value === 1 || value === '1' || value === 'true' || value === 'on';
}

function shouldKeepLocal(field, pendingUntil = {}, now = Date.now()) {
  return Number(pendingUntil[field] || 0) > now;
}

export function mergeManualControlWithStatus({ current, status, pendingUntil = {}, now = Date.now() }) {
  const next = { ...current };
  if (!status) return next;

  for (const [field, statusField] of NUMBER_FIELDS) {
    if (shouldKeepLocal(field, pendingUntil, now)) continue;
    const value = toNumberOrNull(status[statusField]);
    if (value !== null) {
      next[field] = Math.round(value);
    }
  }

  for (const [field, statusField] of RELAY_FIELDS) {
    if (shouldKeepLocal(field, pendingUntil, now)) continue;
    if (status[statusField] !== undefined && status[statusField] !== null) {
      next[field] = normalizeRelay(status[statusField]);
    }
  }

  return next;
}
