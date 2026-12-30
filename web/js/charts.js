const FONT = '10px "Segoe UI", "Microsoft YaHei", sans-serif';
const MONO = '10px "Bahnschrift", "Consolas", monospace';

function prepare(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(10, rect.width);
  const h = Math.max(10, rect.height || 180);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

export function bindChart(canvas, draw) {
  if (!canvas) return () => {};
  let raf = 0;
  const render = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => draw(canvas));
  };
  const ro = new ResizeObserver(render);
  ro.observe(canvas);
  render();
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
  };
}

export function drawRadar(canvas, items, { color = '#24d17e', fill = 'rgba(36, 209, 126, 0.14)' } = {}) {
  const { ctx, w, h } = prepare(canvas);
  const cx = w / 2;
  const cy = h / 2 + 2;
  const radius = Math.min(w, h) * 0.34;
  const n = items.length;
  if (!n) return;
  const angle = (i) => -Math.PI / 2 + (i * Math.PI * 2) / n;

  ctx.lineWidth = 1;
  for (let ring = 1; ring <= 4; ring++) {
    const r = (radius * ring) / 4;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = angle(i % n);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = ring === 4 ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.055)';
    ctx.stroke();
  }
  for (let i = 0; i < n; i++) {
    const a = angle(i);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.strokeStyle = 'rgba(255,255,255,0.05)';
    ctx.stroke();
  }

  ctx.beginPath();
  items.forEach((item, i) => {
    const a = angle(i);
    const r = radius * Math.max(0.02, Math.min(1, (item.value ?? 0) / 100));
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  items.forEach((item, i) => {
    const a = angle(i);
    const r = radius * Math.max(0.02, Math.min(1, (item.value ?? 0) / 100));
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    ctx.beginPath();
    ctx.arc(x, y, 2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    const lx = cx + Math.cos(a) * (radius + 17);
    const ly = cy + Math.sin(a) * (radius + 17);
    ctx.font = FONT;
    ctx.fillStyle = 'rgba(195, 206, 214, 0.8)';
    ctx.textAlign = Math.abs(Math.cos(a)) < 0.2 ? 'center' : Math.cos(a) > 0 ? 'left' : 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(item.label, lx, ly);
    ctx.font = MONO;
    ctx.fillStyle = 'rgba(129, 145, 157, 0.75)';
    ctx.fillText(String(Math.round(item.value ?? 0)), lx, ly + 11);
  });
}

export function drawLineChart(canvas, series, {
  xMax = null, yMin = 0, yMax = null, grid = 4, yFormat = (v) => v.toFixed(0),
  xLabels = null, smooth = true,
} = {}) {
  const { ctx, w, h } = prepare(canvas);
  const pad = { l: 38, r: 10, t: 10, b: 20 };
  const cw = w - pad.l - pad.r;
  const ch = h - pad.t - pad.b;
  const all = series.flatMap((s) => s.values.filter((v) => Number.isFinite(v)));
  if (!all.length) return;
  const lo = Number.isFinite(yMin) ? yMin : Math.min(...all) * 0.96;
  const hi = Number.isFinite(yMax) ? yMax : Math.max(...all) * 1.04;
  const xCount = Math.max(...series.map((s) => s.values.length), 1);
  const xLimit = xMax ?? xCount - 1;
  const x = (i) => pad.l + (xLimit <= 0 ? 0 : (i / xLimit) * cw);
  const y = (v) => pad.t + ch - ((v - lo) / (hi - lo || 1)) * ch;

  ctx.font = FONT;
  for (let g = 0; g <= grid; g++) {
    const ty = pad.t + (ch * g) / grid;
    const value = hi - ((hi - lo) * g) / grid;
    ctx.beginPath();
    ctx.moveTo(pad.l, ty);
    ctx.lineTo(w - pad.r, ty);
    ctx.strokeStyle = 'rgba(255,255,255,0.055)';
    ctx.stroke();
    ctx.fillStyle = 'rgba(129,145,157,0.7)';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(yFormat(value), pad.l - 7, ty);
  }

  if (xLabels?.length) {
    ctx.fillStyle = 'rgba(95,112,125,0.85)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const step = Math.max(1, Math.floor(xLabels.length / 6));
    xLabels.forEach((label, i) => {
      if (i % step !== 0 && i !== xLabels.length - 1) return;
      ctx.fillText(label, x(i), h - pad.b + 5);
    });
  }

  for (const s of series) {
    if (!s.values.length) continue;
    ctx.beginPath();
    s.values.forEach((v, i) => {
      const px = x(i);
      const py = y(v);
      if (i === 0) ctx.moveTo(px, py);
      else if (smooth && i > 0) {
        const prevX = x(i - 1);
        const prevY = y(s.values[i - 1]);
        const mid = (prevX + px) / 2;
        ctx.bezierCurveTo(mid, prevY, mid, py, px, py);
      } else ctx.lineTo(px, py);
    });
    if (s.fill) {
      ctx.lineTo(x(s.values.length - 1), pad.t + ch);
      ctx.lineTo(x(0), pad.t + ch);
      ctx.closePath();
      ctx.fillStyle = s.fill;
      ctx.fill();
    }
    ctx.beginPath();
    s.values.forEach((v, i) => {
      const px = x(i);
      const py = y(v);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.strokeStyle = s.color ?? '#e10600';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }
}

export function drawHistogram(canvas, values, { p10 = null, p50 = null, p90 = null, color = '#e10600' } = {}) {
  const { ctx, w, h } = prepare(canvas);
  const pad = { l: 8, r: 8, t: 8, b: 14 };
  const cw = w - pad.l - pad.r;
  const ch = h - pad.t - pad.b;
  if (!values.length) return;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const bins = 22;
  const counts = new Array(bins).fill(0);
  const span = max - min || 1;
  for (const v of values) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor(((v - min) / span) * bins)));
    counts[idx] += 1;
  }
  const maxCount = Math.max(...counts, 1);
  const bw = cw / bins;
  counts.forEach((c, i) => {
    const bh = (c / maxCount) * ch;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(225, 6, 0, 0.55)' : 'rgba(225, 6, 0, 0.8)';
    ctx.fillRect(pad.l + i * bw + 0.5, pad.t + ch - bh, Math.max(1, bw - 1), bh);
  });
  const mark = (value, label, col) => {
    if (!Number.isFinite(value)) return;
    const px = pad.l + ((value - min) / span) * cw;
    ctx.beginPath();
    ctx.moveTo(px, pad.t);
    ctx.lineTo(px, pad.t + ch);
    ctx.strokeStyle = col;
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = FONT;
    ctx.fillStyle = col;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText(label, px, pad.t + 1);
  };
  mark(p10, 'P10', 'rgba(45, 212, 232, 0.75)');
  mark(p50, 'P50', 'rgba(245, 165, 36, 0.9)');
  mark(p90, 'P90', 'rgba(255, 255, 255, 0.55)');
}

export function drawTrace(canvas, series, { yMax = 340, yMin = 0 } = {}) {
  drawLineChart(canvas, series, { yMin, yMax, grid: 3, yFormat: (v) => String(Math.round(v)) });
}
