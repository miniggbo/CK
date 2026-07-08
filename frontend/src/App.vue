<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as echarts from 'echarts';
import { io } from 'socket.io-client';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Bell,
  Bot,
  Camera,
  Cpu,
  Database,
  Download,
  Eye,
  EyeOff,
  Fan,
  FileText,
  Gauge,
  HardDrive,
  Lightbulb,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  Router,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Thermometer,
  TrendingDown,
  TrendingUp,
  UserRound,
  Wifi,
  X,
  Zap
} from 'lucide-vue-next';
import {
  addAdminDeviceAuthorizedUser,
  createPreset,
  createAdminAiAssignment,
  createAdminAiAssistant,
  createAdminAiModel,
  createAdminDevice,
  createAdminOtaTask,
  deleteAdminAiAssignment,
  deleteAdminAiAssistant,
  deleteAdminAiModel,
  deleteAdminUser,
  getAdminAiAssignments,
  getAdminAiAssistants,
  getAdminAiCallLogs,
  getAdminAiModels,
  getAdminDeviceDetail,
  getAdminDevices,
  getAdminFirmwares,
  getAdminOtaTasks,
  getAdminOperationLogs,
  getAdminSystemSettings,
  getAdminUserPermissions,
  getAdminUsers,
  getAlarms,
  getDashboardData,
  getDailyReport,
  getMe,
  getMyAiAssistants,
  getMyAiChatLogs,
  getPublicSystemConfig,
  handleAlarm,
  login,
  registerUser,
  removeAdminDeviceAuthorizedUser,
  resetAdminUserPassword,
  sendControl,
  sendAiChat,
  testAdminAiModel,
  updateAdminAiAssignment,
  updateAdminAiAssistant,
  updateAdminDeviceEnabled,
  updateAdminAiModel,
  updateAdminSystemSettings,
  updateAdminUserPermissions,
  updateAdminUserStatus,
  updateOwnPassword,
  updateOwnProfile,
  updatePreset
} from './api.js';
import {
  buildDashboardHeroBadges,
  buildOverviewMetricCards,
  buildReportSummaryCards
} from './dashboard-view-model.js';
import { buildTfCard } from './device-storage-status.js';
import { mergeManualControlWithStatus } from './manual-control-sync.js';
import { getCurrentMinute, presetCurrentSlotRows } from './preset-current-slot.js';
import { buildPresetDetailPath, normalizeAppPath, parsePresetRoute } from './preset-route.js';
import { mergePresetLibraryPreservingDrafts } from './preset-library-sync.js';
import { rangeStyle } from './range-style.js';

const AUTH_ROUTES = new Set(['/login', '/register']);
const DEVICE_ID_FALLBACK = 'CHICKEN_001';
const ACTIVE_DEVICE_STORAGE_KEY = 'chicken_house_active_device';
const AUTO_REFRESH_INTERVAL_MS = 30000;
const MANUAL_CONTROL_PENDING_MS = 120000;
const EXTRA_ROUTE_META = {
  '/admin/device-detail': { label: '设备详情' }
};
const DEFAULT_INVITE_CODE = 'YYDS';
const LOCAL_MANAGED_USERS_KEY = 'chicken_house_managed_users';
const LOCAL_USER_PERMISSIONS_KEY = 'chicken_house_user_permissions';
const LOCAL_OPERATION_LOGS_KEY = 'chicken_house_operation_logs';
const TONE_LABELS = {
  ok: '正常',
  warn: '预警',
  danger: '异常',
  offline: '离线',
  info: '关注'
};

const userNavSections = [
  {
    title: '监控中心',
    items: [
      { path: '/dashboard', label: '系统总览', icon: Gauge },
      { path: '/realtime', label: '当前状态', icon: Activity },
      { path: '/charts', label: '环境曲线', icon: BarChart3 },
      { path: '/camera', label: '实时画面', icon: Camera }
    ]
  },
  {
    title: '控制中心',
    items: [
      { path: '/presets', label: '预设调节', icon: SlidersHorizontal },
      { path: '/manual', label: '手动控制', icon: Zap }
    ]
  },
  {
    title: '数据中心',
    items: [
      { path: '/alarms', label: '报警记录', icon: Bell },
      { path: '/reports', label: '数据报表', icon: FileText }
    ]
  },
  {
    title: '系统',
    items: [
      { path: '/profile', label: '个人信息', icon: UserRound },
      { path: '/ai', label: 'AI助手', icon: Bot }
    ]
  }
];

const adminNavSections = [
  {
    title: '管理中心',
    items: [
      { path: '/admin/dashboard', label: '管理控制台', icon: Gauge },
      { path: '/admin/users', label: '用户管理', icon: UserRound },
      { path: '/admin/permissions', label: '用户权限', icon: ShieldCheck },
      { path: '/admin/devices', label: '设备管理', icon: Cpu }
    ]
  },
  {
    title: '系统管理',
    items: [
      { path: '/admin/invite', label: '邀请码管理', icon: Lock },
      { path: '/admin/settings', label: '系统设置', icon: Settings },
      { path: '/admin/ota', label: 'OTA管理', icon: RefreshCw },
      { path: '/admin/ai-models', label: 'AI模型管理', icon: Bot },
      { path: '/admin/ai-assistants', label: 'AI助手管理', icon: Sparkles },
      { path: '/admin/ai-assignments', label: 'AI分配管理', icon: ShieldCheck },
      { path: '/admin/ai-logs', label: 'AI调用日志', icon: FileText },
      { path: '/admin/params', label: '关键参数配置', icon: SlidersHorizontal },
      { path: '/admin/logs', label: '操作日志', icon: FileText },
      { path: '/admin/profile', label: '个人信息', icon: UserRound }
    ]
  }
];

const adminNavItems = adminNavSections.flatMap((section) => section.items);
const userNavItems = userNavSections.flatMap((section) => section.items);
const navItems = [...adminNavItems, ...userNavItems];
const USER_PERMISSION_LABELS = {
  viewEnvironmentData: '查看环境数据',
  viewHistoryCurves: '查看历史曲线',
  viewRealtimeCamera: '查看实时画面',
  useManualControl: '使用手动控制',
  usePresets: '使用预设调节',
  viewAlarms: '查看报警记录',
  exportReports: '导出数据报表'
};
const DEFAULT_USER_PERMISSIONS = {
  viewEnvironmentData: true,
  viewHistoryCurves: true,
  viewRealtimeCamera: true,
  useManualControl: true,
  usePresets: true,
  viewAlarms: true,
  exportReports: true
};
const ROUTE_PERMISSION_MAP = {
  '/dashboard': 'viewEnvironmentData',
  '/realtime': 'viewEnvironmentData',
  '/charts': 'viewHistoryCurves',
  '/camera': 'viewRealtimeCamera',
  '/manual': 'useManualControl',
  '/presets': 'usePresets',
  '/alarms': 'viewAlarms',
  '/reports': 'exportReports'
};
const DEFAULT_SYSTEM_SETTINGS = {
  systemName: '智能鸡舍环境监控平台',
  inviteCode: DEFAULT_INVITE_CODE,
  mqttServer: '',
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

const DEFAULT_PRESET_LIBRARY = [
  {
    id: 'brooding',
    name: '育雏稳态方案',
    description: '针对早期育雏，强调保温与光照稳定。',
    targetTemperature: '32.0℃',
    targetHumidity: '68%',
    targetLight: '260 lux',
    fanThreshold: '30℃ 启动',
    ledBrightness: '75%',
    alarmThreshold: '温度 > 35℃ / NH3 > 15ppm',
    aiRecommended: false
  },
  {
    id: 'growth-balance',
    name: '生长期平衡方案',
    description: '兼顾通风、湿度与能耗的日常运行方案。',
    targetTemperature: '28.0℃',
    targetHumidity: '62%',
    targetLight: '420 lux',
    fanThreshold: '29℃ 启动',
    ledBrightness: '62%',
    alarmThreshold: 'CO2 > 1000ppm / NH3 > 18ppm',
    aiRecommended: true
  },
  {
    id: 'laying-high-efficiency',
    name: '产蛋高效方案',
    description: '优化产蛋阶段光照与通风节律，提高环境一致性。',
    targetTemperature: '26.5℃',
    targetHumidity: '60%',
    targetLight: '520 lux',
    fanThreshold: '28℃ 启动',
    ledBrightness: '80%',
    alarmThreshold: '湿度 > 78% / CO2 > 1200ppm',
    aiRecommended: false
  }
];

const PRESET_GLOBAL_DEFAULTS = {
  brooding: {
    temperature: 32,
    humidity: 68,
    target_light: 260,
    led_pwm1: 75,
    led_pwm2: 75,
    led_pwm3: 75,
    fan_pwm: 30,
    fan_temp_threshold: 30,
    alarm_temperature: 35,
    alarm_humidity: 85,
    alarm_light: 260,
    relay1: false,
    relay2: false,
    relay3: false
  },
  'growth-balance': {
    temperature: 28,
    humidity: 62,
    target_light: 420,
    led_pwm1: 62,
    led_pwm2: 62,
    led_pwm3: 62,
    fan_pwm: 40,
    fan_temp_threshold: 29,
    alarm_temperature: 34,
    alarm_humidity: 80,
    alarm_light: 420,
    relay1: false,
    relay2: false,
    relay3: false
  },
  'laying-high-efficiency': {
    temperature: 26.5,
    humidity: 60,
    target_light: 500,
    led_pwm1: 80,
    led_pwm2: 80,
    led_pwm3: 80,
    fan_pwm: 50,
    fan_temp_threshold: 28,
    alarm_temperature: 33,
    alarm_humidity: 78,
    alarm_light: 500,
    relay1: false,
    relay2: false,
    relay3: false
  }
};

const PRESET_SLOT_TIMES = [
  ['00:00', '02:00'],
  ['02:00', '04:00'],
  ['04:00', '06:00'],
  ['06:00', '08:00'],
  ['08:00', '10:00'],
  ['10:00', '12:00'],
  ['12:00', '14:00'],
  ['14:00', '16:00'],
  ['16:00', '18:00'],
  ['18:00', '20:00'],
  ['20:00', '22:00'],
  ['22:00', '24:00']
];

const PRESET_PHASE_NAMES = [
  '深夜低扰',
  '后夜低扰',
  '清晨过渡',
  '早晨补光',
  '上午自然光',
  '正午自然光',
  '午后自然光',
  '下午自然光',
  '傍晚补光',
  '入夜降光',
  '夜间低光',
  '睡眠维持'
];

function createScheduleSlots(targetLux, ledMax, fanPwm, fanTempThreshold) {
  const lightScale = [0, 0, 0.2, 0.65, 0.45, 0.25, 0.2, 0.3, 0.55, 0.35, 0.08, 0];
  const fanScale = [0.55, 0.55, 0.6, 0.7, 0.85, 1, 1, 0.95, 0.8, 0.65, 0.55, 0.55];

  return PRESET_SLOT_TIMES.map(([start, end], index) => ({
    slot: index,
    name: PRESET_PHASE_NAMES[index],
    start,
    end,
    start_min: index * 120,
    end_min: (index + 1) * 120,
    target_lux: Math.round(targetLux * lightScale[index]),
    led_max: Math.round(ledMax * (lightScale[index] > 0 ? 1 : 0)),
    fan_pwm: Math.round(fanPwm * fanScale[index]),
    fan_temp_threshold: fanTempThreshold,
    relay1: false,
    relay2: false,
    relay3: false
  }));
}

const PRESET_SCHEDULES = {
  brooding: createScheduleSlots(260, 75, 30, 30),
  'growth-balance': createScheduleSlots(420, 62, 40, 29),
  'laying-high-efficiency': createScheduleSlots(520, 80, 50, 28)
};

const DEFAULT_PRESET_CONFIGS = Object.fromEntries(
  DEFAULT_PRESET_LIBRARY.map((scheme) => [
    scheme.id,
    {
      ...scheme,
      global: { ...(PRESET_GLOBAL_DEFAULTS[scheme.id] || PRESET_GLOBAL_DEFAULTS['growth-balance']) },
      slots: PRESET_SCHEDULES[scheme.id].map((slot) => ({ ...slot }))
    }
  ])
);

const chartRangeOptions = [
  { value: '1h', label: '近1小时', hours: 1 },
  { value: '6h', label: '近6小时', hours: 6 },
  { value: '24h', label: '近24小时', hours: 24 },
  { value: '7d', label: '近7天', hours: 24 * 7 },
  { value: '30d', label: '近30天', hours: 24 * 30 }
];

const chartCategoryOptions = [
  { value: 'all', label: '全部' },
  { value: 'temperature', label: '温度' },
  { value: 'humidity', label: '湿度' },
  { value: 'light', label: '光照' },
  { value: 'air', label: '空气质量' },
  { value: 'actuator', label: '执行设备' },
  { value: 'relay', label: '继电器' }
];
const AI_ASSISTANT_TYPES = [
  '通用聊天助手',
  '鸡舍环境分析助手',
  '报警分析助手',
  '设备故障诊断助手',
  '数据报表总结助手',
  '系统管理助手'
];
const AI_QUICK_QUESTIONS = [
  '帮我规划一下今天的工作。',
  '请用简单的话解释一下 MQTT 是什么。',
  '当前环境正常吗？',
  '为什么风扇一直在转？',
  '今天温度最高是多少？',
  '最近有没有报警？',
  '当前是否需要补光？',
  '设备为什么离线？'
];
const DATA_TIMEOUT_MS = 120000;
const CHART_COLORS = {
  temperature: '#de6a32',
  ds18b20: '#6f5bd8',
  humidity: '#2f7bdc',
  light: '#d5a62b',
  pressure_pa: '#4a7a68',
  co2: '#1f8a66',
  nh3: '#c2472d',
  fan: '#1f7d4f',
  led1: '#2f6da8',
  led2: '#63a2ea',
  led3: '#7c86da',
  relay1: '#1f7d4f',
  relay2: '#2f6da8',
  relay3: '#d5a62b'
};

const route = ref('/login');
const drawerOpen = ref(false);
const loading = ref(false);
const loadError = ref('');
const loginError = ref('');
const registerError = ref('');
const registerMessage = ref('');
const lastCommand = ref(null);
const schemeNotice = ref('');
const manualNotice = ref('');
const activePresetId = ref('growth-balance');
const selectedPresetId = ref('growth-balance');
const presetApplyingId = ref('');
const manualModeSwitching = ref(false);
const presetPaused = ref(false);
const presetPausedSince = ref(0);
const selectedDeviceId = ref(localStorage.getItem(ACTIVE_DEVICE_STORAGE_KEY) || '');
const manualControl = ref({
  fan: 0,
  led1: 0,
  led2: 0,
  led3: 0,
  relay1: false,
  relay2: false,
  relay3: false
});
const manualControlPendingUntil = ref({});
const deviceAuthorizedUserDrafts = ref({});
const otaDrafts = ref({});
const createDeviceForm = ref({
  deviceId: '',
  name: '',
  location: '',
  ownerUserIds: []
});
const selectedAdminDeviceId = ref('');

const user = ref(null);
const currentRole = ref(localStorage.getItem('chicken_house_role') || '');
const systemSettings = ref({ ...DEFAULT_SYSTEM_SETTINGS });
const managedUsers = ref([]);
const userPermissions = ref({});
const operationLogs = ref([]);
const adminDevices = ref([]);
const firmwares = ref([]);
const otaTasks = ref([]);
const aiModels = ref([]);
const aiAssistants = ref([]);
const aiAssignments = ref([]);
const aiCallLogs = ref([]);
const myAiAssistants = ref([]);
const myAiChatLogs = ref([]);
const adminDeviceDetail = ref(null);
const health = ref(null);
const devices = ref([]);
const status = ref(null);
const history = ref([]);
const alarms = ref([]);
const alarmsPageRows = ref([]);
const alarmHandlingTarget = ref(null);
const alarmHandlingNote = ref('');
const alarmHandlingLoading = ref(false);
const alarmFilterStatus = ref('');
const alarmFilterLevel = ref('');
const alarmFilterStartDate = ref('');
const alarmFilterEndDate = ref('');
const alarmPage = ref(1);
const alarmPageSize = ref(50);
const alarmTotal = ref(0);
const alarmPageLoading = ref(false);
const presets = ref([]);
const presetLibrary = ref(DEFAULT_PRESET_LIBRARY.map((scheme) => ({
  ...scheme,
  global: { ...(PRESET_GLOBAL_DEFAULTS[scheme.id] || PRESET_GLOBAL_DEFAULTS['growth-balance']) },
  slots: PRESET_SCHEDULES[scheme.id].map((slot) => ({ ...slot })),
  defaultId: scheme.id,
  isCustom: false,
  dirty: false
})));
const presetEditorSaving = ref(false);
const presetCreating = ref(false);

const loginForm = ref({ username: '', password: '' });
const registerForm = ref({ username: '', password: '', confirmPassword: '', inviteCode: '', contact: '' });
const profileForm = ref({ username: '' });
const passwordForm = ref({ currentPassword: '', newPassword: '', confirmPassword: '' });
const aiModelForm = ref({
  id: null,
  provider: 'OpenAI-Compatible',
  displayName: '',
  baseUrl: '',
  apiKey: '',
  modelName: '',
  maxTokens: 1024,
  temperature: 0.7,
  inputTokenPrice: 0,
  outputTokenPrice: 0,
  enabled: true,
  remark: ''
});
const aiAssistantForm = ref({
  id: null,
  assistantName: '',
  modelId: '',
  assistantType: AI_ASSISTANT_TYPES[0],
  systemPrompt: '',
  canReadDeviceData: true,
  canReadAlarmData: true,
  canReadHistoryData: true,
  canControlDevice: false,
  enabled: true
});
const aiAssignmentForm = ref({
  id: null,
  userId: '',
  assistantId: '',
  enabled: true,
  dailyLimit: 20,
  monthlyLimit: 300,
  allowDeviceContext: true
});
const loginRole = ref('admin');
const chartRange = ref('24h');
const chartCategory = ref('all');
const demoMode = ref(false);
const reportDate = ref(new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10));
const dailyReport = ref(null);
const reportLoading = ref(false);
const reportError = ref('');

const CHART_FIELD_META = {
  temperature: { label: '鸡舍温度', unit: '℃', category: 'temperature', decimals: 1 },
  ds18b20: { label: '室外温度', unit: '℃', category: 'temperature', decimals: 1 },
  humidity: { label: '湿度', unit: '%', category: 'humidity', decimals: 1 },
  light: { label: '光照强度', unit: 'lux', category: 'light', decimals: 0 },
  pressure_pa: { label: '大气压', unit: 'hPa', category: 'air', decimals: 1 },
  co2: { label: 'CO2', unit: 'ppm', category: 'air', decimals: 0 },
  nh3: { label: 'NH3', unit: 'ppm', category: 'air', decimals: 1 },
  fan_pwm: { label: '风扇输出', unit: '%', category: 'actuator', decimals: 0 },
  led_pwm1: { label: 'LED1 输出', unit: '%', category: 'actuator', decimals: 0 },
  led_pwm2: { label: 'LED2 输出', unit: '%', category: 'actuator', decimals: 0 },
  led_pwm3: { label: 'LED3 输出', unit: '%', category: 'actuator', decimals: 0 },
  relay1: { label: '继电器1', unit: '', category: 'relay', decimals: 0 },
  relay2: { label: '继电器2', unit: '', category: 'relay', decimals: 0 },
  relay3: { label: '继电器3', unit: '', category: 'relay', decimals: 0 }
};

const CHART_FIELDS_ORDER = ['temperature', 'ds18b20', 'humidity', 'light', 'pressure_pa', 'co2', 'nh3', 'fan_pwm', 'led_pwm1', 'led_pwm2', 'led_pwm3', 'relay1', 'relay2', 'relay3'];
const loginPasswordVisible = ref(false);
const showAiModelKey = ref(false);
const currentPasswordVisible = ref(false);
const newPasswordVisible = ref(false);
const confirmPasswordVisible = ref(false);
const nowTs = ref(Date.now());
const dashboardChartEl = ref(null);
const tempChartEl = ref(null);
const outdoorTempChartEl = ref(null);
const humidityChartEl = ref(null);
const lightChartEl = ref(null);
const pressureChartEl = ref(null);
const co2ChartEl = ref(null);
const nh3ChartEl = ref(null);
const fanChartEl = ref(null);
const led1ChartEl = ref(null);
const led2ChartEl = ref(null);
const led3ChartEl = ref(null);
const relay1ChartEl = ref(null);
const relay2ChartEl = ref(null);
const relay3ChartEl = ref(null);
const reportEnvChartEl = ref(null);
const reportActuatorChartEl = ref(null);
const reportAlarmChartEl = ref(null);
const chartInstances = new Map();
let socket = null;
let popstateHandler = null;
let resizeHandler = null;
let clockTimer = null;
let autoRefreshTimer = null;
let refreshInFlight = false;
const profileError = ref('');
const profileMessage = ref('');
const passwordError = ref('');
const passwordMessage = ref('');
const aiModelMessage = ref('');
const aiAssistantMessage = ref('');
const aiAssignmentMessage = ref('');
const selectedAiAssistantId = ref('');
const aiChatInput = ref('');
const aiChatMessages = ref([]);
const aiChatLoading = ref(false);
const aiChatError = ref('');

const isLoggedIn = computed(() => Boolean(user.value));
const isAuthPage = computed(() => AUTH_ROUTES.has(route.value));
const activeDeviceId = computed(() => {
  const availableIds = devices.value.map((item) => item.device_id);
  if (selectedDeviceId.value && availableIds.includes(selectedDeviceId.value)) {
    return selectedDeviceId.value;
  }
  return devices.value[0]?.device_id || DEVICE_ID_FALLBACK;
});
const currentUserName = computed(() => user.value?.username || '游客');
const roleLabel = computed(() => currentRole.value === 'admin' ? '管理员' : currentRole.value === 'user' ? '普通用户' : '--');
const currentInviteCode = computed(() => systemSettings.value?.inviteCode || DEFAULT_INVITE_CODE);
const registerEnabled = computed(() => systemSettings.value?.registerEnabled !== false);
const hasAssignedDevices = computed(() => currentRole.value !== 'user' || devices.value.length > 0);
const shouldBlockForNoDevice = computed(() => currentRole.value === 'user' && !hasAssignedDevices.value && route.value !== '/profile');
const selectableDevices = computed(() => devices.value.map((device) => ({
  device_id: device.device_id,
  name: device.name || device.device_id
})));
const currentUserPermissions = computed(() => {
  if (currentRole.value !== 'user') return { ...DEFAULT_USER_PERMISSIONS };
  if (user.value?.permissions) {
    return {
      ...DEFAULT_USER_PERMISSIONS,
      ...user.value.permissions
    };
  }
  return {
    ...DEFAULT_USER_PERMISSIONS,
    ...(userPermissions.value[currentUserName.value] || {})
  };
});
const visibleNavSections = computed(() => {
  if (currentRole.value === 'admin') return adminNavSections;
  if (currentRole.value === 'user') {
    return userNavSections
      .map((section) => ({
        ...section,
        items: section.items.filter((item) => {
          const permissionKey = ROUTE_PERMISSION_MAP[item.path];
          return permissionKey ? currentUserPermissions.value[permissionKey] !== false : true;
        })
      }))
      .filter((section) => section.items.length);
  }
  return [];
});
const visibleNavItems = computed(() => visibleNavSections.value.flatMap((section) => section.items));
const normalizedRoute = computed(() => normalizeAppPath(route.value));
const pageTitle = computed(() => {
  return navItems.find((item) => item.path === normalizedRoute.value)?.label
    || EXTRA_ROUTE_META[normalizedRoute.value]?.label
    || '系统总览';
});
const alarmCount = computed(() => alarms.value.filter((item) => item.status === 'unhandled').length);
const alarmStats = computed(() => {
  const rows = alarms.value || [];
  const unhandled = rows.filter((item) => item.status === 'unhandled').length;
  const critical = rows.filter((item) => item.level === 'critical' && item.status === 'unhandled').length;
  const recovered = rows.filter((item) => item.status === 'handled').length;
  return [
    { label: '报警总数', value: rows.length, tone: rows.length ? 'info' : 'ok' },
    { label: '未处理', value: unhandled, tone: unhandled ? 'warn' : 'ok' },
    { label: '严重报警', value: critical, tone: critical ? 'danger' : 'ok' },
    { label: '已恢复', value: recovered, tone: recovered ? 'ok' : 'info' }
  ];
});
const deviceOnline = computed(() => {
  const state = status.value?.online_status || devices.value[0]?.online_status || 'offline';
  return String(state).toLowerCase() === 'online';
});
const mqttConnected = computed(() => Boolean(health.value?.mqtt?.connected));
const databaseStatus = computed(() => health.value?.database || '--');
const adminUsers = computed(() => managedUsers.value.filter((item) => item.role === 'admin'));
const normalUsers = computed(() => managedUsers.value.filter((item) => item.role === 'user'));
const adminDashboardStats = computed(() => {
  const deviceSource = adminDevices.value.length ? adminDevices.value : devices.value;
  const totalDevices = deviceSource.length;
  const onlineDevices = deviceSource.filter((item) => String(item.online_status).toLowerCase() === 'online').length;
  const offlineDevices = Math.max(0, totalDevices - onlineDevices);
  const disabledDevices = deviceSource.filter((item) => item.is_enabled === false).length;
  const abnormalDevices = offlineDevices + disabledDevices + (mqttConnected.value ? 0 : 1);
  return [
    { label: '设备总数量', value: `${totalDevices}`, tone: 'info' },
    { label: '在线设备数量', value: `${onlineDevices}`, tone: onlineDevices ? 'ok' : 'offline' },
    { label: '离线设备数量', value: `${offlineDevices}`, tone: offlineDevices ? 'warn' : 'ok' },
    { label: '异常设备数量', value: `${abnormalDevices}`, tone: abnormalDevices ? 'danger' : 'ok' },
    { label: '用户总数量', value: `${managedUsers.value.length}`, tone: 'info' },
    { label: '普通用户数量', value: `${normalUsers.value.length}`, tone: 'info' },
    { label: '当前邀请码', value: currentInviteCode.value, tone: 'warn' },
    { label: '系统版本', value: 'v0.1.0', tone: 'info' },
    { label: 'MQTT 服务状态', value: mqttConnected.value ? '正常' : '异常', tone: mqttConnected.value ? 'ok' : 'danger' },
    {
      label: 'OTA 服务状态',
      value: otaTasks.value.some((item) => ['created', 'downloading', 'writing'].includes(item.status)) ? '有任务运行中' : '待命',
      tone: otaTasks.value.some((item) => ['failed', 'cancelled'].includes(item.status)) ? 'warn' : 'info'
    }
  ];
});
const adminDeviceRows = computed(() => {
  return adminDevices.value.map((device, index) => ({
    id: device.id || `${device.device_id}-${index}`,
    device_id: device.device_id,
    name: device.name || `鸡舍设备 ${index + 1}`,
    online_status: String(device.online_status || 'offline').toLowerCase() === 'online' ? '在线' : '离线',
    enabled_status: device.is_enabled === false ? '已禁用' : '启用中',
    last_seen_at: formatTimestamp(device.last_seen_at || status.value?.updated_at),
    firmware_version: [device.stm32_version && `STM32 ${device.stm32_version}`, device.esp32_version && `ESP32-S3 ${device.esp32_version}`].filter(Boolean).join(' / ') || '--',
    authorizedUsers: device.bound_usernames || '--',
    owner: device.bound_usernames || device.owner_username || '--',
    owner_user_id: device.owner_user_id ?? null,
    bound_user_ids: Array.isArray(device.bound_user_ids)
      ? device.bound_user_ids
      : String(device.bound_user_ids || '')
        .split(',')
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0),
    authorized_user_ids: Array.isArray(device.authorized_user_ids)
      ? device.authorized_user_ids
      : String(device.authorized_user_ids || device.bound_user_ids || '')
        .split(',')
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0),
    bound_user_count: Number(device.bound_user_count || 0),
    is_enabled: device.is_enabled !== false
  }));
});
const otaRecords = computed(() => {
  return otaTasks.value.map((item) => ({
    id: item.id || item.task_id,
    task_id: item.task_id,
    version: item.firmware_version ? `${item.firmware_target?.toUpperCase?.() || ''} ${item.firmware_version}`.trim() : '--',
    firmware_id: item.firmware_id,
    target: item.device_id,
    device_name: item.device_name || '--',
    status: item.status || '--',
    time: formatTimestamp(item.created_at || item.started_at),
    result: item.fail_reason || (item.status === 'success' ? '升级成功' : item.status === 'failed' ? '升级失败' : '等待执行')
  }));
});
const adminDetailBindings = computed(() => adminDeviceDetail.value?.bindings || []);
const adminDetailOtaTasks = computed(() => adminDeviceDetail.value?.ota_tasks || []);
const adminDetailRecentAlarms = computed(() => adminDeviceDetail.value?.recent_alarms || []);
const adminDetailOperationLogs = computed(() => adminDeviceDetail.value?.operation_logs || []);
const adminDetailRecentHistory = computed(() => {
  const records = adminDeviceDetail.value?.recent_history || [];
  return [...records].sort((left, right) => new Date(right.reported_at) - new Date(left.reported_at));
});
const adminAlarmTemplate = computed(() => systemSettings.value.alarmThresholdTemplate || '标准鸡舍阈值模板');
const THRESHOLD_METRICS = ['temperature', 'humidity', 'co2', 'nh3'];
const THRESHOLD_METRIC_LABELS = {
  temperature: '温度 (℃)',
  humidity: '湿度 (%)',
  co2: 'CO₂ (ppm)',
  nh3: 'NH₃ (ppm)'
};

function getThresholdValue(metric, field) {
  const defaults = DEFAULT_SYSTEM_SETTINGS.alarmThresholds;
  const current = systemSettings.value.alarmThresholds || {};
  const val = current[metric]?.[field];
  if (val !== undefined && val !== null) return Number(val);
  return defaults[metric]?.[field] || 0;
}

function setThresholdValue(metric, field, event) {
  const raw = Number(event.target.value);
  const value = Number.isFinite(raw) ? raw : 0;
  const current = systemSettings.value.alarmThresholds || {};
  systemSettings.value.alarmThresholds = {
    ...current,
    [metric]: {
      ...(current[metric] || {}),
      [field]: value
    }
  };
}
const sortedHistory = computed(() => {
  return [...history.value].sort((left, right) => new Date(left.reported_at) - new Date(right.reported_at));
});
const chartHours = computed(() => chartRangeOptions.find((item) => item.value === chartRange.value)?.hours || 24);
const lastRealtimeTimestamp = computed(() => parseTimestamp(status.value?.updated_at));
const realtimeDataAge = computed(() => {
  if (lastRealtimeTimestamp.value === null) return null;
  return nowTs.value - lastRealtimeTimestamp.value;
});
const hasRealtimeData = computed(() => {
  return deviceOnline.value
    && mqttConnected.value
    && lastRealtimeTimestamp.value !== null
    && realtimeDataAge.value !== null
    && realtimeDataAge.value <= DATA_TIMEOUT_MS;
});
const hasStatusSnapshot = computed(() => Boolean(status.value?.updated_at));
const dashboardDataState = computed(() => {
  if (hasRealtimeData.value) return 'live';
  if (hasStatusSnapshot.value) return 'history';
  return 'empty';
});
const historyChartRecords = computed(() => {
  const source = sortedHistory.value;
  const records = source.map((item) => ({
    ...item,
    temperature: clampNumber(item.temperature),
    humidity: clampNumber(item.humidity),
    ds18b20: clampNumber(item.ds18b20),
    light: clampNumber(item.light),
    pressure_pa: clampNumber(item.pressure_pa),
    co2: clampNumber(item.co2),
    nh3: clampNumber(item.nh3),
    fan_pwm: clampNumber(item.fan_pwm),
    led_pwm1: clampNumber(item.led_pwm1),
    led_pwm2: clampNumber(item.led_pwm2),
    led_pwm3: clampNumber(item.led_pwm3),
    relay1: normalizeRelayValue(item.relay1),
    relay2: normalizeRelayValue(item.relay2),
    relay3: normalizeRelayValue(item.relay3)
  }));

  if (!hasRealtimeData.value) return records;

  const liveRecord = buildRealtimeSnapshot(status.value);
  if (!liveRecord) return records;

  const latestRecord = records[records.length - 1];
  if (!latestRecord) return [liveRecord];

  const latestTimestamp = parseTimestamp(latestRecord.reported_at);
  const liveTimestamp = parseTimestamp(liveRecord.reported_at);
  if (latestTimestamp !== null && liveTimestamp !== null && liveTimestamp <= latestTimestamp) {
    return records;
  }

  return [...records, liveRecord];
});
const hasStoredHistoryData = computed(() => sortedHistory.value.length > 0);
const lastHistoryTimestamp = computed(() => parseTimestamp(sortedHistory.value[sortedHistory.value.length - 1]?.reported_at));
const filteredHistoryChartRecords = computed(() => {
  const records = historyChartRecords.value;
  if (records.length === 0) return [];
  return filterRecordsByHours(records, chartHours.value);
});
const demoChartRecords = computed(() => buildDemoChartRecords(chartRange.value));
const filteredChartRecords = computed(() => {
  return demoMode.value ? demoChartRecords.value : filteredHistoryChartRecords.value;
});
const chartDataMode = computed(() => {
  if (demoMode.value) return 'demo';
  if (hasRealtimeData.value && filteredHistoryChartRecords.value.length > 0) return 'live';
  if (filteredHistoryChartRecords.value.length > 0) return 'history';
  return 'empty';
});
const currentPreset = computed(() => presetLibrary.value.find((scheme) => scheme.id === activePresetId.value) || presetLibrary.value[0]);
const selectedPreset = computed(() => presetLibrary.value.find((scheme) => scheme.id === selectedPresetId.value) || presetLibrary.value[0]);
const selectedPresetSchedule = computed(() => selectedPreset.value?.slots || []);
const presetRouteState = computed(() => parsePresetRoute(route.value));
const presetDetailOpen = computed(() => presetRouteState.value.isDetail);
const currentPresetMinute = computed(() => getCurrentMinute(new Date(nowTs.value)));
const deviceRunMode = computed(() => status.value?.run_mode || 'manual');
const deviceRunModeLabel = computed(() => deviceRunMode.value === 'preset' ? '预设模式' : '手动模式');
const activePresetDisplayName = computed(() => deviceRunMode.value === 'preset' ? (currentPreset.value?.name || status.value?.preset_id || '--') : '未启用');
const presetModeActive = computed(() => deviceRunMode.value === 'preset');
const manualControlsDisabled = computed(() => presetModeActive.value && !presetPaused.value);
const chartLastUpdated = computed(() => formatTimestamp(filteredChartRecords.value[filteredChartRecords.value.length - 1]?.reported_at));
// Per-field hasData computed
const temperatureChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['temperature']));
const outdoorTempChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['ds18b20']));
const humidityChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['humidity']));
const lightChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['light']));
const pressureChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['pressure_pa']));
const co2ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['co2']));
const nh3ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['nh3']));
const fanChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['fan_pwm']));
const led1ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['led_pwm1']));
const led2ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['led_pwm2']));
const led3ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['led_pwm3']));
const relay1ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['relay1']));
const relay2ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['relay2']));
const relay3ChartHasData = computed(() => hasFieldData(filteredChartRecords.value, ['relay3']));

const ALL_CHART_HAS_DATA = [
  temperatureChartHasData, outdoorTempChartHasData, humidityChartHasData,
  lightChartHasData, pressureChartHasData, co2ChartHasData, nh3ChartHasData,
  fanChartHasData, led1ChartHasData, led2ChartHasData, led3ChartHasData,
  relay1ChartHasData, relay2ChartHasData, relay3ChartHasData
];

const hasVisibleChartData = computed(() => {
  if (chartCategory.value === 'all') return ALL_CHART_HAS_DATA.some(c => c.value);
  return CHART_FIELDS_ORDER.some(field =>
    CHART_FIELD_META[field].category === chartCategory.value && hasFieldData(filteredChartRecords.value, [field])
  );
});
const chartPageNotice = computed(() => {
  if (demoMode.value) {
    return {
      tone: 'warn',
      title: '当前为演示数据',
      description: '当前为演示数据，非真实设备采集。'
    };
  }

  if (!hasRealtimeData.value && hasStoredHistoryData.value) {
    const baseReason = mqttConnected.value ? '设备当前离线' : 'MQTT 当前未连接';
    return {
      tone: 'offline',
      title: `${baseReason}，以下为历史数据`,
      description: `最后一条历史数据时间：${formatTimestamp(lastHistoryTimestamp.value)}`
    };
  }

  if (!hasRealtimeData.value) {
    return {
      tone: 'offline',
      title: '暂无实时数据',
      description: '设备未连接或实时数据已超时，请检查设备、电源、MQTT 与服务器链路。'
    };
  }

  return {
    tone: 'ok',
    title: '实时数据正常',
    description: `数据更新时间：${formatTimestamp(lastRealtimeTimestamp.value)}`
  };
});
function buildFieldSummary(records, fieldKey) {
  const meta = CHART_FIELD_META[fieldKey];
  if (!meta) return buildEmptySummary();
  const stats = getSeriesStats(records, fieldKey);
  const d = meta.decimals;
  let thresholdExceeded = false;
  let thresholdLabel = '--';

  if (fieldKey === 'temperature') {
    thresholdExceeded = records.some(r => { const v = clampNumber(r.temperature); return v !== null && (v < 24 || v > 30); });
    thresholdLabel = thresholdExceeded ? '超出24-30℃' : '范围正常';
  } else if (fieldKey === 'ds18b20') {
    thresholdLabel = '仅监测';
  } else if (fieldKey === 'humidity') {
    thresholdExceeded = records.some(r => { const v = clampNumber(r.humidity); return v !== null && (v < 50 || v > 70); });
    thresholdLabel = thresholdExceeded ? '超出50-70%' : '范围正常';
  } else if (fieldKey === 'light') {
    thresholdExceeded = hasThresholdExceeded(records, 'light', 900);
    thresholdLabel = thresholdExceeded ? '高亮时段存在' : '目标范围正常';
  } else if (fieldKey === 'pressure_pa') {
    thresholdLabel = '趋势观察';
  } else if (fieldKey === 'co2') {
    thresholdExceeded = hasThresholdExceeded(records, 'co2', 1000);
    thresholdLabel = thresholdExceeded ? '超出1000ppm' : '正常';
  } else if (fieldKey === 'nh3') {
    thresholdExceeded = hasThresholdExceeded(records, 'nh3', 10);
    thresholdLabel = thresholdExceeded ? '超出10ppm' : '正常';
  } else if (fieldKey === 'fan_pwm') {
    thresholdExceeded = hasThresholdExceeded(records, 'fan_pwm', 85);
    thresholdLabel = thresholdExceeded ? '高负载输出' : '输出平稳';
  } else if (fieldKey.startsWith('led_pwm')) {
    thresholdLabel = 'PWM 输出';
  } else if (fieldKey.startsWith('relay')) {
    thresholdLabel = '开关状态';
    return {
      tone: 'info',
      current: records.length ? (records[records.length - 1][fieldKey] ? '开启' : '关闭') : '--',
      max: stats.max !== '--' ? `${Number(stats.max).toFixed(d)} 次` : '--',
      min: stats.min !== '--' ? `${Number(stats.min).toFixed(d)} 次` : '--',
      avg: stats.avg !== '--' ? `${(Number(stats.avg) * 100).toFixed(0)}% 时间开启` : '--',
      threshold: thresholdLabel,
      updatedAt: chartLastUpdated.value
    };
  }

  return {
    tone: chartCardTone(thresholdExceeded),
    current: formatStatValue(stats.current, d, ` ${meta.unit}`),
    max: formatStatValue(stats.max, d, ` ${meta.unit}`),
    min: formatStatValue(stats.min, d, ` ${meta.unit}`),
    avg: formatStatValue(stats.avg, d, ` ${meta.unit}`),
    threshold: thresholdLabel,
    updatedAt: chartLastUpdated.value
  };
}

const temperatureSummary = computed(() => {
  const records = filteredChartRecords.value;
  return temperatureChartHasData.value ? buildFieldSummary(records, 'temperature') : buildEmptySummary();
});
const outdoorTempSummary = computed(() => {
  const records = filteredChartRecords.value;
  return outdoorTempChartHasData.value ? buildFieldSummary(records, 'ds18b20') : buildEmptySummary();
});
const humiditySummary = computed(() => {
  const records = filteredChartRecords.value;
  return humidityChartHasData.value ? buildFieldSummary(records, 'humidity') : buildEmptySummary();
});
const lightSummary = computed(() => {
  const records = filteredChartRecords.value;
  return lightChartHasData.value ? buildFieldSummary(records, 'light') : buildEmptySummary();
});
const pressureSummary = computed(() => {
  const records = filteredChartRecords.value;
  return pressureChartHasData.value ? buildFieldSummary(records, 'pressure_pa') : buildEmptySummary();
});
const co2Summary = computed(() => {
  const records = filteredChartRecords.value;
  return co2ChartHasData.value ? buildFieldSummary(records, 'co2') : buildEmptySummary();
});
const nh3Summary = computed(() => {
  const records = filteredChartRecords.value;
  return nh3ChartHasData.value ? buildFieldSummary(records, 'nh3') : buildEmptySummary();
});
const fanSummary = computed(() => {
  const records = filteredChartRecords.value;
  return fanChartHasData.value ? buildFieldSummary(records, 'fan_pwm') : buildEmptySummary();
});
const led1Summary = computed(() => {
  const records = filteredChartRecords.value;
  return led1ChartHasData.value ? buildFieldSummary(records, 'led_pwm1') : buildEmptySummary();
});
const led2Summary = computed(() => {
  const records = filteredChartRecords.value;
  return led2ChartHasData.value ? buildFieldSummary(records, 'led_pwm2') : buildEmptySummary();
});
const led3Summary = computed(() => {
  const records = filteredChartRecords.value;
  return led3ChartHasData.value ? buildFieldSummary(records, 'led_pwm3') : buildEmptySummary();
});
const relay1Summary = computed(() => {
  const records = filteredChartRecords.value;
  return relay1ChartHasData.value ? buildFieldSummary(records, 'relay1') : buildEmptySummary('info');
});
const relay2Summary = computed(() => {
  const records = filteredChartRecords.value;
  return relay2ChartHasData.value ? buildFieldSummary(records, 'relay2') : buildEmptySummary('info');
});
const relay3Summary = computed(() => {
  const records = filteredChartRecords.value;
  return relay3ChartHasData.value ? buildFieldSummary(records, 'relay3') : buildEmptySummary('info');
});

const reportHasData = computed(() => Number(dailyReport.value?.sample_count || 0) > 0);
const reportStatCards = computed(() => {
  const report = dailyReport.value || {};
  const env = report.environment || {};
  const actuators = report.actuators || {};
  const alarmsData = report.alarms || {};
  return [
    {
      label: '采样记录',
      value: `${Number(report.sample_count || 0)} 条`,
      detail: report.latest ? `最后更新 ${formatTimestamp(report.latest.reported_at)}` : '暂无采样',
      tone: report.sample_count ? 'ok' : 'muted'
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
});
const reportSummaryCards = computed(() => buildReportSummaryCards({
  formatPressureReportValue,
  formatReportValue,
  formatTimestamp,
  report: dailyReport.value
}));
const reportRelayRows = computed(() => {
  const minutes = dailyReport.value?.actuators?.relay_minutes || {};
  return [
    { label: 'R1', value: Number(minutes.relay1 || 0) },
    { label: 'R2', value: Number(minutes.relay2 || 0) },
    { label: 'R3', value: Number(minutes.relay3 || 0) }
  ];
});
const reportAlarmMetricRows = computed(() => {
  const metrics = dailyReport.value?.alarms?.by_metric || {};
  const labelMap = {
    temperature: '温度',
    humidity: '湿度',
    light: '光照',
    co2: 'CO2',
    nh3: 'NH3',
    sensor_fault: '传感器',
    sht31_ok: 'SHT31',
    bh1750_ok: 'BH1750',
    bmp280_ok: 'BMP280',
    ds18b20_ok: 'DS18B20'
  };
  return Object.entries(metrics).map(([key, value]) => ({
    label: labelMap[key] || key,
    value: Number(value || 0)
  }));
});

const chartEmptyStates = {
  temperature: { lead: '设备离线，暂无鸡舍温度数据', detail: '设备未连接或暂未上传数据，请检查 STM32、ESP32-S3、MQTT 或服务器连接状态。' },
  ds18b20: { lead: '设备离线，暂无室外温度数据', detail: '设备未连接或暂未上传数据，请检查 DS18B20 传感器和上报状态。' },
  humidity: { lead: '设备离线，暂无湿度数据', detail: '设备未连接或暂未上传数据，请检查传感器采集链路和上报状态。' },
  light: { lead: '设备离线，暂无光照数据', detail: '设备未连接或暂未上传数据，请检查传感器采集链路和上报状态。' },
  pressure_pa: { lead: '设备离线，暂无气压数据', detail: '设备未连接或暂未上传 BMP280 气压数据，请检查传感器供电、I2C 链路与上报状态。' },
  co2: { lead: '设备离线，暂无 CO2 数据', detail: '设备未连接或暂未上传数据，请检查空气质量采集模块和消息链路。' },
  nh3: { lead: '设备离线，暂无 NH3 数据', detail: '设备未连接或暂未上传数据，请检查空气质量采集模块和消息链路。' },
  fan_pwm: { lead: '设备离线，暂无风扇 PWM 数据', detail: '设备未连接或暂未上传数据，请检查控制器、MQTT 或执行模块状态。' },
  led_pwm1: { lead: '设备离线，暂无 LED1 数据', detail: '设备未连接或暂未上传数据，请检查控制器、MQTT 或执行模块状态。' },
  led_pwm2: { lead: '设备离线，暂无 LED2 数据', detail: '设备未连接或暂未上传数据，请检查控制器、MQTT 或执行模块状态。' },
  led_pwm3: { lead: '设备离线，暂无 LED3 数据', detail: '设备未连接或暂未上传数据，请检查控制器、MQTT 或执行模块状态。' },
  relay1: { lead: '设备离线，暂无继电器1状态数据', detail: '设备未连接或暂未上传数据，请检查继电器控制链路和状态同步。' },
  relay2: { lead: '设备离线，暂无继电器2状态数据', detail: '设备未连接或暂未上传数据，请检查继电器控制链路和状态同步。' },
  relay3: { lead: '设备离线，暂无继电器3状态数据', detail: '设备未连接或暂未上传数据，请检查继电器控制链路和状态同步。' }
};

function summaryItems(summary) {
  return [
    { label: '当前值', value: summary.current },
    { label: '最大值', value: summary.max },
    { label: '最小值', value: summary.min },
    { label: '平均值', value: summary.avg },
    { label: '阈值状态', value: summary.threshold },
    { label: '最后更新', value: summary.updatedAt }
  ];
}

function readLocalJson(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (_error) {
    return fallback;
  }
}

function writeLocalJson(key, value) {
  window.localStorage.setItem(key, JSON.stringify(value));
}

function getDefaultRouteForRole(role) {
  return role === 'admin' ? '/admin/dashboard' : '/dashboard';
}

function loadLocalConfiguration() {
  systemSettings.value = { ...DEFAULT_SYSTEM_SETTINGS };
  demoMode.value = false;
  managedUsers.value = readLocalJson(LOCAL_MANAGED_USERS_KEY, []);
  userPermissions.value = readLocalJson(LOCAL_USER_PERMISSIONS_KEY, {});
  operationLogs.value = readLocalJson(LOCAL_OPERATION_LOGS_KEY, []);
}

async function refreshPublicSystemConfig() {
  try {
    const publicConfig = await getPublicSystemConfig();
    systemSettings.value = {
      ...systemSettings.value,
      systemName: publicConfig.systemName || systemSettings.value.systemName,
      registerEnabled: publicConfig.registerEnabled !== false,
      demoModeEnabled: publicConfig.demoModeEnabled === true
    };
  } catch (_error) {
    systemSettings.value = { ...systemSettings.value };
  }
}

function persistManagedUsers() {
  writeLocalJson(LOCAL_MANAGED_USERS_KEY, managedUsers.value);
}

function persistUserPermissions() {
  writeLocalJson(LOCAL_USER_PERMISSIONS_KEY, userPermissions.value);
}

function persistOperationLogs() {
  writeLocalJson(LOCAL_OPERATION_LOGS_KEY, operationLogs.value);
}

function syncProfileForms() {
  profileForm.value = {
    username: user.value?.username || ''
  };
  passwordForm.value = {
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  };
}

function renameManagedUserLocal(oldUsername, nextUsername) {
  if (!oldUsername || !nextUsername || oldUsername === nextUsername) return;

  const target = managedUsers.value.find((item) => item.username === oldUsername);
  if (target) {
    target.username = nextUsername;
    managedUsers.value = [...managedUsers.value];
    persistManagedUsers();
  }

  if (userPermissions.value[oldUsername]) {
    userPermissions.value = {
      ...userPermissions.value,
      [nextUsername]: userPermissions.value[oldUsername]
    };
    delete userPermissions.value[oldUsername];
    userPermissions.value = { ...userPermissions.value };
    persistUserPermissions();
  }
}

function appendOperationLog(title, detail, tone = 'info') {
  operationLogs.value = [
    {
      id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      title,
      detail,
      tone,
      time: formatTimestamp(new Date().toISOString())
    },
    ...operationLogs.value
  ].slice(0, 30);
  persistOperationLogs();
}

function ensureManagedUser(account) {
  const username = account?.username?.trim();
  if (!username) return;

  const role = account.role || 'user';
  const existingIndex = managedUsers.value.findIndex((item) => item.username === username);
  const nextUser = {
    username,
    role,
    status: account.status || 'enabled',
    created_at: account.created_at || new Date().toISOString(),
    boundDevices: account.boundDevices ?? (role === 'admin' ? 0 : 1)
  };

  if (existingIndex === -1) {
    managedUsers.value = [nextUser, ...managedUsers.value];
  } else {
    managedUsers.value[existingIndex] = {
      ...managedUsers.value[existingIndex],
      ...nextUser
    };
  }

  if (role === 'user' && !userPermissions.value[username]) {
    userPermissions.value = {
      ...userPermissions.value,
      [username]: { ...DEFAULT_USER_PERMISSIONS }
    };
    persistUserPermissions();
  }

  persistManagedUsers();
}

function syncManagedUsersFromServer(serverUsers = []) {
  if (!Array.isArray(serverUsers)) return;

  const existingByUsername = new Map(managedUsers.value.map((item) => [item.username, item]));
  managedUsers.value = serverUsers.map((serverUser) => {
    const existing = existingByUsername.get(serverUser.username) || {};
    return {
      id: serverUser.id,
      username: serverUser.username,
      role: serverUser.role,
      status: serverUser.status || existing.status || 'enabled',
      created_at: serverUser.created_at || existing.created_at || new Date().toISOString(),
      boundDevices: serverUser.bound_devices ?? existing.boundDevices ?? 0,
      phone: serverUser.phone || existing.phone || null,
      email: serverUser.email || existing.email || null
    };
  });

  for (const serverUser of serverUsers) {
    if (serverUser.role === 'user' && !userPermissions.value[serverUser.username]) {
      userPermissions.value = {
        ...userPermissions.value,
        [serverUser.username]: { ...DEFAULT_USER_PERMISSIONS }
      };
    }
  }

  persistManagedUsers();
  persistUserPermissions();
}

function syncUserPermissionsFromServer(serverPermissions = []) {
  if (!Array.isArray(serverPermissions)) return;

  const nextPermissions = {};
  for (const item of serverPermissions) {
    nextPermissions[item.username] = {
      viewEnvironmentData: item.viewEnvironmentData !== false,
      viewHistoryCurves: item.viewHistoryCurves !== false,
      viewRealtimeCamera: item.viewRealtimeCamera !== false,
      useManualControl: item.useManualControl !== false,
      usePresets: item.usePresets !== false,
      viewAlarms: item.viewAlarms !== false,
      exportReports: item.exportReports !== false
    };
  }
  userPermissions.value = nextPermissions;
  persistUserPermissions();
}

function syncOperationLogsFromServer(serverLogs = []) {
  if (!Array.isArray(serverLogs)) return;

  operationLogs.value = serverLogs.map((item) => ({
    id: item.id,
    title: item.action,
    detail: `${item.operator || '系统'} / ${item.target_type || '--'} / ${item.target_id || '--'}`,
    tone: 'info',
    time: formatTimestamp(item.created_at)
  }));
  persistOperationLogs();
}

function syncSystemSettingsFromServer(serverSettings = {}) {
  const defaults = DEFAULT_SYSTEM_SETTINGS;
  systemSettings.value = {
    ...defaults,
    ...systemSettings.value,
    ...serverSettings,
    alarmThresholds: {
      ...defaults.alarmThresholds,
      ...(systemSettings.value.alarmThresholds || {}),
      ...((serverSettings && serverSettings.alarmThresholds) || {})
    }
  };
  if (!systemSettings.value.alarmThresholds) {
    systemSettings.value.alarmThresholds = { ...defaults.alarmThresholds };
  }
  demoMode.value = systemSettings.value.demoModeEnabled === true;
}

function syncAdminDevicesFromServer(serverDevices = []) {
  if (!Array.isArray(serverDevices)) {
    adminDevices.value = [];
    return;
  }

  adminDevices.value = serverDevices.map((device) => ({
    ...device,
    is_enabled: device.is_enabled !== false
  }));
  deviceAuthorizedUserDrafts.value = Object.fromEntries(
    adminDevices.value.map((device) => [device.device_id, ''])
  );
}

function syncFirmwaresFromServer(serverFirmwares = []) {
  firmwares.value = Array.isArray(serverFirmwares) ? serverFirmwares : [];
  otaDrafts.value = Object.fromEntries(
    adminDevices.value.map((device) => {
      const existing = otaDrafts.value[device.device_id];
      const fallback = firmwares.value[0]?.id ?? '';
      return [device.device_id, existing || fallback];
    })
  );
}

function syncOtaTasksFromServer(serverTasks = []) {
  otaTasks.value = Array.isArray(serverTasks) ? serverTasks : [];
}

async function loadAdminDeviceDetail(deviceId) {
  if (!deviceId) {
    selectedAdminDeviceId.value = '';
    adminDeviceDetail.value = null;
    return;
  }

  selectedAdminDeviceId.value = deviceId;
  adminDeviceDetail.value = await getAdminDeviceDetail(deviceId);
}

async function openAdminDeviceDetail(deviceId) {
  if (!deviceId) return;
  await loadAdminDeviceDetail(deviceId);
  navigate('/admin/device-detail');
}

function normalizePath(pathname = window.location.pathname) {
  const rawPath = window.location.hash
    ? window.location.hash.replace(/^#\/?/, '/')
    : (pathname || '/login');
  const presetState = parsePresetRoute(rawPath);
  if (presetState.isDetail) {
    return buildPresetDetailPath(presetState.presetId);
  }

  const path = normalizeAppPath(rawPath);
  if (path === '/admin') return '/admin/dashboard';
  const known = new Set(['/login', '/register', ...navItems.map((item) => item.path), ...Object.keys(EXTRA_ROUTE_META)]);
  return known.has(path) ? path : '/login';
}

function clampNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function normalizeRelayValue(value) {
  const num = clampNumber(value);
  if (num === null) return null;
  return num >= 1 ? 1 : 0;
}

function parseTimestamp(value) {
  if (!value) return null;
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : time;
}

function filterRecordsByHours(records, hours) {
  if (records.length === 0) return [];
  const latest = parseTimestamp(records[records.length - 1].reported_at);
  if (latest === null) return records;
  const windowStart = latest - hours * 60 * 60 * 1000;
  return records.filter((item) => {
    const timestamp = parseTimestamp(item.reported_at);
    return timestamp !== null && timestamp >= windowStart;
  });
}

function buildRealtimeSnapshot(currentStatus) {
  const reportedAt = currentStatus?.updated_at;
  if (!reportedAt) return null;

  return {
    reported_at: reportedAt,
    temperature: clampNumber(currentStatus?.temperature),
    humidity: clampNumber(currentStatus?.humidity),
    ds18b20: clampNumber(currentStatus?.ds18b20),
    light: clampNumber(currentStatus?.light),
    co2: clampNumber(currentStatus?.co2),
    nh3: clampNumber(currentStatus?.nh3),
    fan_pwm: clampNumber(currentStatus?.fan_pwm),
    led_pwm1: clampNumber(currentStatus?.led_pwm1),
    led_pwm2: clampNumber(currentStatus?.led_pwm2),
    led_pwm3: clampNumber(currentStatus?.led_pwm3),
    relay1: normalizeRelayValue(currentStatus?.relay1),
    relay2: normalizeRelayValue(currentStatus?.relay2),
    relay3: normalizeRelayValue(currentStatus?.relay3)
  };
}

function buildDemoChartRecords(rangeValue) {
  const option = chartRangeOptions.find((item) => item.value === rangeValue) || chartRangeOptions[2];
  const points = rangeValue === '1h' ? 12 : rangeValue === '6h' ? 24 : rangeValue === '24h' ? 24 : rangeValue === '7d' ? 28 : 30;
  const intervalMs = Math.max(5 * 60 * 1000, Math.round((option.hours * 60 * 60 * 1000) / points));
  const now = Date.now();
  const baseTemp = clampNumber(status.value?.temperature) ?? 28.6;
  const baseOutdoorTemp = clampNumber(status.value?.ds18b20) ?? 23.0;
  const baseHum = clampNumber(status.value?.humidity) ?? 61.5;
  const baseLight = clampNumber(status.value?.light) ?? 420;
  const baseCo2 = clampNumber(status.value?.co2) ?? 780;
  const baseNh3 = clampNumber(status.value?.nh3) ?? 4.2;

  return Array.from({ length: points }, (_, index) => {
    const time = new Date(now - (points - index - 1) * intervalMs).toISOString();
    return {
      reported_at: time,
      temperature: Number((baseTemp + Math.sin(index / 2.5) * 1.8).toFixed(2)),
      ds18b20: Number((baseOutdoorTemp + Math.cos(index / 3.1) * 1.2).toFixed(2)),
      humidity: Number((baseHum + Math.cos(index / 3.2) * 5.6).toFixed(2)),
      light: Math.max(0, Math.round(baseLight + Math.sin(index / 2.1) * 180)),
      co2: Math.max(400, Math.round(baseCo2 + Math.cos(index / 2.8) * 210)),
      nh3: Math.max(0, Number((baseNh3 + Math.sin(index / 3.7) * 1.8).toFixed(1))),
      fan_pwm: Math.max(0, Math.min(100, Math.round(45 + Math.sin(index / 2.7) * 22))),
      led_pwm1: Math.max(0, Math.min(100, Math.round(72 + Math.cos(index / 2.9) * 10))),
      led_pwm2: Math.max(0, Math.min(100, Math.round(56 + Math.sin(index / 3.4) * 12))),
      led_pwm3: Math.max(0, Math.min(100, Math.round(38 + Math.cos(index / 3.8) * 11))),
      relay1: index % 5 > 1 ? 1 : 0,
      relay2: index % 7 > 2 ? 1 : 0,
      relay3: index % 6 > 3 ? 1 : 0
    };
  });
}

function numberOrZero(value) {
  const num = Number(value);
  return Number.isFinite(num) ? num : 0;
}

function toPressureHpa(value) {
  const num = clampNumber(value);
  return num === null ? null : num / 100;
}

function formatMetric(value, decimals = 1) {
  const num = clampNumber(value);
  return num === null ? '--' : num.toFixed(decimals);
}

function formatPressureHpa(value, decimals = 1) {
  const num = toPressureHpa(value);
  return num === null ? '--' : num.toFixed(decimals);
}

function formatReportValue(value, unit = '', decimals = 1) {
  const num = clampNumber(value);
  if (num === null) return '--';
  return `${num.toFixed(decimals)}${unit}`;
}

function formatPressureReportValue(value, unit = ' hPa', decimals = 1) {
  const num = toPressureHpa(value);
  if (num === null) return '--';
  return `${num.toFixed(decimals)}${unit}`;
}

function formatTimestamp(value) {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });
}

function alarmLevelLabel(level) {
  const labels = {
    critical: '严重',
    warning: '预警',
    info: '提示'
  };
  return labels[level] || level || '--';
}

function alarmStatusLabel(statusValue) {
  const labels = {
    unhandled: '未处理',
    handled: '已恢复',
    ignored: '已忽略'
  };
  return labels[statusValue] || statusValue || '--';
}

function alarmLevelTone(level) {
  if (level === 'critical') return 'danger';
  if (level === 'warning') return 'warn';
  return 'info';
}

function alarmStatusTone(statusValue) {
  if (statusValue === 'unhandled') return 'warn';
  if (statusValue === 'handled') return 'ok';
  return 'offline';
}

function alarmMetricLabel(metric) {
  const labels = {
    temperature: '温度',
    humidity: '湿度',
    co2: 'CO2',
    nh3: 'NH3',
    sht31_ok: 'SHT31',
    bh1750_ok: 'BH1750',
    bmp280_ok: 'BMP280',
    ds18b20_ok: 'DS18B20'
  };
  return labels[metric] || metric || '--';
}

function alarmValueText(alarm) {
  if (alarm.value === null || alarm.value === undefined) return '--';
  const unitMap = {
    temperature: '℃',
    humidity: '%',
    co2: 'ppm',
    nh3: 'ppm'
  };
  const unit = unitMap[alarm.metric] || '';
  const threshold = alarm.threshold_value === null || alarm.threshold_value === undefined
    ? ''
    : ` / 阈值 ${alarm.threshold_value}${unit}`;
  return `${alarm.value}${unit}${threshold}`;
}

function openAlarmHandling(alarm) {
  alarmHandlingTarget.value = alarm;
  alarmHandlingNote.value = '';
}

function closeAlarmHandling() {
  alarmHandlingTarget.value = null;
  alarmHandlingNote.value = '';
}

async function submitAlarmHandling(status) {
  if (!alarmHandlingTarget.value) return;
  alarmHandlingLoading.value = true;
  try {
    await handleAlarm(alarmHandlingTarget.value.id, {
      status,
      handled_note: alarmHandlingNote.value || null
    });
    closeAlarmHandling();
    await refresh();
  } catch (error) {
    alert(`操作失败：${error.message || '未知错误'}`);
  } finally {
    alarmHandlingLoading.value = false;
  }
}

async function quickIgnoreAlarm(alarm) {
  alarmHandlingTarget.value = alarm;
  alarmHandlingNote.value = '';
  await submitAlarmHandling('ignored');
}

function formatChartAxisLabel(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--';
  if (chartRange.value === '7d' || chartRange.value === '30d') {
    return `${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function getSeriesStats(records, key) {
  const values = records
    .map((item) => (key === 'pressure_pa' ? toPressureHpa(item[key]) : clampNumber(item[key])))
    .filter((value) => value !== null);
  if (values.length === 0) {
    return { current: '--', max: '--', min: '--', avg: '--', threshold: false };
  }

  const sum = values.reduce((total, value) => total + value, 0);
  return {
    current: values[values.length - 1],
    max: Math.max(...values),
    min: Math.min(...values),
    avg: sum / values.length
  };
}

function hasFieldData(records, fields) {
  return records.some((item) => fields.some((field) => clampNumber(item[field]) !== null));
}

function formatStatValue(value, decimals, unit) {
  const numeric = clampNumber(value);
  if (numeric === null) return '--';
  return `${numeric.toFixed(decimals)}${unit}`;
}

function formatOperationDetail(detail) {
  if (!detail) return '--';
  if (typeof detail === 'string') {
    try {
      const parsed = JSON.parse(detail);
      if (parsed && typeof parsed === 'object') {
        return Object.entries(parsed)
          .map(([key, value]) => `${key}: ${value ?? '--'}`)
          .join(' / ');
      }
      return detail;
    } catch (_error) {
      return detail;
    }
  }

  if (typeof detail === 'object') {
    return Object.entries(detail)
      .map(([key, value]) => `${key}: ${value ?? '--'}`)
      .join(' / ');
  }

  return String(detail);
}

function buildEmptySummary(tone = 'offline') {
  return {
    tone,
    current: '--',
    max: '--',
    min: '--',
    avg: '--',
    threshold: '暂无数据',
    updatedAt: '--'
  };
}

function hasThresholdExceeded(records, key, threshold) {
  return records.some((item) => {
    const value = clampNumber(item[key]);
    return value !== null && value > threshold;
  });
}

function chartCardTone(exceeded) {
  return exceeded ? 'warn' : 'ok';
}

function shouldShowChart(category) {
  return chartCategory.value === 'all' || chartCategory.value === category;
}

function metricTone(value, type) {
  const numeric = clampNumber(value);
  if (numeric === null) return 'offline';

  if (type === 'temperature') {
    if (numeric >= 34) return 'danger';
    if (numeric >= 30 || numeric <= 18) return 'warn';
    return 'ok';
  }

  if (type === 'outdoorTemperature') {
    if (numeric >= 38 || numeric <= -5) return 'danger';
    if (numeric >= 34 || numeric <= 5) return 'warn';
    return 'ok';
  }

  if (type === 'humidity') {
    if (numeric >= 82 || numeric <= 35) return 'danger';
    if (numeric >= 72 || numeric <= 45) return 'warn';
    return 'ok';
  }

  if (type === 'light') {
    if (numeric <= 90) return 'warn';
    return 'ok';
  }

  if (type === 'co2') {
    if (numeric >= 1500) return 'danger';
    if (numeric >= 1000) return 'warn';
    return 'ok';
  }

  if (type === 'nh3') {
    if (numeric >= 35) return 'danger';
    if (numeric >= 18) return 'warn';
    return 'ok';
  }

  return 'ok';
}

function trendDirection(current, previous) {
  const currentNumber = clampNumber(current);
  const previousNumber = clampNumber(previous);
  if (currentNumber === null || previousNumber === null) return 0;
  if (currentNumber > previousNumber) return 1;
  if (currentNumber < previousNumber) return -1;
  return 0;
}

function formatTrend(current, previous, decimals, unit) {
  const currentNumber = clampNumber(current);
  const previousNumber = clampNumber(previous);
  if (currentNumber === null || previousNumber === null) return '较1小时前 --';
  const diff = currentNumber - previousNumber;
  if (diff === 0) return `较1小时前 0${unit}`;
  return `较1小时前 ${diff > 0 ? '+' : ''}${diff.toFixed(decimals)}${unit}`;
}

function buildEnvMetric({ key, label, unit, icon, decimals, type }) {
  const current = status.value?.[key];
  const previousRecord = sortedHistory.value.length > 1 ? sortedHistory.value[sortedHistory.value.length - 2] : null;
  const previous = previousRecord?.[key];
  const tone = metricTone(current, type);
  let trendText = formatTrend(current, previous, decimals, unit);
  let direction = trendDirection(current, previous);

  if (!hasStatusSnapshot.value) {
    trendText = '等待设备上报';
    direction = 0;
  } else if (!hasRealtimeData.value) {
    trendText = `历史快照 ${formatTimestamp(status.value?.updated_at)}`;
    direction = 0;
  }

  return {
    key,
    label,
    unit,
    icon,
    tone,
    value: formatMetric(current, decimals),
    statusLabel: TONE_LABELS[tone],
    trendText,
    trendDirection: direction
  };
}

const envMetricCards = computed(() => [
  buildEnvMetric({ key: 'temperature', label: '鸡舍温度', unit: '℃', icon: Thermometer, decimals: 2, type: 'temperature' }),
  buildEnvMetric({ key: 'humidity', label: '鸡舍湿度', unit: '%', icon: Activity, decimals: 2, type: 'humidity' }),
  buildEnvMetric({ key: 'light', label: '光照强度', unit: 'lux', icon: Lightbulb, decimals: 0, type: 'light' })
]);

const deviceStatusCards = computed(() => [
  {
    label: '风扇',
    value: hasStatusSnapshot.value ? `${numberOrZero(status.value?.fan_pwm)}%` : '--',
    tone: !hasStatusSnapshot.value ? 'offline' : numberOrZero(status.value?.fan_pwm) > 80 ? 'warn' : hasRealtimeData.value ? 'ok' : 'info',
    detail: !hasStatusSnapshot.value ? '等待设备上报' : status.value?.run_mode === 'manual' ? '手动调速' : hasRealtimeData.value ? '自动联动' : '历史快照',
    icon: Fan
  },
  {
    label: 'LED亮度',
    value: hasStatusSnapshot.value
      ? `${Math.round((numberOrZero(status.value?.led_pwm1) + numberOrZero(status.value?.led_pwm2) + numberOrZero(status.value?.led_pwm3)) / 3)}%`
      : '--',
    tone: !hasStatusSnapshot.value ? 'offline' : numberOrZero(status.value?.led_pwm1) > 85 ? 'warn' : hasRealtimeData.value ? 'ok' : 'info',
    detail: !hasStatusSnapshot.value ? '等待设备上报' : hasRealtimeData.value ? '三路平均亮度' : '最后一次亮度快照',
    icon: Lightbulb
  },
  {
    label: '继电器',
    value: hasStatusSnapshot.value ? `${[status.value?.relay1, status.value?.relay2, status.value?.relay3].filter(Boolean).length}/3` : '--',
    tone: hasStatusSnapshot.value ? 'info' : 'offline',
    detail: hasStatusSnapshot.value ? (hasRealtimeData.value ? '外设联动输出' : '最后一次联动快照') : '等待设备上报',
    icon: Zap
  },
  {
    label: '网络状态',
    value: hasRealtimeData.value ? '稳定' : mqttConnected.value ? '待恢复' : '异常',
    tone: hasRealtimeData.value ? 'ok' : mqttConnected.value ? 'warn' : 'offline',
    detail: `设备 ${deviceOnline.value ? '在线' : '离线'} / MQTT ${mqttConnected.value ? '已连' : '未连'}`,
    icon: Wifi
  }
]);

const healthScore = computed(() => {
  if (!hasStatusSnapshot.value) return null;
  let score = 100;
  for (const card of envMetricCards.value) {
    if (card.tone === 'warn') score -= 6;
    if (card.tone === 'danger') score -= 14;
    if (card.tone === 'offline') score -= 18;
  }
  if (!deviceOnline.value) score -= 10;
  if (!mqttConnected.value) score -= 8;
  score -= alarmCount.value * 4;
  return Math.max(52, Math.min(100, score));
});

const healthSummary = computed(() => {
  if (healthScore.value === null) return { label: '等待设备上报', tone: 'offline' };
  if (healthScore.value >= 92) return { label: '环境稳定', tone: 'ok' };
  if (healthScore.value >= 78) return { label: '局部预警', tone: 'warn' };
  return { label: '需要干预', tone: 'danger' };
});

const aiAdvice = computed(() => {
  if (!hasStatusSnapshot.value) {
    return [
      '当前设备尚未上报环境数据，建议先检查供电、通信模组和 MQTT 链路。',
      '确认设备完成首次心跳后，再观察环境趋势和控制联动状态。'
    ];
  }

  if (!hasRealtimeData.value) {
    return [
      `当前仅可查看 ${formatTimestamp(status.value?.updated_at)} 的历史快照，请优先恢复设备在线状态。`,
      '设备恢复在线后，再根据最新温湿度和气体浓度执行调节。'
    ];
  }

  const advice = [];
  const temperature = clampNumber(status.value?.temperature);
  const humidity = clampNumber(status.value?.humidity);
  const co2 = clampNumber(status.value?.co2);
  const nh3 = clampNumber(status.value?.nh3);

  if (temperature !== null && temperature >= 30) {
    advice.push('建议提升风扇转速 10%，并缩短补光持续时间，优先压低热积累。');
  }
  if (humidity !== null && humidity >= 72) {
    advice.push('湿度偏高，建议检查垫料并增加间歇通风，避免夜间结露。');
  }
  if (co2 !== null && co2 >= 1000) {
    advice.push('CO2 已接近阈值，建议启用高风量档并检查进风口通畅度。');
  }
  if (nh3 !== null && nh3 >= 18) {
    advice.push('NH3 偏高，优先处理粪污堆积并提高局部换气。');
  }

  if (advice.length === 0) {
    advice.push('环境参数整体稳定，可维持当前方案，按 30 分钟周期继续巡检。');
    advice.push('推荐在晚间自动模式中将风扇阈值再下调 0.5℃，提前平抑热量堆积。');
  }

  return advice.slice(0, 3);
});

const quickStatus = computed(() => [
  { label: '设备在线', value: deviceOnline.value ? '在线' : '离线', tone: deviceOnline.value ? 'ok' : 'offline', icon: Wifi },
  { label: 'MQTT连接', value: mqttConnected.value ? '已连接' : '未连接', tone: mqttConnected.value ? 'ok' : 'danger', icon: Router },
  { label: '报警数量', value: `${alarmCount.value}`, tone: alarmCount.value ? 'danger' : 'ok', icon: Bell },
  { label: '当前用户', value: currentUserName.value, tone: 'info', icon: UserRound },
  { label: '角色', value: roleLabel.value, tone: 'info', icon: ShieldCheck }
]);

const sensorStatusItems = computed(() => [
  { label: 'SHT31 鸡舍温度', value: `${formatMetric(status.value?.temperature, 2)}℃`, tone: metricTone(status.value?.temperature, 'temperature') },
  { label: 'SHT31 鸡舍湿度', value: `${formatMetric(status.value?.humidity, 2)}%`, tone: metricTone(status.value?.humidity, 'humidity') },
  { label: 'DS18B20 室外温度', value: `${formatMetric(status.value?.ds18b20, 2)}℃`, tone: metricTone(status.value?.ds18b20, 'outdoorTemperature') },
  { label: 'BH1750 光照', value: `${formatMetric(status.value?.light, 0)} lux`, tone: metricTone(status.value?.light, 'light') },
  { label: 'BMP280 大气压', value: `${formatPressureHpa(status.value?.pressure_pa, 1)} hPa`, tone: status.value?.pressure_pa == null ? 'offline' : 'ok' },
  { label: 'CO2', value: `${formatMetric(status.value?.co2, 0)} ppm`, tone: status.value?.co2 == null ? 'offline' : metricTone(status.value?.co2, 'co2') },
  { label: 'NH3', value: `${formatMetric(status.value?.nh3, 1)} ppm`, tone: status.value?.nh3 == null ? 'offline' : metricTone(status.value?.nh3, 'nh3') },
  { label: 'BMP280 状态', value: status.value?.pressure_pa == null ? '等待上报' : '正常', tone: status.value?.pressure_pa == null ? 'offline' : 'ok' }
]);

const actuatorStatusItems = computed(() => [
  { label: 'FAN_PWM · PC9/TIM3_CH4', value: `${numberOrZero(status.value?.fan_pwm)}%`, tone: numberOrZero(status.value?.fan_pwm) > 80 ? 'warn' : 'ok' },
  { label: 'LED_PWM1 · PC6/TIM3_CH1', value: `${numberOrZero(status.value?.led_pwm1)}%`, tone: 'info' },
  { label: 'LED_PWM2 · PC7/TIM3_CH2', value: `${numberOrZero(status.value?.led_pwm2)}%`, tone: 'info' },
  { label: 'LED_PWM3 · PC8/TIM3_CH3', value: `${numberOrZero(status.value?.led_pwm3)}%`, tone: 'info' },
  { label: 'RELAY1 · PE7', value: status.value?.relay1 ? '开启' : '关闭', tone: status.value?.relay1 ? 'ok' : 'offline' },
  { label: 'RELAY2 · PE8', value: status.value?.relay2 ? '开启' : '关闭', tone: status.value?.relay2 ? 'ok' : 'offline' },
  { label: 'RELAY3 · PE9', value: status.value?.relay3 ? '开启' : '关闭', tone: status.value?.relay3 ? 'ok' : 'offline' }
]);

const systemStatusItems = computed(() => [
  { label: 'STM32', value: hasStatusSnapshot.value ? (deviceOnline.value ? '在线' : '离线') : '--', tone: hasStatusSnapshot.value ? (deviceOnline.value ? 'ok' : 'offline') : 'offline', icon: Cpu },
  { label: 'ESP32-S3', value: hasStatusSnapshot.value ? (deviceOnline.value ? '在线' : '离线') : '--', tone: hasStatusSnapshot.value ? (deviceOnline.value ? 'ok' : 'offline') : 'offline', icon: Wifi },
  { label: 'USART3', value: hasStatusSnapshot.value ? '已接收' : '--', tone: hasStatusSnapshot.value ? 'ok' : 'offline', icon: Router },
  { label: 'MQTT', value: mqttConnected.value ? '已连接' : '未连接', tone: mqttConnected.value ? 'ok' : 'danger', icon: Router },
  buildTfCard(status.value, { icon: HardDrive }),
  { label: '最后更新时间', value: formatTimestamp(status.value?.updated_at), tone: hasStatusSnapshot.value ? 'info' : 'offline', icon: Database }
]);

const dashboardExtraMetrics = computed(() => [
  { label: '室外温度', value: `${formatMetric(status.value?.ds18b20, 2)}℃`, tone: metricTone(status.value?.ds18b20, 'outdoorTemperature') },
  { label: '大气压', value: `${formatPressureHpa(status.value?.pressure_pa, 1)} hPa`, tone: status.value?.pressure_pa == null ? 'info' : 'ok' },
  { label: 'CO2', value: `${formatMetric(status.value?.co2, 0)} ppm`, tone: status.value?.co2 == null ? 'info' : metricTone(status.value?.co2, 'co2') },
  { label: 'NH3', value: `${formatMetric(status.value?.nh3, 1)} ppm`, tone: status.value?.nh3 == null ? 'info' : metricTone(status.value?.nh3, 'nh3') },
  { label: '报警数量', value: `${alarmCount.value}`, tone: alarmCount.value ? 'danger' : 'ok' }
]);

const dashboardHeroBadges = computed(() => buildDashboardHeroBadges({
  activePresetDisplayName: activePresetDisplayName.value,
  deviceRunMode: deviceRunMode.value,
  deviceRunModeLabel: deviceRunModeLabel.value,
  hasRealtimeData: hasRealtimeData.value,
  mqttConnected: mqttConnected.value,
  tfCard: buildTfCard(status.value)
}));

const overviewMetricCards = computed(() => buildOverviewMetricCards({
  alarmCount: alarmCount.value,
  formatMetric,
  formatPressureHpa,
  hasRealtimeData: hasRealtimeData.value,
  hasStatusSnapshot: hasStatusSnapshot.value,
  metricTone,
  status: status.value
}));

const dashboardRunStatusItems = computed(() => [
  { label: '运行模式', value: deviceRunModeLabel.value, tone: deviceRunMode.value === 'preset' ? 'ok' : 'info', icon: SlidersHorizontal },
  { label: '预设方案', value: activePresetDisplayName.value, tone: deviceRunMode.value === 'preset' ? 'ok' : 'info', icon: Settings },
  buildTfCard(status.value, { icon: HardDrive }),
  { label: '最近更新', value: formatTimestamp(status.value?.updated_at), tone: hasStatusSnapshot.value ? 'info' : 'offline', icon: Database }
]);

const dashboardActuatorDetails = computed(() => [
  { label: 'LED1', value: `${numberOrZero(status.value?.led_pwm1)}%`, tone: 'info' },
  { label: 'LED2', value: `${numberOrZero(status.value?.led_pwm2)}%`, tone: 'info' },
  { label: 'LED3', value: `${numberOrZero(status.value?.led_pwm3)}%`, tone: 'info' },
  { label: 'R1', value: status.value?.relay1 ? '导通' : '断开', tone: status.value?.relay1 ? 'ok' : 'offline' },
  { label: 'R2', value: status.value?.relay2 ? '导通' : '断开', tone: status.value?.relay2 ? 'ok' : 'offline' },
  { label: 'R3', value: status.value?.relay3 ? '导通' : '断开', tone: status.value?.relay3 ? 'ok' : 'offline' }
]);

const recentAlerts = computed(() => {
  if (alarms.value.length === 0) {
    return [
      {
        id: 'fallback-alert',
        level: hasRealtimeData.value ? '提示' : '离线提示',
        message: hasRealtimeData.value ? '当前没有未处理报警，系统维持稳定运行。' : '当前没有同步到该设备的报警记录，请先恢复设备在线或等待后端入库。',
        time: formatTimestamp(status.value?.updated_at),
        tone: hasRealtimeData.value ? 'ok' : 'offline'
      }
    ];
  }

  return alarms.value.slice(0, 4).map((alarm) => ({
    id: alarm.id,
    level: alarm.level || '报警',
    message: alarm.message,
    time: formatTimestamp(alarm.occurred_at),
    tone: alarm.level === 'critical' ? 'danger' : 'warn'
  }));
});

const runLogs = computed(() => {
  const logs = [];
  const latestReportedAt = formatTimestamp(status.value?.updated_at);
  logs.push({
    id: 'log-sync',
    title: '环境数据完成上报',
    detail: latestReportedAt === '--'
      ? `设备 ${activeDeviceId.value} 当前没有可用遥测上报。`
      : `设备 ${activeDeviceId.value} 于 ${latestReportedAt} 同步一次遥测数据。`,
    tone: latestReportedAt === '--' ? 'offline' : 'ok'
  });
  logs.push({
    id: 'log-mqtt',
    title: mqttConnected.value ? 'MQTT 通道稳定' : 'MQTT 通道异常',
    detail: mqttConnected.value ? '消息链路保持在线，指令下发正常。' : '云端消息链路中断，请检查网络与 Broker。 ',
    tone: mqttConnected.value ? 'ok' : 'danger'
  });
  if (!hasRealtimeData.value && hasStatusSnapshot.value) {
    logs.push({
      id: 'log-history',
      title: '当前展示历史快照',
      detail: `设备当前离线，首页指标基于 ${latestReportedAt} 的最后一次上报。`,
      tone: 'warn'
    });
  }
  logs.push({
    id: 'log-ventilation',
    title: '通风策略已评估',
    detail: hasStatusSnapshot.value
      ? `当前风扇输出 ${numberOrZero(status.value?.fan_pwm)}%，运行模式为 ${status.value?.run_mode || 'auto'}。`
      : '等待设备上传执行状态。',
    tone: !hasStatusSnapshot.value ? 'offline' : numberOrZero(status.value?.fan_pwm) > 80 ? 'warn' : 'info'
  });
  if (lastCommand.value?.cmd_id) {
    logs.unshift({
      id: 'log-command',
      title: '最近控制指令',
      detail: `已下发控制命令 ${lastCommand.value.cmd_id}。`,
      tone: 'info'
    });
  }
  return logs.slice(0, 4);
});

const loopFlowSteps = computed(() => [
  {
    name: '传感采集',
    detail: status.value?.updated_at ? `温度 ${formatMetric(status.value?.temperature, 1)}℃ / 湿度 ${formatMetric(status.value?.humidity, 1)}%` : '等待设备上报',
    tone: status.value?.updated_at ? 'ok' : 'offline'
  },
  { name: '边缘判断', detail: healthSummary.value.label, tone: status.value?.updated_at ? healthSummary.value.tone : 'offline' },
  {
    name: '执行控制',
    detail: status.value?.updated_at ? `风扇 ${numberOrZero(status.value?.fan_pwm)}% / LED ${numberOrZero(status.value?.led_pwm1)}%` : '暂无执行状态',
    tone: !status.value?.updated_at ? 'offline' : status.value?.run_mode === 'manual' ? 'warn' : 'ok'
  },
  { name: '云端同步', detail: mqttConnected.value ? 'MQTT + 数据库已同步' : '等待重新连接', tone: mqttConnected.value ? 'ok' : 'danger' }
]);

const dashboardNotice = computed(() => {
  if (hasRealtimeData.value) {
    return {
      tone: 'ok',
      title: '设备在线，实时数据正常',
      description: `当前展示 ${activeDeviceId.value} 的实时采集结果，最近更新时间 ${formatTimestamp(status.value?.updated_at)}。`
    };
  }

  if (hasStatusSnapshot.value) {
    return {
      tone: 'warn',
      title: '设备当前离线，页面展示历史快照',
      description: `当前设备没有新的实时上报，页面指标基于 ${formatTimestamp(status.value?.updated_at)} 的最后一次有效数据。`
    };
  }

  return {
    tone: 'offline',
    title: '暂无设备数据',
    description: '设备未连接或尚未完成首次上报，请检查 STM32、ESP32-S3、MQTT 和服务器链路。'
  };
});

function syncManualState() {
  syncManualControlFromStatus(status.value);
}

function getChartLabels(records) {
  return records.map((item) => formatChartAxisLabel(item.reported_at));
}

function getChartValues(records, key) {
  return records.map((item) => {
    const value = key === 'pressure_pa' ? toPressureHpa(item[key]) : clampNumber(item[key]);
    return value === null ? null : Number(value.toFixed(2));
  });
}

function createDataZoom(records) {
  if (records.length <= 20) return [];
  return [
    { type: 'inside', zoomLock: false, filterMode: 'none' },
    {
      type: 'slider',
      height: 16,
      bottom: 4,
      borderColor: '#d7e2de',
      backgroundColor: '#eff5f3',
      fillerColor: 'rgba(31, 125, 79, 0.12)',
      handleStyle: { color: '#1f7d4f' }
    }
  ];
}

function buildTooltip(params, formatters = {}) {
  if (!params?.length) return '';
  const header = `<div style="margin-bottom:6px;font-weight:700;">${params[0].axisValueLabel}</div>`;
  const rows = params.map((item) => {
    const formatter = formatters[item.seriesName];
    const value = typeof formatter === 'function' ? formatter(item.value) : `${item.value ?? '--'}`;
    return `<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;min-width:180px;">
      <span style="display:inline-flex;align-items:center;gap:8px;color:#4c6674;">
        <span style="width:8px;height:8px;border-radius:999px;background:${item.color};display:inline-block;"></span>${item.seriesName}
      </span>
      <strong style="color:#183241;">${value}</strong>
    </div>`;
  }).join('');
  return `${header}${rows}`;
}

function baseChartOption(records) {
  return {
    animation: true,
    color: Object.values(CHART_COLORS),
    legend: {
      top: 0,
      left: 0,
      icon: 'roundRect',
      itemWidth: 12,
      itemHeight: 8,
      textStyle: { color: '#5c7481', fontSize: 12, fontWeight: 700 }
    },
    grid: { left: 48, right: 24, top: 52, bottom: records.length > 20 ? 52 : 26 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(255,255,255,0.96)',
      borderColor: '#dbe6e2',
      borderWidth: 1,
      textStyle: { color: '#183241' },
      extraCssText: 'box-shadow: 0 14px 32px rgba(29, 46, 56, 0.12); border-radius: 12px;'
    },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: getChartLabels(records),
      axisLine: { lineStyle: { color: '#cddad5' } },
      axisLabel: { color: '#7a909a', hideOverlap: true },
      axisTick: { show: false }
    },
    dataZoom: createDataZoom(records)
  };
}

function createDashboardChartOption(records) {
  return {
    ...baseChartOption(records),
    tooltip: {
      ...baseChartOption(records).tooltip,
      formatter: (params) => buildTooltip(params, {
        鸡舍温度: (value) => `${Number(value).toFixed(1)}℃`,
        室外温度: (value) => `${Number(value).toFixed(1)}℃`,
        湿度: (value) => `${Number(value).toFixed(1)}%`
      })
    },
    grid: { left: 46, right: 48, top: 48, bottom: 28 },
    yAxis: [
      {
        type: 'value',
        name: '℃',
        min: (value) => Math.floor((value.min - 2) * 10) / 10,
        max: (value) => Math.ceil((value.max + 2) * 10) / 10,
        splitLine: { lineStyle: { color: '#e5ece8' } },
        axisLabel: { color: '#7a909a' }
      },
      {
        type: 'value',
        name: '%',
        min: (value) => Math.max(0, Math.floor(value.min - 6)),
        max: (value) => Math.min(100, Math.ceil(value.max + 6)),
        splitLine: { show: false },
        axisLabel: { color: '#7a909a' }
      }
    ],
    series: [
      {
        name: '鸡舍温度',
        type: 'line',
        yAxisIndex: 0,
        smooth: true,
        symbol: 'none',
        data: getChartValues(records, 'temperature'),
        lineStyle: { width: 2, color: CHART_COLORS.temperature },
        areaStyle: { color: 'rgba(222, 106, 50, 0.10)' }
      },
      {
        name: '室外温度',
        type: 'line',
        yAxisIndex: 0,
        smooth: true,
        symbol: 'none',
        data: getChartValues(records, 'ds18b20'),
        lineStyle: { width: 2, color: CHART_COLORS.ds18b20 },
        areaStyle: { color: 'rgba(111, 91, 216, 0.06)' }
      },
      {
        name: '湿度',
        type: 'line',
        yAxisIndex: 1,
        smooth: true,
        symbol: 'none',
        data: getChartValues(records, 'humidity'),
        lineStyle: { width: 2, color: CHART_COLORS.humidity },
        areaStyle: { color: 'rgba(47, 123, 220, 0.08)' }
      }
    ]
  };
}

function createSingleFieldChartOption(records, fieldKey) {
  const meta = CHART_FIELD_META[fieldKey];
  if (!meta) return baseChartOption(records);
  const isRelay = fieldKey.startsWith('relay');
  const colorKey = isRelay ? fieldKey : (fieldKey === 'fan_pwm' ? 'fan' : fieldKey === 'led_pwm1' ? 'led1' : fieldKey === 'led_pwm2' ? 'led2' : fieldKey === 'led_pwm3' ? 'led3' : fieldKey === 'ds18b20' ? 'ds18b20' : fieldKey);
  const seriesName = meta.label;
  const color = CHART_COLORS[colorKey] || '#7a909a';

  const option = {
    ...baseChartOption(records),
    tooltip: {
      ...baseChartOption(records).tooltip,
      formatter: (params) => {
        const formatters = {};
        formatters[seriesName] = isRelay
          ? (value) => value ? '开启' : '关闭'
          : (value) => `${Number(value).toFixed(meta.decimals)} ${meta.unit}`;
        return buildTooltip(params, formatters);
      }
    },
    yAxis: isRelay
      ? {
          type: 'value',
          min: 0,
          max: 1,
          interval: 1,
          axisLabel: { color: '#7a909a', formatter: (value) => (value === 1 ? '开启' : '关闭') },
          splitLine: { lineStyle: { color: '#e5ece8' } }
        }
      : {
          type: 'value',
          name: meta.unit,
          min: fieldKey === 'light' ? 0 : undefined,
          max: (['fan_pwm', 'led_pwm1', 'led_pwm2', 'led_pwm3'].includes(fieldKey)) ? 100 : undefined,
          splitLine: { lineStyle: { color: '#e5ece8' } },
          axisLabel: { color: '#7a909a' }
        },
    series: [
      {
        name: seriesName,
        type: 'line',
        yAxisIndex: 0,
        smooth: !isRelay,
        step: isRelay ? 'end' : undefined,
        symbol: 'none',
        data: getChartValues(records, fieldKey),
        lineStyle: { width: 2.5, color }
      }
    ]
  };

  // Add threshold markLines
  if (fieldKey === 'temperature') {
    option.series[0].markLine = {
      symbol: 'none', label: { color: color },
      lineStyle: { color: color.replace(')', ', 0.42)').replace('rgb', 'rgba'), type: 'dashed' },
      data: [{ yAxis: 24, name: '温度下限' }, { yAxis: 30, name: '温度上限' }]
    };
  } else if (fieldKey === 'humidity') {
    option.series[0].markLine = {
      symbol: 'none', label: { color: color },
      lineStyle: { color: color.replace(')', ', 0.42)').replace('rgb', 'rgba'), type: 'dashed' },
      data: [{ yAxis: 50, name: '湿度下限' }, { yAxis: 70, name: '湿度上限' }]
    };
  } else if (fieldKey === 'co2') {
    option.series[0].markLine = {
      symbol: 'none', label: { color: color },
      lineStyle: { color: color.replace(')', ', 0.42)').replace('rgb', 'rgba'), type: 'dashed' },
      data: [{ yAxis: 1000, name: 'CO2阈值' }]
    };
  } else if (fieldKey === 'nh3') {
    option.series[0].markLine = {
      symbol: 'none', label: { color: color },
      lineStyle: { color: color.replace(')', ', 0.42)').replace('rgb', 'rgba'), type: 'dashed' },
      data: [{ yAxis: 10, name: 'NH3阈值' }]
    };
  } else if (fieldKey === 'light') {
    option.series[0].markArea = {
      itemStyle: { color: 'rgba(213, 166, 43, 0.08)' },
      data: [[{ yAxis: 200 }, { yAxis: 650 }]]
    };
    option.series[0].markLine = {
      symbol: 'none', label: { color: '#b48109' },
      lineStyle: { color: 'rgba(180, 129, 9, 0.42)', type: 'dashed' },
      data: [{ yAxis: 650, name: '目标上限' }]
    };
  }

  return option;
}

function createReportEnvironmentOption(report) {
  const records = report?.trend || [];
  return {
    ...baseChartOption(records),
    tooltip: {
      ...baseChartOption(records).tooltip,
      formatter: (params) => buildTooltip(params, {
        温度: (value) => `${Number(value).toFixed(1)}℃`,
        湿度: (value) => `${Number(value).toFixed(1)}%RH`,
        光照: (value) => `${Number(value).toFixed(0)} lux`
      })
    },
    grid: { left: 48, right: 56, top: 52, bottom: 28 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: records.map((item) => item.label),
      axisLine: { lineStyle: { color: '#cddad5' } },
      axisLabel: { color: '#7a909a', hideOverlap: true },
      axisTick: { show: false }
    },
    yAxis: [
      { type: 'value', name: '℃ / %', splitLine: { lineStyle: { color: '#e5ece8' } }, axisLabel: { color: '#7a909a' } },
      { type: 'value', name: 'lux', splitLine: { show: false }, axisLabel: { color: '#7a909a' } }
    ],
    dataZoom: [],
    series: [
      { name: '温度', type: 'line', smooth: true, symbol: 'none', data: records.map((item) => item.temperature), lineStyle: { width: 2.4, color: '#de6a32' } },
      { name: '湿度', type: 'line', smooth: true, symbol: 'none', data: records.map((item) => item.humidity), lineStyle: { width: 2.4, color: '#2f7bdc' } },
      { name: '光照', type: 'line', yAxisIndex: 1, smooth: true, symbol: 'none', data: records.map((item) => item.light), lineStyle: { width: 2.2, color: '#b48109' } }
    ]
  };
}

function createReportActuatorOption(report) {
  const records = report?.trend || [];
  return {
    ...baseChartOption(records),
    tooltip: {
      ...baseChartOption(records).tooltip,
      formatter: (params) => buildTooltip(params, {
        风扇: (value) => `${Number(value).toFixed(0)}%`,
        LED平均: (value) => `${Number(value).toFixed(0)}%`,
        继电器数量: (value) => `${Number(value)} 路`
      })
    },
    grid: { left: 48, right: 56, top: 52, bottom: 28 },
    xAxis: {
      type: 'category',
      boundaryGap: false,
      data: records.map((item) => item.label),
      axisLine: { lineStyle: { color: '#cddad5' } },
      axisLabel: { color: '#7a909a', hideOverlap: true },
      axisTick: { show: false }
    },
    yAxis: [
      { type: 'value', name: '%', min: 0, max: 100, splitLine: { lineStyle: { color: '#e5ece8' } }, axisLabel: { color: '#7a909a' } },
      { type: 'value', name: '路', min: 0, max: 3, interval: 1, splitLine: { show: false }, axisLabel: { color: '#7a909a' } }
    ],
    dataZoom: [],
    series: [
      { name: '风扇', type: 'line', smooth: true, symbol: 'none', data: records.map((item) => item.fan_pwm), lineStyle: { width: 2.4, color: '#26936a' } },
      { name: 'LED平均', type: 'line', smooth: true, symbol: 'none', data: records.map((item) => item.led_avg), lineStyle: { width: 2.4, color: '#d5a62b' } },
      { name: '继电器数量', type: 'bar', yAxisIndex: 1, data: records.map((item) => item.relay_on_count), itemStyle: { color: 'rgba(47, 109, 168, 0.42)', borderRadius: [4, 4, 0, 0] } }
    ]
  };
}

function createReportAlarmOption(report) {
  const rows = reportAlarmMetricRows.value;
  return {
    color: ['#de6a32', '#2f6da8', '#1f7d4f', '#b48109', '#c2472d'],
    tooltip: { trigger: 'item' },
    legend: { bottom: 0, textStyle: { color: '#5c7481', fontWeight: 700 } },
    series: [
      {
        name: '报警分类',
        type: 'pie',
        radius: ['48%', '72%'],
        center: ['50%', '44%'],
        avoidLabelOverlap: true,
        label: { color: '#48616d', formatter: '{b} {c}' },
        data: rows.length ? rows.map((item) => ({ name: item.label, value: item.value })) : [{ name: '无报警', value: 1, itemStyle: { color: '#d9e5df' } }]
      }
    ]
  };
}

function disposeChartInstance(key) {
  const instance = chartInstances.get(key);
  if (instance) {
    instance.dispose();
    chartInstances.delete(key);
  }
}

function renderChartInstance(key, element, option) {
  if (!element || !option) {
    disposeChartInstance(key);
    return;
  }

  let instance = chartInstances.get(key);
  if (!instance) {
    instance = echarts.init(element);
    chartInstances.set(key, instance);
  }

  instance.setOption(option, true);
  instance.resize();
}

function disposeAllCharts() {
  Array.from(chartInstances.keys()).forEach(disposeChartInstance);
}

function renderCharts() {
  const records = filteredChartRecords.value;
  const dashboardRecords = filteredHistoryChartRecords.value;

  disposeChartInstance('dashboard');

  if (route.value === '/reports') {
    CHART_FIELDS_ORDER.forEach(field => disposeChartInstance(field));
    renderReportCharts();
    return;
  }

  ['report-env', 'report-actuator', 'report-alarm'].forEach(disposeChartInstance);

  if (route.value !== '/charts') {
    CHART_FIELDS_ORDER.forEach(field => disposeChartInstance(field));
    return;
  }

  // 13 single-field charts
  const CHART_CONFIG = [
    { key: 'temperature', el: tempChartEl, hasData: temperatureChartHasData },
    { key: 'ds18b20', el: outdoorTempChartEl, hasData: outdoorTempChartHasData },
    { key: 'humidity', el: humidityChartEl, hasData: humidityChartHasData },
    { key: 'light', el: lightChartEl, hasData: lightChartHasData },
    { key: 'pressure_pa', el: pressureChartEl, hasData: pressureChartHasData },
    { key: 'co2', el: co2ChartEl, hasData: co2ChartHasData },
    { key: 'nh3', el: nh3ChartEl, hasData: nh3ChartHasData },
    { key: 'fan_pwm', el: fanChartEl, hasData: fanChartHasData },
    { key: 'led_pwm1', el: led1ChartEl, hasData: led1ChartHasData },
    { key: 'led_pwm2', el: led2ChartEl, hasData: led2ChartHasData },
    { key: 'led_pwm3', el: led3ChartEl, hasData: led3ChartHasData },
    { key: 'relay1', el: relay1ChartEl, hasData: relay1ChartHasData },
    { key: 'relay2', el: relay2ChartEl, hasData: relay2ChartHasData },
    { key: 'relay3', el: relay3ChartEl, hasData: relay3ChartHasData }
  ];

  CHART_CONFIG.forEach(({ key, el, hasData }) => {
    if (shouldShowChart(CHART_FIELD_META[key].category) && hasData.value) {
      renderChartInstance(key, el.value, createSingleFieldChartOption(records, key));
    } else {
      disposeChartInstance(key);
    }
  });
}

function renderReportCharts() {
  if (route.value !== '/reports' || !dailyReport.value || !reportHasData.value) {
    ['report-env', 'report-actuator', 'report-alarm'].forEach(disposeChartInstance);
    return;
  }
  renderChartInstance('report-env', reportEnvChartEl.value, createReportEnvironmentOption(dailyReport.value));
  renderChartInstance('report-actuator', reportActuatorChartEl.value, createReportActuatorOption(dailyReport.value));
  renderChartInstance('report-alarm', reportAlarmChartEl.value, createReportAlarmOption(dailyReport.value));
}

function exportChartData() {
  const records = filteredChartRecords.value;
  if (!records.length || !hasVisibleChartData.value) return;

  const fieldMap = {
    all: ['temperature', 'ds18b20', 'humidity', 'light', 'pressure_pa', 'co2', 'nh3', 'fan_pwm', 'led_pwm1', 'led_pwm2', 'led_pwm3', 'relay1', 'relay2', 'relay3'],
    temperature: ['temperature', 'ds18b20'],
    humidity: ['humidity'],
    light: ['light'],
    air: ['pressure_pa', 'co2', 'nh3'],
    actuator: ['fan_pwm', 'led_pwm1', 'led_pwm2', 'led_pwm3'],
    relay: ['relay1', 'relay2', 'relay3']
  };
  const fields = fieldMap[chartCategory.value] || fieldMap.all;
  const header = ['reported_at', ...fields];
  const rows = records.map((item) => header.map((field) => item[field] ?? ''));
  const csv = [header.join(','), ...rows.map((row) => row.join(','))].join('\n');
  const blob = new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `environment-curves-${chartRange.value}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function canAccessRoute(path) {
  const normalizedPath = normalizeAppPath(path);
  if (AUTH_ROUTES.has(normalizedPath)) return true;
  if (!currentRole.value) return false;
  if (currentRole.value === 'admin') {
    return normalizedPath.startsWith('/admin/');
  }
  if (currentRole.value === 'user') {
    if (normalizedPath.startsWith('/admin/')) return false;
    const permissionKey = ROUTE_PERMISSION_MAP[normalizedPath];
    return permissionKey ? currentUserPermissions.value[permissionKey] !== false : userNavItems.some((item) => item.path === normalizedPath);
  }
  return false;
}

async function updateUserPermission(member, key, enabled) {
  if (!member?.id) return;
  const nextPayload = {
    ...DEFAULT_USER_PERMISSIONS,
    ...(userPermissions.value[member.username] || {}),
    [key]: enabled
  };

  await updateAdminUserPermissions(member.id, nextPayload);
  await refresh();
}

async function updateManagedUserStatus(member, statusValue) {
  if (!member?.id) return;
  await updateAdminUserStatus(member.id, statusValue);
  await refresh();
}

async function removeManagedUser(member) {
  if (!member?.id) return;
  await deleteAdminUser(member.id);
  await refresh();
}

async function resetManagedUserPassword(member) {
  if (!member?.id) return;
  const result = await resetAdminUserPassword(member.id);
  appendOperationLog('重置密码', `用户 ${member.username} 的密码已重置为 ${result.reset_password}。`, 'warn');
  await refresh();
}

async function saveInviteCode() {
  const trimmed = String(systemSettings.value.inviteCode || '').trim();
  if (!trimmed) return;
  await updateAdminSystemSettings({
    ...systemSettings.value,
    inviteCode: trimmed,
    demoModeEnabled: demoMode.value
  });
  await refresh();
}

async function saveSystemSettings() {
  await updateAdminSystemSettings({
    ...systemSettings.value,
    demoModeEnabled: demoMode.value
  });
  await refresh();
}

function getDeviceAuthorizedUserIds(device) {
  if (Array.isArray(device?.authorized_user_ids)) {
    return device.authorized_user_ids;
  }
  if (Array.isArray(device?.bound_user_ids)) {
    return device.bound_user_ids;
  }
  return [];
}

function getAuthorizedUserNames(device) {
  const authorizedIds = getDeviceAuthorizedUserIds(device);
  return authorizedIds
    .map((userId) => normalUsers.value.find((member) => Number(member.id) === Number(userId)))
    .filter(Boolean);
}

function getAvailableAuthorizationUsers(device) {
  const authorizedIds = new Set(getDeviceAuthorizedUserIds(device).map((id) => Number(id)));
  return normalUsers.value.filter((member) => !authorizedIds.has(Number(member.id)));
}

async function addDeviceAuthorizedUser(deviceId) {
  if (!deviceId) return;
  const userId = Number(deviceAuthorizedUserDrafts.value[deviceId]);
  if (!Number.isInteger(userId) || userId <= 0) return;
  await addAdminDeviceAuthorizedUser(deviceId, userId);
  deviceAuthorizedUserDrafts.value[deviceId] = '';
  await refresh();
  if (selectedAdminDeviceId.value === deviceId) {
    await loadAdminDeviceDetail(deviceId);
  }
}

async function removeDeviceAuthorizedUser(deviceId, userId) {
  if (!deviceId || !Number.isInteger(Number(userId))) return;
  await removeAdminDeviceAuthorizedUser(deviceId, Number(userId));
  await refresh();
  if (selectedAdminDeviceId.value === deviceId) {
    await loadAdminDeviceDetail(deviceId);
  }
}

function resetAiModelForm() {
  aiModelForm.value = {
    id: null,
    provider: 'OpenAI-Compatible',
    displayName: '',
    baseUrl: '',
    apiKey: '',
    modelName: '',
    maxTokens: 1024,
    temperature: 0.7,
    inputTokenPrice: 0,
    outputTokenPrice: 0,
    enabled: true,
    remark: ''
  };
  aiModelMessage.value = '';
}

function editAiModel(model) {
  aiModelForm.value = {
    id: model.id,
    provider: model.provider || 'OpenAI-Compatible',
    displayName: model.displayName || '',
    baseUrl: model.baseUrl || '',
    apiKey: '',
    modelName: model.modelName || '',
    maxTokens: model.maxTokens || 1024,
    temperature: model.temperature ?? 0.7,
    inputTokenPrice: model.inputTokenPrice || 0,
    outputTokenPrice: model.outputTokenPrice || 0,
    enabled: model.enabled !== false,
    remark: model.remark || ''
  };
  aiModelMessage.value = '正在编辑模型，API Key 留空则保持原值。';
}

async function saveAiModel() {
  const payload = { ...aiModelForm.value };
  if (!payload.displayName || !payload.baseUrl || !payload.modelName) {
    aiModelMessage.value = '请填写显示名称、Base URL 和模型名称。';
    return;
  }
  if (payload.id) {
    await updateAdminAiModel(payload.id, payload);
    aiModelMessage.value = 'AI 模型已更新。';
  } else {
    await createAdminAiModel(payload);
    aiModelMessage.value = 'AI 模型已添加。';
  }
  resetAiModelForm();
  await refresh();
}

async function removeAiModel(model) {
  if (!model?.id) return;
  await deleteAdminAiModel(model.id);
  await refresh();
}

async function testAiModel(model) {
  if (!model?.id) return;
  const result = await testAdminAiModel(model.id);
  aiModelMessage.value = result.message || (result.success ? '模型配置可用。' : '模型配置不可用。');
}

function resetAiAssistantForm() {
  aiAssistantForm.value = {
    id: null,
    assistantName: '',
    modelId: aiModels.value[0]?.id || '',
    assistantType: AI_ASSISTANT_TYPES[0],
    systemPrompt: '',
    canReadDeviceData: true,
    canReadAlarmData: true,
    canReadHistoryData: true,
    canControlDevice: false,
    enabled: true
  };
  aiAssistantMessage.value = '';
}

function editAiAssistant(assistant) {
  aiAssistantForm.value = {
    id: assistant.id,
    assistantName: assistant.assistantName || '',
    modelId: assistant.modelId || '',
    assistantType: assistant.assistantType || AI_ASSISTANT_TYPES[0],
    systemPrompt: assistant.systemPrompt || '',
    canReadDeviceData: assistant.canReadDeviceData !== false,
    canReadAlarmData: assistant.canReadAlarmData !== false,
    canReadHistoryData: assistant.canReadHistoryData !== false,
    canControlDevice: false,
    enabled: assistant.enabled !== false
  };
  aiAssistantMessage.value = '正在编辑 AI 助手。';
}

async function saveAiAssistant() {
  const payload = { ...aiAssistantForm.value, canControlDevice: false };
  if (!payload.assistantName || !payload.modelId) {
    aiAssistantMessage.value = '请填写助手名称并选择绑定模型。';
    return;
  }
  if (payload.id) {
    await updateAdminAiAssistant(payload.id, payload);
    aiAssistantMessage.value = 'AI 助手已更新。';
  } else {
    await createAdminAiAssistant(payload);
    aiAssistantMessage.value = 'AI 助手已创建。';
  }
  resetAiAssistantForm();
  await refresh();
}

async function removeAiAssistant(assistant) {
  if (!assistant?.id) return;
  await deleteAdminAiAssistant(assistant.id);
  await refresh();
}

function resetAiAssignmentForm() {
  aiAssignmentForm.value = {
    id: null,
    userId: normalUsers.value[0]?.id || '',
    assistantId: aiAssistants.value[0]?.id || '',
    enabled: true,
    dailyLimit: 20,
    monthlyLimit: 300,
    allowDeviceContext: true
  };
  aiAssignmentMessage.value = '';
}

function editAiAssignment(assignment) {
  aiAssignmentForm.value = {
    id: assignment.id,
    userId: assignment.userId || '',
    assistantId: assignment.assistantId || '',
    enabled: assignment.enabled !== false,
    dailyLimit: assignment.dailyLimit || 20,
    monthlyLimit: assignment.monthlyLimit || 300,
    allowDeviceContext: assignment.allowDeviceContext !== false
  };
  aiAssignmentMessage.value = '正在编辑 AI 分配。';
}

async function saveAiAssignment() {
  const payload = { ...aiAssignmentForm.value };
  if (!payload.userId || !payload.assistantId) {
    aiAssignmentMessage.value = '请选择用户和 AI 助手。';
    return;
  }
  if (payload.id) {
    await updateAdminAiAssignment(payload.id, payload);
    aiAssignmentMessage.value = 'AI 分配已更新。';
  } else {
    await createAdminAiAssignment(payload);
    aiAssignmentMessage.value = 'AI 助手已分配给用户。';
  }
  resetAiAssignmentForm();
  await refresh();
}

async function removeAiAssignment(assignment) {
  if (!assignment?.id) return;
  await deleteAdminAiAssignment(assignment.id);
  await refresh();
}

function clearAiChat() {
  aiChatMessages.value = [];
  aiChatError.value = '';
}

function askQuickAiQuestion(question) {
  aiChatInput.value = question;
  sendUserAiMessage();
}

async function loadUserAiData() {
  if (!isLoggedIn.value || currentRole.value !== 'user') return;
  const [assistantsPayload, chatLogsPayload] = await Promise.all([
    getMyAiAssistants(),
    getMyAiChatLogs()
  ]);
  myAiAssistants.value = Array.isArray(assistantsPayload) ? assistantsPayload : [];
  myAiChatLogs.value = Array.isArray(chatLogsPayload) ? chatLogsPayload : [];
  if (!selectedAiAssistantId.value && myAiAssistants.value.length) {
    selectedAiAssistantId.value = String(myAiAssistants.value[0].assistantId);
  }
}

async function sendUserAiMessage() {
  const message = aiChatInput.value.trim();
  const assistantId = Number(selectedAiAssistantId.value);
  if (!message || !assistantId) return;
  aiChatError.value = '';
  aiChatMessages.value.push({ role: 'user', content: message, time: Date.now() });
  aiChatInput.value = '';
  aiChatLoading.value = true;
  try {
    const result = await sendAiChat({ assistantId, message });
    aiChatMessages.value.push({
      role: 'assistant',
      content: result.answer,
      time: Date.now(),
	      tokenUsage: result.tokenUsage,
	      totalCost: result.totalCost,
	      usedProvider: result.usedProvider,
	      modelProvider: result.modelProvider,
	      modelName: result.modelName,
	      modelDisplayName: result.modelDisplayName
	    });
    myAiChatLogs.value = await getMyAiChatLogs();
  } catch (error) {
    aiChatError.value = error.response?.data?.message || error.message || 'AI 助手调用失败';
  } finally {
    aiChatLoading.value = false;
  }
}

async function createDevice() {
  const payload = {
    deviceId: createDeviceForm.value.deviceId.trim(),
    name: createDeviceForm.value.name.trim(),
    location: createDeviceForm.value.location.trim(),
    ownerUserIds: Array.isArray(createDeviceForm.value.ownerUserIds)
      ? createDeviceForm.value.ownerUserIds.map((id) => Number(id)).filter((id) => Number.isInteger(id) && id > 0)
      : []
  };

  if (!payload.deviceId || !payload.name) {
    return;
  }

  await createAdminDevice(payload);
  createDeviceForm.value = {
    deviceId: '',
    name: '',
    location: '',
    ownerUserIds: []
  };
  await refresh();
  await loadAdminDeviceDetail(payload.deviceId);
}

async function triggerOta(deviceId, firmwareId = null) {
  const selectedFirmwareId = Number(firmwareId || otaDrafts.value[deviceId] || firmwares.value[0]?.id || 0);
  if (!deviceId || !selectedFirmwareId) return;
  await createAdminOtaTask({ deviceId, firmwareId: selectedFirmwareId });
  await refresh();
  if (selectedAdminDeviceId.value === deviceId) {
    await loadAdminDeviceDetail(deviceId);
  }
}

async function toggleDeviceAvailability(device) {
  if (!device?.device_id) return;
  await updateAdminDeviceEnabled(device.device_id, !device.is_enabled);
  await refresh();
  if (selectedAdminDeviceId.value === device.device_id) {
    await loadAdminDeviceDetail(device.device_id);
  }
}

async function switchActiveDevice(deviceId) {
  if (!deviceId || deviceId === selectedDeviceId.value) return;
  selectedDeviceId.value = deviceId;
  window.localStorage.setItem(ACTIVE_DEVICE_STORAGE_KEY, deviceId);
  await refresh();
}

function shouldLoadHistory(path = route.value) {
  return path === '/dashboard' || path === '/charts';
}

function getHistoryLimit(path = route.value) {
  if (path === '/charts') return 720;
  if (path === '/dashboard') return 240;
  return 0;
}

function syncRoute(path, { replace = false } = {}) {
  route.value = path;
  drawerOpen.value = false;
  if (replace) {
    window.history.replaceState({}, '', path);
  } else {
    window.history.pushState({}, '', path);
  }
}

function navigate(path, options = {}) {
  if (!isLoggedIn.value && !AUTH_ROUTES.has(path)) {
    syncRoute('/login', { replace: true });
    return;
  }

  if (isLoggedIn.value && AUTH_ROUTES.has(path)) {
    syncRoute(getDefaultRouteForRole(currentRole.value), { replace: true });
    return;
  }

  if (isLoggedIn.value && !canAccessRoute(path)) {
    syncRoute(getDefaultRouteForRole(currentRole.value), { replace: true });
    return;
  }

  syncRoute(path, options);
  if (path === '/dashboard' || path === '/charts') {
    nextTick(renderCharts);
  }
}

function syncManualControlFromStatus(snapshot) {
  if (!snapshot) return;

  if (snapshot.run_mode === 'preset' && snapshot.preset_id && presetLibrary.value.some((item) => item.id === snapshot.preset_id)) {
    activePresetId.value = snapshot.preset_id;
    if (!presetLibrary.value.some((item) => item.id === selectedPresetId.value)) {
      selectedPresetId.value = snapshot.preset_id;
    }
  }

  // 若预设已暂停超过 8 秒但遥测显示执行器被重新激活（如设备重启），自动清除暂停状态
  // 8 秒冷却期：避免暂停后、零值指令到达硬件之前的旧遥测数据误清除
  if (presetPaused.value && (Date.now() - presetPausedSince.value > 8000) && (
    (snapshot.fan_pwm > 0) ||
    (snapshot.led_pwm1 > 0 || snapshot.led_pwm2 > 0 || snapshot.led_pwm3 > 0) ||
    (snapshot.relay1 > 0 || snapshot.relay2 > 0 || snapshot.relay3 > 0)
  )) {
    presetPaused.value = false;
    presetPausedSince.value = 0;
    schemeNotice.value = '';
  }

  manualControl.value = mergeManualControlWithStatus({
    current: manualControl.value,
    status: snapshot,
    pendingUntil: manualControlPendingUntil.value
  });
}

function markManualControlPending(fields) {
  const until = Date.now() + MANUAL_CONTROL_PENDING_MS;
  manualControlPendingUntil.value = {
    ...manualControlPendingUntil.value,
    ...Object.fromEntries(fields.map((field) => [field, until]))
  };
}

async function refresh({ silent = false } = {}) {
  if (!isLoggedIn.value) return;
  if (refreshInFlight) return;

  const includeHistory = shouldLoadHistory(route.value);
  const historyLimit = getHistoryLimit(route.value);
  refreshInFlight = true;
  if (!silent) {
    loading.value = true;
  }
  loadError.value = '';
  try {
    const [
      mePayload,
      data,
      adminUsersPayload,
      adminPermissionsPayload,
      adminLogsPayload,
      adminSettingsPayload,
      adminDevicesPayload,
      adminFirmwaresPayload,
      adminOtaTasksPayload,
      adminAiModelsPayload,
      adminAiAssistantsPayload,
      adminAiAssignmentsPayload,
      adminAiCallLogsPayload,
      myAiAssistantsPayload,
      myAiChatLogsPayload
    ] = await Promise.all([
      getMe(),
      getDashboardData(activeDeviceId.value, {
        filterAlarmsByDevice: currentRole.value === 'user',
        includeHistory,
        historyLimit
      }),
      currentRole.value === 'admin' ? getAdminUsers() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminUserPermissions() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminOperationLogs() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminSystemSettings() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminDevices() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminFirmwares() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminOtaTasks() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminAiModels() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminAiAssistants() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminAiAssignments() : Promise.resolve(null),
      currentRole.value === 'admin' ? getAdminAiCallLogs() : Promise.resolve(null),
      Promise.resolve(null),
      Promise.resolve(null)
    ]);
    user.value = mePayload;
    currentRole.value = mePayload?.role || currentRole.value;
    syncProfileForms();
    health.value = data.health;
    devices.value = data.devices;
    selectedDeviceId.value = data.activeDeviceId || devices.value[0]?.device_id || '';
    if (selectedDeviceId.value) {
      window.localStorage.setItem(ACTIVE_DEVICE_STORAGE_KEY, selectedDeviceId.value);
    } else {
      window.localStorage.removeItem(ACTIVE_DEVICE_STORAGE_KEY);
    }
    status.value = data.status;
    if (data.status?.preset_paused) {
      presetPaused.value = true;
      presetPausedSince.value = Date.now();
    } else if (!presetPausedSince.value || Date.now() - presetPausedSince.value > 3000) {
      // 服务端确认未暂停，且本地不是刚刚主动暂停（3秒保护窗口）
      presetPaused.value = false;
      presetPausedSince.value = 0;
    }
    syncManualControlFromStatus(status.value);
    history.value = data.history;
    alarms.value = data.alarms;
    presets.value = data.presets;
    syncPresetLibraryFromServer(data.presets);
    if (adminUsersPayload) {
      syncManagedUsersFromServer(adminUsersPayload);
    }
    if (adminPermissionsPayload) {
      syncUserPermissionsFromServer(adminPermissionsPayload);
    }
    if (adminLogsPayload) {
      syncOperationLogsFromServer(adminLogsPayload);
    }
    if (adminSettingsPayload) {
      syncSystemSettingsFromServer(adminSettingsPayload);
    }
    if (adminDevicesPayload) {
      syncAdminDevicesFromServer(adminDevicesPayload);
    } else {
      adminDevices.value = [];
    }
    if (adminFirmwaresPayload) {
      syncFirmwaresFromServer(adminFirmwaresPayload);
    } else {
      firmwares.value = [];
    }
    if (adminOtaTasksPayload) {
      syncOtaTasksFromServer(adminOtaTasksPayload);
    } else {
      otaTasks.value = [];
    }
    aiModels.value = Array.isArray(adminAiModelsPayload) ? adminAiModelsPayload : [];
    aiAssistants.value = Array.isArray(adminAiAssistantsPayload) ? adminAiAssistantsPayload : [];
    aiAssignments.value = Array.isArray(adminAiAssignmentsPayload) ? adminAiAssignmentsPayload : [];
    aiCallLogs.value = Array.isArray(adminAiCallLogsPayload) ? adminAiCallLogsPayload : [];
    if (Array.isArray(myAiAssistantsPayload)) {
      myAiAssistants.value = myAiAssistantsPayload;
    }
    if (Array.isArray(myAiChatLogsPayload)) {
      myAiChatLogs.value = myAiChatLogsPayload;
    }
    if (currentRole.value === 'admin' && (route.value === '/admin/devices' || route.value === '/admin/device-detail')) {
      const detailDeviceId = selectedAdminDeviceId.value || adminDevices.value[0]?.device_id || '';
      if (detailDeviceId) {
        await loadAdminDeviceDetail(detailDeviceId);
      } else {
        adminDeviceDetail.value = null;
      }
    }
    if (route.value === '/ai' && currentRole.value === 'user') {
      await loadUserAiData();
    }
    syncManualState();
    if (route.value === '/reports' && !dailyReport.value) {
      await loadDailyReport();
    }
    await nextTick();
    renderCharts();
  } catch (error) {
    loadError.value = error.response?.data?.message || error.message || '数据加载失败';
  } finally {
    refreshInFlight = false;
    if (!silent) {
      loading.value = false;
    }
  }
}

function startAutoRefresh() {
  if (autoRefreshTimer) return;
  autoRefreshTimer = window.setInterval(() => {
    if (!isLoggedIn.value) return;
    refresh({ silent: true });
  }, AUTO_REFRESH_INTERVAL_MS);
}

async function loadAlarmsPage() {
  if (!isLoggedIn.value) return;
  alarmPageLoading.value = true;
  try {
    const params = {
      page: alarmPage.value,
      pageSize: alarmPageSize.value
    };
    if (alarmFilterStatus.value) params.status = alarmFilterStatus.value;
    if (alarmFilterLevel.value) params.level = alarmFilterLevel.value;
    if (alarmFilterStartDate.value) params.startDate = alarmFilterStartDate.value;
    if (alarmFilterEndDate.value) params.endDate = alarmFilterEndDate.value;
    if (activeDeviceId.value && currentRole.value === 'user') {
      params.deviceId = activeDeviceId.value;
    }

    const result = await getAlarms(params);
    alarmsPageRows.value = result.rows || [];
    alarmTotal.value = result.total || 0;
    alarmPage.value = result.page || 1;
  } catch (error) {
    console.error('加载报警记录失败:', error);
  } finally {
    alarmPageLoading.value = false;
  }
}

function resetAlarmFilters() {
  alarmFilterStatus.value = '';
  alarmFilterLevel.value = '';
  alarmFilterStartDate.value = '';
  alarmFilterEndDate.value = '';
  alarmPage.value = 1;
  loadAlarmsPage();
}

async function loadDailyReport() {
  if (!isLoggedIn.value || !activeDeviceId.value) return;
  reportLoading.value = true;
  reportError.value = '';
  try {
    dailyReport.value = await getDailyReport({
      deviceId: activeDeviceId.value,
      date: reportDate.value
    });
    await nextTick();
    renderReportCharts();
  } catch (error) {
    reportError.value = error.response?.data?.message || error.message || '报表加载失败';
    dailyReport.value = null;
    disposeChartInstance('report-env');
    disposeChartInstance('report-actuator');
    disposeChartInstance('report-alarm');
  } finally {
    reportLoading.value = false;
  }
}

async function exportDailyReportCsv() {
  let rows = dailyReport.value?.csv_rows || [];
  if (!rows.length) {
    reportLoading.value = true;
    reportError.value = '';
    try {
      const exportReport = await getDailyReport({
        deviceId: activeDeviceId.value,
        date: reportDate.value,
        includeCsv: 1
      });
      rows = exportReport?.csv_rows || [];
      if (dailyReport.value && exportReport) {
        dailyReport.value = {
          ...dailyReport.value,
          csv_rows: rows
        };
      }
    } catch (error) {
      reportError.value = error.response?.data?.message || error.message || '导出报表失败';
      return;
    } finally {
      reportLoading.value = false;
    }
  }

  if (!rows.length) return;
  const fields = [
    'reported_at', 'temperature', 'humidity', 'light', 'ds18b20',
    'fan_pwm', 'led_pwm1', 'led_pwm2', 'led_pwm3', 'relay1', 'relay2', 'relay3'
  ];
  const csv = [
    fields.join(','),
    ...rows.map((row) => fields.map((field) => row[field] ?? '').join(','))
  ].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `daily-report-${activeDeviceId.value}-${reportDate.value}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function stopAutoRefresh() {
  if (!autoRefreshTimer) return;
  window.clearInterval(autoRefreshTimer);
  autoRefreshTimer = null;
}

function startRealtimeSocket() {
  if (socket || !isLoggedIn.value) return;
  socket = io('/', { path: '/socket.io/' });
  socket.on('telemetry:update', (payload) => {
    if (payload?.device_id && payload.device_id !== activeDeviceId.value) {
      return;
    }
    status.value = { ...status.value, ...payload };
    syncManualControlFromStatus(status.value);
    nextTick(renderCharts);
  });
  socket.on('alarm:update', (payload) => {
    if (payload?.device_id && payload.device_id !== activeDeviceId.value) {
      return;
    }
    refresh({ silent: true });
    if (route.value === '/alarms') {
      loadAlarmsPage();
    }
  });
}

function stopRealtimeSocket() {
  if (!socket) return;
  socket.disconnect();
  socket = null;
}

async function submitLogin() {
  loginError.value = '';
  const username = loginForm.value.username.trim();
  const password = loginForm.value.password;

  if (!username) {
    loginError.value = '请输入用户名';
    return;
  }

  if (!password) {
    loginError.value = '请输入密码';
    return;
  }

  try {
    const result = await login(username, password, loginRole.value);
    window.localStorage.setItem('chicken_house_token', result.token);
    window.localStorage.setItem('chicken_house_role', result.user.role);
    user.value = result.user;
    currentRole.value = result.user.role;
    syncProfileForms();
    ensureManagedUser({ username: result.user.username, role: result.user.role, created_at: result.user.created_at });
    loginForm.value = { username: '', password: '' };
    navigate(getDefaultRouteForRole(result.user.role), { replace: true });
    await refresh();
    startAutoRefresh();
    startRealtimeSocket();
  } catch (error) {
    loginError.value = error.response?.data?.message || error.message || (loginRole.value === 'admin' ? '管理员账号或密码错误' : '用户账号或密码错误');
  }
}

async function submitRegister() {
  registerError.value = '';
  registerMessage.value = '';

  if (!registerEnabled.value) {
    registerError.value = '当前系统已关闭注册功能';
    return;
  }

  if (!registerForm.value.username.trim()) {
    registerError.value = '用户名不能为空';
    return;
  }

  if (!registerForm.value.password) {
    registerError.value = '请输入密码';
    return;
  }

  if (registerForm.value.password.length < 6) {
    registerError.value = '密码长度不能小于 6 位';
    return;
  }

  if (registerForm.value.password !== registerForm.value.confirmPassword) {
    registerError.value = '两次密码输入不一致';
    return;
  }

  if (!registerForm.value.inviteCode.trim()) {
    registerError.value = '请输入邀请码';
    return;
  }

  try {
    await registerUser({
      username: registerForm.value.username.trim(),
      password: registerForm.value.password,
      role: 'user',
      inviteCode: registerForm.value.inviteCode.trim(),
      email: registerForm.value.contact.includes('@') ? registerForm.value.contact.trim() : null,
      phone: registerForm.value.contact.includes('@') ? null : registerForm.value.contact.trim()
    });
    ensureManagedUser({ username: registerForm.value.username.trim(), role: 'user' });
    appendOperationLog('注册新用户', `普通用户 ${registerForm.value.username.trim()} 已注册。`, 'ok');
    registerMessage.value = '注册成功，请返回登录';
    registerForm.value = { username: '', password: '', confirmPassword: '', inviteCode: '', contact: '' };
    setTimeout(() => navigate('/login', { replace: true }), 600);
  } catch (error) {
    registerError.value = error.response?.data?.message || error.message || '注册失败';
  }
}

async function submitProfileUpdate() {
  profileError.value = '';
  profileMessage.value = '';
  const nextUsername = profileForm.value.username.trim();

  if (!nextUsername) {
    profileError.value = '用户名不能为空';
    return;
  }

  try {
    const previousUsername = user.value?.username || '';
    const result = await updateOwnProfile({ username: nextUsername });
    if (result?.token) {
      window.localStorage.setItem('chicken_house_token', result.token);
    }
    if (result?.user) {
      user.value = result.user;
      currentRole.value = result.user.role;
    }
    renameManagedUserLocal(previousUsername, nextUsername);
    syncProfileForms();
    profileMessage.value = '个人信息已更新';
    await refresh();
  } catch (error) {
    profileError.value = error.response?.data?.message || error.message || '个人信息更新失败';
  }
}

async function submitPasswordUpdate() {
  passwordError.value = '';
  passwordMessage.value = '';

  if (!passwordForm.value.currentPassword) {
    passwordError.value = '请输入当前密码';
    return;
  }

  if (!passwordForm.value.newPassword) {
    passwordError.value = '请输入新密码';
    return;
  }

  if (passwordForm.value.newPassword.length < 6) {
    passwordError.value = '密码长度不能小于 6 位';
    return;
  }

  if (passwordForm.value.newPassword !== passwordForm.value.confirmPassword) {
    passwordError.value = '两次密码输入不一致';
    return;
  }

  try {
    await updateOwnPassword({
      currentPassword: passwordForm.value.currentPassword,
      newPassword: passwordForm.value.newPassword
    });
    passwordForm.value = {
      currentPassword: '',
      newPassword: '',
      confirmPassword: ''
    };
    passwordMessage.value = '密码已更新，请使用新密码登录';
  } catch (error) {
    passwordError.value = error.response?.data?.message || error.message || '密码修改失败';
  }
}

async function control(commandType, payload) {
  if (!isLoggedIn.value) {
    navigate('/login', { replace: true });
    return;
  }

  lastCommand.value = await sendControl({
    device_id: activeDeviceId.value,
    command_type: commandType,
    payload
  });
  return lastCommand.value;
}

async function activatePreset(id) {
  const scheme = presetLibrary.value.find((item) => item.id === id);
  const slots = scheme?.slots || [];

  if (!scheme || !slots?.length) {
    schemeNotice.value = '未找到预设控制参数';
    return;
  }

  presetApplyingId.value = id;

  try {
    const command = await control('preset_schedule', {
      run_mode: 'preset',
      preset_id: id,
      preset_name: scheme.name,
      global: clonePresetGlobal(scheme.global, scheme.defaultId || scheme.id),
      slots
    });
    activePresetId.value = id;
    selectedPresetId.value = id;
    presetPaused.value = false;
    presetPausedSince.value = 0;
    status.value = { ...status.value, run_mode: 'preset', preset_id: id };
    schemeNotice.value = `${scheme.name}日程已下发到设备${command?.cmd_id ? `（${command.cmd_id}）` : ''}`;
  } catch (error) {
    schemeNotice.value = error.response?.data?.message || error.message || '预设方案下发失败';
  } finally {
    presetApplyingId.value = '';
  }
}

function viewPreset(id) {
  selectedPresetId.value = id;
  navigate(buildPresetDetailPath(id));
}

function presetCardRows(scheme) {
  return presetCurrentSlotRows(scheme, currentPresetMinute.value);
}

function presetCurrentSlotLabel(scheme) {
  const slots = Array.isArray(scheme?.slots) ? scheme.slots : [];
  const fallback = slots[0];
  if (!fallback) {
    return {
      label: '--',
      time: '--'
    };
  }

  const minute = currentPresetMinute.value;
  const activeSlot = slots.find((slot) => {
    const start = Number(slot?.start_min);
    const end = Number(slot?.end_min);
    return Number.isFinite(start) && Number.isFinite(end) && minute >= start && minute < end;
  }) || fallback;

  return {
    label: activeSlot.name || '--',
    time: `${activeSlot.start || '--'} - ${activeSlot.end || '--'}`
  };
}

function cloneSlots(slots = []) {
  return slots.map((slot, index) => ({
    slot: Number(slot.slot ?? index),
    name: String(slot.name || PRESET_PHASE_NAMES[index] || `时段 ${index + 1}`),
    start: String(slot.start || PRESET_SLOT_TIMES[index]?.[0] || '00:00'),
    end: String(slot.end || PRESET_SLOT_TIMES[index]?.[1] || '02:00'),
    start_min: parsePresetMinute(slot.start, index * 120),
    end_min: parsePresetMinute(slot.end, (index + 1) * 120),
    target_lux: Number(slot.target_lux || 0),
    led_max: Number(slot.led_max || 0),
    fan_pwm: Number(slot.fan_pwm || 0),
    fan_temp_threshold: Number(slot.fan_temp_threshold ?? 30),
    relay1: Boolean(slot.relay1),
    relay2: Boolean(slot.relay2),
    relay3: Boolean(slot.relay3)
  }));
}

function clonePresetGlobal(global = {}, defaultId = 'growth-balance') {
  const defaults = PRESET_GLOBAL_DEFAULTS[defaultId] || PRESET_GLOBAL_DEFAULTS['growth-balance'];
  return {
    temperature: Number(global.temperature ?? defaults.temperature),
    humidity: Number(global.humidity ?? defaults.humidity),
    target_light: Number(global.target_light ?? defaults.target_light),
    led_pwm1: Number(global.led_pwm1 ?? defaults.led_pwm1),
    led_pwm2: Number(global.led_pwm2 ?? defaults.led_pwm2),
    led_pwm3: Number(global.led_pwm3 ?? defaults.led_pwm3),
    fan_pwm: Number(global.fan_pwm ?? defaults.fan_pwm),
    fan_temp_threshold: Number(global.fan_temp_threshold ?? defaults.fan_temp_threshold),
    alarm_temperature: Number(global.alarm_temperature ?? defaults.alarm_temperature),
    alarm_humidity: Number(global.alarm_humidity ?? defaults.alarm_humidity),
    alarm_light: Number(global.alarm_light ?? defaults.alarm_light),
    relay1: Boolean(global.relay1 ?? defaults.relay1),
    relay2: Boolean(global.relay2 ?? defaults.relay2),
    relay3: Boolean(global.relay3 ?? defaults.relay3)
  };
}

function parsePresetMinute(value, fallback) {
  const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return fallback;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return fallback;
  return Math.min(1440, Math.max(0, hour * 60 + minute));
}

function presetSummaryFromSlots(slots = [], global = null) {
  if (global) {
    const maxLed = Math.max(Number(global.led_pwm1 || 0), Number(global.led_pwm2 || 0), Number(global.led_pwm3 || 0));
    return {
      targetTemperature: `${Number(global.temperature || 0).toFixed(1)}℃`,
      targetHumidity: `${Number(global.humidity || 0)}%`,
      targetLight: `${Number(global.target_light || 0)} lux`,
      fanThreshold: `${Number(global.fan_temp_threshold || 0).toFixed(1)}℃ 启动`,
      ledBrightness: `${maxLed}%`,
      alarmThreshold: `温度 > ${Number(global.alarm_temperature || 0).toFixed(1)}℃ / 湿度 > ${Number(global.alarm_humidity || 0)}%`
    };
  }
  const maxLux = Math.max(...slots.map((slot) => Number(slot.target_lux || 0)), 0);
  const maxLed = Math.max(...slots.map((slot) => Number(slot.led_max || 0)), 0);
  const maxFan = Math.max(...slots.map((slot) => Number(slot.fan_pwm || 0)), 0);
  const minThreshold = Math.min(...slots.map((slot) => Number(slot.fan_temp_threshold || 30)), 30);
  return {
    targetTemperature: `${minThreshold.toFixed(1)}℃阈值`,
    targetHumidity: '按方案设置',
    targetLight: `${maxLux} lux`,
    fanThreshold: `${minThreshold}℃ 启动`,
    ledBrightness: `${maxLed}%`,
    alarmThreshold: `风扇最高 ${maxFan}%`
  };
}

function normalizePresetScheme(row, fallback = null) {
  const defaultId = fallback?.defaultId || fallback?.id || row.scene || row.id;
  const fallbackSlots = fallback?.slots || DEFAULT_PRESET_CONFIGS[defaultId]?.slots || PRESET_SCHEDULES['growth-balance'];
  const slots = cloneSlots(row.config_json?.slots?.length ? row.config_json.slots : fallbackSlots);
  const global = clonePresetGlobal(row.config_json?.global || fallback?.global, defaultId);
  return {
    ...(fallback || {}),
    ...presetSummaryFromSlots(slots, global),
    id: String(row.scene || fallback?.id || row.id),
    dbId: row.id || fallback?.dbId || null,
    defaultId,
    name: row.name || fallback?.name || '自定义方案',
    description: row.description || fallback?.description || '共享自定义预设方案',
    scene: String(row.scene || fallback?.scene || row.id),
    global,
    slots,
    aiRecommended: Boolean(fallback?.aiRecommended),
    isCustom: !DEFAULT_PRESET_CONFIGS[defaultId],
    dirty: false
  };
}

function syncPresetLibraryFromServer(serverPresets = []) {
  if (!Array.isArray(serverPresets) || serverPresets.length === 0) return;
  const byScene = new Map(serverPresets.map((row) => [String(row.scene), row]));
  const next = DEFAULT_PRESET_LIBRARY.map((scheme) => normalizePresetScheme(byScene.get(scheme.id) || {}, {
    ...scheme,
    slots: PRESET_SCHEDULES[scheme.id],
    defaultId: scheme.id,
    isCustom: false
  }));

  for (const row of serverPresets) {
    if (!DEFAULT_PRESET_CONFIGS[row.scene] && row.config_json?.slots?.length) {
      next.push(normalizePresetScheme(row));
    }
  }

  presetLibrary.value = mergePresetLibraryPreservingDrafts(next, presetLibrary.value);
  if (!presetLibrary.value.some((item) => item.id === selectedPresetId.value)) {
    selectedPresetId.value = presetLibrary.value[0]?.id || 'growth-balance';
  }
}

function markPresetDirty() {
  if (!selectedPreset.value) return;
  selectedPreset.value.dirty = true;
}

function updateSelectedPresetField(field, value) {
  if (!selectedPreset.value) return;
  selectedPreset.value[field] = value;
  selectedPreset.value.dirty = true;
}

function updateSelectedPresetGlobal(field, value) {
  if (!selectedPreset.value) return;
  selectedPreset.value.global = {
    ...clonePresetGlobal(selectedPreset.value.global, selectedPreset.value.defaultId || selectedPreset.value.id),
    [field]: value
  };
  Object.assign(selectedPreset.value, presetSummaryFromSlots(selectedPreset.value.slots, selectedPreset.value.global));
  selectedPreset.value.dirty = true;
}

function restoreSelectedPresetDefaults() {
  if (!selectedPreset.value) return;
  const template = DEFAULT_PRESET_CONFIGS[selectedPreset.value.defaultId] || DEFAULT_PRESET_CONFIGS['growth-balance'];
  selectedPreset.value.global = clonePresetGlobal(template.global, selectedPreset.value.defaultId);
  selectedPreset.value.slots = cloneSlots(template.slots);
  Object.assign(selectedPreset.value, presetSummaryFromSlots(selectedPreset.value.slots, selectedPreset.value.global));
  selectedPreset.value.dirty = true;
  schemeNotice.value = '已恢复初始设置，请保存后生效';
}

async function saveSelectedPreset() {
  if (!selectedPreset.value) return;
  presetEditorSaving.value = true;
  const scheme = selectedPreset.value;
  const payload = {
    name: scheme.name,
    scene: scheme.id,
    description: scheme.description,
    config_json: {
      global: clonePresetGlobal(scheme.global, scheme.defaultId || scheme.id),
      slots: cloneSlots(scheme.slots)
    }
  };

  try {
    const saved = scheme.dbId
      ? await updatePreset(scheme.dbId, payload)
      : await createPreset(payload);
    const normalized = normalizePresetScheme(saved, scheme);
    const index = presetLibrary.value.findIndex((item) => item.id === scheme.id);
    if (index >= 0) {
      presetLibrary.value.splice(index, 1, normalized);
    }
    selectedPresetId.value = normalized.id;
    presets.value = presetLibrary.value;
    schemeNotice.value = '方案已保存，启用方案后会下发当前参数';
  } catch (error) {
    schemeNotice.value = error.response?.data?.message || error.message || '保存方案失败';
  } finally {
    presetEditorSaving.value = false;
  }
}

async function createSharedPresetFromCurrent() {
  const base = selectedPreset.value || presetLibrary.value[0];
  const id = `custom-${Date.now()}`;
  const next = {
    ...base,
    ...presetSummaryFromSlots(base.slots, base.global),
    id,
    scene: id,
    dbId: null,
    defaultId: base.defaultId || base.id,
    name: `${base.name} 副本`,
    description: '共享自定义预设方案',
    global: clonePresetGlobal(base.global, base.defaultId || base.id),
    slots: cloneSlots(base.slots),
    isCustom: true,
    aiRecommended: false,
    dirty: true
  };
  presetLibrary.value.push(next);
  selectedPresetId.value = id;
  presetCreating.value = true;
  try {
    await saveSelectedPreset();
  } finally {
    presetCreating.value = false;
  }
}

function blockManualControlInPresetMode() {
  if (!manualControlsDisabled.value) {
    return false;
  }
  manualNotice.value = '当前处于预设调节模式，请先切换到手动模式';
  return true;
}

function setFanPreset(value) {
  if (blockManualControlInPresetMode()) return;
  manualControl.value.fan = value;
  markManualControlPending(['fan']);
}

async function applyFanControl() {
  if (blockManualControlInPresetMode()) return;
  markManualControlPending(['fan']);
  await control('fan_pwm', { fan_pwm: manualControl.value.fan });
  manualNotice.value = '风扇控制命令已下发';
}

async function applyLighting() {
  if (blockManualControlInPresetMode()) return;
  markManualControlPending(['led1', 'led2', 'led3']);
  await control('lighting', {
    led_pwm1: manualControl.value.led1,
    led_pwm2: manualControl.value.led2,
    led_pwm3: manualControl.value.led3
  });
  manualNotice.value = '灯光控制命令已下发';
}

function toggleRelayLocal(key) {
  if (blockManualControlInPresetMode()) return;
  manualControl.value[key] = !manualControl.value[key];
  markManualControlPending([key]);
}

async function applyRelayControl() {
  if (blockManualControlInPresetMode()) return;
  markManualControlPending(['relay1', 'relay2', 'relay3']);
  await control('relay', {
    relay1: manualControl.value.relay1,
    relay2: manualControl.value.relay2,
    relay3: manualControl.value.relay3
  });
  manualNotice.value = '继电器控制命令已下发';
}

function markManualSliderInput(field) {
  if (blockManualControlInPresetMode()) return;
  markManualControlPending([field]);
}

async function pauseCurrentPreset() {
  manualModeSwitching.value = true;
  try {
    await control('preset_pause', {});

    const shutdownControl = {
      fan: 0,
      led1: 0,
      led2: 0,
      led3: 0,
      relay1: false,
      relay2: false,
      relay3: false
    };
    manualControl.value = shutdownControl;
    markManualControlPending(['fan', 'led1', 'led2', 'led3', 'relay1', 'relay2', 'relay3']);

    status.value = {
      ...status.value,
      fan_pwm: 0,
      led_pwm1: 0,
      led_pwm2: 0,
      led_pwm3: 0,
      relay1: 0,
      relay2: 0,
      relay3: 0
    };
    presetPaused.value = true;
    presetPausedSince.value = Date.now();
    manualNotice.value = '预设调节已暂停，风扇、灯光和继电器已全部关闭';
    schemeNotice.value = '预设调节已暂停，全部执行器已关闭';
  } catch (error) {
    manualNotice.value = error.response?.data?.message || error.message || '暂停预设调节失败';
    schemeNotice.value = manualNotice.value;
  } finally {
    manualModeSwitching.value = false;
  }
}

async function resumeCurrentPreset() {
  manualModeSwitching.value = true;
  try {
    await control('preset_resume', {});

    presetPaused.value = false;
    presetPausedSince.value = 0;
    manualControlPendingUntil.value = {};
    manualNotice.value = '预设调节已恢复';
    schemeNotice.value = '预设调节已恢复，执行器将按预设方案运行';
  } catch (error) {
    manualNotice.value = error.response?.data?.message || error.message || '恢复预设调节失败';
    schemeNotice.value = manualNotice.value;
  } finally {
    manualModeSwitching.value = false;
  }
}

async function switchToManualMode() {
  manualModeSwitching.value = true;
  try {
    await control('run_mode', { run_mode: 'manual' });
    const shutdownControl = {
      fan: 0,
      led1: 0,
      led2: 0,
      led3: 0,
      relay1: false,
      relay2: false,
      relay3: false
    };
    manualControl.value = shutdownControl;
    markManualControlPending(['fan', 'led1', 'led2', 'led3', 'relay1', 'relay2', 'relay3']);

    await control('fan_pwm', { fan_pwm: 0 });
    await control('lighting', { led_pwm1: 0, led_pwm2: 0, led_pwm3: 0 });
    await control('relay', { relay1: false, relay2: false, relay3: false });

    status.value = {
      ...status.value,
      run_mode: 'manual',
      fan_pwm: 0,
      led_pwm1: 0,
      led_pwm2: 0,
      led_pwm3: 0,
      relay1: 0,
      relay2: 0,
      relay3: 0
    };
    presetPaused.value = false;
    presetPausedSince.value = 0;
    manualNotice.value = '预设调节已暂停，风扇、灯光和继电器已全部关闭';
    schemeNotice.value = '预设调节已暂停，全部执行器已关闭';
  } catch (error) {
    manualNotice.value = error.response?.data?.message || error.message || '暂停预设调节失败';
    schemeNotice.value = manualNotice.value;
  } finally {
    manualModeSwitching.value = false;
  }
}

function logout() {
  window.localStorage.removeItem('chicken_house_token');
  window.localStorage.removeItem('chicken_house_role');
  user.value = null;
  currentRole.value = '';
  loginRole.value = 'admin';
  health.value = null;
  devices.value = [];
  status.value = null;
  history.value = [];
  alarms.value = [];
  presets.value = [];
  lastCommand.value = null;
  stopAutoRefresh();
  stopRealtimeSocket();
  navigate('/login', { replace: true });
}

function handleRouteChange() {
  route.value = normalizePath();

  if (!isLoggedIn.value && !isAuthPage.value) {
    navigate('/login', { replace: true });
    return;
  }

  if (isLoggedIn.value && isAuthPage.value) {
    navigate(getDefaultRouteForRole(currentRole.value), { replace: true });
    return;
  }

  if (isLoggedIn.value && !canAccessRoute(route.value)) {
    navigate(getDefaultRouteForRole(currentRole.value), { replace: true });
    return;
  }

  if (route.value === '/dashboard' || route.value === '/charts') {
    nextTick(renderCharts);
  }
}

onMounted(async () => {
  loadLocalConfiguration();
  await refreshPublicSystemConfig();
  ensureManagedUser({ username: 'admin', role: 'admin', created_at: new Date().toISOString(), boundDevices: 0 });
  route.value = normalizePath();
  popstateHandler = () => handleRouteChange();
  resizeHandler = () => chartInstances.forEach((instance) => instance.resize());
  clockTimer = window.setInterval(() => {
    nowTs.value = Date.now();
  }, 30000);
  window.addEventListener('popstate', popstateHandler);
  window.addEventListener('resize', resizeHandler);

  const token = window.localStorage.getItem('chicken_house_token');
  if (token) {
    try {
      user.value = await getMe();
      currentRole.value = user.value?.role || '';
      syncProfileForms();
      window.localStorage.setItem('chicken_house_role', currentRole.value);
      ensureManagedUser({ username: user.value?.username, role: user.value?.role, created_at: user.value?.created_at });
    } catch (_error) {
      window.localStorage.removeItem('chicken_house_token');
      window.localStorage.removeItem('chicken_house_role');
    }
  }

  if (!isLoggedIn.value && !isAuthPage.value) {
    navigate('/login', { replace: true });
    return;
  }

  if (isLoggedIn.value && isAuthPage.value) {
    navigate(getDefaultRouteForRole(currentRole.value), { replace: true });
    return;
  }

  if (isLoggedIn.value && !canAccessRoute(route.value)) {
    navigate(getDefaultRouteForRole(currentRole.value), { replace: true });
    return;
  }

  if (isLoggedIn.value) {
    await refresh();
    startAutoRefresh();
    startRealtimeSocket();
  }
});

watch(route, async (newRoute) => {
  if (presetRouteState.value.presetId) {
    selectedPresetId.value = presetRouteState.value.presetId;
  }

  if (newRoute === '/alarms') {
    alarmPage.value = 1;
    await nextTick();
    loadAlarmsPage();
  } else if (newRoute === '/reports') {
    await nextTick();
    loadDailyReport();
  } else if (newRoute === '/ai' && currentRole.value === 'user') {
    await loadUserAiData();
  }
});

watch([route, chartRange, chartCategory, filteredChartRecords], async () => {
  await nextTick();
  renderCharts();
}, { deep: true });

watch([reportDate, activeDeviceId], async () => {
  if (route.value !== '/reports') return;
  await loadDailyReport();
});

onBeforeUnmount(() => {
  if (popstateHandler) window.removeEventListener('popstate', popstateHandler);
  if (resizeHandler) window.removeEventListener('resize', resizeHandler);
  if (clockTimer) window.clearInterval(clockTimer);
  stopAutoRefresh();
  stopRealtimeSocket();
  disposeAllCharts();
});
</script>

<template>
  <main v-if="isAuthPage" class="auth-page">
    <div class="auth-card">
      <div class="auth-card-glow auth-card-glow-left"></div>
      <div class="auth-card-glow auth-card-glow-right"></div>
      <div class="auth-card-badge">{{ loginRole === 'admin' ? 'Admin Portal' : 'User Portal' }}</div>
      <div class="auth-brand">
        <div class="auth-logo">
          <Cpu :size="28" />
          <span class="auth-logo-ring"></span>
        </div>
        <div class="auth-title">
          <h1>{{ systemSettings.systemName }}</h1>
          <p>Smart Coop Environment Monitoring Platform</p>
        </div>
      </div>
      <div class="auth-divider"></div>

      <form v-if="route === '/login'" class="auth-form" @submit.prevent="submitLogin">
        <div class="auth-role-switch" role="tablist" aria-label="登录角色">
          <button
            :class="loginRole === 'admin' ? 'auth-role-button active' : 'auth-role-button'"
            type="button"
            @click="loginRole = 'admin'"
          >
            管理员登录
          </button>
          <button
            :class="loginRole === 'user' ? 'auth-role-button active' : 'auth-role-button'"
            type="button"
            @click="loginRole = 'user'"
          >
            用户登录
          </button>
        </div>
        <label class="auth-field">
          <span>用户名</span>
          <input v-model="loginForm.username" autocomplete="username" placeholder="请输入用户名">
        </label>
        <label class="auth-field">
          <span>密码</span>
          <div class="auth-input-shell">
            <input
              v-model="loginForm.password"
              :type="loginPasswordVisible ? 'text' : 'password'"
              autocomplete="current-password"
              placeholder="请输入密码"
            >
            <button
              class="auth-input-action"
              type="button"
              :aria-label="loginPasswordVisible ? '隐藏密码' : '显示密码'"
              @click="loginPasswordVisible = !loginPasswordVisible"
            >
              <component :is="loginPasswordVisible ? EyeOff : Eye" :size="18" />
            </button>
          </div>
        </label>

        <button class="primary-button auth-submit-button" type="submit">
          <Lock :size="16" />
          登录
        </button>

        <p v-if="loginError" class="form-message error">{{ loginError }}</p>
        <button class="ghost-link auth-ghost-link" type="button" @click="navigate('/register')">注册账号</button>
      </form>

      <form v-else class="auth-form" @submit.prevent="submitRegister">
        <p v-if="!registerEnabled" class="form-message error">当前系统已关闭注册功能，请联系管理员获取账号。</p>
        <label class="auth-field">
          <span>用户名</span>
          <input v-model="registerForm.username" autocomplete="username" placeholder="设置用户名">
        </label>
        <label class="auth-field">
          <span>密码</span>
          <input v-model="registerForm.password" type="password" autocomplete="new-password" placeholder="至少 6 位">
        </label>
        <label class="auth-field">
          <span>确认密码</span>
          <input v-model="registerForm.confirmPassword" type="password" autocomplete="new-password" placeholder="再次输入密码">
        </label>
        <label class="auth-field">
          <span>邀请码 / 注册码</span>
          <input v-model="registerForm.inviteCode" placeholder="请输入邀请码">
        </label>
        <label class="auth-field">
          <span>联系方式 / 邮箱</span>
          <input v-model="registerForm.contact" placeholder="手机号或邮箱">
        </label>

        <button class="primary-button auth-submit-button" type="submit" :disabled="!registerEnabled">注册账号</button>

        <p v-if="registerError" class="form-message error">{{ registerError }}</p>
        <p v-if="registerMessage" class="form-message success">{{ registerMessage }}</p>

        <button class="ghost-link auth-ghost-link" type="button" @click="navigate('/login')">返回登录</button>
      </form>
    </div>
  </main>

  <div v-else class="app-shell">
    <aside :class="['sidebar', { open: drawerOpen }]">
      <div class="sidebar-brand">
        <div class="sidebar-logo">
          <Cpu :size="22" />
        </div>
        <div class="sidebar-brand-text">
          <strong>智能鸡舍</strong>
          <span>{{ currentRole === 'admin' ? '管理控制台' : '环境监控平台' }}</span>
        </div>
        <button class="drawer-close" type="button" @click="drawerOpen = false">
          <X :size="18" />
        </button>
      </div>

      <div class="nav-sections">
        <section v-for="section in visibleNavSections" :key="section.title" class="nav-section">
          <p class="nav-group-title">{{ section.title }}</p>
          <div class="nav-list">
            <button
              v-for="item in section.items"
              :key="item.path"
              :class="['nav-item', { active: normalizedRoute === item.path }]"
              type="button"
              @click="navigate(item.path)"
            >
              <component :is="item.icon" :size="18" />
              <span>{{ item.label }}</span>
            </button>
          </div>
        </section>
      </div>
    </aside>

    <div v-if="drawerOpen" class="drawer-mask" @click="drawerOpen = false"></div>

    <section class="workspace">
      <header class="topbar">
        <button class="mobile-menu" type="button" @click="drawerOpen = true">
          <Menu :size="22" />
        </button>

        <div class="topbar-title">
          <p class="eyebrow">STM32H750 + ESP32-S3 · MQTT · OTA</p>
          <h1>{{ pageTitle }}</h1>
        </div>

        <div class="topbar-actions">
          <label v-if="currentRole === 'user' && selectableDevices.length" class="device-switcher">
            <span>当前设备</span>
            <select :value="activeDeviceId" @change="switchActiveDevice($event.target.value)">
              <option v-for="device in selectableDevices" :key="`switch-${device.device_id}`" :value="device.device_id">
                {{ device.name }} / {{ device.device_id }}
              </option>
            </select>
          </label>
          <span
            v-for="item in quickStatus"
            :key="item.label"
            :class="['status-chip', item.tone]"
          >
            <component :is="item.icon" :size="14" />
            {{ item.label }}：{{ item.value }}
          </span>
          <button class="icon-button" type="button" title="刷新数据" @click="refresh">
            <RefreshCw :size="18" />
          </button>
          <button class="icon-button" type="button" title="退出登录" @click="logout">
            <LogOut :size="18" />
          </button>
        </div>
      </header>

      <section v-if="loading" class="empty-state">正在加载数据...</section>

      <section v-else-if="loadError" class="empty-state error-state">
        <strong>数据加载失败</strong>
        <span>{{ loadError }}</span>
        <button class="primary-button compact" type="button" @click="refresh">重试</button>
      </section>

      <section v-else-if="shouldBlockForNoDevice" class="empty-state">
        <strong>暂无分配设备</strong>
        <span>当前账号还没有绑定鸡舍设备，请联系管理员先添加设备并分配给你。</span>
        <button class="primary-button compact" type="button" @click="refresh">刷新</button>
      </section>

      <div v-else-if="status" class="workspace-surface">
        <section v-if="route.startsWith('/admin/')" class="page-view">
          <section v-if="route === '/admin/dashboard'" class="page-view">
            <article class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">管理控制台</p>
                  <h3>系统概览</h3>
                </div>
                <span>{{ systemSettings.systemName }}</span>
              </div>
              <div class="admin-stat-grid">
                <article v-for="item in adminDashboardStats" :key="item.label" :class="['admin-stat-card', item.tone]">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </article>
              </div>
            </article>

            <section class="admin-grid">
              <article class="panel">
                <div class="panel-head">
                  <div>
                    <p class="section-tag">设备状态总览</p>
                    <h3>接入设备列表</h3>
                  </div>
                  <span>{{ adminDeviceRows.length }} 台</span>
                </div>
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>设备编号</th>
                      <th>设备名称</th>
                      <th>在线状态</th>
                      <th>启用状态</th>
                      <th>最后上线时间</th>
                      <th>固件版本</th>
                      <th>授权用户</th>
                      <th>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="device in adminDeviceRows" :key="device.device_id">
                      <td>{{ device.device_id }}</td>
                      <td>{{ device.name }}</td>
                      <td><span class="badge">{{ device.online_status }}</span></td>
                      <td><span class="badge">{{ device.enabled_status }}</span></td>
                      <td>{{ device.last_seen_at }}</td>
                      <td>{{ device.firmware_version }}</td>
                      <td>{{ device.authorizedUsers }} / {{ device.bound_user_count }} 人</td>
                      <td class="table-actions">
                        <button class="button-secondary" type="button" @click="toggleDeviceAvailability(device)">
                          {{ device.is_enabled ? '禁用' : '启用' }}
                        </button>
                        <button class="button-primary" type="button" :disabled="!firmwares.length" @click="triggerOta(device.device_id)">
                          OTA升级
                        </button>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </article>

              <article class="panel">
                <div class="panel-head">
                  <div>
                    <p class="section-tag">管理快照</p>
                    <h3>核心控制项</h3>
                  </div>
                  <span>管理员专用</span>
                </div>
                <div class="preset-detail-grid">
                  <div class="detail-pill"><span>当前邀请码</span><strong>{{ currentInviteCode }}</strong></div>
                  <div class="detail-pill"><span>注册功能</span><strong>{{ registerEnabled ? '已开启' : '已关闭' }}</strong></div>
                  <div class="detail-pill"><span>MQTT 服务</span><strong>{{ mqttConnected ? '正常' : '异常' }}</strong></div>
                  <div class="detail-pill"><span>OTA 地址</span><strong>{{ systemSettings.otaUrl }}</strong></div>
                  <div class="detail-pill"><span>心跳超时</span><strong>{{ systemSettings.heartbeatTimeout }} 秒</strong></div>
                  <div class="detail-pill"><span>阈值模板</span><strong>{{ adminAlarmTemplate }}</strong></div>
                </div>
              </article>
            </section>
          </section>

          <section v-else-if="route === '/admin/users'" class="page-view">
            <article class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">用户管理</p>
                  <h3>普通用户列表</h3>
                </div>
                <span>{{ normalUsers.length }} 人</span>
              </div>
              <table class="data-table">
                <thead>
                  <tr>
                    <th>用户名</th>
                    <th>注册时间</th>
                    <th>用户状态</th>
                    <th>绑定设备数量</th>
                    <th>权限角色</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="member in normalUsers" :key="member.username">
                    <td>{{ member.username }}</td>
                    <td>{{ formatTimestamp(member.created_at) }}</td>
                    <td>{{ member.status === 'enabled' ? '启用' : '禁用' }}</td>
                    <td>{{ member.boundDevices }}</td>
                    <td>{{ member.role }}</td>
                    <td class="table-actions">
                      <button class="button-secondary" type="button" @click="updateManagedUserStatus(member, member.status === 'enabled' ? 'disabled' : 'enabled')">
                        {{ member.status === 'enabled' ? '禁用' : '启用' }}
                      </button>
                      <button class="button-secondary" type="button" @click="resetManagedUserPassword(member)">重置密码</button>
                      <button class="button-danger" type="button" @click="removeManagedUser(member)">删除用户</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </article>
          </section>

          <section v-else-if="route === '/admin/permissions'" class="page-view">
            <article class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">用户权限管理</p>
                  <h3>普通用户功能授权</h3>
                </div>
                <span>按用户逐项控制</span>
              </div>
              <div class="permission-stack">
                <article v-for="member in normalUsers" :key="`perm-${member.username}`" class="permission-card">
                  <div class="permission-card-head">
                    <strong>{{ member.username }}</strong>
                    <span>{{ member.status === 'enabled' ? '启用中' : '已禁用' }}</span>
                  </div>
                  <div class="permission-grid">
                    <label v-for="(label, key) in USER_PERMISSION_LABELS" :key="`${member.username}-${key}`" class="permission-item">
                      <span>{{ label }}</span>
                      <input
                        :checked="(userPermissions[member.username] || DEFAULT_USER_PERMISSIONS)[key]"
                        type="checkbox"
                        @change="updateUserPermission(member, key, $event.target.checked)"
                      >
                    </label>
                  </div>
                </article>
              </div>
            </article>
          </section>

          <section v-else-if="route === '/admin/devices'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">新增设备</p>
                  <h3>管理员登记设备</h3>
                </div>
                <span>创建设备档案并可直接分配</span>
              </div>
              <div class="admin-form-grid admin-form-grid-2">
                <label class="admin-form-item">
                  <span>设备编号</span>
                  <input v-model="createDeviceForm.deviceId" placeholder="例如 CHICKEN_002">
                </label>
                <label class="admin-form-item">
                  <span>设备名称</span>
                  <input v-model="createDeviceForm.name" placeholder="例如 2 号鸡舍主控">
                </label>
                <label class="admin-form-item">
                  <span>安装位置</span>
                  <input v-model="createDeviceForm.location" placeholder="例如 东区 2 号鸡舍">
                </label>
                <label class="admin-form-item">
                  <span>初始授权用户</span>
                  <select v-model="createDeviceForm.ownerUserIds" class="table-select multi-select" multiple>
                    <option v-for="member in normalUsers" :key="`new-device-owner-${member.id}`" :value="member.id">
                      {{ member.username }}
                    </option>
                  </select>
                </label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" @click="createDevice">添加设备</button>
              </div>
            </article>

            <article class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">设备管理</p>
                  <h3>设备状态总览</h3>
                </div>
                <span>{{ adminDeviceRows.length }} 台设备</span>
              </div>
              <table class="data-table">
                <thead>
                  <tr>
                    <th>设备编号</th>
                    <th>名称</th>
                    <th>在线状态</th>
                    <th>启用状态</th>
                    <th>固件版本</th>
                    <th>已授权用户</th>
                    <th>授权操作</th>
                    <th>OTA 固件</th>
                    <th>最后上线时间</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="device in adminDeviceRows" :key="`mgr-${device.device_id}`">
                    <td>{{ device.device_id }}</td>
                    <td>{{ device.name }}</td>
                    <td>{{ device.online_status }}</td>
                    <td>{{ device.enabled_status }}</td>
                    <td>{{ device.firmware_version }}</td>
                    <td>
                      <div class="authorized-user-list">
                        <span
                          v-for="member in getAuthorizedUserNames(device)"
                          :key="`authorized-${device.device_id}-${member.id}`"
                          class="authorized-user-chip"
                        >
                          {{ member.username }}
                          <button type="button" title="删除授权" @click="removeDeviceAuthorizedUser(device.device_id, member.id)">×</button>
                        </span>
                        <span v-if="getAuthorizedUserNames(device).length === 0" class="muted-text">暂无授权用户</span>
                      </div>
                      <small class="muted-text">共 {{ device.bound_user_count }} 人可同时使用</small>
                    </td>
                    <td>
                      <div class="authorization-add-row">
                        <select v-model="deviceAuthorizedUserDrafts[device.device_id]" class="table-select">
                          <option value="">选择用户</option>
                          <option v-for="member in getAvailableAuthorizationUsers(device)" :key="`grant-${device.device_id}-${member.id}`" :value="member.id">
                            {{ member.username }}
                          </option>
                        </select>
                        <button
                          class="button-secondary"
                          type="button"
                          :disabled="!deviceAuthorizedUserDrafts[device.device_id]"
                          @click="addDeviceAuthorizedUser(device.device_id)"
                        >
                          添加
                        </button>
                      </div>
                    </td>
                    <td>
                      <select v-model="otaDrafts[device.device_id]" class="table-select">
                        <option value="" :disabled="firmwares.length > 0">选择固件</option>
                        <option v-for="firmware in firmwares" :key="`fw-${device.device_id}-${firmware.id}`" :value="firmware.id">
                          {{ firmware.target.toUpperCase() }} {{ firmware.version }}
                        </option>
                      </select>
                    </td>
                    <td>{{ device.last_seen_at }}</td>
                    <td class="table-actions">
                      <button class="button-secondary" type="button" @click="openAdminDeviceDetail(device.device_id)">查看详情</button>
                      <button class="button-secondary" type="button" @click="toggleDeviceAvailability(device)">
                        {{ device.is_enabled ? '禁用' : '启用' }}
                      </button>
                      <button class="button-primary" type="button" :disabled="!firmwares.length" @click="triggerOta(device.device_id, otaDrafts[device.device_id])">
                        OTA升级
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </article>

          </section>

          <section v-else-if="route === '/admin/device-detail'" class="page-view">
            <article v-if="adminDeviceDetail" class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">设备详情</p>
                  <h3>{{ adminDeviceDetail.name }} / {{ adminDeviceDetail.device_id }}</h3>
                </div>
                <div class="action-row">
                  <span>{{ adminDeviceDetail.online_status === 'online' ? '在线' : '离线' }}</span>
                  <button class="button-secondary" type="button" @click="navigate('/admin/devices')">返回设备管理</button>
                </div>
              </div>

              <div class="preset-detail-grid">
                <div class="detail-pill"><span>安装位置</span><strong>{{ adminDeviceDetail.location || '--' }}</strong></div>
                <div class="detail-pill"><span>启用状态</span><strong>{{ adminDeviceDetail.is_enabled ? '启用中' : '已禁用' }}</strong></div>
                <div class="detail-pill"><span>STM32 版本</span><strong>{{ adminDeviceDetail.stm32_version || '--' }}</strong></div>
                <div class="detail-pill"><span>ESP32-S3 版本</span><strong>{{ adminDeviceDetail.esp32_version || '--' }}</strong></div>
                <div class="detail-pill"><span>最后在线</span><strong>{{ formatTimestamp(adminDeviceDetail.last_seen_at) }}</strong></div>
                <div class="detail-pill"><span>最近更新</span><strong>{{ formatTimestamp(adminDeviceDetail.status_updated_at) }}</strong></div>
              </div>

              <div class="status-groups-grid admin-device-detail-grid">
                <article class="detail-subpanel">
                  <div class="panel-head">
                    <div>
                      <p class="section-tag">最近数据</p>
                      <h3>环境与执行状态</h3>
                    </div>
                    <span>{{ formatTimestamp(adminDeviceDetail.status_updated_at) }}</span>
                  </div>
                  <div class="status-card-grid">
                    <div class="status-card"><span>温度</span><strong>{{ formatMetric(adminDeviceDetail.temperature, 2) }}℃</strong></div>
                    <div class="status-card"><span>湿度</span><strong>{{ formatMetric(adminDeviceDetail.humidity, 2) }}%</strong></div>
                    <div class="status-card"><span>光照</span><strong>{{ formatMetric(adminDeviceDetail.light, 0) }} lux</strong></div>
                    <div class="status-card"><span>气压</span><strong>{{ formatPressureHpa(adminDeviceDetail.pressure_pa, 1) }} hPa</strong></div>
                    <div class="status-card"><span>CO2</span><strong>{{ formatMetric(adminDeviceDetail.co2, 0) }} ppm</strong></div>
                    <div class="status-card"><span>NH3</span><strong>{{ formatMetric(adminDeviceDetail.nh3, 1) }} ppm</strong></div>
                    <div class="status-card"><span>风扇</span><strong>{{ numberOrZero(adminDeviceDetail.fan_pwm) }}%</strong></div>
                    <div class="status-card"><span>LED1</span><strong>{{ numberOrZero(adminDeviceDetail.led_pwm1) }}%</strong></div>
                    <div class="status-card"><span>继电器</span><strong>{{ [adminDeviceDetail.relay1, adminDeviceDetail.relay2, adminDeviceDetail.relay3].filter(Boolean).length }}/3</strong></div>
                  </div>
                </article>

                <article class="detail-subpanel">
                  <div class="panel-head">
                    <div>
                      <p class="section-tag">授权用户</p>
                      <h3>设备使用授权关系</h3>
                    </div>
                    <span>{{ adminDetailBindings.length }} 条</span>
                  </div>
                  <div v-if="adminDetailBindings.length === 0" class="blank-message">当前设备还没有授权用户</div>
                  <table v-else class="data-table">
                    <thead>
                      <tr>
                        <th>用户名</th>
                        <th>关系</th>
                        <th>状态</th>
                        <th>更新时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="binding in adminDetailBindings" :key="`binding-${binding.id}`">
                        <td>{{ binding.username || `用户#${binding.user_id}` }}</td>
                        <td>{{ binding.binding_role }}</td>
                        <td>{{ Number(binding.status) === 1 ? '生效中' : '已解除' }}</td>
                        <td>{{ formatTimestamp(binding.updated_at) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </article>
              </div>

              <div class="status-groups-grid admin-device-detail-grid">
                <article class="detail-subpanel">
                  <div class="panel-head">
                    <div>
                      <p class="section-tag">OTA记录</p>
                      <h3>最近升级任务</h3>
                    </div>
                    <span>{{ adminDetailOtaTasks.length }} 条</span>
                  </div>
                  <div v-if="adminDetailOtaTasks.length === 0" class="blank-message">当前设备还没有 OTA 任务</div>
                  <table v-else class="data-table">
                    <thead>
                      <tr>
                        <th>任务号</th>
                        <th>固件</th>
                        <th>状态</th>
                        <th>进度</th>
                        <th>时间</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="task in adminDetailOtaTasks" :key="`detail-ota-${task.id}`">
                        <td>{{ task.task_id }}</td>
                        <td>{{ task.firmware_target?.toUpperCase?.() || '--' }} {{ task.firmware_version || '' }}</td>
                        <td>{{ task.status }}</td>
                        <td>{{ task.progress }}%</td>
                        <td>{{ formatTimestamp(task.created_at || task.started_at) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </article>

                <article class="detail-subpanel">
                  <div class="panel-head">
                    <div>
                      <p class="section-tag">最近报警</p>
                      <h3>设备异常记录</h3>
                    </div>
                    <span>{{ adminDetailRecentAlarms.length }} 条</span>
                  </div>
                  <div v-if="adminDetailRecentAlarms.length === 0" class="blank-message">当前设备还没有报警记录</div>
                  <table v-else class="data-table">
                    <thead>
                      <tr>
                        <th>时间</th>
                        <th>级别</th>
                        <th>指标</th>
                        <th>内容</th>
                        <th>状态</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="alarm in adminDetailRecentAlarms" :key="`device-alarm-${alarm.id}`">
                        <td>{{ formatTimestamp(alarm.occurred_at) }}</td>
                        <td>{{ alarm.level || '--' }}</td>
                        <td>{{ alarm.metric || alarm.alarm_type || '--' }}</td>
                        <td>{{ alarm.message || '--' }}</td>
                        <td>{{ alarm.status || '--' }}</td>
                      </tr>
                    </tbody>
                  </table>
                </article>
              </div>

              <div class="status-groups-grid admin-device-detail-grid">
                <article class="detail-subpanel">
                  <div class="panel-head">
                    <div>
                      <p class="section-tag">最近上传</p>
                      <h3>历史采样</h3>
                    </div>
                    <span>{{ adminDetailRecentHistory.length }} 条</span>
                  </div>
                  <div v-if="adminDetailRecentHistory.length === 0" class="blank-message">当前设备还没有历史采样记录</div>
                  <table v-else class="data-table">
                    <thead>
                      <tr>
                        <th>时间</th>
                        <th>温度</th>
                        <th>湿度</th>
                        <th>CO2</th>
                        <th>NH3</th>
                        <th>风扇</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="record in adminDetailRecentHistory" :key="`history-${record.reported_at}`">
                        <td>{{ formatTimestamp(record.reported_at) }}</td>
                        <td>{{ formatMetric(record.temperature, 2) }}℃</td>
                        <td>{{ formatMetric(record.humidity, 2) }}%</td>
                        <td>{{ formatMetric(record.co2, 0) }} ppm</td>
                        <td>{{ formatMetric(record.nh3, 1) }} ppm</td>
                        <td>{{ numberOrZero(record.fan_pwm) }}%</td>
                      </tr>
                    </tbody>
                  </table>
                </article>

                <article class="detail-subpanel">
                  <div class="panel-head">
                    <div>
                      <p class="section-tag">操作日志</p>
                      <h3>设备管理记录</h3>
                    </div>
                    <span>{{ adminDetailOperationLogs.length }} 条</span>
                  </div>
                  <div v-if="adminDetailOperationLogs.length === 0" class="blank-message">当前设备还没有管理操作记录</div>
                  <div v-else class="log-list">
                    <div v-for="log in adminDetailOperationLogs" :key="`device-log-${log.id}`" class="log-item">
                      <div class="log-dot info"></div>
                      <div class="log-copy">
                        <strong>{{ log.action }}</strong>
                        <p>{{ log.operator || '系统' }} / {{ formatOperationDetail(log.detail) }}</p>
                        <span>{{ formatTimestamp(log.created_at) }}</span>
                      </div>
                    </div>
                  </div>
                </article>
              </div>
            </article>

            <article v-else class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">设备详情</p>
                  <h3>未选择设备</h3>
                </div>
              </div>
              <div class="blank-message">请先在设备管理页选择一台设备查看详情。</div>
              <div class="action-row">
                <button class="button-secondary" type="button" @click="navigate('/admin/devices')">返回设备管理</button>
              </div>
            </article>
          </section>

          <section v-else-if="route === '/admin/invite'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">邀请码管理</p>
                  <h3>当前邀请码</h3>
                </div>
                <span>注册页实时生效</span>
              </div>
              <div class="admin-form-grid">
                <label class="admin-form-item">
                  <span>邀请码</span>
                  <input v-model="systemSettings.inviteCode" placeholder="请输入邀请码">
                </label>
                <div class="action-row">
                  <button class="button-primary" type="button" @click="saveInviteCode">保存邀请码</button>
                </div>
              </div>
            </article>
          </section>

          <section v-else-if="route === '/admin/settings'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">系统设置</p>
                  <h3>核心配置</h3>
                </div>
                <span>数据库配置表</span>
              </div>
              <div class="admin-form-grid admin-form-grid-2">
                <label class="admin-form-item">
                  <span>系统名称</span>
                  <input v-model="systemSettings.systemName" placeholder="系统名称">
                </label>
                <label class="admin-form-item">
                  <span>MQTT 服务器地址</span>
                  <input v-model="systemSettings.mqttServer" placeholder="mqtt://host:port" readonly>
                </label>
                <label class="admin-form-item">
                  <span>数据上传周期（秒）</span>
                  <input v-model="systemSettings.uploadInterval" type="number" min="1">
                </label>
                <label class="admin-form-item">
                  <span>OTA 地址</span>
                  <input v-model="systemSettings.otaUrl" placeholder="https://ota.example.com">
                </label>
                <label class="admin-form-item">
                  <span>设备心跳超时时间（秒）</span>
                  <input v-model="systemSettings.heartbeatTimeout" type="number" min="30">
                </label>
                <label class="admin-form-item">
                  <span>报警阈值模板名称</span>
                  <input v-model="systemSettings.alarmThresholdTemplate" placeholder="模板名称">
                </label>
                <fieldset class="admin-thresholds-fieldset">
                  <legend>报警阈值配置</legend>
                  <p class="admin-thresholds-hint">修改后立即生效，新上报的遥测数据将按新阈值判定报警</p>
                  <div class="admin-thresholds-grid">
                    <div v-for="metric in THRESHOLD_METRICS" :key="metric" class="admin-threshold-row">
                      <span class="admin-threshold-label">{{ THRESHOLD_METRIC_LABELS[metric] }}</span>
                      <label class="admin-threshold-input">
                        <span>预警</span>
                        <input
                          :value="getThresholdValue(metric, 'warning')"
                          @input="setThresholdValue(metric, 'warning', $event)"
                          type="number"
                          min="0"
                          step="0.1"
                          class="input-field"
                        />
                      </label>
                      <label class="admin-threshold-input">
                        <span>严重</span>
                        <input
                          :value="getThresholdValue(metric, 'critical')"
                          @input="setThresholdValue(metric, 'critical', $event)"
                          type="number"
                          min="0"
                          step="0.1"
                          class="input-field"
                        />
                      </label>
                    </div>
                  </div>
                </fieldset>
                <label class="admin-toggle-item">
                  <span>是否开启注册</span>
                  <input v-model="systemSettings.registerEnabled" type="checkbox">
                </label>
                <label class="admin-toggle-item">
                  <span>是否启用演示模式</span>
                  <input v-model="demoMode" type="checkbox">
                </label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" @click="saveSystemSettings">保存系统设置</button>
              </div>
            </article>
          </section>

          <section v-else-if="route === '/admin/ota'" class="page-view">
            <article class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">OTA 管理</p>
                  <h3>升级任务</h3>
                </div>
                <span>{{ otaRecords.length }} 条</span>
              </div>
              <table class="data-table">
                <thead>
                  <tr>
                    <th>任务号</th>
                    <th>固件版本</th>
                    <th>目标设备</th>
                    <th>OTA 状态</th>
                    <th>升级时间</th>
                    <th>升级结果</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="ota in otaRecords" :key="ota.id">
                    <td>{{ ota.task_id }}</td>
                    <td>{{ ota.version }}</td>
                    <td>{{ ota.target }} / {{ ota.device_name }}</td>
                    <td>{{ ota.status }}</td>
                    <td>{{ ota.time }}</td>
                    <td>{{ ota.result }}</td>
                    <td class="table-actions">
                      <button class="button-primary" type="button" :disabled="!ota.firmware_id" @click="triggerOta(ota.target, ota.firmware_id)">再次升级</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </article>
          </section>

          <section v-else-if="route === '/admin/ai-models'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">AI模型管理</p>
                  <h3>供应商与模型配置</h3>
                </div>
                <span>{{ aiModels.length }} 个模型</span>
              </div>
              <div class="admin-form-grid admin-form-grid-2">
                <label class="admin-form-item"><span>供应商</span><input v-model="aiModelForm.provider" placeholder="OpenAI / DeepSeek / Qwen"></label>
                <label class="admin-form-item"><span>显示名称</span><input v-model="aiModelForm.displayName" placeholder="例如 DeepSeek Chat"></label>
                <label class="admin-form-item"><span>Base URL</span><input v-model="aiModelForm.baseUrl" placeholder="https://api.example.com/v1"></label>
                <label class="admin-form-item"><span>模型名称</span><input v-model="aiModelForm.modelName" placeholder="例如 deepseek-chat"></label>
                <label class="admin-form-item">
                  <span>API Key</span>
                  <div class="auth-input-shell">
                    <input v-model="aiModelForm.apiKey" :type="showAiModelKey ? 'text' : 'password'" placeholder="留空则保持原 Key">
                    <button type="button" @click="showAiModelKey = !showAiModelKey">{{ showAiModelKey ? '隐藏' : '显示' }}</button>
                  </div>
                </label>
                <label class="admin-form-item"><span>最大输出 token</span><input v-model="aiModelForm.maxTokens" type="number" min="1"></label>
                <label class="admin-form-item"><span>temperature</span><input v-model="aiModelForm.temperature" type="number" min="0" max="2" step="0.1"></label>
                <label class="admin-form-item"><span>输入单价 / 1K tokens</span><input v-model="aiModelForm.inputTokenPrice" type="number" min="0" step="0.000001" placeholder="例如 0.002"></label>
                <label class="admin-form-item"><span>输出单价 / 1K tokens</span><input v-model="aiModelForm.outputTokenPrice" type="number" min="0" step="0.000001" placeholder="例如 0.008"></label>
                <label class="admin-form-item"><span>备注</span><input v-model="aiModelForm.remark" placeholder="用途说明"></label>
                <label class="admin-toggle-item"><span>启用模型</span><input v-model="aiModelForm.enabled" type="checkbox"></label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" @click="saveAiModel">{{ aiModelForm.id ? '保存模型' : '添加模型' }}</button>
                <button class="button-secondary" type="button" @click="resetAiModelForm">清空表单</button>
              </div>
              <p v-if="aiModelMessage" class="form-message success">{{ aiModelMessage }}</p>
            </article>

            <article class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">模型列表</p>
                  <h3>API Key 仅脱敏显示</h3>
                </div>
              </div>
              <div v-if="aiModels.length === 0" class="blank-message">暂无 AI 模型，请先添加模型配置。</div>
              <table v-else class="data-table">
                <thead><tr><th>供应商</th><th>显示名称</th><th>模型</th><th>Base URL</th><th>API Key</th><th>价格/1K</th><th>状态</th><th>操作</th></tr></thead>
                <tbody>
                  <tr v-for="model in aiModels" :key="model.id">
                    <td>{{ model.provider }}</td>
                    <td>{{ model.displayName }}</td>
                    <td>{{ model.modelName }}</td>
                    <td>{{ model.baseUrl }}</td>
                    <td>{{ model.apiKeyMasked || '--' }}</td>
                    <td>入 {{ model.inputTokenPrice || 0 }} / 出 {{ model.outputTokenPrice || 0 }}</td>
                    <td><span :class="['badge', model.enabled ? 'ok' : 'offline']">{{ model.enabled ? '启用' : '禁用' }}</span></td>
                    <td class="table-actions">
                      <button class="button-secondary" type="button" @click="testAiModel(model)">测试连接</button>
                      <button class="button-secondary" type="button" @click="editAiModel(model)">编辑</button>
                      <button class="button-danger" type="button" @click="removeAiModel(model)">删除</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </article>
          </section>

          <section v-else-if="route === '/admin/ai-assistants'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head"><div><p class="section-tag">AI助手管理</p><h3>创建面向业务的助手</h3></div><span>{{ aiAssistants.length }} 个助手</span></div>
              <div class="admin-form-grid admin-form-grid-2">
                <label class="admin-form-item"><span>助手名称</span><input v-model="aiAssistantForm.assistantName" placeholder="例如 鸡舍环境分析助手"></label>
                <label class="admin-form-item">
                  <span>绑定模型</span>
                  <select v-model="aiAssistantForm.modelId">
                    <option value="">请选择模型</option>
                    <option v-for="model in aiModels" :key="`assistant-model-${model.id}`" :value="model.id">{{ model.displayName }} / {{ model.modelName }}</option>
                  </select>
                </label>
                <label class="admin-form-item">
                  <span>助手类型</span>
                  <select v-model="aiAssistantForm.assistantType">
                    <option v-for="type in AI_ASSISTANT_TYPES" :key="type" :value="type">{{ type }}</option>
                  </select>
                </label>
                <label class="admin-toggle-item"><span>启用助手</span><input v-model="aiAssistantForm.enabled" type="checkbox"></label>
              </div>
              <label class="ai-wide-field">
                <span>系统提示词</span>
                <textarea v-model="aiAssistantForm.systemPrompt" rows="5" placeholder="定义助手职责、回答边界和安全要求"></textarea>
              </label>
              <div class="permission-grid">
                <label class="permission-item"><span>读取设备数据</span><input v-model="aiAssistantForm.canReadDeviceData" type="checkbox"></label>
                <label class="permission-item"><span>读取报警记录</span><input v-model="aiAssistantForm.canReadAlarmData" type="checkbox"></label>
                <label class="permission-item"><span>读取历史曲线</span><input v-model="aiAssistantForm.canReadHistoryData" type="checkbox"></label>
                <label class="permission-item"><span>执行控制（第一版禁用）</span><input v-model="aiAssistantForm.canControlDevice" type="checkbox" disabled></label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" @click="saveAiAssistant">{{ aiAssistantForm.id ? '保存助手' : '创建助手' }}</button>
                <button class="button-secondary" type="button" @click="resetAiAssistantForm">清空表单</button>
              </div>
              <p v-if="aiAssistantMessage" class="form-message success">{{ aiAssistantMessage }}</p>
            </article>

            <article class="panel">
              <div class="panel-head"><div><p class="section-tag">助手列表</p><h3>模型绑定与权限</h3></div></div>
              <div v-if="aiAssistants.length === 0" class="blank-message">暂无 AI 助手。</div>
              <table v-else class="data-table">
                <thead><tr><th>助手</th><th>类型</th><th>绑定模型</th><th>设备/报警/历史</th><th>控制</th><th>状态</th><th>操作</th></tr></thead>
                <tbody>
                  <tr v-for="assistant in aiAssistants" :key="assistant.id">
                    <td>{{ assistant.assistantName }}</td>
                    <td>{{ assistant.assistantType }}</td>
                    <td>{{ assistant.modelDisplayName || assistant.modelName || '--' }}</td>
                    <td>{{ assistant.canReadDeviceData ? '设备' : '-' }} / {{ assistant.canReadAlarmData ? '报警' : '-' }} / {{ assistant.canReadHistoryData ? '历史' : '-' }}</td>
                    <td><span class="badge offline">禁止</span></td>
                    <td><span :class="['badge', assistant.enabled ? 'ok' : 'offline']">{{ assistant.enabled ? '启用' : '禁用' }}</span></td>
                    <td class="table-actions">
                      <button class="button-secondary" type="button" @click="editAiAssistant(assistant)">编辑</button>
                      <button class="button-danger" type="button" @click="removeAiAssistant(assistant)">删除</button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </article>
          </section>

          <section v-else-if="route === '/admin/ai-assignments'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head"><div><p class="section-tag">AI分配管理</p><h3>给普通用户授权 AI 助手</h3></div><span>{{ aiAssignments.length }} 条分配</span></div>
              <div class="admin-form-grid admin-form-grid-2">
                <label class="admin-form-item"><span>用户</span><select v-model="aiAssignmentForm.userId"><option value="">请选择用户</option><option v-for="member in normalUsers" :key="`ai-user-${member.id}`" :value="member.id">{{ member.username }}</option></select></label>
                <label class="admin-form-item"><span>AI助手</span><select v-model="aiAssignmentForm.assistantId"><option value="">请选择助手</option><option v-for="assistant in aiAssistants" :key="`ai-assistant-${assistant.id}`" :value="assistant.id">{{ assistant.assistantName }}</option></select></label>
                <label class="admin-form-item"><span>每日限制</span><input v-model="aiAssignmentForm.dailyLimit" type="number" min="1"></label>
                <label class="admin-form-item"><span>每月限制</span><input v-model="aiAssignmentForm.monthlyLimit" type="number" min="1"></label>
                <label class="admin-toggle-item"><span>启用分配</span><input v-model="aiAssignmentForm.enabled" type="checkbox"></label>
                <label class="admin-toggle-item"><span>允许设备上下文</span><input v-model="aiAssignmentForm.allowDeviceContext" type="checkbox"></label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" @click="saveAiAssignment">{{ aiAssignmentForm.id ? '保存分配' : '分配助手' }}</button>
                <button class="button-secondary" type="button" @click="resetAiAssignmentForm">清空表单</button>
              </div>
              <p v-if="aiAssignmentMessage" class="form-message success">{{ aiAssignmentMessage }}</p>
            </article>

            <article class="panel">
              <div class="panel-head"><div><p class="section-tag">分配列表</p><h3>用户可用 AI 助手</h3></div></div>
              <div v-if="aiAssignments.length === 0" class="blank-message">暂无 AI 分配。</div>
              <table v-else class="data-table">
                <thead><tr><th>用户</th><th>AI助手</th><th>模型</th><th>限制</th><th>设备上下文</th><th>状态</th><th>分配时间</th><th>操作</th></tr></thead>
                <tbody>
                  <tr v-for="assignment in aiAssignments" :key="assignment.id">
                    <td>{{ assignment.username }}</td>
                    <td>{{ assignment.assistantName }}</td>
                    <td>{{ assignment.provider }} / {{ assignment.modelName }}</td>
                    <td>{{ assignment.dailyLimit }}/日，{{ assignment.monthlyLimit }}/月</td>
                    <td>{{ assignment.allowDeviceContext ? '允许' : '禁止' }}</td>
                    <td><span :class="['badge', assignment.enabled ? 'ok' : 'offline']">{{ assignment.enabled ? '启用' : '禁用' }}</span></td>
                    <td>{{ formatTimestamp(assignment.assignedAt) }}</td>
                    <td class="table-actions"><button class="button-secondary" type="button" @click="editAiAssignment(assignment)">编辑</button><button class="button-danger" type="button" @click="removeAiAssignment(assignment)">删除</button></td>
                  </tr>
                </tbody>
              </table>
            </article>
          </section>

          <section v-else-if="route === '/admin/ai-logs'" class="page-view">
            <article class="panel">
              <div class="panel-head"><div><p class="section-tag">AI调用日志</p><h3>全部用户 AI 调用记录</h3></div><span>{{ aiCallLogs.length }} 条</span></div>
              <div v-if="aiCallLogs.length === 0" class="blank-message">暂无 AI 调用日志。</div>
              <table v-else class="data-table">
                <thead><tr><th>用户</th><th>助手</th><th>模型</th><th>问题</th><th>回答摘要</th><th>Token</th><th>费用</th><th>状态</th><th>时间</th></tr></thead>
                <tbody>
                  <tr v-for="log in aiCallLogs" :key="log.id">
                    <td>{{ log.username || '--' }}</td>
                    <td>{{ log.assistant_name || '--' }}</td>
                    <td>{{ log.provider || '--' }} / {{ log.model_name || '--' }}</td>
                    <td>{{ log.question }}</td>
                    <td>{{ log.answer_summary }}</td>
                    <td>入 {{ log.prompt_tokens || 0 }} / 出 {{ log.completion_tokens || 0 }} / 总 {{ log.token_usage || 0 }}</td>
                    <td>{{ Number(log.total_cost || 0).toFixed(6) }}</td>
                    <td><span :class="['badge', log.success ? 'ok' : 'danger']">{{ log.success ? '成功' : '失败' }}</span></td>
                    <td>{{ formatTimestamp(log.created_at) }}</td>
                  </tr>
                </tbody>
              </table>
            </article>
          </section>

          <section v-else-if="route === '/admin/params'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">关键参数配置</p>
                  <h3>阈值与心跳策略</h3>
                </div>
                <span>管理员专用</span>
              </div>
              <div class="preset-detail-grid">
                <div class="detail-pill"><span>阈值模板</span><strong>{{ adminAlarmTemplate }}</strong></div>
                <div class="detail-pill"><span>心跳超时</span><strong>{{ systemSettings.heartbeatTimeout }} 秒</strong></div>
                <div class="detail-pill"><span>上传周期</span><strong>{{ systemSettings.uploadInterval }} 秒</strong></div>
                <div class="detail-pill"><span>注册状态</span><strong>{{ registerEnabled ? '允许注册' : '关闭注册' }}</strong></div>
              </div>
            </article>
          </section>

          <section v-else-if="route === '/admin/logs'" class="page-view">
            <article class="panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">操作日志</p>
                  <h3>最近管理操作</h3>
                </div>
                <span>{{ operationLogs.length }} 条</span>
              </div>
              <div v-if="operationLogs.length === 0" class="blank-message">当前没有管理操作记录</div>
              <div v-else class="log-list">
                <div v-for="log in operationLogs" :key="log.id" class="log-item">
                  <div class="log-dot" :class="log.tone"></div>
                  <div class="log-copy">
                    <strong>{{ log.title }}</strong>
                    <p>{{ log.detail }}</p>
                    <span>{{ log.time }}</span>
                  </div>
                </div>
              </div>
            </article>
          </section>

          <section v-else-if="route === '/admin/profile'" class="page-view">
            <article class="panel admin-form-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">个人信息</p>
                  <h3>管理员账号</h3>
                </div>
                <span>{{ currentUserName }}</span>
              </div>
              <div class="preset-detail-grid">
                <div class="detail-pill"><span>用户名</span><strong>{{ currentUserName }}</strong></div>
                <div class="detail-pill"><span>角色</span><strong>{{ roleLabel }}</strong></div>
                <div class="detail-pill"><span>账号类型</span><strong>管理员账户</strong></div>
              </div>

              <div class="admin-form-grid admin-form-grid-2">
                <label class="admin-form-item">
                  <span>新用户名</span>
                  <input v-model="profileForm.username" autocomplete="username" placeholder="请输入新用户名">
                </label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" @click="submitProfileUpdate">保存用户名</button>
              </div>
              <p v-if="profileError" class="form-message error">{{ profileError }}</p>
              <p v-if="profileMessage" class="form-message success">{{ profileMessage }}</p>
            </article>

            <article class="panel admin-form-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">密码安全</p>
                  <h3>修改登录密码</h3>
                </div>
                <span>至少 6 位</span>
              </div>

              <div class="admin-form-grid">
                <label class="admin-form-item">
                  <span>当前密码</span>
                  <div class="auth-input-shell">
                    <input v-model="passwordForm.currentPassword" :type="currentPasswordVisible ? 'text' : 'password'" autocomplete="current-password" placeholder="请输入当前密码">
                    <button class="auth-input-action" type="button" :aria-label="currentPasswordVisible ? '隐藏密码' : '显示密码'" @click="currentPasswordVisible = !currentPasswordVisible">
                      <component :is="currentPasswordVisible ? EyeOff : Eye" :size="18" />
                    </button>
                  </div>
                </label>
                <label class="admin-form-item">
                  <span>新密码</span>
                  <div class="auth-input-shell">
                    <input v-model="passwordForm.newPassword" :type="newPasswordVisible ? 'text' : 'password'" autocomplete="new-password" placeholder="请输入新密码">
                    <button class="auth-input-action" type="button" :aria-label="newPasswordVisible ? '隐藏密码' : '显示密码'" @click="newPasswordVisible = !newPasswordVisible">
                      <component :is="newPasswordVisible ? EyeOff : Eye" :size="18" />
                    </button>
                  </div>
                </label>
                <label class="admin-form-item">
                  <span>确认新密码</span>
                  <div class="auth-input-shell">
                    <input v-model="passwordForm.confirmPassword" :type="confirmPasswordVisible ? 'text' : 'password'" autocomplete="new-password" placeholder="请再次输入新密码">
                    <button class="auth-input-action" type="button" :aria-label="confirmPasswordVisible ? '隐藏密码' : '显示密码'" @click="confirmPasswordVisible = !confirmPasswordVisible">
                      <component :is="confirmPasswordVisible ? EyeOff : Eye" :size="18" />
                    </button>
                  </div>
                </label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" @click="submitPasswordUpdate">更新密码</button>
              </div>
              <p v-if="passwordError" class="form-message error">{{ passwordError }}</p>
              <p v-if="passwordMessage" class="form-message success">{{ passwordMessage }}</p>
            </article>
          </section>
        </section>

        <section v-else-if="route === '/dashboard'" class="page-view">
          <section class="dashboard-shell">
          <article class="hero-banner dashboard-hero">
            <div class="hero-copy">
              <p class="section-tag">系统横幅</p>
              <h2>智能鸡舍环境监控总览</h2>
              <p class="hero-description">
                面向温湿度、气体浓度、光照与设备联动的工业物联网监控界面。
                当前设备编号 {{ activeDeviceId }}，{{ dashboardNotice.title }}。
              </p>
              <div class="hero-meta">
                <span v-if="currentRole === 'user' && selectableDevices.length">我的设备：{{ selectableDevices.length }} 台</span>
                <span>当前用户：{{ currentUserName }}</span>
                <span>数据状态：{{ hasRealtimeData ? '实时' : hasStatusSnapshot ? '历史快照' : '暂无数据' }}</span>
                <span>最近更新：{{ formatTimestamp(status.updated_at) }}</span>
              </div>
              <div class="dashboard-hero-badges">
                <div v-for="badge in dashboardHeroBadges" :key="badge.label" :class="['dashboard-hero-badge', badge.tone]">
                  <span>{{ badge.label }}</span>
                  <strong>{{ badge.value }}</strong>
                  <em v-if="badge.detail">{{ badge.detail }}</em>
                </div>
              </div>
            </div>

            <div class="hero-highlight">
              <div class="hero-highlight-item">
                <span>当前运行模式</span>
                <strong>{{ deviceRunModeLabel }}</strong>
                <em :class="deviceRunMode === 'preset' ? 'ok' : 'info'">{{ hasRealtimeData ? '设备实时同步' : '状态快照' }}</em>
              </div>
              <div class="hero-highlight-item">
                <span>预设方案</span>
                <strong>{{ activePresetDisplayName }}</strong>
                <em :class="deviceRunMode === 'preset' ? 'ok' : 'info'">{{ deviceRunMode === 'preset' ? '正在执行' : '当前未启用' }}</em>
              </div>
            </div>
          </article>

            <section class="overview-metric-grid">
              <article v-for="item in overviewMetricCards" :key="item.label" :class="['overview-metric-card', item.tone]">
                <span>{{ item.label }}</span>
                <strong>{{ item.value }}</strong>
                <em>{{ TONE_LABELS[item.tone] || item.tone }}</em>
                <p v-if="item.detail">{{ item.detail }}</p>
              </article>
            </section>

            <section class="dashboard-content-grid">
          <section class="dashboard-grid">
            <article class="panel env-panel span-8">
              <div class="panel-head">
                <div>
                  <p class="section-tag">环境数据</p>
                  <h3>核心环境指标</h3>
                </div>
                <span>{{ hasRealtimeData ? '实时采集' : hasStatusSnapshot ? '历史快照' : '等待上报' }}</span>
              </div>
              <div class="env-card-grid">
                <article v-for="card in envMetricCards" :key="card.key" :class="['metric-card', card.tone]">
                  <div class="metric-card-top">
                    <div>
                      <p>{{ card.label }}</p>
                      <strong>{{ card.value }}<small>{{ card.unit }}</small></strong>
                    </div>
                    <div class="metric-icon">
                      <component :is="card.icon" :size="22" />
                    </div>
                  </div>
                  <div class="metric-meta">
                    <span :class="['metric-status', card.tone]">状态：{{ card.statusLabel }}</span>
                    <span class="metric-trend">
                      <component :is="card.trendDirection >= 0 ? TrendingUp : TrendingDown" :size="14" />
                      {{ card.trendText }}
                    </span>
                  </div>
                </article>
              </div>
            </article>

            <article class="panel span-4">
              <div class="panel-head">
                <div>
                  <p class="section-tag">设备状态</p>
                  <h3>执行与网络</h3>
                </div>
                <span>{{ hasRealtimeData ? '联动概览' : hasStatusSnapshot ? '快照概览' : '暂无状态' }}</span>
              </div>
              <div class="device-card-grid">
                <div v-for="card in deviceStatusCards" :key="card.label" class="device-status-card">
                  <div class="device-status-top">
                    <component :is="card.icon" :size="18" />
                    <span :class="['metric-status', card.tone]">{{ TONE_LABELS[card.tone] }}</span>
                  </div>
                  <strong>{{ card.label }}</strong>
                  <div class="device-status-value">{{ card.value }}</div>
                  <p>{{ card.detail }}</p>
                </div>
              </div>
            </article>

            <article class="panel span-4">
              <div class="panel-head">
                <div>
                  <p class="section-tag">扩展环境</p>
                  <h3>室外与空气</h3>
                </div>
                <span>{{ hasStatusSnapshot ? '状态快照' : '等待上报' }}</span>
              </div>
              <div class="status-card-grid">
                <div v-for="item in dashboardExtraMetrics" :key="item.label" class="status-card">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                  <em :class="item.tone">{{ TONE_LABELS[item.tone] }}</em>
                </div>
              </div>
            </article>

            <article class="panel span-4">
              <div class="panel-head">
                <div>
                  <p class="section-tag">运行状态</p>
                  <h3>模式与存储</h3>
                </div>
                <span>{{ deviceRunModeLabel }}</span>
              </div>
              <div class="system-state-grid">
                <div v-for="item in dashboardRunStatusItems" :key="item.label" class="system-state-card">
                  <component :is="item.icon" :size="18" />
                  <div>
                    <span>{{ item.label }}</span>
                    <strong>{{ item.value }}</strong>
                  </div>
                  <em :class="item.tone">{{ TONE_LABELS[item.tone] }}</em>
                </div>
              </div>
            </article>

            <article class="panel span-4">
              <div class="panel-head">
                <div>
                  <p class="section-tag">执行明细</p>
                  <h3>LED 与继电器</h3>
                </div>
                <span>{{ status.run_mode || 'manual' }}</span>
              </div>
              <div class="status-card-grid compact-status-grid">
                <div v-for="item in dashboardActuatorDetails" :key="item.label" class="status-card">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                  <em :class="item.tone">{{ TONE_LABELS[item.tone] }}</em>
                </div>
              </div>
            </article>

          </section>
            </section>
          </section>
        </section>

        <section v-else-if="route === '/realtime'" class="page-view">
          <section class="status-groups-grid">
            <article class="panel status-group-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">环境传感器</p>
                  <h3>环境采集</h3>
                </div>
                <span>{{ formatTimestamp(status.updated_at) }}</span>
              </div>
              <div class="status-card-grid">
                <div v-for="item in sensorStatusItems" :key="item.label" class="status-card">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                  <em :class="item.tone">{{ TONE_LABELS[item.tone] }}</em>
                </div>
              </div>
            </article>

            <article class="panel status-group-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">执行设备</p>
                  <h3>联动输出</h3>
                </div>
                <span>{{ status.run_mode || 'auto' }}</span>
              </div>
              <div class="status-card-grid">
                <div v-for="item in actuatorStatusItems" :key="item.label" class="status-card">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                  <em :class="item.tone">{{ TONE_LABELS[item.tone] }}</em>
                </div>
              </div>
            </article>

            <article class="panel status-group-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">系统状态</p>
                  <h3>控制与存储</h3>
                </div>
                <span>边缘主机</span>
              </div>
              <div class="system-state-grid">
                <div v-for="item in systemStatusItems" :key="item.label" class="system-state-card">
                  <component :is="item.icon" :size="18" />
                  <div>
                    <span>{{ item.label }}</span>
                    <strong>{{ item.value }}</strong>
                  </div>
                  <em :class="item.tone">{{ TONE_LABELS[item.tone] }}</em>
                </div>
              </div>
            </article>
          </section>
        </section>

        <section v-else-if="route === '/charts'" class="page-view">
          <article class="panel chart-toolbar-panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">环境曲线</p>
                <h3>分类型趋势分析</h3>
              </div>
              <span>{{ filteredChartRecords.length ? `${filteredChartRecords.length} 条记录` : '暂无记录' }}</span>
            </div>
            <div class="chart-toolbar">
              <div class="chart-filter-group">
                <span>时间范围</span>
                <div class="chart-filter-list">
                  <button
                    v-for="option in chartRangeOptions"
                    :key="option.value"
                    :class="option.value === chartRange ? 'filter-chip active' : 'filter-chip'"
                    type="button"
                    @click="chartRange = option.value"
                  >
                    {{ option.label }}
                  </button>
                </div>
              </div>

              <div class="chart-filter-group">
                <span>数据类型</span>
                <div class="chart-filter-list">
                  <button
                    v-for="option in chartCategoryOptions"
                    :key="option.value"
                    :class="option.value === chartCategory ? 'filter-chip active' : 'filter-chip'"
                    type="button"
                    @click="chartCategory = option.value"
                  >
                    {{ option.label }}
                  </button>
                </div>
              </div>

              <div class="chart-toolbar-actions">
                <button
                  :class="demoMode ? 'button-danger' : 'button-secondary'"
                  type="button"
                  @click="demoMode = !demoMode"
                >
                  {{ demoMode ? '关闭演示模式' : '演示模式 Demo Mode' }}
                </button>
                <button class="button-secondary" type="button" @click="refresh">
                  <RefreshCw :size="16" />
                  刷新
                </button>
                <button class="button-primary" type="button" :disabled="!hasVisibleChartData" @click="exportChartData">
                  <Download :size="16" />
                  导出数据
                </button>
              </div>
            </div>
          </article>

          <article class="panel chart-notice-panel" :data-tone="chartPageNotice.tone">
            <div class="chart-notice">
              <div class="chart-notice-icon" :class="chartPageNotice.tone">
                <AlertTriangle :size="18" />
              </div>
              <div class="chart-notice-copy">
                <strong>{{ chartPageNotice.title }}</strong>
                <p>{{ chartPageNotice.description }}</p>
              </div>
            </div>
          </article>

          <section class="chart-grid">
            <article v-if="shouldShowChart('temperature')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">温度</p>
                  <h3>鸡舍温度趋势</h3>
                </div>
                <span :class="['chart-tone-tag', temperatureSummary.tone]">{{ temperatureSummary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(temperatureSummary)" :key="`temp-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="temperatureChartHasData" ref="tempChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.temperature.lead }}</p>
                <span>{{ chartEmptyStates.temperature.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('temperature')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">温度</p>
                  <h3>室外温度趋势</h3>
                </div>
                <span :class="['chart-tone-tag', outdoorTempSummary.tone]">{{ outdoorTempSummary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(outdoorTempSummary)" :key="`outdoor-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="outdoorTempChartHasData" ref="outdoorTempChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.ds18b20.lead }}</p>
                <span>{{ chartEmptyStates.ds18b20.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('humidity')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">湿度</p>
                  <h3>湿度趋势</h3>
                </div>
                <span :class="['chart-tone-tag', humiditySummary.tone]">{{ humiditySummary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(humiditySummary)" :key="`hum-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="humidityChartHasData" ref="humidityChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.humidity.lead }}</p>
                <span>{{ chartEmptyStates.humidity.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('light')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">光照</p>
                  <h3>光照强度趋势</h3>
                </div>
                <span :class="['chart-tone-tag', lightSummary.tone]">{{ lightSummary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(lightSummary)" :key="`light-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="lightChartHasData" ref="lightChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.light.lead }}</p>
                <span>{{ chartEmptyStates.light.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('air')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">空气质量</p>
                  <h3>大气压趋势</h3>
                </div>
                <span :class="['chart-tone-tag', pressureSummary.tone]">{{ pressureSummary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(pressureSummary)" :key="`pressure-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="pressureChartHasData" ref="pressureChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.pressure_pa.lead }}</p>
                <span>{{ chartEmptyStates.pressure_pa.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('air')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">空气质量</p>
                  <h3>CO2 浓度趋势</h3>
                </div>
                <span :class="['chart-tone-tag', co2Summary.tone]">{{ co2Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(co2Summary)" :key="`co2-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="co2ChartHasData" ref="co2ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.co2.lead }}</p>
                <span>{{ chartEmptyStates.co2.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('air')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">空气质量</p>
                  <h3>NH3 浓度趋势</h3>
                </div>
                <span :class="['chart-tone-tag', nh3Summary.tone]">{{ nh3Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(nh3Summary)" :key="`nh3-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="nh3ChartHasData" ref="nh3ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.nh3.lead }}</p>
                <span>{{ chartEmptyStates.nh3.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('actuator')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">执行设备</p>
                  <h3>风扇PWM输出趋势</h3>
                </div>
                <span :class="['chart-tone-tag', fanSummary.tone]">{{ fanSummary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(fanSummary)" :key="`fan-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="fanChartHasData" ref="fanChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.fan_pwm.lead }}</p>
                <span>{{ chartEmptyStates.fan_pwm.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('actuator')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">执行设备</p>
                  <h3>LED1 输出趋势</h3>
                </div>
                <span :class="['chart-tone-tag', led1Summary.tone]">{{ led1Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(led1Summary)" :key="`led1-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="led1ChartHasData" ref="led1ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.led_pwm1.lead }}</p>
                <span>{{ chartEmptyStates.led_pwm1.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('actuator')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">执行设备</p>
                  <h3>LED2 输出趋势</h3>
                </div>
                <span :class="['chart-tone-tag', led2Summary.tone]">{{ led2Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(led2Summary)" :key="`led2-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="led2ChartHasData" ref="led2ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.led_pwm2.lead }}</p>
                <span>{{ chartEmptyStates.led_pwm2.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('actuator')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">执行设备</p>
                  <h3>LED3 输出趋势</h3>
                </div>
                <span :class="['chart-tone-tag', led3Summary.tone]">{{ led3Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(led3Summary)" :key="`led3-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="led3ChartHasData" ref="led3ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.led_pwm3.lead }}</p>
                <span>{{ chartEmptyStates.led_pwm3.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('relay')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">继电器</p>
                  <h3>继电器1 状态时间线</h3>
                </div>
                <span :class="['chart-tone-tag', relay1Summary.tone]">{{ relay1Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(relay1Summary)" :key="`relay1-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="relay1ChartHasData" ref="relay1ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.relay1.lead }}</p>
                <span>{{ chartEmptyStates.relay1.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('relay')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">继电器</p>
                  <h3>继电器2 状态时间线</h3>
                </div>
                <span :class="['chart-tone-tag', relay2Summary.tone]">{{ relay2Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(relay2Summary)" :key="`relay2-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="relay2ChartHasData" ref="relay2ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.relay2.lead }}</p>
                <span>{{ chartEmptyStates.relay2.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>

            <article v-if="shouldShowChart('relay')" class="panel chart-detail-card chart-span-6">
              <div class="panel-head chart-card-head">
                <div>
                  <p class="section-tag">继电器</p>
                  <h3>继电器3 状态时间线</h3>
                </div>
                <span :class="['chart-tone-tag', relay3Summary.tone]">{{ relay3Summary.threshold }}</span>
              </div>
              <div class="chart-summary-grid">
                <div v-for="item in summaryItems(relay3Summary)" :key="`relay3-${item.label}`" class="chart-summary-item">
                  <span>{{ item.label }}</span>
                  <strong>{{ item.value }}</strong>
                </div>
              </div>
              <div v-if="relay3ChartHasData" ref="relay3ChartEl" class="chart detail-chart"></div>
              <div v-else class="chart-empty-state">
                <div class="chart-empty-icon"><AlertTriangle :size="22" /></div>
                <strong>暂无数据</strong>
                <p>{{ chartEmptyStates.relay3.lead }}</p>
                <span>{{ chartEmptyStates.relay3.detail }}</span>
                <div class="chart-empty-actions">
                  <button class="button-secondary" type="button" @click="refresh">刷新数据</button>
                  <button class="button-primary" type="button" @click="navigate('/dashboard')">返回总览</button>
                </div>
              </div>
            </article>
          </section>
        </section>

        <section v-else-if="route === '/reports'" class="page-view report-shell">
          <article class="panel report-hero">
            <div>
              <p class="section-tag">数据报表</p>
              <h3>鸡舍运行日报</h3>
              <p>按北京时间汇总当天环境、执行器和报警记录，用于巡检复盘和数据留档。</p>
            </div>
            <div class="report-toolbar">
              <label>
                <span>报表日期</span>
                <input v-model="reportDate" type="date" class="input-field">
              </label>
              <button class="button-secondary" type="button" :disabled="reportLoading" @click="loadDailyReport">
                <RefreshCw :size="16" />
                {{ reportLoading ? '生成中...' : '刷新报表' }}
              </button>
              <button class="button-primary" type="button" :disabled="!reportHasData" @click="exportDailyReportCsv">
                <Download :size="16" />
                导出 CSV
              </button>
            </div>
          </article>

          <div v-if="reportError" class="notice-banner">{{ reportError }}</div>

          <section class="report-summary-grid">
            <article v-for="item in reportSummaryCards" :key="item.label" :class="['report-summary-card', item.tone]">
              <span>{{ item.label }}</span>
              <strong>{{ item.value }}</strong>
              <p>{{ item.detail }}</p>
            </article>
          </section>

          <section v-if="!reportHasData" class="panel report-empty">
            <div class="chart-empty-icon"><FileText :size="24" /></div>
            <strong>{{ reportLoading ? '正在生成日报表' : '当天暂无可统计数据' }}</strong>
            <p>设备上报后会自动形成日报，可切换日期查看历史记录。</p>
          </section>

          <template v-else>
          <section class="report-content-grid">
            <article class="panel report-chart-card report-wide">
              <div class="panel-head">
                <div>
                  <p class="section-tag">环境趋势</p>
                  <h3>温度 / 湿度 / 光照</h3>
                </div>
                <span>{{ dailyReport?.sample_count || 0 }} 条采样</span>
              </div>
              <div ref="reportEnvChartEl" class="chart report-chart"></div>
            </article>

            <article class="panel report-chart-card">
              <div class="panel-head">
                <div>
                  <p class="section-tag">执行器</p>
                  <h3>风扇 / LED / 继电器</h3>
                </div>
              </div>
              <div ref="reportActuatorChartEl" class="chart report-chart"></div>
            </article>

            <article class="panel report-side-card">
              <div class="panel-head">
                <div>
                  <p class="section-tag">继电器开启时长</p>
                  <h3>当日累计</h3>
                </div>
              </div>
              <div class="report-relay-list">
                <div v-for="relay in reportRelayRows" :key="relay.label" class="report-relay-row">
                  <span>{{ relay.label }}</span>
                  <div><i :style="{ width: `${Math.min(100, relay.value / 14.4)}%` }"></i></div>
                  <strong>{{ relay.value.toFixed(1) }} 分钟</strong>
                </div>
              </div>
            </article>

            <article class="panel report-chart-card">
              <div class="panel-head">
                <div>
                  <p class="section-tag">报警统计</p>
                  <h3>分类分布</h3>
                </div>
                <span>{{ dailyReport?.alarms?.total || 0 }} 条</span>
              </div>
              <div ref="reportAlarmChartEl" class="chart report-chart"></div>
            </article>

            <article class="panel report-side-card">
              <div class="panel-head">
                <div>
                  <p class="section-tag">最近报警</p>
                  <h3>处理状态</h3>
                </div>
              </div>
              <div v-if="dailyReport?.alarms?.recent?.length" class="report-alarm-list">
                <div v-for="alarm in dailyReport.alarms.recent" :key="`${alarm.metric}-${alarm.occurred_at}`" class="report-alarm-row">
                  <span :class="['metric-status', alarmStatusTone(alarm.status)]">{{ alarmStatusLabel(alarm.status) }}</span>
                  <strong>{{ alarmMetricLabel(alarm.metric) }}</strong>
                  <small>{{ formatTimestamp(alarm.occurred_at) }}</small>
                </div>
              </div>
              <div v-else class="report-quiet-state">
                <ShieldCheck :size="22" />
                <strong>当天无报警</strong>
                <span>运行记录保持稳定。</span>
              </div>
            </article>
          </section>
          <article class="panel report-detail-panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">详细区</p>
                <h3>采样、继电器与报警明细</h3>
              </div>
              <span>{{ dailyReport?.latest ? formatTimestamp(dailyReport.latest.reported_at) : '--' }}</span>
            </div>
            <div class="report-detail-grid">
              <section class="report-detail-block">
                <strong>最新采样</strong>
                <div class="report-detail-list">
                  <div class="report-detail-row"><span>上报时间</span><em>{{ dailyReport?.latest ? formatTimestamp(dailyReport.latest.reported_at) : '--' }}</em></div>
                  <div class="report-detail-row"><span>温度</span><em>{{ formatReportValue(dailyReport?.latest?.temperature, '℃', 1) }}</em></div>
                  <div class="report-detail-row"><span>湿度</span><em>{{ formatReportValue(dailyReport?.latest?.humidity, '%RH', 1) }}</em></div>
                  <div class="report-detail-row"><span>光照</span><em>{{ formatReportValue(dailyReport?.latest?.light, ' lux', 0) }}</em></div>
                  <div class="report-detail-row"><span>气压</span><em>{{ formatPressureReportValue(dailyReport?.latest?.pressure_pa, ' hPa', 1) }}</em></div>
                </div>
              </section>
              <section class="report-detail-block">
                <strong>继电器累计</strong>
                <div class="report-detail-list">
                  <div v-for="relay in reportRelayRows" :key="`detail-${relay.label}`" class="report-detail-row">
                    <span>{{ relay.label }}</span>
                    <em>{{ relay.value.toFixed(1) }} 分钟</em>
                  </div>
                </div>
              </section>
              <section class="report-detail-block">
                <strong>报警指标</strong>
                <div v-if="reportAlarmMetricRows.length" class="report-detail-list">
                  <div v-for="metric in reportAlarmMetricRows" :key="`detail-${metric.label}`" class="report-detail-row">
                    <span>{{ metric.label }}</span>
                    <em>{{ metric.value }} 条</em>
                  </div>
                </div>
                <div v-else class="report-detail-empty">当天暂无报警指标记录</div>
              </section>
            </div>
          </article>
          </template>
        </section>

        <section v-else-if="normalizedRoute === '/presets'" class="page-view preset-page-view">
          <article class="panel preset-highlight">
            <div>
              <p class="section-tag">当前启用方案</p>
              <h3>{{ currentPreset.name }}</h3>
              <p>{{ currentPreset.description }}</p>
            </div>
          </article>

          <div class="preset-mode-actions action-row wrap">
            <button
              :class="presetPaused ? 'button-secondary preset-pause-button' : 'button-danger preset-pause-button'"
              type="button"
              :disabled="!presetModeActive || manualModeSwitching"
              @click="presetPaused ? resumeCurrentPreset() : pauseCurrentPreset()"
            >
              {{ manualModeSwitching ? (presetPaused ? '恢复中' : '暂停中') : presetPaused ? '▶ 恢复预设调节' : '⏸ 暂停预设调节' }}
            </button>
          </div>

          <div v-if="schemeNotice" class="notice-banner">{{ schemeNotice }}</div>

          <section class="preset-shell">
            <article v-if="!presetDetailOpen" class="panel preset-library-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">预设调节</p>
                  <h3>方案库</h3>
                </div>
              </div>
              <div class="preset-card-grid">
                <article v-for="scheme in presetLibrary" :key="scheme.id" class="preset-card">
                  <div class="preset-card-head">
                    <div>
                      <strong>{{ scheme.name }}</strong>
                      <p>{{ scheme.description }}</p>
                    </div>
                  </div>
                  <div class="preset-card-meta">
                    <span>当前时段：{{ presetCurrentSlotLabel(scheme).label }}</span>
                    <span>时间：{{ presetCurrentSlotLabel(scheme).time }}</span>
                  </div>
                  <div class="action-row">
                    <button class="button-secondary" type="button" @click="viewPreset(scheme.id)">查看方案</button>
                    <button
                      :class="presetApplyingId === scheme.id ? 'button-disabled' : 'button-primary'"
                      type="button"
                      :disabled="presetApplyingId === scheme.id"
                      @click="activatePreset(scheme.id)"
                    >
                      {{ presetApplyingId === scheme.id ? '下发中' : scheme.id === activePresetId ? '重新下发' : '启用方案' }}
                    </button>
                  </div>
                </article>
              </div>
            </article>

            <article v-else class="panel preset-detail-page">
              <div class="panel-head">
                <div>
                  <p class="section-tag">预设详情</p>
                  <h3>{{ selectedPreset.name }}</h3>
                </div>
                <span>{{ selectedPreset.dirty ? '未保存' : '已保存' }}</span>
              </div>
              <div class="preset-editor-actions action-row wrap">
                <button class="button-secondary" type="button" @click="navigate('/presets')">返回列表</button>
                <button class="button-primary" type="button" :disabled="presetEditorSaving" @click="saveSelectedPreset">
                  {{ presetEditorSaving ? '保存中' : '保存方案' }}
                </button>
                <button class="button-secondary" type="button" @click="restoreSelectedPresetDefaults">恢复初始设置</button>
                <button
                  :class="presetApplyingId === selectedPreset.id ? 'button-disabled' : 'button-secondary'"
                  type="button"
                  :disabled="presetApplyingId === selectedPreset.id"
                  @click="activatePreset(selectedPreset.id)"
                >
                  {{ presetApplyingId === selectedPreset.id ? '下发中' : selectedPreset.id === activePresetId ? '重新下发' : '启用方案' }}
                </button>
              </div>
              <div class="preset-editor-fields">
                <label>
                  <span>方案名称</span>
                  <input :value="selectedPreset.name" @input="updateSelectedPresetField('name', $event.target.value)">
                </label>
                <label>
                  <span>方案描述</span>
                  <input :value="selectedPreset.description" @input="updateSelectedPresetField('description', $event.target.value)">
                </label>
              </div>

              <div class="preset-global-panel">
                <div class="preset-control-grid">
                  <label class="preset-slider-control">
                    <span>温度</span>
                    <input :value="selectedPreset.global.temperature" :style="rangeStyle(selectedPreset.global.temperature, 20, 35)" class="range-slider" type="range" min="20" max="35" step="0.1" @input="updateSelectedPresetGlobal('temperature', Number($event.target.value))">
                    <strong>{{ Number(selectedPreset.global.temperature).toFixed(1) }}℃</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>湿度</span>
                    <input :value="selectedPreset.global.humidity" :style="rangeStyle(selectedPreset.global.humidity, 30, 90)" class="range-slider" type="range" min="30" max="90" step="1" @input="updateSelectedPresetGlobal('humidity', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.humidity }}%RH</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>目标光照</span>
                    <input :value="selectedPreset.global.target_light" :style="rangeStyle(selectedPreset.global.target_light, 0, 500)" class="range-slider" type="range" min="0" max="500" step="1" @input="updateSelectedPresetGlobal('target_light', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.target_light }} lux</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>LED1</span>
                    <input :value="selectedPreset.global.led_pwm1" :style="rangeStyle(selectedPreset.global.led_pwm1)" class="range-slider" type="range" min="0" max="100" step="1" @input="updateSelectedPresetGlobal('led_pwm1', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.led_pwm1 }}%</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>LED2</span>
                    <input :value="selectedPreset.global.led_pwm2" :style="rangeStyle(selectedPreset.global.led_pwm2)" class="range-slider" type="range" min="0" max="100" step="1" @input="updateSelectedPresetGlobal('led_pwm2', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.led_pwm2 }}%</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>LED3</span>
                    <input :value="selectedPreset.global.led_pwm3" :style="rangeStyle(selectedPreset.global.led_pwm3)" class="range-slider" type="range" min="0" max="100" step="1" @input="updateSelectedPresetGlobal('led_pwm3', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.led_pwm3 }}%</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>风扇功率</span>
                    <input :value="selectedPreset.global.fan_pwm" :style="rangeStyle(selectedPreset.global.fan_pwm)" class="range-slider" type="range" min="0" max="100" step="1" @input="updateSelectedPresetGlobal('fan_pwm', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.fan_pwm }}%</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>风扇启停温度</span>
                    <input :value="selectedPreset.global.fan_temp_threshold" :style="rangeStyle(selectedPreset.global.fan_temp_threshold, 20, 35)" class="range-slider" type="range" min="20" max="35" step="0.1" @input="updateSelectedPresetGlobal('fan_temp_threshold', Number($event.target.value))">
                    <strong>{{ Number(selectedPreset.global.fan_temp_threshold).toFixed(1) }}℃</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>温度报警阈值</span>
                    <input :value="selectedPreset.global.alarm_temperature" :style="rangeStyle(selectedPreset.global.alarm_temperature, 20, 35)" class="range-slider" type="range" min="20" max="35" step="0.1" @input="updateSelectedPresetGlobal('alarm_temperature', Number($event.target.value))">
                    <strong>{{ Number(selectedPreset.global.alarm_temperature).toFixed(1) }}℃</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>湿度报警阈值</span>
                    <input :value="selectedPreset.global.alarm_humidity" :style="rangeStyle(selectedPreset.global.alarm_humidity, 30, 90)" class="range-slider" type="range" min="30" max="90" step="1" @input="updateSelectedPresetGlobal('alarm_humidity', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.alarm_humidity }}%RH</strong>
                  </label>
                  <label class="preset-slider-control">
                    <span>光照报警阈值</span>
                    <input :value="selectedPreset.global.alarm_light" :style="rangeStyle(selectedPreset.global.alarm_light, 0, 500)" class="range-slider" type="range" min="0" max="500" step="1" @input="updateSelectedPresetGlobal('alarm_light', Number($event.target.value))">
                    <strong>{{ selectedPreset.global.alarm_light }} lux</strong>
                  </label>
                </div>
                <div class="preset-relay-switches">
                  <label class="toggle-switch">
                    <input v-model="selectedPreset.global.relay1" type="checkbox" @change="markPresetDirty">
                    <span></span>
                    <strong>R1 {{ selectedPreset.global.relay1 ? '导通' : '断开' }}</strong>
                  </label>
                  <label class="toggle-switch">
                    <input v-model="selectedPreset.global.relay2" type="checkbox" @change="markPresetDirty">
                    <span></span>
                    <strong>R2 {{ selectedPreset.global.relay2 ? '导通' : '断开' }}</strong>
                  </label>
                  <label class="toggle-switch">
                    <input v-model="selectedPreset.global.relay3" type="checkbox" @change="markPresetDirty">
                    <span></span>
                    <strong>R3 {{ selectedPreset.global.relay3 ? '导通' : '断开' }}</strong>
                  </label>
                </div>
              </div>

              <div class="preset-slot-editor">
                <div class="preset-slot-editor-head">
                  <span>时间段</span>
                  <span>时间</span>
                  <span>目标光照</span>
                  <span>LED</span>
                  <span>风扇</span>
                  <span>阈值</span>
                  <span>继电器</span>
                </div>
                <div v-for="slot in selectedPresetSchedule" :key="slot.slot" class="preset-slot-editor-row">
                  <div class="preset-slot-name">
                    <strong>{{ slot.name }}</strong>
                  </div>
                  <div class="preset-time-display">
                    <strong>{{ slot.start }}</strong>
                    <span>到</span>
                    <strong>{{ slot.end }}</strong>
                  </div>
                  <label class="preset-slot-slider">
                    <input v-model.number="slot.target_lux" :style="rangeStyle(slot.target_lux, 0, 500)" class="range-slider" type="range" min="0" max="500" step="1" @input="markPresetDirty">
                    <strong>{{ slot.target_lux }} lux</strong>
                  </label>
                  <label class="preset-slot-slider">
                    <input v-model.number="slot.led_max" :style="rangeStyle(slot.led_max)" class="range-slider" type="range" min="0" max="100" step="1" @input="markPresetDirty">
                    <strong>{{ slot.led_max }}%</strong>
                  </label>
                  <label class="preset-slot-slider">
                    <input v-model.number="slot.fan_pwm" :style="rangeStyle(slot.fan_pwm)" class="range-slider" type="range" min="0" max="100" step="1" @input="markPresetDirty">
                    <strong>{{ slot.fan_pwm }}%</strong>
                  </label>
                  <label class="preset-slot-slider">
                    <input v-model.number="slot.fan_temp_threshold" :style="rangeStyle(slot.fan_temp_threshold, 20, 35)" class="range-slider" type="range" min="20" max="35" step="0.1" @input="markPresetDirty">
                    <strong>{{ Number(slot.fan_temp_threshold).toFixed(1) }}℃</strong>
                  </label>
                  <div class="preset-relay-toggles">
                    <label class="toggle-switch compact">
                      <input v-model="slot.relay1" type="checkbox" @change="markPresetDirty">
                      <span></span>
                      <strong>R1</strong>
                    </label>
                    <label class="toggle-switch compact">
                      <input v-model="slot.relay2" type="checkbox" @change="markPresetDirty">
                      <span></span>
                      <strong>R2</strong>
                    </label>
                    <label class="toggle-switch compact">
                      <input v-model="slot.relay3" type="checkbox" @change="markPresetDirty">
                      <span></span>
                      <strong>R3</strong>
                    </label>
                  </div>
                </div>
              </div>
            </article>
          </section>
        </section>

        <section v-else-if="route === '/manual'" class="page-view">
          <div class="warning-banner">
            {{ presetPaused ? '预设调节已暂停，全部执行器已关闭。手动控制已解锁，可临时操作执行器。' : presetModeActive ? '当前处于预设调节模式，手动控制已锁定，请先暂停预设调节。' : '当前处于手动模式，预设调节已关闭，执行器将按手动命令运行。' }}
          </div>
          <div v-if="manualNotice" class="notice-banner">{{ manualNotice }}</div>

          <section class="manual-layout">
            <article class="panel manual-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">风扇控制</p>
                  <h3>FAN_PWM</h3>
                </div>
                <span>PC9 / TIM3_CH4 · {{ manualControl.fan }}%</span>
              </div>
              <input v-model.number="manualControl.fan" :style="rangeStyle(manualControl.fan)" class="range-slider" type="range" min="0" max="100" :disabled="manualControlsDisabled" @input="markManualSliderInput('fan')">
              <div class="action-row wrap">
                <button class="button-secondary" type="button" :disabled="manualControlsDisabled" @click="setFanPreset(0)">关闭</button>
                <button class="button-secondary" type="button" :disabled="manualControlsDisabled" @click="setFanPreset(30)">低速</button>
                <button class="button-secondary" type="button" :disabled="manualControlsDisabled" @click="setFanPreset(60)">中速</button>
                <button class="button-secondary" type="button" :disabled="manualControlsDisabled" @click="setFanPreset(100)">高速</button>
                <button class="button-primary" type="button" :disabled="manualControlsDisabled" @click="applyFanControl">应用风扇</button>
              </div>
            </article>

            <article class="panel manual-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">LED控制</p>
                  <h3>三路补光</h3>
                </div>
                <span>独立 PWM</span>
              </div>
              <div class="slider-stack">
                <label class="slider-row">
                  <span>LED1 · PC6/TIM3_CH1</span>
                  <input v-model.number="manualControl.led1" :style="rangeStyle(manualControl.led1)" class="range-slider" type="range" min="0" max="100" :disabled="manualControlsDisabled" @input="markManualSliderInput('led1')">
                  <strong>{{ manualControl.led1 }}%</strong>
                </label>
                <label class="slider-row">
                  <span>LED2 · PC7/TIM3_CH2</span>
                  <input v-model.number="manualControl.led2" :style="rangeStyle(manualControl.led2)" class="range-slider" type="range" min="0" max="100" :disabled="manualControlsDisabled" @input="markManualSliderInput('led2')">
                  <strong>{{ manualControl.led2 }}%</strong>
                </label>
                <label class="slider-row">
                  <span>LED3 · PC8/TIM3_CH3</span>
                  <input v-model.number="manualControl.led3" :style="rangeStyle(manualControl.led3)" class="range-slider" type="range" min="0" max="100" :disabled="manualControlsDisabled" @input="markManualSliderInput('led3')">
                  <strong>{{ manualControl.led3 }}%</strong>
                </label>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" :disabled="manualControlsDisabled" @click="applyLighting">应用灯光</button>
              </div>
            </article>

            <article class="panel manual-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">继电器控制</p>
                  <h3>RELAY 输出</h3>
                </div>
                <span>开关控制</span>
              </div>
              <div class="relay-grid">
                <button :class="manualControl.relay1 ? 'button-primary' : 'button-secondary'" type="button" :disabled="manualControlsDisabled" @click="toggleRelayLocal('relay1')">
                  <span>RELAY1 · PE7</span>
                  <strong>{{ manualControl.relay1 ? '开启' : '关闭' }}</strong>
                </button>
                <button :class="manualControl.relay2 ? 'button-primary' : 'button-secondary'" type="button" :disabled="manualControlsDisabled" @click="toggleRelayLocal('relay2')">
                  <span>RELAY2 · PE8</span>
                  <strong>{{ manualControl.relay2 ? '开启' : '关闭' }}</strong>
                </button>
                <button :class="manualControl.relay3 ? 'button-primary' : 'button-secondary'" type="button" :disabled="manualControlsDisabled" @click="toggleRelayLocal('relay3')">
                  <span>RELAY3 · PE9</span>
                  <strong>{{ manualControl.relay3 ? '开启' : '关闭' }}</strong>
                </button>
              </div>
              <div class="action-row">
                <button class="button-primary" type="button" :disabled="manualControlsDisabled" @click="applyRelayControl">应用继电器</button>
              </div>
            </article>

            <article class="panel manual-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">模式控制</p>
                  <h3>手动模式</h3>
                </div>
                <span>{{ deviceRunMode }}</span>
              </div>
              <p class="manual-note">切换到手动模式后，预设调节关闭，风扇、灯光和继电器按钮恢复可用。</p>
              <div class="action-row">
                <button class="button-primary" type="button" :disabled="!presetModeActive || manualModeSwitching" @click="switchToManualMode">
                  {{ manualModeSwitching ? '切换中' : presetModeActive ? '切换到手动模式' : '已是手动模式' }}
                </button>
              </div>
              <p v-if="lastCommand" class="command-info">最近指令：{{ lastCommand.cmd_id }}</p>
            </article>
          </section>
        </section>

        <section v-else-if="route === '/alarms'" class="page-view alarm-page">
          <section class="alarm-stat-grid">
            <article v-for="item in alarmStats" :key="item.label" :class="['alarm-stat-card', item.tone]">
              <span>{{ item.label }}</span>
              <strong>{{ item.value }}</strong>
            </article>
          </section>

          <article class="panel alarm-filter-panel">
            <div class="alarm-filter-row">
              <label class="alarm-filter-item">
                <span>状态</span>
                <select v-model="alarmFilterStatus" class="input-select" @change="resetAlarmFilters()">
                  <option value="">全部</option>
                  <option value="unhandled">未处理</option>
                  <option value="handled">已恢复</option>
                  <option value="ignored">已忽略</option>
                </select>
              </label>
              <label class="alarm-filter-item">
                <span>级别</span>
                <select v-model="alarmFilterLevel" class="input-select" @change="resetAlarmFilters()">
                  <option value="">全部</option>
                  <option value="critical">严重</option>
                  <option value="warning">预警</option>
                </select>
              </label>
              <label class="alarm-filter-item">
                <span>开始日期</span>
                <input v-model="alarmFilterStartDate" type="date" class="input-field" @change="resetAlarmFilters()" />
              </label>
              <label class="alarm-filter-item">
                <span>结束日期</span>
                <input v-model="alarmFilterEndDate" type="date" class="input-field" @change="resetAlarmFilters()" />
              </label>
              <div class="alarm-filter-actions">
                <button class="button-secondary" type="button" @click="loadAlarmsPage" :disabled="alarmPageLoading">
                  <RefreshCw :size="16" />
                  查询
                </button>
              </div>
            </div>
          </article>

          <article class="panel alarm-record-panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">报警记录</p>
                <h3>异常与恢复记录</h3>
              </div>
              <div class="alarm-panel-actions">
                <span>{{ alarmTotal }} 条记录</span>
                <button class="button-secondary" type="button" @click="loadAlarmsPage">
                  <RefreshCw :size="16" />
                  刷新
                </button>
              </div>
            </div>
            <div v-if="alarmsPageRows.length === 0" class="blank-message">当前没有报警记录，设备状态恢复正常后会保持历史记录可查。</div>
            <table v-else class="data-table alarm-table">
              <thead>
                <tr>
                  <th>级别</th>
                  <th>设备</th>
                  <th>指标</th>
                  <th>数值 / 阈值</th>
                  <th>内容</th>
                  <th>状态</th>
                  <th>发生时间</th>
                  <th>恢复时间</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="alarm in alarmsPageRows" :key="alarm.id">
                  <td><span :class="['badge', alarmLevelTone(alarm.level)]">{{ alarmLevelLabel(alarm.level) }}</span></td>
                  <td>{{ alarm.device_id }}</td>
                  <td>{{ alarmMetricLabel(alarm.metric) }}</td>
                  <td>{{ alarmValueText(alarm) }}</td>
                  <td class="alarm-message-cell">{{ alarm.message }}</td>
                  <td><span :class="['metric-status', alarmStatusTone(alarm.status)]">{{ alarmStatusLabel(alarm.status) }}</span></td>
                  <td>{{ formatTimestamp(alarm.occurred_at) }}</td>
                  <td>{{ formatTimestamp(alarm.handled_at) }}</td>
                  <td class="alarm-action-cell">
                    <template v-if="alarm.status === 'unhandled'">
                      <button class="button-mini button-mini-ok" type="button" @click="openAlarmHandling(alarm)">处理</button>
                      <button class="button-mini button-mini-muted" type="button" @click="quickIgnoreAlarm(alarm)">忽略</button>
                    </template>
                    <span v-else class="alarm-handled-note">{{ alarm.handled_note || '--' }}</span>
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-if="alarmTotal > alarmPageSize" class="alarm-pagination">
              <button
                class="button-secondary"
                type="button"
                :disabled="alarmPage <= 1"
                @click="alarmPage--; loadAlarmsPage()"
              >上一页</button>
              <span class="alarm-page-info">第 {{ alarmPage }} 页 / 共 {{ Math.ceil(alarmTotal / alarmPageSize) }} 页</span>
              <button
                class="button-secondary"
                type="button"
                :disabled="alarmPage * alarmPageSize >= alarmTotal"
                @click="alarmPage++; loadAlarmsPage()"
              >下一页</button>
            </div>
          </article>

          <Teleport to="body">
            <dialog v-if="alarmHandlingTarget" class="alarm-handling-modal" open @click.self="closeAlarmHandling">
              <div class="alarm-handling-card" @click.stop>
                <div class="alarm-handling-head">
                  <h4>处理报警</h4>
                  <button class="button-ghost" type="button" @click="closeAlarmHandling">
                    <X :size="18" />
                  </button>
                </div>
                <div class="alarm-handling-body">
                  <p class="alarm-handling-message">{{ alarmHandlingTarget.message }}</p>
                  <p class="alarm-handling-meta">{{ alarmHandlingTarget.device_id }} · {{ alarmMetricLabel(alarmHandlingTarget.metric) }} · {{ formatTimestamp(alarmHandlingTarget.occurred_at) }}</p>
                  <label class="alarm-handling-label">
                    <span>备注</span>
                    <input
                      v-model="alarmHandlingNote"
                      class="input-field"
                      placeholder="可选填写处理备注"
                      @keyup.enter="submitAlarmHandling('handled')"
                    />
                  </label>
                </div>
                <div class="alarm-handling-actions">
                  <button class="button-secondary" type="button" @click="closeAlarmHandling" :disabled="alarmHandlingLoading">取消</button>
                  <button class="button-primary" type="button" @click="submitAlarmHandling('handled')" :disabled="alarmHandlingLoading">
                    {{ alarmHandlingLoading ? '提交中...' : '标记已处理' }}
                  </button>
                </div>
              </div>
            </dialog>
          </Teleport>
        </section>

        <section v-else-if="route === '/devices'" class="page-view">
          <article class="panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">设备管理</p>
                <h3>接入清单</h3>
              </div>
              <span>{{ activeDeviceId }}</span>
            </div>
            <div class="device-grid">
              <div class="device-item"><Cpu :size="18" /><span>STM32H750 主控</span><strong>运行</strong></div>
              <div class="device-item"><Wifi :size="18" /><span>ESP32-S3 通信</span><strong>{{ deviceOnline ? '在线' : '离线' }}</strong></div>
              <div class="device-item"><Lightbulb :size="18" /><span>3 路灯光 PWM</span><strong>已接入</strong></div>
              <div class="device-item"><Fan :size="18" /><span>风扇 PWM</span><strong>{{ numberOrZero(status.fan_pwm) }}%</strong></div>
              <div class="device-item"><Zap :size="18" /><span>3 路继电器</span><strong>已接入</strong></div>
            </div>
          </article>
        </section>

        <section v-else-if="route === '/ai'" class="page-view">
          <article v-if="myAiAssistants.length === 0" class="panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">AI助手</p>
                <h3>未开通</h3>
              </div>
              <span>需要管理员授权</span>
            </div>
            <p class="blank-message">当前账号未开通 AI 助手，请联系管理员。</p>
          </article>

          <section v-else class="ai-chat-layout">
            <article class="panel ai-assistant-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">AI助手</p>
                  <h3>选择已授权助手</h3>
                </div>
                <span>{{ myAiAssistants.length }} 个可用</span>
              </div>
              <div class="ai-assistant-list">
                <button
                  v-for="assistant in myAiAssistants"
                  :key="`my-ai-${assistant.id}`"
                  :class="String(assistant.assistantId) === String(selectedAiAssistantId) ? 'ai-assistant-card active' : 'ai-assistant-card'"
                  type="button"
                  @click="selectedAiAssistantId = String(assistant.assistantId)"
                >
                  <strong>{{ assistant.assistantName }}</strong>
                  <span>{{ assistant.assistantType }}</span>
                  <small>{{ assistant.dailyLimit }}/日 · {{ assistant.monthlyLimit }}/月</small>
                </button>
              </div>
              <div class="device-context-card">
                <span>当前设备上下文</span>
                <strong>{{ activeDeviceId || '未选择设备' }}</strong>
                <p>设备：{{ deviceOnline ? '在线' : '离线' }} / MQTT：{{ mqttConnected ? '已连接' : '未连接' }}</p>
              </div>
            </article>

            <article class="panel ai-chat-panel">
              <div class="panel-head">
                <div>
                  <p class="section-tag">对话窗口</p>
                  <h3>智能鸡舍 AI 建议</h3>
                </div>
                <button class="button-secondary" type="button" @click="clearAiChat">清空聊天</button>
              </div>

              <div class="quick-question-row">
                <button v-for="question in AI_QUICK_QUESTIONS" :key="question" class="filter-chip" type="button" @click="askQuickAiQuestion(question)">
                  {{ question }}
                </button>
              </div>

              <div class="ai-message-list">
                <div v-if="aiChatMessages.length === 0" class="blank-message">请选择助手并输入问题。AI 只能提供建议，不会直接控制设备。</div>
                <div v-for="message in aiChatMessages" :key="`${message.time}-${message.role}`" :class="['ai-message', message.role]">
                  <strong>{{ message.role === 'user' ? currentUserName : 'AI助手' }}</strong>
	                  <p>{{ message.content }}</p>
	                  <small v-if="message.tokenUsage">
	                    由 {{ message.modelDisplayName || message.modelName || 'AI模型' }} 提供
	                    <span v-if="message.modelProvider">（{{ message.modelProvider }} / {{ message.modelName }}）</span>
	                    · {{ message.usedProvider ? '真实模型调用' : '未连接真实模型' }}
	                    · {{ message.tokenUsage }} tokens
	                    · 费用 {{ Number(message.totalCost || 0).toFixed(6) }}
	                  </small>
                </div>
              </div>

              <div class="ai-chat-input-row">
                <textarea v-model="aiChatInput" rows="3" placeholder="请输入你的问题，例如：当前环境正常吗？" @keydown.ctrl.enter.prevent="sendUserAiMessage"></textarea>
                <button class="button-primary" type="button" :disabled="aiChatLoading || !selectedAiAssistantId || !aiChatInput.trim()" @click="sendUserAiMessage">
                  {{ aiChatLoading ? '发送中' : '发送' }}
                </button>
              </div>
              <p v-if="aiChatError" class="form-message error">{{ aiChatError }}</p>
            </article>
          </section>
        </section>

        <section v-else-if="route === '/profile'" class="page-view">
          <article class="panel admin-form-panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">个人信息</p>
                <h3>普通用户账号</h3>
              </div>
              <span>{{ currentUserName }}</span>
            </div>
            <div class="preset-detail-grid">
              <div class="detail-pill"><span>用户名</span><strong>{{ currentUserName }}</strong></div>
              <div class="detail-pill"><span>角色</span><strong>{{ roleLabel }}</strong></div>
              <div class="detail-pill"><span>账号类型</span><strong>普通用户</strong></div>
            </div>

            <div class="admin-form-grid admin-form-grid-2">
              <label class="admin-form-item">
                <span>新用户名</span>
                <input v-model="profileForm.username" autocomplete="username" placeholder="请输入新用户名">
              </label>
            </div>
            <div class="action-row">
              <button class="button-primary" type="button" @click="submitProfileUpdate">保存用户名</button>
            </div>
            <p v-if="profileError" class="form-message error">{{ profileError }}</p>
            <p v-if="profileMessage" class="form-message success">{{ profileMessage }}</p>
          </article>

          <article class="panel admin-form-panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">密码安全</p>
                <h3>修改登录密码</h3>
              </div>
              <span>至少 6 位</span>
            </div>

            <div class="admin-form-grid">
              <label class="admin-form-item">
                <span>当前密码</span>
                <div class="auth-input-shell">
                  <input v-model="passwordForm.currentPassword" :type="currentPasswordVisible ? 'text' : 'password'" autocomplete="current-password" placeholder="请输入当前密码">
                  <button class="auth-input-action" type="button" :aria-label="currentPasswordVisible ? '隐藏密码' : '显示密码'" @click="currentPasswordVisible = !currentPasswordVisible">
                    <component :is="currentPasswordVisible ? EyeOff : Eye" :size="18" />
                  </button>
                </div>
              </label>
              <label class="admin-form-item">
                <span>新密码</span>
                <div class="auth-input-shell">
                  <input v-model="passwordForm.newPassword" :type="newPasswordVisible ? 'text' : 'password'" autocomplete="new-password" placeholder="请输入新密码">
                  <button class="auth-input-action" type="button" :aria-label="newPasswordVisible ? '隐藏密码' : '显示密码'" @click="newPasswordVisible = !newPasswordVisible">
                    <component :is="newPasswordVisible ? EyeOff : Eye" :size="18" />
                  </button>
                </div>
              </label>
              <label class="admin-form-item">
                <span>确认新密码</span>
                <div class="auth-input-shell">
                  <input v-model="passwordForm.confirmPassword" :type="confirmPasswordVisible ? 'text' : 'password'" autocomplete="new-password" placeholder="请再次输入新密码">
                  <button class="auth-input-action" type="button" :aria-label="confirmPasswordVisible ? '隐藏密码' : '显示密码'" @click="confirmPasswordVisible = !confirmPasswordVisible">
                    <component :is="confirmPasswordVisible ? EyeOff : Eye" :size="18" />
                  </button>
                </div>
              </label>
            </div>
            <div class="action-row">
              <button class="button-primary" type="button" @click="submitPasswordUpdate">更新密码</button>
            </div>
            <p v-if="passwordError" class="form-message error">{{ passwordError }}</p>
            <p v-if="passwordMessage" class="form-message success">{{ passwordMessage }}</p>
          </article>
        </section>

        <section v-else class="page-view">
          <article class="panel">
            <div class="panel-head">
              <div>
                <p class="section-tag">{{ pageTitle }}</p>
                <h3>功能建设中</h3>
              </div>
              <span>占位页面</span>
            </div>
            <p class="blank-message">该模块已保留路由，后续可继续接入真实业务。</p>
          </article>
        </section>
      </div>
    </section>
  </div>
</template>
