import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildDashboardHeroBadges,
  buildOverviewMetricCards,
  buildReportSummaryCards
} from './dashboard-view-model.js';

test('buildDashboardHeroBadges includes mode, preset, MQTT, and TF card badges', () => {
  const badges = buildDashboardHeroBadges({
    activePresetDisplayName: '育雏稳态方案',
    deviceRunMode: 'preset',
    deviceRunModeLabel: '预设模式',
    hasRealtimeData: true,
    mqttConnected: true,
    tfCard: { label: 'TF卡', value: '就绪 / 12条', tone: 'ok' }
  });

  assert.deepEqual(
    badges.map(({ label, value, tone }) => ({ label, value, tone })),
    [
      { label: '当前模式', value: '预设模式', tone: 'ok' },
      { label: '当前方案', value: '育雏稳态方案', tone: 'ok' },
      { label: 'MQTT', value: '已连接', tone: 'ok' },
      { label: 'TF卡状态', value: '就绪 / 12条', tone: 'ok' }
    ]
  );
});

test('buildOverviewMetricCards includes pressure and relay summary cards', () => {
  const cards = buildOverviewMetricCards({
    alarmCount: 2,
    formatMetric: (value, decimals = 1) => Number(value).toFixed(decimals),
    formatPressureHpa: (value, decimals = 1) => (Number(value) / 100).toFixed(decimals),
    hasRealtimeData: false,
    hasStatusSnapshot: true,
    metricTone: (value, key) => `${key}:${value}`,
    status: {
      co2: 860,
      ds18b20: 24.56,
      nh3: 1.2,
      pressure_pa: 100930,
      relay1: true,
      relay2: false,
      relay3: true
    }
  });

  assert.equal(cards.find((item) => item.label === '气压')?.value, '1009.3 hPa');
  assert.deepEqual(cards.find((item) => item.label === '继电器摘要'), {
    label: '继电器摘要',
    value: '2/3',
    tone: 'info',
    detail: '历史快照'
  });
});

test('buildReportSummaryCards formats report summary cards for the reports view', () => {
  const cards = buildReportSummaryCards({
    formatPressureReportValue: (value, unit = ' hPa', decimals = 1) => `${(Number(value) / 100).toFixed(decimals)}${unit}`,
    formatReportValue: (value, unit = '', decimals = 1) => `${Number(value).toFixed(decimals)}${unit}`,
    formatTimestamp: (value) => `at ${value}`,
    report: {
      sample_count: 48,
      latest: { reported_at: '2026-07-08 10:20:00' },
      environment: {
        temperature: { avg: 27.5, max: 30.2, min: 25.1 },
        humidity: { avg: 63.4, max: 71.2, min: 55.8 },
        light: { avg: 320, max: 540, min: 120 },
        pressure_pa: { avg: 100870, max: 101120, min: 100420 }
      },
      actuators: {
        fan_pwm: { avg: 41 },
        led_avg: { avg: 58 }
      },
      alarms: {
        total: 3,
        by_status: {
          handled: 2,
          unhandled: 1
        }
      }
    }
  });

  assert.equal(cards[0].label, '采样记录');
  assert.equal(cards[0].value, '48 条');
  assert.equal(cards[0].detail, '最后更新 at 2026-07-08 10:20:00');
  assert.equal(cards[4].label, '平均气压');
  assert.equal(cards[4].value, '1008.7 hPa');
  assert.equal(cards[6].detail, '未处理 1 / 已处理 2');
  assert.equal(cards[6].tone, 'warn');
});
