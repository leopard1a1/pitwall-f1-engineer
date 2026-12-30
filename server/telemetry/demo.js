import { clamp } from '../../shared/math.js';
import { fuelPerLap, compoundForRole, roleLabel, roleColor } from '../../shared/strategy/tyres.js';

const WEATHER = {
  0: { key: 'clear', label: '晴朗', wetness: 0 },
  1: { key: 'lightCloud', label: '少云', wetness: 0 },
  2: { key: 'overcast', label: '阴天', wetness: 0.05 },
  3: { key: 'lightRain', label: '小雨', wetness: 0.45 },
  4: { key: 'rain', label: '大雨', wetness: 0.75 },
  5: { key: 'storm', label: '暴雨', wetness: 0.95 },
};

export class DemoSession {
  constructor({ track, tyresData, intervalMs = 250, lapMs = 2800, totalLaps = null, onSnapshot, onEvent } = {}) {
    this.track = track;
    this.tyresData = tyresData;
    this.intervalMs = intervalMs;
    this.lapMs = lapMs;
    this.configuredTotalLaps = Math.max(1, Math.min(200, Math.round(Number(totalLaps) || track?.laps || 57)));
    this.onSnapshot = onSnapshot;
    this.onEvent = onEvent;
    this.timer = null;
    this.reset();
  }

  reset() {
    this.lap = 1;
    this.totalLaps = this.configuredTotalLaps;
    this.compound = 'medium';
    this.tyreAge = 1;
    this.wear = 2;
    this.fuel = this.totalLaps * fuelPerLap(this.track) * 0.98;
    this.position = 3;
    this.gapAhead = 3.2;
    this.gapBehind = 1.1;
    this.weather = 0;
    this.sc = false;
    this.scLapsLeft = 0;
    this.finished = false;
    this.startedAt = Date.now();
    this.lastLapMs = 0;
    this.bestLapMs = null;
    this.tick = 0;
    this.lastLapAt = Date.now();
    this.lapStartAt = Date.now();
  }

  start() {
    this.stop();
    this.lastLapAt = Date.now();
    this.timer = setInterval(() => this.step(), this.intervalMs);
    this.emitSnapshot();
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  step() {
    if (this.finished) return;
    this.tick += 1;
    const now = Date.now();
    const elapsed = now - this.lapStartAt;
    const progress = clamp(elapsed / this.lapMs, 0, 1);

    if (elapsed >= this.lapMs) {
      this.completeLap();
      this.lapStartAt = now;
    }

    const wetness = WEATHER[this.weather]?.wetness ?? 0;
    const lapBase = this.track?.baseLap ?? 95;
    const compound = compoundForRole(this.track, this.tyresData, this.compound);
    const tyrePenalty = (compound?.deg ?? 0.04) * this.tyreAge * 1.4;
    const fuelPenalty = (this.fuel - 60) * 0.03;
    const wetPenalty = wetness > 0.2 && !['inter', 'wet'].includes(this.compound) ? wetness * 15 : 0;
    const lapTime = lapBase + tyrePenalty + fuelPenalty + wetPenalty + Math.sin(this.tick / 7) * 0.15;
    const speed = Math.round(215 + Math.sin(this.tick / 3) * 55 + Math.sin(this.tick / 11) * 35);
    this.snapshot = this.buildSnapshot({
      progress,
      lapTime,
      speed,
      wetness,
    });
    this.onSnapshot?.(this.snapshot);
  }

  completeLap() {
    const wetness = WEATHER[this.weather]?.wetness ?? 0;
    const compound = compoundForRole(this.track, this.tyresData, this.compound);
    const wetPenalty = wetness > 0.2 && !['inter', 'wet'].includes(this.compound) ? wetness * 15 : 0;
    const lapMs = Math.round((
      (this.track?.baseLap ?? 95) +
      (compound?.deg ?? 0.04) * this.tyreAge * 1.4 +
      (this.fuel - 60) * 0.03 +
      wetPenalty +
      (Math.random() - 0.5) * 0.4
    ) * 1000);
    this.lastLapMs = lapMs;
    if (!this.bestLapMs || lapMs < this.bestLapMs) this.bestLapMs = lapMs;
    const finishedLap = this.lap;
    this.onEvent?.({
      type: 'lap',
      code: 'LAP',
      message: `完成第 ${finishedLap} 圈：${formatMs(lapMs)}`,
      data: { lap: finishedLap, lastLapMs: lapMs, compound: this.compound, tyreAge: this.tyreAge, wear: this.wear, fuel: this.fuel, position: this.position },
    });

    this.lap += 1;
    this.tyreAge += 1;
    this.wear = clamp(this.wear + 2.4 + (compound?.deg ?? 0.04) * 12, 0, 100);
    this.fuel = Math.max(0, this.fuel - fuelPerLap(this.track));
    this.gapAhead = clamp(this.gapAhead + (Math.random() - 0.5) * 0.7, 0.4, 12);
    this.gapBehind = clamp(this.gapBehind + (Math.random() - 0.5) * 0.6, 0.3, 8);

    if (this.lap === 11) {
      this.sc = true;
      this.scLapsLeft = 3;
      this.onEvent?.({ type: 'sc', code: 'SC', message: '安全车出动（演示）', data: { status: 1 } });
    }
    if (this.sc) {
      this.scLapsLeft -= 1;
      if (this.scLapsLeft <= 0) {
        this.sc = false;
        this.onEvent?.({ type: 'sc', code: 'SC', message: '安全车返回（演示）', data: { status: 0 } });
      }
    }
    if (this.lap === 19) {
      this.weather = 3;
      this.onEvent?.({ type: 'weather', code: 'WEATHER', message: '开始降雨（演示）', data: { to: 3 } });
    }
    if (this.lap === 28) {
      this.weather = 2;
      this.onEvent?.({ type: 'weather', code: 'WEATHER', message: '雨势减弱（演示）', data: { to: 2 } });
    }
    if (this.lap > this.totalLaps) {
      this.finished = true;
      this.stop();
      this.onEvent?.({ type: 'finish', code: 'FINISH', message: '演示比赛结束', data: {} });
    }
  }

  buildSnapshot({ progress, lapTime, speed, wetness }) {
    const weather = WEATHER[this.weather];
    const wearArray = [
      clamp(this.wear + 2 + Math.sin(this.tick / 5) * 3, 0, 100),
      clamp(this.wear - 1 + Math.cos(this.tick / 6) * 3, 0, 100),
      clamp(this.wear + 4 + Math.sin(this.tick / 4) * 2, 0, 100),
      clamp(this.wear + 1 + Math.cos(this.tick / 7) * 2, 0, 100),
    ];
    const pressure = [20.8, 20.9, 22.6, 22.7];
    const surfaceTemp = [92, 94, 88, 89];
    const innerTemp = [101, 103, 96, 97];
    const compound = compoundForRole(this.track, this.tyresData, this.compound);
    const compoundView = compound
      ? { ...compound, weekendRole: this.compound, color: roleColor(this.compound), name: compound.name ?? compound.id }
      : null;
    return {
      source: 'demo',
      connected: true,
      ts: Date.now(),
      game: { year: 23, format: 2023, version: 'demo', packetVersion: 1 },
      session: {
        trackId: this.track?.round ?? 1,
        trackKey: this.track?.id,
        trackName: this.track?.name,
        sessionType: 10,
        sessionTypeKey: 'race',
        totalLaps: this.totalLaps,
        trackLength: Math.round((this.track?.lengthKm ?? 5) * 1000),
        sessionTimeLeft: Math.max(0, Math.round((this.totalLaps - this.lap) * (this.track?.baseLap ?? 95))),
        weather: this.weather,
        weatherKey: weather.key,
        weatherLabel: weather.label,
        wetness,
        trackTemp: 31,
        airTemp: 27,
        safetyCarStatus: this.sc ? 1 : 0,
        safetyCarLabel: this.sc ? '安全车' : '无',
        sc: this.sc,
        forecast: [
          { timeOffset: 0, weather: this.weather, weatherKey: weather.key, weatherLabel: weather.label, wetness, rainPercentage: Math.round(wetness * 100) },
          { timeOffset: 10, weather: this.lap < 19 ? 3 : 2, weatherKey: 'lightRain', weatherLabel: '小雨', wetness: 0.45, rainPercentage: 60 },
        ],
        numSafetyCarPeriods: this.sc ? 1 : 0,
        numVirtualSafetyCarPeriods: 0,
      },
      player: {
        carIndex: 0, name: '演示车手', teamId: 2, teamKey: 'redbull',
        position: this.position, gridPosition: 3, lap: this.lap,
        lastLapMs: this.lastLapMs, bestLapMs: this.bestLapMs,
        sector: Math.min(2, Math.floor(progress * 3)), currentLapMs: Math.round(lapTime * progress * 1000),
        sector1Ms: Math.round(lapTime * 0.33 * 1000), sector2Ms: Math.round(lapTime * 0.34 * 1000),
        pitStatus: 0, numPitStops: 0, penalties: 0, warnings: 0,
        gapAhead: this.gapAhead, gapLeader: this.gapAhead + 4.2,
        driverStatus: 4, resultStatus: 2, lapDistance: Math.round(progress * (this.track?.lengthKm ?? 5) * 1000),
      },
      car: {
        speed, gear: speed > 280 ? 8 : speed > 240 ? 7 : speed > 180 ? 6 : speed > 120 ? 5 : 4,
        rpm: Math.round(8500 + Math.sin(this.tick / 2) * 2200), throttle: clamp(0.5 + Math.sin(this.tick / 3) * 0.5, 0, 1),
        brake: clamp(-Math.sin(this.tick / 3) * 0.7, 0, 1), steer: Math.sin(this.tick / 5) * 0.5,
        drs: speed > 260 ? 1 : 0, engineTemp: 105, fuel: this.fuel,
        fuelCapacity: 110, fuelLaps: Math.max(0, (this.totalLaps - this.lap) + (this.fuel / fuelPerLap(this.track))),
        ersPercent: 64 + Math.round(Math.sin(this.tick / 9) * 15), ersDeployMode: 2,
        enginePowerICE: 780000, enginePowerMGUK: 120000, drsAllowed: 1,
        tractionControl: 1, antiLockBrakes: 0,
      },
      tyres: {
        compound: compoundView, visualCompound: this.compound, weekendRole: this.compound,
        ageLaps: this.tyreAge, wear: wearArray, wearAvg: wearArray.reduce((a, b) => a + b, 0) / 4,
        surfaceTemp, innerTemp, pressure, brakesTemp: [420, 430, 410, 415],
        surfaceType: [0, 0, 0, 0],
      },
      gaps: { ahead: this.gapAhead, leader: this.gapAhead + 4.2 },
      setup: null,
      damage: { frontWing: 0, rearWing: 0, floor: 0, diffuser: 0, sidepod: 0, engine: 0, gearbox: 0, drsFault: 0, ersFault: 0, tyresDamage: [0, 0, 0, 0], brakesDamage: [0, 0, 0, 0], total: 0 },
      sessionHistory: null,
      tyreSets: null,
      lastEvent: null,
      demo: { lapMs: this.lapMs, intervalMs: this.intervalMs, speed: '加速演示' },
    };
  }

  emitSnapshot() {
    this.snapshot = this.buildSnapshot({
      progress: 0,
      lapTime: this.track?.baseLap ?? 95,
      speed: 0,
      wetness: WEATHER[this.weather]?.wetness ?? 0,
    });
    this.onSnapshot?.(this.snapshot);
  }
}

function formatMs(ms) {
  if (!ms) return '—';
  const m = Math.floor(ms / 60000);
  const s = (ms % 60000) / 1000;
  return m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
}
