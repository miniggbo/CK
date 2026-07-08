function relayActiveCount(status) {
  return [status?.relay1, status?.relay2, status?.relay3].filter(Boolean).length;
}

export function buildDashboardHeroBadges({
  activePresetDisplayName,
  deviceRunMode,
  deviceRunModeLabel,
  hasRealtimeData,
  mqttConnected,
  tfCard
}) {
  return [
    {
      label: '当前模式',
      value: deviceRunModeLabel,
      tone: deviceRunMode === 'preset' ? 'ok' : 'info',
      detail: hasRealtimeData ? '设备实时同步' : '状态快照'
    },
    {
      label: '当前方案',
      value: activePresetDisplayName,
      tone: deviceRunMode === 'preset' ? 'ok' : 'info',
      detail: deviceRunMode === 'preset' ? '正在执行' : '当前未启用'
    },
    {
      label: 'MQTT',
      value: mqttConnected ? '已连接' : '未连接',
      tone: mqttConnected ? 'ok' : 'danger',
      detail: mqttConnected ? '链路正常' : '等待恢复'
    },
    {
      label: 'TF卡状态',
      value: tfCard?.value ?? '--',
      tone: tfCard?.tone ?? 'info',
      detail: tfCard?.label ?? 'TF卡'
    }
  ];
}

export function buildOverviewMetricCards({
  alarmCount,
  formatMetric,
  formatPressureHpa,
  hasRealtimeData,
  hasStatusSnapshot,
  metricTone,
  status
}) {
  return [
    {
      label: '室外温度',
      value: `${formatMetric(status?.ds18b20, 2)}℃`,
      tone: metricTone(status?.ds18b20, 'outdoorTemperature')
    },
    {
      label: '气压',
      value: `${formatPressureHpa(status?.pressure_pa, 1)} hPa`,
      tone: status?.pressure_pa == null ? 'info' : 'ok'
    },
    {
      label: 'CO2',
      value: `${formatMetric(status?.co2, 0)} ppm`,
      tone: status?.co2 == null ? 'info' : metricTone(status?.co2, 'co2')
    },
    {
      label: 'NH3',
      value: `${formatMetric(status?.nh3, 1)} ppm`,
      tone: status?.nh3 == null ? 'info' : metricTone(status?.nh3, 'nh3')
    },
    {
      label: '报警数量',
      value: `${alarmCount}`,
      tone: alarmCount ? 'danger' : 'ok'
    },
    {
      label: '继电器摘要',
      value: hasStatusSnapshot ? `${relayActiveCount(status)}/3` : '--',
      tone: hasStatusSnapshot ? 'info' : 'offline',
      detail: hasStatusSnapshot ? (hasRealtimeData ? '联动输出' : '历史快照') : '等待设备上报'
    }
  ];
}

export function buildReportSummaryCards({
  formatPressureReportValue,
  formatReportValue,
  formatTimestamp,
  report
}) {
  const currentReport = report || {};
  const env = currentReport.environment || {};
  const actuators = currentReport.actuators || {};
  const alarmsData = currentReport.alarms || {};

  return [
    {
      label: '采样记录',
      value: `${Number(currentReport.sample_count || 0)} 条`,
      detail: currentReport.latest ? `最后更新 ${formatTimestamp(currentReport.latest.reported_at)}` : '暂无采样',
      tone: currentReport.sample_count ? 'ok' : 'muted'
    },
    {
      label: '平均温度',
      value: formatReportValue(env.temperature?.avg, '℃', 1),
      detail: `最高 ${formatReportValue(env.temperature?.max, '℃', 1)} / 最低 ${formatReportValue(env.temperature?.min, '℃', 1)}`,
      tone: 'info'
    },
    {
      label: '平均湿度',
      value: formatReportValue(env.humidity?.avg, '%RH', 1),
      detail: `最高 ${formatReportValue(env.humidity?.max, '%RH', 1)} / 最低 ${formatReportValue(env.humidity?.min, '%RH', 1)}`,
      tone: 'info'
    },
    {
      label: '平均光照',
      value: formatReportValue(env.light?.avg, ' lux', 0),
      detail: `最高 ${formatReportValue(env.light?.max, ' lux', 0)} / 最低 ${formatReportValue(env.light?.min, ' lux', 0)}`,
      tone: 'info'
    },
    {
      label: '平均气压',
      value: formatPressureReportValue(env.pressure_pa?.avg, ' hPa', 1),
      detail: `最高 ${formatPressureReportValue(env.pressure_pa?.max, ' hPa', 1)} / 最低 ${formatPressureReportValue(env.pressure_pa?.min, ' hPa', 1)}`,
      tone: 'info'
    },
    {
      label: '执行输出',
      value: `风扇 ${formatReportValue(actuators.fan_pwm?.avg, '%', 0)}`,
      detail: `LED平均 ${formatReportValue(actuators.led_avg?.avg, '%', 0)}`,
      tone: 'ok'
    },
    {
      label: '报警记录',
      value: `${Number(alarmsData.total || 0)} 条`,
      detail: `未处理 ${Number(alarmsData.by_status?.unhandled || 0)} / 已处理 ${Number(alarmsData.by_status?.handled || 0)}`,
      tone: alarmsData.total ? 'warn' : 'ok'
    }
  ];
}
