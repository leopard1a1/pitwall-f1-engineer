import { icon } from '../icons.js';
import { fmtDelta, fmtNum, fmtPct, fmtTime, weatherGlyph, weatherLabel } from '../format.js';
import { statCard, tyreChip } from '../components/ui.js';

function go(id) { location.hash = `#/${id}`; }

export function render(root, store) {
  const s = store.state;
  const track = store.track;
  const car = store.car;
  const profile = store.profile;
  const rec = s.recommendation;
  const plan = s.planResult;
  const best = plan?.best ?? s.activePlan;
  const live = s.live;
  const setup = s.setup;
  const wet = s.conditions.wetness > 0.2;

  const setupState = rec ? `${rec.gain > 0.02 ? fmtDelta(rec.gain) + 's' : '已优化'}` : '未生成';
  const planState = best ? `${best.stops === 0 ? '零停' : best.stops === 1 ? '一停' : `${best.stops} 停`}` : '未生成';
  const connection = live.mode === 'demo' ? '演示' : live.mode === 'udp' ? (live.connected ? 'UDP 在线' : 'UDP 等待') : '离线';

  const stints = best?.stints ?? [];
  const compoundSummary = stints.map((st) => `${tyreChip(st.compound)}`).join('<span class="dim">→</span>');

  const tips = [];
  if (!rec) tips.push({ icon: 'setup', text: '先生成一套针对当前赛道、车辆和驾驶风格的调教。', action: '去调教', go: 'setup' });
  if (!plan) tips.push({ icon: 'plan', text: '确定起步轮胎、燃油和进站窗口，生成正赛计划。', action: '去计划', go: 'plan' });
  if ((s.conditions.rain ?? track.rainChance ?? 0) > 0.2) tips.push({ icon: 'weather', text: '本场降雨概率较高，建议提前准备半雨胎/全雨胎预案。', action: '看计划', go: 'plan' });
  if (!s.testLog.length) tips.push({ icon: 'target', text: '还没有实测记录。跑 3 个干净圈并记录圈速，可提高后续建议置信度。', action: '去调教', go: 'setup' });
  if (!tips.length) tips.push({ icon: 'check', text: '调教与计划已就绪。可以启动演示或连接 F1 23，进入实时工程师模式。', action: '去实时', go: 'live' });

  root.innerHTML = `
    <div class="page">
      <section class="overview-hero">
        <div class="hero-card">
          <span class="eyebrow">Round ${track.round} · ${profile.name} · ${store.sessionLabel}</span>
          <div class="hero-title">${track.name}<span>.</span></div>
          <div class="hero-track">${track.circuit} · ${track.lengthKm.toFixed(3)} km · ${store.raceLabel}</div>
          <div class="hero-meta" style="margin-top:16px">
            <span>${car.name}</span>
            <span>${weatherGlyph(s.conditions.wetness)} ${weatherLabel(s.conditions.wetness)} · ${Math.round(s.conditions.trackTemp)}°C</span>
            <span>${icon('flag')} 下压力 ${track.downforce}/5</span>
            <span>${icon('clock')} 进站损失 ${track.pitLoss}s</span>
          </div>
          <div class="hero-actions">
            <button class="btn btn-primary" data-action="gen-setup" type="button">${icon('setup')} 生成调教</button>
            <button class="btn" data-go="plan" type="button">${icon('plan')} 比赛计划</button>
            <button class="btn btn-ghost" data-go="live" type="button">${icon('live')} 实时工程师</button>
          </div>
        </div>

        <div class="quick-card">
          <div class="row-between">
            <div>
              <span class="eyebrow">Quick Start</span>
              <h2 style="margin-top:4px">三步进入比赛周末</h2>
            </div>
            <span class="badge info">F1 23</span>
          </div>
          <div class="quick-steps">
            <div class="quick-step">
              <span class="n">1</span>
              <div><strong>定调教</strong>选择赛道、车辆、驾驶风格，生成干/湿调教。</div>
            </div>
            <div class="quick-step">
              <span class="n">2</span>
              <div><strong>定计划</strong>确定起步胎、燃油、进站窗口与天气预案。</div>
            </div>
            <div class="quick-step">
              <span class="n">3</span>
              <div><strong>进比赛</strong>接 UDP 或演示，让工程师随圈速实时改计划。</div>
            </div>
          </div>
          <div class="row" style="margin-top:14px">
            <button class="btn btn-sm" data-go="setup" type="button">打开调教台 ${icon('chevron')}</button>
            <button class="btn btn-sm btn-ghost" data-action="start-demo" type="button">${icon('play')} 演示</button>
          </div>
        </div>
      </section>

      <section class="grid-4">
        ${statCard({ label: '当前调教', value: rec ? (rec.gain > 0.02 ? fmtDelta(rec.gain) : '已优化') : '待生成', unit: rec && rec.gain > 0.02 ? 's/圈' : '', hint: rec ? `置信度 ${rec.confidence}%` : '基于社区基准', tone: rec ? 'green' : '' })}
        ${statCard({ label: '比赛计划', value: planState, hint: best ? best.label : '尚未规划', tone: best ? 'accent' : '' })}
        ${statCard({ label: '遥测', value: connection, hint: live.mode === 'off' ? '演示或 F1 23 UDP' : (live.snapshot?.player?.lap ? `第 ${live.snapshot.player.lap} 圈` : '等待数据'), tone: live.connected ? 'green' : '' })}
        ${statCard({ label: '实测记录', value: String(s.testLog.length), unit: '条', hint: s.testLog.length ? '用于校准模型' : '跑 3 圈后记录' })}
      </section>

      <section class="split">
        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div><h2>调教快照</h2><div class="sub">${wet ? '湿地' : '干地'} · ${store.sessionLabel} · 目标 ${s.objective === 'race' ? '正赛' : s.objective === 'qualifying' ? '单圈' : s.objective === 'tyreSave' ? '保胎' : s.objective === 'wet' ? '湿地' : '平衡'}</div></div>
              <button class="btn btn-sm" data-go="setup" type="button">进入调教台</button>
            </div>
            <div class="card-body">
              <div class="grid-4" style="gap:10px">
                <div class="stat"><span class="label">前翼 / 后翼</span><span class="value mono">${setup.frontWing} / ${setup.rearWing}</span></div>
                <div class="stat"><span class="label">刹车偏置</span><span class="value mono">${setup.brakeBias}%</span></div>
                <div class="stat"><span class="label">差速器 加速/收油</span><span class="value mono">${setup.diffOn} / ${setup.diffOff}</span></div>
                <div class="stat"><span class="label">前后车高</span><span class="value mono">${setup.frontRide} / ${setup.rearRide}</span></div>
              </div>
              ${rec ? `
                <div class="rec-hero" style="margin-top:14px">
                  <div class="gain">${rec.gain > 0 ? '+' : ''}${fmtNum(rec.gain, 2)}<small>s / 圈</small></div>
                  <div class="rec-meta">
                    <strong>${rec.source} · ${rec.changes.length} 项改动</strong>
                    <span>置信度 ${rec.confidence}% · 预测相对当前调教</span>
                  </div>
                  <div class="spacer"></div>
                  <button class="btn btn-sm btn-primary" data-action="apply-rec" type="button">应用推荐</button>
                </div>
              ` : `<div class="notice" style="margin-top:14px">${icon('info')} 尚未生成个性化调教。点击“生成调教”开始。</div>`}
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <div><h2>工程师提示</h2><div class="sub">根据当前项目自动生成</div></div>
              <span class="chip cyan">${tips.length} 条</span>
            </div>
            <div class="card-body stack-sm">
              ${tips.map((t) => `
                <div class="row-between" style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,.035)">
                  <div class="row" style="min-width:0">
                    <span class="badge info">${icon(t.icon)}</span>
                    <span style="font-size:11.5px;color:var(--muted)">${t.text}</span>
                  </div>
                  <button class="btn btn-ghost btn-sm" data-go="${t.go}" type="button">${t.action} ${icon('chevron')}</button>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head">
              <div><h2>比赛计划</h2><div class="sub">${best ? best.label : '尚未生成'}</div></div>
              ${best ? `<span class="badge ${best.riskScore > 0.55 ? 'warn' : 'good'}">风险 ${fmtPct(best.riskScore * 100)}</span>` : ''}
            </div>
            <div class="card-body">
              ${best ? `
                <div class="row" style="margin-bottom:10px">${compoundSummary}</div>
                <div class="data-list">
                  <div class="data-row"><span class="k">预计总时间</span><span class="v">${fmtTime(best.totalTime)}</span></div>
                  <div class="data-row"><span class="k">进站圈</span><span class="v">${best.pitLaps.length ? best.pitLaps.join(' / ') : '无'}</span></div>
                  <div class="data-row"><span class="k">燃油</span><span class="v">${fmtNum(best.fuelStart, 1)} kg 起步</span></div>
                  <div class="data-row"><span class="k">轮胎悬崖概率</span><span class="v">${fmtPct(best.monteCarlo.cliffProbability * 100)}</span></div>
                </div>
                <button class="btn btn-sm" data-go="plan" type="button" style="margin-top:12px;width:100%">查看完整计划</button>
              ` : `<div class="empty" style="padding:28px 16px"><strong>还没有比赛计划</strong><p>确定轮胎与进站策略，生成 Top 3 方案。</p><button class="btn btn-primary btn-sm" data-go="plan" type="button">去规划</button></div>`}
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <div><h2>最近测试</h2><div class="sub">调教反馈会进入模型校准</div></div>
              <button class="btn btn-sm btn-ghost" data-go="setup" type="button">记录</button>
            </div>
            <div class="card-body stack-sm">
              ${s.testLog.length ? s.testLog.slice(0, 4).map((t) => `
                <div class="row-between" style="font-size:11px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,.035)">
                  <span class="muted">${new Date(t.ts).toLocaleDateString('zh-CN')} · ${t.trackId ?? ''}</span>
                  <span class="mono">${t.lapTime ? fmtTime(t.lapTime) : '—'}</span>
                </div>
              `).join('') : '<div class="dim" style="font-size:11px">暂无测试记录。</div>'}
            </div>
          </div>
        </div>
      </section>
    </div>
  `;

  root.querySelectorAll('[data-go]').forEach((btn) => {
    btn.addEventListener('click', () => go(btn.dataset.go));
  });
  root.querySelector('[data-action="gen-setup"]')?.addEventListener('click', () => {
    store.generateRecommendation();
    go('setup');
  });
  root.querySelector('[data-action="apply-rec"]')?.addEventListener('click', () => store.applyRecommended());
  root.querySelector('[data-action="start-demo"]')?.addEventListener('click', async () => {
    const ok = await store.startLive('demo');
    if (ok) go('live');
  });

  return { destroy() {} };
}
