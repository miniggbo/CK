export const demoDevice = {
  device_id: 'CHICKEN_001',
  name: '智能鸡舍 1 号设备',
  location: '默认鸡舍',
  online_status: 'online',
  last_seen_at: new Date().toISOString()
};

export const demoStatus = {
  device_id: demoDevice.device_id,
  temperature: 28.6,
  humidity: 61.5,
  light: 420,
  co2: 650,
  nh3: 3.8,
  ds18b20: 29.1,
  led_pwm1: 70,
  led_pwm2: 45,
  led_pwm3: 30,
  fan_pwm: 52,
  relay1: 1,
  relay2: 0,
  relay3: 1,
  wifi_status: 'connected',
  run_mode: 'auto',
  alarm_count: 1,
  updated_at: new Date().toISOString()
};

export const demoAlarms = [
  {
    id: 1,
    device_id: demoDevice.device_id,
    alarm_type: 'temperature',
    level: 'warning',
    metric: 'temperature',
    value: 28.6,
    threshold_value: 28,
    message: '鸡舍温度接近通风启动阈值',
    status: 'unhandled',
    occurred_at: new Date().toISOString()
  }
];

export const demoHistory = Array.from({ length: 24 }, (_, index) => {
  const reportedAt = new Date(Date.now() - (23 - index) * 60 * 60 * 1000);
  return {
    reported_at: reportedAt.toISOString(),
    temperature: Number((26 + Math.sin(index / 3) * 2.5).toFixed(1)),
    humidity: Number((60 + Math.cos(index / 4) * 6).toFixed(1)),
    co2: Number((620 + Math.sin(index / 5) * 80).toFixed(0)),
    nh3: Number((3 + Math.cos(index / 6) * 1.2).toFixed(1))
  };
});
