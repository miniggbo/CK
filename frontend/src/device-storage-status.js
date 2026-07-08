export function readTelemetryField(status, field) {
  if (!status) return undefined;
  if (status[field] !== undefined && status[field] !== null) return status[field];

  const raw = status.raw_json;
  if (!raw) return undefined;

  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw)?.[field];
    } catch {
      return undefined;
    }
  }

  return raw[field];
}

export function buildTfCard(status, { icon = null } = {}) {
  const ready = readTelemetryField(status, 'tf_ready');
  const count = readTelemetryField(status, 'tf_count');
  const errors = readTelemetryField(status, 'tf_errors');
  const readyNumber = Number(ready);
  const errorNumber = Number(errors);
  const countNumber = Number(count);

  if (ready === undefined || ready === null) {
    return {
      label: 'TF卡',
      value: '--',
      tone: 'info',
      icon
    };
  }

  if (readyNumber === 1) {
    const detail = Number.isFinite(countNumber) && countNumber > 0 ? `就绪 · ${countNumber}条` : '已就绪';
    return {
      label: 'TF卡',
      value: detail,
      tone: Number.isFinite(errorNumber) && errorNumber > 0 ? 'warn' : 'ok',
      icon
    };
  }

  return {
    label: 'TF卡',
    value: Number.isFinite(errorNumber) && errorNumber > 0 ? `异常 ${errorNumber}` : '未就绪',
    tone: 'warn',
    icon
  };
}
