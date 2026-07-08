USE chicken_house_iot;

-- 默认管理员账号已移除，部署时请通过后台或受控 SQL 单独创建。

INSERT INTO devices (device_id, name, location, online_status)
VALUES ('CHICKEN_001', '智能鸡舍 1 号设备', '默认鸡舍', 'offline')
ON DUPLICATE KEY UPDATE name = VALUES(name);

INSERT INTO presets (name, scene, description, config_json)
VALUES
  (
    '育雏期模式',
    'brooding',
    '适合雏鸡阶段，偏高温、稳定光照。',
    JSON_OBJECT('target_temperature_min', 30, 'target_temperature_max', 34, 'target_light', 500, 'fan_start_temperature', 35)
  ),
  (
    '产蛋期模式',
    'laying',
    '适合产蛋期，保持稳定光照和通风。',
    JSON_OBJECT('target_temperature_min', 18, 'target_temperature_max', 26, 'target_light', 450, 'fan_start_temperature', 28)
  ),
  (
    '夜间模式',
    'night',
    '夜间降低光照，保持基础通风。',
    JSON_OBJECT('target_temperature_min', 18, 'target_temperature_max', 28, 'target_light', 80, 'fan_start_temperature', 30)
  );
