CREATE DATABASE IF NOT EXISTS chicken_house_iot
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_general_ci;

USE chicken_house_iot;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  username VARCHAR(50) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role ENUM('admin','user','guest') NOT NULL DEFAULT 'user',
  phone VARCHAR(30),
  email VARCHAR(100),
  status TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS devices (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  device_id VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(100) NOT NULL,
  location VARCHAR(255),
  stm32_version VARCHAR(50),
  esp32_version VARCHAR(50),
  online_status ENUM('online','offline','ota','fault') NOT NULL DEFAULT 'offline',
  is_enabled TINYINT NOT NULL DEFAULT 1,
  last_seen_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sensor_data (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  device_id VARCHAR(64) NOT NULL,
  temperature DECIMAL(6,2),
  humidity DECIMAL(6,2),
  light INT,
  pressure_pa INT,
  co2 DECIMAL(8,2),
  nh3 DECIMAL(8,2),
  ds18b20 DECIMAL(6,2),
  led_pwm1 TINYINT,
  led_pwm2 TINYINT,
  led_pwm3 TINYINT,
  fan_pwm TINYINT,
  relay1 TINYINT,
  relay2 TINYINT,
  relay3 TINYINT,
  wifi_status VARCHAR(30),
  run_mode ENUM('manual','auto','remote','preset') DEFAULT 'auto',
  raw_json JSON,
  reported_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_sensor_device_time (device_id, reported_at)
);

CREATE TABLE IF NOT EXISTS device_status (
  device_id VARCHAR(64) PRIMARY KEY,
  temperature DECIMAL(6,2),
  humidity DECIMAL(6,2),
  light INT,
  pressure_pa INT,
  co2 DECIMAL(8,2),
  nh3 DECIMAL(8,2),
  ds18b20 DECIMAL(6,2),
  led_pwm1 TINYINT,
  led_pwm2 TINYINT,
  led_pwm3 TINYINT,
  fan_pwm TINYINT,
  relay1 TINYINT,
  relay2 TINYINT,
  relay3 TINYINT,
  wifi_status VARCHAR(30),
  run_mode VARCHAR(30),
  alarm_count INT NOT NULL DEFAULT 0,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS alarms (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  device_id VARCHAR(64) NOT NULL,
  alarm_type VARCHAR(50) NOT NULL,
  level ENUM('info','warning','critical') NOT NULL DEFAULT 'warning',
  metric VARCHAR(50),
  value DECIMAL(10,2),
  threshold_value DECIMAL(10,2),
  message VARCHAR(255) NOT NULL,
  status ENUM('unhandled','handled','ignored') NOT NULL DEFAULT 'unhandled',
  handled_by BIGINT,
  handled_note VARCHAR(255),
  occurred_at DATETIME NOT NULL,
  handled_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_alarm_device_time (device_id, occurred_at),
  INDEX idx_alarm_status (status)
);

CREATE TABLE IF NOT EXISTS device_configs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  device_id VARCHAR(64) NOT NULL UNIQUE,
  target_temperature_min DECIMAL(6,2),
  target_temperature_max DECIMAL(6,2),
  target_humidity_min DECIMAL(6,2),
  target_humidity_max DECIMAL(6,2),
  target_light INT,
  fan_start_temperature DECIMAL(6,2),
  co2_alarm_threshold DECIMAL(8,2),
  nh3_alarm_threshold DECIMAL(8,2),
  upload_interval_sec INT NOT NULL DEFAULT 10,
  run_mode ENUM('manual','auto','remote','preset') NOT NULL DEFAULT 'auto',
  config_json JSON,
  updated_by BIGINT,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS control_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  cmd_id VARCHAR(64) NOT NULL UNIQUE,
  device_id VARCHAR(64) NOT NULL,
  user_id BIGINT,
  command_type VARCHAR(50) NOT NULL,
  payload JSON NOT NULL,
  result ENUM('pending','success','failed','timeout') NOT NULL DEFAULT 'pending',
  result_message VARCHAR(255),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  finished_at DATETIME,
  INDEX idx_control_device_time (device_id, created_at)
);

CREATE TABLE IF NOT EXISTS presets (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  name VARCHAR(100) NOT NULL,
  scene VARCHAR(50) NOT NULL,
  description VARCHAR(255),
  config_json JSON NOT NULL,
  enabled TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS firmwares (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  target ENUM('stm32','esp32') NOT NULL DEFAULT 'stm32',
  version VARCHAR(50) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  file_path VARCHAR(500) NOT NULL,
  sha256 VARCHAR(128) NOT NULL,
  size_bytes BIGINT NOT NULL,
  description VARCHAR(500),
  uploaded_by BIGINT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS ota_tasks (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  task_id VARCHAR(64) NOT NULL UNIQUE,
  device_id VARCHAR(64) NOT NULL,
  firmware_id BIGINT NOT NULL,
  status ENUM('created','downloading','writing','success','failed','cancelled') NOT NULL DEFAULT 'created',
  progress TINYINT NOT NULL DEFAULT 0,
  fail_reason VARCHAR(255),
  started_at DATETIME,
  finished_at DATETIME,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_ota_device_time (device_id, created_at)
);

CREATE TABLE IF NOT EXISTS wifi_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  device_id VARCHAR(64) NOT NULL,
  status VARCHAR(50) NOT NULL,
  ssid VARCHAR(100),
  ip_address VARCHAR(50),
  message VARCHAR(255),
  occurred_at DATETIME NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_wifi_device_time (device_id, occurred_at)
);

CREATE TABLE IF NOT EXISTS operation_logs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  user_id BIGINT,
  action VARCHAR(100) NOT NULL,
  target_type VARCHAR(50),
  target_id VARCHAR(100),
  detail JSON,
  ip VARCHAR(50),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX idx_operation_user_time (user_id, created_at)
);

CREATE TABLE IF NOT EXISTS user_permissions (
  user_id BIGINT PRIMARY KEY,
  can_view_environment_data TINYINT NOT NULL DEFAULT 1,
  can_view_history_curves TINYINT NOT NULL DEFAULT 1,
  can_view_realtime_camera TINYINT NOT NULL DEFAULT 1,
  can_use_manual_control TINYINT NOT NULL DEFAULT 1,
  can_use_presets TINYINT NOT NULL DEFAULT 1,
  can_view_alarms TINYINT NOT NULL DEFAULT 1,
  can_export_reports TINYINT NOT NULL DEFAULT 1,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS system_configs (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  config_key VARCHAR(100) NOT NULL UNIQUE,
  config_value JSON NOT NULL,
  description VARCHAR(255),
  updated_by BIGINT,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS device_user_bindings (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  device_id VARCHAR(64) NOT NULL,
  user_id BIGINT NOT NULL,
  binding_role ENUM('owner','viewer') NOT NULL DEFAULT 'owner',
  status TINYINT NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_device_user_binding (device_id, user_id, binding_role),
  INDEX idx_binding_device_status (device_id, status),
  INDEX idx_binding_user_status (user_id, status)
);
