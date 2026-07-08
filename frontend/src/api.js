import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  timeout: 8000
});

api.interceptors.request.use((config) => {
  const token = localStorage.getItem('chicken_house_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

function unwrap(response) {
  if (response.data?.code !== 0) {
    throw new Error(response.data?.message || '请求失败');
  }
  return response.data.data;
}

export async function login(username, password, role) {
  return unwrap(await api.post('/auth/login', { username, password, role }));
}

export async function registerUser(payload) {
  return unwrap(await api.post('/auth/register', payload));
}

export async function getMe() {
  return unwrap(await api.get('/auth/me'));
}

export async function updateOwnProfile(payload) {
  return unwrap(await api.put('/auth/profile', payload));
}

export async function updateOwnPassword(payload) {
  return unwrap(await api.put('/auth/password', payload));
}

export async function getPublicSystemConfig() {
  return unwrap(await api.get('/system/public-config'));
}

export async function getAdminUsers() {
  return unwrap(await api.get('/admin/users'));
}

export async function updateAdminUserStatus(userId, status) {
  return unwrap(await api.patch(`/admin/users/${userId}/status`, { status }));
}

export async function deleteAdminUser(userId) {
  return unwrap(await api.delete(`/admin/users/${userId}`));
}

export async function resetAdminUserPassword(userId) {
  return unwrap(await api.post(`/admin/users/${userId}/reset-password`));
}

export async function getAdminUserPermissions() {
  return unwrap(await api.get('/admin/user-permissions'));
}

export async function updateAdminUserPermissions(userId, payload) {
  return unwrap(await api.put(`/admin/users/${userId}/permissions`, payload));
}

export async function getAdminOperationLogs() {
  return unwrap(await api.get('/admin/operation-logs'));
}

export async function getAdminSystemSettings() {
  return unwrap(await api.get('/admin/system-settings'));
}

export async function updateAdminSystemSettings(payload) {
  return unwrap(await api.put('/admin/system-settings', payload));
}

export async function getAdminDevices() {
  return unwrap(await api.get('/admin/devices'));
}

export async function createAdminDevice(payload) {
  return unwrap(await api.post('/admin/devices', payload));
}

export async function getAdminDeviceDetail(deviceId) {
  return unwrap(await api.get(`/admin/devices/${deviceId}/detail`));
}

export async function updateAdminDeviceOwner(deviceId, userIds) {
  return unwrap(await api.put(`/admin/devices/${deviceId}/authorized-users`, { userIds }));
}

export async function addAdminDeviceAuthorizedUser(deviceId, userId) {
  return unwrap(await api.post(`/admin/devices/${deviceId}/authorized-users`, { userId }));
}

export async function removeAdminDeviceAuthorizedUser(deviceId, userId) {
  return unwrap(await api.delete(`/admin/devices/${deviceId}/authorized-users/${userId}`));
}

export async function updateAdminDeviceEnabled(deviceId, enabled) {
  return unwrap(await api.patch(`/admin/devices/${deviceId}/enabled`, { enabled }));
}

export async function getAdminFirmwares() {
  return unwrap(await api.get('/admin/firmwares'));
}

export async function getAdminOtaTasks() {
  return unwrap(await api.get('/admin/ota-tasks'));
}

export async function createAdminOtaTask(payload) {
  return unwrap(await api.post('/admin/ota-tasks', payload));
}

export async function getAdminAiModels() {
  return unwrap(await api.get('/admin/ai/models'));
}

export async function createAdminAiModel(payload) {
  return unwrap(await api.post('/admin/ai/models', payload));
}

export async function updateAdminAiModel(id, payload) {
  return unwrap(await api.put(`/admin/ai/models/${id}`, payload));
}

export async function deleteAdminAiModel(id) {
  return unwrap(await api.delete(`/admin/ai/models/${id}`));
}

export async function testAdminAiModel(id) {
  return unwrap(await api.post(`/admin/ai/models/${id}/test`));
}

export async function getAdminAiAssistants() {
  return unwrap(await api.get('/admin/ai/assistants'));
}

export async function createAdminAiAssistant(payload) {
  return unwrap(await api.post('/admin/ai/assistants', payload));
}

export async function updateAdminAiAssistant(id, payload) {
  return unwrap(await api.put(`/admin/ai/assistants/${id}`, payload));
}

export async function deleteAdminAiAssistant(id) {
  return unwrap(await api.delete(`/admin/ai/assistants/${id}`));
}

export async function getAdminAiAssignments() {
  return unwrap(await api.get('/admin/ai/assignments'));
}

export async function createAdminAiAssignment(payload) {
  return unwrap(await api.post('/admin/ai/assignments', payload));
}

export async function updateAdminAiAssignment(id, payload) {
  return unwrap(await api.put(`/admin/ai/assignments/${id}`, payload));
}

export async function deleteAdminAiAssignment(id) {
  return unwrap(await api.delete(`/admin/ai/assignments/${id}`));
}

export async function getAdminAiCallLogs() {
  return unwrap(await api.get('/admin/ai/call-logs'));
}

export async function getMyAiAssistants() {
  return unwrap(await api.get('/ai/my-assistants'));
}

export async function sendAiChat(payload) {
  return unwrap(await api.post('/ai/chat', payload));
}

export async function getMyAiChatLogs() {
  return unwrap(await api.get('/ai/chat-logs'));
}

function buildEmptyDeviceStatus(deviceId = null) {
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

export async function getDashboardData(
  deviceId = 'CHICKEN_001',
  { filterAlarmsByDevice = false, includeHistory = true, historyLimit = 720 } = {}
) {
  const [healthResponse, devicesResponse, presetsResponse] = await Promise.all([
    api.get('/health'),
    api.get('/devices'),
    api.get('/presets')
  ]);

  const health = unwrap(healthResponse);
  const devices = unwrap(devicesResponse);
  const presets = unwrap(presetsResponse);
  const resolvedDeviceId = devices.some((item) => item.device_id === deviceId)
    ? deviceId
    : devices[0]?.device_id || null;
  const alarmsPath = filterAlarmsByDevice && resolvedDeviceId
    ? `/alarms?deviceId=${encodeURIComponent(resolvedDeviceId)}`
    : '/alarms';
  const alarmsResponse = unwrap(await api.get(alarmsPath));
  const alarms = Array.isArray(alarmsResponse) ? alarmsResponse : (alarmsResponse.rows || []);

  if (!resolvedDeviceId) {
    return {
      health,
      devices,
      activeDeviceId: null,
      status: buildEmptyDeviceStatus(null),
      history: [],
      alarms,
      presets
    };
  }

  const safeHistoryLimit = Math.max(1, Math.min(Number(historyLimit || 240), 1000));
  const [statusResponse, historyResponse] = await Promise.all([
    api.get(`/devices/${resolvedDeviceId}/status`),
    includeHistory
      ? api.get(`/devices/${resolvedDeviceId}/history?limit=${safeHistoryLimit}`)
      : Promise.resolve(null)
  ]);

  const alarmsForDevice = filterAlarmsByDevice
    ? alarms.filter((item) => item.device_id === resolvedDeviceId)
    : alarms;

  return {
    health,
    devices,
    activeDeviceId: resolvedDeviceId,
    status: unwrap(statusResponse),
    history: historyResponse ? unwrap(historyResponse) : [],
    alarms: alarmsForDevice,
    presets
  };
}

export async function handleAlarm(alarmId, payload) {
  return unwrap(await api.patch(`/alarms/${alarmId}`, payload));
}

export async function getAlarms(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.append(key, String(value));
    }
  });
  const query = searchParams.toString();
  return unwrap(await api.get(`/alarms${query ? `?${query}` : ''}`));
}

export async function getDailyReport(params = {}) {
  const searchParams = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.append(key, String(value));
    }
  });
  const query = searchParams.toString();
  return unwrap(await api.get(`/reports/daily${query ? `?${query}` : ''}`));
}

export async function sendControl(command) {
  return unwrap(await api.post('/controls', command));
}

export async function createPreset(payload) {
  return unwrap(await api.post('/presets', payload));
}

export async function updatePreset(id, payload) {
  return unwrap(await api.put(`/presets/${id}`, payload));
}
