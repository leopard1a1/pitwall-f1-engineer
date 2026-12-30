import { icon } from '../icons.js';
import { fmtDelta, fmtLap, fmtNum, fmtPct, weatherGlyph, weatherLabel } from '../format.js';
import { bindChart, drawRadar } from '../charts.js';
import {
  setupRowHtml, changeListHtml, statCard, meter, emptyState, toast, esc,
} from '../components/ui.js';
import { summarizeSetup, formatParamValue } from '/shared/setup/params.js';
import { evaluateSetup, metricsArray, riskSummary, objectiveWeights } from '/shared/setup/model.js';
import { diagnoseSymptom, applyDiagnosis } from '/shared/setup/diagnose.js';
import { explainOptimization } from '/shared/setup/explain.js';
import { DRIVER_PRESETS, OBJECTIVES, SYMPTOMS } from '/shared/constants.js';

function parseLapInput(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  if (text.includes(':')) {
    const [m, s] = text.split(':');
    return Number(m) * 60 + Number(s);
  }
  return Number(text);
}

export function render(root, store) {
  const cleanups = [];
  const s = store.state;
  const track = store.track;
  const car = store.car;
  const profile = store.profile;
  const rec = s.recommendation;
  const currentEval = evaluateSetup(store.context());
  const evalForDisplay = rec?.evaluation ?? currentEval;
  const groups = summarizeSetup(profile, s.setup);
  const recSetup = rec?.setup ?? null;
  const wet = s.conditions.wetness > 0.2;

  const driverPreset = DRIVER_PRESETS[s.driver.preset] ? s.driver.preset : null;
  const objective = OBJECTIVES.find((o) => o.id === s.objective) ?? OBJECTIVES[1];

  const recChanges = rec?.changes ?? [];
  const topChanges = recChanges.slice(0, 8);
  const maxSensitivity = Math.max(0.0001, ...(rec?.sensitivity ?? []).map((x) => x.impact));

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <span class="eyebrow">Setup Workshop · ${esc(car.name)}</span>
          <div class="page-title"><h1>调教工作台</h1><span class="chip ${wet ? 'cyan' : 'green'}">${weatherLabel(s.conditions.wetness)}</span></div>
          <div class="page-sub">${track.name} · ${track.circuit} · ${store.sessionLabel} · 目标：${objective.label}</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-ghost" data-action="reset" type="button">${icon('refresh')} 重置</button>
          <button class="btn" data-go="track" type="button">${icon('track')} 赛道情报</button>
          <button class="btn btn-primary" data-action="generate" type="button">${icon('setup')} 生成推荐</button>
        </div>
      </div>

      <div class="setup-workspace">
        <div class="stack">
          <div class="card">
            <div class="setup-toolbar">
              <div class="pill-group" role="tablist" aria-label="调教目标">
                ${OBJECTIVES.map((o) => `<button class="pill ${o.id === s.objective ? 'active' : ''}" data-objective="${o.id}" type="button" title="${esc(o.desc)}">${esc(o.label)}</button>`).join('')}
              </div>
              <div class="spacer"></div>
              <span class="chip">${icon('lock')} ${s.locked.length} 项锁定</span>
              ${rec ? `<span class="chip green">${rec.source} · ${rec.changes.length} 项改动</span>` : '<span class="chip">未生成</span>'}
            </div>
            <div class="setup-sheet">
              ${groups.map((group) => `
                <div class="setup-group">
                  <div class="setup-group-head">${icon(group.icon ?? 'setup', 'group-icon')} ${esc(group.label)}</div>
                  ${group.params.map((param) => setupRowHtml({
                    param,
                    value: s.setup[param.id],
                    recommendation: recSetup ? recSetup[param.id] : null,
                    locked: s.locked.includes(param.id),
                  })).join('')}
                </div>
              `).join('')}
            </div>
          </div>

          <div class="grid-2">
            <div class="card">
              <div class="card-head"><div><h2>车手画像</h2><div class="sub">驾驶风格会改变平衡目标与风险权重</div></div>
                <select class="select" id="driver-preset" aria-label="驾驶风格预设">
                  <option value="">自定义</option>
                  ${Object.entries(DRIVER_PRESETS).map(([id, p]) => `<option value="${id}" ${driverPreset === id ? 'selected' : ''}>${p.label}</option>`).join('')}
                </select>
              </div>
              <div class="card-body" style="display:grid;gap:8px">
                ${[
                  ['experience', '经验'], ['brakingAggression', '制动激进'], ['trailBraking', '循迹刹车'],
                  ['throttleAggression', '油门激进'], ['smoothness', '操控平顺'], ['kerbUse', '路肩使用'],
                  ['consistency', '稳定性'], ['tyreManagement', '保胎能力'],
                ].map(([id, label]) => `
                  <div class="driver-trait">
                    <span class="muted">${label}</span>
                    <input class="slider" type="range" min="0" max="100" step="1" value="${s.driver[id] ?? 60}" data-trait="${id}" style="--fill:${s.driver[id] ?? 60}%" aria-label="${label}" />
                    <span class="val" data-trait-val="${id}">${s.driver[id] ?? 60}</span>
                  </div>
                `).join('')}
                <div class="driver-trait">
                  <span class="muted">偏好平衡</span>
                  <input class="slider" type="range" min="-10" max="10" step="1" value="${s.driver.preferredBalance ?? 0}" data-trait="preferredBalance" style="--fill:${((s.driver.preferredBalance ?? 0) + 10) / 20 * 100}%" aria-label="偏好平衡" />
                  <span class="val" data-trait-val="preferredBalance">${s.driver.preferredBalance ?? 0}</span>
                </div>
                <div class="row-between" style="margin-top:4px">
                  <span class="dim" style="font-size:10px">负值偏好甩尾，正值偏好推头</span>
                  <button class="btn btn-sm btn-ghost" data-action="learn-driver" type="button">${icon('live')} 从遥测学习</button>
                </div>
              </div>
            </div>

            <div class="card">
              <div class="card-head"><div><h2>赛道与天气</h2><div class="sub">当前条件会实时进入优化模型</div></div>
                <span class="badge ${wet ? 'info' : 'good'}">${wet ? 'WET' : 'DRY'}</span>
              </div>
              <div class="card-body stack-sm">
                <div class="form-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
                  <div class="field"><label>天气</label><select class="select" id="cond-weather">
                    ${[
                      [0, '晴朗/干地'], [0.05, '阴天'], [0.45, '小雨'], [0.75, '大雨'], [0.95, '暴雨'],
                    ].map(([v, l]) => `<option value="${v}" ${Math.abs(s.conditions.wetness - v) < 0.01 ? 'selected' : ''}>${l}</option>`).join('')}
                  </select></div>
                  <div class="field"><label>Session</label><select class="select" id="cond-session">
                    ${[
                      ['practice', '练习赛'], ['qualifying', '排位赛'], ['race', '正赛'], ['sprint', '冲刺赛'],
                    ].map(([v, l]) => `<option value="${v}" ${s.conditions.sessionType === v ? 'selected' : ''}>${l}</option>`).join('')}
                  </select></div>
                  <div class="field"><label>赛道温度 °C</label><input class="input mono" id="cond-tracktemp" type="number" min="5" max="60" step="1" value="${Math.round(s.conditions.trackTemp)}" /></div>
                  <div class="field"><label>燃油 kg</label><input class="input mono" id="cond-fuel" type="number" min="5" max="110" step="1" value="${Math.round(s.conditions.fuel)}" /></div>
                  <div class="field" style="grid-column:1/-1">
                    <label>本场赛程 / 建议燃油</label>
                    <div class="row-between">
                      <span class="mono" style="font-size:11px">${store.raceLabel} · ${fmtNum(store.raceKm, 1)} km · 建议 ${store.suggestedRaceFuel} kg</span>
                      <button class="btn btn-sm btn-ghost" data-action="apply-race-fuel" type="button">应用建议燃油</button>
                    </div>
                    <span class="dim" style="font-size:10px">${s.conditions.fuelAuto ? '燃油随赛程自动' : '手动燃油'} · 短程赛胎耗倍率约 ${store.raceWearScale.toFixed(2)}×</span>
                  </div>
                </div>
                <div class="row" style="margin-top:2px">
                  <button class="btn btn-sm ${wet ? 'btn-warn' : 'btn-good'}" data-action="toggle-wet" type="button">${icon('weather')} ${wet ? '切回干地' : '模拟湿地'}</button>
                  <span class="dim" style="font-size:10px">湿地会提高车高、软化悬挂、降低差速器锁止</span>
                </div>
                <div class="notice" style="margin-top:2px">${icon('info')} 社区基准：${fmtPct((store.baselineData?.frontWing ?? 0) / 50 * 100)} 前翼基准 · 轮胎配方 ${(track.compounds ?? []).join(' / ')}</div>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-head">
              <div><h2>车辆性能</h2><div class="sub">车队预设 + 升级/自定义；会同时进入调教与比赛策略</div></div>
              <button class="btn btn-sm btn-ghost" data-action="reset-car" type="button">${icon('refresh')} 恢复默认</button>
            </div>
            <div class="card-body">
              <div class="grid-2" style="gap:7px 22px">
                ${[
                  ['power', '动力'], ['downforce', '下压力'], ['drag', '阻力效率'],
                  ['mechanical', '机械抓地'], ['braking', '制动稳定性'], ['tyreLife', '保胎'],
                ].map(([id, label]) => `
                  <div class="driver-trait">
                    <span class="muted">${label}</span>
                    <input class="slider" type="range" min="0" max="100" step="1" value="${car.attributes[id] ?? 85}" data-car-attr="${id}" style="--fill:${car.attributes[id] ?? 85}%" aria-label="${label}" />
                    <span class="val" data-car-val="${id}">${car.attributes[id] ?? 85}</span>
                  </div>
                `).join('')}
                <div class="driver-trait">
                  <span class="muted">平衡倾向</span>
                  <input class="slider" type="range" min="-1" max="1" step="0.01" value="${car.attributes.balance ?? 0}" data-car-attr="balance" style="--fill:${(((car.attributes.balance ?? 0) + 1) / 2) * 100}%" aria-label="平衡倾向" />
                  <span class="val" data-car-val="balance">${(car.attributes.balance ?? 0).toFixed(2)}</span>
                </div>
              </div>
              <div class="notice" style="margin-top:9px">${icon('info')} 负平衡偏甩尾，正平衡偏推头。升级/自定义车队时，用它描述实际车辆性能。</div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>症状诊断</h2><div class="sub">根据车手反馈给出 1–2 项优先改动</div></div><span class="badge info">Feedback</span></div>
            <div class="card-body">
              <div class="row">
                <select class="select" id="symptom" style="flex:1;min-width:180px">
                  ${SYMPTOMS.map((sym) => `<option value="${sym.id}">${sym.label}</option>`).join('')}
                </select>
                <select class="select" id="severity" style="width:110px">
                  <option value="0.7">轻微</option><option value="1" selected>明显</option><option value="1.3">严重</option>
                </select>
                <button class="btn btn-sm" data-action="diagnose" type="button">分析</button>
              </div>
              <div id="diagnosis-result" style="margin-top:12px"></div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>测试记录</h2><div class="sub">记录圈速与反馈，用于校准置信度</div></div><span class="chip">${s.testLog.length} 条</span></div>
            <div class="card-body">
              <div class="row">
                <input class="input mono" id="test-lap" placeholder="圈速 1:32.456" style="width:150px" />
                <input class="input" id="test-note" placeholder="反馈：入弯推头 / 后轮过热…" style="flex:1;min-width:180px" />
                <button class="btn btn-sm" data-action="add-test" type="button">记录</button>
              </div>
              ${s.testLog.length ? `<div class="table-wrap" style="margin-top:10px"><table class="table"><thead><tr><th>时间</th><th>赛道</th><th class="num">圈速</th><th>反馈</th></tr></thead><tbody>${s.testLog.slice(0, 6).map((t) => `<tr><td class="dim">${new Date(t.ts).toLocaleDateString('zh-CN')}</td><td>${esc(t.trackId ?? '')}</td><td class="num">${t.lapTime ? fmtTime(t.lapTime) : '—'}</td><td class="muted">${esc(t.note ?? '')}</td></tr>`).join('')}</tbody></table></div>` : '<div class="dim" style="font-size:11px;margin-top:8px">暂无记录。一次只改 1–2 项，跑 3 个干净圈再判断。</div>'}
            </div>
          </div>
        </div>

        <aside class="setup-summary">
          ${rec ? `
            <div class="rec-hero">
              <div class="gain">${rec.gain > 0 ? '+' : ''}${fmtNum(rec.gain, 2)}<small>s/圈</small></div>
              <div class="rec-meta"><strong>${esc(rec.source)} · 置信度 ${rec.confidence}%</strong><span>预测相对当前调教 · ${rec.changes.length} 项改动</span></div>
            </div>
          ` : `
            <div class="card pad">
              <span class="eyebrow">Recommendation</span>
              <h2 style="margin:5px 0 7px">还没有推荐调教</h2>
              <p class="muted" style="font-size:11.5px;margin-bottom:12px">选择目标后生成。模型会结合赛道需求、车辆性能、驾驶风格与天气，并给出可解释的改动。</p>
              <button class="btn btn-primary" data-action="generate" type="button" style="width:100%">${icon('setup')} 生成推荐调教</button>
            </div>
          `}

          <div class="card">
            <div class="card-head"><div><h2>性能雷达</h2><div class="sub">推荐调教 vs 当前目标</div></div><span class="badge ${rec ? 'good' : 'info'}">${rec ? 'OPTIMIZED' : 'CURRENT'}</span></div>
            <div class="card-body">
              <div class="radar-wrap"><canvas id="setup-radar" aria-label="调教性能雷达"></canvas></div>
              <div class="balance-bar" style="margin-top:10px">
                <span class="center"></span>
                <span class="marker" style="left:${((evalForDisplay.targets.balance + 100) / 2).toFixed(1)}%"></span>
              </div>
              <div class="balance-labels"><span>甩尾</span><span>${Math.round(evalForDisplay.targets.balance)}</span><span>推头</span></div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>关键改动</h2><div class="sub">${rec ? '按影响排序' : '生成后显示'}</div></div></div>
            <div class="card-body">
              ${rec ? changeListHtml(topChanges, rec.evaluation) : '<div class="dim" style="font-size:11.5px">生成调教后，这里会显示每项改动的方向、幅度与原因。</div>'}
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>风险与置信</h2><div class="sub">工程估算，不替代实车测试</div></div><span class="badge ${rec && rec.confidence >= 70 ? 'good' : 'warn'}">${rec ? rec.confidence + '%' : '—'}</span></div>
            <div class="card-body stack-sm">
              ${riskSummary(rec?.evaluation ?? currentEval).map((r) => `
                <div class="meter">
                  <div class="meter-head"><span>${esc(r.label)}</span><strong>${fmtPct(r.value * 100)}</strong></div>
                  <div class="progress ${r.severity === 'critical' ? '' : r.severity === 'success' ? 'green' : 'amber'}"><span style="width:${(r.value * 100).toFixed(1)}%"></span></div>
                </div>
              `).join('')}
              ${rec?.warnings?.length ? `<div class="notice warn">${icon('alert')} ${rec.warnings.map(esc).join(' ')}</div>` : ''}
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>敏感度</h2><div class="sub">One-click impact</div></div></div>
            <div class="card-body">
              ${rec?.sensitivity?.length ? `<div class="sensitivity">${rec.sensitivity.slice(0, 6).map((item) => `
                <div class="sensitivity-row">
                  <span>${esc(item.label)}</span>
                  <span class="bar"><span style="width:${Math.max(3, (item.impact / maxSensitivity) * 100).toFixed(0)}%"></span></span>
                  <span class="val">${(item.impact).toFixed(3)}</span>
                </div>
              `).join('')}</div>` : '<div class="dim" style="font-size:11.5px">生成推荐后显示参数敏感度。</div>'}
            </div>
          </div>

          ${rec ? `
            <div class="card pad">
              <div class="row-between">
                <div><span class="eyebrow">Apply</span><h2 style="margin-top:4px">采用这套调教？</h2></div>
                <button class="btn btn-primary" data-action="apply" type="button">应用推荐</button>
              </div>
              <div class="dim" style="font-size:10.5px;margin-top:8px">建议先锁定关键参数，分批验证；应用后可直接进入计划或实时模式。</div>
            </div>
          ` : ''}
        </aside>
      </div>
    </div>
  `;

  // Radar
  const radarCanvas = root.querySelector('#setup-radar');
  if (radarCanvas) {
    const items = metricsArray(evalForDisplay).map((m) => ({ label: m.short ?? m.label, value: m.value }));
    cleanups.push(bindChart(radarCanvas, (canvas) => drawRadar(canvas, items, {
      color: rec ? '#24d17e' : '#2dd4e8',
      fill: rec ? 'rgba(36, 209, 126, 0.13)' : 'rgba(45, 212, 232, 0.1)',
    })));
  }

  // Sliders
  root.querySelectorAll('[data-param]').forEach((input) => {
    const id = input.dataset.param;
    const row = input.closest('[data-param-row]');
    const valueNode = row?.querySelector('.param-value');
    const update = () => {
      const value = Number(input.value);
      const pct = ((value - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100;
      input.style.setProperty('--fill', `${pct}%`);
      store.setSetupParam(id, value, { silent: true });
      if (valueNode) {
        const param = groups.flatMap((g) => g.params).find((p) => p.id === id);
        const precision = param?.precision ?? 0;
        const recVal = recSetup?.[id];
        valueNode.innerHTML = `${value.toFixed(precision)}${param?.unit ?? ''}${Number.isFinite(recVal) ? `<span class="rec">推荐 ${recVal.toFixed(precision)}${param?.unit ?? ''}</span>` : ''}${Number.isFinite(recVal) && Math.abs(recVal - value) > 1e-9 ? `<span class="delta">${fmtDelta(recVal - value, precision)}</span>` : ''}`;
      }
    };
    input.addEventListener('input', update);
  });

  // Locks
  root.querySelectorAll('[data-lock]').forEach((btn) => {
    btn.addEventListener('click', () => store.toggleLock(btn.dataset.lock));
  });

  // Objective presets
  root.querySelectorAll('[data-objective]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.setObjective(btn.dataset.objective);
      store.generateRecommendation(btn.dataset.objective);
    });
  });

  root.querySelectorAll('[data-action="generate"]').forEach((btn) => {
    btn.addEventListener('click', () => store.generateRecommendation());
  });
  root.querySelectorAll('[data-action="apply"]').forEach((btn) => {
    btn.addEventListener('click', () => store.applyRecommended());
  });
  root.querySelector('[data-action="reset"]')?.addEventListener('click', () => store.resetSetup());

  // Conditions
  root.querySelector('#cond-weather')?.addEventListener('change', (e) => store.setConditions({ wetness: Number(e.target.value), rain: Number(e.target.value) }));
  root.querySelector('#cond-session')?.addEventListener('change', (e) => store.setConditions({ sessionType: e.target.value }));
  root.querySelector('#cond-tracktemp')?.addEventListener('change', (e) => store.setConditions({ trackTemp: Number(e.target.value) }));
  root.querySelector('#cond-fuel')?.addEventListener('change', (e) => store.setConditions({ fuel: Number(e.target.value) }));
  root.querySelector('[data-action="apply-race-fuel"]')?.addEventListener('click', () => {
    store.setConditions({ fuel: store.suggestedRaceFuel, fuelAuto: true });
    store.toast(`已按 ${store.raceLabel} 设置燃油 ${store.suggestedRaceFuel} kg。`, 'good');
  });
  root.querySelector('[data-action="toggle-wet"]')?.addEventListener('click', () => {
    store.setConditions(wet ? { wetness: 0, rain: 0 } : { wetness: 0.6, rain: 0.6 });
  });

  // Driver preset
  root.querySelector('#driver-preset')?.addEventListener('change', (e) => {
    const preset = DRIVER_PRESETS[e.target.value];
    if (!preset) return;
    store.updateDriver({ preset: e.target.value, ...preset.traits });
  });
  root.querySelectorAll('[data-trait]').forEach((input) => {
    const id = input.dataset.trait;
    const val = root.querySelector(`[data-trait-val="${id}"]`);
    input.addEventListener('input', () => {
      const value = Number(input.value);
      store.state.driver = { ...store.state.driver, [id]: value, preset: '' };
      if (val) val.textContent = String(value);
      const pct = id === 'preferredBalance' ? ((value + 10) / 20) * 100 : value;
      input.style.setProperty('--fill', `${pct}%`);
    });
    input.addEventListener('change', () => {
      store.state.driver = { ...store.state.driver, preset: '' };
      store.saveDriver();
      store.state.recommendation = null;
      store.state.planResult = null;
      store.saveProject();
      store.emit();
    });
  });
  root.querySelectorAll('[data-car-attr]').forEach((input) => {
    const id = input.dataset.carAttr;
    const val = root.querySelector(`[data-car-val="${id}"]`);
    input.addEventListener('input', () => {
      const value = Number(input.value);
      if (val) val.textContent = id === 'balance' ? value.toFixed(2) : String(Math.round(value));
      const pct = id === 'balance' ? ((value + 1) / 2) * 100 : value;
      input.style.setProperty('--fill', `${pct}%`);
      store.setCarAttribute(id, value, { silent: true });
    });
    input.addEventListener('change', () => store.setCarAttribute(id, Number(input.value)));
  });
  root.querySelector('[data-action="reset-car"]')?.addEventListener('click', () => store.resetCarOverrides());

  root.querySelector('[data-action="learn-driver"]')?.addEventListener('click', () => {
    toast('车手学习会在实时遥测采集 3 圈后可用；当前可先手动调整或使用预设。', 'info');
  });

  // Diagnosis
  let diagnosis = null;
  const diagRoot = root.querySelector('#diagnosis-result');
  root.querySelector('[data-action="diagnose"]')?.addEventListener('click', () => {
    const symptom = root.querySelector('#symptom')?.value;
    const severity = Number(root.querySelector('#severity')?.value ?? 1);
    diagnosis = diagnoseSymptom(profile, s.setup, symptom, severity);
    if (!diagRoot || !diagnosis) return;
    diagRoot.innerHTML = `
      <div class="notice">${icon('info')} ${esc(diagnosis.advice)}</div>
      <div class="change-list" style="margin-top:8px">
        ${diagnosis.changes.map((c) => `<div class="change-item"><div class="delta">${c.delta > 0 ? '+' : ''}${c.delta}${esc(c.unit ?? '')}</div><div class="reason"><strong>${esc(c.label)}</strong>${esc(c.reason)}</div></div>`).join('')}
      </div>
      <div class="row" style="margin-top:9px"><button class="btn btn-sm" data-action="apply-diagnosis" type="button">应用调整</button><span class="dim" style="font-size:10px">${esc(diagnosis.note)}</span></div>
    `;
    diagRoot.querySelector('[data-action="apply-diagnosis"]')?.addEventListener('click', () => {
      store.state.setup = applyDiagnosis(profile, store.state.setup, diagnosis);
      store.state.recommendation = null;
      store.saveProject();
      store.emit();
      toast('诊断调整已应用。', 'good');
    });
  });

  // Test log
  root.querySelector('[data-action="add-test"]')?.addEventListener('click', () => {
    const lap = parseLapInput(root.querySelector('#test-lap')?.value);
    const note = root.querySelector('#test-note')?.value?.trim();
    if (lap && (!Number.isFinite(lap) || lap < 30 || lap > 300)) {
      toast('圈速格式无效，示例：1:32.456 或 92.456。', 'warn');
      return;
    }
    store.addTestLog({ lapTime: lap || null, note: note || '', conditions: { ...s.conditions } });
    toast('测试记录已保存。', 'good');
  });

  return {
    destroy() {
      cleanups.forEach((fn) => fn());
    },
  };
}
