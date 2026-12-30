import { buildRacePlans } from './planner.js';
import { weekendCompounds, roleLabel } from './tyres.js';

export function buildWeekendPlan({
  track, car, driver, setupEval, tyresData,
  fuelStart, risk = 0.5, wetness = 0, rainChance = 0,
  totalLaps = track?.laps, raceWearScale = 1, fuelPerLapOverride = null,
}) {
  const compounds = weekendCompounds(track, tyresData);
  const soft = compounds.soft?.id ?? 'C5';
  const medium = compounds.medium?.id ?? 'C4';
  const hard = compounds.hard?.id ?? 'C3';

  const practice = [
    {
      id: 'install',
      title: '安装圈 / 系统检查',
      laps: 3,
      tyre: 'medium',
      fuel: 35,
      items: ['确认 UDP 与遥测连接', '检查刹车温度/胎压', '确认调教是否为当前版本', '记录直道极速与第一段感觉'],
    },
    {
      id: 'aero',
      title: '空气动力对比',
      laps: 4,
      tyre: 'medium',
      fuel: 30,
      items: ['前后翼各做一次 ±2 点击对比', '记录高速弯平衡与直道尾速', '每次只改一项，跑 3 个干净圈'],
    },
    {
      id: 'tyre',
      title: '轮胎对比',
      laps: 8,
      tyre: 'soft',
      fuel: 35,
      items: [`软胎 ${soft} 3 圈 + 中性胎 ${medium} 3 圈`, '比较第一圈抓地与第 3 圈衰退', '记录胎温/胎压变化'],
    },
    {
      id: 'long',
      title: '长距离 / 保胎',
      laps: Math.min(14, Math.max(3, Math.round((totalLaps ?? track.laps) / 5))),
      tyre: 'medium',
      fuel: 85,
      items: [`中性胎 ${medium} 长距离`, '目标：稳定圈速 + 轮胎寿命', '记录每圈油耗与胎耗'],
    },
    {
      id: 'qualiSim',
      title: '排位模拟',
      laps: 3,
      tyre: 'soft',
      fuel: 15,
      items: [`软胎 ${soft} 冲刺圈`, '检查 ERS/刹车平衡', '确认排位调教与正赛调教的差异'],
    },
  ];

  const qualifying = [
    {
      id: 'q1',
      title: 'Q1 第一轮',
      outlap: 1,
      push: 2,
      cool: 1,
      tyre: 'soft',
      fuel: 12,
      notes: ['出场圈预热刹车', '第一个冲刺圈保守 0.2s', '第二个冲刺圈全力', '冷却圈回收 ERS'],
    },
    {
      id: 'q2',
      title: 'Q2 第一轮',
      outlap: 1,
      push: 2,
      cool: 1,
      tyre: 'soft',
      fuel: 10,
      notes: ['确认交通窗口', '使用新软胎', '注意赛道限制'],
    },
    {
      id: 'q3',
      title: 'Q3 两轮',
      outlap: 1,
      push: 2,
      cool: 1,
      tyre: 'soft',
      fuel: 8,
      notes: ['第一轮保底', '第二轮全力', '若交通不佳，优先保轮胎温度'],
    },
  ];

  const race = buildRacePlans({
    track, car, driver, setupEval, tyresData,
    totalLaps: totalLaps ?? track.laps,
    fuelStart,
    risk,
    mandatoryStop: true,
    wetness,
    rainChance,
    raceWearScale,
    fuelPerLapOverride,
  });

  return {
    practice,
    qualifying,
    race,
    compoundSummary: {
      soft: `${roleLabel('soft')} ${soft}`,
      medium: `${roleLabel('medium')} ${medium}`,
      hard: `${roleLabel('hard')} ${hard}`,
    },
  };
}
