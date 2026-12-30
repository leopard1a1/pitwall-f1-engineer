import { icon } from '../icons.js';
import { fmtDelta, fmtLap, fmtNum, fmtPct, fmtTime, weatherGlyph, weatherLabel } from '../format.js';
import { bindChart, drawHistogram, drawLineChart } from '../charts.js';
import { alertHtml, emptyState, esc, statCard, tyreChip } from '../components/ui.js';
import { weekendCompounds, roleLabel, roleShort } from '/shared/strategy/tyres.js';
import { resolveRaceLaps, raceWearLabel } from '/shared/strategy/race-distance.js';

function riskLabel(risk) {
  if (risk < 0.33) return '保守';
  if (risk > 0.7) return '激进';
  return '均衡';
}

function planTimeline(plan, totalLaps) {
  const laps = Math.max(1, Number(totalLaps) || 1);
  const segments = plan.stints.map((st) => {
    const width = ((st.endLap - st.startLap) / laps) * 100;
    const color = st.compound?.color ?? '#7c8b96';
    const text = `${roleShort(st.role)} ${st.endLap - st.startLap}`;
    return `<div class="timeline-seg" style="width:${width.toFixed(2)}%;background:${color};color:${st.compound?.text ?? '#111'}" title="${roleLabel(st.role)} ${st.startLap + 1}–${st.endLap} 圈"><span>${text}</span></div>`;
  }).join('');
  const pits = (plan.pitLaps ?? []).map((lap) => `<span class="timeline-pit" style="left:${(lap / laps) * 100}%"></span>`).join('');
  return `
    <div class="timeline">
      <div class="timeline-track">${segments}${pits}</div>
      <div class="timeline-axis"><span>L1</span><span>L${Math.round(laps * 0.25)}</span><span>L${Math.round(laps * 0.5)}</span><span>L${Math.round(laps * 0.75)}</span><span>L${laps}</span></div>
    </div>
  `;
}

function buildSeries(plan) {
  const total = plan.stints[plan.stints.length - 1]?.endLap ?? 0;
  const wear = [];
  const fuel = [];
  const pace = [];
  for (let lap = 1; lap <= total; lap++) {
    const stint = plan.stints.find((st) => lap > st.startLap && lap <= st.endLap);
    if (!stint) {
      wear.push(null); fuel.push(null); pace.push(null); continue;
    }
    const progress = (lap - stint.startLap) / Math.max(1, stint.endLap - stint.startLap);
    wear.push((stint.wear ?? 0) * progress);
    fuel.push(Math.max(0, plan.fuelStart - plan.fuelPerLap * lap));
    pace.push(stint.firstLap + (stint.lastLap - stint.firstLap) * progress);
  }
  return { wear, fuel, pace, total };
}

export function render(root, store) {
  const cleanups = [];
  const s = store.state;
  const track = store.track;
  const inputs = s.planInputs;
  const result = s.planResult;
  const best = result?.best ?? null;
  const totalLaps = result?.ctx?.totalLaps ?? (inputs.sprint ? Math.max(5, Math.round(track.laps / 3)) : store.totalLaps);
  const compounds = weekendCompounds(track, s.data.tyres);
  const wet = (s.conditions.wetness ?? 0) > 0.2;
  const analysis = s.live.analysis;
  const syncLaps = s.live.snapshot?.session?.totalLaps;
  const presets = store.racePresets;
  const raceMode = s.raceDistance?.mode ?? 'full';
  const presetOptions = presets.map((p) => {
    const laps = resolveRaceLaps(track, { mode: p.id, laps: null }, presets);
    const label = String(p.label).includes('圈') ? p.label : `${p.label} · ${laps} 圈`;
    return `<option value="${p.id}" ${raceMode === p.id ? 'selected' : ''}>${label}</option>`;
  }).join('');
  const compoundOptions = wet
    ? [['inter', '半雨胎'], ['wet', '全雨胎']]
    : [
        ['soft', `软胎 ${compounds.soft?.id ?? ''}`],
        ['medium', `中性胎 ${compounds.medium?.id ?? ''}`],
        ['hard', `硬胎 ${compounds.hard?.id ?? ''}`],
      ];

  const planCards = result?.plans?.map((plan, i) => {
    const isBest = i === 0;
    return `
      <div class="plan-card ${isBest ? 'best' : ''}">
        <div class="plan-card-head">
          <div>
            <div class="label">${esc(plan.label)} ${isBest ? '<span class="badge good" style="margin-left:6px">推荐</span>' : ''}</div>
            <div class="meta">${plan.stops === 0 ? '零停' : plan.stops === 1 ? '一停' : `${plan.stops} 停`} · 进站 ${plan.pitLaps.length ? `L${plan.pitLaps.join(' / L')}` : '无'}</div>
          </div>
          <div class="plan-time">${fmtTime(plan.totalTime)}<small>${plan.deltaToBest > 0.05 ? `${fmtDelta(plan.deltaToBest)}s` : '基准'}</small></div>
        </div>
        ${planTimeline(plan, totalLaps)}
        <div class="plan-stats">
          <div class="plan-stat"><div class="k">风险</div><div class="v ${plan.riskScore > 0.55 ? 'warn' : 'good'}">${fmtPct(plan.riskScore * 100)}</div></div>
          <div class="plan-stat"><div class="k">P10–P90</div><div class="v">${fmtTime(plan.monteCarlo.p10)}–${fmtTime(plan.monteCarlo.p90)}</div></div>
          <div class="plan-stat"><div class="k">燃油</div><div class="v">${fmtNum(plan.fuelStart, 1)} kg</div></div>
          <div class="plan-stat"><div class="k">悬崖</div><div class="v ${plan.monteCarlo.cliffProbability > 0.4 ? 'bad' : ''}">${fmtPct(plan.monteCarlo.cliffProbability * 100)}</div></div>
        </div>
        <div class="row">
          <button class="btn btn-sm ${isBest ? 'btn-primary' : ''}" data-plan-select="${plan.id}" type="button">${isBest ? '采用此计划' : '设为当前计划'}</button>
          <span class="dim" style="font-size:10px">${(plan.notes ?? [])[0] ?? ''}</span>
        </div>
      </div>
    `;
  }).join('') ?? '';

  const series = best ? buildSeries(best) : null;

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <span class="eyebrow">Race Strategy · ${track.name}</span>
          <div class="page-title"><h1>比赛计划</h1><span class="chip ${result ? 'green' : ''}">${result ? `${result.plans.length} 套方案` : '未生成'}</span></div>
          <div class="page-sub">${store.raceLabel} · ${fmtNum(store.raceKm, 1)} km · ${weatherLabel(s.conditions.wetness)} · 风险偏好 ${riskLabel(inputs.risk)}</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-ghost" data-action="export" type="button">${icon('download')} 导出计划</button>
          <button class="btn btn-primary" data-action="generate" type="button">${icon('plan')} 生成 Top 3</button>
        </div>
      </div>

      ${s.planDirty && result ? `<div class="notice warn">${icon('alert')} 计划输入已修改，当前显示的是上一次结果；请重新生成。</div>` : ''}

      <div class="plan-layout">
        <div class="card">
          <div class="card-head"><div><h2>策略参数</h2><div class="sub">轮胎、燃油、进站与天气</div></div><span class="badge info">INPUT</span></div>
          <div class="card-body plan-form">
            <div class="field">
              <label>本场赛程</label>
              <div class="row" style="gap:8px">
                <select class="select" id="plan-race-mode" style="flex:1">
                  ${presetOptions}
                  <option value="custom" ${raceMode === 'custom' ? 'selected' : ''}>自定义…</option>
                </select>
                <input class="input mono" id="plan-race-laps" type="number" min="1" max="200" step="1" value="${store.totalLaps}" style="width:82px" aria-label="自定义圈数" />
              </div>
              <span class="dim" style="font-size:10px">${store.raceLabel} · ${fmtNum(store.raceKm, 1)} km · 单圈胎耗 ${raceWearLabel(store.raceWearScale)}（赛程越短越高）</span>
            </div>
            <div class="form-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
              <div class="field"><label>胎耗倍率覆盖</label><input class="input mono" id="plan-wear-scale" type="number" min="1" max="20" step="0.1" placeholder="自动 ${raceWearLabel(store.raceWearScale)}" value="${s.raceWearOverride ?? ''}" /></div>
              <div class="field"><label>自动同步游戏圈数</label><label class="switch" style="margin-top:8px"><input type="checkbox" id="plan-race-lock" ${s.raceDistanceLocked ? '' : 'checked'} /><span></span></label></div>
            </div>
            ${syncLaps && syncLaps !== store.totalLaps ? `
              <div class="notice warn" style="font-size:10.5px">
                ${icon('info')} 游戏本场 ${syncLaps} 圈，应用当前 ${store.totalLaps} 圈。
                <button class="btn btn-sm btn-primary" data-action="sync-laps" type="button" style="margin-left:8px">同步为 ${syncLaps} 圈</button>
              </div>
            ` : ''}
            <div class="form-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
              <div class="field"><label>起步轮胎</label><select class="select" id="plan-start">
                ${compoundOptions.map(([v, l]) => `<option value="${v}" ${inputs.startCompound === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select></div>
              <div class="field"><label>起步燃油 kg（留空自动）</label><input class="input mono" id="plan-fuel" type="number" min="10" max="110" step="1" placeholder="自动" value="${inputs.fuelStart ?? ''}" /></div>
            </div>
            ${analysis?.fuel?.burnPerLap && analysis.source !== 'model' ? `
              <div class="plan-option"><span class="k">用实测油耗/胎耗校准</span><label class="switch"><input type="checkbox" id="plan-observed" ${inputs.useObservedRates ? 'checked' : ''} /><span></span></label></div>
              <div class="notice" style="font-size:10.5px">
                ${icon('live')} 实测：胎耗 ${fmtNum(analysis.tyres?.wearPerLap, 2)}%/圈 · 油耗 ${fmtNum(analysis.fuel.burnPerLap, 2)} kg/圈 · 置信度 ${fmtPct((analysis.confidence ?? 0) * 100)}（${analysis.source === 'manual' ? '手动' : '遥测'}）
              </div>
            ` : ''}
            <div class="field"><label>风险偏好 · ${riskLabel(inputs.risk)}</label><input class="slider" id="plan-risk" type="range" min="0" max="100" step="1" value="${Math.round(inputs.risk * 100)}" style="--fill:${inputs.risk * 100}%" /></div>
            <div class="plan-option"><span class="k">必须进站 / 两种配方</span><label class="switch"><input type="checkbox" id="plan-mandatory" ${inputs.mandatoryStop ? 'checked' : ''} /><span></span></label></div>
            <div class="plan-option"><span class="k">冲刺赛</span><label class="switch"><input type="checkbox" id="plan-sprint" ${inputs.sprint ? 'checked' : ''} /><span></span></label></div>
            <div class="field"><label>降雨概率 %</label><input class="input mono" id="plan-rain" type="number" min="0" max="100" step="1" value="${Math.round((s.conditions.rain ?? track.rainChance ?? 0) * 100)}" /></div>
            <div class="data-list">
              <div class="data-row"><span class="k">安全车概率</span><span class="v">${fmtPct(track.scChance * 100)}</span></div>
              <div class="data-row"><span class="k">进站损失</span><span class="v">${track.pitLoss} s</span></div>
              <div class="data-row"><span class="k">轮胎配方</span><span class="v">${compoundOptions.map(([r, l]) => l).join(' · ')}</span></div>
            </div>
            <button class="btn btn-primary" data-action="generate" type="button" style="width:100%">${icon('refresh')} 重新计算</button>
            <div class="notice">${icon('info')} 计划基于当前调教与车手画像；改变调教后建议重新生成。</div>
          </div>
        </div>

        <div class="stack">
          ${result ? planCards : emptyState('还没有比赛计划', '设定起步轮胎、燃油与风险偏好，生成 1–3 停 Top 3 方案。', `<button class="btn btn-primary btn-sm" data-action="generate" type="button">生成计划</button>`)}

          ${best ? `
            <div class="card">
              <div class="card-head"><div><h2>${esc(best.label)} · 计划详情</h2><div class="sub">目标圈速、轮胎与燃油</div></div><span class="badge ${best.riskScore > 0.55 ? 'warn' : 'good'}">风险 ${fmtPct(best.riskScore * 100)}</span></div>
              <div class="card-body">
                <div class="table-wrap">
                  <table class="table">
                    <thead><tr><th>Stint</th><th>轮胎</th><th>圈数</th><th class="num">平均圈速</th><th class="num">结束磨损</th><th class="num">结束燃油</th></tr></thead>
                    <tbody>
                      ${best.stints.map((st, i) => `<tr>
                        <td class="mono">S${i + 1}</td>
                        <td>${tyreChip(st.compound)} ${roleLabel(st.role)}</td>
                        <td>L${st.startLap + 1}–L${st.endLap}</td>
                        <td class="num">${fmtLap(st.avgLap)}</td>
                        <td class="num ${st.wear > 80 ? 'warn' : ''}">${fmtPct(st.wear)}</td>
                        <td class="num">${fmtNum(st.fuelEnd, 1)} kg</td>
                      </tr>`).join('')}
                    </tbody>
                  </table>
                </div>
                <div class="grid-2" style="margin-top:16px">
                  <div class="card" style="box-shadow:none">
                    <div class="card-head"><div><h2>轮胎磨损</h2><div class="sub">%</div></div></div>
                    <div class="card-body"><div class="chart-wrap"><canvas id="plan-wear"></canvas></div></div>
                  </div>
                  <div class="card" style="box-shadow:none">
                    <div class="card-head"><div><h2>燃油余量</h2><div class="sub">kg</div></div></div>
                    <div class="card-body"><div class="chart-wrap"><canvas id="plan-fuel-chart"></canvas></div></div>
                  </div>
                </div>
                <div class="grid-2" style="margin-top:4px">
                  <div class="card" style="box-shadow:none">
                    <div class="card-head"><div><h2>目标圈速</h2><div class="sub">s</div></div></div>
                    <div class="card-body"><div class="chart-wrap"><canvas id="plan-pace"></canvas></div></div>
                  </div>
                  <div class="card" style="box-shadow:none">
                    <div class="card-head"><div><h2>蒙特卡洛</h2><div class="sub">总时间分布</div></div><span class="badge">${best.monteCarlo.runs} 次</span></div>
                    <div class="card-body"><div class="chart-wrap"><canvas id="plan-hist"></canvas></div></div>
                  </div>
                </div>
                <div class="stack-sm" style="margin-top:14px">
                  ${(best.contingencies ?? []).map((c) => `<div class="notice ${c.type === 'tyre' ? 'warn' : ''}">${icon(c.type === 'rain' ? 'weather' : c.type === 'fuel' ? 'fuel' : c.type === 'sc' ? 'flag' : 'tyre')} <div><strong>${esc(c.title)}</strong><div style="margin-top:2px">${esc(c.body)}</div></div></div>`).join('')}
                </div>
              </div>
            </div>
          ` : ''}
        </div>
      </div>

      ${s.weekendPlan ? `
        <section class="card">
          <div class="card-head"><div><h2>周末流程</h2><div class="sub">练习赛 / 排位赛 run plan</div></div><span class="badge info">WEEKEND</span></div>
          <div class="card-body grid-2">
            <div>
              <h3 style="font-size:11px;color:var(--muted);letter-spacing:.08em;text-transform:uppercase;margin-bottom:9px">练习赛</h3>
              <div class="stack-sm">
                ${s.weekendPlan.practice.map((p) => `<div class="row-between" style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,.035);align-items:flex-start"><div><strong style="font-size:11.5px">${esc(p.title)}</strong><div class="dim" style="font-size:10px;margin-top:2px">${p.laps} 圈 · ${roleLabel(p.tyre)} · ${p.fuel} kg</div></div><span class="badge info">P</span></div>`).join('')}
              </div>
            </div>
            <div>
              <h3 style="font-size:11px;color:var(--muted);letter-spacing:.08em;text-transform:uppercase;margin-bottom:9px">排位赛</h3>
              <div class="stack-sm">
                ${s.weekendPlan.qualifying.map((q) => `<div class="row-between" style="padding:8px 0;border-bottom:1px solid rgba(255,255,255,.035);align-items:flex-start"><div><strong style="font-size:11.5px">${esc(q.title)}</strong><div class="dim" style="font-size:10px;margin-top:2px">出场 ${q.outlap} + 冲刺 ${q.push} + 冷却 ${q.cool} · ${roleLabel(q.tyre)}</div></div><span class="badge info">Q</span></div>`).join('')}
              </div>
            </div>
          </div>
        </section>
      ` : ''}
    </div>
  `;

  // Inputs
  root.querySelector('#plan-start')?.addEventListener('change', (e) => store.setPlanInput({ startCompound: e.target.value }));
  root.querySelector('#plan-fuel')?.addEventListener('change', (e) => {
    const value = e.target.value.trim();
    store.setPlanInput({ fuelStart: value ? Number(value) : null });
  });
  root.querySelector('#plan-risk')?.addEventListener('change', (e) => store.setPlanInput({ risk: Number(e.target.value) / 100 }));
  root.querySelector('#plan-mandatory')?.addEventListener('change', (e) => store.setPlanInput({ mandatoryStop: e.target.checked }));
  root.querySelector('#plan-sprint')?.addEventListener('change', (e) => store.setPlanInput({ sprint: e.target.checked }));
  root.querySelector('#plan-rain')?.addEventListener('change', (e) => store.setConditions({ rain: Number(e.target.value) / 100 }));
  root.querySelector('#plan-race-mode')?.addEventListener('change', (e) => {
    if (e.target.value === 'custom') {
      root.querySelector('#plan-race-laps')?.focus();
      return;
    }
    store.setRaceDistance({ mode: e.target.value, laps: null });
  });
  root.querySelector('#plan-race-laps')?.addEventListener('change', (e) => {
    const n = Number(e.target.value);
    if (!Number.isInteger(n) || n < 1 || n > 200) {
      store.toast('圈数需为 1–200 的整数。', 'warn');
      return;
    }
    store.setRaceDistance({ mode: 'custom', laps: n });
  });
  root.querySelector('#plan-wear-scale')?.addEventListener('change', (e) => {
    const raw = e.target.value.trim();
    store.setRaceWearOverride(raw === '' ? null : Number(raw));
  });
  root.querySelector('#plan-race-lock')?.addEventListener('change', (e) => store.setRaceDistanceLocked(!e.target.checked));
  root.querySelector('#plan-observed')?.addEventListener('change', (e) => store.setPlanInput({ useObservedRates: e.target.checked }));
  root.querySelector('[data-action="sync-laps"]')?.addEventListener('click', () => store.syncLapsFromLive());
  root.querySelectorAll('[data-action="generate"]').forEach((b) => b.addEventListener('click', () => store.generatePlan()));
  root.querySelectorAll('[data-plan-select]').forEach((b) => {
    b.addEventListener('click', () => {
      const plan = result.plans.find((p) => p.id === b.dataset.planSelect);
      if (plan) {
        store.swapActivePlan(plan);
        if (!plan.monteCarlo) store.toast('当前计划已设为比赛计划。', 'good');
        else store.toast('计划已设为当前比赛计划。', 'good');
      }
    });
  });
  root.querySelector('[data-action="export"]')?.addEventListener('click', () => {
    if (!result) { store.toast('还没有计划可导出。', 'warn'); return; }
    const payload = {
      app: 'PitWall',
      exportedAt: new Date().toISOString(),
      track,
      setup: s.setup,
      conditions: s.conditions,
      planInputs: s.planInputs,
      plans: result.plans,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitwall-${track.id}-race-plan.json`;
    a.click();
    URL.revokeObjectURL(url);
    store.toast('计划已导出 JSON。', 'good');
  });

  // Charts
  if (best && series) {
    const wearCanvas = root.querySelector('#plan-wear');
    const fuelCanvas = root.querySelector('#plan-fuel-chart');
    const paceCanvas = root.querySelector('#plan-pace');
    const histCanvas = root.querySelector('#plan-hist');
    const labels = Array.from({ length: series.total }, (_, i) => `L${i + 1}`);
    if (wearCanvas) cleanups.push(bindChart(wearCanvas, (canvas) => drawLineChart(canvas, [{ values: series.wear, color: '#f5a524', fill: 'rgba(245,165,36,0.08)' }], { yMin: 0, yMax: 100, yFormat: (v) => `${Math.round(v)}%`, xLabels: labels })));
    if (fuelCanvas) cleanups.push(bindChart(fuelCanvas, (canvas) => drawLineChart(canvas, [{ values: series.fuel, color: '#2dd4e8', fill: 'rgba(45,212,232,0.07)' }], { yMin: 0, yMax: Math.ceil(best.fuelStart / 10) * 10, yFormat: (v) => `${Math.round(v)}`, xLabels: labels })));
    if (paceCanvas) cleanups.push(bindChart(paceCanvas, (canvas) => drawLineChart(canvas, [{ values: series.pace, color: '#e10600' }], { yFormat: (v) => v.toFixed(1), xLabels: labels })));
    if (histCanvas) cleanups.push(bindChart(histCanvas, (canvas) => drawHistogram(canvas, best.monteCarlo.samples ?? [], { p10: best.monteCarlo.p10, p50: best.monteCarlo.p50, p90: best.monteCarlo.p90 })));
  }

  return { destroy() { cleanups.forEach((fn) => fn()); } };
}
