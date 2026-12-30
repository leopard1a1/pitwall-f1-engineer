const ICONS = {
  overview: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"/>',
  setup: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
  track: '<path d="M5 21V5a2 2 0 0 1 2-2h1l4 16h2l4-16h1a2 2 0 0 1 2 2v16"/>',
  plan: '<path d="M4 5h16v16H4zM8 3v4M16 3v4M4 10h16"/><path d="M8 14h3M13 14h3M8 17h3"/>',
  live: '<path d="M3 12h4l2 7 4-14 2 7h6"/>',
  data: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v7c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12v7c0 1.7 3.6 3 8 3s8-1.3 8-3v-7"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 7.5-2"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  upload: '<path d="M12 21V9M7 14l5-5 5 5M4 3h16"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 9v5M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  check: '<path d="M4 12l5 5L20 6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  tyre: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3"/>',
  wing: '<path d="M3 15l17-5-1.5 4.5L4 17zM6 9h12M8 6h8"/>',
  geometry: '<path d="M4 19h16L12 5z"/><path d="M8 19l4-7 4 7"/>',
  spring: '<path d="M7 3v3l-3 2 3 2-3 2 3 2-3 2 3 2v3M17 3v18"/>',
  weather: '<path d="M7 17a4 4 0 1 1 .8-7.9A5 5 0 0 1 17.5 11 3 3 0 0 1 17 17z"/>',
  flag: '<path d="M5 21V4M5 4h10l-1 4 1 4H5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  fuel: '<path d="M6 21V4h8v17M6 12h8M14 8l4 4v7a2 2 0 0 0 2 2h1V9l-3-3"/>',
  speed: '<path d="M4 17a9 9 0 1 1 16 0"/><path d="M12 13l4-4"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r="1"/>',
  brake: '<circle cx="12" cy="12" r="8"/><path d="M12 4v8h8"/>',
  gear: '<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19"/>',
  battery: '<rect x="4" y="7" width="16" height="10" rx="2"/><path d="M20 10h2v4h-2M7 10v4M11 10v4"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  eye: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z"/><circle cx="12" cy="12" r="2.5"/>',
};

export function icon(name, className = '') {
  const body = ICONS[name] ?? ICONS.info;
  return `<svg class="icon ${className}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

export function brandMark() {
  return `<span class="brand-mark-red"></span>`;
}
