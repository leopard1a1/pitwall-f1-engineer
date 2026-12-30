import { clamp, avg, roundPrecision } from '../math.js';
import { buildRaceContext, stintCost, simulatePlan } from './sim.js';
import { compoundForRole, roleLabel, fuelPerLap, cliffRisk, weatherPenalty, rolesForTrack } from './tyres.js';

function riskPenalty(riskScore, riskAppetite) {
  return riskScore * (8 + 24 * (1 - riskAppetite));
}

function makeStint(ctx, startLap, endLap, role, startAge, push, degFactor = 1) {
  const cost = stintCost(ctx, { startLap, endLap, role, startAge, push, degFactor });
  return {
    role,
    startLap,
    endLap,
    startAge,
    endAge: cost.endAge,
    push,
    compound: cost.compound,
    laps: endLap - startLap,
    avgLap: cost.avgLap,
    firstLap: cost.firstLap,
    lastLap: cost.lastLap,
    fuelEnd: cost.fuelEnd,
    wear: cost.wear,
    cliffRisk: cost.cliffRisk,
    time: cost.time,
  };
}

function reconstruct(state) {
  const stints = [];
  let cur = state;
  while (cur) {
    stints.unshift({
      role: cur.role,
      startLap: cur.startLap,
      endLap: cur.lap,
      startAge: cur.startAge ?? 0,
    });
    cur = cur.prev;
  }
  return stints;
}

function bestForStintCount(ctx, stintCount, startRole, roles, minStint) {
  const totalLaps = ctx.totalLaps;
  const startAge = ctx.startTyreAge ?? 0;
  const push = ctx.push ?? 1;
  const firstMax = totalLaps - minStint * (stintCount - 1);
  if (firstMax < minStint) return [];

  let prev = new Map();
  for (let lap = minStint; lap <= firstMax; lap++) {
    const cost = stintCost(ctx, { startLap: 0, endLap: lap, role: startRole, startAge, push });
    prev.set(`${lap}|${startRole}`, {
      lap, role: startRole, startLap: 0, startAge,
      cost: cost.time,
      prev: null,
    });
  }
  if (stintCount === 1) {
    return [...prev.values()].filter((s) => s.lap === totalLaps);
  }

  for (let k = 2; k <= stintCount; k++) {
    const next = new Map();
    const remaining = stintCount - k;
    for (const state of prev.values()) {
      const maxEnd = totalLaps - minStint * remaining;
      const minEnd = state.lap + minStint;
      for (let endLap = minEnd; endLap <= maxEnd; endLap++) {
        for (const role of roles) {
          if (role === state.role) continue;
          const cost = stintCost(ctx, { startLap: state.lap, endLap, role, startAge: 0, push });
          const total = state.cost + (ctx.track?.pitLoss ?? 21) + cost.time;
          const key = `${endLap}|${role}`;
          const existing = next.get(key);
          if (!existing || total < existing.cost) {
            next.set(key, {
              lap: endLap, role, startLap: state.lap, startAge: 0,
              cost: total,
              prev: state,
            });
          }
        }
      }
    }
    prev = next;
  }

  return [...prev.values()].filter((s) => s.lap === totalLaps);
}

function planRisk(ctx, stints, fuelStart) {
  const maxCliff = Math.max(0, ...stints.map((s) => cliffRisk(s.endAge, compoundForRole(ctx.track, ctx.tyresData, s.role), ctx.degFactor)));
  const fuelMargin = fuelStart - ctx.fuelPerLap * ctx.totalLaps;
  const fuelRisk = clamp((2.5 - fuelMargin) / 6, 0, 1);
  const wetPlan = stints.every((s) => s.role === 'inter' || s.role === 'wet');
  const weatherRisk = (ctx.rainChance ?? 0) * (wetPlan ? 0.2 : 0.72);
  const riskScore = clamp(0.55 * maxCliff + 0.25 * fuelRisk + 0.2 * weatherRisk, 0, 1);
  return { riskScore, fuelMargin, maxCliff, fuelRisk, weatherRisk, wetPlan };
}

function planLabel(stints, ctx) {
  const roles = stints.map((s) => roleLabel(s.role)).join(' → ');
  const stops = stints.length - 1;
  return `${stops === 0 ? '零停' : stops === 1 ? '一停' : `${stops} 停`} · ${roles}`;
}

function buildPlan(ctx, stints, meta) {
  const fuelStart = ctx.fuelStart;
  const totalTime = stints.reduce((a, s) => a + s.time, 0) +
    (stints.length - 1) * (ctx.track?.pitLoss ?? 21);
  const risk = planRisk(ctx, stints, fuelStart);
  const penalty = riskPenalty(risk.riskScore, ctx.riskAppetite ?? 0.5);
  return {
    id: `plan-${stints.map((s) => `${s.role}-${s.endLap}`).join('_')}`,
    stops: stints.length - 1,
    stints,
    pitLaps: stints.slice(0, -1).map((s) => s.endLap),
    totalTime,
    score: totalTime + penalty,
    riskScore: risk.riskScore,
    risk,
    fuelStart,
    fuelEnd: fuelStart - ctx.fuelPerLap * ctx.totalLaps,
    fuelPerLap: ctx.fuelPerLap,
    label: planLabel(stints, ctx),
    ...meta,
  };
}

function buildContingencies(plan, ctx) {
  const out = [];
  if ((ctx.track?.scChance ?? 0) > 0.3) {
    out.push({
      type: 'sc',
      title: '安全车窗口',
      body: `本赛道安全车概率约 ${Math.round((ctx.track.scChance ?? 0) * 100)}%。若进站窗口内出 SC，进站损失可降至约 ${Math.round((ctx.track?.pitLoss ?? 21) * 0.55)} 秒，优先在 SC 期间完成进站。`,
    });
  }
  if ((ctx.rainChance ?? 0) > 0.15) {
    out.push({
      type: 'rain',
      title: '降雨预案',
      body: `降雨概率约 ${Math.round((ctx.rainChance ?? 0) * 100)}%。若干胎遇雨，半雨胎相对干胎每圈约快 ${Math.abs(weatherPenalty(compoundForRole(ctx.track, ctx.tyresData, 'medium'), 0.7) - weatherPenalty(compoundForRole(ctx.track, ctx.tyresData, 'inter'), 0.7)).toFixed(1)} 秒；在雨势达到半雨窗口时立即进站。`,
    });
  }
  if (plan.risk?.fuelMargin < 2) {
    out.push({
      type: 'fuel',
      title: '燃油余量偏紧',
      body: `当前方案燃油余量约 ${plan.risk.fuelMargin.toFixed(1)} kg。建议起步多带 1–2 kg，或在第 ${Math.floor(ctx.totalLaps * 0.6)} 圈后进入节油模式。`,
    });
  }
  if (plan.stints.some((s) => s.cliffRisk > 0.5)) {
    out.push({
      type: 'tyre',
      title: '轮胎悬崖',
      body: '至少一段 stint 接近轮胎悬崖。若圈速突然掉落 0.5 秒以上，立即执行进站或切换到保胎模式。',
    });
  }
  if ((ctx.raceWearScale ?? 1) > 1.5) {
    out.push({
      type: 'tyre',
      title: '短程赛胎耗放大',
      body: `本场赛程较短，单圈胎耗约为 100% 赛程的 ${(ctx.raceWearScale ?? 1).toFixed(1)} 倍。计划已按放大后的胎耗计算，优先保胎/多停；若游戏内实际胎耗不同，可在计划页调整“胎耗倍率”。`,
    });
  }
  return out;
}

export function buildRacePlans(input) {
  const {
    track, car, driver, setupEval, tyresData,
    totalLaps, fuelStart, risk = 0.5, mandatoryStop = true,
    wetness = 0, rainChance = 0, sprint = false,
    raceWearScale = 1, fuelPerLapOverride = null, wearRateFactor = 1,
  } = input;
  const wet = wetness > 0.2;
  const roles = wet ? ['inter', 'wet'] : ['soft', 'medium', 'hard'];
  let startRole = input.startCompound ?? (wet ? 'inter' : 'medium');
  if (!roles.includes(startRole)) startRole = roles[0];

  const baseCtx = buildRaceContext({
    track, car, driver, setupEval, tyresData,
    totalLaps, fuelStart, wetness, rainChance,
    raceWearScale, fuelPerLapOverride, wearRateFactor,
  });
  const ctx = {
    ...baseCtx,
    startTyreAge: input.startTyreAge ?? 0,
    push: input.push ?? (risk > 0.7 ? 1.02 : risk < 0.3 ? 0.96 : 1),
    riskAppetite: risk,
    startLap: input.startLap ?? 0,
    wetMode: wet,
  };
  const minStint = totalLaps <= 10 ? 1 : Math.max(2, Math.floor(totalLaps / (wet ? 12 : 18)));
  const stress = ((track?.demands?.tyreStressFront ?? 60) + (track?.demands?.tyreStressRear ?? 60)) / 2;
  const maxStints = wet ? 2 : sprint ? 2 : totalLaps <= 8 ? 2 : totalLaps >= 70 && stress > 60 ? 4 : 3;
  const minStints = mandatoryStop && !sprint && !wet && totalLaps >= 2 ? 2 : 1;

  const candidates = [];
  for (let stintCount = minStints; stintCount <= maxStints; stintCount++) {
    const terminals = bestForStintCount(ctx, stintCount, startRole, roles, minStint);
    for (const terminal of terminals) {
      const stints = reconstruct(terminal).map((s) =>
        makeStint(ctx, s.startLap, s.endLap, s.role, s.startAge, ctx.push)
      );
      if (mandatoryStop && !wet && new Set(stints.map((s) => s.role)).size < 2) continue;
      if (stints.some((s) => s.endLap > totalLaps)) continue;
      if (stints.some((s) => s.cliffRisk > 0.85)) continue;
      const plan = buildPlan(ctx, stints, { startRole });
      candidates.push(plan);
    }
  }

  // Keep the best plan per stop count so the UI shows genuinely different options.
  const dedup = new Map();
  for (const plan of candidates) {
    const key = `${plan.stops}|${plan.stints.map((s) => s.role).join('-')}`;
    const existing = dedup.get(key);
    if (!existing || plan.score < existing.score) dedup.set(key, plan);
  }
  let plans = [...dedup.values()].sort((a, b) => a.score - b.score);
  if (!plans.length) {
    if (totalLaps <= 1) {
      const stints = [makeStint(ctx, 0, totalLaps, startRole, ctx.startTyreAge ?? 0, ctx.push)];
      plans = [buildPlan(ctx, stints, { startRole })];
    } else {
      // Fallback: a safe one-stop plan if the DP found nothing (short races
      // need a valid mid-point strictly inside the race distance).
      const mid = clamp(Math.floor(totalLaps / 2), 1, totalLaps - 1);
      const stints = [
        makeStint(ctx, 0, mid, startRole, ctx.startTyreAge ?? 0, ctx.push),
        makeStint(ctx, mid, totalLaps, startRole === 'hard' ? 'medium' : 'hard', 0, ctx.push),
      ];
      plans = [buildPlan(ctx, stints, { startRole })];
    }
  }
  plans = plans.slice(0, 3);
  const bestTime = Math.min(...plans.map((p) => p.totalTime));
  for (const plan of plans) {
    plan.deltaToBest = plan.totalTime - bestTime;
    plan.monteCarlo = simulatePlan(plan, ctx, { runs: 400, seed: 20231201 + plan.stops * 11, rainChance });
    plan.riskScore = Math.max(plan.riskScore, plan.monteCarlo.cliffProbability);
    plan.score = plan.totalTime + riskPenalty(plan.riskScore, risk);
    plan.contingencies = buildContingencies(plan, ctx);
    plan.notes = planNotes(plan, ctx);
  }
  plans.sort((a, b) => a.score - b.score);
  return {
    plans,
    best: plans[0],
    ctx: {
      totalLaps, startRole, roles, fuelStart: ctx.fuelStart,
      fuelPerLap: ctx.fuelPerLap, minFuel: ctx.minFuel,
      wetness, risk, mandatoryStop, wet,
      raceWearScale: ctx.raceWearScale,
      raceKm: (track?.lengthKm ?? 0) * totalLaps,
      racePercent: track?.laps ? totalLaps / track.laps : null,
    },
  };
}

function planNotes(plan, ctx) {
  const notes = [];
  const stints = plan.stints;
  if (stints.length === 1) {
    notes.push('零停方案只建议冲刺赛或湿地无强制进站时使用。');
  } else {
    notes.push(`进站圈：${plan.pitLaps.join(' / ')}，进站窗口建议前后各留 1 圈弹性。`);
  }
  const longest = [...stints].sort((a, b) => b.laps - a.laps)[0];
  if (longest && longest.cliffRisk > 0.35) {
    notes.push(`第 ${longest.startLap + 1}–${longest.endLap} 圈是轮胎悬崖风险段，建议保胎。`);
  }
  if (plan.fuelEnd < 1.5) {
    notes.push('燃油余量很小，起步/进站后注意油耗与滑行。');
  }
  if ((ctx.raceWearScale ?? 1) > 1.5) {
    notes.push(`短程赛胎耗倍率约 ×${(ctx.raceWearScale ?? 1).toFixed(1)}，进站窗口前注意胎温与磨损。`);
  }
  return notes;
}

export function formatPlanTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}
