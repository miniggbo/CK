export function rangePercent(value, min = 0, max = 100) {
  const numberValue = Number(value);
  if (!Number.isFinite(numberValue)) {
    return '0%';
  }

  const minValue = Number(min);
  const maxValue = Number(max);
  const safeMin = Number.isFinite(minValue) ? minValue : 0;
  const safeMax = Number.isFinite(maxValue) && maxValue !== safeMin ? maxValue : 100;
  const percent = ((numberValue - safeMin) / (safeMax - safeMin)) * 100;
  const clamped = Math.min(100, Math.max(0, percent));

  return `${Number(clamped.toFixed(4))}%`;
}

export function rangeStyle(value, min = 0, max = 100) {
  return {
    '--range-value': rangePercent(value, min, max)
  };
}
