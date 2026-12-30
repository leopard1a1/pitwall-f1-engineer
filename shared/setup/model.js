import { clamp, avg, gaussian } from '../math.js';
import { normalizeSetup, getRange, PARAM_BY_ID } from './params.js';

const METRIC_KEYS = [
  'lowSpeed', 'midSpeed', 'highSpeed', 'straightLine', 'braking', 'traction',
  'stability', 'kerb', 'tyreLife', 'response', 'balance',
];

export const METRIC_META = {
  lowSpeed: { label: '低速弯', short: '低速' },
  midSpeed: { label: '中速弯', short: '中速' },
  highSpeed: { label: '高速弯', short: '高速' },
  straightLine: { label: '直道', short: '直道' },
  braking: { label: '制动', short: '制动' },
  traction: { label: '牵引', short: '牵引' },
  stability: { label: '稳定性', short: '稳定' },
  kerb: { label: '路肩/颠簸', short: '路肩' },
  tyreLife: { label: '轮胎寿命', short: '保胎' },
  response: { label: '转向响应', short: '响应' },
  balance: { label: '平衡', short: '平衡' },
};

export const DEFAULT_CONDITIONS = {
  wetness: 0,
  rain: 0,
  trackTemp: 26,
  airTemp: 22,
  sessionType: 'race',
  fuel: 60,
  grip: 1,
};

function fallbackDriver(driver = {}) {
  return {
    experience: 60,
    brakingAggression: 55,
    trailBraking: 55,
    throttleAggression: 55,
    smoothness: 60,
    kerbUse: 50,
    consistency: 60,
    tyreManagement: 60,
    preferredBalance: 0,
    assists: 30,
    ...driver,
  };
}

function fallbackCar(car = {}) {
  const a = car.attributes ?? {};
  return {
    ...car,
    attributes: {
      power: a.power ?? 85,
      downforce: a.downforce ?? 85,
      drag: a.drag ?? 85,
      mechanical: a.mechanical ?? 85,
      braking: a.braking ?? 85,
      tyreLife: a.tyreLife ?? 82,
      balance: a.balance ?? 0,
    },
  };
}

function fallbackTrack(track = {}) {
  const d = track.demands ?? {};
  return {
    ...track,
    demands: {
      lowSpeed: d.lowSpeed ?? 60,
      midSpeed: d.midSpeed ?? 60,
      highSpeed: d.highSpeed ?? 60,
      braking: d.braking ?? 60,
      traction: d.traction ?? 60,
      kerb: d.kerb ?? 50,
      roughness: d.roughness ?? 45,
      straightLine: d.straightLine ?? 60,
      tyreStressFront: d.tyreStressFront ?? 60,
      tyreStressRear: d.tyreStressRear ?? 60,
    },
  };
}

export function objectiveWeights(objective = 'race', driver = {}, sessionType = 'race', raceWearScale = 1) {
  const base = {
    qualifying: { lap: 2.2, tyre: 0.06, stability: 0.22, balance: 0.3 },
    race: { lap: 1.0, tyre: 0.85, stability: 0.65, balance: 0.45 },
    balanced: { lap: 1.2, tyre: 0.55, stability: 0.5, balance: 0.45 },
    wet: { lap: 0.9, tyre: 0.35, stability: 1.25, balance: 0.5 },
    tyreSave: { lap: 0.5, tyre: 2.2, stability: 0.6, balance: 0.4 },
  }[objective] ?? { lap: 1.0, tyre: 0.85, stability: 0.65, balance: 0.45 };

  const consistency = driver.consistency ?? 60;
  const tyreManagement = driver.tyreManagement ?? 60;
  const aggression = Math.max(driver.brakingAggression ?? 55, driver.throttleAggression ?? 55);

  const w = { ...base };
  w.stability *= 0.75 + ((100 - consistency) / 100) * 0.75;
  w.tyre *= 0.75 + ((100 - tyreManagement) / 100) * 0.65;
  w.stability *= 1 + Math.max(0, aggression - 60) / 250;
  // Shorter races compress tyre wear into fewer laps; that makes tyre life
  // more important, not less. Longer races spread the same wear over a stint.
  const wearScale = clamp(Number(raceWearScale) || 1, 1, 20);
  w.tyre *= clamp(1 + 0.18 * Math.log2(wearScale), 1, 1.9);
  if (sessionType === 'qualifying') {
    w.lap *= 1.1;
    w.tyre *= 0.7;
  }
  return w;
}

export function evaluateSetup(context) {
  const profile = context.profile;
  const setup = context.setup;
  const track = fallbackTrack(context.track);
  const car = fallbackCar(context.car);
  const driver = fallbackDriver(context.driver);
  const conditions = { ...DEFAULT_CONDITIONS, ...(context.conditions ?? {}) };
  const objective = context.objective ?? 'race';
  const wetness = clamp(conditions.wetness ?? 0, 0, 1);
  const fuel = clamp(conditions.fuel ?? 60, 0, 120);
  const raceWearScale = clamp(Number(context.raceWearScale ?? conditions.raceWearScale ?? 1) || 1, 1, 20);
  const n = normalizeSetup(profile, setup);

  // --- Aerodynamics -------------------------------------------------------
  const rideAvg = (n.frontRide + n.rearRide) / 2;
  const frontAero = 20 + 62 * n.frontWing + 8 * n.rearWing;
  const rearAero = 20 + 62 * n.rearWing + 8 * n.frontWing;
  const downforceRaw = 0.5 * (frontAero + rearAero) - 28 * rideAvg;
  const dragRaw = 18 + 38 * n.frontWing + 42 * n.rearWing - 18 * rideAvg;
  const downforce = clamp(downforceRaw * (1 - 0.22 * wetness), 0, 100);
  const drag = clamp(dragRaw * (1 - 0.04 * wetness), 0, 100);

  // --- Mechanical ---------------------------------------------------------
  const softF = 1 - n.frontSusp;
  const softR = 1 - n.rearSusp;
  const camberF = gaussian(n.frontCamber, 0.88, 0.3);
  const camberR = gaussian(n.rearCamber, 0.88, 0.3);
  const pressF = (gaussian(n.tyrePressureFL, 0.22, 0.38) + gaussian(n.tyrePressureFR, 0.22, 0.38)) / 2;
  const pressR = (gaussian(n.tyrePressureRL, 0.22, 0.38) + gaussian(n.tyrePressureRR, 0.22, 0.38)) / 2;

  const frontMech = clamp(
    48 + 6 * softF + 12 * camberF + 7 * (1 - n.frontArb) + 5 * pressF -
      4 * Math.max(0, n.frontToe - 0.55),
    0, 100
  );
  const rearMech = clamp(
    46 + 16 * softR + 12 * camberR + 7 * (1 - n.rearArb) + 5 * pressR,
    0, 100
  );
  const frontGrip = 0.6 * frontMech + 0.4 * downforce;
  const rearGrip = 0.6 * rearMech + 0.4 * downforce;

  // Positive balance = understeer; negative = oversteer.
  let balance =
    (rearGrip - frontGrip) * 0.9 +
    (n.rearWing - n.frontWing) * 18 +
    (n.diffOff - 0.3) * 12 -
    (n.diffOn - 0.3) * 10 +
    (n.brakeBias - 0.5) * 14 +
    (n.rearToe - 0.3) * 10 +
    (n.frontArb - 0.3) * 8 -
    (n.rearArb - 0.3) * 8;
  balance = clamp(balance, -100, 100);

  const targetBalance = clamp(
    (driver.preferredBalance ?? 0) * 3.2 +
      (car.attributes.balance ?? 0) * 25 +
      wetness * 8 +
      (fuel - 50) * 0.06,
    -35, 35
  );
  const balanceError = Math.abs(balance - targetBalance);

  const roughness = track.demands.roughness / 100;
  const kerbDemand = track.demands.kerb / 100;
  const bottomingRisk = clamp(
    (1 - rideAvg) * 42 + roughness * 28 + kerbDemand * 16 - softF * 15 - softR * 15 + (1 - softR) * 5,
    0, 100
  );

  let highSpeedStability = clamp(
    50 + 15 * n.rearWing + 12 * n.frontSusp + 10 * n.rearToe + 8 * n.diffOff -
      10 * n.diffOn - 8 * n.brakeBias - 0.2 * Math.max(0, balance) +
      12 * (1 - rideAvg) - 0.12 * track.demands.roughness - wetness * 8,
    0, 100
  );

  const smooth = clamp((driver.smoothness ?? 60) / 100, 0, 1);
  const lockupRisk = clamp(
    (1 - smooth) * 35 + n.brakePressure * 25 + (n.brakeBias - 0.5) * 20 +
      Math.abs(balance) * 0.15 - frontMech * 0.12 - wetness * 15,
    0, 100
  );

  const lowSpeed = clamp(
    0.46 * frontMech + 0.44 * rearMech + 0.10 * downforce -
      0.25 * Math.abs(balance) - 0.08 * bottomingRisk - wetness * 20,
    0, 100
  );
  const midSpeed = clamp(
    0.36 * frontMech + 0.32 * rearMech + 0.32 * downforce -
      0.20 * Math.abs(balance) - 0.10 * bottomingRisk - wetness * 18,
    0, 100
  );
  const highSpeed = clamp(
    0.15 * frontMech + 0.15 * rearMech + 0.55 * downforce + 0.15 * highSpeedStability -
      0.20 * Math.abs(balance) - 0.15 * bottomingRisk - wetness * 15,
    0, 100
  );
  const straightLine = clamp(
    0.70 * car.attributes.power + 0.30 * (100 - drag) - wetness * 6,
    0, 100
  );
  const braking = clamp(
    0.32 * car.attributes.braking + 0.28 * (40 + 55 * n.brakePressure) +
      0.18 * frontMech + 0.12 * (100 - lockupRisk) + 0.10 * (100 - bottomingRisk) -
      0.15 * Math.max(0, balance) - wetness * 15,
    0, 100
  );
  const traction = clamp(
    0.42 * rearMech + 0.18 * car.attributes.mechanical + 0.12 * (30 + 50 * n.diffOn) +
      0.10 * downforce + 0.10 * softR * 100 + 0.08 * (100 - bottomingRisk) -
      0.12 * Math.max(0, -balance) - wetness * 20,
    0, 100
  );
  const kerb = clamp(
    100 - 35 * avg([n.frontSusp, n.rearSusp]) - 25 * (1 - rideAvg) -
      15 * avg([n.frontArb, n.rearArb]) + 15 * softR + 10 * softF -
      track.demands.roughness * 0.12,
    0, 100
  );
  const response = clamp(
    0.35 * (40 + 45 * n.frontSusp) + 0.20 * (40 + 45 * n.rearSusp) +
      0.20 * (40 + 45 * n.frontArb) + 0.15 * (100 - drag) + 0.10 * (100 - bottomingRisk),
    0, 100
  );

  // Tyre life: lower is worse. Keep the baseline community setups around 70-85.
  let wear =
    8 +
    track.demands.tyreStressFront * 0.08 +
    track.demands.tyreStressRear * 0.10 +
    (1 - camberF) * 10 +
    (1 - camberR) * 10 +
    (n.tyrePressureFL + n.tyrePressureFR + n.tyrePressureRL + n.tyrePressureRR) * 2.5 +
    n.diffOn * 8 +
    n.brakeBias * 4 +
    (1 - softR) * 4 +
    n.frontArb * 2 -
    (car.attributes.tyreLife - 80) * 0.35 -
    ((driver.tyreManagement ?? 60) - 50) * 0.15 +
    ((driver.throttleAggression ?? 55) - 50) * 0.08;
  const tyreLife = clamp(100 - wear, 0, 100);

  const stability = clamp(
    0.32 * highSpeedStability +
      0.18 * rearMech +
      0.18 * (100 - lockupRisk) +
      0.14 * (100 - bottomingRisk) +
      0.18 * (100 - clamp(balanceError, 0, 100)),
    0, 100
  );

  const metrics = {
    lowSpeed, midSpeed, highSpeed, straightLine, braking, traction,
    stability, kerb, tyreLife, response, balance,
  };

  // Demand vs capability. Each demand is weighted by how important it is.
  const demandPairs = [
    ['lowSpeed', 'lowSpeed', 1.25],
    ['midSpeed', 'midSpeed', 1.0],
    ['highSpeed', 'highSpeed', 1.05],
    ['braking', 'braking', 0.85],
    ['traction', 'traction', 0.85],
    ['kerb', 'kerb', 0.35],
    ['roughness', 'kerb', 0.3],
    ['straightLine', 'straightLine', 1.4 - 0.12 * (track.downforce ?? 3)],
    ['tyreStressFront', 'tyreLife', 0.55],
    ['tyreStressRear', 'tyreLife', 0.6],
  ];
  let deficit = 0;
  let totalWeight = 0;
  const gaps = {};
  for (const [demandKey, metricKey, weight] of demandPairs) {
    const demand = clamp(track.demands[demandKey] / 100, 0, 1);
    const capability = clamp(metrics[metricKey] / 100, 0, 1);
    const gap = Math.max(0, demand - capability);
    gaps[demandKey] = { demand, capability, gap };
    deficit += weight * demand * gap;
    totalWeight += weight * demand;
  }
  const normalizedDeficit = totalWeight ? deficit / totalWeight : 0;

  const lapPenalty =
    normalizedDeficit * 6.5 +
    (balanceError / 100) * 0.55 +
    (bottomingRisk / 100) * 0.35 +
    (lockupRisk / 100) * 0.25;

  const tyreRisk = (100 - tyreLife) / 100;
  const stabilityRisk = (100 - stability) / 100;
  const balanceRisk = balanceError / 100;
  const weights = objectiveWeights(objective, driver, conditions.sessionType, raceWearScale);

  let score =
    lapPenalty * weights.lap +
    tyreRisk * weights.tyre +
    stabilityRisk * weights.stability +
    balanceRisk * weights.balance +
    (bottomingRisk / 100) * 0.3 +
    (lockupRisk / 100) * 0.2;

  // Wet track: penalise aggressive dry-oriented choices so the search respects
  // the same priors a real engineer would use.
  if (wetness > 0.1) {
    score += wetness * (
      Math.max(0, n.diffOn - 0.55) * 0.5 +
      Math.max(0, 0.55 - n.rearRide) * 0.5 +
      Math.max(0, 0.55 - n.frontSusp) * 0.25 +
      Math.max(0, 0.5 - n.brakeBias) * 0.4
    );
  }

  return {
    metrics,
    gaps,
    lapPenalty,
    score,
    risks: { tyreRisk, stabilityRisk, balanceRisk, bottomingRisk, lockupRisk },
    targets: { balance, targetBalance, balanceError },
    weights,
    normalizedDeficit,
    wetness,
    raceWearScale,
    meta: { track: track.id, objective, sessionType: conditions.sessionType, raceWearScale },
  };
}

export function predictedGain(fromEval, toEval) {
  if (!fromEval || !toEval) return 0;
  // Positive = the new setup is predicted to be faster.
  return (fromEval.lapPenalty - toEval.lapPenalty);
}

export function riskSummary(evaluation) {
  if (!evaluation) return [];
  const out = [];
  const { tyreRisk, stabilityRisk, bottomingRisk, lockupRisk } = evaluation.risks;
  if (tyreRisk > 0.3) out.push({ key: 'tyre', label: '轮胎损耗偏高', value: tyreRisk, severity: tyreRisk > 0.5 ? 'critical' : 'warn' });
  if (stabilityRisk > 0.35) out.push({ key: 'stability', label: '稳定性不足', value: stabilityRisk, severity: stabilityRisk > 0.55 ? 'critical' : 'warn' });
  if (bottomingRisk > 0.55) out.push({ key: 'bottoming', label: '触底风险', value: bottomingRisk, severity: 'warn' });
  if (lockupRisk > 0.5) out.push({ key: 'lockup', label: '锁死风险', value: lockupRisk, severity: 'warn' });
  if (!out.length) out.push({ key: 'ok', label: '风险可控', value: 0, severity: 'success' });
  return out;
}

export function metricsArray(evaluation) {
  return METRIC_KEYS.filter((k) => k !== 'balance').map((key) => ({
    key,
    value: clamp(evaluation.metrics[key], 0, 100),
    ...METRIC_META[key],
  }));
}

export function paramImpactLabel(paramId, delta) {
  const p = PARAM_BY_ID[paramId];
  if (!p) return '';
  const dir = delta > 0 ? '增加' : '减少';
  return `${p.label}${dir} ${Math.abs(delta)}`;
}

export { getRange };
