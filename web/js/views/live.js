import { icon } from '../icons.js';
import { compoundColor, fmtDelta, fmtLap, fmtMs, fmtNum, fmtPct, fmtShortTime, fmtTime, weatherGlyph, weatherLabel } from '../format.js';
import { bindChart, drawLineChart } from '../charts.js';
import { alertHtml, esc, tyreChip } from '../components/ui.js';
import { roleLabel, roleColor } from '/shared/strategy/tyres.js';

const TYRE_LABELS = ['RL', 'RR', 'FL', 'FR'];
const TYRE_LABELS_CN = ['左后', '右后', '左前', '右前'];

function displayCompound(tyres, fallbackRole = 'medium') {
  const role = tyres?.weekendRole ?? tyres?.visualCompound ?? tyres?.compound?.weekendRole ?? tyres?.compound?.role ?? fallbackRole;
  if (tyres?.compound) return { ...tyres.compound, role, weekendRole: role, color: roleColor(role) };
  return { role, name: roleLabel(role), color: roleColor(role) };
}

function modeLabel(live) {
  if (live.mode === 'demo') return '演示数据';
  if (live.mode === 'udp') return live.connected ? (live.awaiting ? 'UDP 等待' : 'UDP 实时') : 'UDP 等待';
  return '未连接';
}

function renderActions(replan) {
  if (!replan) {
    return `<div class="notice">${icon('info')} 生成计划并启动遥测后，点击“立即重规划”获取赛中建议。</div>`;
  }
  const best = replan.best;
  if (!best) return `<div class="notice">${icon('info')} 当前状态无法生成可执行方案。</div>`;
  return `
    <div class="replan-card">
      <div class="head">
        <div><div class="title">${esc(best.label)}</div><div class="summary">${esc(replan.summary)}</div></div>
        <span class="badge ${best.gain > 1 ? 'good' : best.gain < -1 ? 'bad' : 'info'}">${best.gain > 0 ? '+' : ''}${fmtNum(best.gain, 1)}s</span>
      </div>
      <div class="plan-stats">
        <div class="plan-stat"><div class="k">剩余时间</div><div class="v">${fmtTime(best.totalTime)}</div></div>
        <div class="plan-stat"><div class="k">风险</div><div class="v ${best.riskScore > 0.55 ? 'warn' : 'good'}">${fmtPct(best.riskScore * 100)}</div></div>
        <div class="plan-stat"><div class="k">进站圈</div><div class="v">${best.pitLap ?? '—'}</div></div>
        <div class="plan-stat"><div class="k">新轮胎</div><div class="v">${best.newRole ? tyreChip({ role: best.newRole, name: roleLabel(best.newRole) }) : '保持'}</div></div>
      </div>
      <div class="live-actions">
        ${replan.actions.slice(0, 4).map((a, i) => `<button class="btn btn-sm ${i === 0 ? 'btn-primary' : ''}" data-accept="${i}" type="button">${esc(a.label)}</button>`).join('')}
      </div>
      <div class="dim" style="font-size:10px">相对原计划剩余时间 ${fmtDelta(best.gain)}s · 方案基于当前轮胎/燃油/天气</div>
    </div>
  `;
}

function renderAlerts(replan) {
  if (!replan?.alerts?.length) return '<div class="dim" style="font-size:11px">暂无告警。</div>';
  return replan.alerts.slice(0, 5).map((a) => alertHtml(a)).join('');
}

function renderEvents(live) {
  if (!live.events.length) return '<div class="dim" style="font-size:11px">等待事件…</div>';
  return `<div class="event-feed">${live.events.slice(0, 12).map((e) => `
    <div class="event-row">
      <time>${fmtShortTime(e.ts)}</time>
      <span class="msg">${esc(e.message ?? e.type)}</span>
      <span class="tag">${esc(e.type ?? '')}</span>
    </div>
  `).join('')}</div>`;
}

function renderDecisions(live) {
  if (!live.decisions.length) return '<div class="dim" style="font-size:11px">还没有接受/拒绝记录。</div>';
  return `<div class="decision-log">${live.decisions.slice(0, 12).map((d) => `
    <div class="decision-row">
      <time>${fmtShortTime(d.ts)}</time>
      <div>${esc(d.text)}<div class="dim" style="font-size:9.5px">${esc(d.detail ?? '')}</div></div>
    </div>
  `).join('')}</div>`;
}

function tyreWearGrid(tyres) {
  const wear = tyres?.wear ?? [0, 0, 0, 0];
  return `<div class="wear-grid">${TYRE_LABELS.map((label, i) => {
    const v = wear[i] ?? 0;
    return `<div class="wear-cell"><div class="k"><span>${TYRE_LABELS_CN[i]}</span><span class="mono">${fmtNum(v, 0)}%</span></div><div class="progress ${v > 80 ? '' : v > 60 ? 'amber' : 'green'}"><span style="width:${Math.min(100, v)}%"></span></div></div>`;
  }).join('')}</div>`;
}

function tyreTempRows(tyres) {
  return TYRE_LABELS.map((l, i) => `<div class="data-row" style="padding:5px 0"><span class="k">${TYRE_LABELS_CN[i]} ${l}</span><span class="v">${tyres?.surfaceTemp?.[i] ?? '—'} / ${tyres?.innerTemp?.[i] ?? '—'}</span></div>`).join('');
}

function tyrePressureRows(tyres) {
  return TYRE_LABELS.map((l, i) => `<div class="data-row" style="padding:5px 0"><span class="k">${TYRE_LABELS_CN[i]} ${l}</span><span class="v">${fmtNum(tyres?.pressure?.[i], 1)}</span></div>`).join('');
}

function analysisSourceLabel(source) {
  return { telemetry: '遥测自动', manual: '手动输入', model: '模型估算' }[source] ?? '模型估算';
}

function analysisTone(status) {
  return status === 'critical' ? 'bad' : status === 'warn' ? 'warn' : 'good';
}

function analysisTyresHtml(analysis) {
  if (!analysis?.tyres) {
    return `<div class="empty" style="padding:18px 10px"><strong>还没有轮胎样本</strong><p>连接遥测跑 1–2 圈，或在下方手动输入。</p></div>`;
  }
  const t = analysis.tyres;
  const tone = analysisTone(t.status);
  const wheelRates = (t.wearPerLapByWheel ?? []).map((v, i) => `
    <div class="wear-cell">
      <div class="k"><span>${TYRE_LABELS_CN[i]}</span><span class="mono">${fmtNum(v, 2)}%/圈</span></div>
      <div class="progress ${tone === 'bad' ? '' : tone === 'warn' ? 'amber' : 'green'}"><span style="width:${Math.min(100, (v / 5) * 100)}%"></span></div>
    </div>
  `).join('');
  return `
    <div class="data-list">
      <div class="data-row"><span class="k">配方 / 胎龄</span><span class="v">${tyresChipText(t)} · ${t.age ?? '—'} 圈</span></div>
      <div class="data-row"><span class="k">当前磨损</span><span class="v">${fmtPct(t.wearAvg)}</span></div>
      <div class="data-row"><span class="k">实测胎耗</span><span class="v">${fmtNum(t.wearPerLap, 2)} %/圈</span></div>
      <div class="data-row"><span class="k">预计到悬崖</span><span class="v ${tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : ''}">${t.lapsToCliff === null || t.lapsToCliff === undefined ? '—' : `${fmtNum(t.lapsToCliff, 1)} 圈`}</span></div>
      <div class="data-row"><span class="k">跑完剩余圈预计</span><span class="v">${fmtPct(t.projectedWearEnd)}</span></div>
      <div class="data-row"><span class="k">置信度 / 样本</span><span class="v">${fmtPct((analysis.confidence ?? 0) * 100)} · ${analysis.samples ?? 0}</span></div>
    </div>
    <div class="wear-grid" style="margin-top:10px">${wheelRates}</div>
  `;
}

function tyresChipText(t) {
  const color = roleColor(t.compound) ?? '#7c8b96';
  return `<span class="chip" style="border-color:${color}55">${t.compoundName ?? roleLabel(t.compound ?? 'medium')}</span>`;
}

function analysisFuelHtml(analysis) {
  if (!analysis?.fuel) {
    return `<div class="empty" style="padding:18px 10px"><strong>还没有燃油样本</strong><p>连接遥测跑 1–2 圈，或在下方手动输入。</p></div>`;
  }
  const f = analysis.fuel;
  const tone = analysisTone(f.status);
  return `
    <div class="data-list">
      <div class="data-row"><span class="k">当前燃油</span><span class="v">${fmtNum(f.current, 1)} kg</span></div>
      <div class="data-row"><span class="k">实测油耗</span><span class="v">${fmtNum(f.burnPerLap, 2)} kg/圈</span></div>
      <div class="data-row"><span class="k">模型油耗</span><span class="v dim">${fmtNum(f.modelBurnPerLap, 2)} kg/圈</span></div>
      <div class="data-row"><span class="k">可跑圈数</span><span class="v">${fmtNum(f.lapsOfFuel, 1)} 圈</span></div>
      <div class="data-row"><span class="k">完赛所需</span><span class="v">${fmtNum(f.fuelToFinish, 1)} kg</span></div>
      <div class="data-row"><span class="k">余量</span><span class="v ${tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : 'good'}">${fmtNum(f.margin, 1)} kg</span></div>
      <div class="data-row"><span class="k">每圈需省</span><span class="v">${f.savingPerLap > 0 ? `${fmtNum(f.savingPerLap, 3)} kg` : '不需要'}</span></div>
      ${f.gameLapsRemaining !== null && f.gameLapsRemaining !== undefined ? `<div class="data-row"><span class="k">游戏剩余圈</span><span class="v">${fmtNum(f.gameLapsRemaining, 1)} 圈</span></div>` : ''}
    </div>
  `;
}


export function render(root, store) {
  const cleanups = [];
  const live = store.state.live;
  const analysis = live.analysis;
  const snap = live.snapshot;
  const manual = live.manual;
  const session = snap?.session;
  const player = snap?.player;
  const car = snap?.car;
  const tyres = snap?.tyres;
  const damage = snap?.damage;
  const mode = live.mode;
  const totalLaps = session?.totalLaps ?? manual.totalLaps;
  const liveCompound = displayCompound(tyres, manual.compound);

  const traceHistory = [];
  const pushTrace = () => {
    if (!snap) return;
    traceHistory.push({
      speed: Number(car?.speed ?? 0),
      throttle: Number(car?.throttle ?? 0) * 100,
      brake: Number(car?.brake ?? 0) * 100,
    });
    if (traceHistory.length > 160) traceHistory.shift();
  };
  pushTrace();

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <span class="eyebrow">Race Engineer · Live</span>
          <div class="page-title"><h1>实时工程师</h1><span class="chip ${live.connected ? 'green' : ''}">${modeLabel(live)}</span></div>
          <div class="page-sub" id="live-sub">${session?.trackName ?? store.track.name} · ${session?.sessionTypeKey ?? store.sessionLabel} · 第 ${player?.lap ?? manual.lap} / ${totalLaps} 圈</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-ghost" data-live="demo" type="button">${icon('play')} 演示</button>
          <button class="btn btn-ghost" data-live="udp" type="button">${icon('live')} F1 23 UDP</button>
          <button class="btn" data-live="off" type="button">${icon('stop')} 停止</button>
          <button class="btn btn-primary" data-action="replan" type="button">${icon('refresh')} 立即重规划</button>
        </div>
      </div>

      ${!snap && mode === 'udp' ? `
        <div class="notice warn" id="live-offline-notice">
          <div>
            <strong>UDP 监听已开启，等待游戏数据。</strong>
            <div style="margin-top:4px;font-size:11px">请确认：游戏正在赛道/练习/排位中（菜单或暂停时不会发送）· UDP 格式 2023 · IP 127.0.0.1 · 端口 20777 · 发送频率 20–60Hz。</div>
            <div class="row" style="margin-top:8px">
              <button class="btn btn-sm btn-primary" data-live="udp" type="button">重新监听</button>
              <button class="btn btn-sm" data-live="demo" type="button">先用演示</button>
            </div>
          </div>
        </div>
      ` : !snap ? `
        <div class="notice warn" id="live-offline-notice">
          <div>
            <strong>未连接遥测。</strong>
            <div style="margin-top:4px;font-size:11px">点击“连接 F1 23”开始监听 20777，或使用演示/手动状态。</div>
            <div class="row" style="margin-top:8px">
              <button class="btn btn-sm btn-primary" data-live="udp" type="button">连接 F1 23 UDP</button>
              <button class="btn btn-sm" data-live="demo" type="button">启动演示</button>
            </div>
          </div>
        </div>
      ` : ''}
      ${live.error ? `<div class="notice bad">${icon('alert')} ${esc(live.error)}</div>` : ''}

      <section class="live-hero">
        <div>
          <div class="live-label">当前圈</div>
          <div class="lap">${player?.lap ?? manual.lap}<small> / ${totalLaps}</small></div>
          <div class="dim" style="font-size:10.5px;margin-top:4px" id="live-weather">${session?.weatherLabel ?? weatherLabel(manual.wetness)} · ${session?.sc ? '安全车' : '绿旗'} · ${session?.trackTemp ?? Math.round(store.state.conditions.trackTemp)}°C</div>
        </div>
        <div style="text-align:center">
          <div class="live-label">位置</div>
          <div class="pos">${player?.position ?? manual.position}<small> / 20</small></div>
        </div>
        <div>
          <div class="live-label">上一圈 / 最快</div>
          <div class="mono" style="font-size:18px" id="live-lastlap">${fmtMs(player?.lastLapMs)}</div>
          <div class="dim mono" style="font-size:11px" id="live-bestlap">${fmtMs(player?.bestLapMs)}</div>
        </div>
        <div style="text-align:right">
          <div class="live-label">轮胎 / 燃油</div>
          <div class="row" style="justify-content:flex-end" id="live-tyre-fuel">${tyreChip(liveCompound)}<span class="mono">${fmtNum(car?.fuel ?? manual.fuel, 1)} kg</span></div>
          <div class="dim" style="font-size:10.5px" id="live-tyre-age">${tyres?.ageLaps ?? manual.tyreAge} 圈 · 磨损 ${fmtPct(tyres?.wearAvg ?? manual.tyreWear)}</div>
        </div>
      </section>

      <section class="live-top">
        <div class="stat"><span class="label">速度</span><span class="value mono">${car?.speed ?? '—'}<small>km/h</small></span><span class="hint" id="live-speed-hint">挡位 ${car?.gear ?? '—'} · RPM ${car?.rpm ?? '—'}</span></div>
        <div class="stat"><span class="label">油门 / 刹车</span><span class="value mono">${Math.round((car?.throttle ?? 0) * 100)}<small>%</small></span><span class="hint" id="live-pedal-hint">刹车 ${Math.round((car?.brake ?? 0) * 100)}%</span></div>
        <div class="stat"><span class="label">ERS</span><span class="value mono">${fmtNum(car?.ersPercent, 0)}<small>%</small></span><span class="hint" id="live-ers-hint">模式 ${car?.ersDeployMode ?? '—'}</span></div>
        <div class="stat"><span class="label">差距</span><span class="value mono">${fmtDelta(player?.gapAhead, 1)}<small>s</small></span><span class="hint" id="live-gap-hint">前车 · 领先 ${fmtDelta(player?.gapLeader, 1)}s</span></div>
      </section>

      <section class="grid-2" style="margin-top:14px">
        <div class="card">
          <div class="card-head">
            <div><h2>轮胎磨损分析</h2><div class="sub">逐圈实测率 · 剩余圈数 · 每轮差异</div></div>
            <div class="row">
              <span class="badge ${analysis?.tyres?.status === 'critical' ? 'bad' : analysis?.tyres?.status === 'warn' ? 'warn' : 'good'}" id="analysis-tyres-badge">${analysisSourceLabel(analysis?.source)}</span>
              <button class="btn btn-sm" data-action="analysis-mode" type="button">${live.analysisMode === 'manual' ? '切回自动' : '手动输入'}</button>
            </div>
          </div>
          <div class="card-body" id="analysis-tyres">${analysisTyresHtml(analysis)}</div>
        </div>
        <div class="card">
          <div class="card-head">
            <div><h2>燃油分析</h2><div class="sub">实测 kg/圈 · 完赛所需 · 节油目标</div></div>
            <span class="badge ${analysis?.fuel?.status === 'critical' ? 'bad' : analysis?.fuel?.status === 'warn' ? 'warn' : 'good'}" id="analysis-fuel-badge">${analysisSourceLabel(analysis?.fuel?.source ?? analysis?.source)}</span>
          </div>
          <div class="card-body" id="analysis-fuel">${analysisFuelHtml(analysis)}</div>
        </div>
      </section>

      <div class="live-grid">
        <div class="stack">
          <div class="card">
            <div class="card-head"><div><h2>遥测</h2><div class="sub">10Hz 刷新 · 轨迹为最近约 16 秒</div></div><span class="badge ${live.connected ? 'good' : 'info'}">${modeLabel(live)}</span></div>
            <div class="card-body">
              <div class="grid-2" style="gap:14px">
                <div>
                  <div class="chart-wrap" style="height:150px"><canvas id="live-speed"></canvas></div>
                  <div class="trace-legend"><span><i style="background:#e10600"></i>速度 km/h</span></div>
                </div>
                <div class="stack-sm">
                  <div class="meter"><div class="meter-head"><span>油门</span><strong id="live-throttle-val">${Math.round((car?.throttle ?? 0) * 100)}%</strong></div><div class="progress green"><span id="live-throttle" style="width:${Math.round((car?.throttle ?? 0) * 100)}%"></span></div></div>
                  <div class="meter"><div class="meter-head"><span>刹车</span><strong id="live-brake-val">${Math.round((car?.brake ?? 0) * 100)}%</strong></div><div class="progress"><span id="live-brake" style="width:${Math.round((car?.brake ?? 0) * 100)}%"></span></div></div>
                  <div class="data-list">
                    <div class="data-row"><span class="k">DRS</span><span class="v" id="live-drs">${car?.drs ? '开启' : '关闭'}</span></div>
                    <div class="data-row"><span class="k">引擎温度</span><span class="v" id="live-engine">${car?.engineTemp ?? '—'} °C</span></div>
                    <div class="data-row"><span class="k">燃油余量</span><span class="v" id="live-fuel">${fmtNum(car?.fuel, 1)} kg</span></div>
                    <div class="data-row"><span class="k">ERS 电量</span><span class="v" id="live-ers">${fmtNum(car?.ersPercent, 0)}%</span></div>
                  </div>
                </div>
              </div>

              <div style="margin-top:15px">
                <div class="row-between" style="margin-bottom:7px"><span class="eyebrow">Tyre Wear</span><span class="dim" style="font-size:10px">RL / RR / FL / FR</span></div>
                <div id="live-wear">${tyreWearGrid(tyres)}</div>
              </div>

              <div class="grid-2" style="margin-top:13px;gap:12px">
                <div class="card" style="box-shadow:none"><div class="card-head" style="padding:9px 11px"><h3>胎温 °C</h3></div><div class="card-body" style="padding:9px 11px" id="live-temps">${tyreTempRows(tyres)}</div></div>
                <div class="card" style="box-shadow:none"><div class="card-head" style="padding:9px 11px"><h3>胎压 psi</h3></div><div class="card-body" style="padding:9px 11px" id="live-pressures">${tyrePressureRows(tyres)}</div></div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>事件流</h2><div class="sub">圈速、天气、安全车与遥测事件</div></div><span class="chip">${live.events.length}</span></div>
            <div class="card-body" id="event-container">${renderEvents(live)}</div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head"><div><h2>赛中重规划</h2><div class="sub">基于当前轮胎/燃油/天气重新计算</div></div>
              <label class="switch" title="每圈自动重规划"><input type="checkbox" id="auto-replan" ${live.autoReplan ? 'checked' : ''} /><span></span></label>
            </div>
            <div class="card-body" id="replan-container">${renderActions(live.replan)}</div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>告警</h2><div class="sub">按严重级别排序</div></div><span class="chip" id="alerts-count">${live.replan?.alerts?.length ?? 0}</span></div>
            <div class="card-body stack-sm" id="alerts-container">${renderAlerts(live.replan)}</div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>决策日志</h2><div class="sub">接受/拒绝与计划版本</div></div><span class="chip">${live.decisions.length}</span></div>
            <div class="card-body" id="decision-container">${renderDecisions(live)}</div>
          </div>

          <details class="card">
            <summary class="card-head" style="cursor:pointer;list-style:none"><div><h2>手动状态</h2><div class="sub">无遥测时用于演练/重算</div></div><span class="badge info">MANUAL</span></summary>
            <div class="card-body">
              <div class="form-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px">
                <div class="field"><label>当前圈</label><input class="input mono" id="man-lap" type="number" min="1" max="200" value="${manual.lap}" /></div>
                <div class="field"><label>总圈数</label><input class="input mono" id="man-total" type="number" min="1" max="200" value="${manual.totalLaps}" /></div>
                <div class="field"><label>轮胎</label><select class="select" id="man-compound">${['soft', 'medium', 'hard', 'inter', 'wet'].map((r) => `<option value="${r}" ${manual.compound === r ? 'selected' : ''}>${({ soft: '软胎', medium: '中性胎', hard: '硬胎', inter: '半雨胎', wet: '全雨胎' })[r]}</option>`).join('')}</select></div>
                <div class="field"><label>胎龄</label><input class="input mono" id="man-age" type="number" min="0" max="80" value="${manual.tyreAge}" /></div>
                <div class="field"><label>磨损 %</label><input class="input mono" id="man-wear" type="number" min="0" max="100" value="${Math.round(manual.tyreWear)}" /></div>
                <div class="field"><label>燃油 kg</label><input class="input mono" id="man-fuel" type="number" min="0" max="110" step="0.1" value="${fmtNum(manual.fuel, 1)}" /></div>
                <div class="field"><label>胎耗/圈 %（可选）</label><input class="input mono" id="man-wear-rate" type="number" min="0" max="10" step="0.01" placeholder="自动" value="${manual.wearPerLap ?? ''}" /></div>
                <div class="field"><label>油耗/圈 kg（可选）</label><input class="input mono" id="man-fuel-rate" type="number" min="0.2" max="5" step="0.01" placeholder="自动" value="${manual.fuelPerLap ?? ''}" /></div>
                <div class="field"><label>与前车差距 s</label><input class="input mono" id="man-gap" type="number" min="0" max="120" step="0.1" value="${fmtNum(manual.gapAhead, 1)}" /></div>
                <div class="field"><label>湿度 0–1</label><input class="input mono" id="man-wet" type="number" min="0" max="1" step="0.05" value="${manual.wetness}" /></div>
              </div>
              <div class="row" style="margin-top:9px"><label class="row" style="font-size:11px;color:var(--muted)"><input type="checkbox" id="man-sc" ${manual.sc ? 'checked' : ''} /> 安全车</label><button class="btn btn-sm" data-action="manual-replan" type="button">用手动状态重算</button></div>
            </div>
          </details>
        </div>
      </div>
    </div>
  `;

  const speedCanvas = root.querySelector('#live-speed');
  if (speedCanvas) {
    cleanups.push(bindChart(speedCanvas, (canvas) => drawLineChart(canvas, [{
      values: traceHistory.map((h) => h.speed), color: '#e10600', fill: 'rgba(225,6,0,0.08)',
    }], { yMin: 0, yMax: 340, grid: 3, yFormat: (v) => String(Math.round(v)) })));
  }

  const bindReplanButtons = (container) => {
    container?.querySelectorAll('[data-accept]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const action = live.replan?.actions?.[Number(btn.dataset.accept)];
        if (action) store.acceptAction(action);
      });
    });
  };
  bindReplanButtons(root.querySelector('#replan-container'));
  let renderedReplan = live.replan;

  root.querySelectorAll('[data-live]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (btn.dataset.live === 'off') await store.stopLive();
      else await store.startLive(btn.dataset.live);
    });
  });
  root.querySelector('[data-action="replan"]')?.addEventListener('click', () => store.runReplan(false));
  root.querySelector('[data-action="analysis-mode"]')?.addEventListener('click', () => {
    store.setAnalysisMode(store.state.live.analysisMode === 'manual' ? 'auto' : 'manual');
  });
  root.querySelector('#auto-replan')?.addEventListener('change', (e) => {
    store.state.live.autoReplan = e.target.checked;
    store.notifyLive();
  });
  root.querySelector('[data-action="manual-replan"]')?.addEventListener('click', () => {
    const next = {
      lap: Number(root.querySelector('#man-lap')?.value ?? manual.lap),
      totalLaps: Number(root.querySelector('#man-total')?.value ?? manual.totalLaps),
      compound: root.querySelector('#man-compound')?.value ?? manual.compound,
      tyreAge: Number(root.querySelector('#man-age')?.value ?? manual.tyreAge),
      tyreWear: Number(root.querySelector('#man-wear')?.value ?? manual.tyreWear),
      fuel: Number(root.querySelector('#man-fuel')?.value ?? manual.fuel),
      wearPerLap: root.querySelector('#man-wear-rate')?.value.trim()
        ? Number(root.querySelector('#man-wear-rate').value) : null,
      fuelPerLap: root.querySelector('#man-fuel-rate')?.value.trim()
        ? Number(root.querySelector('#man-fuel-rate').value) : null,
      gapAhead: Number(root.querySelector('#man-gap')?.value ?? manual.gapAhead),
      wetness: Number(root.querySelector('#man-wet')?.value ?? manual.wetness),
      sc: root.querySelector('#man-sc')?.checked ?? false,
      damage: manual.damage,
      position: manual.position,
    };
    if (store.state.live.analysisMode !== 'manual') store.setAnalysisMode('manual');
    store.updateManualLive(next);
    // The replanner reads the live snapshot when present; manual mode needs the
    // manual state to be authoritative.
    store.state.live.snapshot = null;
    store.runReplan(false);
    store.toast('已用手动状态重算。', 'good');
  });

  const drawTrace = () => {
    if (!speedCanvas) return;
    drawLineChart(speedCanvas, [{ values: traceHistory.map((h) => h.speed), color: '#e10600', fill: 'rgba(225,6,0,0.08)' }], { yMin: 0, yMax: 340, grid: 3, yFormat: (v) => String(Math.round(v)) });
  };

  return {
    updateLive(liveState, state) {
      const s = liveState;
      const a = s.analysis;
      const tyresNode = root.querySelector('#analysis-tyres');
      if (tyresNode) tyresNode.innerHTML = analysisTyresHtml(a);
      const fuelNodeAnalysis = root.querySelector('#analysis-fuel');
      if (fuelNodeAnalysis) fuelNodeAnalysis.innerHTML = analysisFuelHtml(a);
      const tyresBadge = root.querySelector('#analysis-tyres-badge');
      if (tyresBadge) {
        tyresBadge.textContent = analysisSourceLabel(a?.source);
        tyresBadge.className = `badge ${a?.tyres?.status === 'critical' ? 'bad' : a?.tyres?.status === 'warn' ? 'warn' : 'good'}`;
      }
      const fuelBadge = root.querySelector('#analysis-fuel-badge');
      if (fuelBadge) {
        fuelBadge.textContent = analysisSourceLabel(a?.fuel?.source ?? a?.source);
        fuelBadge.className = `badge ${a?.fuel?.status === 'critical' ? 'bad' : a?.fuel?.status === 'warn' ? 'warn' : 'good'}`;
      }
      const modeBtn = root.querySelector('[data-action="analysis-mode"]');
      if (modeBtn) modeBtn.textContent = s.analysisMode === 'manual' ? '切回自动' : '手动输入';
      if (!s.snapshot) return;
      const p = s.snapshot.player;
      const c = s.snapshot.car;
      const ty = s.snapshot.tyres;
      const setText = (id, text) => {
        const node = root.querySelector(`#${id}`);
        if (node) node.textContent = text;
      };
      root.querySelector('#live-offline-notice')?.remove();
      setText('live-speed-hint', `挡位 ${c?.gear ?? '—'} · RPM ${c?.rpm ?? '—'}`);
      setText('live-pedal-hint', `刹车 ${Math.round((c?.brake ?? 0) * 100)}%`);
      setText('live-ers-hint', `模式 ${c?.ersDeployMode ?? '—'}`);
      setText('live-gap-hint', `前车 · 领先 ${fmtDelta(p?.gapLeader, 1)}s`);
      // Lightweight updates for high-frequency values.
      const top = root.querySelector('.live-hero');
      if (top) {
        const lapNode = top.querySelector('.lap');
        if (lapNode) lapNode.innerHTML = `${p?.lap ?? 1}<small> / ${s.snapshot.session?.totalLaps ?? manual.totalLaps}</small>`;
        const posNode = top.querySelector('.pos');
        if (posNode) posNode.innerHTML = `${p?.position ?? '—'}<small> / 20</small>`;
      }
      const valueNodes = root.querySelectorAll('.live-top .value');
      if (valueNodes[0]) valueNodes[0].innerHTML = `${c?.speed ?? '—'}<small>km/h</small>`;
      if (valueNodes[1]) valueNodes[1].innerHTML = `${Math.round((c?.throttle ?? 0) * 100)}<small>%</small>`;
      if (valueNodes[2]) valueNodes[2].innerHTML = `${fmtNum(c?.ersPercent, 0)}<small>%</small>`;
      if (valueNodes[3]) valueNodes[3].innerHTML = `${fmtDelta(p?.gapAhead, 1)}<small>s</small>`;
      const throttleBar = root.querySelector('#live-throttle');
      if (throttleBar) throttleBar.style.width = `${Math.round((c?.throttle ?? 0) * 100)}%`;
      const brakeBar = root.querySelector('#live-brake');
      if (brakeBar) brakeBar.style.width = `${Math.round((c?.brake ?? 0) * 100)}%`;
      setText('live-throttle-val', `${Math.round((c?.throttle ?? 0) * 100)}%`);
      setText('live-brake-val', `${Math.round((c?.brake ?? 0) * 100)}%`);
      setText('live-sub', `${s.snapshot.session?.trackName ?? store.track.name} · ${({ practice: '练习', qualifying: '排位', race: '正赛', sprint: '冲刺', timeTrial: '计时' })[s.snapshot.session?.sessionTypeKey] ?? store.sessionLabel} · 第 ${p?.lap ?? 1} / ${s.snapshot.session?.totalLaps ?? manual.totalLaps} 圈`);

      const lastLap = root.querySelector('#live-lastlap');
      if (lastLap) lastLap.textContent = fmtMs(p?.lastLapMs);
      const bestLap = root.querySelector('#live-bestlap');
      if (bestLap) bestLap.textContent = fmtMs(p?.bestLapMs);
      const weatherNode = root.querySelector('#live-weather');
      if (weatherNode) weatherNode.textContent = `${s.snapshot.session?.weatherLabel ?? weatherLabel(s.snapshot.session?.wetness ?? 0)} · ${s.snapshot.session?.sc ? '安全车' : '绿旗'} · ${s.snapshot.session?.trackTemp ?? '—'}°C`;
      const tyreFuel = root.querySelector('#live-tyre-fuel');
      if (tyreFuel) tyreFuel.innerHTML = `${tyreChip(displayCompound(ty, p?.compound ?? 'medium'))}<span class="mono">${fmtNum(c?.fuel, 1)} kg</span>`;
      const tyreAge = root.querySelector('#live-tyre-age');
      if (tyreAge) tyreAge.textContent = `${ty?.ageLaps ?? '—'} 圈 · 磨损 ${fmtPct(ty?.wearAvg)}`;
      const wearNode = root.querySelector('#live-wear');
      if (wearNode) wearNode.innerHTML = tyreWearGrid(ty);
      const tempsNode = root.querySelector('#live-temps');
      if (tempsNode) tempsNode.innerHTML = tyreTempRows(ty);
      const pressuresNode = root.querySelector('#live-pressures');
      if (pressuresNode) pressuresNode.innerHTML = tyrePressureRows(ty);
      const drsNode = root.querySelector('#live-drs');
      if (drsNode) drsNode.textContent = c?.drs ? '开启' : '关闭';
      const engineNode = root.querySelector('#live-engine');
      if (engineNode) engineNode.textContent = `${c?.engineTemp ?? '—'} °C`;
      const fuelNode = root.querySelector('#live-fuel');
      if (fuelNode) fuelNode.textContent = `${fmtNum(c?.fuel, 1)} kg`;
      const ersNode = root.querySelector('#live-ers');
      if (ersNode) ersNode.textContent = `${fmtNum(c?.ersPercent, 0)}%`;

      const eventContainer = root.querySelector('#event-container');
      if (eventContainer) eventContainer.innerHTML = renderEvents(s);
      const decisionContainer = root.querySelector('#decision-container');
      if (decisionContainer) decisionContainer.innerHTML = renderDecisions(s);
      const alertsContainer = root.querySelector('#alerts-container');
      if (alertsContainer) alertsContainer.innerHTML = renderAlerts(s.replan);
      const alertsCount = root.querySelector('#alerts-count');
      if (alertsCount) alertsCount.textContent = String(s.replan?.alerts?.length ?? 0);
      const replanContainer = root.querySelector('#replan-container');
      if (replanContainer && s.replan !== renderedReplan) {
        replanContainer.innerHTML = renderActions(s.replan);
        bindReplanButtons(replanContainer);
        renderedReplan = s.replan;
      }

      traceHistory.push({ speed: Number(c?.speed ?? 0), throttle: Number(c?.throttle ?? 0) * 100, brake: Number(c?.brake ?? 0) * 100 });
      if (traceHistory.length > 160) traceHistory.shift();
      drawTrace();
    },
    destroy() {
      cleanups.forEach((fn) => fn());
    },
  };
}
