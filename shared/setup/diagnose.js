import { clamp, roundTo, roundPrecision } from '../math.js';
import { PARAM_BY_ID, getRange, clampParam, setupDiff } from './params.js';

const RULES = {
  understeerSlow: {
    label: '低速弯推头',
    advice: '优先增加前部机械抓地/入弯旋转，再考虑翼片。',
    changes: [
      { id: 'diffOff', delta: -3, reason: '降低收油锁止，增加入弯旋转' },
      { id: 'frontArb', delta: -2, reason: '软化前防倾杆，提升前部机械抓地' },
      { id: 'frontToe', delta: 0.02, reason: '小幅增加前束，提升入弯响应' },
    ],
  },
  understeerFast: {
    label: '高速弯推头',
    advice: '高速推头通常来自前部下压力或前部稳定性不足。',
    changes: [
      { id: 'frontWing', delta: 1, reason: '小幅增加前翼，提升高速前部下压力' },
      { id: 'rearWing', delta: -1, reason: '如果直道损失可接受，略微降低后翼平衡气动' },
      { id: 'frontSusp', delta: 1, reason: '前悬挂略硬，稳定气动平台' },
    ],
  },
  oversteerEntry: {
    label: '入弯甩尾',
    advice: '先稳定入弯后轴，再考虑增加后翼。',
    changes: [
      { id: 'diffOff', delta: 3, reason: '提高收油锁止，稳定入弯后轴' },
      { id: 'brakeBias', delta: 1, reason: '刹车偏置前移，减少后轮先锁' },
      { id: 'rearToe', delta: 0.02, reason: '增加后束，提升入弯稳定性' },
    ],
  },
  oversteerExit: {
    label: '出弯甩尾',
    advice: '降低后部旋转与加速锁止，优先恢复牵引。',
    changes: [
      { id: 'diffOn', delta: -4, reason: '降低加速锁止，减少出弯甩尾' },
      { id: 'rearArb', delta: -2, reason: '软化后防倾杆，提升出弯牵引' },
      { id: 'rearWing', delta: 1, reason: '小幅增加后翼，提升后部稳定性' },
    ],
  },
  lockupFront: {
    label: '前轮刹车锁死',
    advice: '降低制动峰值或把偏置后移，先恢复可控性。',
    changes: [
      { id: 'brakePressure', delta: -3, reason: '降低刹车压力，减少锁死' },
      { id: 'brakeBias', delta: -1, reason: '刹车偏置后移，减少前轮先锁' },
      { id: 'frontRide', delta: 1, reason: '略抬前车高，降低制动时触底/失稳' },
    ],
  },
  kerbBounce: {
    label: '路肩/颠簸弹跳',
    advice: '提高车高、软化悬挂，牺牲一点平台换容错。',
    changes: [
      { id: 'frontRide', delta: 1, reason: '抬高前车高，降低路肩触底' },
      { id: 'rearRide', delta: 1, reason: '抬高后车高，改善颠簸容忍' },
      { id: 'rearSusp', delta: -2, reason: '软化后悬挂，吸收路肩冲击' },
    ],
  },
  straightSlow: {
    label: '直道速度慢',
    advice: '降低翼片与车高，先释放直道效率。',
    changes: [
      { id: 'rearWing', delta: -2, reason: '降低后翼，减少直道阻力' },
      { id: 'frontWing', delta: -2, reason: '降低前翼，减少直道阻力' },
      { id: 'frontRide', delta: -1, reason: '降低前车高，减少阻力' },
    ],
  },
  tyreOverheat: {
    label: '轮胎过热/掉胎',
    advice: '降低胎压与后部锁止，减少滑动产热。',
    changes: [
      { id: 'tyrePressureFL', delta: -0.2, reason: '降低左前胎压，减少过热' },
      { id: 'tyrePressureFR', delta: -0.2, reason: '降低右前胎压，减少过热' },
      { id: 'diffOn', delta: -3, reason: '降低加速锁止，减少后轮滑移' },
    ],
  },
  nervousHighSpeed: {
    label: '高速不稳',
    advice: '增加后部稳定与后束，降低后部旋转。',
    changes: [
      { id: 'rearWing', delta: 2, reason: '增加后翼，提升高速下压力' },
      { id: 'rearToe', delta: 0.02, reason: '增加后束，提升高速稳定性' },
      { id: 'diffOn', delta: -2, reason: '降低加速锁止，减少后轴突变' },
    ],
  },
};

export function diagnoseSymptom(profile, setup, symptomId, severity = 1) {
  const rule = RULES[symptomId];
  if (!rule) return null;
  const changes = [];
  for (const c of rule.changes) {
    if (changes.length >= 2) break;
    const def = PARAM_BY_ID[c.id];
    if (!def) continue;
    const range = getRange(profile, c.id);
    const scaled = c.delta * clamp(severity, 0.5, 1.5);
    const rounded = roundPrecision(roundTo(scaled, range.step), def.precision);
    const from = setup[c.id];
    const to = clampParam(profile, c.id, from + rounded);
    if (Math.abs(to - from) < 1e-9) continue;
    changes.push({
      id: c.id,
      label: def.label,
      from,
      to,
      delta: roundPrecision(to - from, def.precision),
      reason: c.reason,
      unit: def.unit,
      precision: def.precision,
    });
  }
  return {
    id: symptomId,
    label: rule.label,
    advice: rule.advice,
    changes,
    note: '一次只改 1–2 项，跑 3 个干净圈再判断；不要同时改翼片和悬挂。',
  };
}

export function applyDiagnosis(profile, setup, diagnosis) {
  if (!diagnosis) return setup;
  const next = { ...setup };
  for (const c of diagnosis.changes) next[c.id] = clampParam(profile, c.id, c.to);
  return next;
}

export function listSymptoms() {
  return Object.entries(RULES).map(([id, r]) => ({ id, label: r.label }));
}

export function diagnosisDiff(profile, setup, diagnosis) {
  if (!diagnosis) return [];
  const next = applyDiagnosis(profile, setup, diagnosis);
  return setupDiff(profile, setup, next);
}
