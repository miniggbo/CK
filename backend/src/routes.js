import { Router } from 'express';
import { query } from './db.js';
import { config, mysqlEnabled } from './config.js';
import { getMqttState, publishCommand } from './mqtt-service.js';
import { saveTelemetry } from './telemetry-service.js';
import { hashPassword, requireAuth, requireRole, signToken, verifyPassword } from './auth.js';
import { fail, ok } from './response.js';
import { getAiProvider } from './providers/index.js';
import {
  getRequestedRunMode,
  isPresetScheduleCommand,
  shouldBlockManualCommand
} from './control-policy.js';
import { buildPresetResponse, normalizePresetConfig } from './preset-policy.js';
import { setAlarmThresholds, getAlarmThresholds } from './alarm-policy.js';

const ONLINE_WINDOW_MS = 3 * 60 * 1000;
const DEFAULT_RESET_PASSWORD = '123456';
const DEFAULT_INVITE_CODE = 'YYDS';
const DEFAULT_SYSTEM_SETTINGS = {
  systemName: '智能鸡舍环境监控平台',
  inviteCode: DEFAULT_INVITE_CODE,
  mqttServer: config.mqtt.url,
  uploadInterval: 30,
  otaUrl: 'https://ota.xingcheniot.cn',
  heartbeatTimeout: 120,
  alarmThresholdTemplate: '标准鸡舍阈值模板',
  alarmThresholds: {
    temperature: { warning: 32, critical: 35 },
    humidity: { warning: 80, critical: 90 },
    co2: { warning: 1000, critical: 1500 },
    nh3: { warning: 15, critical: 25 }
  },
  registerEnabled: true,
  demoModeEnabled: false
};

export function getRuntimeSystemDefaults() {
  return {
    ...DEFAULT_SYSTEM_SETTINGS,
    mqttServer: config.mqtt.url,
    alarmThresholds: {
      ...DEFAULT_SYSTEM_SETTINGS.alarmThresholds
    }
  };
}
const SYSTEM_CONFIG_MAP = {
  system_name: 'systemName',
  invite_code: 'inviteCode',
  mqtt_server: 'mqttServer',
  upload_interval: 'uploadInterval',
  ota_url: 'otaUrl',
  heartbeat_timeout: 'heartbeatTimeout',
  alarm_threshold_template: 'alarmThresholdTemplate',
  alarm_thresholds: 'alarmThresholds',
  register_enabled: 'registerEnabled',
  demo_mode_enabled: 'demoModeEnabled'
};
const SYSTEM_CONFIG_KEY_MAP = Object.fromEntries(
  Object.entries(SYSTEM_CONFIG_MAP).map(([dbKey, appKey]) => [appKey, dbKey])
);

function isRecentlySeen(timestamp) {
  if (!timestamp) return false;
  const seenAt = new Date(timestamp).getTime();
  if (Number.isNaN(seenAt)) return false;
  return Date.now() - seenAt <= ONLINE_WINDOW_MS;
}

function emptyDeviceStatus(deviceId) {
  return {
    device_id: deviceId,
    temperature: null,
    humidity: null,
    light: null,
    pressure_pa: null,
    co2: null,
    nh3: null,
    ds18b20: null,
    led_pwm1: null,
    led_pwm2: null,
    led_pwm3: null,
    fan_pwm: null,
    relay1: null,
    relay2: null,
    relay3: null,
    wifi_status: null,
    run_mode: null,
    offline_logging: null,
    mqtt_down_ms: null,
    tf_ready: null,
    tf_count: null,
    tf_errors: null,
    tf_stage: null,
    tf_err: null,
    tf_file: null,
    tf_file_count: null,
    updated_at: null,
    is_enabled: true,
    online_status: 'offline'
  };
}

async function ensureAdminTables() {
  if (!mysqlEnabled) return;

  const permissionTable = await query(
    `SELECT 1 AS ok
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'user_permissions'
     LIMIT 1`
  );
  if (!permissionTable?.length) {
    await query(`
      CREATE TABLE user_permissions (
        user_id BIGINT PRIMARY KEY,
        can_view_environment_data TINYINT NOT NULL DEFAULT 1,
        can_view_history_curves TINYINT NOT NULL DEFAULT 1,
        can_view_realtime_camera TINYINT NOT NULL DEFAULT 1,
        can_use_manual_control TINYINT NOT NULL DEFAULT 1,
        can_use_presets TINYINT NOT NULL DEFAULT 1,
        can_view_alarms TINYINT NOT NULL DEFAULT 1,
        can_export_reports TINYINT NOT NULL DEFAULT 1,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
  }

  const systemConfigTable = await query(
    `SELECT 1 AS ok
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'system_configs'
     LIMIT 1`
  );
  if (!systemConfigTable?.length) {
    await query(`
      CREATE TABLE system_configs (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        config_key VARCHAR(100) NOT NULL UNIQUE,
        config_value JSON NOT NULL,
        description VARCHAR(255),
        updated_by BIGINT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      )
    `);
  }

  const deviceBindingTable = await query(
    `SELECT 1 AS ok
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'device_user_bindings'
     LIMIT 1`
  );
  if (!deviceBindingTable?.length) {
    await query(`
      CREATE TABLE device_user_bindings (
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
      )
    `);
  }

  const deviceEnableColumn = await query(
    `SELECT 1 AS ok
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'devices'
       AND COLUMN_NAME = 'is_enabled'
     LIMIT 1`
  );
  if (!deviceEnableColumn?.length) {
    await query(`
      ALTER TABLE devices
      ADD COLUMN is_enabled TINYINT NOT NULL DEFAULT 1 AFTER online_status
    `);
  }

  const existingAiTables = await query(
    `SELECT TABLE_NAME AS table_name
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME IN ('ai_providers', 'ai_models', 'ai_assistants', 'ai_assignments', 'ai_call_logs')`
  );
  const existingAiTableNames = new Set((existingAiTables || []).map((row) => row.table_name));

  if (!existingAiTableNames.has('ai_providers')) {
    await query(`
      CREATE TABLE ai_providers (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        provider VARCHAR(80) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        base_url VARCHAR(255) NOT NULL,
        enabled TINYINT NOT NULL DEFAULT 1,
        remark VARCHAR(255),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_ai_provider_name (provider)
      )
    `);
  }

  if (!existingAiTableNames.has('ai_models')) {
    await query(`
      CREATE TABLE ai_models (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        provider VARCHAR(80) NOT NULL,
        display_name VARCHAR(120) NOT NULL,
        base_url VARCHAR(255) NOT NULL,
        api_key TEXT,
	        model_name VARCHAR(120) NOT NULL,
	        max_tokens INT NOT NULL DEFAULT 1024,
	        temperature DECIMAL(4,2) NOT NULL DEFAULT 0.70,
	        input_token_price DECIMAL(12,6) NOT NULL DEFAULT 0,
	        output_token_price DECIMAL(12,6) NOT NULL DEFAULT 0,
	        enabled TINYINT NOT NULL DEFAULT 1,
        remark VARCHAR(255),
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ai_models_enabled (enabled)
      )
    `);
  }

  if (!existingAiTableNames.has('ai_assistants')) {
    await query(`
      CREATE TABLE ai_assistants (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        assistant_name VARCHAR(120) NOT NULL,
        model_id BIGINT NOT NULL,
        assistant_type VARCHAR(80) NOT NULL,
        system_prompt TEXT,
        can_read_device_data TINYINT NOT NULL DEFAULT 1,
        can_read_alarm_data TINYINT NOT NULL DEFAULT 1,
        can_read_history_data TINYINT NOT NULL DEFAULT 1,
        can_control_device TINYINT NOT NULL DEFAULT 0,
        enabled TINYINT NOT NULL DEFAULT 1,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_ai_assistant_model (model_id),
        INDEX idx_ai_assistant_enabled (enabled)
      )
    `);
  }

  if (!existingAiTableNames.has('ai_assignments')) {
    await query(`
      CREATE TABLE ai_assignments (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        user_id BIGINT NOT NULL,
        assistant_id BIGINT NOT NULL,
        enabled TINYINT NOT NULL DEFAULT 1,
        daily_limit INT NOT NULL DEFAULT 20,
        monthly_limit INT NOT NULL DEFAULT 300,
        allow_device_context TINYINT NOT NULL DEFAULT 1,
        assigned_by BIGINT,
        assigned_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uk_ai_assignment (user_id, assistant_id),
        INDEX idx_ai_assignment_user (user_id, enabled),
        INDEX idx_ai_assignment_assistant (assistant_id, enabled)
      )
    `);
  }

  if (!existingAiTableNames.has('ai_call_logs')) {
    await query(`
      CREATE TABLE ai_call_logs (
        id BIGINT PRIMARY KEY AUTO_INCREMENT,
        user_id BIGINT NOT NULL,
        assistant_id BIGINT,
	        model_id BIGINT,
	        question TEXT,
	        answer_summary TEXT,
	        prompt_tokens INT NOT NULL DEFAULT 0,
	        completion_tokens INT NOT NULL DEFAULT 0,
	        token_usage INT NOT NULL DEFAULT 0,
	        total_cost DECIMAL(12,6) NOT NULL DEFAULT 0,
	        success TINYINT NOT NULL DEFAULT 1,
        error_message TEXT,
        created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_ai_logs_user_time (user_id, created_at),
        INDEX idx_ai_logs_assistant_time (assistant_id, created_at)
      )
    `);
	  }

  const aiModelColumns = await query(
    `SELECT COLUMN_NAME AS column_name
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'ai_models'
       AND COLUMN_NAME IN ('input_token_price', 'output_token_price')`
  );
  const aiModelColumnNames = new Set((aiModelColumns || []).map((row) => row.column_name));
  if (!aiModelColumnNames.has('input_token_price')) {
    await query('ALTER TABLE ai_models ADD COLUMN input_token_price DECIMAL(12,6) NOT NULL DEFAULT 0 AFTER temperature');
  }
  if (!aiModelColumnNames.has('output_token_price')) {
    await query('ALTER TABLE ai_models ADD COLUMN output_token_price DECIMAL(12,6) NOT NULL DEFAULT 0 AFTER input_token_price');
  }

  const aiLogColumns = await query(
    `SELECT COLUMN_NAME AS column_name
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'ai_call_logs'
       AND COLUMN_NAME IN ('prompt_tokens', 'completion_tokens', 'total_cost')`
  );
  const aiLogColumnNames = new Set((aiLogColumns || []).map((row) => row.column_name));
  if (!aiLogColumnNames.has('prompt_tokens')) {
    await query('ALTER TABLE ai_call_logs ADD COLUMN prompt_tokens INT NOT NULL DEFAULT 0 AFTER answer_summary');
  }
  if (!aiLogColumnNames.has('completion_tokens')) {
    await query('ALTER TABLE ai_call_logs ADD COLUMN completion_tokens INT NOT NULL DEFAULT 0 AFTER prompt_tokens');
  }
  if (!aiLogColumnNames.has('total_cost')) {
    await query('ALTER TABLE ai_call_logs ADD COLUMN total_cost DECIMAL(12,6) NOT NULL DEFAULT 0 AFTER token_usage');
  }

	  for (const [key, value] of Object.entries(getRuntimeSystemDefaults())) {
    const configKey = SYSTEM_CONFIG_KEY_MAP[key];
    await query(
      `INSERT INTO system_configs (config_key, config_value, description)
       VALUES (:configKey, CAST(:configValue AS JSON), :description)
       ON DUPLICATE KEY UPDATE config_key = config_key`,
      {
        configKey,
        configValue: JSON.stringify(value),
        description: `default:${key}`
      }
    );
  }
}

function normalizeBoolean(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['1', 'true', 'yes', 'on', 'enabled'].includes(normalized)) return true;
    if (['0', 'false', 'no', 'off', 'disabled'].includes(normalized)) return false;
  }
  return fallback;
}

function maskApiKey(apiKey) {
  const raw = String(apiKey || '').trim();
  if (!raw) return '';
  if (raw.length <= 8) return '****';
  return `${raw.slice(0, 3)}****${raw.slice(-4)}`;
}

function normalizeAiModel(input = {}, existing = {}) {
  return {
    provider: String(input.provider ?? existing.provider ?? 'custom').trim() || 'custom',
    displayName: String(input.displayName ?? input.display_name ?? existing.display_name ?? existing.displayName ?? '').trim(),
    baseUrl: String(input.baseUrl ?? input.base_url ?? existing.base_url ?? existing.baseUrl ?? '').trim(),
    apiKey: input.apiKey ?? input.api_key ?? existing.api_key ?? existing.apiKey ?? '',
    modelName: String(input.modelName ?? input.model_name ?? existing.model_name ?? existing.modelName ?? '').trim(),
    maxTokens: Math.max(1, Number(input.maxTokens ?? input.max_tokens ?? existing.max_tokens ?? existing.maxTokens ?? 1024)),
    temperature: Math.min(2, Math.max(0, Number(input.temperature ?? existing.temperature ?? 0.7))),
    inputTokenPrice: Math.max(0, Number(input.inputTokenPrice ?? input.input_token_price ?? existing.input_token_price ?? existing.inputTokenPrice ?? 0)),
    outputTokenPrice: Math.max(0, Number(input.outputTokenPrice ?? input.output_token_price ?? existing.output_token_price ?? existing.outputTokenPrice ?? 0)),
    enabled: normalizeBoolean(input.enabled ?? existing.enabled, true),
    remark: String(input.remark ?? existing.remark ?? '').trim()
  };
}

function toAiModelResponse(row = {}) {
  return {
    id: row.id,
    provider: row.provider,
    displayName: row.display_name,
    baseUrl: row.base_url,
    apiKeyMasked: maskApiKey(row.api_key),
    modelName: row.model_name,
    maxTokens: Number(row.max_tokens || 1024),
    temperature: Number(row.temperature ?? 0.7),
    inputTokenPrice: Number(row.input_token_price || 0),
    outputTokenPrice: Number(row.output_token_price || 0),
    enabled: Number(row.enabled) === 1,
    remark: row.remark || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function normalizeAiAssistant(input = {}, existing = {}) {
  return {
    assistantName: String(input.assistantName ?? input.assistant_name ?? existing.assistant_name ?? '').trim(),
    modelId: Number(input.modelId ?? input.model_id ?? existing.model_id),
    assistantType: String(input.assistantType ?? input.assistant_type ?? existing.assistant_type ?? '通用聊天助手').trim(),
    systemPrompt: String(input.systemPrompt ?? input.system_prompt ?? existing.system_prompt ?? '').trim(),
    canReadDeviceData: normalizeBoolean(input.canReadDeviceData ?? input.can_read_device_data ?? existing.can_read_device_data, true),
    canReadAlarmData: normalizeBoolean(input.canReadAlarmData ?? input.can_read_alarm_data ?? existing.can_read_alarm_data, true),
    canReadHistoryData: normalizeBoolean(input.canReadHistoryData ?? input.can_read_history_data ?? existing.can_read_history_data, true),
    canControlDevice: false,
    enabled: normalizeBoolean(input.enabled ?? existing.enabled, true)
  };
}

function toAiAssistantResponse(row = {}) {
  return {
    id: row.id,
    assistantName: row.assistant_name,
    modelId: row.model_id,
    modelDisplayName: row.model_display_name || '',
    provider: row.provider || '',
    modelName: row.model_name || '',
    assistantType: row.assistant_type,
    systemPrompt: row.system_prompt || '',
    canReadDeviceData: Number(row.can_read_device_data) === 1,
    canReadAlarmData: Number(row.can_read_alarm_data) === 1,
    canReadHistoryData: Number(row.can_read_history_data) === 1,
    canControlDevice: false,
    enabled: Number(row.enabled) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function toAiAssignmentResponse(row = {}) {
  return {
    id: row.id,
    userId: row.user_id,
    username: row.username,
    assistantId: row.assistant_id,
    assistantName: row.assistant_name,
    assistantType: row.assistant_type,
    modelId: row.model_id,
    provider: row.provider,
    modelName: row.model_name,
    enabled: Number(row.enabled) === 1,
    dailyLimit: Number(row.daily_limit || 0),
    monthlyLimit: Number(row.monthly_limit || 0),
    allowDeviceContext: Number(row.allow_device_context) === 1,
    assignedAt: row.assigned_at,
    assignedBy: row.assigned_by,
    assignedByUsername: row.assigned_by_username || ''
  };
}

function parseConfigValue(rawValue) {
  if (rawValue === null || rawValue === undefined) return null;
  if (typeof rawValue !== 'string') return rawValue;

  try {
    return JSON.parse(rawValue);
  } catch (_error) {
    return rawValue;
  }
}

function sanitizeSystemSettings(input = {}) {
  const defaults = getRuntimeSystemDefaults();
  return {
    systemName: String(input.systemName || defaults.systemName).trim() || defaults.systemName,
    inviteCode: String(input.inviteCode || defaults.inviteCode).trim() || defaults.inviteCode,
    mqttServer: defaults.mqttServer,
    uploadInterval: Math.max(1, Number(input.uploadInterval) || defaults.uploadInterval),
    otaUrl: String(input.otaUrl || defaults.otaUrl).trim() || defaults.otaUrl,
    heartbeatTimeout: Math.max(30, Number(input.heartbeatTimeout) || defaults.heartbeatTimeout),
    alarmThresholdTemplate: String(input.alarmThresholdTemplate || defaults.alarmThresholdTemplate).trim() || defaults.alarmThresholdTemplate,
    alarmThresholds: normalizeAlarmThresholds(input.alarmThresholds),
    registerEnabled: normalizeBoolean(input.registerEnabled, defaults.registerEnabled),
    demoModeEnabled: normalizeBoolean(input.demoModeEnabled, defaults.demoModeEnabled)
  };
}

function normalizeAlarmThresholds(input) {
  const defaults = getRuntimeSystemDefaults().alarmThresholds;
  if (!input || typeof input !== 'object') return { ...defaults };
  const result = {};
  for (const metric of ['temperature', 'humidity', 'co2', 'nh3']) {
    const src = input[metric] || {};
    result[metric] = {
      warning: Math.max(0, Number(src.warning) || defaults[metric].warning),
      critical: Math.max(0, Number(src.critical) || defaults[metric].critical)
    };
  }
  return result;
}

async function getSystemSettings() {
  if (!mysqlEnabled) {
    const defaults = getRuntimeSystemDefaults();
    setAlarmThresholds(defaults.alarmThresholds);
    return defaults;
  }

  await ensureAdminTables();
  const rows = await query(
    `SELECT config_key, config_value
     FROM system_configs
     WHERE config_key IN (${Object.keys(SYSTEM_CONFIG_MAP).map((key) => `'${key}'`).join(', ')})`
  );

  const settings = getRuntimeSystemDefaults();
  for (const row of rows || []) {
    const mappedKey = SYSTEM_CONFIG_MAP[row.config_key];
    if (!mappedKey) continue;
    settings[mappedKey] = parseConfigValue(row.config_value);
  }

  const sanitized = sanitizeSystemSettings(settings);
  setAlarmThresholds(sanitized.alarmThresholds);
  return sanitized;
}

async function saveSystemSettings(nextSettings, updatedBy = null) {
  if (!mysqlEnabled) {
    return sanitizeSystemSettings(nextSettings);
  }

  await ensureAdminTables();
  const sanitized = sanitizeSystemSettings(nextSettings);

  for (const [appKey, value] of Object.entries(sanitized)) {
    const configKey = SYSTEM_CONFIG_KEY_MAP[appKey];
    await query(
      `INSERT INTO system_configs (config_key, config_value, updated_by)
       VALUES (:configKey, CAST(:configValue AS JSON), :updatedBy)
       ON DUPLICATE KEY UPDATE
         config_value = VALUES(config_value),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP`,
      {
        configKey,
        configValue: JSON.stringify(value),
        updatedBy
      }
    );
  }

  return sanitized;
}

async function writeOperationLog(req, { action, targetType = null, targetId = null, detail = null }) {
  if (!mysqlEnabled || !req.user?.id) return;

  await query(
    `INSERT INTO operation_logs (user_id, action, target_type, target_id, detail, ip)
     VALUES (:userId, :action, :targetType, :targetId, CAST(:detail AS JSON), :ip)`,
    {
      userId: req.user.id,
      action,
      targetType,
      targetId,
      detail: JSON.stringify(detail || {}),
      ip: req.ip || null
    }
  );
}

async function getDeviceRunMode(deviceId) {
  if (!mysqlEnabled) return 'manual';

  const rows = await query(
    `SELECT COALESCE(dc.run_mode, ds.run_mode, 'manual') AS run_mode,
            dc.config_json
     FROM devices d
     LEFT JOIN device_configs dc ON dc.device_id = d.device_id
     LEFT JOIN device_status ds ON ds.device_id = d.device_id
     WHERE d.device_id = :deviceId
     LIMIT 1`,
    { deviceId }
  );

  const runMode = rows?.[0]?.run_mode || 'manual';

  // 预设暂停时视为 manual，放行手动执行器指令
  if (runMode === 'preset' && rows?.[0]?.config_json) {
    try {
      const config = typeof rows[0].config_json === 'string'
        ? JSON.parse(rows[0].config_json)
        : rows[0].config_json;
      if (config.paused === true) return 'manual';
    } catch { /* ignore */ }
  }

  return runMode;
}

async function saveDeviceRunMode(deviceId, runMode, userId = null, configJson = {}) {
  if (!mysqlEnabled || !runMode) return;

  const hasSlots = configJson && configJson.slots && Array.isArray(configJson.slots) && configJson.slots.length > 0;
  const jsonStr = JSON.stringify(configJson || {});

  if (hasSlots) {
    // 包含完整预设配置时，完整覆盖 config_json
    await query(
      `INSERT INTO device_configs (device_id, run_mode, config_json, updated_by)
       VALUES (:deviceId, :runMode, CAST(:configJson AS JSON), :userId)
       ON DUPLICATE KEY UPDATE
         run_mode = VALUES(run_mode),
         config_json = VALUES(config_json),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP`,
      { deviceId, runMode, configJson: jsonStr, userId }
    );
  } else {
    // 仅切换模式时，只更新 run_mode，不覆盖 config_json
    await query(
      `INSERT INTO device_configs (device_id, run_mode, config_json, updated_by)
       VALUES (:deviceId, :runMode, CAST(:configJson AS JSON), :userId)
       ON DUPLICATE KEY UPDATE
         run_mode = VALUES(run_mode),
         updated_by = VALUES(updated_by),
         updated_at = CURRENT_TIMESTAMP`,
      { deviceId, runMode, configJson: jsonStr, userId }
    );
  }

  await query(
    `INSERT INTO device_status (device_id, run_mode, updated_at)
     VALUES (:deviceId, :runMode, NOW())
     ON DUPLICATE KEY UPDATE
       run_mode = VALUES(run_mode),
       updated_at = VALUES(updated_at)`,
    { deviceId, runMode }
  );
}

function publishAlarmBuzzerStop(deviceId, activeCount = 0) {
  return publishCommand({
    cmd_id: `ALARM_BUZZER_${Date.now()}`,
    device_id: deviceId,
    command_type: 'alarm_buzzer',
    payload: {
      alarm_active: false,
      active_count: activeCount
    }
  });
}

async function canAccessDevice(user, deviceId) {
  if (!mysqlEnabled || !user) return false;
  if (user.role === 'admin') return true;

  await ensureAdminTables();
  const rows = await query(
    `SELECT 1 AS ok
     FROM device_user_bindings
     WHERE user_id = :userId
       AND device_id = :deviceId
       AND status = 1
     LIMIT 1`,
    {
      userId: user.id,
      deviceId
    }
  );
  return Boolean(rows?.length);
}

function toFiniteNumber(value) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) ? numberValue : null;
}

function summarizeMetric(rows, field) {
  const values = rows.map((row) => toFiniteNumber(row[field])).filter((value) => value !== null);
  if (!values.length) return { avg: null, min: null, max: null };
  const sum = values.reduce((total, value) => total + value, 0);
  return {
    avg: Number((sum / values.length).toFixed(2)),
    min: Number(Math.min(...values).toFixed(2)),
    max: Number(Math.max(...values).toFixed(2))
  };
}

function relayOnMinutes(rows, field) {
  if (rows.length < 2) return 0;
  let minutes = 0;
  for (let index = 0; index < rows.length - 1; index++) {
    const current = rows[index];
    const next = rows[index + 1];
    if (Number(current[field]) <= 0) continue;
    const currentTime = new Date(current.reported_at).getTime();
    const nextTime = new Date(next.reported_at).getTime();
    if (!Number.isFinite(currentTime) || !Number.isFinite(nextTime) || nextTime <= currentTime) continue;
    minutes += Math.min(nextTime - currentTime, 5 * 60 * 1000) / 60000;
  }
  return Number(minutes.toFixed(1));
}

function formatMysqlDate(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return [
    date.getUTCFullYear(),
    pad(date.getUTCMonth() + 1),
    pad(date.getUTCDate())
  ].join('-') + ' ' + [
    pad(date.getUTCHours()),
    pad(date.getUTCMinutes()),
    pad(date.getUTCSeconds())
  ].join(':');
}

function getBeijingDateRange(dateText) {
  const match = String(dateText || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const now = new Date();
  const fallback = new Date(now.getTime() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const normalizedDate = match ? dateText : fallback;
  const [year, month, day] = normalizedDate.split('-').map(Number);
  const start = new Date(Date.UTC(year, month - 1, day, -8, 0, 0));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  return {
    date: normalizedDate,
    start,
    end,
    startText: formatMysqlDate(start),
    endText: formatMysqlDate(end)
  };
}

function buildHourlyTrend(rows, date) {
  const buckets = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${String(hour).padStart(2, '0')}:00`,
    rows: []
  }));

  for (const row of rows) {
    const timestamp = new Date(row.reported_at);
    if (Number.isNaN(timestamp.getTime())) continue;
    buckets[(timestamp.getUTCHours() + 8) % 24].rows.push(row);
  }

  return buckets.map((bucket) => {
    const ledValues = bucket.rows
      .map((row) => {
        const values = ['led_pwm1', 'led_pwm2', 'led_pwm3']
          .map((field) => toFiniteNumber(row[field]))
          .filter((value) => value !== null);
        return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
      })
      .filter((value) => value !== null);

    return {
      date,
      hour: bucket.hour,
      label: bucket.label,
      sample_count: bucket.rows.length,
      temperature: summarizeMetric(bucket.rows, 'temperature').avg,
      humidity: summarizeMetric(bucket.rows, 'humidity').avg,
      light: summarizeMetric(bucket.rows, 'light').avg,
      fan_pwm: summarizeMetric(bucket.rows, 'fan_pwm').avg,
      led_avg: ledValues.length
        ? Number((ledValues.reduce((sum, value) => sum + value, 0) / ledValues.length).toFixed(2))
        : null,
      relay_on_count: ['relay1', 'relay2', 'relay3']
        .map((field) => summarizeMetric(bucket.rows, field).avg)
        .filter((value) => value !== null && value > 0)
        .length
    };
  });
}

async function getAccessibleDevices(user) {
  if (!mysqlEnabled) {
    return [];
  }

  await ensureAdminTables();

  if (user?.role === 'admin') {
    return query(
      `SELECT device_id, name, location, online_status, last_seen_at, is_enabled
       FROM devices
       ORDER BY id DESC`
    );
  }

  return query(
    `SELECT DISTINCT
       d.id,
       d.device_id,
       d.name,
       d.location,
       d.online_status,
       d.last_seen_at,
       d.is_enabled
     FROM devices d
     INNER JOIN device_user_bindings dub
       ON dub.device_id = d.device_id
      AND dub.user_id = :userId
      AND dub.status = 1
     ORDER BY d.id DESC`,
    { userId: user.id }
  );
}

async function buildAiDeviceContext(user, { includeAlarms = true, includeHistory = true } = {}) {
  const devices = await getAccessibleDevices(user);
  const firstDevice = devices?.[0];
  if (!firstDevice?.device_id) {
    return {
      hasDevice: false,
      offline: true,
      text: '当前用户没有被授权的设备。'
    };
  }

  const statusRows = await query(
    `SELECT d.device_id, d.name, d.online_status, d.last_seen_at, d.is_enabled,
           ds.temperature, ds.humidity, ds.light, ds.pressure_pa, ds.co2, ds.nh3, ds.ds18b20,
            ds.fan_pwm, ds.led_pwm1, ds.led_pwm2, ds.led_pwm3,
            ds.relay1, ds.relay2, ds.relay3, ds.wifi_status,
            COALESCE(dc.run_mode, ds.run_mode) AS run_mode,
            ds.updated_at
     FROM devices d
     LEFT JOIN device_status ds ON ds.device_id = d.device_id
     LEFT JOIN device_configs dc ON dc.device_id = d.device_id
     WHERE d.device_id = :deviceId
     LIMIT 1`,
    { deviceId: firstDevice.device_id }
  );
  const status = statusRows?.[0] || {};
  const online = Number(status.is_enabled) === 1 && isRecentlySeen(status.updated_at || status.last_seen_at);
  const hasRealtimeData = Boolean(status.updated_at);

  const alarms = includeAlarms
    ? await query(
      `SELECT level, metric, message, status, occurred_at
       FROM alarms
       WHERE device_id = :deviceId
       ORDER BY occurred_at DESC
       LIMIT 5`,
      { deviceId: firstDevice.device_id }
    )
    : [];
  const historyRows = includeHistory
    ? await query(
      `SELECT temperature, humidity, light, pressure_pa, co2, nh3, reported_at
       FROM sensor_data
       WHERE device_id = :deviceId
       ORDER BY reported_at DESC
       LIMIT 24`,
      { deviceId: firstDevice.device_id }
    )
    : [];

  const values = (field) => (historyRows || [])
    .map((item) => Number(item[field]))
    .filter((value) => Number.isFinite(value));
  const average = (field) => {
    const fieldValues = values(field);
    if (!fieldValues.length) return '--';
    return (fieldValues.reduce((sum, value) => sum + value, 0) / fieldValues.length).toFixed(1);
  };

  const text = [
    `设备编号：${status.device_id || firstDevice.device_id}`,
    `设备名称：${status.name || firstDevice.name || '--'}`,
    `设备在线状态：${online ? '在线' : '离线'}`,
    `最近更新时间：${status.updated_at || status.last_seen_at || '--'}`,
    `温度：${status.temperature ?? '--'} ℃`,
    `湿度：${status.humidity ?? '--'} %`,
    `光照：${status.light ?? '--'} lux`,
    `气压：${status.pressure_pa === null || status.pressure_pa === undefined ? '--' : (Number(status.pressure_pa) / 100).toFixed(1)} hPa`,
    `CO2：${status.co2 ?? '--'} ppm`,
    `NH3：${status.nh3 ?? '--'} ppm`,
    `DS18B20：${status.ds18b20 ?? '--'} ℃`,
    `FAN_PWM：${status.fan_pwm ?? '--'} %`,
    `LED_PWM1：${status.led_pwm1 ?? '--'} %`,
    `LED_PWM2：${status.led_pwm2 ?? '--'} %`,
    `LED_PWM3：${status.led_pwm3 ?? '--'} %`,
    `RELAY1~3：${status.relay1 ?? '--'} / ${status.relay2 ?? '--'} / ${status.relay3 ?? '--'}`,
    `当前控制模式：${status.run_mode || '--'}`,
    `最近报警：${(alarms || []).map((item) => `${item.level || ''} ${item.metric || ''} ${item.message || ''}`).join('；') || '无'}`,
    `近24条历史均值：温度 ${average('temperature')} ℃，湿度 ${average('humidity')} %，CO2 ${average('co2')} ppm，NH3 ${average('nh3')} ppm`
  ].join('\n');

  return {
    hasDevice: true,
    offline: !online || !hasRealtimeData,
    deviceId: firstDevice.device_id,
    status,
    alarms,
    history: historyRows || [],
    text
  };
}

function buildLocalAiReply({ question, context }) {
  if (isDeviceRelatedQuestion(question) && (!context?.hasDevice || context.offline)) {
    return '当前设备离线或暂无实时数据，无法判断实时环境，请检查 STM32、ESP32-S3、MQTT 或服务器连接。';
  }

  const q = String(question || '');
  if (!isDeviceRelatedQuestion(q)) {
    if (/欢迎|标语|介绍|文案/.test(q)) {
      return '欢迎使用智能鸡舍环境监控平台，让设备状态、环境数据与养殖管理更清晰、更高效。';
    }
    return '可以的。我可以和你进行正常聊天，也可以帮助你做内容整理、技术解释、方案规划、文案撰写和项目问题分析。';
  }

  const s = context.status || {};
  const parts = [];
  if (q.includes('报警')) {
    parts.push(`最近报警：${context.alarms?.length ? context.alarms.map((item) => item.message).join('；') : '暂无报警记录'}`);
  } else if (q.includes('温度最高')) {
    const temps = (context.history || []).map((item) => Number(item.temperature)).filter(Number.isFinite);
    parts.push(temps.length ? `近24条历史数据中最高温度为 ${Math.max(...temps).toFixed(1)} ℃。` : '暂无历史温度数据。');
  } else if (q.includes('风扇')) {
    parts.push(`当前风扇 PWM 为 ${s.fan_pwm ?? '--'}%。如果风扇持续运行，通常与温度、CO2、NH3 或自动控制阈值有关。`);
  } else if (q.includes('补光') || q.includes('光')) {
    parts.push(`当前光照为 ${s.light ?? '--'} lux，LED 输出为 ${s.led_pwm1 ?? '--'}%、${s.led_pwm2 ?? '--'}%、${s.led_pwm3 ?? '--'}%。`);
  } else {
    parts.push(`当前环境：温度 ${s.temperature ?? '--'} ℃，湿度 ${s.humidity ?? '--'}%，CO2 ${s.co2 ?? '--'} ppm，NH3 ${s.nh3 ?? '--'} ppm。`);
  }
  parts.push('第一版 AI 助手只提供分析建议，不会直接控制风扇、LED、继电器或 MQTT 指令。');
  return parts.join('\n');
}

function buildMissingApiKeyReply(modelName = '') {
  return `当前助手绑定的模型 ${modelName || 'AI 模型'} 尚未配置 API Key，暂时无法调用真实大模型。请联系管理员在“AI模型管理”中补充 API Key 后再使用。`;
}

function isDeviceRelatedQuestion(question = '') {
  return /设备(状态|数据|离线|在线|故障|编号)?|实时环境|当前环境|温度|湿度|光照|补光|风扇|继电器|报警|离线|在线|CO2|NH3|氨气|曲线|传感器|STM32|ESP32|MQTT|LED|PWM/i.test(String(question));
}

function estimateTokens(text = '') {
  return Math.max(1, Math.ceil(String(text).length / 4));
}

function calculateAiCost({ promptTokens = 0, completionTokens = 0, inputTokenPrice = 0, outputTokenPrice = 0 }) {
  return Number(((promptTokens / 1000) * Number(inputTokenPrice || 0) + (completionTokens / 1000) * Number(outputTokenPrice || 0)).toFixed(6));
}

function buildAiMessages({ assignment, question, context, includeDeviceContext }) {
  const rules = [
    '你是智能鸡舍 Web 平台中的 AI 助手。',
    '你可以进行正常的通用聊天、解释问题、写作、总结、规划和技术答疑。',
    '如果用户问题涉及鸡舍设备、环境、报警、历史数据或控制状态，必须基于提供的真实上下文回答。',
    '如果上下文显示设备离线或暂无实时数据，只能说明无法判断实时环境，不得编造温度、湿度、CO2、NH3、PWM 等数据。',
    '第一版禁止直接控制风扇、LED、继电器或 MQTT 指令，只能提供建议。'
  ];
  if (assignment?.system_prompt) {
    rules.push(`管理员定义的助手提示词：${assignment.system_prompt}`);
  }
  if (includeDeviceContext && context?.text) {
    rules.push(`设备上下文：\n${context.text}`);
  }
  return [
    { role: 'system', content: rules.join('\n') },
    { role: 'user', content: question }
  ];
}

export function createApiRouter(io) {
  const router = Router();

  router.get('/health', async (_req, res) => {
    let database = mysqlEnabled ? 'configured' : 'demo-mode';

    if (mysqlEnabled) {
      try {
        await query('SELECT 1 AS ok');
        database = 'connected';
      } catch (error) {
        database = `error: ${error.code || error.message}`;
      }
    }

    ok(res, {
      ok: true,
      service: 'chicken-house-backend',
      database,
      mqtt: getMqttState(),
      time: new Date().toISOString()
    });
  });

  router.get('/system/public-config', async (_req, res, next) => {
    try {
      const settings = await getSystemSettings();
      ok(res, {
        systemName: settings.systemName,
        registerEnabled: settings.registerEnabled,
        demoModeEnabled: settings.demoModeEnabled
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/login', async (req, res, next) => {
    try {
      const username = String(req.body.username || '').trim();
      const password = String(req.body.password || '');
      const role = String(req.body.role || '').trim();

      if (!username || !password) {
        fail(res, 400, '用户名和密码不能为空');
        return;
      }

      const rows = await query(
        `SELECT id, username, password_hash, role, phone, email, status, created_at
         FROM users
         WHERE username = :username
         LIMIT 1`,
        { username }
      );
      const user = rows?.[0];
      const invalidLoginMessage = role === 'admin' ? '管理员账号或密码错误' : role === 'user' ? '用户账号或密码错误' : '用户名或密码错误';

      if (!user || user.status !== 1 || !(await verifyPassword(password, user.password_hash))) {
        fail(res, 401, invalidLoginMessage);
        return;
      }

      if (role && user.role !== role) {
        fail(res, 401, invalidLoginMessage);
        return;
      }

      const token = signToken(user);
      delete user.password_hash;
      ok(res, { token, user });
    } catch (error) {
      next(error);
    }
  });

  router.post('/auth/register', async (req, res, next) => {
    try {
      const username = String(req.body.username || '').trim();
      const password = String(req.body.password || '');
      const email = req.body.email || null;
      const phone = req.body.phone || null;
      const inviteCode = String(req.body.inviteCode || '').trim();
      const settings = await getSystemSettings();

      if (!username) {
        fail(res, 400, '用户名不能为空');
        return;
      }

      if (!settings.registerEnabled) {
        fail(res, 403, '当前系统已关闭注册功能');
        return;
      }

      if (password.length < 6) {
        fail(res, 400, '密码长度不能小于 6 位');
        return;
      }

      if (!inviteCode) {
        fail(res, 400, '请输入邀请码');
        return;
      }

      if (inviteCode !== settings.inviteCode) {
        fail(res, 400, '邀请码错误，无法注册');
        return;
      }

      const passwordHash = await hashPassword(password);
      await query(
        `INSERT INTO users (username, password_hash, role, phone, email)
         VALUES (:username, :passwordHash, 'user', :phone, :email)`,
        { username, passwordHash, phone, email }
      );

      ok(res, { username }, 'ok', 201);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        fail(res, 409, '用户名已存在');
        return;
      }
      next(error);
    }
  });

  router.get('/auth/me', requireAuth, (req, res) => {
    ok(res, req.user);
  });

  router.put('/auth/profile', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const nextUsername = String(req.body.username || '').trim();
      if (!nextUsername) {
        fail(res, 400, '用户名不能为空');
        return;
      }

      const currentRows = await query(
        `SELECT id, username, role, phone, email, status, created_at
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId: req.user.id }
      );
      const currentUser = currentRows?.[0];

      if (!currentUser) {
        fail(res, 404, '用户不存在');
        return;
      }

      await query(
        `UPDATE users
         SET username = :username
         WHERE id = :userId`,
        { userId: req.user.id, username: nextUsername }
      );

      const updatedUser = {
        ...currentUser,
        username: nextUsername
      };

      await writeOperationLog(req, {
        action: 'update_self_profile',
        targetType: 'user',
        targetId: String(req.user.id),
        detail: {
          username_from: currentUser.username,
          username_to: nextUsername
        }
      });

      ok(res, {
        token: signToken(updatedUser),
        user: updatedUser
      });
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        fail(res, 409, '用户名已存在');
        return;
      }
      next(error);
    }
  });

  router.put('/auth/password', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const currentPassword = String(req.body.currentPassword || '');
      const newPassword = String(req.body.newPassword || '');

      if (!currentPassword) {
        fail(res, 400, '请输入当前密码');
        return;
      }

      if (!newPassword) {
        fail(res, 400, '请输入新密码');
        return;
      }

      if (newPassword.length < 6) {
        fail(res, 400, '密码长度不能小于 6 位');
        return;
      }

      const rows = await query(
        `SELECT id, username, password_hash
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId: req.user.id }
      );
      const currentUser = rows?.[0];

      if (!currentUser) {
        fail(res, 404, '用户不存在');
        return;
      }

      if (!(await verifyPassword(currentPassword, currentUser.password_hash))) {
        fail(res, 400, '当前密码错误');
        return;
      }

      const passwordHash = await hashPassword(newPassword);
      await query(
        `UPDATE users
         SET password_hash = :passwordHash
         WHERE id = :userId`,
        { userId: req.user.id, passwordHash }
      );

      await writeOperationLog(req, {
        action: 'change_self_password',
        targetType: 'user',
        targetId: String(req.user.id),
        detail: {
          username: currentUser.username
        }
      });

      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/users', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      await ensureAdminTables();
      const rows = await query(
        `SELECT
           u.id,
           u.username,
           u.role,
           u.phone,
           u.email,
           u.status,
           u.created_at,
           COUNT(DISTINCT dub.device_id) AS bound_devices
         FROM users u
         LEFT JOIN device_user_bindings dub
           ON dub.user_id = u.id
          AND dub.status = 1
         GROUP BY u.id, u.username, u.role, u.phone, u.email, u.status, u.created_at
         ORDER BY u.created_at DESC`
      );

      ok(
        res,
        (rows || []).map((user) => ({
          ...user,
          status: Number(user.status) === 1 ? 'enabled' : 'disabled',
          bound_devices: Number(user.bound_devices || 0)
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  router.patch('/admin/users/:userId/status', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const userId = Number(req.params.userId);
      const status = String(req.body.status || '');
      const nextStatus = status === 'enabled' ? 1 : status === 'disabled' ? 0 : null;

      if (!Number.isInteger(userId) || userId <= 0 || nextStatus === null) {
        fail(res, 400, '参数错误');
        return;
      }

      if (req.user.id === userId) {
        fail(res, 400, '不能修改当前登录管理员自己的状态');
        return;
      }

      const rows = await query(
        `SELECT id, username, role, status
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId }
      );
      const target = rows?.[0];

      if (!target) {
        fail(res, 404, '用户不存在');
        return;
      }

      if (target.role === 'admin') {
        fail(res, 403, '管理员账号不允许在此处禁用');
        return;
      }

      await query(
        `UPDATE users
         SET status = :status
         WHERE id = :userId`,
        { userId, status: nextStatus }
      );

      await writeOperationLog(req, {
        action: nextStatus === 1 ? 'enable_user' : 'disable_user',
        targetType: 'user',
        targetId: String(userId),
        detail: { username: target.username, status: nextStatus === 1 ? 'enabled' : 'disabled' }
      });

      ok(res, { id: userId, status: nextStatus === 1 ? 'enabled' : 'disabled' });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/admin/users/:userId', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        fail(res, 400, '参数错误');
        return;
      }

      if (req.user.id === userId) {
        fail(res, 400, '不能删除当前登录管理员自己');
        return;
      }

      const rows = await query(
        `SELECT id, username, role
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId }
      );
      const target = rows?.[0];

      if (!target) {
        fail(res, 404, '用户不存在');
        return;
      }

      if (target.role === 'admin') {
        fail(res, 403, '管理员账号不允许删除');
        return;
      }

      await ensureAdminTables();
      await query('DELETE FROM device_user_bindings WHERE user_id = :userId', { userId });
      await query('DELETE FROM user_permissions WHERE user_id = :userId', { userId });
      await query('DELETE FROM users WHERE id = :userId', { userId });

      await writeOperationLog(req, {
        action: 'delete_user',
        targetType: 'user',
        targetId: String(userId),
        detail: { username: target.username }
      });

      ok(res, { id: userId, username: target.username });
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/users/:userId/reset-password', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        fail(res, 400, '参数错误');
        return;
      }

      const rows = await query(
        `SELECT id, username, role
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId }
      );
      const target = rows?.[0];

      if (!target) {
        fail(res, 404, '用户不存在');
        return;
      }

      if (target.role === 'admin') {
        fail(res, 403, '管理员账号不允许在此处重置');
        return;
      }

      const passwordHash = await hashPassword(DEFAULT_RESET_PASSWORD);
      await query(
        `UPDATE users
         SET password_hash = :passwordHash
         WHERE id = :userId`,
        { userId, passwordHash }
      );

      await writeOperationLog(req, {
        action: 'reset_user_password',
        targetType: 'user',
        targetId: String(userId),
        detail: { username: target.username, reset_to: DEFAULT_RESET_PASSWORD }
      });

      ok(res, {
        id: userId,
        username: target.username,
        reset_password: DEFAULT_RESET_PASSWORD
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/user-permissions', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      await ensureAdminTables();
      const rows = await query(
        `SELECT
           u.id AS user_id,
           u.username,
           COALESCE(up.can_view_environment_data, 1) AS can_view_environment_data,
           COALESCE(up.can_view_history_curves, 1) AS can_view_history_curves,
           COALESCE(up.can_view_realtime_camera, 1) AS can_view_realtime_camera,
           COALESCE(up.can_use_manual_control, 1) AS can_use_manual_control,
           COALESCE(up.can_use_presets, 1) AS can_use_presets,
           COALESCE(up.can_view_alarms, 1) AS can_view_alarms,
           COALESCE(up.can_export_reports, 1) AS can_export_reports
         FROM users u
         LEFT JOIN user_permissions up ON up.user_id = u.id
         WHERE u.role = 'user'
         ORDER BY u.created_at DESC`
      );

      ok(
        res,
        (rows || []).map((row) => ({
          user_id: row.user_id,
          username: row.username,
          viewEnvironmentData: Boolean(row.can_view_environment_data),
          viewHistoryCurves: Boolean(row.can_view_history_curves),
          viewRealtimeCamera: Boolean(row.can_view_realtime_camera),
          useManualControl: Boolean(row.can_use_manual_control),
          usePresets: Boolean(row.can_use_presets),
          viewAlarms: Boolean(row.can_view_alarms),
          exportReports: Boolean(row.can_export_reports)
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  router.put('/admin/users/:userId/permissions', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const userId = Number(req.params.userId);
      if (!Number.isInteger(userId) || userId <= 0) {
        fail(res, 400, '参数错误');
        return;
      }

      const rows = await query(
        `SELECT id, username, role
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId }
      );
      const target = rows?.[0];

      if (!target) {
        fail(res, 404, '用户不存在');
        return;
      }

      if (target.role !== 'user') {
        fail(res, 403, '只能修改普通用户权限');
        return;
      }

      await ensureAdminTables();
      const permissions = {
        canViewEnvironmentData: req.body.viewEnvironmentData !== false,
        canViewHistoryCurves: req.body.viewHistoryCurves !== false,
        canViewRealtimeCamera: req.body.viewRealtimeCamera !== false,
        canUseManualControl: req.body.useManualControl !== false,
        canUsePresets: req.body.usePresets !== false,
        canViewAlarms: req.body.viewAlarms !== false,
        canExportReports: req.body.exportReports !== false
      };

      await query(
        `INSERT INTO user_permissions (
           user_id,
           can_view_environment_data,
           can_view_history_curves,
           can_view_realtime_camera,
           can_use_manual_control,
           can_use_presets,
           can_view_alarms,
           can_export_reports
         ) VALUES (
           :userId,
           :canViewEnvironmentData,
           :canViewHistoryCurves,
           :canViewRealtimeCamera,
           :canUseManualControl,
           :canUsePresets,
           :canViewAlarms,
           :canExportReports
         )
         ON DUPLICATE KEY UPDATE
           can_view_environment_data = VALUES(can_view_environment_data),
           can_view_history_curves = VALUES(can_view_history_curves),
           can_view_realtime_camera = VALUES(can_view_realtime_camera),
           can_use_manual_control = VALUES(can_use_manual_control),
           can_use_presets = VALUES(can_use_presets),
           can_view_alarms = VALUES(can_view_alarms),
           can_export_reports = VALUES(can_export_reports)`,
        { userId, ...permissions }
      );

      await writeOperationLog(req, {
        action: 'update_user_permissions',
        targetType: 'user',
        targetId: String(userId),
        detail: { username: target.username, permissions }
      });

      ok(res, {
        user_id: userId,
        username: target.username,
        viewEnvironmentData: permissions.canViewEnvironmentData,
        viewHistoryCurves: permissions.canViewHistoryCurves,
        viewRealtimeCamera: permissions.canViewRealtimeCamera,
        useManualControl: permissions.canUseManualControl,
        usePresets: permissions.canUsePresets,
        viewAlarms: permissions.canViewAlarms,
        exportReports: permissions.canExportReports
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/operation-logs', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      const rows = await query(
        `SELECT
           ol.id,
           ol.action,
           ol.target_type,
           ol.target_id,
           ol.detail,
           ol.created_at,
           u.username AS operator
         FROM operation_logs ol
         LEFT JOIN users u ON u.id = ol.user_id
         ORDER BY ol.created_at DESC
         LIMIT 50`
      );

      ok(res, rows || []);
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/system-settings', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      const settings = await getSystemSettings();
      ok(res, settings);
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/ai/providers', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      await ensureAdminTables();
      const defaults = ['OpenAI', 'DeepSeek', 'Qwen', 'Kimi', 'MiniMax', 'Mimo', 'OpenAI-Compatible'];
      for (const providerName of defaults) {
        await query(
          `INSERT INTO ai_providers (provider, display_name, base_url, enabled)
           VALUES (:provider, :displayName, '', 1)
           ON DUPLICATE KEY UPDATE provider = provider`,
          { provider: providerName, displayName: providerName }
        );
      }
      const rows = await query('SELECT * FROM ai_providers ORDER BY id ASC');
      ok(res, rows || []);
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/ai/providers', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const provider = String(req.body.provider || '').trim();
      const displayName = String(req.body.displayName || req.body.display_name || provider).trim();
      const baseUrl = String(req.body.baseUrl || req.body.base_url || '').trim();
      const enabled = normalizeBoolean(req.body.enabled, true);
      const remark = String(req.body.remark || '').trim();
      if (!provider || !displayName) {
        fail(res, 400, '供应商名称和显示名称不能为空');
        return;
      }
      await query(
        `INSERT INTO ai_providers (provider, display_name, base_url, enabled, remark)
         VALUES (:provider, :displayName, :baseUrl, :enabled, :remark)`,
        { provider, displayName, baseUrl, enabled: enabled ? 1 : 0, remark }
      );
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.put('/admin/ai/providers/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      const provider = String(req.body.provider || '').trim();
      const displayName = String(req.body.displayName || req.body.display_name || provider).trim();
      const baseUrl = String(req.body.baseUrl || req.body.base_url || '').trim();
      const enabled = normalizeBoolean(req.body.enabled, true);
      const remark = String(req.body.remark || '').trim();
      await query(
        `UPDATE ai_providers
         SET provider = :provider, display_name = :displayName, base_url = :baseUrl, enabled = :enabled, remark = :remark
         WHERE id = :id`,
        { id, provider, displayName, baseUrl, enabled: enabled ? 1 : 0, remark }
      );
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/admin/ai/providers/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      await query('DELETE FROM ai_providers WHERE id = :id', { id: Number(req.params.id) });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/ai/models', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      await ensureAdminTables();
      const rows = await query('SELECT * FROM ai_models ORDER BY updated_at DESC, id DESC');
      ok(res, (rows || []).map(toAiModelResponse));
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/ai/models', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const model = normalizeAiModel(req.body);
      if (!model.displayName || !model.baseUrl || !model.modelName) {
        fail(res, 400, '模型显示名称、Base URL 和模型名称不能为空');
        return;
      }
	      await query(
	        `INSERT INTO ai_models (
             provider, display_name, base_url, api_key, model_name, max_tokens, temperature,
             input_token_price, output_token_price, enabled, remark
           )
	         VALUES (
             :provider, :displayName, :baseUrl, :apiKey, :modelName, :maxTokens, :temperature,
             :inputTokenPrice, :outputTokenPrice, :enabled, :remark
           )`,
	        { ...model, enabled: model.enabled ? 1 : 0 }
      );
      await writeOperationLog(req, { action: 'create_ai_model', targetType: 'ai_model', detail: { displayName: model.displayName, provider: model.provider } });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.put('/admin/ai/models/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      const rows = await query('SELECT * FROM ai_models WHERE id = :id LIMIT 1', { id });
      const existing = rows?.[0];
      if (!existing) {
        fail(res, 404, 'AI 模型不存在');
        return;
      }
      const model = normalizeAiModel(req.body, existing);
      await query(
        `UPDATE ai_models
         SET provider = :provider,
             display_name = :displayName,
             base_url = :baseUrl,
             api_key = :apiKey,
	             model_name = :modelName,
	             max_tokens = :maxTokens,
	             temperature = :temperature,
	             input_token_price = :inputTokenPrice,
	             output_token_price = :outputTokenPrice,
	             enabled = :enabled,
             remark = :remark
         WHERE id = :id`,
        { ...model, enabled: model.enabled ? 1 : 0, id }
      );
      await writeOperationLog(req, { action: 'update_ai_model', targetType: 'ai_model', targetId: String(id), detail: { displayName: model.displayName, provider: model.provider } });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/admin/ai/models/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      await query('DELETE FROM ai_models WHERE id = :id', { id });
      await writeOperationLog(req, { action: 'delete_ai_model', targetType: 'ai_model', targetId: String(id) });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/ai/models/:id/test', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      const rows = await query('SELECT * FROM ai_models WHERE id = :id LIMIT 1', { id });
      const model = rows?.[0];
	      if (!model) {
	        fail(res, 404, 'AI 模型不存在');
	        return;
	      }
        if (Number(model.enabled) !== 1) {
          ok(res, { success: false, message: '模型已禁用' });
          return;
        }
        if (!model.base_url || !model.model_name || !model.api_key) {
          ok(res, { success: false, message: '模型 Base URL、模型名称或 API Key 未配置完整' });
          return;
        }
        try {
          const provider = getAiProvider(model.provider);
          const result = await provider.sendChatMessage({
            baseUrl: model.base_url,
            apiKey: model.api_key,
            modelName: model.model_name,
            messages: [
              { role: 'system', content: '你是模型连通性测试助手。' },
              { role: 'user', content: '请回复 OK' }
            ],
            temperature: 0,
            maxTokens: 16
          });
          ok(res, {
            success: true,
            message: `模型连接成功：${String(result.content || '').slice(0, 80) || 'OK'}`
          });
          return;
        } catch (providerError) {
          ok(res, {
            success: false,
            message: `模型连接失败：${providerError.message || '未知错误'}`
          });
          return;
        }
	    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/ai/assistants', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      await ensureAdminTables();
      const rows = await query(
        `SELECT aa.*, am.display_name AS model_display_name, am.provider, am.model_name
         FROM ai_assistants aa
         LEFT JOIN ai_models am ON am.id = aa.model_id
         ORDER BY aa.updated_at DESC, aa.id DESC`
      );
      ok(res, (rows || []).map(toAiAssistantResponse));
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/ai/assistants', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const assistant = normalizeAiAssistant(req.body);
      if (!assistant.assistantName || !Number.isInteger(assistant.modelId)) {
        fail(res, 400, '助手名称和绑定模型不能为空');
        return;
      }
      await query(
        `INSERT INTO ai_assistants (
           assistant_name, model_id, assistant_type, system_prompt,
           can_read_device_data, can_read_alarm_data, can_read_history_data, can_control_device, enabled
         ) VALUES (
           :assistantName, :modelId, :assistantType, :systemPrompt,
           :canReadDeviceData, :canReadAlarmData, :canReadHistoryData, 0, :enabled
         )`,
        {
          ...assistant,
          canReadDeviceData: assistant.canReadDeviceData ? 1 : 0,
          canReadAlarmData: assistant.canReadAlarmData ? 1 : 0,
          canReadHistoryData: assistant.canReadHistoryData ? 1 : 0,
          enabled: assistant.enabled ? 1 : 0
        }
      );
      await writeOperationLog(req, { action: 'create_ai_assistant', targetType: 'ai_assistant', detail: { assistantName: assistant.assistantName } });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.put('/admin/ai/assistants/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      const rows = await query('SELECT * FROM ai_assistants WHERE id = :id LIMIT 1', { id });
      const existing = rows?.[0];
      if (!existing) {
        fail(res, 404, 'AI 助手不存在');
        return;
      }
      const assistant = normalizeAiAssistant(req.body, existing);
      await query(
        `UPDATE ai_assistants
         SET assistant_name = :assistantName,
             model_id = :modelId,
             assistant_type = :assistantType,
             system_prompt = :systemPrompt,
             can_read_device_data = :canReadDeviceData,
             can_read_alarm_data = :canReadAlarmData,
             can_read_history_data = :canReadHistoryData,
             can_control_device = 0,
             enabled = :enabled
         WHERE id = :id`,
        {
          ...assistant,
          canReadDeviceData: assistant.canReadDeviceData ? 1 : 0,
          canReadAlarmData: assistant.canReadAlarmData ? 1 : 0,
          canReadHistoryData: assistant.canReadHistoryData ? 1 : 0,
          enabled: assistant.enabled ? 1 : 0,
          id
        }
      );
      await writeOperationLog(req, { action: 'update_ai_assistant', targetType: 'ai_assistant', targetId: String(id), detail: { assistantName: assistant.assistantName } });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/admin/ai/assistants/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      await query('DELETE FROM ai_assistants WHERE id = :id', { id });
      await writeOperationLog(req, { action: 'delete_ai_assistant', targetType: 'ai_assistant', targetId: String(id) });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/ai/assignments', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      await ensureAdminTables();
      const rows = await query(
        `SELECT ag.*, u.username, admin_user.username AS assigned_by_username,
                aa.assistant_name, aa.assistant_type, aa.model_id,
                am.provider, am.model_name
         FROM ai_assignments ag
         LEFT JOIN users u ON u.id = ag.user_id
         LEFT JOIN users admin_user ON admin_user.id = ag.assigned_by
         LEFT JOIN ai_assistants aa ON aa.id = ag.assistant_id
         LEFT JOIN ai_models am ON am.id = aa.model_id
         ORDER BY ag.assigned_at DESC, ag.id DESC`
      );
      ok(res, (rows || []).map(toAiAssignmentResponse));
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/ai/assignments', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const payload = {
        userId: Number(req.body.userId),
        assistantId: Number(req.body.assistantId),
        enabled: normalizeBoolean(req.body.enabled, true),
        dailyLimit: Math.max(1, Number(req.body.dailyLimit) || 20),
        monthlyLimit: Math.max(1, Number(req.body.monthlyLimit) || 300),
        allowDeviceContext: normalizeBoolean(req.body.allowDeviceContext, true)
      };
      if (!Number.isInteger(payload.userId) || !Number.isInteger(payload.assistantId)) {
        fail(res, 400, '用户和 AI 助手不能为空');
        return;
      }
      await query(
        `INSERT INTO ai_assignments (user_id, assistant_id, enabled, daily_limit, monthly_limit, allow_device_context, assigned_by)
         VALUES (:userId, :assistantId, :enabled, :dailyLimit, :monthlyLimit, :allowDeviceContext, :assignedBy)
         ON DUPLICATE KEY UPDATE
           enabled = VALUES(enabled),
           daily_limit = VALUES(daily_limit),
           monthly_limit = VALUES(monthly_limit),
           allow_device_context = VALUES(allow_device_context),
           assigned_by = VALUES(assigned_by),
           updated_at = CURRENT_TIMESTAMP`,
        {
          ...payload,
          enabled: payload.enabled ? 1 : 0,
          allowDeviceContext: payload.allowDeviceContext ? 1 : 0,
          assignedBy: req.user.id
        }
      );
      await writeOperationLog(req, { action: 'assign_ai_assistant', targetType: 'ai_assignment', detail: payload });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.put('/admin/ai/assignments/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      await query(
        `UPDATE ai_assignments
         SET enabled = :enabled,
             daily_limit = :dailyLimit,
             monthly_limit = :monthlyLimit,
             allow_device_context = :allowDeviceContext,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = :id`,
        {
          id,
          enabled: normalizeBoolean(req.body.enabled, true) ? 1 : 0,
          dailyLimit: Math.max(1, Number(req.body.dailyLimit) || 20),
          monthlyLimit: Math.max(1, Number(req.body.monthlyLimit) || 300),
          allowDeviceContext: normalizeBoolean(req.body.allowDeviceContext, true) ? 1 : 0
        }
      );
      await writeOperationLog(req, { action: 'update_ai_assignment', targetType: 'ai_assignment', targetId: String(id) });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/admin/ai/assignments/:id', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const id = Number(req.params.id);
      await query('DELETE FROM ai_assignments WHERE id = :id', { id });
      await writeOperationLog(req, { action: 'delete_ai_assignment', targetType: 'ai_assignment', targetId: String(id) });
      ok(res, { success: true });
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/ai/call-logs', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      await ensureAdminTables();
      const rows = await query(
        `SELECT log.*, u.username, aa.assistant_name, am.provider, am.model_name
         FROM ai_call_logs log
         LEFT JOIN users u ON u.id = log.user_id
         LEFT JOIN ai_assistants aa ON aa.id = log.assistant_id
         LEFT JOIN ai_models am ON am.id = log.model_id
         ORDER BY log.created_at DESC
         LIMIT 100`
      );
      ok(res, rows || []);
    } catch (error) {
      next(error);
    }
  });

  router.put('/admin/system-settings', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      const currentSettings = await getSystemSettings();
      const nextSettings = await saveSystemSettings(
        {
          ...currentSettings,
          ...req.body
        },
        req.user.id
      );

      setAlarmThresholds(nextSettings.alarmThresholds);

      await writeOperationLog(req, {
        action: 'update_system_settings',
        targetType: 'system_config',
        targetId: 'global',
        detail: nextSettings
      });

      ok(res, nextSettings);
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/devices', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      await ensureAdminTables();
      const rows = await query(
        `SELECT
           d.id,
           d.device_id,
           d.name,
           d.location,
           d.stm32_version,
           d.esp32_version,
           d.online_status,
           d.last_seen_at,
           d.is_enabled,
           owner_binding.user_id AS owner_user_id,
           owner_user.username AS owner_username,
           COUNT(DISTINCT active_binding.user_id) AS bound_user_count,
           GROUP_CONCAT(DISTINCT active_binding.user_id ORDER BY active_binding.user_id SEPARATOR ',') AS bound_user_ids,
           GROUP_CONCAT(DISTINCT active_user.username ORDER BY active_user.username SEPARATOR '、') AS bound_usernames
         FROM devices d
         LEFT JOIN device_user_bindings owner_binding
           ON owner_binding.id = (
             SELECT dub2.id
             FROM device_user_bindings dub2
             WHERE dub2.device_id = d.device_id
               AND dub2.binding_role = 'owner'
               AND dub2.status = 1
             ORDER BY dub2.updated_at DESC, dub2.id DESC
             LIMIT 1
           )
         LEFT JOIN users owner_user ON owner_user.id = owner_binding.user_id
         LEFT JOIN device_user_bindings active_binding
           ON active_binding.device_id = d.device_id
          AND active_binding.status = 1
         LEFT JOIN users active_user ON active_user.id = active_binding.user_id
         GROUP BY
           d.id,
           d.device_id,
           d.name,
           d.location,
           d.stm32_version,
           d.esp32_version,
           d.online_status,
           d.last_seen_at,
           d.is_enabled,
           owner_binding.user_id,
           owner_user.username
         ORDER BY d.created_at DESC, d.id DESC`
      );

      ok(
        res,
        (rows || []).map((device) => ({
          ...device,
          online_status: isRecentlySeen(device.last_seen_at) ? 'online' : 'offline',
          is_enabled: Number(device.is_enabled) === 1,
          bound_user_count: Number(device.bound_user_count || 0),
          authorized_user_count: Number(device.bound_user_count || 0),
          authorized_user_ids: device.bound_user_ids || '',
          authorized_usernames: device.bound_usernames || ''
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/devices/:deviceId/detail', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, null);
        return;
      }

      await ensureAdminTables();
      const deviceId = String(req.params.deviceId || '').trim();
      if (!deviceId) {
        fail(res, 400, '设备编号不能为空');
        return;
      }

      const deviceRows = await query(
        `SELECT
           d.id,
           d.device_id,
           d.name,
           d.location,
           d.stm32_version,
           d.esp32_version,
           d.online_status,
           d.last_seen_at,
           d.is_enabled,
           ds.temperature,
           ds.humidity,
           ds.light,
           ds.pressure_pa,
           ds.co2,
           ds.nh3,
           ds.ds18b20,
           ds.led_pwm1,
           ds.led_pwm2,
           ds.led_pwm3,
           ds.fan_pwm,
           ds.relay1,
           ds.relay2,
           ds.relay3,
           ds.wifi_status,
           COALESCE(dc.run_mode, ds.run_mode) AS run_mode,
           ds.updated_at AS status_updated_at
         FROM devices d
         LEFT JOIN device_status ds ON ds.device_id = d.device_id
         LEFT JOIN device_configs dc ON dc.device_id = d.device_id
         WHERE d.device_id = :deviceId
         LIMIT 1`,
        { deviceId }
      );
      const device = deviceRows?.[0];
      if (!device) {
        fail(res, 404, '设备不存在');
        return;
      }

      const bindings = await query(
        `SELECT
           dub.id,
           dub.user_id,
           dub.binding_role,
           dub.status,
           dub.updated_at,
           u.username,
           u.role AS user_role
         FROM device_user_bindings dub
         LEFT JOIN users u ON u.id = dub.user_id
         WHERE dub.device_id = :deviceId
         ORDER BY dub.status DESC, dub.updated_at DESC, dub.id DESC`,
        { deviceId }
      );

      const otaTasks = await query(
        `SELECT
           ot.id,
           ot.task_id,
           ot.device_id,
           ot.status,
           ot.progress,
           ot.fail_reason,
           ot.started_at,
           ot.finished_at,
           ot.created_at,
           f.target AS firmware_target,
           f.version AS firmware_version,
           f.file_name
         FROM ota_tasks ot
         LEFT JOIN firmwares f ON f.id = ot.firmware_id
         WHERE ot.device_id = :deviceId
         ORDER BY ot.created_at DESC, ot.id DESC
         LIMIT 10`,
        { deviceId }
      );

      const recentHistory = await query(
        `SELECT
           reported_at,
           temperature,
           humidity,
           light,
           pressure_pa,
           co2,
           nh3,
           fan_pwm,
           led_pwm1,
           led_pwm2,
           led_pwm3,
           relay1,
           relay2,
           relay3
         FROM sensor_data
         WHERE device_id = :deviceId
         ORDER BY reported_at DESC
         LIMIT 10`,
        { deviceId }
      );

      const recentAlarms = await query(
        `SELECT
           id,
           device_id,
           alarm_type,
           level,
           metric,
           value,
           threshold_value,
           message,
           status,
           occurred_at
         FROM alarms
         WHERE device_id = :deviceId
         ORDER BY occurred_at DESC, id DESC
         LIMIT 10`,
        { deviceId }
      );

      const operationLogs = await query(
        `SELECT
           ol.id,
           ol.action,
           ol.target_type,
           ol.target_id,
           ol.detail,
           ol.created_at,
           u.username AS operator
         FROM operation_logs ol
         LEFT JOIN users u ON u.id = ol.user_id
         WHERE ol.target_type = 'device'
           AND ol.target_id = :deviceId
         ORDER BY ol.created_at DESC, ol.id DESC
         LIMIT 10`,
        { deviceId }
      );

      ok(res, {
        ...device,
        online_status: isRecentlySeen(device.last_seen_at) ? 'online' : 'offline',
        is_enabled: Number(device.is_enabled) === 1,
        bindings: bindings || [],
        ota_tasks: otaTasks || [],
        recent_history: (recentHistory || []).reverse(),
        recent_alarms: recentAlarms || [],
        operation_logs: operationLogs || []
      });
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/devices', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      await ensureAdminTables();
      const deviceId = String(req.body.deviceId || '').trim();
      const name = String(req.body.name || '').trim();
      const location = String(req.body.location || '').trim() || null;
      const ownerUserId = req.body.ownerUserId === '' || req.body.ownerUserId === null || req.body.ownerUserId === undefined
        ? null
        : Number(req.body.ownerUserId);
      const ownerUserIds = Array.isArray(req.body.ownerUserIds)
        ? [...new Set(req.body.ownerUserIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
        : ownerUserId !== null
          ? [ownerUserId]
          : [];

      if (!deviceId || !name) {
        fail(res, 400, '设备编号和设备名称不能为空');
        return;
      }

      if ((ownerUserId !== null && (!Number.isInteger(ownerUserId) || ownerUserId <= 0))
        || (Array.isArray(req.body.ownerUserIds) && ownerUserIds.length !== req.body.ownerUserIds.length)) {
        fail(res, 400, '授权用户参数错误');
        return;
      }

      for (const userId of ownerUserIds) {
        const ownerRows = await query(
          `SELECT id, username, role, status
           FROM users
           WHERE id = :userId
           LIMIT 1`,
          { userId }
        );
        const ownerUser = ownerRows?.[0];
        if (!ownerUser || ownerUser.role !== 'user' || Number(ownerUser.status) !== 1) {
          fail(res, 400, '只能分配给启用中的普通用户');
          return;
        }
      }

      await query(
        `INSERT INTO devices (device_id, name, location, online_status, is_enabled)
         VALUES (:deviceId, :name, :location, 'offline', 1)`,
        { deviceId, name, location }
      );

      for (const userId of ownerUserIds) {
        await query(
          `INSERT INTO device_user_bindings (device_id, user_id, binding_role, status)
           VALUES (:deviceId, :userId, 'owner', 1)
           ON DUPLICATE KEY UPDATE
             status = 1,
             updated_at = CURRENT_TIMESTAMP`,
          {
            deviceId,
            userId
          }
        );
      }

      await writeOperationLog(req, {
        action: 'create_device',
        targetType: 'device',
        targetId: deviceId,
        detail: {
          name,
          location,
          owner_user_ids: ownerUserIds
        }
      });

      ok(
        res,
        {
          device_id: deviceId,
          name,
          location,
          owner_user_ids: ownerUserIds
        },
        'ok',
        201
      );
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        fail(res, 409, '设备编号已存在');
        return;
      }
      next(error);
    }
  });

  const updateDeviceAuthorizedUsers = async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      await ensureAdminTables();
      const deviceId = String(req.params.deviceId || '').trim();
      const hasUserIdsPayload = Array.isArray(req.body.userIds);
      const rawUserId = req.body.userId;
      const userIds = hasUserIdsPayload
        ? [...new Set(req.body.userIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0))]
        : rawUserId === null || rawUserId === undefined || rawUserId === ''
          ? []
          : [Number(rawUserId)];

      if (!deviceId) {
        fail(res, 400, '设备编号不能为空');
        return;
      }

      if ((hasUserIdsPayload && userIds.length !== req.body.userIds.length)
        || (!hasUserIdsPayload && rawUserId !== null && rawUserId !== undefined && rawUserId !== '' && (!Number.isInteger(userIds[0]) || userIds[0] <= 0))) {
        fail(res, 400, '用户参数错误');
        return;
      }

      const deviceRows = await query(
        `SELECT device_id, name
         FROM devices
         WHERE device_id = :deviceId
         LIMIT 1`,
        { deviceId }
      );
      const device = deviceRows?.[0];
      if (!device) {
        fail(res, 404, '设备不存在');
        return;
      }

      const boundUsers = [];
      for (const userId of userIds) {
        const userRows = await query(
          `SELECT id, username, role, status
           FROM users
           WHERE id = :userId
           LIMIT 1`,
          { userId }
        );
        const ownerUser = userRows?.[0];

        if (!ownerUser || ownerUser.role !== 'user') {
          fail(res, 404, '授权用户不存在');
          return;
        }

        if (Number(ownerUser.status) !== 1) {
          fail(res, 400, '只能授权给启用中的普通用户');
          return;
        }
        boundUsers.push(ownerUser);
      }

      await query(
        `UPDATE device_user_bindings
         SET status = 0, updated_at = CURRENT_TIMESTAMP
         WHERE device_id = :deviceId
           AND binding_role = 'owner'
           AND status = 1`,
        { deviceId }
      );

      for (const ownerUser of boundUsers) {
        await query(
          `INSERT INTO device_user_bindings (device_id, user_id, binding_role, status)
           VALUES (:deviceId, :userId, 'owner', 1)
           ON DUPLICATE KEY UPDATE
             status = 1,
             updated_at = CURRENT_TIMESTAMP`,
          { deviceId, userId: ownerUser.id }
        );
      }

      await writeOperationLog(req, {
        action: boundUsers.length ? 'bind_device_users' : 'unbind_device_users',
        targetType: 'device',
        targetId: deviceId,
        detail: {
          device_name: device.name,
              owner_user_ids: boundUsers.map((item) => item.id),
              owner_usernames: boundUsers.map((item) => item.username),
              authorized_user_ids: boundUsers.map((item) => item.id),
              authorized_usernames: boundUsers.map((item) => item.username)
            }
          });

          ok(res, {
            device_id: deviceId,
            owner_user_ids: boundUsers.map((item) => item.id),
            owner_usernames: boundUsers.map((item) => item.username),
            authorized_user_ids: boundUsers.map((item) => item.id),
            authorized_usernames: boundUsers.map((item) => item.username)
          });
        } catch (error) {
          next(error);
        }
  };

  router.put('/admin/devices/:deviceId/authorized-users', requireAuth, requireRole('admin'), updateDeviceAuthorizedUsers);
  router.put('/admin/devices/:deviceId/owner', requireAuth, requireRole('admin'), updateDeviceAuthorizedUsers);

  router.post('/admin/devices/:deviceId/authorized-users', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      await ensureAdminTables();
      const deviceId = String(req.params.deviceId || '').trim();
      const userId = Number(req.body.userId);

      if (!deviceId) {
        fail(res, 400, '设备编号不能为空');
        return;
      }

      if (!Number.isInteger(userId) || userId <= 0) {
        fail(res, 400, '授权用户参数错误');
        return;
      }

      const deviceRows = await query(
        `SELECT device_id, name
         FROM devices
         WHERE device_id = :deviceId
         LIMIT 1`,
        { deviceId }
      );
      const device = deviceRows?.[0];
      if (!device) {
        fail(res, 404, '设备不存在');
        return;
      }

      const userRows = await query(
        `SELECT id, username, role, status
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId }
      );
      const authorizedUser = userRows?.[0];
      if (!authorizedUser || authorizedUser.role !== 'user') {
        fail(res, 404, '授权用户不存在');
        return;
      }

      if (Number(authorizedUser.status) !== 1) {
        fail(res, 400, '只能授权给启用中的普通用户');
        return;
      }

      await query(
        `INSERT INTO device_user_bindings (device_id, user_id, binding_role, status)
         VALUES (:deviceId, :userId, 'owner', 1)
         ON DUPLICATE KEY UPDATE
           status = 1,
           updated_at = CURRENT_TIMESTAMP`,
        { deviceId, userId }
      );

      await writeOperationLog(req, {
        action: 'add_device_authorized_user',
        targetType: 'device',
        targetId: deviceId,
        detail: {
          device_name: device.name,
          user_id: authorizedUser.id,
          username: authorizedUser.username
        }
      });

      ok(res, {
        device_id: deviceId,
        authorized_user_id: authorizedUser.id,
        authorized_username: authorizedUser.username
      });
    } catch (error) {
      next(error);
    }
  });

  router.delete('/admin/devices/:deviceId/authorized-users/:userId', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      await ensureAdminTables();
      const deviceId = String(req.params.deviceId || '').trim();
      const userId = Number(req.params.userId);

      if (!deviceId) {
        fail(res, 400, '设备编号不能为空');
        return;
      }

      if (!Number.isInteger(userId) || userId <= 0) {
        fail(res, 400, '授权用户参数错误');
        return;
      }

      const deviceRows = await query(
        `SELECT device_id, name
         FROM devices
         WHERE device_id = :deviceId
         LIMIT 1`,
        { deviceId }
      );
      const device = deviceRows?.[0];
      if (!device) {
        fail(res, 404, '设备不存在');
        return;
      }

      const userRows = await query(
        `SELECT id, username, role
         FROM users
         WHERE id = :userId
         LIMIT 1`,
        { userId }
      );
      const authorizedUser = userRows?.[0];
      if (!authorizedUser || authorizedUser.role !== 'user') {
        fail(res, 404, '授权用户不存在');
        return;
      }

      await query(
        `UPDATE device_user_bindings
         SET status = 0, updated_at = CURRENT_TIMESTAMP
         WHERE device_id = :deviceId
           AND user_id = :userId
           AND binding_role = 'owner'
           AND status = 1`,
        { deviceId, userId }
      );

      await writeOperationLog(req, {
        action: 'remove_device_authorized_user',
        targetType: 'device',
        targetId: deviceId,
        detail: {
          device_name: device.name,
          user_id: authorizedUser.id,
          username: authorizedUser.username
        }
      });

      ok(res, {
        device_id: deviceId,
        removed_user_id: authorizedUser.id,
        removed_username: authorizedUser.username
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/admin/devices/:deviceId/enabled', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      await ensureAdminTables();
      const deviceId = String(req.params.deviceId || '').trim();
      const enabled = normalizeBoolean(req.body.enabled, true);

      if (!deviceId) {
        fail(res, 400, '设备编号不能为空');
        return;
      }

      const rows = await query(
        `SELECT device_id, name, is_enabled
         FROM devices
         WHERE device_id = :deviceId
         LIMIT 1`,
        { deviceId }
      );
      const device = rows?.[0];

      if (!device) {
        fail(res, 404, '设备不存在');
        return;
      }

      await query(
        `UPDATE devices
         SET is_enabled = :enabled
         WHERE device_id = :deviceId`,
        { deviceId, enabled: enabled ? 1 : 0 }
      );

      const command = {
        cmd_id: `DEVICE_AVAILABILITY_${Date.now()}`,
        device_id: deviceId,
        command_type: 'device_availability',
        payload: {
          enabled
        }
      };

      const mqttPublished = publishCommand(command);

      await writeOperationLog(req, {
        action: enabled ? 'enable_device' : 'disable_device',
        targetType: 'device',
        targetId: deviceId,
        detail: {
          device_name: device.name,
          enabled,
          mqtt_published: mqttPublished
        }
      });

      ok(res, {
        device_id: deviceId,
        is_enabled: enabled,
        mqtt_published: mqttPublished
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/firmwares', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      const rows = await query(
        `SELECT id, target, version, file_name, file_path, sha256, size_bytes, description, created_at
         FROM firmwares
         ORDER BY created_at DESC, id DESC`
      );
      ok(res, rows || []);
    } catch (error) {
      next(error);
    }
  });

  router.get('/admin/ota-tasks', requireAuth, requireRole('admin'), async (_req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      const rows = await query(
        `SELECT
           ot.id,
           ot.task_id,
           ot.device_id,
           ot.firmware_id,
           ot.status,
           ot.progress,
           ot.fail_reason,
           ot.started_at,
           ot.finished_at,
           ot.created_at,
           d.name AS device_name,
           f.target AS firmware_target,
           f.version AS firmware_version,
           f.file_name
         FROM ota_tasks ot
         LEFT JOIN devices d ON d.device_id = ot.device_id
         LEFT JOIN firmwares f ON f.id = ot.firmware_id
         ORDER BY ot.created_at DESC, ot.id DESC
         LIMIT 100`
      );
      ok(res, rows || []);
    } catch (error) {
      next(error);
    }
  });

  router.post('/admin/ota-tasks', requireAuth, requireRole('admin'), async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const deviceId = String(req.body.deviceId || '').trim();
      const firmwareId = Number(req.body.firmwareId);

      if (!deviceId || !Number.isInteger(firmwareId) || firmwareId <= 0) {
        fail(res, 400, '参数错误');
        return;
      }

      const deviceRows = await query(
        `SELECT device_id, name, is_enabled
         FROM devices
         WHERE device_id = :deviceId
         LIMIT 1`,
        { deviceId }
      );
      const device = deviceRows?.[0];
      if (!device) {
        fail(res, 404, '设备不存在');
        return;
      }
      if (Number(device.is_enabled) !== 1) {
        fail(res, 400, '设备已被禁用，不能发起 OTA');
        return;
      }

      const firmwareRows = await query(
        `SELECT id, target, version, file_name, file_path, sha256, size_bytes
         FROM firmwares
         WHERE id = :firmwareId
         LIMIT 1`,
        { firmwareId }
      );
      const firmware = firmwareRows?.[0];
      if (!firmware) {
        fail(res, 404, '固件不存在');
        return;
      }

      const taskId = `OTA_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
      await query(
        `INSERT INTO ota_tasks (task_id, device_id, firmware_id, status)
         VALUES (:taskId, :deviceId, :firmwareId, 'created')`,
        { taskId, deviceId, firmwareId }
      );

      const command = {
        cmd_id: taskId,
        device_id: deviceId,
        command_type: 'ota_upgrade',
        payload: {
          task_id: taskId,
          firmware_id: firmware.id,
          target: firmware.target,
          version: firmware.version,
          file_name: firmware.file_name,
          file_path: firmware.file_path,
          sha256: firmware.sha256,
          size_bytes: firmware.size_bytes
        }
      };
      const mqttPublished = publishCommand(command);

      await writeOperationLog(req, {
        action: 'create_ota_task',
        targetType: 'device',
        targetId: deviceId,
        detail: {
          task_id: taskId,
          firmware_id: firmware.id,
          firmware_version: firmware.version,
          firmware_target: firmware.target,
          mqtt_published: mqttPublished
        }
      });

      ok(
        res,
        {
          task_id: taskId,
          device_id: deviceId,
          firmware_id: firmware.id,
          firmware_version: firmware.version,
          firmware_target: firmware.target,
          status: 'created',
          mqtt_published: mqttPublished
        },
        'ok',
        201
      );
    } catch (error) {
      next(error);
    }
  });

  router.post('/telemetry', async (req, res, next) => {
    try {
      const telemetry = await saveTelemetry(req.body, io);
      ok(res, telemetry, 'ok', 201);
    } catch (error) {
      next(error);
    }
  });

  router.get('/devices', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      const rows = await getAccessibleDevices(req.user);
      ok(
        res,
        (rows || []).map((device) => ({
          ...device,
          is_enabled: Number(device.is_enabled) === 1,
          online_status: isRecentlySeen(device.last_seen_at) ? 'online' : 'offline'
        }))
      );
    } catch (error) {
      next(error);
    }
  });

  router.get('/ai/my-assistants', requireAuth, requireRole('user'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const rows = await query(
        `SELECT ag.*, aa.assistant_name, aa.assistant_type, aa.system_prompt,
                aa.can_read_device_data, aa.can_read_alarm_data, aa.can_read_history_data, aa.can_control_device,
                am.provider, am.model_name
         FROM ai_assignments ag
         INNER JOIN ai_assistants aa ON aa.id = ag.assistant_id
          AND aa.enabled = 1
         INNER JOIN ai_models am ON am.id = aa.model_id
          AND am.enabled = 1
         WHERE ag.user_id = :userId
           AND ag.enabled = 1
         ORDER BY ag.assigned_at DESC, ag.id DESC`,
        { userId: req.user.id }
      );
      ok(res, (rows || []).map(toAiAssignmentResponse));
    } catch (error) {
      next(error);
    }
  });

  router.get('/ai/chat-logs', requireAuth, requireRole('user'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const rows = await query(
        `SELECT log.*, aa.assistant_name, am.provider, am.model_name
         FROM ai_call_logs log
         LEFT JOIN ai_assistants aa ON aa.id = log.assistant_id
         LEFT JOIN ai_models am ON am.id = log.model_id
         WHERE log.user_id = :userId
         ORDER BY log.created_at DESC
         LIMIT 50`,
        { userId: req.user.id }
      );
      ok(res, rows || []);
    } catch (error) {
      next(error);
    }
  });

  router.post('/ai/chat', requireAuth, requireRole('user'), async (req, res, next) => {
    try {
      await ensureAdminTables();
      const assistantId = Number(req.body.assistantId);
      const question = String(req.body.message || req.body.question || '').trim();
      if (!Number.isInteger(assistantId) || assistantId <= 0 || !question) {
        fail(res, 400, 'AI 助手和问题不能为空');
        return;
      }

      const assignmentRows = await query(
        `SELECT ag.*, aa.assistant_name, aa.assistant_type, aa.system_prompt,
                aa.can_read_device_data, aa.can_read_alarm_data, aa.can_read_history_data, aa.can_control_device,
	                am.id AS model_id, am.provider, am.display_name, am.base_url, am.api_key, am.model_name,
	                am.max_tokens, am.temperature, am.input_token_price, am.output_token_price, am.enabled AS model_enabled
         FROM ai_assignments ag
         INNER JOIN ai_assistants aa ON aa.id = ag.assistant_id
          AND aa.enabled = 1
         INNER JOIN ai_models am ON am.id = aa.model_id
          AND am.enabled = 1
         WHERE ag.user_id = :userId
           AND ag.assistant_id = :assistantId
           AND ag.enabled = 1
         LIMIT 1`,
        { userId: req.user.id, assistantId }
      );
      const assignment = assignmentRows?.[0];
      if (!assignment) {
        fail(res, 403, '当前账号未开通该 AI 助手');
        return;
      }

      const dailyRows = await query(
        `SELECT COUNT(*) AS total
         FROM ai_call_logs
         WHERE user_id = :userId
           AND assistant_id = :assistantId
           AND created_at >= CURRENT_DATE()`,
        { userId: req.user.id, assistantId }
      );
      const monthlyRows = await query(
        `SELECT COUNT(*) AS total
         FROM ai_call_logs
         WHERE user_id = :userId
           AND assistant_id = :assistantId
           AND created_at >= DATE_FORMAT(CURRENT_DATE(), '%Y-%m-01')`,
        { userId: req.user.id, assistantId }
      );
      if (Number(dailyRows?.[0]?.total || 0) >= Number(assignment.daily_limit || 20)) {
        fail(res, 429, '今日 AI 调用次数已达上限');
        return;
      }
      if (Number(monthlyRows?.[0]?.total || 0) >= Number(assignment.monthly_limit || 300)) {
        fail(res, 429, '本月 AI 调用次数已达上限');
        return;
      }

	      const includeDeviceContext = Number(assignment.allow_device_context) === 1
          && Number(assignment.can_read_device_data) === 1
          && isDeviceRelatedQuestion(question);
	      const context = includeDeviceContext
	        ? await buildAiDeviceContext(req.user, {
	          includeAlarms: Number(assignment.can_read_alarm_data) === 1,
	          includeHistory: Number(assignment.can_read_history_data) === 1
	        })
	        : { hasDevice: false, offline: false, text: '' };

        const messages = buildAiMessages({ assignment, question, context, includeDeviceContext });
        let answer = '';
        let promptTokens = estimateTokens(messages.map((item) => item.content).join('\n'));
        let completionTokens = 0;
        let usedProvider = false;

        const modelDisplay = assignment.display_name || assignment.model_name || assignment.provider || 'AI 模型';
        const providerLabel = `${assignment.provider || '--'} / ${assignment.model_name || '--'}`;

        if (assignment.api_key && assignment.base_url && assignment.model_name) {
          try {
            const provider = getAiProvider(assignment.provider);
            const result = await provider.sendChatMessage({
              baseUrl: assignment.base_url,
              apiKey: assignment.api_key,
              modelName: assignment.model_name,
              messages,
              temperature: Number(assignment.temperature ?? 0.7),
              maxTokens: Number(assignment.max_tokens || 1024)
            });
            answer = result.content || '';
            promptTokens = Number(result.raw?.usage?.prompt_tokens || result.promptTokens || promptTokens);
            completionTokens = Number(result.raw?.usage?.completion_tokens || result.completionTokens || estimateTokens(answer));
            usedProvider = true;
          } catch (providerError) {
            const readableError = providerError.message || 'AI 模型调用失败';
            await query(
              `INSERT INTO ai_call_logs (
                 user_id, assistant_id, model_id, question, answer_summary,
                 prompt_tokens, completion_tokens, token_usage, total_cost, success, error_message
               )
               VALUES (
                 :userId, :assistantId, :modelId, :question, :answerSummary,
                 :promptTokens, 0, :promptTokens, 0, 0, :errorMessage
               )`,
              {
                userId: req.user.id,
                assistantId,
                modelId: assignment.model_id,
                question,
                answerSummary: 'AI 模型调用失败',
                promptTokens,
                errorMessage: readableError.slice(0, 1000)
              }
            );
            fail(res, 502, `AI 模型调用失败：${readableError}`);
            return;
          }
        } else {
          answer = buildMissingApiKeyReply(providerLabel);
          completionTokens = estimateTokens(answer);
        }

        if (!answer) {
          answer = 'AI 模型没有返回有效内容，请稍后重试或联系管理员检查模型配置。';
          completionTokens = estimateTokens(answer);
        }

	      const tokenUsage = promptTokens + completionTokens;
        const totalCost = calculateAiCost({
          promptTokens,
          completionTokens,
          inputTokenPrice: assignment.input_token_price,
          outputTokenPrice: assignment.output_token_price
        });
	      await query(
	        `INSERT INTO ai_call_logs (
             user_id, assistant_id, model_id, question, answer_summary,
             prompt_tokens, completion_tokens, token_usage, total_cost, success
           )
	         VALUES (
             :userId, :assistantId, :modelId, :question, :answerSummary,
             :promptTokens, :completionTokens, :tokenUsage, :totalCost, 1
           )`,
	        {
	          userId: req.user.id,
	          assistantId,
	          modelId: assignment.model_id,
	          question,
	          answerSummary: answer.slice(0, 500),
            promptTokens,
            completionTokens,
	          tokenUsage,
            totalCost
	        }
	      );

      ok(res, {
        assistantId,
        assistantName: assignment.assistant_name,
	        answer,
	        tokenUsage,
          promptTokens,
          completionTokens,
          totalCost,
          usedProvider,
          modelProvider: assignment.provider || '',
          modelName: assignment.model_name || '',
          modelDisplayName: modelDisplay,
	        context: {
          hasDevice: context.hasDevice,
          offline: context.offline,
          deviceId: context.deviceId || null
        }
      });
    } catch (error) {
      try {
        await query(
          `INSERT INTO ai_call_logs (user_id, assistant_id, question, success, error_message)
           VALUES (:userId, :assistantId, :question, 0, :errorMessage)`,
          {
            userId: req.user?.id || 0,
            assistantId: Number(req.body?.assistantId) || null,
            question: String(req.body?.message || req.body?.question || '').slice(0, 1000),
            errorMessage: error.message
          }
        );
      } catch (_logError) {
        // Ignore logging errors so the original failure can be returned.
      }
      next(error);
    }
  });

  router.get('/devices/:deviceId/status', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, emptyDeviceStatus(req.params.deviceId));
        return;
      }

      if (!(await canAccessDevice(req.user, req.params.deviceId))) {
        fail(res, 403, '无权访问该设备');
        return;
      }

      await ensureAdminTables();
      const rows = await query(
        `SELECT ds.device_id,
                ds.temperature,
                ds.humidity,
                ds.light,
                ds.pressure_pa,
                ds.co2,
                ds.nh3,
                ds.ds18b20,
                ds.led_pwm1,
                ds.led_pwm2,
                ds.led_pwm3,
                ds.fan_pwm,
                ds.relay1,
                ds.relay2,
                ds.relay3,
                ds.wifi_status,
                COALESCE(dc.run_mode, ds.run_mode) AS run_mode,
                ds.alarm_count,
                ds.updated_at,
                d.last_seen_at,
                d.is_enabled,
                dc.config_json,
                (
                  SELECT sd.raw_json
                  FROM sensor_data sd
                  WHERE sd.device_id = ds.device_id
                  ORDER BY sd.reported_at DESC, sd.id DESC
                  LIMIT 1
                ) AS raw_json
         FROM device_status ds
         LEFT JOIN devices d ON d.device_id = ds.device_id
         LEFT JOIN device_configs dc ON dc.device_id = ds.device_id
         WHERE ds.device_id = :deviceId
         LIMIT 1`,
        { deviceId: req.params.deviceId }
      );
      const current = rows?.[0];
      if (!current) {
        ok(res, emptyDeviceStatus(req.params.deviceId));
        return;
      }

      let rawJson = current.raw_json || null;
      if (typeof rawJson === 'string') {
        try {
          rawJson = JSON.parse(rawJson);
        } catch {
          rawJson = null;
        }
      }
      const telemetryExtras = rawJson && typeof rawJson === 'object'
        ? {
          raw_json: rawJson,
          tf_ready: rawJson.tf_ready ?? null,
          tf_count: rawJson.tf_count ?? null,
          tf_errors: rawJson.tf_errors ?? null,
          tf_stage: rawJson.tf_stage ?? null,
          tf_err: rawJson.tf_err ?? null,
          tf_file: rawJson.tf_file ?? null,
          tf_file_count: rawJson.tf_file_count ?? null,
          offline_logging: rawJson.offline_logging ?? null,
          mqtt_down_ms: rawJson.mqtt_down_ms ?? null
        }
        : {};

      const online = isRecentlySeen(current.last_seen_at || current.updated_at);
      if (!online) {
        ok(res, {
          ...emptyDeviceStatus(req.params.deviceId),
          ...telemetryExtras,
          preset_paused: false,
          is_enabled: Number(current.is_enabled) === 1,
          updated_at: current.updated_at,
          last_seen_at: current.last_seen_at || current.updated_at
        });
        return;
      }

      let presetPaused = false;
      if (current.config_json) {
        try {
          const config = typeof current.config_json === 'string'
            ? JSON.parse(current.config_json)
            : current.config_json;
          presetPaused = config.paused === true;
        } catch { /* ignore malformed JSON */ }
      }
      // eslint-disable-next-line no-unused-vars
      const { config_json: _cj, ...clean } = current;

      ok(res, {
        ...clean,
        ...telemetryExtras,
        preset_paused: presetPaused,
        is_enabled: Number(current.is_enabled) === 1,
        online_status: 'online'
      });
    } catch (error) {
      next(error);
    }
  });

  router.get('/devices/:deviceId/history', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, []);
        return;
      }

      if (!(await canAccessDevice(req.user, req.params.deviceId))) {
        fail(res, 403, '无权访问该设备');
        return;
      }

      const limit = Math.min(Number(req.query.limit || 240), 1000);
      const rows = await query(
        `SELECT reported_at, temperature, humidity, light, pressure_pa, co2, nh3, ds18b20,
                fan_pwm, led_pwm1, led_pwm2, led_pwm3,
                relay1, relay2, relay3
         FROM sensor_data
         WHERE device_id = :deviceId
         ORDER BY reported_at DESC
         LIMIT ${limit}`,
        { deviceId: req.params.deviceId }
      );
      ok(res, rows ? rows.reverse() : []);
    } catch (error) {
      next(error);
    }
  });

  router.get('/reports/daily', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, null);
        return;
      }

      const deviceId = String(req.query.deviceId || '').trim();
      if (!deviceId) {
        fail(res, 400, '设备编号不能为空');
        return;
      }

      if (!(await canAccessDevice(req.user, deviceId))) {
        fail(res, 403, '无权访问该设备');
        return;
      }

      const range = getBeijingDateRange(req.query.date);
      const includeCsv = ['1', 'true', 'yes'].includes(String(req.query.includeCsv || '').toLowerCase());
      const rows = await query(
        `SELECT reported_at, temperature, humidity, light, pressure_pa, co2, nh3, ds18b20,
                fan_pwm, led_pwm1, led_pwm2, led_pwm3,
                relay1, relay2, relay3, run_mode
         FROM sensor_data
         WHERE device_id = :deviceId
           AND reported_at >= :startAt
           AND reported_at < :endAt
         ORDER BY reported_at ASC, id ASC`,
        { deviceId, startAt: range.startText, endAt: range.endText }
      );

      const alarmRows = await query(
        `SELECT alarm_type, level, metric, status, occurred_at
         FROM alarms
         WHERE device_id = :deviceId
           AND occurred_at >= :startAt
           AND occurred_at < :endAt
         ORDER BY occurred_at ASC, id ASC`,
        { deviceId, startAt: range.startText, endAt: range.endText }
      );

      const safeRows = rows || [];
      const safeAlarms = alarmRows || [];
      const ledAvgValues = safeRows
        .map((row) => ['led_pwm1', 'led_pwm2', 'led_pwm3']
          .map((field) => toFiniteNumber(row[field]))
          .filter((value) => value !== null))
        .filter((values) => values.length)
        .map((values) => values.reduce((sum, value) => sum + value, 0) / values.length);

      const levelCounts = safeAlarms.reduce((acc, alarm) => {
        const level = alarm.level || 'unknown';
        acc[level] = (acc[level] || 0) + 1;
        return acc;
      }, {});
      const statusCounts = safeAlarms.reduce((acc, alarm) => {
        const status = alarm.status || 'unknown';
        acc[status] = (acc[status] || 0) + 1;
        return acc;
      }, {});
      const metricCounts = safeAlarms.reduce((acc, alarm) => {
        const metric = alarm.metric || alarm.alarm_type || 'unknown';
        acc[metric] = (acc[metric] || 0) + 1;
        return acc;
      }, {});

      const report = {
        device_id: deviceId,
        date: range.date,
        timezone: 'Asia/Shanghai',
        range: {
          start_at: range.start.toISOString(),
          end_at: range.end.toISOString()
        },
        sample_count: safeRows.length,
        latest: safeRows[safeRows.length - 1] || null,
        environment: {
          temperature: summarizeMetric(safeRows, 'temperature'),
          humidity: summarizeMetric(safeRows, 'humidity'),
          light: summarizeMetric(safeRows, 'light'),
          pressure_pa: summarizeMetric(safeRows, 'pressure_pa'),
          ds18b20: summarizeMetric(safeRows, 'ds18b20'),
          co2: summarizeMetric(safeRows, 'co2'),
          nh3: summarizeMetric(safeRows, 'nh3')
        },
        actuators: {
          fan_pwm: summarizeMetric(safeRows, 'fan_pwm'),
          led_avg: ledAvgValues.length
            ? {
                avg: Number((ledAvgValues.reduce((sum, value) => sum + value, 0) / ledAvgValues.length).toFixed(2)),
                min: Number(Math.min(...ledAvgValues).toFixed(2)),
                max: Number(Math.max(...ledAvgValues).toFixed(2))
              }
            : { avg: null, min: null, max: null },
          relay_minutes: {
            relay1: relayOnMinutes(safeRows, 'relay1'),
            relay2: relayOnMinutes(safeRows, 'relay2'),
            relay3: relayOnMinutes(safeRows, 'relay3')
          }
        },
        alarms: {
          total: safeAlarms.length,
          by_level: levelCounts,
          by_status: statusCounts,
          by_metric: metricCounts,
          recent: safeAlarms.slice(-8).reverse()
        },
        trend: buildHourlyTrend(safeRows, range.date)
      };

      if (includeCsv) {
        report.csv_rows = safeRows;
      }

      ok(res, report);
    } catch (error) {
      next(error);
    }
  });

  router.get('/alarms', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        ok(res, { rows: [], total: 0, page: 1, pageSize: 50 });
        return;
      }

      const requestedDeviceId = String(req.query.deviceId || '').trim() || null;
      const filterStatus = String(req.query.status || '').trim() || null;
      const filterLevel = String(req.query.level || '').trim() || null;
      const startDate = String(req.query.startDate || '').trim() || null;
      const endDate = String(req.query.endDate || '').trim() || null;
      const page = Math.max(1, Number(req.query.page) || 1);
      const pageSize = Math.min(200, Math.max(1, Number(req.query.pageSize) || 50));
      const offset = (page - 1) * pageSize;

      if (requestedDeviceId && !(await canAccessDevice(req.user, requestedDeviceId))) {
        fail(res, 403, '无权访问该设备');
        return;
      }

      if (filterStatus && !['unhandled', 'handled', 'ignored'].includes(filterStatus)) {
        fail(res, 400, 'status 参数无效');
        return;
      }
      if (filterLevel && !['critical', 'warning'].includes(filterLevel)) {
        fail(res, 400, 'level 参数无效');
        return;
      }

      const conditions = [];
      const params = {};

      if (requestedDeviceId) {
        conditions.push('device_id = :deviceId');
        params.deviceId = requestedDeviceId;
      }
      if (filterStatus) {
        conditions.push('status = :filterStatus');
        params.filterStatus = filterStatus;
      }
      if (filterLevel) {
        conditions.push('level = :filterLevel');
        params.filterLevel = filterLevel;
      }
      if (startDate) {
        conditions.push('occurred_at >= :startDate');
        params.startDate = startDate;
      }
      if (endDate) {
        conditions.push('occurred_at <= :endDate');
        params.endDate = endDate;
      }

      const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

      const baseFields = `id, device_id, alarm_type, level, metric, value, threshold_value,
                          message, status, occurred_at, handled_at, handled_note`;

      let countSql;
      let dataSql;
      let countParams;
      let dataParams;

      if (req.user.role === 'admin') {
        countSql = `SELECT COUNT(*) AS total FROM alarms ${whereClause}`;
        dataSql = `SELECT ${baseFields} FROM alarms ${whereClause}
                   ORDER BY occurred_at DESC
                   LIMIT ${pageSize} OFFSET ${offset}`;
        countParams = params;
        dataParams = params;
      } else {
        const userWhere = conditions.length
          ? conditions.map((c) => `a.${c}`).join(' AND ')
          : '';
        const userWhereClause = userWhere ? `WHERE ${userWhere}` : '';
        countSql = `SELECT COUNT(DISTINCT a.id) AS total
                     FROM alarms a
                     INNER JOIN device_user_bindings dub
                       ON dub.device_id = a.device_id
                      AND dub.user_id = :userId
                      AND dub.status = 1
                     ${userWhere ? `AND ${userWhere}` : ''}`;
        dataSql = `SELECT DISTINCT a.id, a.device_id, a.alarm_type, a.level, a.metric, a.value, a.threshold_value,
                          a.message, a.status, a.occurred_at, a.handled_at, a.handled_note
                   FROM alarms a
                   INNER JOIN device_user_bindings dub
                     ON dub.device_id = a.device_id
                    AND dub.user_id = :userId
                    AND dub.status = 1
                   ${userWhere ? `AND ${userWhere}` : ''}
                   ORDER BY a.occurred_at DESC
                   LIMIT ${pageSize} OFFSET ${offset}`;
        countParams = { userId: req.user.id, ...params };
        dataParams = { userId: req.user.id, ...params };
      }

      const [countRows, dataRows] = await Promise.all([
        query(countSql, countParams),
        query(dataSql, dataParams)
      ]);

      const total = Number(countRows?.[0]?.total || 0);

      ok(res, {
        rows: dataRows || [],
        total,
        page,
        pageSize
      });
    } catch (error) {
      next(error);
    }
  });

  router.patch('/alarms/:id', requireAuth, async (req, res, next) => {
    try {
      if (!mysqlEnabled) {
        fail(res, 503, '数据库未启用');
        return;
      }

      const alarmId = Number(req.params.id);
      if (!Number.isInteger(alarmId) || alarmId <= 0) {
        fail(res, 400, '报警ID不正确');
        return;
      }

      const status = String(req.body.status || '').trim();
      if (!['handled', 'ignored'].includes(status)) {
        fail(res, 400, '状态值只能是 handled 或 ignored');
        return;
      }

      const handledNote = String(req.body.handled_note || '').trim() || null;

      const alarms = await query(
        'SELECT id, device_id FROM alarms WHERE id = :id LIMIT 1',
        { id: alarmId }
      );
      if (!alarms || alarms.length === 0) {
        fail(res, 404, '报警记录不存在');
        return;
      }

      const alarmDeviceId = alarms[0].device_id;
      if (!(await canAccessDevice(req.user, alarmDeviceId))) {
        fail(res, 403, '无权处理该报警');
        return;
      }

      await query(
        `UPDATE alarms
         SET status = :status,
             handled_note = :handledNote,
             handled_at = NOW()
         WHERE id = :id`,
        { id: alarmId, status, handledNote }
      );

      const countRows = await query(
        `SELECT COUNT(*) AS active_count
         FROM alarms
         WHERE device_id = :device_id
           AND status = 'unhandled'`,
        { device_id: alarmDeviceId }
      );
      const activeCount = Number(countRows?.[0]?.active_count || 0);

      await query(
        `UPDATE device_status
         SET alarm_count = :activeCount
         WHERE device_id = :device_id`,
        { device_id: alarmDeviceId, activeCount }
      );

      if (activeCount === 0) {
        publishAlarmBuzzerStop(alarmDeviceId, activeCount);
      }

      const updatedAlarm = await query(
        `SELECT id, device_id, alarm_type, level, metric, value, threshold_value,
                message, status, occurred_at, handled_at, handled_note
         FROM alarms
         WHERE id = :id
         LIMIT 1`,
        { id: alarmId }
      );

      io.emit('alarm:update', { device_id: alarmDeviceId, activeCount });
      ok(res, updatedAlarm?.[0] || null);
    } catch (error) {
      next(error);
    }
  });

  router.post('/controls', requireAuth, async (req, res, next) => {
    try {
      const targetDeviceId = req.body.device_id || 'CHICKEN_001';
      const commandType = req.body.command_type || 'manual_control';
      const commandPayload = req.body.payload || {};
      const commandForPolicy = {
        command_type: commandType,
        payload: commandPayload
      };
      if (!(await canAccessDevice(req.user, targetDeviceId))) {
        fail(res, 403, '无权控制该设备');
        return;
      }

      if (mysqlEnabled) {
        await ensureAdminTables();
        const deviceRows = await query(
          `SELECT device_id, is_enabled
           FROM devices
           WHERE device_id = :deviceId
           LIMIT 1`,
          { deviceId: targetDeviceId }
        );
        const device = deviceRows?.[0];
        const currentRunMode = await getDeviceRunMode(targetDeviceId);
        if (shouldBlockManualCommand({ currentRunMode, command: commandForPolicy })) {
          fail(res, 409, '当前处于预设调节模式，请先暂停预设调节');
          return;
        }
        if (device && Number(device.is_enabled) !== 1) {
          fail(res, 403, '设备已被禁用，不能下发控制指令');
          return;
        }
      }

      const payload = {
        cmd_id: `CMD_${Date.now()}`,
        device_id: targetDeviceId,
        command_type: commandType,
        payload: commandPayload,
        user_id: req.user.id,
        result: 'pending',
        created_at: new Date().toISOString()
      };

      payload.mqtt_published = publishCommand(payload);
      if (!payload.mqtt_published) {
        payload.result = 'failed';
        await query(
          `INSERT INTO control_logs (cmd_id, device_id, user_id, command_type, payload, result, result_message, finished_at)
           VALUES (:cmd_id, :device_id, :user_id, :command_type, CAST(:payload AS JSON), 'failed', :result_message, NOW())`,
          {
            ...payload,
            payload: JSON.stringify(payload.payload),
            result_message: 'MQTT not connected'
          }
        );
        fail(res, 503, 'MQTT 未连接，控制命令没有下发到设备');
        return;
      }

      await query(
        `INSERT INTO control_logs (cmd_id, device_id, user_id, command_type, payload)
         VALUES (:cmd_id, :device_id, :user_id, :command_type, CAST(:payload AS JSON))`,
        { ...payload, payload: JSON.stringify(payload.payload) }
      );

      const requestedRunMode = getRequestedRunMode(commandForPolicy);
      if (isPresetScheduleCommand(commandForPolicy)) {
        await saveDeviceRunMode(targetDeviceId, 'preset', req.user.id, commandPayload);
        // 清除暂停标记
        await query(
          `UPDATE device_configs SET config_json = JSON_SET(config_json, '$.paused', false)
           WHERE device_id = :deviceId`,
          { deviceId: targetDeviceId }
        );
      } else if (requestedRunMode === 'manual' || requestedRunMode === 'auto') {
        await saveDeviceRunMode(targetDeviceId, 'manual', req.user.id, { source: 'run_mode_command' });
        // 切换手动模式时清除暂停标记
        await query(
          `UPDATE device_configs SET config_json = JSON_SET(config_json, '$.paused', false)
           WHERE device_id = :deviceId`,
          { deviceId: targetDeviceId }
        );
      } else if (commandType === 'preset_pause') {
        // 在 config_json 中标记 paused，阻止 evaluatePresetSlot 重新下发预设值
        // 不改变 run_mode，前端仍显示预设模式
        await query(
          `INSERT INTO device_configs (device_id, config_json) VALUES (:deviceId, :json)
           ON DUPLICATE KEY UPDATE config_json = JSON_SET(config_json, '$.paused', true)`,
          { deviceId: targetDeviceId, json: JSON.stringify({ paused: true }) }
        );
      } else if (commandType === 'preset_resume') {
        // 清除 paused 标记，恢复服务端预设评估
        await query(
          `INSERT INTO device_configs (device_id, config_json) VALUES (:deviceId, :json)
           ON DUPLICATE KEY UPDATE config_json = JSON_SET(config_json, '$.paused', false)`,
          { deviceId: targetDeviceId, json: JSON.stringify({ paused: false }) }
        );
      }

      io.emit('control:created', payload);
      ok(res, payload, 'ok', 201);
    } catch (error) {
      next(error);
    }
  });

  router.get('/presets', async (_req, res, next) => {
    try {
      const rows = await query(
        `SELECT id, name, scene, description, config_json, enabled, updated_at
         FROM presets
         WHERE enabled = 1
         ORDER BY id ASC`
      );
      ok(res, (rows || []).map(buildPresetResponse));
    } catch (error) {
      next(error);
    }
  });

  router.post('/presets', requireAuth, async (req, res, next) => {
    try {
      const name = String(req.body.name || '').trim();
      const scene = String(req.body.scene || `custom-${Date.now()}`).trim();
      const description = req.body.description || null;
      const configJson = normalizePresetConfig(req.body.config_json || {});

      if (!name || !scene) {
        fail(res, 400, '预设名称和场景不能为空');
        return;
      }
      if (!configJson.slots.length) {
        fail(res, 400, '预设方案至少需要一个时间段');
        return;
      }

      const result = await query(
        `INSERT INTO presets (name, scene, description, config_json)
         VALUES (:name, :scene, :description, CAST(:configJson AS JSON))`,
        { name, scene, description, configJson: JSON.stringify(configJson) }
      );

      ok(res, {
        id: result?.insertId,
        name,
        scene,
        description,
        config_json: configJson,
        enabled: true
      }, 'ok', 201);
    } catch (error) {
      next(error);
    }
  });

  router.put('/presets/:id', requireAuth, async (req, res, next) => {
    try {
      const id = Number(req.params.id);
      const name = String(req.body.name || '').trim();
      const scene = String(req.body.scene || '').trim();
      const description = req.body.description || null;
      const configJson = normalizePresetConfig(req.body.config_json || {});

      if (!Number.isInteger(id) || id <= 0) {
        fail(res, 400, '预设 ID 不正确');
        return;
      }
      if (!name || !scene) {
        fail(res, 400, '预设名称和场景不能为空');
        return;
      }
      if (!configJson.slots.length) {
        fail(res, 400, '预设方案至少需要一个时间段');
        return;
      }

      const result = await query(
        `UPDATE presets
         SET name = :name,
             scene = :scene,
             description = :description,
             config_json = CAST(:configJson AS JSON),
             updated_at = CURRENT_TIMESTAMP
         WHERE id = :id
           AND enabled = 1`,
        { id, name, scene, description, configJson: JSON.stringify(configJson) }
      );

      if (result?.affectedRows === 0) {
        fail(res, 404, '预设方案不存在');
        return;
      }

      ok(res, {
        id,
        name,
        scene,
        description,
        config_json: configJson,
        enabled: true
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
