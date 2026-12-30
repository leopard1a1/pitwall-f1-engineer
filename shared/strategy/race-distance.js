import { clamp } from '../math.js';

// F1 23 career race-distance presets. Future titles can override these in
// data/game-profiles.json without touching the planner or the UI.
export const DEFAULT_RACE_DISTANCES = [
  { id: 'full', label: '100%', percent: 1 },
  { id: 'half', label: '50%', percent: 0.5 },
  { id: 'quarter', label: '25%', percent: 0.25 },
  { id: 'five', label: '5 圈', laps: 5 },
];

// Shorter races compress more tyre wear into each lap. The default inverse
// rule is intentionally simple and editable: the real game multiplier can be
// calibrated from live telemetry or overridden in the race screen.
export const DEFAULT_RACE_WEAR = { mode: 'inverse', min: 1, max: 12 };

export const RACE_DISTANCE_LIMITS = { minLaps: 1, maxLaps: 200, maxWear: 20 };

export function raceDistancePresets(profile) {
  const list = profile?.raceDistances;
  if (!Array.isArray(list) || !list.length) return DEFAULT_RACE_DISTANCES;
  return list.filter((p) => p && p.id && (p.laps || p.percent));
}

export function normalizeRaceDistance(value, presets = DEFAULT_RACE_DISTANCES) {
  const list = Array.isArray(presets) && presets.length ? presets : DEFAULT_RACE_DISTANCES;
  const ids = new Set(list.map((p) => p.id));
  if (!value || typeof value !== 'object') return { mode: 'full', laps: null };

  let mode = typeof value.mode === 'string' ? value.mode : null;
  let laps = value.laps;
  if (mode && ids.has(mode)) {
    // A preset wins even if a stale custom lap value is attached.
    return { mode, laps: null };
  }

  const n = Number(laps);
  if (Number.isFinite(n) && n > 0) {
    return { mode: 'custom', laps: clamp(Math.round(n), RACE_DISTANCE_LIMITS.minLaps, RACE_DISTANCE_LIMITS.maxLaps) };
  }
  return { mode: 'full', laps: null };
}

export function resolveRaceLaps(track, raceDistance, presets = DEFAULT_RACE_DISTANCES) {
  const full = Math.max(1, Math.round(Number(track?.laps) || 50));
  const list = Array.isArray(presets) && presets.length ? presets : DEFAULT_RACE_DISTANCES;
  const rd = normalizeRaceDistance(raceDistance, list);
  if (rd.mode === 'custom') return clamp(rd.laps, RACE_DISTANCE_LIMITS.minLaps, RACE_DISTANCE_LIMITS.maxLaps);
  const preset = list.find((p) => p.id === rd.mode) ?? list[0];
  if (preset?.laps) {
    return clamp(Math.round(Number(preset.laps)), RACE_DISTANCE_LIMITS.minLaps, RACE_DISTANCE_LIMITS.maxLaps);
  }
  if (preset?.percent) {
    return clamp(
      Math.round(full * Number(preset.percent)),
      RACE_DISTANCE_LIMITS.minLaps,
      RACE_DISTANCE_LIMITS.maxLaps,
    );
  }
  return full;
}

export function raceDistancePercent(track, raceDistance, presets = DEFAULT_RACE_DISTANCES) {
  const full = Math.max(1, Math.round(Number(track?.laps) || 50));
  const laps = resolveRaceLaps(track, raceDistance, presets);
  return laps / full;
}

export function raceDistanceLabel(track, raceDistance, presets = DEFAULT_RACE_DISTANCES) {
  const list = Array.isArray(presets) && presets.length ? presets : DEFAULT_RACE_DISTANCES;
  const rd = normalizeRaceDistance(raceDistance, list);
  const laps = resolveRaceLaps(track, rd, list);
  if (rd.mode === 'custom') return `自定义 · ${laps} 圈`;
  const preset = list.find((p) => p.id === rd.mode) ?? list[0];
  const label = String(preset?.label ?? '100%');
  return label.includes('圈') ? label : `${label} · ${laps} 圈`;
}

// Map an observed session lap count back to the closest configured preset, so
// a game running 25% shows "25% · 14 圈" instead of an opaque custom value.
export function raceDistanceFromLaps(track, laps, presets = DEFAULT_RACE_DISTANCES) {
  const list = Array.isArray(presets) && presets.length ? presets : DEFAULT_RACE_DISTANCES;
  const target = Math.max(1, Math.round(Number(laps) || 0));
  for (const preset of list) {
    if (resolveRaceLaps(track, { mode: preset.id, laps: null }, list) === target) {
      return { mode: preset.id, laps: null };
    }
  }
  return {
    mode: 'custom',
    laps: clamp(target, RACE_DISTANCE_LIMITS.minLaps, RACE_DISTANCE_LIMITS.maxLaps),
  };
}

export function raceWearConfig(profile, tyresData) {
  return {
    ...DEFAULT_RACE_WEAR,
    ...(profile?.raceWear ?? {}),
    ...(tyresData?.raceWear ?? {}),
  };
}

// Shorter races increase per-lap tyre wear. Default: full race laps / race
// laps (5 laps at Bahrain ≈ 11.4×). The override is a manual calibration knob
// for when the game's own multiplier differs from the estimate.
export function raceWearScale(track, raceLaps, override = null, config = DEFAULT_RACE_WEAR) {
  const cfg = { ...DEFAULT_RACE_WEAR, ...(config ?? {}) };
  if (override !== null && override !== undefined && override !== '' && Number.isFinite(Number(override))) {
    return clamp(Number(override), 1, RACE_DISTANCE_LIMITS.maxWear);
  }
  if (cfg.mode === 'fixed' && Number.isFinite(Number(cfg.value))) {
    return clamp(Number(cfg.value), 1, RACE_DISTANCE_LIMITS.maxWear);
  }
  const full = Math.max(1, Number(track?.laps) || 50);
  const laps = Math.max(1, Number(raceLaps) || full);
  const raw = full / laps;
  const min = Math.max(1, Number(cfg.min) || 1);
  const max = Math.max(min, Number(cfg.max) || 12);
  return clamp(raw, min, max);
}

export function raceWearLabel(scale) {
  if (!Number.isFinite(scale) || scale <= 1.005) return '×1.0';
  return `×${scale.toFixed(2)}`;
}
