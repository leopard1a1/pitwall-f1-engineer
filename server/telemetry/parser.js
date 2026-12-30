// F1 23 UDP parser. The packet layouts below follow the official F1 23
// specification (29-byte header, 22-car arrays). Future titles plug in through
// registerFormat() without changing the state aggregator or the browser code.

const HEADER_SIZE = 29;
const MAX_CARS = 22;

const PACKET_SIZES_2023 = {
  motion: 1349,
  session: 644,
  lapData: 1131,
  event: 45,
  participants: 1306,
  carSetups: 1107,
  carTelemetry: 1352,
  carStatus: 1239,
  finalClassification: 1020,
  lobbyInfo: 1218,
  carDamage: 953,
  sessionHistory: 1460,
  tyreSets: 231,
  motionEx: 217,
};

const TRACK_IDS = {
  0: 'australia', 1: 'france', 2: 'china', 3: 'bahrain', 4: 'spain', 5: 'monaco',
  6: 'canada', 7: 'silverstone', 8: 'germany', 9: 'hungary', 10: 'spa', 11: 'monza',
  12: 'singapore', 13: 'japan', 14: 'abudhabi', 15: 'usa', 16: 'brazil', 17: 'austria',
  18: 'russia', 19: 'mexico', 20: 'azerbaijan', 21: 'bahrain_short', 22: 'silverstone_short',
  23: 'usa_short', 24: 'japan_short', 25: 'hanoi', 26: 'netherlands', 27: 'imola',
  28: 'portugal', 29: 'saudi_arabia', 30: 'miami', 31: 'las_vegas', 32: 'qatar',
  39: 'silverstone_reverse', 40: 'austria_reverse', 41: 'netherlands_reverse',
};

const TEAM_IDS = {
  0: 'mercedes', 1: 'ferrari', 2: 'redbull', 3: 'williams', 4: 'aston',
  5: 'alpine', 6: 'alphatauri', 7: 'haas', 8: 'mclaren', 9: 'alfa',
  41: 'custom', 104: 'custom',
};

const SESSION_TYPES = {
  0: 'unknown', 1: 'practice', 2: 'practice', 3: 'practice', 4: 'practice',
  5: 'qualifying', 6: 'qualifying', 7: 'qualifying', 8: 'qualifying', 9: 'qualifying',
  10: 'race', 11: 'race', 12: 'race', 13: 'timeTrial', 14: 'race', 15: 'race',
};

const WEATHER = ['clear', 'lightCloud', 'overcast', 'lightRain', 'rain', 'storm'];

const COMPOUNDS = {
  16: { id: 'C5', role: 'soft', name: 'C5' },
  17: { id: 'C4', role: 'soft', name: 'C4' },
  18: { id: 'C3', role: 'medium', name: 'C3' },
  19: { id: 'C2', role: 'hard', name: 'C2' },
  20: { id: 'C1', role: 'hard', name: 'C1' },
  21: { id: 'C0', role: 'hard', name: 'C0' },
  7: { id: 'inter', role: 'inter', name: '半雨胎' },
  8: { id: 'wet', role: 'wet', name: '全雨胎' },
};

const VISUAL_COMPOUNDS = {
  16: 'soft', 17: 'medium', 18: 'hard', 7: 'inter', 8: 'wet',
};

class Reader {
  constructor(buffer, offset = 0) {
    this.buffer = buffer;
    this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    this.offset = offset;
  }

  ensure(n) {
    if (this.offset + n > this.buffer.byteLength) {
      throw new RangeError(`packet truncated at ${this.offset}+${n} > ${this.buffer.byteLength}`);
    }
  }

  u8() { this.ensure(1); const v = this.view.getUint8(this.offset); this.offset += 1; return v; }
  i8() { this.ensure(1); const v = this.view.getInt8(this.offset); this.offset += 1; return v; }
  u16() { this.ensure(2); const v = this.view.getUint16(this.offset, true); this.offset += 2; return v; }
  i16() { this.ensure(2); const v = this.view.getInt16(this.offset, true); this.offset += 2; return v; }
  u32() { this.ensure(4); const v = this.view.getUint32(this.offset, true); this.offset += 4; return v; }
  i32() { this.ensure(4); const v = this.view.getInt32(this.offset, true); this.offset += 4; return v; }
  u64() { this.ensure(8); const v = this.view.getBigUint64(this.offset, true); this.offset += 8; return v.toString(); }
  f32() { this.ensure(4); const v = this.view.getFloat32(this.offset, true); this.offset += 4; return v; }
  str(length) {
    this.ensure(length);
    const slice = this.buffer.subarray(this.offset, this.offset + length);
    this.offset += length;
    let end = slice.indexOf(0);
    if (end < 0) end = slice.length;
    return new TextDecoder().decode(slice.subarray(0, end));
  }
  skip(n) { this.ensure(n); this.offset += n; }
}

function parseHeader(buffer) {
  if (buffer.byteLength < HEADER_SIZE) throw new RangeError('packet smaller than 29-byte header');
  const r = new Reader(buffer);
  return {
    packetFormat: r.u16(),
    gameYear: r.u8(),
    gameMajorVersion: r.u8(),
    gameMinorVersion: r.u8(),
    packetVersion: r.u8(),
    packetId: r.u8(),
    sessionUID: r.u64(),
    sessionTime: r.f32(),
    frameIdentifier: r.u32(),
    overallFrameIdentifier: r.u32(),
    playerCarIndex: r.u8(),
    secondaryPlayerCarIndex: r.u8(),
  };
}

function parseSession(buffer, header) {
  const r = new Reader(buffer, HEADER_SIZE);
  const s = {};
  s.weather = r.u8();
  s.trackTemperature = r.i8();
  s.airTemperature = r.i8();
  s.totalLaps = r.u8();
  s.trackLength = r.u16();
  s.sessionType = r.u8();
  s.trackId = r.i8();
  s.formula = r.u8();
  s.sessionTimeLeft = r.u16();
  s.sessionDuration = r.u16();
  s.pitSpeedLimit = r.u8();
  s.gamePaused = r.u8();
  s.isSpectating = r.u8();
  s.spectatorCarIndex = r.u8();
  s.sliProNativeSupport = r.u8();
  const numMarshalZones = r.u8();
  r.skip(21 * 5);
  s.safetyCarStatus = r.u8();
  s.networkGame = r.u8();
  const numWeatherForecastSamples = r.u8();
  s.forecast = [];
  for (let i = 0; i < 56; i++) {
    const sample = {
      sessionType: r.u8(),
      timeOffset: r.u8(),
      weather: r.u8(),
      trackTemperature: r.i8(),
      trackTemperatureChange: r.i8(),
      airTemperature: r.i8(),
      airTemperatureChange: r.i8(),
      rainPercentage: r.u8(),
    };
    if (i < numWeatherForecastSamples) s.forecast.push(sample);
  }
  s.forecastAccuracy = r.u8();
  s.aiDifficulty = r.u8();
  s.seasonLinkIdentifier = r.u32();
  s.weekendLinkIdentifier = r.u32();
  s.sessionLinkIdentifier = r.u32();
  s.pitStopWindowIdealLap = r.u8();
  s.pitStopWindowLatestLap = r.u8();
  s.pitStopRejoinPosition = r.u8();
  s.steeringAssist = r.u8();
  s.brakingAssist = r.u8();
  s.gearboxAssist = r.u8();
  s.pitAssist = r.u8();
  s.pitReleaseAssist = r.u8();
  s.ERSAssist = r.u8();
  s.DRSAssist = r.u8();
  s.dynamicRacingLine = r.u8();
  s.dynamicRacingLineType = r.u8();
  s.gameMode = r.u8();
  s.ruleSet = r.u8();
  s.timeOfDay = r.u32();
  s.sessionLength = r.u8();
  s.speedUnitsLeadPlayer = r.u8();
  s.temperatureUnitsLeadPlayer = r.u8();
  s.speedUnitsSecondaryPlayer = r.u8();
  s.temperatureUnitsSecondaryPlayer = r.u8();
  s.numSafetyCarPeriods = r.u8();
  s.numVirtualSafetyCarPeriods = r.u8();
  s.numRedFlagPeriods = r.u8();
  s.numMarshalZones = numMarshalZones;
  s.trackKey = TRACK_IDS[s.trackId] ?? null;
  s.sessionTypeKey = SESSION_TYPES[s.sessionType] ?? 'unknown';
  s.weatherKey = WEATHER[s.weather] ?? 'unknown';
  return s;
}

function parseLapData(buffer, header) {
  const idx = header.playerCarIndex;
  if (idx >= MAX_CARS) return null;
  const r = new Reader(buffer, HEADER_SIZE + idx * 50);
  const lastLapMs = r.u32();
  const currentLapMs = r.u32();
  const s1ms = r.u16();
  const s1min = r.u8();
  const s2ms = r.u16();
  const s2min = r.u8();
  // F1 23 stores the two gap deltas as uint16 milliseconds (no minute part).
  const deltaFrontMs = r.u16();
  const deltaLeaderMs = r.u16();
  const lapDistance = r.f32();
  const totalDistance = r.f32();
  const safetyCarDelta = r.f32();
  const position = r.u8();
  const currentLapNum = r.u8();
  const pitStatus = r.u8();
  const numPitStops = r.u8();
  const sector = r.u8();
  const currentLapInvalid = r.u8();
  const penalties = r.u8();
  const totalWarnings = r.u8();
  const cornerCuttingWarnings = r.u8();
  const numUnservedDriveThroughPens = r.u8();
  const numUnservedStopGoPens = r.u8();
  const gridPosition = r.u8();
  const driverStatus = r.u8();
  const resultStatus = r.u8();
  const pitLaneTimerActive = r.u8();
  const pitLaneTimeInLaneMs = r.u16();
  const pitStopTimerMs = r.u16();
  const pitStopShouldServePen = r.u8();
  return {
    lastLapMs, currentLapMs,
    sector1Ms: s1min * 60000 + s1ms,
    sector2Ms: s2min * 60000 + s2ms,
    deltaToCarInFrontMs: deltaFrontMs,
    deltaToRaceLeaderMs: deltaLeaderMs,
    lapDistance, totalDistance, safetyCarDelta,
    position, currentLapNum, pitStatus, numPitStops, sector,
    currentLapInvalid, penalties, totalWarnings, cornerCuttingWarnings,
    numUnservedDriveThroughPens, numUnservedStopGoPens,
    gridPosition, driverStatus, resultStatus,
    pitLaneTimerActive, pitLaneTimeInLaneMs, pitStopTimerMs, pitStopShouldServePen,
  };
}

function parseCarSetup(buffer, header) {
  const idx = header.playerCarIndex;
  if (idx >= MAX_CARS) return null;
  const r = new Reader(buffer, HEADER_SIZE + idx * 49);
  const frontWing = r.u8();
  const rearWing = r.u8();
  const diffOn = r.u8();
  const diffOff = r.u8();
  const frontCamber = r.f32();
  const rearCamber = r.f32();
  const frontToe = r.f32();
  const rearToe = r.f32();
  const frontSusp = r.u8();
  const rearSusp = r.u8();
  const frontArb = r.u8();
  const rearArb = r.u8();
  const frontRide = r.u8();
  const rearRide = r.u8();
  const brakePressure = r.u8();
  const brakeBias = r.u8();
  const tyrePressureRL = r.f32();
  const tyrePressureRR = r.f32();
  const tyrePressureFL = r.f32();
  const tyrePressureFR = r.f32();
  const ballast = r.u8();
  const fuelLoad = r.f32();
  return {
    frontWing, rearWing, diffOn, diffOff,
    frontCamber, rearCamber, frontToe, rearToe,
    frontSusp, rearSusp, frontArb, rearArb, frontRide, rearRide,
    brakePressure, brakeBias,
    tyrePressureFL, tyrePressureFR, tyrePressureRL, tyrePressureRR,
    ballast, fuelLoad,
  };
}

function parseCarTelemetry(buffer, header) {
  const idx = header.playerCarIndex;
  if (idx >= MAX_CARS) return null;
  const r = new Reader(buffer, HEADER_SIZE + idx * 60);
  const speed = r.u16();
  const throttle = r.f32();
  const steer = r.f32();
  const brake = r.f32();
  const clutch = r.u8();
  const gear = r.i8();
  const rpm = r.u16();
  const drs = r.u8();
  const revLightsPercent = r.u8();
  const revLightsBitValue = r.u16();
  const brakesTemperature = [r.u16(), r.u16(), r.u16(), r.u16()];
  const tyresSurfaceTemperature = [r.u8(), r.u8(), r.u8(), r.u8()];
  const tyresInnerTemperature = [r.u8(), r.u8(), r.u8(), r.u8()];
  const engineTemperature = r.u16();
  const tyresPressure = [r.f32(), r.f32(), r.f32(), r.f32()];
  const surfaceType = [r.u8(), r.u8(), r.u8(), r.u8()];
  return {
    speed, throttle, steer, brake, clutch, gear, rpm, drs,
    revLightsPercent, revLightsBitValue,
    brakesTemperature, tyresSurfaceTemperature, tyresInnerTemperature,
    engineTemperature, tyresPressure, surfaceType,
  };
}

function parseCarStatus(buffer, header) {
  const idx = header.playerCarIndex;
  if (idx >= MAX_CARS) return null;
  const r = new Reader(buffer, HEADER_SIZE + idx * 55);
  const status = {
    tractionControl: r.u8(),
    antiLockBrakes: r.u8(),
    fuelMix: r.u8(),
    frontBrakeBias: r.u8(),
    pitLimiterStatus: r.u8(),
    fuelInTank: r.f32(),
    fuelCapacity: r.f32(),
    fuelRemainingLaps: r.f32(),
    maxRPM: r.u16(),
    idleRPM: r.u16(),
    maxGears: r.u8(),
    drsAllowed: r.u8(),
    drsActivationDistance: r.u16(),
    actualTyreCompound: r.u8(),
    visualTyreCompound: r.u8(),
    tyresAgeLaps: r.u8(),
    vehicleFiaFlags: r.i8(),
    enginePowerICE: r.f32(),
    enginePowerMGUK: r.f32(),
    ersStoreEnergy: r.f32(),
    ersDeployMode: r.u8(),
    ersHarvestedThisLapMGUK: r.f32(),
    ersHarvestedThisLapMGUH: r.f32(),
    ersDeployedThisLap: r.f32(),
    networkPaused: r.u8(),
  };
  status.compound = COMPOUNDS[status.actualTyreCompound] ?? null;
  status.visualCompound = VISUAL_COMPOUNDS[status.visualTyreCompound] ?? null;
  status.ersPercent = Math.max(0, Math.min(100, (status.ersStoreEnergy / 4_000_000) * 100));
  return status;
}

function parseCarDamage(buffer, header) {
  const idx = header.playerCarIndex;
  if (idx >= MAX_CARS) return null;
  const r = new Reader(buffer, HEADER_SIZE + idx * 42);
  return {
    tyresWear: [r.f32(), r.f32(), r.f32(), r.f32()],
    tyresDamage: [r.u8(), r.u8(), r.u8(), r.u8()],
    brakesDamage: [r.u8(), r.u8(), r.u8(), r.u8()],
    frontLeftWingDamage: r.u8(),
    frontRightWingDamage: r.u8(),
    rearWingDamage: r.u8(),
    floorDamage: r.u8(),
    diffuserDamage: r.u8(),
    sidepodDamage: r.u8(),
    drsFault: r.u8(),
    ersFault: r.u8(),
    gearBoxDamage: r.u8(),
    engineDamage: r.u8(),
    engineMGUHWear: r.u8(),
    engineESWear: r.u8(),
    engineCEWear: r.u8(),
    engineICEWear: r.u8(),
    engineMGUKWear: r.u8(),
    engineTCWear: r.u8(),
    engineBlown: r.u8(),
    engineSeized: r.u8(),
  };
}

function parseParticipants(buffer, header) {
  const r = new Reader(buffer, HEADER_SIZE);
  const numActiveCars = r.u8();
  const participants = [];
  for (let i = 0; i < MAX_CARS; i++) {
    const p = {
      aiControlled: r.u8(),
      driverId: r.u8(),
      networkId: r.u8(),
      teamId: r.u8(),
      myTeam: r.u8(),
      raceNumber: r.u8(),
      nationality: r.u8(),
      name: r.str(48),
      yourTelemetry: r.u8(),
      showOnlineNames: r.u8(),
      platform: r.u8(),
    };
    p.teamKey = TEAM_IDS[p.teamId] ?? null;
    if (i < numActiveCars) participants.push(p);
  }
  return { numActiveCars, participants };
}

function parseEvent(buffer, header) {
  const r = new Reader(buffer, HEADER_SIZE);
  const code = r.str(4);
  const details = {};
  if (code === 'FTLP') {
    details.vehicleIdx = r.u8();
    details.lapTime = r.f32();
  } else if (code === 'PENA') {
    details.penaltyType = r.u8();
    details.infringementType = r.u8();
    details.vehicleIdx = r.u8();
    details.otherVehicleIdx = r.u8();
    details.time = r.u8();
    details.lapNum = r.u8();
    details.placesGained = r.u8();
  } else if (code === 'SPTP') {
    details.vehicleIdx = r.u8();
    details.speed = r.f32();
    details.isOverallFastestInSession = r.u8();
    details.isDriverFastestInSession = r.u8();
    details.fastestVehicleIdxInSession = r.u8();
    details.fastestSpeedInSession = r.f32();
  } else if (code === 'RCWN') {
    details.vehicleIdx = r.u8();
  } else if (code === 'RDFL') {
    details.reason = r.u8();
  } else if (code === 'OVTK') {
    details.overtakingVehicleIdx = r.u8();
    details.beingOvertakenVehicleIdx = r.u8();
  } else if (code === 'STLG') {
    details.numLights = r.u8();
  }
  return { code, details };
}

function parseSessionHistory(buffer, header) {
  const r = new Reader(buffer, HEADER_SIZE);
  const carIdx = r.u8();
  const numLaps = r.u8();
  const numTyreStints = r.u8();
  const bestLapTimeLapNum = r.u8();
  const bestSector1LapNum = r.u8();
  const bestSector2LapNum = r.u8();
  const bestSector3LapNum = r.u8();
  const lapHistory = [];
  for (let i = 0; i < 100; i++) {
    const lap = {
      lapTimeMs: r.u32(),
      sector1Ms: r.u16(),
      sector1Min: r.u8(),
      sector2Ms: r.u16(),
      sector2Min: r.u8(),
      sector3Ms: r.u16(),
      sector3Min: r.u8(),
      validFlags: r.u8(),
    };
    lap.sector1TimeMs = lap.sector1Min * 60000 + lap.sector1Ms;
    lap.sector2TimeMs = lap.sector2Min * 60000 + lap.sector2Ms;
    lap.sector3TimeMs = lap.sector3Min * 60000 + lap.sector3Ms;
    if (i < numLaps) lapHistory.push(lap);
    // Note: the spec reuses the sector1 minute field for sector 2 in the
    // published table; the canonical layout is 14 bytes and is parsed as above.
  }
  const tyreStints = [];
  for (let i = 0; i < 8; i++) {
    const stint = { endLap: r.u8(), actualCompound: r.u8(), visualCompound: r.u8() };
    if (i < numTyreStints) tyreStints.push(stint);
  }
  if (carIdx !== header.playerCarIndex) return null;
  return {
    carIdx, numLaps, numTyreStints,
    bestLapTimeLapNum, bestSector1LapNum, bestSector2LapNum, bestSector3LapNum,
    lapHistory, tyreStints,
  };
}

function parseTyreSets(buffer, header) {
  const r = new Reader(buffer, HEADER_SIZE);
  const carIdx = r.u8();
  if (carIdx !== header.playerCarIndex) return null;
  const sets = [];
  for (let i = 0; i < 20; i++) {
    sets.push({
      actualTyreCompound: r.u8(),
      visualTyreCompound: r.u8(),
      wear: r.u8(),
      available: r.u8(),
      recommendedSession: r.u8(),
      lifeSpan: r.u8(),
      usableLife: r.u8(),
      lapDeltaTime: r.i16(),
      fitted: r.u8(),
    });
  }
  const fittedIdx = r.u8();
  return { carIdx, sets, fittedIdx };
}

const PARSERS = {
  1: parseSession,
  2: parseLapData,
  4: parseParticipants,
  5: parseCarSetup,
  6: parseCarTelemetry,
  7: parseCarStatus,
  10: parseCarDamage,
  11: parseSessionHistory,
  12: parseTyreSets,
};

export function parsePacket(buffer) {
  try {
    const header = parseHeader(buffer);
    const adapter = FORMATS.get(header.packetFormat);
    if (!adapter) {
      return { header, unsupported: true, message: `未支持的 UDP 格式 ${header.packetFormat}（请将游戏设置为 2023）` };
    }
    if (header.packetId === 3) {
      return { header, packet: 'event', data: parseEvent(buffer, header) };
    }
    const parser = PARSERS[header.packetId];
    if (!parser) return { header, packet: `id${header.packetId}`, data: null };
    const data = parser(buffer, header);
    return { header, packet: PACKET_NAMES[header.packetId] ?? `id${header.packetId}`, data };
  } catch (err) {
    return { error: err.message };
  }
}

const PACKET_NAMES = {
  0: 'motion', 1: 'session', 2: 'lapData', 3: 'event', 4: 'participants',
  5: 'carSetups', 6: 'carTelemetry', 7: 'carStatus', 8: 'finalClassification',
  9: 'lobbyInfo', 10: 'carDamage', 11: 'sessionHistory', 12: 'tyreSets',
  13: 'motionEx',
};

const FORMATS = new Map();

export function registerFormat(format, adapter) {
  FORMATS.set(Number(format), adapter);
}

export function supportedFormats() {
  return [...FORMATS.keys()];
}

registerFormat(2023, {
  name: 'F1 23',
  headerSize: HEADER_SIZE,
  packetSizes: PACKET_SIZES_2023,
  status: 'active',
});

// Future titles: add a registerFormat(2024, {...}) / registerFormat(2025, {...})
// adapter with the same parsePacket(buffer) contract. The UI and state layer do
// not depend on packet offsets, so only this file changes.
export { PACKET_SIZES_2023, TRACK_IDS, TEAM_IDS, COMPOUNDS };
