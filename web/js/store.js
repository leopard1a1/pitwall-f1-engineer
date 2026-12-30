import { STORAGE_KEYS, SCHEMA_VERSION, DEFAULT_DRIVER } from '/shared/constants.js';
import { clamp, deepClone } from '/shared/math.js';
import {
  getProfile, getRange, setupFromBaseline, clampParam, SETUP_PARAMS,
} from '/shared/setup/params.js';
import { evaluateSetup } from '/shared/setup/model.js';
import { optimizeSetup } from '/shared/setup/optimizer.js';
import { buildRacePlans } from '/shared/strategy/planner.js';
import { replanRace } from '/shared/strategy/replan.js';
import { buildWeekendPlan } from '/shared/strategy/weekend.js';
import { degradationFactor, fuelPerLap, roleLabel } from '/shared/strategy/tyres.js';
import {
  raceDistancePresets, normalizeRaceDistance, resolveRaceLaps, raceDistancePercent,
  raceDistanceLabel, raceDistanceFromLaps, raceWearScale as computeRaceWearScale,
  raceWearConfig as getRaceWearConfig,
} from '/shared/strategy/race-distance.js';
import { RaceAnalyzer } from '/shared/strategy/analysis.js';

const SESSION_LABELS = {
  practice: '练习', qualifying: '排位', race: '正赛', sprint: '冲刺', timeTrial: '计时',
};

function loadStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function storeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function defaultConditions(track) {
  return {
    wetness: 0,
    rain: track?.rainChance ?? 0,
    trackTemp: track?.temp ?? 26,
    airTemp: (track?.temp ?? 26) - 5,
    sessionType: 'race',
    fuel: 60,
    fuelAuto: true,
    grip: 1,
  };
}

export class Store {
  constructor() {
    this.state = {
      ready: false,
      error: null,
      data: null,
      profileId: 'f1-23',
      trackId: 'bahrain',
      carId: 'redbull',
      driver: { ...DEFAULT_DRIVER },
      conditions: {},
      setup: {},
      carOverrides: {},
      objective: 'race',
      locked: [],
      recommendation: null,
      raceDistance: { mode: 'full', laps: null },
      raceWearOverride: null,
      raceDistanceLocked: false,
      planInputs: {
        startCompound: 'medium', fuelStart: null, risk: 0.5, mandatoryStop: true,
        sprint: false, useObservedRates: false,
      },
      planDirty: false,
      planResult: null,
      weekendPlan: null,
      activePlan: null,
      testLog: [],
      settings: {
        demoLapMs: 2800, showAdvanced: false, udpPort: null, udpHost: null,
        autoSyncRaceLength: true, analysisMode: 'auto',
      },
      live: {
        mode: 'off',
        connected: false,
        port: 20777,
        host: '0.0.0.0',
        lanIps: [],
        packets: 0,
        lastPacketAt: null,
        snapshot: null,
        events: [],
        replan: null,
        decisions: [],
        planVersions: [],
        analysis: null,
        analysisMode: 'auto',
        pendingRaceLaps: null,
        sessionKey: null,
        manual: {
          lap: 1, totalLaps: 57, compound: 'medium', tyreAge: 1, tyreWear: 5,
          fuel: 80, gapAhead: 5, gapBehind: 3, wetness: 0, sc: false, damage: 0, position: 5,
          wearPerLap: null, fuelPerLap: null,
        },
        error: null,
        autoReplan: true,
        awaiting: false,
      },
    };
    this.revision = 0;
    this.listeners = new Set();
    this.liveListeners = new Set();
    this.liveSource = null;
    this.liveReplanTimer = null;
    this.toastHandler = null;
    this.analyzer = null;
    this._degFactorCache = null;
  }

  async init() {
    try {
      const res = await fetch('/api/data', { cache: 'no-store' });
      if (!res.ok) throw new Error(`数据加载失败 (${res.status})`);
      const data = await res.json();
      this.state.data = data;
      const project = loadStored(STORAGE_KEYS.project, {});
      const driver = loadStored(STORAGE_KEYS.driver, null);
      const settings = loadStored(STORAGE_KEYS.settings, null);
      const tests = loadStored(STORAGE_KEYS.testLog, []);
      if (settings) this.state.settings = { ...this.state.settings, ...settings };
      if (driver && typeof driver === 'object') {
        this.state.driver = { ...DEFAULT_DRIVER, ...driver };
      }
      const activeProfile = getProfile(data.profiles, project.profileId) ?? getProfile(data.profiles, data.profiles.defaultProfile);
      const track = data.tracks.find((t) => t.id === project.trackId) ?? data.tracks[0];
      const car = data.cars.find((c) => c.id === project.carId) ?? data.cars[0];
      this.state.profileId = activeProfile.id;
      this.state.trackId = track.id;
      this.state.carId = car.id;
      this.state.raceDistance = normalizeRaceDistance(project.raceDistance, raceDistancePresets(activeProfile));
      this.state.raceWearOverride = project.raceWearOverride === null || project.raceWearOverride === undefined
        ? null
        : clamp(Number(project.raceWearOverride), 1, 20);
      this.state.raceDistanceLocked = Boolean(project.raceDistanceLocked);
      this.state.conditions = { ...defaultConditions(track), ...(project.conditions ?? {}) };
      if (project.conditions?.fuel !== undefined && project.conditions?.fuelAuto === undefined) {
        this.state.conditions.fuelAuto = false;
      }
      this.state.objective = project.objective ?? 'race';
      this.state.locked = Array.isArray(project.locked) ? project.locked : [];
      this.state.planInputs = { ...this.state.planInputs, ...(project.planInputs ?? {}) };
      this.state.carOverrides = project.carOverrides && typeof project.carOverrides === 'object' ? project.carOverrides : {};
      this.state.activePlan = project.activePlan ?? null;
      this.state.testLog = Array.isArray(tests) ? tests : [];
      this.state.live.port = this.state.settings.udpPort ?? activeProfile.udpPort ?? 20777;
      this.state.live.host = this.state.settings.udpHost ?? '0.0.0.0';
      this.state.live.analysisMode = this.state.settings.analysisMode === 'manual' ? 'manual' : 'auto';
      const baseline = data.baselines.tracks[track.id]?.dry ?? {};
      const fallbackSetup = setupFromBaseline(activeProfile, baseline);
      if (project.setup && typeof project.setup === 'object') {
        this.state.setup = {};
        for (const p of SETUP_PARAMS) {
          this.state.setup[p.id] = clampParam(activeProfile, p.id, project.setup[p.id] ?? fallbackSetup[p.id]);
        }
      } else {
        this.state.setup = fallbackSetup;
      }
      this.state.live.manual.totalLaps = this.totalLaps;
      this.state.live.manual.lap = 1;
      if (this.state.conditions.fuelAuto !== false && this.state.conditions.sessionType === 'race') {
        this.state.conditions = { ...this.state.conditions, fuel: this.suggestedRaceFuel };
      }
      this.state.ready = true;
      this.resetAnalyzer();
      this.state.live.analysis = this.analyzer?.compute() ?? null;
      this.emit();
      await this.refreshTelemetryStatus();
      return this.state;
    } catch (err) {
      this.state.error = err.message;
      this.state.ready = false;
      this.emit();
      throw err;
    }
  }

  get() { return this.state; }
  get data() { return this.state.data; }
  get profile() { return getProfile(this.state.data.profiles, this.state.profileId); }
  get track() { return this.state.data.tracks.find((t) => t.id === this.state.trackId) ?? this.state.data.tracks[0]; }
  get car() {
    const base = this.state.data.cars.find((c) => c.id === this.state.carId) ?? this.state.data.cars[0];
    return {
      ...base,
      attributes: { ...base.attributes, ...(this.state.carOverrides ?? {}) },
    };
  }
  get baselineData() { return this.state.data.baselines.tracks[this.state.trackId]?.dry ?? {}; }
  get wetBaselineData() { return this.state.data.baselines.tracks[this.state.trackId]?.wet ?? null; }
  get baselineSetup() { return setupFromBaseline(this.profile, this.baselineData); }
  get wetBaselineSetup() { return this.wetBaselineData ? setupFromBaseline(this.profile, this.wetBaselineData) : null; }
  get isWet() { return (this.state.conditions.wetness ?? 0) > 0.2; }
  get sessionLabel() { return SESSION_LABELS[this.state.conditions.sessionType] ?? this.state.conditions.sessionType; }

  get racePresets() { return raceDistancePresets(this.profile); }

  get totalLaps() {
    return resolveRaceLaps(this.track, this.state.raceDistance, this.racePresets);
  }

  get racePercent() {
    return raceDistancePercent(this.track, this.state.raceDistance, this.racePresets);
  }

  get raceLabel() {
    return raceDistanceLabel(this.track, this.state.raceDistance, this.racePresets);
  }

  get raceKm() {
    return (this.track?.lengthKm ?? 0) * this.totalLaps;
  }

  // The live session may disagree with the planning race distance when the
  // user locks the plan screen. Analysis should always follow the live race.
  get liveTotalLaps() {
    return Number(this.state.live.snapshot?.session?.totalLaps)
      || Number(this.state.live.manual?.totalLaps)
      || this.totalLaps;
  }

  get raceWearConfig() {
    return getRaceWearConfig(this.profile, this.state.data?.tyres);
  }

  get raceWearScale() {
    return computeRaceWearScale(this.track, this.totalLaps, this.state.raceWearOverride, this.raceWearConfig);
  }

  get raceFuelPerLap() {
    return fuelPerLap(this.track);
  }

  get suggestedRaceFuel() {
    return clamp(Math.round((this.raceFuelPerLap * this.totalLaps + 1.8) * 10) / 10, 5, 110);
  }

  get degFactor() {
    if (this._degFactorCache?.revision === this.revision) return this._degFactorCache.value;
    const value = degradationFactor({
      track: this.track,
      car: this.car,
      driver: this.state.driver,
      setupEval: evaluateSetup(this.context()),
    });
    this._degFactorCache = { revision: this.revision, value };
    return value;
  }

  context(objective = this.state.objective) {
    return {
      profile: this.profile,
      setup: this.state.setup,
      baseline: this.baselineSetup,
      baselineData: this.baselineData,
      wetBaseline: this.wetBaselineSetup,
      track: this.track,
      car: this.car,
      driver: this.state.driver,
      conditions: {
        ...this.state.conditions,
        raceLaps: this.totalLaps,
        raceWearScale: this.raceWearScale,
      },
      raceLaps: this.totalLaps,
      raceKm: this.raceKm,
      racePercent: this.racePercent,
      raceWearScale: this.raceWearScale,
      objective,
      calibration: { samples: this.state.testLog.length },
    };
  }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  subscribeLive(fn) {
    this.liveListeners.add(fn);
    return () => this.liveListeners.delete(fn);
  }

  emit() {
    this.revision += 1;
    for (const fn of [...this.listeners]) {
      try { fn(this.state, this.revision); } catch (err) { console.error(err); }
    }
  }

  notifyLive() {
    for (const fn of [...this.liveListeners]) {
      try { fn(this.state.live, this.state); } catch (err) { console.error(err); }
    }
  }

  toast(message, type = 'info') {
    this.toastHandler?.(message, type);
  }

  saveProject() {
    const s = this.state;
    storeStored(STORAGE_KEYS.project, {
      schemaVersion: SCHEMA_VERSION,
      profileId: s.profileId,
      trackId: s.trackId,
      carId: s.carId,
      conditions: s.conditions,
      setup: s.setup,
      carOverrides: s.carOverrides,
      objective: s.objective,
      locked: s.locked,
      planInputs: s.planInputs,
      activePlan: s.activePlan,
      raceDistance: s.raceDistance,
      raceWearOverride: s.raceWearOverride,
      raceDistanceLocked: s.raceDistanceLocked,
      savedAt: Date.now(),
    });
  }

  saveDriver() { storeStored(STORAGE_KEYS.driver, this.state.driver); }
  saveSettings() { storeStored(STORAGE_KEYS.settings, this.state.settings); }
  saveTests() { storeStored(STORAGE_KEYS.testLog, this.state.testLog); }

  setContext(patch) {
    const s = this.state;
    const prevTrack = s.trackId;
    const prevProfile = s.profileId;
    let trackChanged = false;
    let profileChanged = false;
    let carChanged = false;
    if (patch.trackId && patch.trackId !== s.trackId) {
      const next = s.data.tracks.find((t) => t.id === patch.trackId);
      if (next) {
        s.trackId = next.id;
        s.conditions = {
          ...s.conditions,
          trackTemp: next.temp ?? s.conditions.trackTemp,
          airTemp: (next.temp ?? 26) - 5,
          rain: next.rainChance ?? s.conditions.rain,
        };
        trackChanged = true;
      }
    }
    if (patch.profileId && patch.profileId !== s.profileId) {
      const next = getProfile(s.data.profiles, patch.profileId);
      if (next) {
        s.profileId = next.id;
        profileChanged = true;
        if (next.status !== 'active') {
          this.toast(`${next.name} 参数模板已预留；实时遥测与基准数据尚未启用。`, 'warn');
        }
      }
    }
    if (patch.carId && patch.carId !== s.carId) {
      if (s.data.cars.some((c) => c.id === patch.carId)) {
        s.carId = patch.carId;
        s.carOverrides = {};
        carChanged = true;
      }
    }
    if (patch.conditions) {
      s.conditions = { ...s.conditions, ...patch.conditions };
    }
    if (trackChanged || profileChanged) {
      s.setup = setupFromBaseline(this.profile, this.baselineData);
      s.recommendation = null;
      s.planResult = null;
      s.weekendPlan = null;
      s.activePlan = null;
      s.planInputs.fuelStart = null;
      s.planInputs.startCompound = 'medium';
      s.raceWearOverride = null;
      s.raceDistance = normalizeRaceDistance(s.raceDistance, raceDistancePresets(this.profile));
      s.live.manual.totalLaps = this.totalLaps;
      s.live.manual.lap = 1;
      s.live.pendingRaceLaps = null;
      s.live.sessionKey = null;
      if (s.conditions.fuelAuto !== false && s.conditions.sessionType === 'race') {
        s.conditions = { ...s.conditions, fuel: this.suggestedRaceFuel };
      }
    }
    if (trackChanged || profileChanged || carChanged) {
      s.recommendation = null;
      s.planResult = null;
      s.weekendPlan = null;
    }
    s.locked = (s.locked ?? []).filter((id) => SETUP_PARAMS.some((p) => p.id === id));
    this._degFactorCache = null;
    this.resetAnalyzer();
    this.saveProject();
    this.emit();
  }

  setConditions(patch) {
    const next = { ...this.state.conditions, ...patch };
    if (patch.fuel !== undefined && patch.fuelAuto === undefined) next.fuelAuto = false;
    if (patch.sessionType === 'race' && next.fuelAuto !== false) next.fuel = this.suggestedRaceFuel;
    this.state.conditions = next;
    this.state.recommendation = null;
    this.state.planDirty = true;
    this._degFactorCache = null;
    this.resetAnalyzer();
    this.saveProject();
    this.emit();
  }

  setObjective(objective) {
    this.state.objective = objective;
    this.saveProject();
    this.emit();
  }

  setRaceDistance(value, { fromGame = false, silent = false } = {}) {
    const rd = normalizeRaceDistance(value, this.racePresets);
    const current = this.state.raceDistance;
    if (rd.mode === current.mode && rd.laps === current.laps) return;
    this.state.raceDistance = rd;
    this.state.raceWearOverride = null;
    this.state.planInputs = { ...this.state.planInputs, fuelStart: null };
    this.state.planDirty = true;
    this.state.weekendPlan = null;
    this.state.activePlan = null;
    this.state.recommendation = null;
    this.state.live.replan = null;
    this.state.live.manual.totalLaps = this.totalLaps;
    this.state.live.pendingRaceLaps = null;
    if (this.state.conditions.fuelAuto !== false && this.state.conditions.sessionType === 'race') {
      this.state.conditions = { ...this.state.conditions, fuel: this.suggestedRaceFuel };
    }
    this._degFactorCache = null;
    this.resetAnalyzer();
    this.saveProject();
    this.emit();
    if (!silent) {
      this.toast(fromGame ? `已从游戏同步赛程：${this.raceLabel}` : `赛程已设为 ${this.raceLabel}。`, 'info');
    }
  }

  setRaceWearOverride(value) {
    const n = value === null || value === undefined || value === '' ? null : Number(value);
    this.state.raceWearOverride = n === null || !Number.isFinite(n) ? null : clamp(n, 1, 20);
    this.state.planDirty = true;
    this.state.recommendation = null;
    this.resetAnalyzer();
    this.saveProject();
    this.emit();
  }

  setRaceDistanceLocked(locked) {
    this.state.raceDistanceLocked = Boolean(locked);
    this.saveProject();
    this.emit();
  }

  setSetupParam(id, value, { silent = false } = {}) {
    const next = clampParam(this.profile, id, value);
    this.state.setup = { ...this.state.setup, [id]: next };
    this.state.planDirty = true;
    this.saveProject();
    if (!silent) this.emit();
  }

  toggleLock(id) {
    const set = new Set(this.state.locked);
    if (set.has(id)) set.delete(id);
    else set.add(id);
    this.state.locked = [...set];
    this.saveProject();
    this.emit();
  }

  resetSetup() {
    this.state.setup = setupFromBaseline(this.profile, this.isWet ? (this.wetBaselineData ?? this.baselineData) : this.baselineData);
    this.state.recommendation = null;
    this.state.planDirty = true;
    this.saveProject();
    this.emit();
    this.toast('已恢复当前赛道的基准调教。', 'info');
  }

  applyRecommended() {
    const rec = this.state.recommendation;
    if (!rec) return;
    this.state.setup = { ...rec.setup };
    this.state.recommendation = { ...rec, appliedAt: Date.now() };
    this.state.planDirty = true;
    this.saveProject();
    this.emit();
    this.toast('推荐调教已应用。', 'good');
  }

  generateRecommendation(objective = this.state.objective) {
    try {
      if (objective === 'wet' && (this.state.conditions.wetness ?? 0) < 0.2) {
        this.state.conditions = { ...this.state.conditions, wetness: 0.6, rain: 0.6 };
      }
      const result = optimizeSetup({ ...this.context(objective), objective }, { locked: this.state.locked });
      this.state.objective = objective;
      this.state.recommendation = result;
      this.emit();
      if (result.gain > 0.02) this.toast(`调教已生成：预计 ${result.gain.toFixed(2)}s/圈 收益。`, 'good');
      else this.toast('调教已生成：与当前设定接近。', 'info');
      return result;
    } catch (err) {
      console.error(err);
      this.toast(`调教生成失败：${err.message}`, 'bad');
      return null;
    }
  }

  resetAnalyzer() {
    this.analyzer = null;
    const analyzer = this.ensureAnalyzer();
    this.state.live.analysis = analyzer
      ? (this.state.live.analysisMode === 'manual'
        ? analyzer.setManual({
          ...this.state.live.manual,
          totalLaps: this.state.live.manual.totalLaps || this.liveTotalLaps,
        })
        : analyzer.compute())
      : null;
    return this.state.live.analysis;
  }

  ensureAnalyzer() {
    if (!this.state.data) return null;
    const liveLaps = this.liveTotalLaps;
    const liveWearScale = computeRaceWearScale(this.track, liveLaps, this.state.raceWearOverride, this.raceWearConfig);
    if (!this.analyzer) {
      this.analyzer = new RaceAnalyzer({
        track: this.track,
        tyresData: this.state.data.tyres,
        raceLaps: liveLaps,
        raceWearScale: liveWearScale,
        degFactor: this.degFactor,
        modelFuelPerLap: this.raceFuelPerLap,
      });
    }
    this.analyzer.setContext({
      track: this.track,
      tyresData: this.state.data.tyres,
      raceLaps: liveLaps,
      raceWearScale: liveWearScale,
      degFactor: this.degFactor,
      modelFuelPerLap: this.raceFuelPerLap,
    });
    return this.analyzer;
  }

  updateAnalysis(snap = this.state.live.snapshot) {
    const analyzer = this.ensureAnalyzer();
    if (!analyzer) return null;
    let analysis;
    if (this.state.live.analysisMode === 'manual') {
      analysis = analyzer.setManual({ ...this.state.live.manual, totalLaps: this.state.live.manual.totalLaps || this.totalLaps });
    } else if (snap) {
      analysis = analyzer.ingest(snap);
    } else {
      analysis = analyzer.compute();
    }
    this.state.live.analysis = analysis;
    return analysis;
  }

  recomputeAnalysis() {
    const analysis = this.updateAnalysis(this.state.live.snapshot);
    this.notifyLive();
    return analysis;
  }

  setAnalysisMode(mode) {
    const next = mode === 'manual' ? 'manual' : 'auto';
    this.state.live.analysisMode = next;
    this.state.settings = { ...this.state.settings, analysisMode: next };
    this.saveSettings();
    const analyzer = this.ensureAnalyzer();
    if (analyzer) {
      if (next === 'manual') {
        analyzer.setManual({ ...this.state.live.manual, totalLaps: this.state.live.manual.totalLaps || this.totalLaps });
      } else {
        analyzer.setManual(null);
        if (this.state.live.snapshot) analyzer.ingest(this.state.live.snapshot);
      }
      this.state.live.analysis = analyzer.last ?? analyzer.compute();
    }
    this.emit();
    this.notifyLive();
    this.toast(next === 'manual' ? '已切换为手动胎耗/燃油分析。' : '已切换为遥测自动分析。', 'info');
  }

  syncRaceDistanceFromSession(snap) {
    const total = Number(snap?.session?.totalLaps);
    const type = snap?.session?.sessionTypeKey;
    if (type !== 'race' || !Number.isFinite(total) || total <= 0) return false;
    const key = `${snap.session?.trackKey ?? ''}|${type}|${total}`;
    if (this.state.live.sessionKey === key) return false;
    this.state.live.sessionKey = key;
    if (total === this.totalLaps) {
      this.state.live.pendingRaceLaps = null;
      return false;
    }
    if (this.state.settings.autoSyncRaceLength && !this.state.raceDistanceLocked) {
      const rd = raceDistanceFromLaps(this.track, total, this.racePresets);
      this.setRaceDistance(rd, { fromGame: true, silent: true });
      this.toast(`已从游戏同步赛程：${this.raceLabel}`, 'good');
      return true;
    }
    this.state.live.pendingRaceLaps = total;
    return false;
  }

  syncLapsFromLive() {
    const total = Number(this.state.live.snapshot?.session?.totalLaps);
    if (!Number.isFinite(total) || total <= 0) {
      this.toast('还没有可用的游戏圈数；先连接遥测或手动设置赛程。', 'warn');
      return false;
    }
    this.setRaceDistance(raceDistanceFromLaps(this.track, total, this.racePresets), { fromGame: true });
    return true;
  }

  async applyUdpSettings(patch = {}) {
    const prevPort = Number(this.state.settings.udpPort ?? this.profile?.udpPort ?? 20777);
    const prevHost = this.state.settings.udpHost ?? '0.0.0.0';
    const port = Number(patch.udpPort ?? prevPort);
    const host = String(patch.udpHost ?? prevHost);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('UDP 端口需为 1–65535 的整数');
    const ipv4 = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;
    if (!ipv4.test(host) && host !== 'localhost') {
      throw new Error('绑定地址需为 0.0.0.0、127.0.0.1 或本机网卡 IP');
    }
    this.state.settings = { ...this.state.settings, udpPort: port, udpHost: host };
    this.state.live.port = port;
    this.state.live.host = host;
    this.saveSettings();
    if (this.state.live.mode === 'udp') {
      const ok = await this.startLive('udp');
      if (!ok) {
        this.state.settings = {
          ...this.state.settings, udpPort: prevPort, udpHost: prevHost,
        };
        this.state.live.port = prevPort;
        this.state.live.host = prevHost;
        this.saveSettings();
        await this.startLive('udp');
        throw new Error(this.state.live.error ?? '新端口监听失败，已尝试恢复旧端口');
      }
      this.toast(`UDP 连接已设置为 ${host}:${port}。游戏内也要改成同一端口。`, 'good');
    } else {
      this.toast(`UDP 设置已保存：${host}:${port}。启动 F1 23 UDP 时生效。`, 'info');
    }
    this.emit();
    this.notifyLive();
    return true;
  }

  setPlanInput(patch) {
    this.state.planInputs = { ...this.state.planInputs, ...patch };
    this.state.planDirty = true;
    this.saveProject();
    this.emit();
  }

  generatePlan() {
    try {
      const context = this.context();
      const setupEval = evaluateSetup(context);
      const inputs = this.state.planInputs;
      const track = this.track;
      const totalLaps = inputs.sprint
        ? (inputs.sprintLaps ?? Math.max(5, Math.round(track.laps / 3)))
        : this.totalLaps;
      const analysis = this.state.live.analysis;
      const useObserved = Boolean(inputs.useObservedRates)
        && analysis?.source !== 'model'
        && Number.isFinite(analysis?.fuel?.burnPerLap);
      const fuelPerLapOverride = useObserved ? analysis.fuel.burnPerLap : null;
      const result = buildRacePlans({
        track,
        car: this.car,
        driver: this.state.driver,
        setupEval,
        tyresData: this.state.data.tyres,
        totalLaps,
        startCompound: inputs.startCompound,
        fuelStart: inputs.fuelStart ?? undefined,
        risk: inputs.risk,
        mandatoryStop: inputs.mandatoryStop,
        wetness: this.state.conditions.wetness,
        rainChance: this.state.conditions.rain ?? track.rainChance ?? 0,
        sprint: inputs.sprint,
        raceWearScale: this.raceWearScale,
        fuelPerLapOverride,
      });
      this.state.planResult = result;
      this.state.planDirty = false;
      this.state.activePlan = result.best;
      this.state.weekendPlan = buildWeekendPlan({
        track,
        car: this.car,
        driver: this.state.driver,
        setupEval,
        tyresData: this.state.data.tyres,
        fuelStart: inputs.fuelStart ?? undefined,
        risk: inputs.risk,
        wetness: this.state.conditions.wetness,
        rainChance: this.state.conditions.rain ?? track.rainChance ?? 0,
        totalLaps: this.totalLaps,
        raceWearScale: this.raceWearScale,
        fuelPerLapOverride,
      });
      this.state.live.planVersions = [{
        ts: Date.now(),
        label: result.best.label,
        pitLaps: result.best.pitLaps,
        totalTime: result.best.totalTime,
        source: 'planner',
      }, ...this.state.live.planVersions].slice(0, 8);
      this.saveProject();
      this.emit();
      this.toast(`比赛计划已生成：${result.best.label}。`, 'good');
      return result;
    } catch (err) {
      console.error(err);
      this.toast(`计划生成失败：${err.message}`, 'bad');
      return null;
    }
  }

  swapActivePlan(plan) {
    this.state.activePlan = plan;
    this.state.live.planVersions = [{
      ts: Date.now(),
      label: plan.label ?? '手动方案',
      pitLaps: plan.pitLaps ?? [],
      totalTime: plan.totalTime ?? null,
      source: 'manual',
    }, ...this.state.live.planVersions].slice(0, 8);
    this.saveProject();
    this.emit();
  }

  addTestLog(entry) {
    this.state.testLog = [{
      id: crypto.randomUUID?.() ?? String(Date.now()),
      ts: Date.now(),
      trackId: this.state.trackId,
      setup: { ...this.state.setup },
      ...entry,
    }, ...this.state.testLog].slice(0, 50);
    this.saveTests();
    this.emit();
  }

  updateDriver(patch) {
    this.state.driver = { ...this.state.driver, ...patch };
    this.state.recommendation = null;
    this.state.planDirty = true;
    this.saveDriver();
    this.saveProject();
    this.emit();
  }

  setCarAttribute(key, value, { silent = false } = {}) {
    const min = key === 'balance' ? -1 : 0;
    const max = key === 'balance' ? 1 : 100;
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    this.state.carOverrides = {
      ...this.state.carOverrides,
      [key]: clamp(n, min, max),
    };
    this.state.recommendation = null;
    this.state.planDirty = true;
    this.saveProject();
    if (!silent) this.emit();
  }

  resetCarOverrides() {
    this.state.carOverrides = {};
    this.state.recommendation = null;
    this.state.planDirty = true;
    this.saveProject();
    this.emit();
    this.toast('已恢复车队默认性能。', 'info');
  }

  updateSettings(patch) {
    this.state.settings = { ...this.state.settings, ...patch };
    if (patch.analysisMode) {
      this.state.live.analysisMode = patch.analysisMode === 'manual' ? 'manual' : 'auto';
    }
    this.saveSettings();
    this.emit();
  }

  async refreshTelemetryStatus() {
    try {
      const res = await fetch('/api/telemetry/status', { cache: 'no-store' });
      if (!res.ok) return;
      const status = await res.json();
      if (Array.isArray(status.lanIps)) this.state.live.lanIps = status.lanIps;
      this.state.live.packets = status.stats?.packets ?? this.state.live.packets;
      this.state.live.lastPacketAt = status.stats?.lastPacketAt ?? this.state.live.lastPacketAt;
      if (status.mode && status.mode !== 'off') {
        this.state.live.mode = status.mode;
        this.state.live.connected = true;
        this.state.live.port = status.port ?? this.state.live.port;
        this.state.live.host = status.host ?? this.state.live.host;
        if (status.mode === 'udp' && status.port) {
          this.state.settings = {
            ...this.state.settings,
            udpPort: status.port,
            udpHost: status.host ?? this.state.settings.udpHost,
          };
          this.saveSettings();
        }
        this.state.live.awaiting = status.mode === 'udp' && (status.stats?.packets ?? 0) === 0;
        this.connectSse();
      }
    } catch {
      // server not ready yet; live page can start it
    }
  }

  async ensureUdpListener() {
    if (this.state.live.mode !== 'off') return false;
    if (this.state.live.autoConnectAttempted) return false;
    this.state.live.autoConnectAttempted = true;
    return this.startLive('udp');
  }

  async startLive(mode, options = {}) {
    try {
      const body = { mode };
      if (mode === 'udp') {
        const port = Number(options.port ?? this.state.settings.udpPort);
        if (Number.isInteger(port) && port > 0) body.port = port;
        const host = options.host ?? this.state.settings.udpHost;
        if (host) body.host = String(host);
      }
      if (mode === 'demo') {
        body.trackId = this.state.trackId;
        body.lapMs = this.state.settings.demoLapMs ?? 2800;
        body.totalLaps = this.totalLaps;
      }
      const res = await fetch('/api/telemetry/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) throw new Error(payload.error ?? '启动失败');
      this.state.live.mode = mode;
      this.state.live.connected = true;
      this.state.live.awaiting = mode === 'udp';
      this.state.live.port = payload.status?.port ?? body.port ?? this.state.live.port;
      this.state.live.host = payload.status?.host ?? body.host ?? this.state.live.host;
      if (mode === 'udp' && payload.status?.port) {
        this.state.settings = {
          ...this.state.settings,
          udpPort: payload.status.port,
          udpHost: payload.status.host ?? this.state.settings.udpHost ?? '0.0.0.0',
        };
        this.saveSettings();
      }
      this.state.live.packets = 0;
      this.state.live.lastPacketAt = null;
      this.state.live.error = null;
      this.state.live.events = [];
      this.state.live.analysis = null;
      this.resetAnalyzer();
      this.connectSse();
      this.notifyLive();
      this.emit();
      this.toast(mode === 'demo' ? '演示遥测已启动。' : 'UDP 监听已启动，等待游戏数据…', 'good');
      return true;
    } catch (err) {
      this.state.live.error = err.message;
      this.state.live.connected = false;
      this.notifyLive();
      this.emit();
      this.toast(err.message, 'bad');
      return false;
    }
  }

  async stopLive() {
    try {
      await fetch('/api/telemetry/mode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'off' }),
      });
    } catch {
      // ignore
    }
    this.closeSse();
    this.state.live.mode = 'off';
    this.state.live.connected = false;
    this.state.live.awaiting = false;
    this.state.live.replan = null;
    this.state.live.snapshot = null;
    this.analyzer = null;
    this.state.live.analysis = null;
    this.notifyLive();
    this.emit();
  }

  connectSse() {
    this.closeSse();
    const source = new EventSource('/api/telemetry/stream');
    this.liveSource = source;
    source.onopen = () => {
      this.state.live.connected = true;
      this.notifyLive();
    };
    source.onerror = () => {
      this.state.live.connected = false;
      this.notifyLive();
    };
    source.addEventListener('telemetry', (event) => {
      try {
        this.handleSnapshot(JSON.parse(event.data));
      } catch (err) {
        console.error('bad telemetry', err);
      }
    });
    source.addEventListener('telemetry-event', (event) => {
      try {
        this.handleLiveEvent(JSON.parse(event.data));
      } catch (err) {
        console.error('bad telemetry event', err);
      }
    });
  }

  closeSse() {
    if (this.liveSource) {
      this.liveSource.close();
      this.liveSource = null;
    }
  }

  handleSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return;
    const previousLap = this.state.live.snapshot?.player?.lap;
    this.state.live.snapshot = snap;
    if (snap.source === 'off') {
      this.state.live.mode = 'off';
      this.state.live.connected = false;
      this.state.live.awaiting = false;
      this.state.live.replan = null;
      this.state.live.analysis = null;
      this.analyzer = null;
      this.notifyLive();
      return;
    }
    this.state.live.mode = snap.source === 'demo' ? 'demo' : snap.source === 'udp' ? 'udp' : this.state.live.mode;
    this.state.live.connected = snap.connected !== false;
    const hasData = snap.source === 'demo'
      || Boolean(snap.session || snap.player?.lap || (snap.telemetryStats?.packets ?? 0) > 0);
    this.state.live.awaiting = snap.source === 'udp' && !hasData;
    this.state.live.error = null;
    if (snap.telemetryStats) {
      this.state.live.packets = snap.telemetryStats.packets ?? this.state.live.packets;
      this.state.live.lastPacketAt = snap.telemetryStats.lastPacketAt ?? this.state.live.lastPacketAt;
    }
    this.syncRaceDistanceFromSession(snap);
    if (snap.player?.lap && snap.player.lap !== previousLap) {
      this.state.live.manual = {
        ...this.state.live.manual,
        lap: snap.player.lap,
        totalLaps: snap.session?.totalLaps ?? this.state.live.manual.totalLaps,
        compound: snap.tyres?.weekendRole ?? snap.tyres?.compound?.weekendRole ?? snap.tyres?.compound?.role ?? this.state.live.manual.compound,
        tyreAge: snap.tyres?.ageLaps ?? this.state.live.manual.tyreAge,
        tyreWear: snap.tyres?.wearAvg ?? this.state.live.manual.tyreWear,
        fuel: snap.car?.fuel ?? this.state.live.manual.fuel,
        gapAhead: snap.player?.gapAhead ?? this.state.live.manual.gapAhead,
        wetness: snap.session?.wetness ?? this.state.live.manual.wetness,
        sc: snap.session?.sc ?? false,
        damage: snap.damage?.total ?? this.state.live.manual.damage,
        position: snap.player?.position ?? this.state.live.manual.position,
      };
      if (this.state.live.autoReplan && this.state.activePlan) this.scheduleReplan();
    }
    this.updateAnalysis(snap);
    this.notifyLive();
  }

  handleLiveEvent(event) {
    this.state.live.events = [{
      ts: Date.now(),
      ...event,
    }, ...this.state.live.events].slice(0, 80);
    if (event.type === 'lap' && this.state.live.autoReplan && this.state.activePlan) {
      this.scheduleReplan();
    }
    this.notifyLive();
  }

  scheduleReplan() {
    clearTimeout(this.liveReplanTimer);
    this.liveReplanTimer = setTimeout(() => this.runReplan(true), 450);
  }

  liveStateFromSnapshot(snap) {
    if (this.state.live.analysisMode === 'manual') {
      return { ...this.state.live.manual };
    }
    if (!snap) return { ...this.state.live.manual };
    return {
      lap: snap.player?.lap ?? this.state.live.manual.lap,
      totalLaps: snap.session?.totalLaps ?? this.state.live.manual.totalLaps,
      position: snap.player?.position ?? this.state.live.manual.position,
      compound: snap.tyres?.weekendRole ?? snap.tyres?.compound?.weekendRole ?? snap.tyres?.compound?.role ?? this.state.live.manual.compound,
      tyreAge: snap.tyres?.ageLaps ?? this.state.live.manual.tyreAge,
      tyreWear: snap.tyres?.wearAvg ?? this.state.live.manual.tyreWear,
      fuel: snap.car?.fuel ?? this.state.live.manual.fuel,
      gapAhead: snap.player?.gapAhead ?? this.state.live.manual.gapAhead,
      gapBehind: this.state.live.manual.gapBehind,
      wetness: snap.session?.wetness ?? this.state.live.manual.wetness,
      sc: snap.session?.sc ?? this.state.live.manual.sc,
      damage: snap.damage?.total ?? this.state.live.manual.damage,
    };
  }

  runReplan(auto = false) {
    const active = this.state.activePlan;
    if (!active) {
      if (!auto) this.toast('先生成一份比赛计划，再进行赛中重规划。', 'warn');
      return null;
    }
    const liveState = this.liveStateFromSnapshot(this.state.live.snapshot);
    if (!Number.isFinite(liveState.lap) || liveState.lap >= liveState.totalLaps) {
      if (!auto) this.toast('当前圈数无效或比赛已结束。', 'warn');
      return null;
    }
    try {
      const context = this.context();
      const result = replanRace({
        track: this.track,
        car: this.car,
        driver: this.state.driver,
        setupEval: evaluateSetup(context),
        tyresData: this.state.data.tyres,
        state: liveState,
        activePlan: active,
        risk: this.state.planInputs.risk,
        mandatoryStop: this.state.planInputs.mandatoryStop,
        raceWearScale: this.raceWearScale,
        analysis: this.state.live.analysis,
      });
      this.state.live.replan = { ...result, ts: Date.now(), auto, state: liveState };
      if (!auto) {
        this.notifyLive();
        this.emit();
      } else {
        this.notifyLive();
      }
      return result;
    } catch (err) {
      console.error(err);
      if (!auto) this.toast(`重规划失败：${err.message}`, 'bad');
      return null;
    }
  }

  updateManualLive(patch) {
    this.state.live.manual = { ...this.state.live.manual, ...patch };
    if (this.state.live.analysisMode === 'manual') {
      this.updateAnalysis(null);
    }
    this.notifyLive();
  }

  acceptAction(action) {
    if (!action) return;
    const plan = {
      id: `live-${Date.now()}`,
      label: action.label,
      stints: action.stints,
      pitLaps: action.stints.slice(0, -1).map((s) => s.endLap),
      riskScore: action.riskScore,
      totalTime: action.totalTime,
      source: 'live',
      acceptedAt: Date.now(),
    };
    this.state.activePlan = plan;
    this.state.live.decisions = [{
      ts: Date.now(),
      text: `接受：${action.label}`,
      detail: action.detail ?? '',
      gain: action.gain ?? 0,
    }, ...this.state.live.decisions].slice(0, 30);
    this.state.live.planVersions = [{
      ts: Date.now(), label: action.label, pitLaps: plan.pitLaps,
      totalTime: action.totalTime, source: 'live',
    }, ...this.state.live.planVersions].slice(0, 8);
    this.saveProject();
    this.emit();
    this.notifyLive();
    this.toast(`已接受赛中方案：${action.label}`, 'good');
  }

  saveDecision(text, detail = '') {
    this.state.live.decisions = [{ ts: Date.now(), text, detail, gain: 0 }, ...this.state.live.decisions].slice(0, 30);
    this.notifyLive();
  }

  exportProject() {
    return JSON.stringify({
      schemaVersion: SCHEMA_VERSION,
      exportedAt: new Date().toISOString(),
      app: 'PitWall',
      project: {
        profileId: this.state.profileId,
        trackId: this.state.trackId,
        carId: this.state.carId,
        conditions: this.state.conditions,
        setup: this.state.setup,
        carOverrides: this.state.carOverrides,
        objective: this.state.objective,
        locked: this.state.locked,
        planInputs: this.state.planInputs,
        activePlan: this.state.activePlan,
        raceDistance: this.state.raceDistance,
        raceWearOverride: this.state.raceWearOverride,
        raceDistanceLocked: this.state.raceDistanceLocked,
      },
      driver: this.state.driver,
      testLog: this.state.testLog,
    }, null, 2);
  }

  importProject(text) {
    const parsed = JSON.parse(text);
    const p = parsed.project ?? parsed;
    if (!p || typeof p !== 'object') throw new Error('文件格式不正确');
    if (p.profileId && getProfile(this.state.data.profiles, p.profileId)) this.state.profileId = p.profileId;
    if (p.trackId && this.state.data.tracks.some((t) => t.id === p.trackId)) this.state.trackId = p.trackId;
    if (p.carId && this.state.data.cars.some((c) => c.id === p.carId)) this.state.carId = p.carId;
    if (p.conditions) this.state.conditions = { ...this.state.conditions, ...p.conditions };
    if (p.carOverrides && typeof p.carOverrides === 'object') this.state.carOverrides = p.carOverrides;
    if (p.setup) {
      const setup = {};
      for (const param of SETUP_PARAMS) setup[param.id] = clampParam(this.profile, param.id, p.setup[param.id] ?? this.state.setup[param.id]);
      this.state.setup = setup;
    }
    if (p.objective) this.state.objective = p.objective;
    if (Array.isArray(p.locked)) this.state.locked = p.locked;
    if (p.planInputs) this.state.planInputs = { ...this.state.planInputs, ...p.planInputs };
    if (p.activePlan) this.state.activePlan = p.activePlan;
    if (p.raceDistance) this.state.raceDistance = normalizeRaceDistance(p.raceDistance, raceDistancePresets(this.profile));
    if (p.raceWearOverride !== undefined) {
      const n = Number(p.raceWearOverride);
      this.state.raceWearOverride = Number.isFinite(n) ? clamp(n, 1, 20) : null;
    }
    if (p.raceDistanceLocked !== undefined) this.state.raceDistanceLocked = Boolean(p.raceDistanceLocked);
    if (parsed.driver) this.state.driver = { ...DEFAULT_DRIVER, ...parsed.driver };
    if (Array.isArray(parsed.testLog)) this.state.testLog = parsed.testLog;
    this.state.live.manual.totalLaps = this.totalLaps;
    this._degFactorCache = null;
    this.resetAnalyzer();
    this.saveProject();
    this.saveDriver();
    this.saveTests();
    this.emit();
    this.toast('项目已导入。', 'good');
  }

  clearProject() {
    localStorage.removeItem(STORAGE_KEYS.project);
    localStorage.removeItem(STORAGE_KEYS.driver);
    localStorage.removeItem(STORAGE_KEYS.testLog);
    location.reload();
  }
}

export const store = new Store();
