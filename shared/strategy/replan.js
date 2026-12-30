import { clamp, avg, formatDelta } from '../math.js';
import { buildRaceContext, stintCost, remainingTimeForPlan } from './sim.js';
import { buildRacePlans } from './planner.js';
import { compoundForRole, cliffRisk, roleLabel, fuelPerLap } from './tyres.js';

function actionScore(time, riskScore, riskAppetite) {
  return time + riskScore * (8 + 24 * (1 - riskAppetite));
}

function withOffset(plan, offset) {
  return {
    ...plan,
    stints: plan.stints.map((s) => ({
      ...s,
      startLap: s.startLap + offset,
      endLap: s.endLap + offset,
    })),
    pitLaps: plan.pitLaps.map((l) => l + offset),
  };
}

function buildStayAction(activePlan, state, fullCtx, riskAppetite) {
  if (!activePlan?.stints?.length) return null;
  const remaining = remainingTimeForPlan(activePlan, state, fullCtx);
  const risk = activePlan.riskScore ?? 0.2;
  return {
    id: 'stay',
    type: 'stay',
    label: '执行原计划',
    detail: activePlan.pitLaps?.length
      ? `按计划第 ${activePlan.pitLaps.filter((l) => l >= state.lap).join(' / ') || '—'} 圈进站`
      : '不再进站',
    totalTime: remaining,
    riskScore: risk,
    score: actionScore(remaining, risk, riskAppetite),
    stints: activePlan.stints,
    gain: 0,
  };
}

function candidateAfterPit({
  state, fullCtx, track, car, driver, setupEval, tyresData, newRole, k, riskAppetite,
  raceWearScale, wearRateFactor, fuelPerLapOverride,
}) {
  const remaining = state.totalLaps - state.lap;
  if (remaining - k <= 0) return null;
  const fuelAfter = state.fuel - (fuelPerLapOverride ?? fuelPerLap(track)) * k;
  const afterCtx = buildRaceContext({
    track, car, driver, setupEval, tyresData,
    totalLaps: remaining - k, fuelStart: Math.max(0, fuelAfter),
    wetness: state.wetness ?? 0, rainChance: 0,
    raceWearScale, wearRateFactor, fuelPerLapOverride,
  });
  const after = buildRacePlans({
    track, car, driver, setupEval, tyresData,
    totalLaps: remaining - k,
    startCompound: newRole,
    startTyreAge: 0,
    fuelStart: Math.max(0, fuelAfter),
    risk: riskAppetite,
    mandatoryStop: false,
    wetness: state.wetness ?? 0,
    rainChance: 0,
    raceWearScale, wearRateFactor, fuelPerLapOverride,
  });
  const afterPlan = after.best;
  const currentStint = stintCost(
    { ...fullCtx, fuelStart: state.fuel },
    {
      startLap: 0,
      endLap: k,
      role: state.compound,
      startAge: state.tyreAge ?? 0,
      push: 1,
    }
  );
  const pitLoss = track?.pitLoss ?? 21;
  const totalTime = currentStint.time + (k > 0 ? pitLoss : pitLoss) + afterPlan.totalTime;
  const risk = Math.max(
    afterPlan.riskScore ?? 0.2,
    cliffRisk((state.tyreAge ?? 0) + k, compoundForRole(track, tyresData, state.compound), 1)
  );
  const onDryInWet = (state.wetness ?? 0) > 0.4 && !['inter', 'wet'].includes(state.compound);
  const urgencyPenalty = onDryInWet ? k * 9 : 0;
  const stints = [
    {
      role: state.compound,
      startLap: state.lap,
      endLap: state.lap + k,
      startAge: state.tyreAge ?? 0,
      endAge: (state.tyreAge ?? 0) + k,
      compound: compoundForRole(track, tyresData, state.compound),
      wear: currentStint.wear,
      avgLap: currentStint.avgLap,
    },
    ...withOffset(afterPlan, state.lap + k).stints,
  ];
  return {
    id: `pit-${k}-${newRole}`,
    type: k === 0 ? 'pitNow' : 'pitLater',
    label: k === 0 ? `立即进站 · ${roleLabel(newRole)}` : `${k} 圈后进站 · ${roleLabel(newRole)}`,
    detail: `当前轮胎再跑 ${k} 圈，然后换 ${roleLabel(newRole)}`,
    pitLap: state.lap + k,
    newRole,
    totalTime,
    riskScore: risk,
    score: actionScore(totalTime, risk, riskAppetite) + urgencyPenalty,
    stints,
    afterPlan,
    gain: 0,
  };
}

function buildAlerts(state, track, tyresData, activePlan, pitLoss, analysis = null) {
  const alerts = [];
  const compound = compoundForRole(track, tyresData, state.compound);
  const wear = analysis?.tyres?.wearAvg ?? state.tyreWear ?? 0;
  const age = analysis?.tyres?.age ?? state.tyreAge ?? 0;
  const wetness = state.wetness ?? 0;

  if (wear > 85 || (compound && age > compound.cliff * 1.05)) {
    alerts.push({
      id: 'tyre-cliff', severity: 'critical', title: '轮胎接近悬崖',
      body: `当前 ${roleLabel(state.compound)} 已跑 ${age} 圈，磨损约 ${wear.toFixed(0)}%。继续推进可能突然掉速，建议本圈或下圈进站。`,
      action: 'box',
    });
  } else if (wear > 68) {
    alerts.push({
      id: 'tyre-wear', severity: 'warn', title: '轮胎进入管理窗口',
      body: `磨损约 ${wear.toFixed(0)}%，建议降低推进等级，准备进站窗口。`,
      action: 'manage',
    });
  }
  if (analysis?.tyres?.lapsToCliff !== null && analysis?.tyres?.lapsToCliff !== undefined && analysis.tyres.lapsToCliff <= 2) {
    alerts.push({
      id: 'tyre-analysis', severity: 'critical', title: '实测胎耗：即将到悬崖',
      body: `按实测 ${analysis.tyres.wearPerLap.toFixed(2)}%/圈，当前轮胎约还能跑 ${analysis.tyres.lapsToCliff.toFixed(1)} 圈。建议立即准备进站。`,
      action: 'box',
    });
  }

  if (wetness > 0.25 && compound && !['inter', 'wet'].includes(compound.id)) {
    alerts.push({
      id: 'rain-tyres', severity: 'critical', title: '赛道变湿，干胎风险高',
      body: `当前赛道湿度约 ${(wetness * 100).toFixed(0)}%，干胎每圈损失明显。优先换半雨胎，雨势更大时换全雨胎。`,
      action: 'wet',
    });
  }

  const fuel = analysis?.fuel?.current ?? state.fuel ?? 99;
  if (analysis?.fuel && analysis.fuel.margin < -0.5) {
    alerts.push({
      id: 'fuel-analysis', severity: 'critical', title: '实测油耗：完赛油量不足',
      body: `按实测 ${analysis.fuel.burnPerLap.toFixed(2)} kg/圈，剩余 ${analysis.remainingLaps} 圈还需 ${analysis.fuel.fuelToFinish.toFixed(1)} kg，当前 ${analysis.fuel.current.toFixed(1)} kg，每圈需省约 ${analysis.fuel.savingPerLap.toFixed(3)} kg。`,
      action: 'fuel',
    });
  } else if (fuel < 1.5) {
    alerts.push({
      id: 'fuel-critical', severity: 'critical', title: '燃油不足',
      body: `剩余燃油约 ${fuel.toFixed(1)} kg，无法完成剩余圈数。立即进入节油模式并考虑短停。`,
      action: 'fuel',
    });
  } else if (analysis?.fuel && analysis.fuel.margin < 2) {
    alerts.push({
      id: 'fuel-analysis-warn', severity: 'warn', title: '实测油耗：余量偏紧',
      body: `按实测 ${analysis.fuel.burnPerLap.toFixed(2)} kg/圈，完赛余量约 ${analysis.fuel.margin.toFixed(1)} kg。建议提前进入节油/滑行模式。`,
      action: 'fuel',
    });
  } else if (fuel < 3) {
    alerts.push({
      id: 'fuel-warn', severity: 'warn', title: '燃油余量偏紧',
      body: `剩余燃油约 ${fuel.toFixed(1)} kg，建议提前进入节油/滑行模式。`,
      action: 'fuel',
    });
  }

  if (state.sc) {
    alerts.push({
      id: 'sc-window', severity: 'success', title: '安全车进站窗口',
      body: `安全车期间进站损失约降至 ${Math.round(pitLoss * 0.55)} 秒。若轮胎年龄 > 10 圈或磨损 > 55%，优先进站。`,
      action: 'box',
    });
  }

  if ((state.damage ?? 0) > 25) {
    alerts.push({
      id: 'damage', severity: 'warn', title: '车辆损伤',
      body: `损伤约 ${state.damage}%，圈速与轮胎寿命可能受影响；若损伤继续扩大，考虑提前进站。`,
      action: 'inspect',
    });
  }

  if ((state.gapAhead ?? 99) < pitLoss + 2 && age >= 6 && state.lap > 5) {
    alerts.push({
      id: 'undercut', severity: 'info', title: 'Undercut 机会',
      body: `与前车差距约 ${(state.gapAhead ?? 0).toFixed(1)} 秒，小于进站损失。若轮胎状态允许，提前 1–2 圈进站可能完成翻越。`,
      action: 'undercut',
    });
  } else if ((state.gapBehind ?? 99) < pitLoss + 2 && age > 20) {    alerts.push({
      id: 'overcut-risk', severity: 'warn', title: '后车 undercut 风险',
      body: `后车差距约 ${(state.gapBehind ?? 0).toFixed(1)} 秒且你的轮胎更旧。若后车进站，需要立即反应或延长 stint。`,
      action: 'cover',
    });
  }

  if (activePlan?.pitLaps?.length) {
    const nextPit = activePlan.pitLaps.find((l) => l >= state.lap);
    if (nextPit && nextPit - state.lap <= 2) {
      alerts.push({
        id: 'pit-window', severity: 'info', title: '进站窗口临近',
        body: `原计划第 ${nextPit} 圈进站（还有 ${nextPit - state.lap} 圈）。确认轮胎状态与交通窗口。`,
        action: 'prepare',
      });
    }
  }

  const severityOrder = { critical: 0, warn: 1, success: 2, info: 3 };
  return alerts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);
}

export function replanRace({
  track, car, driver, setupEval, tyresData, state, activePlan,
  risk = 0.5, mandatoryStop = true, raceWearScale = 1, analysis = null,
}) {
  const remaining = Math.max(0, state.totalLaps - state.lap);
  if (remaining <= 0) {
    return { actions: [], alerts: [], summary: '比赛已结束。', best: null, stay: null, context: null };
  }

  const observedWear = analysis?.tyres?.wearPerLap;
  const modelWear = analysis?.tyres?.modelWearPerLap;
  const wearRateFactor = Number.isFinite(observedWear) && Number.isFinite(modelWear) && modelWear > 0
    ? clamp(observedWear / modelWear, 0.35, 3)
    : 1;
  const fuelPerLapOverride = analysis?.fuel?.burnPerLap && analysis.fuel.source !== 'model'
    ? analysis.fuel.burnPerLap
    : null;

  const fullCtx = buildRaceContext({
    track, car, driver, setupEval, tyresData,
    totalLaps: state.totalLaps,
    fuelStart: state.fuel,
    wetness: state.wetness ?? 0,
    rainChance: 0,
    raceWearScale, wearRateFactor, fuelPerLapOverride,
  });

  const stay = buildStayAction(activePlan, state, fullCtx, risk);
  const actions = stay ? [stay] : [];

  const wet = (state.wetness ?? 0) > 0.2;
  const roles = wet ? ['inter', 'wet'] : ['soft', 'medium', 'hard'];
  const candidateRoles = roles.filter((r) => r !== state.compound || remaining < 6);
  for (const k of [0, 1, 2, 3]) {
    for (const newRole of candidateRoles) {
      const action = candidateAfterPit({
        state, fullCtx, track, car, driver, setupEval, tyresData,
        newRole, k, riskAppetite: risk,
        raceWearScale, wearRateFactor, fuelPerLapOverride,
      });
      if (action) actions.push(action);
    }
  }

  if (!actions.length) {
    return { actions: [], alerts: [], summary: '剩余圈数不足，无法生成有效方案。', best: null, stay: null, context: null };
  }

  actions.sort((a, b) => a.score - b.score);
  const best = actions[0];
  for (const a of actions) a.gain = (stay?.totalTime ?? best.totalTime) - a.totalTime;
  const alerts = buildAlerts(state, track, tyresData, activePlan, track?.pitLoss ?? 21, analysis);

  const changeText = [];
  if (stay && best.type !== 'stay') {
    changeText.push(`${best.label}，相对原计划剩余时间 ${formatDelta(best.gain)} s`);
  } else if (best.type === 'stay') {
    changeText.push('维持原计划是最优选择。');
  }
  if (best.newRole && best.newRole !== state.compound) {
    changeText.push(`建议换 ${roleLabel(best.newRole)}。`);
  }
  if (alerts.some((a) => a.severity === 'critical')) {
    changeText.push('存在紧急告警，优先处理轮胎/天气/燃油风险。');
  }

  return {
    actions: actions.slice(0, 8),
    best,
    stay,
    alerts,
    summary: changeText.join(' ') || '暂无需要改变计划的理由。',
    diff: {
      oldPitLaps: activePlan?.pitLaps ?? [],
      newPitLaps: best.pitLaps ?? [],
      changed: best.type !== 'stay',
    },
    context: {
      remaining, risk, wet, roles,
      fuelPerLap: fullCtx.fuelPerLap, pitLoss: track?.pitLoss ?? 21,
      raceWearScale: fullCtx.raceWearScale,
      wearRateFactor,
      analysis,
    },
  };
}
