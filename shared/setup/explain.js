import { formatDelta, formatPct } from '../math.js';
import { METRIC_META } from './model.js';

export function explainOptimization(result) {
  if (!result) return [];
  const lines = [];
  const gain = result.gain ?? 0;
  lines.push({
    tone: gain > 0.02 ? 'good' : 'neutral',
    title: gain > 0.02 ? `预计每圈快 ${formatDelta(gain, 2)} s` : '与当前调教接近',
    body:
      gain > 0.02
        ? `基于 ${result.source ?? '模型'} 起点优化，预计相对当前调教有 ${formatDelta(gain, 2)} s 的圈速收益。`
        : '模型没有找到明显优于当前设定的方向，保留当前调教也是合理选择。',
  });

  const top = (result.changes ?? []).slice(0, 4);
  if (top.length) {
    lines.push({
      tone: 'neutral',
      title: '关键改动',
      body: top
        .map((c) => `${c.label} ${c.direction === 'up' ? '+' : ''}${c.delta}${c.unit ?? ''}`)
        .join(' · '),
    });
  }

  const m = result.evaluation?.metrics;
  if (m) {
    lines.push({
      tone: 'neutral',
      title: '模型判断',
      body: `低速 ${Math.round(m.lowSpeed)} · 高速 ${Math.round(m.highSpeed)} · 制动 ${Math.round(m.braking)} · 牵引 ${Math.round(m.traction)} · 保胎 ${Math.round(m.tyreLife)}`,
    });
    const balance = result.evaluation.targets?.balance ?? m.balance;
    if (Math.abs(balance) > 18) {
      lines.push({
        tone: 'warn',
        title: balance > 0 ? '偏推头' : '偏甩尾',
        body:
          balance > 0
            ? '模型判断当前设定前部抓地相对不足，若车手仍感觉推头，可优先降低收油锁止或软化前防倾杆。'
            : '模型判断后部相对活跃，若车手感觉甩尾，可提高收油锁止、后翼或刹车偏置前移。',
      });
    }
  }

  if (result.warnings?.length) {
    lines.push({ tone: 'warn', title: '注意事项', body: result.warnings.join(' ') });
  }
  return lines;
}

export function explainChange(change, evaluation) {
  const impact = [];
  const m = evaluation?.metrics;
  if (!m) return change.reason;
  switch (change.id) {
    case 'frontWing':
      impact.push('高速弯', '入弯');
      break;
    case 'rearWing':
      impact.push('高速稳定', '出弯牵引');
      break;
    case 'diffOn':
      impact.push('牵引', '后胎损耗');
      break;
    case 'diffOff':
      impact.push('入弯稳定', '旋转');
      break;
    case 'brakeBias':
      impact.push('制动稳定', '入弯旋转');
      break;
    case 'frontRide':
    case 'rearRide':
      impact.push('下压力', '触底风险');
      break;
    default:
      break;
  }
  return impact.length ? `${change.reason}（影响：${impact.join('、')}）` : change.reason;
}

export function metricLabel(key) {
  return METRIC_META[key]?.label ?? key;
}

export function formatRiskLine(risk) {
  if (!risk) return '';
  return `${risk.label} ${formatPct(risk.value * 100, 0)}`;
}
