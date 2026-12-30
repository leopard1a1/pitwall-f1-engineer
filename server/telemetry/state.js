import { clamp } from '../../shared/math.js';
import { TRACK_IDS, TEAM_IDS } from './parser.js';

const WEATHER_INFO = {
  0: { key: 'clear', label: '晴朗', wetness: 0 },
  1: { key: 'lightCloud', label: '少云', wetness: 0 },
  2: { key: 'overcast', label: '阴天', wetness: 0.05 },
  3: { key: 'lightRain', label: '小雨', wetness: 0.45 },
  4: { key: 'rain', label: '大雨', wetness: 0.75 },
  5: { key: 'storm', label: '暴雨', wetness: 0.95 },
};

const SC_LABEL = { 0: '无', 1: '安全车', 2: '虚拟安全车', 3: '编队圈' };

const EVENT_LABEL = {
  SSTA: '赛段开始', SEND: '赛段结束', FTLP: '最快圈', RTMT: '退赛',
  DRSE: 'DRS 启用', DRSD: 'DRS 关闭', TMPT: '队友进站', CHQF: '方格旗',
  RCWN: '比赛冠军', PENA: '罚时', SPTP: '测速点', STLG: '起步灯',
  LGOT: '熄灯', DTSV: '通过维修区罚时', SGSV: '停走罚时', FLBK: '回放',
  BUTN: '按键', RDFL: '红旗', OVTK: '超车',
};

function safe(v, fallback = null) {
  return v === undefined || v === null ? fallback : v;
}

export class TelemetryState {
  constructor() {
    this.reset();
  }

  reset() {
    this.header = null;
    this.session = null;
    this.lap = null;
    this.telemetry = null;
    this.status = null;
    this.damage = null;
    this.setup = null;
    this.participants = null;
    this.sessionHistory = null;
    this.tyreSets = null;
    this.lastLap = null;
    this.bestLapMs = null;
    this.prevLapNum = null;
    this.prevSc = 0;
    this.prevWeather = null;
    this.receivedAt = 0;
    this.packetCount = 0;
    this.lastEvent = null;
  }

  update(parsed, { onEvent } = {}) {
    if (!parsed || parsed.error || parsed.unsupported) return;
    this.header = parsed.header;
    this.receivedAt = Date.now();
    this.packetCount += 1;
    const { packet, data } = parsed;
    if (!data) return;

    if (packet === 'session') {
      const prevWeather = this.prevWeather;
      this.session = data;
      this.prevWeather = data.weather;
      if (prevWeather !== null && prevWeather !== data.weather && onEvent) {
        onEvent({
          type: 'weather',
          code: 'WEATHER',
          message: `天气变化：${WEATHER_INFO[prevWeather]?.label ?? '未知'} → ${WEATHER_INFO[data.weather]?.label ?? '未知'}`,
          data: { from: prevWeather, to: data.weather },
        });
      }
      if (this.prevSc !== data.safetyCarStatus && onEvent) {
        onEvent({
          type: 'sc',
          code: 'SC',
          message: `赛道状态：${SC_LABEL[data.safetyCarStatus] ?? data.safetyCarStatus}`,
          data: { status: data.safetyCarStatus },
        });
      }
      this.prevSc = data.safetyCarStatus;
    } else if (packet === 'lapData') {
      const previousLap = this.lap;
      this.lap = data;
      if (data.lastLapMs > 0) this.lastLap = data.lastLapMs;
      if (data.lastLapMs > 0 && (!this.bestLapMs || data.lastLapMs < this.bestLapMs)) {
        this.bestLapMs = data.lastLapMs;
      }
      if (this.prevLapNum !== null && data.currentLapNum > this.prevLapNum && onEvent) {
        onEvent({
          type: 'lap',
          code: 'LAP',
          message: `完成第 ${data.currentLapNum - 1} 圈：${formatMs(data.lastLapMs)}`,
          data: this.lapSnapshot(),
        });
      }
      this.prevLapNum = data.currentLapNum;
    } else if (packet === 'carSetups') {
      this.setup = data;
    } else if (packet === 'carTelemetry') {
      this.telemetry = data;
    } else if (packet === 'carStatus') {
      this.status = data;
    } else if (packet === 'carDamage') {
      this.damage = data;
    } else if (packet === 'participants') {
      this.participants = data;
    } else if (packet === 'sessionHistory') {
      this.sessionHistory = data;
    } else if (packet === 'tyreSets') {
      this.tyreSets = data;
    } else if (packet === 'event') {
      const label = EVENT_LABEL[data.code] ?? data.code;
      this.lastEvent = { code: data.code, label, details: data.details, ts: Date.now() };
      if (onEvent) {
        onEvent({
          type: 'event',
          code: data.code,
          message: label,
          data: data.details,
        });
      }
    }
  }

  lapSnapshot() {
    const status = this.status;
    const damage = this.damage;
    const lap = this.lap;
    return {
      lap: lap?.currentLapNum ?? null,
      lastLapMs: lap?.lastLapMs ?? null,
      sector1Ms: lap?.sector1Ms ?? null,
      sector2Ms: lap?.sector2Ms ?? null,
      compound: status?.compound ?? null,
      tyreAgeLaps: status?.tyresAgeLaps ?? null,
      wear: damage?.tyresWear ?? null,
      fuel: status?.fuelInTank ?? null,
      position: lap?.position ?? null,
      ts: Date.now(),
    };
  }

  snapshot() {
    const session = this.session;
    const lap = this.lap;
    const status = this.status;
    const telemetry = this.telemetry;
    const damage = this.damage;
    const player = this.participants?.participants?.[this.header?.playerCarIndex ?? 0] ?? null;
    const weather = session ? WEATHER_INFO[session.weather] ?? WEATHER_INFO[0] : null;
    const forecast = session?.forecast?.map((f) => ({
      ...f,
      weatherKey: WEATHER_INFO[f.weather]?.key ?? 'unknown',
      weatherLabel: WEATHER_INFO[f.weather]?.label ?? '未知',
      wetness: WEATHER_INFO[f.weather]?.wetness ?? 0,
    })) ?? [];

    const bestLapMs = this.bestLapMs ?? this.sessionHistory?.lapHistory?.reduce((best, l) => {
      if (!l.lapTimeMs) return best;
      return best === null || l.lapTimeMs < best ? l.lapTimeMs : best;
    }, null);

    return {
      source: 'udp',
      connected: true,
      ts: Date.now(),
      game: {
        year: this.header?.gameYear ?? null,
        format: this.header?.packetFormat ?? null,
        version: this.header ? `${this.header.gameMajorVersion}.${this.header.gameMinorVersion}` : null,
        packetVersion: this.header?.packetVersion ?? null,
      },
      session: session ? {
        trackId: session.trackId,
        trackKey: session.trackKey,
        trackName: TRACK_IDS[session.trackId] ?? null,
        sessionType: session.sessionType,
        sessionTypeKey: session.sessionTypeKey,
        totalLaps: session.totalLaps,
        trackLength: session.trackLength,
        sessionTimeLeft: session.sessionTimeLeft,
        weather: session.weather,
        weatherKey: weather?.key,
        weatherLabel: weather?.label,
        wetness: weather?.wetness ?? 0,
        trackTemp: session.trackTemperature,
        airTemp: session.airTemperature,
        safetyCarStatus: session.safetyCarStatus,
        safetyCarLabel: SC_LABEL[session.safetyCarStatus] ?? '未知',
        sc: session.safetyCarStatus > 0 && session.safetyCarStatus !== 3,
        forecast,
        numSafetyCarPeriods: session.numSafetyCarPeriods,
        numVirtualSafetyCarPeriods: session.numVirtualSafetyCarPeriods,
      } : null,
      player: {
        carIndex: this.header?.playerCarIndex ?? null,
        name: player?.name ?? '玩家',
        teamId: player?.teamId ?? null,
        teamKey: player?.teamKey ?? null,
        position: lap?.position ?? null,
        gridPosition: lap?.gridPosition ?? null,
        lap: lap?.currentLapNum ?? null,
        lastLapMs: lap?.lastLapMs ?? null,
        bestLapMs: bestLapMs ?? null,
        sector: lap?.sector ?? null,
        sector1Ms: lap?.sector1Ms ?? null,
        sector2Ms: lap?.sector2Ms ?? null,
        currentLapMs: lap?.currentLapMs ?? null,
        pitStatus: lap?.pitStatus ?? 0,
        numPitStops: lap?.numPitStops ?? 0,
        penalties: lap?.penalties ?? 0,
        warnings: lap?.totalWarnings ?? 0,
        gapAhead: lap?.deltaToCarInFrontMs ? lap.deltaToCarInFrontMs / 1000 : null,
        gapLeader: lap?.deltaToRaceLeaderMs ? lap.deltaToRaceLeaderMs / 1000 : null,
        driverStatus: lap?.driverStatus ?? null,
        resultStatus: lap?.resultStatus ?? null,
        lapDistance: lap?.lapDistance ?? null,
        totalDistance: lap?.totalDistance ?? null,
      },
      car: {
        speed: telemetry?.speed ?? null,
        gear: telemetry?.gear ?? null,
        rpm: telemetry?.rpm ?? null,
        throttle: telemetry?.throttle ?? null,
        brake: telemetry?.brake ?? null,
        steer: telemetry?.steer ?? null,
        drs: telemetry?.drs ?? null,
        clutch: telemetry?.clutch ?? null,
        engineTemp: telemetry?.engineTemperature ?? null,
        fuel: status?.fuelInTank ?? null,
        fuelCapacity: status?.fuelCapacity ?? null,
        fuelLaps: status?.fuelRemainingLaps ?? null,
        fuelMix: status?.fuelMix ?? null,
        ersPercent: status?.ersPercent ?? null,
        ersDeployMode: status?.ersDeployMode ?? null,
        enginePowerICE: status?.enginePowerICE ?? null,
        enginePowerMGUK: status?.enginePowerMGUK ?? null,
        drsAllowed: status?.drsAllowed ?? null,
        tractionControl: status?.tractionControl ?? null,
        antiLockBrakes: status?.antiLockBrakes ?? null,
      },
      tyres: {
        compound: status?.compound ?? null,
        visualCompound: status?.visualCompound ?? null,
        ageLaps: status?.tyresAgeLaps ?? null,
        wear: damage?.tyresWear ?? null,
        wearAvg: damage?.tyresWear ? damage.tyresWear.reduce((a, b) => a + b, 0) / 4 : null,
        surfaceTemp: telemetry?.tyresSurfaceTemperature ?? null,
        innerTemp: telemetry?.tyresInnerTemperature ?? null,
        pressure: telemetry?.tyresPressure ?? null,
        brakesTemp: telemetry?.brakesTemperature ?? null,
        surfaceType: telemetry?.surfaceType ?? null,
      },
      gaps: {
        ahead: lap?.deltaToCarInFrontMs ? lap.deltaToCarInFrontMs / 1000 : null,
        leader: lap?.deltaToRaceLeaderMs ? lap.deltaToRaceLeaderMs / 1000 : null,
      },
      setup: this.setup,
      damage: damage ? {
        frontWing: (damage.frontLeftWingDamage + damage.frontRightWingDamage) / 2,
        rearWing: damage.rearWingDamage,
        floor: damage.floorDamage,
        diffuser: damage.diffuserDamage,
        sidepod: damage.sidepodDamage,
        engine: damage.engineDamage,
        gearbox: damage.gearBoxDamage,
        drsFault: damage.drsFault,
        ersFault: damage.ersFault,
        tyresDamage: damage.tyresDamage,
        brakesDamage: damage.brakesDamage,
        total: Math.round((
          damage.frontLeftWingDamage + damage.frontRightWingDamage + damage.rearWingDamage +
          damage.floorDamage + damage.diffuserDamage + damage.sidepodDamage +
          damage.engineDamage + damage.gearBoxDamage
        ) / 8),
      } : null,
      sessionHistory: this.sessionHistory,
      tyreSets: this.tyreSets,
      lastEvent: this.lastEvent,
    };
  }
}

function formatMs(ms) {
  if (!ms) return '—';
  const m = Math.floor(ms / 60000);
  const s = (ms % 60000) / 1000;
  return m > 0 ? `${m}:${s.toFixed(3).padStart(6, '0')}` : s.toFixed(3);
}
