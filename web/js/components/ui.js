import { fmtDelta, fmtNum } from '../format.js';
import { icon } from '../icons.js';
import { getRange } from '/shared/setup/params.js';

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function el(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
}

export function toast(message, type = 'info') {
  const stack = document.getElementById('toast-stack');
  if (!stack) return;
  const node = document.createElement('div');
  node.className = `toast ${type}`;
  node.innerHTML = `<span class="toast-dot"></span><div>${esc(message)}</div><button class="toast-close" type="button" aria-label="关闭">×</button>`;
  stack.appendChild(node);
  const remove = () => node.remove();
  node.querySelector('.toast-close').addEventListener('click', remove);
  setTimeout(remove, type === 'bad' ? 6500 : 4200);
}

export function openModal({ title, body, actions = [], width = 560 }) {
  const root = document.getElementById('modal-root');
  if (!root) return null;
  const backdrop = el(`
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal" style="width:min(${width}px,100%)">
        <div class="modal-head"><h2>${esc(title)}</h2><button class="btn btn-ghost btn-icon" data-close type="button" aria-label="关闭">${icon('x')}</button></div>
        <div class="modal-body">${body}</div>
        <div class="modal-foot">${actions.map((a, i) => `<button class="btn ${a.primary ? 'btn-primary' : ''}" data-action="${i}" type="button">${esc(a.label)}</button>`).join('')}</div>
      </div>
    </div>
  `);
  root.appendChild(backdrop);
  const close = () => backdrop.remove();
  backdrop.querySelector('[data-close]').addEventListener('click', close);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) close();
  });
  actions.forEach((action, i) => {
    backdrop.querySelector(`[data-action="${i}"]`)?.addEventListener('click', () => {
      action.onClick?.(close);
      if (!action.keepOpen) close();
    });
  });
  return { close, root: backdrop };
}

export function confirmDialog(title, message, onConfirm, { confirmLabel = '确认', danger = false } = {}) {
  return openModal({
    title,
    body: `<p>${esc(message)}</p>`,
    actions: [
      { label: '取消' },
      { label: confirmLabel, primary: true, onClick: onConfirm },
    ],
  });
}

export function statCard({ label, value, unit = '', hint = '', tone = '', mono = true }) {
  return `
    <div class="stat ${tone}">
      <span class="label">${esc(label)}</span>
      <span class="value ${mono ? 'mono' : ''}">${esc(value)}${unit ? `<small>${esc(unit)}</small>` : ''}</span>
      ${hint ? `<span class="hint">${esc(hint)}</span>` : ''}
    </div>
  `;
}

export function meter({ label, value, max = 100, tone = '', text = null }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return `
    <div class="meter">
      <div class="meter-head"><span>${esc(label)}</span><strong>${esc(text ?? fmtNum(value, 0))}</strong></div>
      <div class="progress ${tone}"><span style="width:${pct.toFixed(1)}%"></span></div>
    </div>
  `;
}

export function tyreChip(compound, role = null) {
  if (!compound) return '<span class="tyre-chip"><span class="ring" style="color:#7c8b96"></span>未知</span>';
  const c = typeof compound === 'string' ? { role: compound, color: null, name: compound } : compound;
  const color = c.color ?? { soft: '#ff3b30', medium: '#ffd400', hard: '#f4f4f4', inter: '#38bdf8', wet: '#2563eb' }[c.role ?? role] ?? '#7c8b96';
  const label = c.name ?? c.id ?? role ?? '—';
  return `<span class="tyre-chip"><span class="tyre-dot" style="background:${color}"></span>${esc(label)}</span>`;
}

export function alertHtml(alert, { compact = false } = {}) {
  const severity = alert.severity ?? 'info';
  return `
    <div class="alert ${severity}">
      <span class="bar"></span>
      <div>
        <div class="alert-title">${icon(severity === 'critical' ? 'alert' : severity === 'success' ? 'check' : 'info')} ${esc(alert.title)}</div>
        <div class="alert-body">${esc(alert.body)}</div>
      </div>
      ${compact ? '' : `<div class="alert-actions">${alert.action ? `<span class="badge ${severity === 'critical' ? 'bad' : severity === 'success' ? 'good' : severity === 'warn' ? 'warn' : 'info'}">${esc(actionLabel(alert.action))}</span>` : ''}</div>`}
    </div>
  `;
}

function actionLabel(action) {
  return {
    box: '进站', manage: '保胎', wet: '换雨胎', fuel: '节油',
    inspect: '检查', undercut: '尝试', cover: '防守', prepare: '准备',
  }[action] ?? action;
}

export function sectionTitle(eyebrow, title, sub = '') {
  return `
    <div class="page-head">
      <div>
        <span class="eyebrow">${esc(eyebrow)}</span>
        <div class="page-title"><h1>${esc(title)}</h1></div>
        ${sub ? `<div class="page-sub">${esc(sub)}</div>` : ''}
      </div>
    </div>
  `;
}

export function emptyState(title, message, action = '') {
  return `<div class="empty"><strong>${esc(title)}</strong><p>${esc(message)}</p>${action}</div>`;
}

export function tabs(items, active) {
  return `<div class="tabs" role="tablist">${items.map((i) => `<button class="tab ${i.id === active ? 'active' : ''}" data-tab="${esc(i.id)}" role="tab" type="button">${esc(i.label)}</button>`).join('')}</div>`;
}

export function setupRowHtml({ param, value, recommendation, locked, currentValue }) {
  const range = param;
  const min = range.min ?? param.defaultRange?.[0] ?? 0;
  const max = range.max ?? param.defaultRange?.[1] ?? 100;
  const step = range.step ?? param.defaultRange?.[2] ?? 1;
  const precision = param.precision ?? 0;
  const pct = max === min ? 0 : ((value - min) / (max - min)) * 100;
  const recVal = Number.isFinite(recommendation) ? recommendation : null;
  const recMark = recVal !== null ? ((recVal - min) / (max - min)) * 100 : null;
  const delta = recVal !== null ? recVal - value : 0;
  return `
    <div class="setup-row ${locked ? 'locked' : ''}" data-param-row="${esc(param.id)}">
      <div class="param-name">
        ${esc(param.label)}
        <small>${esc(param.tech ?? '')}</small>
      </div>
      <div>
        <div class="slider-wrap">
          <input class="slider" type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-param="${esc(param.id)}" ${locked ? 'disabled' : ''} style="--fill:${pct.toFixed(1)}%" aria-label="${esc(param.label)}" />
        </div>
        <div class="slider-ticks"><span>${min.toFixed(precision)}</span><span>${max.toFixed(precision)}</span></div>
      </div>
      <div class="param-value">
        ${Number(value).toFixed(precision)}${param.unit ?? ''}
        ${recVal !== null ? `<span class="rec">推荐 ${recVal.toFixed(precision)}${param.unit ?? ''}</span>` : ''}
        ${recVal !== null && Math.abs(delta) > 1e-9 ? `<span class="delta">${fmtDelta(delta, precision)}</span>` : ''}
      </div>
      <button class="lock-btn ${locked ? 'on' : ''}" data-lock="${esc(param.id)}" type="button" title="${locked ? '解锁参数' : '锁定参数'}" aria-label="${locked ? '解锁' : '锁定'} ${esc(param.label)}">${icon(locked ? 'lock' : 'unlock')}</button>
    </div>
  `;
}

export function changeListHtml(changes, evaluation) {
  if (!changes?.length) return '<div class="notice">当前调教与推荐一致，无需改动。</div>';
  return `<div class="change-list">${changes.map((c) => `
    <div class="change-item">
      <div class="delta ${c.delta < 0 ? 'down' : ''}">${c.delta > 0 ? '+' : ''}${fmtNum(c.delta, c.precision ?? 0)}${esc(c.unit ?? '')}</div>
      <div class="reason"><strong>${esc(c.label)}</strong>${esc(c.reason ?? '')}</div>
    </div>
  `).join('')}</div>`;
}

export function makeSelect(options, value, attrs = '') {
  return `<select class="select" ${attrs}>${options.map((o) => `<option value="${esc(o.value)}" ${o.value === value ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`;
}
