import { clamp, avg } from '../math.js';

export const DRY_ROLES = ['soft', 'medium', 'hard'];
export const WET_ROLES = ['inter', 'wet'];

export function compoundById(tyresData, id) {
  return tyresData?.compounds?.find((c) => c.id === id) ?? null;
}

export function weekendCompounds(track, tyresData) {
  const list = track?.compounds ?? ['C3', 'C4', 'C5'];
  const [hard, medium, soft] = list;
  const role = (r, id) => {
    const c = compoundById(tyresData, id);
    return c ? { ...c, role: r, weekendRole: r, color: roleColor(r) } : null;
  };
  return {
    hard: role('hard', hard),
    medium: role('medium', medium),
    soft: role('soft', soft),
  };
}

export function compoundForRole(track, tyresData, role) {
  if (role === 'inter' || role === 'wet') {
    const c = compoundById(tyresData, role);
    return c ? { ...c, role, weekendRole: role, color: roleColor(role) } : null;
  }
  return weekendCompounds(track, tyresData)[role] ?? null;
}

export function rolesForTrack(track, tyresData, { includeWet = false } = {}) {
  const out = DRY_ROLES.map((role) => {
    const compound = compoundForRole(track, tyresData, role);
    return { role, ...compound };
  });
  if (includeWet) {
    for (const role of WET_ROLES) {
      const compound = compoundById(tyresData, role);
      if (compound) out.push({ role, ...compound });
    }
  }
  return out;
}

export function roleLabel(role) {
  return { soft: '软胎', medium: '中性胎', hard: '硬胎', inter: '半雨胎', wet: '全雨胎' }[role] ?? role;
}

export function roleShort(role) {
  return { soft: 'S', medium: 'M', hard: 'H', inter: 'I', wet: 'W' }[role] ?? role;
}

export function roleColor(role) {
  return {
    soft: '#ff3b30', medium: '#ffd400', hard: '#f4f4f4', inter: '#38bdf8', wet: '#2563eb',
  }[role] ?? '#7c8b96';
}

export function roleForCompoundId(track, tyresData, id) {
  if (!id) return null;
  if (id === 'inter' || id === 'wet') return id;
  const list = track?.compounds ?? [];
  const index = list.indexOf(id);
  if (index === 0) return 'hard';
  if (index === 1) return 'medium';
  if (index === 2) return 'soft';
  // Fall back to the compound's intrinsic role if the track allocation is unknown.
  return compoundById(tyresData, id)?.role ?? null;
}

export function weekendRole(compound, track, tyresData) {
  if (!compound) return null;
  return roleForCompoundId(track, tyresData, compound.id) ?? compound.weekendRole ?? compound.role ?? null;
}

export function compoundForRoleLabel(track, tyresData, role) {
  const c = compoundForRole(track, tyresData, role);
  if (!c) return roleLabel(role);
  if (role === 'inter' || role === 'wet') return c.name;
  return `${roleLabel(role)} ${c.id}`;
}

export function degradationFactor({ track, car, driver, setupEval }) {
  const stress = ((track?.demands?.tyreStressFront ?? 60) + (track?.demands?.tyreStressRear ?? 60)) / 200;
  const carFactor = 1 + (86 - (car?.attributes?.tyreLife ?? 82)) / 120;
  const driverFactor =
    1 +
    (62 - (driver?.tyreManagement ?? 60)) / 240 +
    ((driver?.throttleAggression ?? 55) - 55) / 500 -
    ((driver?.smoothness ?? 60) - 60) / 400;
  const setupFactor = 1 + (78 - (setupEval?.metrics?.tyreLife ?? 78)) / 400;
  return clamp((0.78 + stress * 0.46) * carFactor * driverFactor * setupFactor, 0.55, 1.85);
}

export function fuelPerLap(track) {
  // F1 races are fuel-limited to roughly 95-105 kg. Deriving the per-lap burn
  // from the race distance keeps long circuits (Spa) and short ones (Monaco)
  // inside the real fuel tank range.
  const laps = track?.laps ?? 60;
  const base = 94 / laps;
  const speedFactor = 0.96 + ((track?.demands?.straightLine ?? 60) / 100) * 0.08;
  return clamp(base * speedFactor, 1.05, 2.2);
}

export function fuelEffectPerKg() {
  return 0.03;
}

export function weatherPenalty(compound, wetness) {
  const w = clamp(wetness ?? 0, 0, 1);
  if (!compound) return 0;
  if (compound.id === 'inter') {
    let p = Math.abs(w - 0.62) * 6.5;
    if (w < 0.25) p += (0.25 - w) * 12;
    return p;
  }
  if (compound.id === 'wet') {
    let p = Math.abs(w - 0.9) * 5.5;
    if (w < 0.45) p += (0.45 - w) * 10;
    return p;
  }
  // Dry compound on a wet track.
  return w > 0.04 ? (w - 0.04) * 19 : 0;
}

export function tyreWearAtAge(age, compound, factor = 1, push = 1) {
  if (!compound) return 0;
  const effective = age * (1 + (push - 1) * 0.8) * factor;
  return clamp((effective / (compound.cliff * 1.15)) * 100, 0, 100);
}

export function cliffRisk(age, compound, factor = 1) {
  if (!compound) return 0;
  const effectiveAge = age * factor;
  return clamp((effectiveAge - compound.cliff * 0.78) / (compound.cliff * 0.45), 0, 1);
}

export function stintTyreInfo(role, track, tyresData, age, factor = 1, push = 1) {
  const compound = compoundForRole(track, tyresData, role);
  return {
    role,
    compound,
    wear: tyreWearAtAge(age, compound, factor, push),
    cliffRisk: cliffRisk(age, compound, factor),
  };
}

export function averageWear(wearArray) {
  return avg(wearArray ?? []);
}
