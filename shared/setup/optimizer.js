import { clamp, roundTo, roundPrecision } from '../math.js';
import { evaluateSetup, predictedGain } from './model.js';
import {
  SETUP_PARAMS, PARAM_BY_ID, getRange, setupDiff, clampParam,
  normalizeParam, setupFromBaseline,
} from './params.js';

const DRY_MAX_DELTA = {
  frontWing: 5, rearWing: 5, diffOn: 5, diffOff: 5,
  frontCamber: 0.2, rearCamber: 0.2, frontToe: 0.02, rearToe: 0.03,
  frontSusp: 3, rearSusp: 3, frontArb: 2, rearArb: 2,
  frontRide: 2, rearRide: 2, brakePressure: 1, brakeBias: 2,
  tyrePressureFL: 0.3, tyrePressureFR: 0.3, tyrePressureRL: 0.3, tyrePressureRR: 0.3,
};

const WET_MAX_DELTA = {
  frontWing: 8, rearWing: 8, diffOn: 8, diffOff: 8,
  frontCamber: 0.3, rearCamber: 0.3, frontToe: 0.03, rearToe: 0.04,
  frontSusp: 5, rearSusp: 5, frontArb: 3, rearArb: 3,
  frontRide: 5, rearRide: 5, brakePressure: 4, brakeBias: 3,
  tyrePressureFL: 0.5, tyrePressureFR: 0.5, tyrePressureRL: 0.5, tyrePressureRR: 0.5,
};

function boundsFor(profile, context, paramId, locked) {
  const range = getRange(profile, paramId);
  let min = range.min;
  let max = range.max;
  if (locked.has(paramId)) {
    return { min: context.setup[paramId], max: context.setup[paramId], step: range.step };
  }

  const baseline = context.prior ?? context.baseline ?? context.setup;
  const base = baseline?.[paramId];
  const wetness = context.conditions?.wetness ?? 0;
  const track = context.track ?? {};
  const downforce = track.downforce ?? 3;
  const limits = wetness > 0.2 ? WET_MAX_DELTA : DRY_MAX_DELTA;
  const maxDelta = limits[paramId];

  if (Number.isFinite(base) && Number.isFinite(maxDelta)) {
    min = Math.max(min, base - maxDelta);
    max = Math.min(max, base + maxDelta);
  }

  if (wetness > 0.2 && Number.isFinite(base)) {
    if (paramId === 'rearRide') min = Math.max(min, base + 2);
    if (paramId === 'frontRide') min = Math.max(min, base + 1);
    if (paramId === 'frontSusp') max = Math.min(max, base - 1);
    if (paramId === 'rearSusp') max = Math.min(max, base - 1);
    if (paramId === 'diffOn') max = Math.min(max, base - 3);
    if (paramId === 'diffOff') max = Math.min(max, base - 2);
    if (paramId === 'brakeBias') min = Math.max(min, base + 1);
  }
  if ((track.demands?.roughness ?? 45) > 55 || (track.demands?.kerb ?? 50) > 60) {
    if ((paramId === 'frontRide' || paramId === 'rearRide') && Number.isFinite(base)) {
      min = Math.max(min, base - 1);
    }
    if ((paramId === 'frontSusp' || paramId === 'rearSusp') && Number.isFinite(base)) {
      max = Math.min(max, base + 2);
    }
  }
  // On smooth tracks the community baseline ride height is already the right
  // starting point; do not let the heuristic trade it away for a tiny stability
  // score improvement. Rough/kerb-heavy tracks (and wet) still allow changes.
  if (
    wetness <= 0.2 &&
    (track.demands?.roughness ?? 45) < 50 &&
    (track.demands?.kerb ?? 50) < 55 &&
    (paramId === 'frontRide' || paramId === 'rearRide') &&
    Number.isFinite(base)
  ) {
    min = base;
    max = base;
  }
  if (downforce <= 2 && Number.isFinite(base)) {
    if (paramId === 'frontWing') max = Math.min(max, base + 6);
    if (paramId === 'rearWing') max = Math.min(max, base + 6);
  }
  if (downforce >= 4 && Number.isFinite(base)) {
    if (paramId === 'frontWing') min = Math.max(min, base - 6);
    if (paramId === 'rearWing') min = Math.max(min, base - 6);
  }

  if (min > max) min = max;
  return { min, max, step: range.step };
}

function clampToBounds(profile, paramId, value, bounds) {
  const def = PARAM_BY_ID[paramId];
  const rounded = roundTo(value, bounds.step);
  return roundPrecision(clamp(rounded, bounds.min, bounds.max), def?.precision ?? 0);
}

function startSetup(profile, context, source, locked) {
  const out = {};
  for (const p of SETUP_PARAMS) {
    const bounds = boundsFor(profile, context, p.id, locked);
    const raw = source?.[p.id] ?? context.setup[p.id];
    out[p.id] = clampToBounds(profile, p.id, raw, bounds);
  }
  return out;
}

function candidateList(context) {
  const current = context.setup;
  const wet = (context.conditions?.wetness ?? 0) > 0.2;
  const list = [{ label: '当前调教', setup: current }];
  if (wet && context.wetBaseline) {
    list.push({ label: '湿地基准', setup: context.wetBaseline });
  } else {
    const preset = { ...current };
    const objective = context.objective ?? 'race';
    if (objective === 'qualifying') {
      preset.frontRide -= 1;
      preset.rearRide -= 1;
      preset.rearWing += 1;
      list.push({ label: '排位预设', setup: preset });
    } else if (objective === 'race') {
      preset.rearSusp -= 1;
      preset.rearRide += 1;
      list.push({ label: '正赛预设', setup: preset });
    } else if (objective === 'tyreSave') {
      preset.diffOn -= 2;
      preset.rearSusp -= 1;
      list.push({ label: '保胎预设', setup: preset });
    }
  }
  return list;
}

function greedySearch(context, profile, start, locked, maxChanges) {
  let setup = startSetup(profile, context, start, locked);
  let evaluation = evaluateSetup({ ...context, setup });
  let changedThisRun = 0;
  const touched = new Set();

  const tryOffsets = [1, -1, 2, -2, 3, -3];

  while (changedThisRun < maxChanges) {
    let best = null;
    for (const p of SETUP_PARAMS) {
      if (locked.has(p.id)) continue;
      const bounds = boundsFor(profile, context, p.id, locked);
      const current = setup[p.id];
      const values = new Set();
      for (const k of tryOffsets) {
        const v = clampToBounds(profile, p.id, current + k * bounds.step, bounds);
        if (v !== current) values.add(v);
      }
      // If the parameter has already been touched, allow a compensating double-step.
      if (touched.has(p.id) && current + 2 * bounds.step <= bounds.max) {
        values.add(clampToBounds(profile, p.id, current + 2 * bounds.step, bounds));
      }
      for (const value of values) {
        const candidate = { ...setup, [p.id]: value };
        const candidateEval = evaluateSetup({ ...context, setup: candidate });
        const improvement = evaluation.score - candidateEval.score;
        if (improvement > 1e-5 && (!best || improvement > best.improvement)) {
          best = { id: p.id, setup: candidate, evaluation: candidateEval, improvement, value };
        }
      }
    }
    if (!best) break;
    setup = best.setup;
    evaluation = best.evaluation;
    touched.add(best.id);
    changedThisRun++;
  }

  // Refine only the parameters we already touched. This avoids a last-minute
  // cascade of unrelated changes while still letting interacting settings settle.
  for (let pass = 0; pass < 2; pass++) {
    for (const id of touched) {
      const p = PARAM_BY_ID[id];
      if (!p) continue;
      const bounds = boundsFor(profile, context, id, locked);
      const current = setup[id];
      for (const k of [1, -1]) {
        const value = clampToBounds(profile, id, current + k * bounds.step, bounds);
        if (value === current) continue;
        const candidate = { ...setup, [id]: value };
        const candidateEval = evaluateSetup({ ...context, setup: candidate });
        if (candidateEval.score < evaluation.score - 1e-6) {
          setup = candidate;
          evaluation = candidateEval;
          break;
        }
      }
    }
  }

  return { setup, evaluation, startLabel: null };
}

export function optimizeSetup(context, options = {}) {
  const profile = context.profile;
  const locked = new Set(options.locked ?? []);
  const baseline = context.baseline ?? setupFromBaseline(profile, context.baselineData ?? {});
  const wet = (context.conditions?.wetness ?? 0) > 0.2;
  const prior = wet && context.wetBaseline ? context.wetBaseline : baseline;
  const normalizedContext = { ...context, baseline, prior, setup: context.setup };
  const currentEval = evaluateSetup(normalizedContext);

  const candidates = candidateList(normalizedContext);
  const maxChanges = wet ? 9 : 4;
  let best = null;
  for (const candidate of candidates) {
    const result = greedySearch(normalizedContext, profile, candidate.setup, locked, maxChanges);
    if (!best || result.evaluation.score < best.evaluation.score) {
      best = { ...result, source: candidate.label };
    }
  }

  const recommended = best.setup;
  const changes = setupDiff(profile, context.setup, recommended).map((change) => ({
    ...change,
    reason: changeReason(change, normalizedContext),
  }));

  const sensitivity = [];
  for (const p of SETUP_PARAMS) {
    if (locked.has(p.id)) continue;
    const bounds = boundsFor(profile, normalizedContext, p.id, locked);
    const plus = clampToBounds(profile, p.id, recommended[p.id] + bounds.step, bounds);
    const minus = clampToBounds(profile, p.id, recommended[p.id] - bounds.step, bounds);
    if (plus === recommended[p.id] && minus === recommended[p.id]) continue;
    const ePlus = evaluateSetup({ ...normalizedContext, setup: { ...recommended, [p.id]: plus } });
    const eMinus = evaluateSetup({ ...normalizedContext, setup: { ...recommended, [p.id]: minus } });
    const impact = Math.max(ePlus.score - best.evaluation.score, eMinus.score - best.evaluation.score);
    sensitivity.push({ id: p.id, label: p.label, impact, unit: p.unit, precision: p.precision });
  }
  sensitivity.sort((a, b) => b.impact - a.impact);

  const gain = predictedGain(currentEval, best.evaluation);
  const distance = averageNormalizedDistance(profile, recommended, prior);
  let confidence = 64 + (gain > 0 ? 7 : 0) + (best.evaluation.score < currentEval.score ? 5 : 0) - distance * 8;
  if (context.calibration?.samples > 0) confidence += Math.min(10, context.calibration.samples * 1.2);
  confidence = Math.round(clamp(confidence, 42, 94));

  const warnings = [];
  if (wet) {
    warnings.push('当前为湿地建议，干地请重新生成，并优先用半雨/全雨胎验证。');
  }
  if (best.evaluation.metrics.tyreLife < 55) {
    warnings.push('推荐调教偏耗胎，正赛长距离建议降低推进或改用保胎方案。');
  }
  if (best.evaluation.risks.bottomingRisk > 55) {
    warnings.push('车高偏低，粗糙赛道/路肩可能触底，先用安装圈验证。');
  }
  if (Math.abs(gain) < 0.02) {
    warnings.push('推荐与当前调教差异很小，可直接保留当前设定。');
  }
  if (changes.length > maxChanges) {
    warnings.push('改动较多（湿地/基准切换），建议分批验证并锁定关键参数。');
  }

  return {
    setup: recommended,
    evaluation: best.evaluation,
    currentEvaluation: currentEval,
    gain,
    changes,
    sensitivity: sensitivity.slice(0, 8),
    confidence,
    warnings,
    source: best.source,
    locked: [...locked],
    candidates: candidates.map((c) => c.label),
  };
}

function averageNormalizedDistance(profile, a, b) {
  let total = 0;
  let count = 0;
  for (const p of SETUP_PARAMS) {
    const t = Math.abs(normalizeParam(profile, p.id, a[p.id]) - normalizeParam(profile, p.id, b[p.id]));
    total += t;
    count++;
  }
  return count ? total / count : 0;
}

function changeReason(change, context) {
  const { id, direction } = change;
  const up = direction === 'up';

  switch (id) {
    case 'frontWing':
      return up
        ? '增加前翼，补足入弯/中高速前部抓地；代价是直道阻力。'
        : '降低前翼，释放直道速度；若入弯推头请谨慎。';
    case 'rearWing':
      return up
        ? '增加后翼，提升高速稳定与出弯信心，牺牲一点直道速度。'
        : '降低后翼，换取直道效率；高速弯尾部会更活跃。';
    case 'diffOn':
      return up
        ? '提高加速锁止，改善出弯牵引与旋转；后胎损耗会上升。'
        : '降低加速锁止，保护后胎并让出弯更可控。';
    case 'diffOff':
      return up
        ? '提高收油锁止，让入弯更稳定、减少甩尾。'
        : '降低收油锁止，增加入弯旋转；湿地慎用。';
    case 'frontCamber':
      return up
        ? '前倾角向 -2.5 靠拢，改善直线制动与牵引，弯中抓地略降。'
        : '前倾角更负，提升弯中侧向抓地，但制动/牵引与内侧胎耗变差。';
    case 'rearCamber':
      return up
        ? '后倾角向 -1.0 靠拢，改善出弯牵引与制动稳定。'
        : '后倾角更负，提升弯中抓地，但后胎损耗与出弯滑移增加。';
    case 'frontToe':
      return up
        ? '增加前束，提升入弯响应；直道阻力与胎耗略增。'
        : '减小前束，降低阻力与胎耗，入弯响应稍钝。';
    case 'rearToe':
      return up
        ? '增加后束，提升高速稳定与出弯可控性；旋转减少。'
        : '减小后束，释放旋转，但高速尾部更活跃。';
    case 'frontSusp':
      return up
        ? '前悬挂偏硬，提升响应与气动平台；路肩/颠簸容忍下降。'
        : '前悬挂偏软，提升机械抓地与路肩容忍；高速稳定性略降。';
    case 'rearSusp':
      return up
        ? '后悬挂偏硬，高速更稳，但出弯牵引下降。'
        : '后悬挂偏软，改善出弯牵引与路肩容忍，适合保胎/粗糙赛道。';
    case 'frontArb':
      return up
        ? '前防倾杆偏硬，减少前部侧倾但增加推头。'
        : '前防倾杆偏软，提升前部机械抓地与入弯旋转。';
    case 'rearArb':
      return up
        ? '后防倾杆偏硬，增加后部旋转，出弯更活跃。'
        : '后防倾杆偏软，提升出弯牵引与稳定性。';
    case 'frontRide':
      return up
        ? '抬高前车高，降低触底风险，牺牲一点前部下压力。'
        : '降低前车高，增加前部下压力；注意路肩与颠簸。';
    case 'rearRide':
      return up
        ? '抬高后车高，提升路肩/颠簸容忍与湿地稳定性。'
        : '降低后车高，增加后部地面效应与直道效率。';
    case 'brakePressure':
      return up
        ? '提高刹车压力，缩短制动距离；锁死风险上升。'
        : '降低刹车压力，减少锁死与前胎平斑风险。';
    case 'brakeBias':
      return up
        ? '刹车偏置前移，提升制动稳定性；前胎负担增加。'
        : '刹车偏置后移，增加入弯旋转；后部稳定性下降。';
    case 'tyrePressureFL':
    case 'tyrePressureFR':
      return up
        ? '提高前胎压，提升直道效率与响应；过热/胎耗风险增加。'
        : '降低前胎压，增加接地面积与弯中抓地；直道略慢。';
    case 'tyrePressureRL':
    case 'tyrePressureRR':
      return up
        ? '提高后胎压，降低滚阻；出弯牵引与耐热性下降。'
        : '降低后胎压，提升出弯牵引与耐热性；直道略慢。';
    default:
      return up ? '提高该参数以匹配赛道/车手需求。' : '降低该参数以匹配赛道/车手需求。';
  }
}

export function optimizePresets(context, options = {}) {
  const objectives = options.objectives ?? ['qualifying', 'race', 'tyreSave'];
  return objectives.map((objective) => {
    const result = optimizeSetup({ ...context, objective }, options);
    return { objective, ...result };
  });
}
