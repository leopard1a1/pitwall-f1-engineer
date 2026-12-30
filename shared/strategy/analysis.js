import { clamp, avg } from '../math.js';
import {
  compoundForRole, fuelPerLap, tyreWearAtAge,
} from './tyres.js';

const MAX_SAMPLES = 24;
const WEAR_RATE_MIN = 0;
const WEAR_RATE_MAX = 10;
const FUEL_RATE_MIN = 0.2;
const FUEL_RATE_MAX = 5;

function toNumber(value, fallback = null) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeWearArray(value) {
  if (!Array.isArray(value)) return null;
  const out = value.slice(0, 4).map((v) => clamp(toNumber(v, 0), 0, 100));
  while (out.length < 4) out.push(out[out.length - 1] ?? 0);
  return out;
}

function slope(points) {
  if (!points || points.length < 2) return null;
  const meanX = avg(points.map((p) => p[0]));
  const meanY = avg(points.map((p) => p[1]));
  let numerator = 0;
  let denominator = 0;
  for (const [x, y] of points) {
    numerator += (x - meanX) * (y - meanY);
    denominator += (x - meanX) ** 2;
  }
  if (denominator <= 1e-9) return null;
  return numerator / denominator;
}

function compoundRole(snapshot) {
  return snapshot?.tyres?.weekendRole
    ?? snapshot?.tyres?.compound?.weekendRole
    ?? snapshot?.tyres?.compound?.role
    ?? null;
}

function extractSample(snapshot) {
  const lap = toNumber(snapshot?.player?.lap);
  const totalLaps = toNumber(snapshot?.session?.totalLaps);
  if (!Number.isFinite(lap) || !Number.isFinite(totalLaps) || totalLaps <= 0) return null;
  const wear = normalizeWearArray(snapshot?.tyres?.wear);
  const wearAvg = toNumber(snapshot?.tyres?.wearAvg, null);
  const age = toNumber(snapshot?.tyres?.ageLaps, null);
  const fuel = toNumber(snapshot?.car?.fuel, null);
  const compound = compoundRole(snapshot);
  return {
    lap,
    totalLaps,
    ts: Date.now(),
    compound,
    compoundId: snapshot?.tyres?.compound?.id ?? null,
    age,
    wear,
    wearAvg: wearAvg ?? (wear ? avg(wear) : null),
    fuel,
    fuelCapacity: toNumber(snapshot?.car?.fuelCapacity, null),
    fuelRemainingLaps: toNumber(snapshot?.car?.fuelRemainingLaps, null),
    fuelMix: toNumber(snapshot?.car?.fuelMix, null),
    lastLapMs: toNumber(snapshot?.player?.lastLapMs, null),
    lapDistance: toNumber(snapshot?.player?.lapDistance, null),
    trackLength: toNumber(snapshot?.session?.trackLength, null),
    sc: Boolean(snapshot?.session?.sc),
    wetness: toNumber(snapshot?.session?.wetness, 0),
  };
}

function statusFromWear(wear, lapsToCliff) {
  if (wear >= 88 || (lapsToCliff !== null && lapsToCliff <= 1)) return 'critical';
  if (wear >= 70 || (lapsToCliff !== null && lapsToCliff <= 3)) return 'warn';
  return 'ok';
}

function statusFromFuel(margin, lapsOfFuel, remaining) {
  if (margin !== null && margin < -0.5) return 'critical';
  if (lapsOfFuel !== null && remaining > 0 && lapsOfFuel < remaining - 0.5) return 'critical';
  if (margin !== null && margin < 2) return 'warn';
  return 'ok';
}

/**
 * Collects per-lap tyre/fuel samples from UDP snapshots and turns them into
 * actionable rates. Also supports a manual snapshot when no telemetry exists.
 */
export class RaceAnalyzer {
  constructor({
    track = null, tyresData = null, raceLaps = null, raceWearScale = 1,
    degFactor = 1, modelFuelPerLap = null,
  } = {}) {
    this.track = track;
    this.tyresData = tyresData;
    this.raceLaps = raceLaps;
    this.raceWearScale = raceWearScale;
    this.degFactor = degFactor;
    this.modelFuelPerLap = modelFuelPerLap;
    this.samples = [];
    this.current = null;
    this.stintId = 1;
    this.mode = 'auto';
    this.manual = null;
    this.last = null;
    this.updatedAt = 0;
  }

  setContext({
    track = this.track, tyresData = this.tyresData, raceLaps = this.raceLaps,
    raceWearScale = this.raceWearScale, degFactor = this.degFactor,
    modelFuelPerLap = this.modelFuelPerLap,
  } = {}) {
    this.track = track;
    this.tyresData = tyresData;
    this.raceLaps = raceLaps;
    this.raceWearScale = raceWearScale;
    this.degFactor = degFactor;
    this.modelFuelPerLap = modelFuelPerLap;
  }

  reset() {
    this.samples = [];
    this.current = null;
    this.stintId = 1;
    this.manual = null;
    this.mode = 'auto';
    this.last = null;
    this.updatedAt = 0;
  }

  compoundFor(role) {
    return compoundForRole(this.track, this.tyresData, role);
  }

  modelFuelRate() {
    if (Number.isFinite(Number(this.modelFuelPerLap)) && Number(this.modelFuelPerLap) > 0) {
      return Number(this.modelFuelPerLap);
    }
    return fuelPerLap(this.track);
  }

  modelWearRate(compound) {
    if (!compound) return 0.8;
    const factor = Math.max(0.2, Number(this.degFactor) || 1) * Math.max(1, Number(this.raceWearScale) || 1);
    return Math.max(0.05, tyreWearAtAge(1, compound, factor));
  }

  ingest(snapshot) {
    const sample = extractSample(snapshot);
    if (!sample) return this.last;
    if (this.current && sample.lap === this.current.lap) {
      Object.assign(this.current, sample);
    } else if (!this.current || sample.lap > this.current.lap) {
      const prev = this.current;
      let stintId = this.stintId || 1;
      if (prev && (prev.compound !== sample.compound || (sample.age !== null && prev.age !== null && sample.age <= prev.age))) {
        stintId += 1;
      }
      sample.stint = stintId;
      this.stintId = stintId;
      this.current = sample;
      this.samples.push(sample);
      if (this.samples.length > MAX_SAMPLES) this.samples.splice(0, this.samples.length - MAX_SAMPLES);
    } else {
      return this.last;
    }
    this.updatedAt = Date.now();
    this.last = this.compute('auto');
    return this.last;
  }

  setManual(manual) {
    this.manual = manual && typeof manual === 'object' ? { ...manual } : null;
    this.mode = this.manual ? 'manual' : 'auto';
    this.updatedAt = Date.now();
    this.last = this.manual
      ? this.analyzeManual(this.manual)
      : this.compute('model');
    return this.last;
  }

  compute(sourceHint = 'auto') {
    const current = this.current;
    if (!current) {
      return {
        source: 'model',
        confidence: 0,
        samples: 0,
        raceLaps: this.raceLaps,
        remainingLaps: null,
        raceWearScale: this.raceWearScale,
        tyres: null,
        fuel: null,
        updatedAt: this.updatedAt || Date.now(),
      };
    }

    const compound = this.compoundFor(current.compound);
    const stintSamples = this.samples.filter((s) => s.stint === current.stint && s.wearAvg !== null);
    const fuelSamples = this.samples.filter((s) => s.fuel !== null);
    const lap = current.lap;
    const totalLaps = current.totalLaps || this.raceLaps || 0;
    const remaining = Math.max(0, totalLaps - lap);

    const wearRates = [0, 1, 2, 3].map((i) => {
      const points = stintSamples
        .filter((s) => s.wear && s.age !== null)
        .map((s) => [s.age, s.wear[i]]);
      const fit = slope(points);
      if (fit !== null && fit > 0) return clamp(fit, WEAR_RATE_MIN, WEAR_RATE_MAX);
      const latest = current.wear?.[i];
      const age = current.age;
      if (latest !== null && age !== null && age > 0) {
        return clamp(latest / age, WEAR_RATE_MIN, WEAR_RATE_MAX);
      }
      return clamp(this.modelWearRate(compound), WEAR_RATE_MIN, WEAR_RATE_MAX);
    });
    const modelWearPerLap = this.modelWearRate(compound);
    const wearPerLap = clamp(avg(wearRates.filter((v) => Number.isFinite(v))), WEAR_RATE_MIN, WEAR_RATE_MAX);
    const usingTelemetryWear = stintSamples.length >= 2 &&
      stintSamples.some((s) => s.wear && s.age !== null);

    const fuelPoints = fuelSamples
      .filter((s) => s.lap !== null)
      .map((s) => [s.lap, s.fuel]);
    const fuelFit = slope(fuelPoints);
    let burnPerLap = fuelFit !== null && fuelFit < 0
      ? clamp(-fuelFit, FUEL_RATE_MIN, FUEL_RATE_MAX)
      : this.modelFuelRate();
    if (!Number.isFinite(burnPerLap) || burnPerLap <= 0) burnPerLap = this.modelFuelRate();
    const usingTelemetryFuel = fuelSamples.length >= 2 && fuelFit !== null && fuelFit < 0;

    const wear = current.wear ?? [0, 0, 0, 0];
    const wearAvg = current.wearAvg ?? avg(wear);
    const age = current.age ?? 0;
    const fuel = current.fuel ?? 0;
    const effectiveAge = age * Math.max(1, this.raceWearScale || 1);
    const cliff = compound?.cliff ?? null;
    const ageToCliff = cliff !== null && this.raceWearScale > 0
      ? Math.max(0, (cliff - effectiveAge) / this.raceWearScale)
      : null;
    const wearTo100 = wearPerLap > 0 ? Math.max(0, (100 - wearAvg) / wearPerLap) : null;
    const lapsToCliff = ageToCliff !== null && wearTo100 !== null
      ? Math.min(ageToCliff, wearTo100)
      : (ageToCliff ?? wearTo100);
    const projectedWearEnd = clamp(wearAvg + wearPerLap * remaining, 0, 100);
    const fuelToFinish = burnPerLap * remaining;
    const margin = fuel - fuelToFinish;
    const savingPerLap = margin < 0 && remaining > 0 ? -margin / remaining : 0;
    const lapsOfFuel = burnPerLap > 0 ? fuel / burnPerLap : null;

    let source = sourceHint;
    if (sourceHint === 'manual') source = 'manual';
    else if (usingTelemetryWear || usingTelemetryFuel) source = 'telemetry';
    else source = 'model';

    const sampleCount = Math.max(
      usingTelemetryWear ? stintSamples.length : 0,
      usingTelemetryFuel ? fuelSamples.length : 0,
    );
    const confidence = source === 'manual'
      ? (Number.isFinite(Number(this.manual?.wearPerLap)) || Number.isFinite(Number(this.manual?.fuelPerLap)) ? 0.7 : 0.5)
      : source === 'telemetry'
        ? clamp(sampleCount / 5, 0, 1)
        : 0;

    const tyres = {
      compound: current.compound,
      compoundId: current.compoundId,
      compoundName: compound?.name ?? current.compound,
      age,
      wear,
      wearAvg,
      wearPerLap,
      wearPerLapByWheel: wearRates,
      modelWearPerLap,
      effectiveAge,
      cliff,
      lapsToCliff,
      projectedWearEnd,
      status: statusFromWear(wearAvg, lapsToCliff),
      source: usingTelemetryWear ? 'telemetry' : source === 'manual' ? 'manual' : 'model',
    };
    const fuelInfo = {
      current: fuel,
      capacity: current.fuelCapacity,
      burnPerLap,
      modelBurnPerLap: this.modelFuelRate(),
      lapsOfFuel,
      fuelToFinish,
      margin,
      savingPerLap,
      gameLapsRemaining: current.fuelRemainingLaps,
      fuelMix: current.fuelMix,
      status: statusFromFuel(margin, lapsOfFuel, remaining),
      source: usingTelemetryFuel ? 'telemetry' : source === 'manual' ? 'manual' : 'model',
    };

    return {
      source,
      confidence,
      samples: sampleCount,
      lap,
      totalLaps,
      remainingLaps: remaining,
      raceLaps: this.raceLaps,
      raceWearScale: this.raceWearScale,
      tyres,
      fuel: fuelInfo,
      updatedAt: this.updatedAt || Date.now(),
    };
  }

  analyzeManual(manual) {
    const m = manual && typeof manual === 'object' ? manual : {};
    const lap = clamp(toNumber(m.lap, 1), 1, 200);
    const totalLaps = clamp(toNumber(m.totalLaps, this.raceLaps ?? lap), 1, 200);
    const remaining = Math.max(0, totalLaps - lap);
    const age = Math.max(0, toNumber(m.tyreAge, 0));
    const wear = clamp(toNumber(m.tyreWear, 0), 0, 100);
    const fuel = Math.max(0, toNumber(m.fuel, 0));
    const compound = this.compoundFor(m.compound);
    const providedWearRate = toNumber(m.wearPerLap, null);
    const providedFuelRate = toNumber(m.fuelPerLap, null);
    const wearPerLap = providedWearRate !== null
      ? clamp(providedWearRate, WEAR_RATE_MIN, WEAR_RATE_MAX)
      : (age > 0
        ? clamp(wear / age, WEAR_RATE_MIN, WEAR_RATE_MAX)
        : clamp(this.modelWearRate(compound), WEAR_RATE_MIN, WEAR_RATE_MAX));
    const burnPerLap = providedFuelRate !== null
      ? clamp(providedFuelRate, FUEL_RATE_MIN, FUEL_RATE_MAX)
      : this.modelFuelRate();
    const effectiveAge = age * Math.max(1, this.raceWearScale || 1);
    const cliff = compound?.cliff ?? null;
    const ageToCliff = cliff !== null
      ? Math.max(0, (cliff - effectiveAge) / Math.max(1, this.raceWearScale || 1))
      : null;
    const wearTo100 = wearPerLap > 0 ? Math.max(0, (100 - wear) / wearPerLap) : null;
    const lapsToCliff = ageToCliff !== null && wearTo100 !== null
      ? Math.min(ageToCliff, wearTo100)
      : (ageToCliff ?? wearTo100);
    const fuelToFinish = burnPerLap * remaining;
    const margin = fuel - fuelToFinish;
    const savingPerLap = margin < 0 && remaining > 0 ? -margin / remaining : 0;
    const lapsOfFuel = burnPerLap > 0 ? fuel / burnPerLap : null;
    const wearArr = [wear, wear, wear, wear];

    return {
      source: 'manual',
      confidence: providedWearRate !== null || providedFuelRate !== null ? 0.7 : 0.5,
      samples: 0,
      lap,
      totalLaps,
      remainingLaps: remaining,
      raceLaps: this.raceLaps,
      raceWearScale: this.raceWearScale,
      tyres: {
        compound: m.compound ?? null,
        compoundId: null,
        compoundName: compound?.name ?? m.compound ?? null,
        age,
        wear: wearArr,
        wearAvg: wear,
        wearPerLap,
        wearPerLapByWheel: [wearPerLap, wearPerLap, wearPerLap, wearPerLap],
        modelWearPerLap: this.modelWearRate(compound),
        effectiveAge,
        cliff,
        lapsToCliff,
        projectedWearEnd: clamp(wear + wearPerLap * remaining, 0, 100),
        status: statusFromWear(wear, lapsToCliff),
        source: 'manual',
      },
      fuel: {
        current: fuel,
        capacity: null,
        burnPerLap,
        modelBurnPerLap: this.modelFuelRate(),
        lapsOfFuel,
        fuelToFinish,
        margin,
        savingPerLap,
        gameLapsRemaining: null,
        fuelMix: null,
        status: statusFromFuel(margin, lapsOfFuel, remaining),
        source: 'manual',
      },
      updatedAt: Date.now(),
    };
  }
}
