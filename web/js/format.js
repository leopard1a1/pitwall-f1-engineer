export function fmtLap(seconds, digits = 3) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return m > 0 ? `${m}:${s.toFixed(digits).padStart(digits + 3, '0')}` : s.toFixed(digits);
}

export function fmtMs(ms, digits = 3) {
  if (!Number.isFinite(ms) || ms <= 0) return '—';
  return fmtLap(ms / 1000, digits);
}

export function fmtDelta(seconds, digits = 2) {
  if (!Number.isFinite(seconds)) return '—';
  return `${seconds >= 0 ? '+' : ''}${seconds.toFixed(digits)}`;
}

export function fmtNum(value, digits = 0) {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

export function fmtPct(value, digits = 0) {
  if (!Number.isFinite(value)) return '—';
  return `${value.toFixed(digits)}%`;
}

export function fmtTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

export function fmtClock(ts = Date.now()) {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
}

export function fmtShortTime(ts = Date.now()) {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function compoundColor(compound) {
  if (!compound) return '#7c8b96';
  if (typeof compound === 'string') {
    return { soft: '#ff3b30', medium: '#ffd400', hard: '#f4f4f4', inter: '#38bdf8', wet: '#2563eb' }[compound] ?? '#7c8b96';
  }
  return compound.color ?? '#7c8b96';
}

export function compoundTextColor(compound) {
  if (!compound) return '#111';
  if (typeof compound === 'string') return compound === 'hard' ? '#111' : '#111';
  return compound.text ?? '#111';
}

export function weatherGlyph(wetness = 0) {
  if (wetness > 0.7) return '⛈';
  if (wetness > 0.35) return '🌧';
  if (wetness > 0.1) return '🌦';
  if (wetness > 0) return '☁';
  return '☀';
}

export function weatherLabel(wetness = 0) {
  if (wetness > 0.7) return '暴雨';
  if (wetness > 0.35) return '小雨';
  if (wetness > 0.1) return '湿地';
  if (wetness > 0) return '多云';
  return '干地';
}

export function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

export function titleCase(s) {
  return String(s ?? '').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function safe(value, fallback = '—') {
  return value === null || value === undefined || Number.isNaN(value) ? fallback : value;
}
