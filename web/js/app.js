import { store } from './store.js';
import { icon } from './icons.js';
import { toast, openModal } from './components/ui.js';
import { fmtClock, weatherGlyph, weatherLabel } from './format.js';
import { resolveRaceLaps } from '/shared/strategy/race-distance.js';
import * as overview from './views/overview.js';
import * as setup from './views/setup.js';
import * as track from './views/track.js';
import * as plan from './views/plan.js';
import * as live from './views/live.js';
import * as data from './views/data.js';

const NAV = [
  { id: 'overview', label: '总览', icon: 'overview' },
  { id: 'setup', label: '调教', icon: 'setup' },
  { id: 'track', label: '赛道', icon: 'track' },
  { id: 'plan', label: '计划', icon: 'plan' },
  { id: 'live', label: '实时', icon: 'live' },
  { id: 'data', label: '数据', icon: 'data' },
];

const VIEWS = { overview, setup, track, plan, live, data };
let activeView = null;
let activeId = null;
let shellBound = false;

function currentRoute() {
  const hash = location.hash.replace(/^#\/?/, '').split('?')[0];
  return VIEWS[hash] ? hash : 'overview';
}

function renderNav(id) {
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.innerHTML = NAV.map((item) => `
    <button class="nav-item ${item.id === id ? 'active' : ''}" data-nav="${item.id}" type="button" aria-current="${item.id === id ? 'page' : 'false'}">
      ${icon(item.icon, 'nav-icon')}
      <span class="nav-label">${item.label}</span>
    </button>
  `).join('');
}

function renderTopbar() {
  const s = store.state;
  if (!s.ready) return;
  const context = document.getElementById('topbar-context');
  if (!context) return;
  const profiles = s.data.profiles.profiles;
  const tracks = s.data.tracks;
  const cars = s.data.cars;
  const profile = store.profile;
  const track = store.track;
  const car = store.car;
  const presets = store.racePresets;
  const raceMode = s.raceDistance?.mode ?? 'full';
  const presetOptions = presets.map((p) => {
    const laps = resolveRaceLaps(track, { mode: p.id, laps: null }, presets);
    const label = String(p.label).includes('圈') ? p.label : `${p.label} · ${laps} 圈`;
    return `<option value="${p.id}" ${raceMode === p.id ? 'selected' : ''}>${label}</option>`;
  }).join('');
  const customOption = raceMode === 'custom'
    ? `<option value="custom" selected>自定义 · ${s.raceDistance?.laps ?? store.totalLaps} 圈</option>`
    : '<option value="custom">自定义…</option>';
  context.innerHTML = `
    <select class="select context-select" id="ctx-profile" aria-label="游戏版本">
      ${profiles.map((p) => `<option value="${p.id}" ${p.id === s.profileId ? 'selected' : ''}>${p.name}${p.status !== 'active' ? ' · 预留' : ''}</option>`).join('')}
    </select>
    <span class="context-divider"></span>
    <select class="select context-select" id="ctx-track" aria-label="赛道">
      ${tracks.map((t) => `<option value="${t.id}" ${t.id === s.trackId ? 'selected' : ''}>${t.name}</option>`).join('')}
    </select>
    <select class="select context-select" id="ctx-car" aria-label="赛车">
      ${cars.map((c) => `<option value="${c.id}" ${c.id === s.carId ? 'selected' : ''}>${c.name}</option>`).join('')}
    </select>
    <span class="context-divider"></span>
    <select class="select context-select" id="ctx-race" aria-label="本场赛程" title="F1 23 赛程长度；影响圈数、胎耗、燃油与进站策略">
      ${presetOptions}${customOption}
    </select>
    <span class="context-pill">${icon('clock')} <strong>${store.sessionLabel}</strong></span>
    <span class="context-pill">${weatherGlyph(s.conditions.wetness)} <strong>${weatherLabel(s.conditions.wetness)}</strong> · ${Math.round(s.conditions.trackTemp)}°C</span>
  `;
  document.getElementById('ctx-profile')?.addEventListener('change', (e) => store.setContext({ profileId: e.target.value }));
  document.getElementById('ctx-track')?.addEventListener('change', (e) => store.setContext({ trackId: e.target.value }));
  document.getElementById('ctx-car')?.addEventListener('change', (e) => store.setContext({ carId: e.target.value }));
  document.getElementById('ctx-race')?.addEventListener('change', (e) => {
    const value = e.target.value;
    if (value !== 'custom') {
      store.setRaceDistance({ mode: value, laps: null });
      return;
    }
    openModal({
      title: '自定义本场圈数',
      body: `
        <div class="field"><label>圈数（1–200）</label><input class="input mono" id="race-custom" type="number" min="1" max="200" step="1" value="${store.totalLaps}" /></div>
        <div class="notice" style="margin-top:10px">${icon('info')} 按游戏内实际赛程填写；胎耗倍率和燃油会随圈数自动调整。</div>
      `,
      actions: [
        { label: '取消', onClick: () => renderTopbar() },
        {
          label: '应用',
          primary: true,
          onClick: () => {
            const n = Number(document.getElementById('race-custom')?.value);
            if (!Number.isInteger(n) || n < 1 || n > 200) {
              toast('圈数需为 1–200 的整数。', 'warn');
              setTimeout(renderTopbar, 0);
              return;
            }
            store.setRaceDistance({ mode: 'custom', laps: n });
          },
        },
      ],
    });
  });

  const game = document.getElementById('sidebar-game');
  if (game) game.textContent = profile.name;
  const udp = document.getElementById('sidebar-udp');
  if (udp) udp.textContent = `${profile.status === 'active' ? 'UDP ' + profile.udpFormat : '参数模板'} · ${profile.status === 'active' ? store.state.live.port : '预留'}`;
}

function renderConnection() {
  const pill = document.getElementById('connection-pill');
  const text = document.getElementById('connection-text');
  if (!pill || !text) return;
  const live = store.state.live;
  const mode = live.mode;
  const connected = live.connected;
  pill.className = 'connection-pill';
  if (mode === 'udp' && connected) {
    if (live.awaiting) {
      pill.classList.add('warn');
      text.textContent = 'UDP 等待数据';
    } else {
      pill.classList.add('live');
      text.textContent = 'UDP 实时';
    }
  } else if (mode === 'demo' && connected) {
    pill.classList.add('live');
    text.textContent = '演示数据';
  } else if (mode !== 'off') {
    pill.classList.add('warn');
    text.textContent = '连接中…';
  } else {
    text.textContent = '未连接';
  }
  const demoBtn = document.getElementById('btn-demo');
  if (demoBtn) {
    demoBtn.textContent = mode === 'off' ? '启动演示' : '停止遥测';
  }
  const udpBtn = document.getElementById('btn-udp');
  if (udpBtn) {
    udpBtn.textContent = mode === 'udp' ? (live.awaiting ? 'UDP 监听中…' : 'UDP 已连接') : '连接 F1 23';
    udpBtn.classList.toggle('btn-good', mode === 'udp' && !live.awaiting);
  }
}

function updateClock() {
  const clock = document.getElementById('clock');
  if (clock) clock.textContent = fmtClock();
}

async function renderRoute() {
  const id = currentRoute();
  if (activeId && activeView?.destroy) {
    try { activeView.destroy(); } catch (err) { console.error(err); }
  }
  activeId = id;
  renderNav(id);
  const root = document.getElementById('view');
  if (!root) return;
  if (!store.state.ready) {
    root.innerHTML = `<div class="page"><div class="empty"><strong>正在加载工程师数据…</strong><p>读取赛道、车辆、轮胎与基准调教。</p></div></div>`;
    return;
  }
  root.scrollTop = 0;
  try {
    activeView = VIEWS[id].render(root, store);
  } catch (err) {
    console.error(err);
    root.innerHTML = `<div class="page"><div class="notice bad">页面渲染失败：${err.message}</div></div>`;
  }
  updateNavUniform();
}

function updateNavUniform() {
  // Placeholder for future route transitions.
}

function bindShell() {
  if (shellBound) return;
  shellBound = true;
  const nav = document.getElementById('nav');
  nav?.addEventListener('click', (event) => {
    const item = event.target.closest('[data-nav]');
    if (!item) return;
    location.hash = `#/${item.dataset.nav}`;
  });
  document.getElementById('btn-demo')?.addEventListener('click', async () => {
    const mode = store.state.live.mode;
    if (mode === 'off') {
      const ok = await store.startLive('demo');
      if (ok) location.hash = '#/live';
    } else {
      await store.stopLive();
    }
  });
  document.getElementById('btn-udp')?.addEventListener('click', async () => {
    const ok = await store.startLive('udp');
    if (ok) location.hash = '#/live';
  });
  window.addEventListener('hashchange', renderRoute);
  setInterval(updateClock, 1000);
  updateClock();
}

async function boot() {
  store.toastHandler = toast;
  bindShell();
  try {
    await store.init();
    window.__pitwall = store;
    await store.ensureUdpListener();
    renderTopbar();
    renderConnection();
    renderRoute();
    store.subscribe(() => {
      if (!store.state.ready) return;
      renderTopbar();
      renderConnection();
      const root = document.getElementById('view');
      const scroll = root?.scrollTop ?? 0;
      const id = activeId;
      if (activeId && activeView?.destroy) {
        try { activeView.destroy(); } catch (err) { console.error(err); }
      }
      activeId = id;
      try {
        activeView = VIEWS[id]?.render(root, store);
      } catch (err) {
        console.error(err);
        if (root) root.innerHTML = `<div class="page"><div class="notice bad">页面渲染失败：${err.message}</div></div>`;
      }
      if (root) root.scrollTop = scroll;
      renderConnection();
    });
    store.subscribeLive(() => {
      renderConnection();
      activeView?.updateLive?.(store.state.live, store.state);
    });
  } catch (err) {
    const root = document.getElementById('view');
    if (root) {
      root.innerHTML = `
        <div class="page">
          <div class="hero-card">
            <span class="eyebrow">启动失败</span>
            <h1>无法加载 PitWall</h1>
            <p class="muted" style="margin:12px 0 18px">${err.message}</p>
            <div class="notice bad">请确认服务已启动：<code class="code">node server/index.js</code>，然后刷新页面。</div>
          </div>
        </div>
      `;
    }
  }
}

boot();
