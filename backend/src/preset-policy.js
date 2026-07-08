const SLOT_TIMES = [
  ['00:00', '02:00'],
  ['02:00', '04:00'],
  ['04:00', '06:00'],
  ['06:00', '08:00'],
  ['08:00', '10:00'],
  ['10:00', '12:00'],
  ['12:00', '14:00'],
  ['14:00', '16:00'],
  ['16:00', '18:00'],
  ['18:00', '20:00'],
  ['20:00', '22:00'],
  ['22:00', '24:00']
];

const PHASE_NAMES = [
  '深夜低扰',
  '后夜低扰',
  '清晨过渡',
  '早晨补光',
  '上午自然光',
  '正午自然光',
  '午后自然光',
  '下午自然光',
  '傍晚补光',
  '入夜降光',
  '夜间低光',
  '睡眠维持'
];

function toNumber(value, fallback, { min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY } = {}) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  return Math.min(max, Math.max(min, Math.round(numeric)));
}

function toBoolean(value) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
  return false;
}

function parseConfig(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch (_error) {
    return {};
  }
}

export function parseMinuteOfDay(value, fallback = 0) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 24 || minute < 0 || minute > 59) {
    return fallback;
  }
  if (hour === 24 && minute !== 0) return fallback;
  return hour * 60 + minute;
}

export function formatMinuteOfDay(value) {
  const minuteOfDay = Math.min(1440, Math.max(0, Number(value) || 0));
  const hour = Math.floor(minuteOfDay / 60);
  const minute = minuteOfDay % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function normalizePresetConfig(rawConfig = {}) {
  const config = parseConfig(rawConfig);
  const sourceSlots = Array.isArray(config.slots) ? config.slots : [];
  const slots = sourceSlots.slice(0, 12).map((slot, index) => {
    const defaultStart = index * 120;
    const defaultEnd = (index + 1) * 120;
    const startMin = toNumber(slot.start_min, parseMinuteOfDay(slot.start, defaultStart), { min: 0, max: 1440 });
    const endMin = toNumber(slot.end_min, parseMinuteOfDay(slot.end, defaultEnd), { min: 0, max: 1440 });
    return {
      slot: toNumber(slot.slot, index, { min: 0, max: 99 }),
      name: String(slot.name || PHASE_NAMES[index] || `时段 ${index + 1}`).trim(),
      start: formatMinuteOfDay(startMin),
      end: formatMinuteOfDay(endMin),
      start_min: startMin,
      end_min: endMin,
      target_lux: toNumber(slot.target_lux, 0, { min: 0, max: 2000 }),
      led_max: toNumber(slot.led_max, 0, { min: 0, max: 100 }),
      fan_pwm: toNumber(slot.fan_pwm, 0, { min: 0, max: 100 }),
      fan_temp_threshold: toNumber(slot.fan_temp_threshold, 30, { min: -20, max: 80 }),
      relay1: toBoolean(slot.relay1),
      relay2: toBoolean(slot.relay2),
      relay3: toBoolean(slot.relay3)
    };
  });

  return {
    ...config,
    slots
  };
}

export function buildDefaultPresetConfig({ targetLux, ledMax, fanPwm, fanTempThreshold }) {
  const lightScale = [0, 0, 0.2, 0.65, 0.45, 0.25, 0.2, 0.3, 0.55, 0.35, 0.08, 0];
  const fanScale = [0.55, 0.55, 0.6, 0.7, 0.85, 1, 1, 0.95, 0.8, 0.65, 0.55, 0.55];
  return normalizePresetConfig({
    slots: SLOT_TIMES.map(([start, end], index) => ({
      slot: index,
      name: PHASE_NAMES[index],
      start,
      end,
      start_min: index * 120,
      end_min: (index + 1) * 120,
      target_lux: Math.round(targetLux * lightScale[index]),
      led_max: Math.round(ledMax * (lightScale[index] > 0 ? 1 : 0)),
      fan_pwm: Math.round(fanPwm * fanScale[index]),
      fan_temp_threshold: fanTempThreshold,
      relay1: false,
      relay2: false,
      relay3: false
    }))
  });
}

export function buildPresetResponse(row = {}) {
  return {
    ...row,
    enabled: Number(row.enabled) === 1 || row.enabled === true,
    config_json: normalizePresetConfig(row.config_json)
  };
}
