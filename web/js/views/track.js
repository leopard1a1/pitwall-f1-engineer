import { icon } from '../icons.js';
import { fmtNum, fmtPct, weatherGlyph, weatherLabel } from '../format.js';
import { tyreChip } from '../components/ui.js';

export function render(root, store) {
  const s = store.state;
  const track = store.track;
  const profile = store.profile;
  const dry = store.baselineSetup;
  const wet = store.wetBaselineSetup;
  const d = track.demands;

  const demandRows = [
    ['低速弯', d.lowSpeed, 'low'],
    ['中速弯', d.midSpeed, 'mid'],
    ['高速弯', d.highSpeed, 'high'],
    ['制动', d.braking, 'brake'],
    ['牵引', d.traction, 'traction'],
    ['路肩', d.kerb, 'kerb'],
    ['粗糙度', d.roughness, 'rough'],
    ['直道', d.straightLine, 'straight'],
    ['前胎损耗', d.tyreStressFront, 'tyre'],
    ['后胎损耗', d.tyreStressRear, 'tyre'],
  ];

  const setupRows = [
    ['前翼 / 后翼', `${dry.frontWing} / ${dry.rearWing}`],
    ['差速器 加速 / 收油', `${dry.diffOn}% / ${dry.diffOff}%`],
    ['前/后倾角', `${fmtNum(dry.frontCamber, 1)}° / ${fmtNum(dry.rearCamber, 1)}°`],
    ['前/后束角', `${fmtNum(dry.frontToe, 2)}° / ${fmtNum(dry.rearToe, 2)}°`],
    ['前/后悬挂', `${dry.frontSusp} / ${dry.rearSusp}`],
    ['前/后防倾杆', `${dry.frontArb} / ${dry.rearArb}`],
    ['前/后车高', `${dry.frontRide} / ${dry.rearRide}`],
    ['刹车压力 / 偏置', `${dry.brakePressure}% / ${dry.brakeBias}%`],
    ['前/后胎压', `${fmtNum(dry.tyrePressureFL, 1)} / ${fmtNum(dry.tyrePressureRL, 1)} psi`],
  ];

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <span class="eyebrow">Circuit Intelligence · Round ${track.round}</span>
          <div class="page-title"><h1>赛道情报</h1><span class="chip">${profile.name}</span></div>
          <div class="page-sub">${track.circuit} · ${track.lengthKm.toFixed(3)} km · ${track.corners} 弯</div>
        </div>
        <div class="page-actions">
          <button class="btn" data-action="load-dry" type="button">${icon('download')} 载入干地基准</button>
          ${wet ? `<button class="btn" data-action="load-wet" type="button">${icon('weather')} 载入湿地基准</button>` : ''}
          <button class="btn btn-primary" data-go="setup" type="button">${icon('setup')} 去调教台</button>
        </div>
      </div>

      <section class="track-hero">
        <div class="track-title-card">
          <span class="round">ROUND ${track.round} · ${track.country}</span>
          <h1>${track.name}</h1>
          <div class="circuit">${track.circuit}</div>
          <div class="row" style="margin-top:14px">
            <span class="chip ${s.conditions.wetness > 0.2 ? 'cyan' : 'green'}">${weatherGlyph(s.conditions.wetness)} ${weatherLabel(s.conditions.wetness)}</span>
            <span class="chip">下压力 ${track.downforce}/5</span>
            <span class="chip">超车难度 ${track.overtaking}/100</span>
          </div>
          <p class="muted" style="font-size:11.5px;margin-top:14px;max-width:560px;line-height:1.6">${track.notes}</p>
        </div>
        <div class="stat"><span class="label">长度</span><span class="value mono">${track.lengthKm.toFixed(3)}<small>km</small></span><span class="hint">${track.corners} 个弯角</span></div>
        <div class="stat"><span class="label">本场圈数</span><span class="value mono">${store.totalLaps}<small>圈</small></span><span class="hint">官方 ${track.laps} 圈 · 基准圈速 ${fmtNum(track.baseLap, 1)}s</span></div>
        <div class="stat"><span class="label">进站损失</span><span class="value mono">${track.pitLoss}<small>s</small></span><span class="hint">SC 概率 ${fmtPct(track.scChance * 100)}</span></div>
      </section>

      <section class="grid-2">
        <div class="card">
          <div class="card-head"><div><h2>赛道需求</h2><div class="sub">0–100，越高代表越依赖该能力</div></div><span class="badge info">MODEL</span></div>
          <div class="card-body">
            <div class="track-demand-grid">
              ${demandRows.map(([label, value, cls]) => `
                <div class="demand-bar ${cls === 'tyre' ? 'tyre' : cls === 'brake' ? 'brake' : ''}">
                  <div class="top"><span>${label}</span><strong>${value}</strong></div>
                  <div class="bar"><span style="width:${value}%"></span></div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><div><h2>赛道分段</h2><div class="sub">调教与策略关注点</div></div></div>
          <div class="card-body stack-sm">
            ${(track.sectors ?? []).map((sector, i) => `
              <div class="row-between" style="padding:10px 0;border-bottom:1px solid rgba(255,255,255,.035)">
                <div class="row"><span class="badge info">S${i + 1}</span><span style="font-size:11.5px;color:var(--muted)">${sector}</span></div>
                <span class="mono" style="font-size:11px;color:var(--muted-2)">${['低速/牵引', '中速/平衡', '高速/直道'][i] ?? ''}</span>
              </div>
            `).join('')}
            <div class="data-list" style="margin-top:4px">
              <div class="data-row"><span class="k">安全车概率</span><span class="v">${fmtPct(track.scChance * 100)}</span></div>
              <div class="data-row"><span class="k">降雨概率</span><span class="v">${fmtPct(track.rainChance * 100)}</span></div>
              <div class="data-row"><span class="k">典型气温</span><span class="v">${track.temp}°C</span></div>
              <div class="data-row"><span class="k">轮胎配方</span><span class="v">${(track.compounds ?? []).join(' · ')}</span></div>
            </div>
          </div>
        </div>
      </section>

      <section class="grid-2">
        <div class="card">
          <div class="card-head"><div><h2>社区基准调教 · 干地</h2><div class="sub">作为优化起点与先验，可被车手/天气覆盖</div></div><span class="badge good">REFERENCE</span></div>
          <div class="card-body">
            <div class="data-list">
              ${setupRows.map(([k, v]) => `<div class="data-row"><span class="k">${k}</span><span class="v">${v}</span></div>`).join('')}
            </div>
            <div class="row" style="margin-top:12px">
              <button class="btn btn-sm" data-action="load-dry" type="button">载入到当前调教</button>
              <button class="btn btn-sm btn-ghost" data-go="setup" type="button">在调教台比较</button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-head"><div><h2>${wet ? '湿地基准调教' : '湿地预案'}</h2><div class="sub">${wet ? '干湿差异与关键改动' : '当前为干地，显示湿地基准用于预案'}</div></div><span class="badge info">WET</span></div>
          <div class="card-body">
            ${wet ? `
              <div class="data-list">
                <div class="data-row"><span class="k">前翼 / 后翼</span><span class="v">${wet.frontWing} / ${wet.rearWing}</span></div>
                <div class="data-row"><span class="k">差速器 加速 / 收油</span><span class="v">${wet.diffOn}% / ${wet.diffOff}%</span></div>
                <div class="data-row"><span class="k">前/后车高</span><span class="v">${wet.frontRide} / ${wet.rearRide}</span></div>
                <div class="data-row"><span class="k">前/后悬挂</span><span class="v">${wet.frontSusp} / ${wet.rearSusp}</span></div>
                <div class="data-row"><span class="k">刹车偏置</span><span class="v">${wet.brakeBias}%</span></div>
                <div class="data-row"><span class="k">前/后胎压</span><span class="v">${fmtNum(wet.tyrePressureFL, 1)} / ${fmtNum(wet.tyrePressureRL, 1)} psi</span></div>
              </div>
              <div class="row" style="margin-top:12px"><button class="btn btn-sm btn-warn" data-action="load-wet" type="button">载入湿地基准</button></div>
            ` : `
              <div class="notice">${icon('weather')} 本场降雨概率 ${fmtPct(track.rainChance * 100)}。若赛道变湿，优先提高车高、软化悬挂、降低差速器锁止并把刹车偏置前移。</div>
              <div class="data-list" style="margin-top:12px">
                <div class="data-row"><span class="k">建议车高</span><span class="v">${store.baselineData?.rearRide ? `前 ${store.baselineData.frontRide} / 后 ${store.baselineData.rearRide}` : '—'}</span></div>
                <div class="data-row"><span class="k">雨胎选项</span><span class="v">${tyreChip({ role: 'inter', name: '半雨胎', color: '#38bdf8' })} ${tyreChip({ role: 'wet', name: '全雨胎', color: '#2563eb' })}</span></div>
                <div class="data-row"><span class="k">湿地基准</span><span class="v">${wet ? '已内置' : '未内置'}</span></div>
              </div>
            `}
          </div>
        </div>
      </section>

      <section class="card pad">
        <div class="row-between">
          <div><span class="eyebrow">Engineer Note</span><h2 style="margin-top:4px">赛道要点</h2></div>
          <span class="badge ${track.downforce >= 4 ? 'bad' : track.downforce <= 2 ? 'info' : 'good'}">${track.downforce >= 4 ? 'HIGH DF' : track.downforce <= 2 ? 'LOW DF' : 'MED DF'}</span>
        </div>
        <p class="muted" style="font-size:11.5px;margin-top:10px;line-height:1.7">${track.notes} 调教时优先匹配赛道最强需求；若车手反馈与模型冲突，以实测反馈为准，并在调教台记录测试。</p>
      </section>
    </div>
  `;

  root.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => { location.hash = `#/${b.dataset.go}`; }));
  root.querySelectorAll('[data-action="load-dry"]').forEach((b) => b.addEventListener('click', () => {
    store.state.setup = { ...store.baselineSetup };
    store.state.recommendation = null;
    store.saveProject();
    store.emit();
    store.toast('已载入干地基准调教。', 'good');
  }));
  root.querySelectorAll('[data-action="load-wet"]').forEach((b) => b.addEventListener('click', () => {
    if (!store.wetBaselineSetup) return;
    store.state.setup = { ...store.wetBaselineSetup };
    store.state.recommendation = null;
    store.state.conditions = { ...store.state.conditions, wetness: 0.6, rain: 0.6 };
    store.saveProject();
    store.emit();
    store.toast('已载入湿地基准调教。', 'good');
  }));

  return { destroy() {} };
}
