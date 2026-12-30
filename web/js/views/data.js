import { icon } from '../icons.js';
import { fmtNum } from '../format.js';
import { statCard, esc, confirmDialog, toast } from '../components/ui.js';

export function render(root, store) {
  const s = store.state;
  const data = s.data;
  const profile = store.profile;
  const active = profile.status === 'active';
  const baselineCount = Object.keys(data.baselines.tracks ?? {}).length;
  const live = s.live;
  const settings = s.settings;
  const port = Number(settings.udpPort ?? profile.udpPort ?? 20777);
  const host = settings.udpHost ?? '0.0.0.0';
  const lanIps = live.lanIps ?? [];
  const currentHost = live.host ?? host;
  const currentPort = live.port ?? port;
  const packets = live.packets ?? 0;
  const lastPacket = live.lastPacketAt ? new Date(live.lastPacketAt).toLocaleTimeString('zh-CN') : '—';

  root.innerHTML = `
    <div class="page">
      <div class="page-head">
        <div>
          <span class="eyebrow">Data & Settings · Local-first</span>
          <div class="page-title"><h1>数据与设置</h1><span class="chip ${active ? 'green' : 'amber'}">${active ? 'F1 23 已启用' : '预留模板'}</span></div>
          <div class="page-sub">项目与遥测都保存在本机；不上传任何数据。</div>
        </div>
        <div class="page-actions">
          <button class="btn" data-action="export" type="button">${icon('download')} 导出项目</button>
          <label class="btn" style="margin:0">${icon('upload')} 导入项目<input type="file" id="import-file" accept="application/json" hidden /></label>
          <button class="btn btn-ghost" data-action="clear" type="button">清空数据</button>
        </div>
      </div>

      <section class="data-hero">
        ${statCard({ label: '游戏版本', value: profile.name, hint: active ? `UDP ${profile.udpFormat} · 29 字节包头` : '参数模板预留', tone: active ? 'green' : 'amber' })}
        ${statCard({ label: '赛道库', value: String(data.tracks.length), unit: '条', hint: `${baselineCount} 条干/湿基准` })}
        ${statCard({ label: '车辆', value: String(data.cars.length), unit: '支', hint: 'F1 23 车队画像' })}
        ${statCard({ label: '遥测', value: live.mode === 'off' ? '离线' : live.mode === 'demo' ? '演示' : 'UDP', hint: live.mode === 'udp' ? (live.awaiting ? '等待游戏数据' : '已连接') : live.connected ? '已连接' : '未连接', tone: live.connected ? 'green' : '' })}
      </section>

      <div class="data-layout">
        <div class="stack">
          <div class="card">
            <div class="card-head"><div><h2>游戏通道</h2><div class="sub">协议适配器与调教参数模板</div></div><span class="badge ${active ? 'good' : 'warn'}">${active ? 'ACTIVE' : 'PREVIEW'}</span></div>
            <div class="card-body">
              <div class="data-list">
                <div class="data-row"><span class="k">当前版本</span><span class="v">${esc(profile.name)}</span></div>
                <div class="data-row"><span class="k">UDP 格式</span><span class="v">${profile.udpFormat ?? '—'}</span></div>
                <div class="data-row"><span class="k">包头</span><span class="v">${profile.headerSize ?? 29} bytes</span></div>
                <div class="data-row"><span class="k">支持格式</span><span class="v">${(live.mode === 'udp' ? '2023' : data.profiles.profiles.filter((p) => p.status === 'active').map((p) => p.udpFormat).join(', '))}</span></div>
                <div class="data-row"><span class="k">监听地址</span><span class="v">${currentHost}:${currentPort}</span></div>
              </div>
              <div class="notice" style="margin-top:12px">${icon('info')} 后续游戏（F1 24/25/26）通过新增 <code class="code">game-profiles</code> 模板与 <code class="code">registerFormat()</code> 解析适配器接入；调教、策略和 UI 不需要改。</div>
              <div class="row" style="margin-top:12px">
                <span class="chip">${profile.name}</span>
                ${data.profiles.profiles.map((p) => `<span class="chip ${p.id === profile.id ? 'green' : ''}">${esc(p.name)}${p.status !== 'active' ? ' · 预留' : ''}</span>`).join('')}
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>项目数据</h2><div class="sub">localStorage · 版本化 JSON</div></div><span class="badge info">LOCAL</span></div>
            <div class="card-body">
              <div class="data-list">
                <div class="data-row"><span class="k">当前项目</span><span class="v">${esc(store.track.name)} · ${esc(store.car.name)}</span></div>
                <div class="data-row"><span class="k">调教参数</span><span class="v">20 项 · 锁定 ${s.locked.length}</span></div>
                <div class="data-row"><span class="k">测试记录</span><span class="v">${s.testLog.length} 条</span></div>
                <div class="data-row"><span class="k">计划版本</span><span class="v">${s.live.planVersions.length} 个</span></div>
                <div class="data-row"><span class="k">决策日志</span><span class="v">${s.live.decisions.length} 条</span></div>
              </div>
              <div class="row" style="margin-top:12px">
                <button class="btn btn-sm" data-action="export" type="button">${icon('download')} 导出 JSON</button>
                <button class="btn btn-sm btn-ghost" data-action="copy" type="button">复制到剪贴板</button>
              </div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>模型校准</h2><div class="sub">实测圈速与车手画像影响置信度</div></div><span class="badge ${s.testLog.length ? 'good' : 'warn'}">${s.testLog.length ? '有样本' : '无样本'}</span></div>
            <div class="card-body">
              <div class="data-list">
                <div class="data-row"><span class="k">实测样本</span><span class="v">${s.testLog.length}</span></div>
                <div class="data-row"><span class="k">车手经验</span><span class="v">${s.driver.experience ?? 60}/100</span></div>
                <div class="data-row"><span class="k">保胎能力</span><span class="v">${s.driver.tyreManagement ?? 60}/100</span></div>
                <div class="data-row"><span class="k">基准来源</span><span class="v">F1Laps 社区 meta（${data.baselines.fetchedAt?.slice(0, 10) ?? '—'}）</span></div>
              </div>
              <div class="notice" style="margin-top:12px">${icon('info')} 模型是工程估算，不是游戏物理引擎。请用实测圈速与车手反馈校正；所有基准数据可在 JSON 中编辑。</div>
            </div>
          </div>
        </div>

        <div class="stack">
          <div class="card">
            <div class="card-head"><div><h2>连接设置</h2><div class="sub">UDP 端口 / 绑定地址 / 诊断</div></div><span class="badge ${live.mode === 'udp' ? 'good' : 'info'}">${live.mode === 'udp' ? 'LISTENING' : 'CONFIG'}</span></div>
            <div class="card-body stack-sm">
              <div class="form-grid" style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px">
                <div class="field"><label>UDP 端口</label><input class="input mono" id="udp-port" type="number" min="1" max="65535" step="1" value="${port}" /></div>
                <div class="field"><label>绑定地址</label><input class="input mono" id="udp-host" type="text" value="${host}" list="udp-host-list" /></div>
              </div>
              <datalist id="udp-host-list">
                <option value="0.0.0.0">0.0.0.0（本机 + 局域网）</option>
                <option value="127.0.0.1">127.0.0.1（仅本机）</option>
                ${lanIps.map((ip) => `<option value="${esc(ip.address ?? ip)}">${esc(ip.name ?? 'LAN')}</option>`).join('')}
              </datalist>
              <div class="row">
                <button class="btn btn-primary btn-sm" data-action="apply-udp" type="button">${icon('live')} 应用并重连</button>
                <button class="btn btn-sm" data-action="reset-udp" type="button">${icon('refresh')} 恢复默认</button>
                <button class="btn btn-sm" data-action="diagnose" type="button">${icon('target')} 检测连接</button>
              </div>
              <div class="data-list">
                <div class="data-row"><span class="k">${live.mode === 'udp' ? '当前监听' : '当前设置'}</span><span class="v">${currentHost}:${currentPort}</span></div>
                <div class="data-row"><span class="k">已收包</span><span class="v">${packets} · 最后 ${lastPacket}</span></div>
                <div class="data-row"><span class="k">LAN IP</span><span class="v">${lanIps.length ? lanIps.map((ip) => esc(ip.address ?? ip)).join(' / ') : '—'}</span></div>
              </div>
              <div class="notice" style="font-size:10.5px">${icon('info')} 游戏内 UDP 端口必须与这里完全一致。同一台电脑 IP 可填 <code class="code">127.0.0.1</code>；游戏在另一台设备时填本机 LAN IP，并把绑定地址设为 <code class="code">0.0.0.0</code>。</div>
              <div id="udp-diagnose"></div>
              <ol style="display:grid;gap:7px;padding-left:18px;font-size:11px;color:var(--muted);list-style:decimal;margin-top:4px">
                <li>F1 23 → 设置 → UDP 遥测</li>
                <li>UDP 遥测：开启</li>
                <li>IP 地址：同一台电脑填 <code class="code">127.0.0.1</code>；另一台设备填本机 LAN IP</li>
                <li>端口：<code class="code">${port}</code></li>
                <li>UDP 格式：<code class="code">2023</code></li>
                <li>发送频率：20–60 Hz</li>
                <li>广播模式：关闭</li>
              </ol>
              <div class="notice" style="font-size:10.5px">${icon('live')} 菜单、暂停、回放不会发送遥测；只有在赛道/练习/排位中才会收包。若端口被占用，关闭占用程序或换一个端口。</div>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>数据来源与免责声明</h2><div class="sub">非官方粉丝工具</div></div></div>
            <div class="card-body" style="font-size:11.5px;color:var(--muted);line-height:1.6">
              <p>调教参数范围与 23 条赛道的社区基准来自 <a href="https://www.f1laps.com/f1-23/setups/" target="_blank" rel="noreferrer">F1Laps F1 23 Setups</a>，于 ${esc(data.baselines.fetchedAt?.slice(0, 10) ?? '—')} 采集。</p>
              <p style="margin-top:8px">UDP 包结构参考 EA/Codemasters F1 23 官方规范。赛道需求、进站损失、天气概率为工程近似值，可编辑。</p>
              <p style="margin-top:8px">PitWall 与 EA、Codemasters、Formula 1 无关联；不包含官方 logo/图片。所有商标归其所有者。</p>
              <p style="margin-top:8px">模型输出是相对建议，不保证游戏内圈速；请在练习赛中验证。</p>
            </div>
          </div>

          <div class="card">
            <div class="card-head"><div><h2>快捷操作</h2><div class="sub">导出/清理/演示</div></div></div>
            <div class="card-body stack-sm">
              <button class="btn" data-action="export" type="button" style="justify-content:flex-start">${icon('download')} 导出当前项目 JSON</button>
              <button class="btn" data-action="copy" type="button" style="justify-content:flex-start">${icon('list')} 复制项目 JSON</button>
              <button class="btn btn-ghost" data-action="clear" type="button" style="justify-content:flex-start">${icon('x')} 清空本地项目</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const download = () => {
    const blob = new Blob([store.exportProject()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitwall-project-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('项目已导出。', 'good');
  };
  root.querySelectorAll('[data-action="export"]').forEach((b) => b.addEventListener('click', download));
  root.querySelectorAll('[data-action="copy"]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(store.exportProject());
      toast('项目 JSON 已复制。', 'good');
    } catch {
      toast('剪贴板不可用，请使用导出。', 'warn');
    }
  }));
  root.querySelectorAll('[data-action="clear"]').forEach((b) => b.addEventListener('click', () => {
    confirmDialog('清空本地项目？', '这会删除当前调教、计划、车手画像与测试记录，并刷新页面。', () => store.clearProject(), { confirmLabel: '清空', danger: true });
  }));
  root.querySelector('#import-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      store.importProject(text);
    } catch (err) {
      toast(`导入失败：${err.message}`, 'bad');
    } finally {
      e.target.value = '';
    }
  });

  const applyUdp = async () => {
    const nextPort = Number(root.querySelector('#udp-port')?.value);
    const nextHost = root.querySelector('#udp-host')?.value.trim() || '0.0.0.0';
    try {
      await store.applyUdpSettings({ udpPort: nextPort, udpHost: nextHost });
    } catch (err) {
      toast(`UDP 设置失败：${err.message}`, 'bad');
    }
  };
  root.querySelector('[data-action="apply-udp"]')?.addEventListener('click', applyUdp);
  root.querySelector('[data-action="reset-udp"]')?.addEventListener('click', async () => {
    const portInput = root.querySelector('#udp-port');
    const hostInput = root.querySelector('#udp-host');
    if (portInput) portInput.value = '20777';
    if (hostInput) hostInput.value = '0.0.0.0';
    await applyUdp();
  });
  root.querySelector('[data-action="diagnose"]')?.addEventListener('click', async () => {
    const box = root.querySelector('#udp-diagnose');
    if (!box) return;
    const diagPort = Number(root.querySelector('#udp-port')?.value) || port;
    const diagHost = root.querySelector('#udp-host')?.value.trim() || '0.0.0.0';
    box.innerHTML = '<div class="dim" style="font-size:10.5px">正在检测端口与游戏进程…</div>';
    try {
      const params = new URLSearchParams({ port: String(diagPort), host: diagHost });
      const res = await fetch(`/api/telemetry/diagnose?${params}`, { cache: 'no-store' });
      const diag = await res.json();
      if (!res.ok) throw new Error(diag.error ?? '检测失败');
      const owner = diag.portOwner
        ? `${esc(diag.portOwner.name ?? '未知进程')}（PID ${diag.portOwner.pid}）`
        : '无';
      const games = diag.gameProcesses?.length
        ? diag.gameProcesses.map((g) => `${esc(g.name)}（${g.pid}）`).join(' / ')
        : '未检测到';
      box.innerHTML = `
        <div class="notice ${diag.udp.bindable ? '' : 'warn'}" style="font-size:10.5px">
          ${icon('target')} <div>
            <strong>${diag.udp.host}:${diag.udp.port} ${diag.udp.self ? '正在监听' : diag.udp.bindable ? '可以监听' : `不可用（${esc(diag.udp.code ?? '未知错误')}）`}</strong>
            <div class="dim" style="margin-top:4px">占用进程：${owner} · 本机 F1 进程：${games}</div>
            <div class="dim">LAN IP：${(diag.lanIps ?? []).map((ip) => esc(ip.address ?? ip)).join(' / ') || '—'}</div>
            <div style="margin-top:5px">${(diag.suggestions ?? []).map((s) => `<div>· ${esc(s)}</div>`).join('')}</div>
          </div>
        </div>
      `;
    } catch (err) {
      box.innerHTML = `<div class="notice bad" style="font-size:10.5px">${icon('alert')} ${esc(err.message)}</div>`;
    }
  });

  return { destroy() {} };
}
