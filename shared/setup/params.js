import { clamp, roundTo, roundPrecision } from '../math.js';

export const SETUP_GROUPS = [
  { id: 'aero', label: '空气动力', icon: 'wing' },
  { id: 'transmission', label: '传动', icon: 'gear' },
  { id: 'geometry', label: '悬挂几何', icon: 'geometry' },
  { id: 'suspension', label: '悬挂', icon: 'spring' },
  { id: 'brakes', label: '制动', icon: 'brake' },
  { id: 'tyres', label: '轮胎', icon: 'tyre' },
];

const P = (id, label, group, range, precision, unit, udp, help, increase) => ({
  id,
  label,
  group,
  defaultRange: range,
  precision,
  unit,
  udp,
  help,
  increase,
});

export const SETUP_PARAMS = [
  P('frontWing', '前翼', 'aero', [0, 50, 1], 0, '', 'frontWing',
    '前翼角度决定前部下压力。增加前翼改善入弯与中高速转向，代价是直道阻力与尾部不安定。',
    '入弯更锐、前部下压力更大、直道更慢'),
  P('rearWing', '后翼', 'aero', [0, 50, 1], 0, '', 'rearWing',
    '后翼角度决定后部下压力。增加后翼提升高速稳定与出弯牵引，代价是直道速度。',
    '高速更稳、后部抓地更强、直道更慢'),
  P('diffOn', '差速器 · 加速', 'transmission', [50, 100, 1], 0, '%', 'onThrottle',
    '加速时的差速器锁止。提高锁止增强出弯牵引与旋转，但增加后轮损耗与甩尾风险。',
    '出弯牵引更强、旋转更多、后胎更耗'),
  P('diffOff', '差速器 · 收油', 'transmission', [50, 100, 1], 0, '%', 'offThrottle',
    '收油/入弯时的差速器锁止。提高锁止让入弯更稳定，但会推头、减少旋转。',
    '入弯更稳、推头更多、旋转更少'),
  P('frontCamber', '前倾角', 'geometry', [-3.5, -2.5, 0.1], 1, '°', 'frontCamber',
    '前轮外倾角。更负的倾角提升弯中侧向抓地，但牺牲直线制动与牵引，并加快内侧胎耗。',
    '弯中抓地更强、制动/牵引略弱'),
  P('rearCamber', '后倾角', 'geometry', [-2.0, -1.0, 0.1], 1, '°', 'rearCamber',
    '后轮外倾角。更负的倾角提升弯中抓地，但出弯牵引与制动稳定性下降，后胎损耗增加。',
    '弯中抓地更强、出弯牵引略弱'),
  P('frontToe', '前束角', 'geometry', [0, 0.1, 0.01], 2, '°', 'frontToe',
    '前轮束角。增大前束（toe-out）提升入弯响应，但增加阻力、胎耗与直线不安定。',
    '入弯响应更快、阻力与胎耗增加'),
  P('rearToe', '后束角', 'geometry', [0.1, 0.3, 0.01], 2, '°', 'rearToe',
    '后轮束角。增大后束（toe-in）提升高速稳定与出弯可控性，但增加阻力、减少旋转。',
    '高速更稳、旋转更少、阻力增加'),
  P('frontSusp', '前悬挂硬度', 'suspension', [1, 41, 1], 0, '', 'frontSuspension',
    '前悬挂硬度。偏硬提升响应与气动平台，偏软提升机械抓地与路肩容忍，但损失高速稳定性。',
    '响应更快、高速更稳、路肩更颠'),
  P('rearSusp', '后悬挂硬度', 'suspension', [1, 41, 1], 0, '', 'rearSuspension',
    '后悬挂硬度。偏软提升出弯牵引与路肩容忍，偏硬提升高速稳定但容易失去牵引。',
    '后部更硬、高速更稳、出弯牵引下降'),
  P('frontArb', '前防倾杆', 'suspension', [1, 21, 1], 0, '', 'frontAntiRollBar',
    '前防倾杆硬度。偏硬减少前轮侧倾、增加推头；偏软提升前部机械抓地与入弯旋转。',
    '前部更硬、推头更多、入弯旋转更少'),
  P('rearArb', '后防倾杆', 'suspension', [1, 21, 1], 0, '', 'rearAntiRollBar',
    '后防倾杆硬度。偏硬增加后部旋转与甩尾倾向；偏软提升出弯牵引与稳定性。',
    '后部更硬、旋转更多、出弯更滑'),
  P('frontRide', '前车高', 'suspension', [30, 50, 1], 0, '', 'frontSuspensionHeight',
    '前车身高度。降低车高增加地面效应与前部下压力，但粗糙赛道/路肩有触底风险。',
    '前部下压力更大、触底风险更高'),
  P('rearRide', '后车高', 'suspension', [30, 50, 1], 0, '', 'rearSuspensionHeight',
    '后车身高度。降低车高增加后部地面效应与直道效率，但会牺牲路肩与颠簸容忍。',
    '后部下压力更大、路肩容忍更低'),
  P('brakePressure', '刹车压力', 'brakes', [80, 100, 1], 0, '%', 'brakePressure',
    '刹车总泵压力。提高压力缩短制动距离，但增加锁死风险，湿地与低抓地时尤其明显。',
    '制动更强、锁死风险更高'),
  P('brakeBias', '前刹车偏置', 'brakes', [50, 70, 1], 0, '%', 'brakeBias',
    '前刹车分配比例。前移提升制动稳定与入弯稳定，但增加前轮锁死/胎耗；后移增加旋转但易甩尾。',
    '制动更稳、推头更多、前胎更耗'),
  P('tyrePressureFL', '左前胎压', 'tyres', [22, 25, 0.1], 1, 'psi', 'frontLeftTyrePressure',
    '左前胎压。较高胎压提升直道效率与前部响应，但增加过热与胎耗；较低胎压增加接地面积。',
    '响应更快、过热/胎耗增加'),
  P('tyrePressureFR', '右前胎压', 'tyres', [22, 25, 0.1], 1, 'psi', 'frontRightTyrePressure',
    '右前胎压。较高胎压提升直道效率与前部响应，但增加过热与胎耗；较低胎压增加接地面积。',
    '响应更快、过热/胎耗增加'),
  P('tyrePressureRL', '左后胎压', 'tyres', [20, 23, 0.1], 1, 'psi', 'rearLeftTyrePressure',
    '左后胎压。较高胎压降低滚阻、提升直道速度，但出弯牵引与耐热性下降。',
    '直道更快、出弯牵引下降'),
  P('tyrePressureRR', '右后胎压', 'tyres', [20, 23, 0.1], 1, 'psi', 'rearRightTyrePressure',
    '右后胎压。较高胎压降低滚阻、提升直道速度，但出弯牵引与耐热性下降。',
    '直道更快、出弯牵引下降'),
];

export const PARAM_BY_ID = Object.fromEntries(SETUP_PARAMS.map((p) => [p.id, p]));
export const PARAM_IDS = SETUP_PARAMS.map((p) => p.id);

export function getProfile(profiles, profileId) {
  return profiles?.profiles?.find((p) => p.id === profileId) ?? profiles?.profiles?.[0];
}

export function getRange(profile, paramId) {
  const param = PARAM_BY_ID[paramId];
  const range = profile?.ranges?.[paramId] ?? param?.defaultRange;
  return {
    min: range?.[0] ?? 0,
    max: range?.[1] ?? 100,
    step: range?.[2] ?? 1,
  };
}

export function getParamDef(profile, paramId) {
  const param = PARAM_BY_ID[paramId];
  if (!param) return null;
  return { ...param, ...getRange(profile, paramId) };
}

export function getParams(profile) {
  return SETUP_PARAMS.map((p) => getParamDef(profile, p.id));
}

export function clampParam(profile, paramId, value) {
  const { min, max, step } = getRange(profile, paramId);
  const n = Number(value);
  if (!Number.isFinite(n)) return roundPrecision(min, PARAM_BY_ID[paramId]?.precision ?? 0);
  return roundPrecision(clamp(roundTo(n, step), min, max), PARAM_BY_ID[paramId]?.precision ?? 0);
}

export function formatParamValue(param, value) {
  if (!Number.isFinite(value)) return '—';
  const p = param?.precision ?? 0;
  return `${Number(value).toFixed(p)}${param?.unit ?? ''}`;
}

export function normalizeParam(profile, paramId, value) {
  const { min, max } = getRange(profile, paramId);
  if (max === min) return 0;
  return clamp((value - min) / (max - min), 0, 1);
}

export function denormalizeParam(profile, paramId, t) {
  const { min, max } = getRange(profile, paramId);
  return min + (max - min) * clamp(t, 0, 1);
}

export function normalizeSetup(profile, setup) {
  const out = {};
  for (const p of SETUP_PARAMS) {
    out[p.id] = normalizeParam(profile, p.id, setup[p.id] ?? p.defaultRange[0]);
  }
  return out;
}

export function createSetup(profile, source = {}) {
  const out = {};
  for (const p of SETUP_PARAMS) {
    const value = source[p.id];
    out[p.id] = clampParam(
      profile,
      p.id,
      Number.isFinite(value) ? value : (getRange(profile, p.id).min + getRange(profile, p.id).max) / 2
    );
  }
  return out;
}

export function roundSetup(profile, setup) {
  const out = {};
  for (const p of SETUP_PARAMS) out[p.id] = clampParam(profile, p.id, setup[p.id]);
  return out;
}

export function setupDiff(profile, from, to) {
  const changes = [];
  for (const p of SETUP_PARAMS) {
    const range = getRange(profile, p.id);
    const a = clampParam(profile, p.id, from[p.id]);
    const b = clampParam(profile, p.id, to[p.id]);
    if (Math.abs(a - b) < 1e-9) continue;
    changes.push({
      id: p.id,
      label: p.label,
      from: a,
      to: b,
      delta: roundPrecision(b - a, p.precision),
      steps: Math.round((b - a) / range.step),
      unit: p.unit,
      precision: p.precision,
      direction: b > a ? 'up' : 'down',
    });
  }
  return changes;
}

export function validateSetup(profile, setup) {
  const errors = [];
  for (const p of SETUP_PARAMS) {
    const { min, max } = getRange(profile, p.id);
    const value = setup?.[p.id];
    if (!Number.isFinite(value)) errors.push(`${p.label} 缺失`);
    else if (value < min - 1e-9 || value > max + 1e-9) {
      errors.push(`${p.label} ${value} 超出 ${min}–${max}`);
    }
  }
  return errors;
}

export function summarizeSetup(profile, setup) {
  return SETUP_GROUPS.map((g) => ({
    ...g,
    params: getParams(profile).filter((p) => p.group === g.id),
  }));
}

// Build a baseline setup from community data, falling back to sensible F1 23 values.
export function setupFromBaseline(profile, baseline = {}) {
  const fallback = {
    frontWing: 32, rearWing: 28, diffOn: 55, diffOff: 52,
    frontCamber: -2.5, rearCamber: -1.0, frontToe: 0.0, rearToe: 0.1,
    frontSusp: 39, rearSusp: 8, frontArb: 6, rearArb: 2,
    frontRide: 33, rearRide: 39, brakePressure: 100, brakeBias: 55,
    tyrePressureFL: 22, tyrePressureFR: 22, tyrePressureRL: 20, tyrePressureRR: 20,
  };
  return createSetup(profile, { ...fallback, ...baseline });
}
