export function parsePresetTimeToMinute(value, fallback = 0) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;

  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return fallback;
  if (hour < 0 || hour > 24 || minute < 0 || minute > 59) return fallback;
  if (hour === 24 && minute !== 0) return fallback;

  return Math.min(1440, hour * 60 + minute);
}

export function getCurrentMinute(date = new Date()) {
  return date.getHours() * 60 + date.getMinutes();
}

export function isMinuteInPresetSlot(minute, slot) {
  const start = Number.isFinite(Number(slot?.start_min))
    ? Number(slot.start_min)
    : parsePresetTimeToMinute(slot?.start, 0);
  const end = Number.isFinite(Number(slot?.end_min))
    ? Number(slot.end_min)
    : parsePresetTimeToMinute(slot?.end, 1440);

  if (end === start) return true;
  if (end > start) return minute >= start && minute < end;
  return minute >= start || minute < end;
}

export function findCurrentPresetSlot(slots = [], minute = getCurrentMinute()) {
  return slots.find((slot) => isMinuteInPresetSlot(minute, slot)) || slots[0] || null;
}

export function relaySummary(slot = {}) {
  return [
    `R1${slot.relay1 ? '导通' : '断开'}`,
    `R2${slot.relay2 ? '导通' : '断开'}`,
    `R3${slot.relay3 ? '导通' : '断开'}`
  ].join(' / ');
}

export function presetCurrentSlotRows(scheme, minute = getCurrentMinute()) {
  const slot = findCurrentPresetSlot(scheme?.slots || [], minute);
  if (!slot) {
    return ['当前时段：暂无配置'];
  }

  return [
    `当前时段：${slot.start} - ${slot.end}${slot.name ? `（${slot.name}）` : ''}`,
    `目标光照：${Number(slot.target_lux || 0)} lux`,
    `LED亮度：${Number(slot.led_max || 0)}%`,
    `风扇功率：${Number(slot.fan_pwm || 0)}%`,
    `风扇阈值：${Number(slot.fan_temp_threshold || 0).toFixed(1)}℃`,
    `继电器：${relaySummary(slot)}`
  ];
}
