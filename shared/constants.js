export const APP_NAME = 'PitWall';
export const APP_SUBTITLE = 'F1 工程师台';
export const SCHEMA_VERSION = 1;

export const STORAGE_KEYS = {
  project: 'f1e.project.v1',
  setups: 'f1e.setups.v1',
  plans: 'f1e.plans.v1',
  driver: 'f1e.driver.v1',
  settings: 'f1e.settings.v1',
  testLog: 'f1e.tests.v1',
};

export const SESSION_TYPES = {
  practice: '练习赛',
  qualifying: '排位赛',
  race: '正赛',
  sprint: '冲刺赛',
  timeTrial: '计时赛',
};

export const WEATHER_STATES = [
  { id: 'clear', label: '晴朗', wetness: 0, icon: '☀' },
  { id: 'cloud', label: '多云', wetness: 0, icon: '☁' },
  { id: 'overcast', label: '阴天', wetness: 0.05, icon: '☁' },
  { id: 'lightRain', label: '小雨', wetness: 0.45, icon: '🌦' },
  { id: 'rain', label: '大雨', wetness: 0.75, icon: '🌧' },
  { id: 'storm', label: '暴雨', wetness: 0.95, icon: '⛈' },
];

export const OBJECTIVES = [
  { id: 'qualifying', label: '单圈', desc: '排位/计时赛，优先圈速' },
  { id: 'race', label: '正赛', desc: '兼顾圈速、保胎与稳定性' },
  { id: 'balanced', label: '平衡', desc: '干地通用起点' },
  { id: 'wet', label: '湿地', desc: '雨地稳定优先' },
  { id: 'tyreSave', label: '保胎', desc: '长距离正赛，轮胎寿命优先' },
];

export const DRIVER_PRESETS = {
  smooth: {
    label: '平顺型',
    traits: {
      experience: 75, brakingAggression: 45, trailBraking: 65, throttleAggression: 45,
      smoothness: 82, kerbUse: 45, consistency: 82, tyreManagement: 78,
      preferredBalance: -5, assists: 25,
    },
  },
  aggressive: {
    label: '激进型',
    traits: {
      experience: 80, brakingAggression: 82, trailBraking: 72, throttleAggression: 82,
      smoothness: 55, kerbUse: 80, consistency: 62, tyreManagement: 45,
      preferredBalance: 0, assists: 10,
    },
  },
  tyreSaver: {
    label: '保胎型',
    traits: {
      experience: 72, brakingAggression: 40, trailBraking: 55, throttleAggression: 38,
      smoothness: 78, kerbUse: 35, consistency: 80, tyreManagement: 92,
      preferredBalance: -2, assists: 20,
    },
  },
  rookie: {
    label: '新手',
    traits: {
      experience: 25, brakingAggression: 40, trailBraking: 30, throttleAggression: 35,
      smoothness: 45, kerbUse: 25, consistency: 40, tyreManagement: 35,
      preferredBalance: 10, assists: 75,
    },
  },
  esports: {
    label: '电竞',
    traits: {
      experience: 95, brakingAggression: 78, trailBraking: 85, throttleAggression: 72,
      smoothness: 78, kerbUse: 70, consistency: 90, tyreManagement: 70,
      preferredBalance: -2, assists: 0,
    },
  },
};

export const DEFAULT_DRIVER = {
  name: '我的车手',
  preset: 'smooth',
  ...DRIVER_PRESETS.smooth.traits,
};

export const SYMPTOMS = [
  { id: 'understeerSlow', label: '低速弯推头', group: '入弯/出弯' },
  { id: 'understeerFast', label: '高速弯推头', group: '弯中' },
  { id: 'oversteerEntry', label: '入弯甩尾', group: '入弯' },
  { id: 'oversteerExit', label: '出弯甩尾', group: '出弯' },
  { id: 'lockupFront', label: '前轮刹车锁死', group: '制动' },
  { id: 'kerbBounce', label: '路肩/颠簸弹跳', group: '路肩' },
  { id: 'straightSlow', label: '直道速度慢', group: '直道' },
  { id: 'tyreOverheat', label: '轮胎过热/掉胎', group: '轮胎' },
  { id: 'nervousHighSpeed', label: '高速不稳', group: '高速' },
];

export const SEVERITY = {
  info: { label: '提示', color: '#38bdf8' },
  warn: { label: '注意', color: '#f59e0b' },
  critical: { label: '紧急', color: '#ef4444' },
  success: { label: '机会', color: '#22c55e' },
};
