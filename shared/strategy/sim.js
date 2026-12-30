import { clamp, avg, percentile, mulberry32, gaussianRandom } from '../math.js';
import {
  degradationFactor, fuelPerLap, fuelEffectPerKg, weatherPenalty,
  compoundForRole, tyreWearAtAge, cliffRisk,
} from './tyres.js';

export function buildRaceContext({
  track, car, driver, setupEval, tyresData,
  totalLaps, fuelStart, wetness = 0, rainChance = 0,
  raceWearScale = 1, wearRateFactor = 1, fuelPerLapOverride = null,
}) {
  const metrics = setupEval?.metrics ?? {};
  const performance = avg([
    metrics.lowSpeed ?? 65, metrics.midSpeed ?? 65, metrics.highSpeed ?? 65,
    metrics.braking ?? 70, metrics.traction ?? 70,
  ]);
  const setupOffset = (82 - performance) * 0.02;
  const carOffset = (95 - ((car?.attributes?.power ?? 85) * 0.6 + (car?.attributes?.downforce ?? 85) * 0.4)) * 0.008;
  const driverOffset = (75 - (driver?.experience ?? 60)) * 0.006;
  const baseLap = (track?.baseLap ?? 90) + setupOffset + carOffset + driverOffset;
  const wearScale = clamp(Number(raceWearScale) || 1, 1, 20);
  const rateScale = clamp(Number(wearRateFactor) || 1, 0.25, 4);
  const consumption = Number.isFinite(Number(fuelPerLapOverride)) && Number(fuelPerLapOverride) > 0
    ? Number(fuelPerLapOverride)
    : fuelPerLap(track);
  const minFuel = consumption * totalLaps + 1.8;
  const fuel = clamp(fuelStart ?? Math.min(110, minFuel), 0, 120);
  const degFactor = degradationFactor({ track, car, driver, setupEval }) * wearScale * rateScale;
  return {
    track, car, driver, setupEval, tyresData,
    totalLaps, wetness, rainChance,
    baseLap, fuelStart: fuel, fuelPerLap: consumption,
    degFactor, minFuel,
    fuelEffect: fuelEffectPerKg(),
    raceWearScale: wearScale,
    wearRateFactor: rateScale,
  };
}

export function lapTime(ctx, { lap, role, age, fuel, push = 1, noise = 0 }) {
  const compound = compoundForRole(ctx.track, ctx.tyresData, role);
  if (!compound) return ctx.baseLap;
  const deg = compound.deg * ctx.degFactor;
  let tyreDelta = compound.pace + deg * Math.max(0, age - 1);
  if (age > compound.cliff) {
    tyreDelta += (age - compound.cliff) * 0.16;
  }
  const fuelDelta = (fuel - 60) * ctx.fuelEffect;
  const pushDelta = (1 - push) * 3.2;
  const wetDelta = weatherPenalty(compound, ctx.wetness);
  return ctx.baseLap + tyreDelta + fuelDelta + pushDelta + wetDelta + noise;
}

export function stintCost(ctx, { startLap, endLap, role, startAge = 0, push = 1, degFactor = 1, noiseFn = null }) {
  const laps = [];
  let fuel = ctx.fuelStart - ctx.fuelPerLap * startLap;
  let total = 0;
  const compound = compoundForRole(ctx.track, ctx.tyresData, role);
  for (let lap = startLap + 1; lap <= endLap; lap++) {
    const age = startAge + (lap - startLap);
    const localCtx = degFactor === 1 ? ctx : { ...ctx, degFactor: ctx.degFactor * degFactor };
    const noise = noiseFn ? noiseFn(lap) : 0;
    const t = lapTime(localCtx, { lap, role, age, fuel, push, noise });
    total += t;
    laps.push(t);
    fuel -= ctx.fuelPerLap;
  }
  const endAge = startAge + (endLap - startLap);
  const wear = tyreWearAtAge(endAge, compound, ctx.degFactor * degFactor, push);
  return {
    startLap, endLap, role, startAge, endAge, push,
    compound, laps, time: total, fuelEnd: Math.max(0, fuel),
    avgLap: laps.length ? total / laps.length : 0,
    firstLap: laps[0] ?? 0, lastLap: laps[laps.length - 1] ?? 0,
    wear, cliffRisk: cliffRisk(endAge, compound, ctx.degFactor * degFactor),
  };
}

export function planDeterministicTime(plan, ctx, { wetness = ctx.wetness, degFactor = 1, pitNoise = 0 } = {}) {
  let total = 0;
  const localCtx = { ...ctx, wetness };
  for (const stint of plan.stints) {
    const cost = stintCost(localCtx, {
      startLap: stint.startLap,
      endLap: stint.endLap,
      role: stint.role,
      startAge: stint.startAge ?? 0,
      push: stint.push ?? 1,
      degFactor,
    });
    total += cost.time;
  }
  total += (plan.stints.length - 1) * ((ctx.track?.pitLoss ?? 21) + pitNoise);
  return total;
}

export function simulatePlan(plan, ctx, { runs = 500, seed = 20231201, rainChance = ctx.rainChance ?? 0 } = {}) {
  const random = mulberry32(seed);
  const times = [];
  let cliffHits = 0;
  let fuelDeficits = 0;
  let pitTime = 0;
  const pitLoss = ctx.track?.pitLoss ?? 21;

  for (let r = 0; r < runs; r++) {
    const degNoise = 1 + gaussianRandom(random, 0, 0.12);
    let total = 0;
    let fuel = ctx.fuelStart;
    let cliffHit = false;
    let fuelDeficit = false;
    let scLap = null;
    if (random() < (ctx.track?.scChance ?? 0.35) && ctx.totalLaps > 1) {
      const short = ctx.totalLaps < 8;
      const window = short
        ? Math.max(1, ctx.totalLaps - 2)
        : Math.max(1, ctx.totalLaps - 8);
      scLap = short
        ? 2 + Math.floor(random() * window)
        : 5 + Math.floor(random() * window);
      scLap = clamp(scLap, 1, Math.max(1, ctx.totalLaps - 1));
    }

    for (let i = 0; i < plan.stints.length; i++) {
      const stint = plan.stints[i];
      const noise = (lap) => gaussianRandom(random, 0, 0.08);
      const cost = stintCost(
        { ...ctx, fuelStart: fuel },
        {
          startLap: 0,
          endLap: stint.endLap - stint.startLap,
          role: stint.role,
          startAge: stint.startAge ?? 0,
          push: stint.push ?? 1,
          degFactor: degNoise,
          noiseFn: noise,
        }
      );
      total += cost.time;
      fuel -= ctx.fuelPerLap * (stint.endLap - stint.startLap);
      if (cost.endAge > (cost.compound?.cliff ?? 999)) cliffHit = true;
      if (fuel < 0) fuelDeficit = true;
      if (i < plan.stints.length - 1) {
        let loss = pitLoss + Math.max(0, gaussianRandom(random, 1.8, 1.4));
        if (scLap !== null && Math.abs(stint.endLap - scLap) <= 2) loss *= 0.55;
        total += loss;
        pitTime += loss;
      }
    }
    if (cliffHit) cliffHits++;
    if (fuelDeficit) fuelDeficits++;
    times.push(total);
  }

  const sorted = [...times].sort((a, b) => a - b);
  const mean = avg(times);
  return {
    runs,
    mean,
    p10: percentile(sorted, 0.1),
    p50: percentile(sorted, 0.5),
    p90: percentile(sorted, 0.9),
    cliffProbability: cliffHits / runs,
    fuelDeficitProbability: fuelDeficits / runs,
    rainProbability: rainChance,
    avgPitLoss: pitTime / Math.max(1, runs),
    samples: sorted,
  };
}

export function remainingTimeForPlan(plan, state, ctx) {
  // Evaluate only the remainder of an active plan from the current lap.
  const stints = plan.stints
    .filter((s) => s.endLap > state.lap)
    .map((s) => ({
      ...s,
      startLap: Math.max(s.startLap, state.lap),
      startAge: s.startLap < state.lap && s.role === state.compound
        ? (s.startAge ?? 0) + (state.lap - s.startLap)
        : (s.startAge ?? 0),
    }));
  if (!stints.length) return 0;
  const adjusted = { ...plan, stints };
  const syntheticCtx = {
    ...ctx,
    fuelStart: state.fuel + ctx.fuelPerLap * state.lap,
    totalLaps: ctx.totalLaps,
  };
  return planDeterministicTime(adjusted, syntheticCtx);
}
