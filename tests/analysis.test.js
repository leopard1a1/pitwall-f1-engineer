import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { RaceAnalyzer } from '../shared/strategy/analysis.js';

const root = resolve(import.meta.dirname, '..');
const load = async (name) => JSON.parse(await readFile(resolve(root, 'data', name), 'utf8'));
const [tracksData, tyres] = await Promise.all([load('tracks.json'), load('tyres.json')]);
const track = tracksData.tracks.find((t) => t.id === 'bahrain');

function snapshot(lap, { wear, fuel, age = lap, compound = 'medium' } = {}) {
  return {
    player: { lap, lastLapMs: 96000 },
    session: { totalLaps: 57, trackLength: 5412, sc: false, wetness: 0 },
    car: { fuel, fuelCapacity: 110, fuelRemainingLaps: 30 },
    tyres: {
      weekendRole: compound,
      ageLaps: age,
      wear: [wear, wear, wear, wear],
      wearAvg: wear,
      compound: { id: 'C2', role: 'medium' },
    },
  };
}

function makeAnalyzer() {
  return new RaceAnalyzer({ track, tyresData: tyres, raceLaps: 57, raceWearScale: 4, degFactor: 1 });
}

test('telemetry samples produce tyre and fuel rates', () => {
  const analyzer = makeAnalyzer();
  let analysis = null;
  for (let lap = 1; lap <= 6; lap++) {
    analysis = analyzer.ingest(snapshot(lap, { wear: lap * 1.2, fuel: 50 - lap * 1.6 }));
  }
  assert.equal(analysis.source, 'telemetry');
  assert.ok(Math.abs(analysis.tyres.wearPerLap - 1.2) < 1e-6);
  assert.ok(Math.abs(analysis.fuel.burnPerLap - 1.6) < 1e-6);
  assert.ok(Math.abs(analysis.tyres.wearAvg - 7.2) < 1e-6);
  assert.equal(analysis.fuel.current, 40.4);
  assert.ok(analysis.fuel.margin < 0);
  assert.ok(analysis.fuel.savingPerLap > 0);
  assert.ok(analysis.tyres.lapsToCliff >= 0);
  assert.ok(analysis.confidence > 0);
});

test('a compound change starts a new stint instead of blending wear', () => {
  const analyzer = makeAnalyzer();
  for (let lap = 1; lap <= 4; lap++) {
    analyzer.ingest(snapshot(lap, { wear: lap * 1, fuel: 50 - lap * 1.5 }));
  }
  const afterPit = analyzer.ingest(snapshot(5, {
    wear: 0.5, fuel: 43, age: 1, compound: 'hard',
  }));
  assert.equal(afterPit.tyres.compound, 'hard');
  assert.ok(afterPit.samples >= 1);
  assert.ok(afterPit.tyres.wearPerLap > 0);
  assert.ok(afterPit.tyres.wearPerLap < 1, `fresh hard wear rate ${afterPit.tyres.wearPerLap}`);
});

test('manual analysis works without telemetry and honours manual rates', () => {
  const analyzer = new RaceAnalyzer({ track, tyresData: tyres, raceLaps: 57, raceWearScale: 1, degFactor: 1 });  const analysis = analyzer.analyzeManual({
    lap: 20, totalLaps: 57, compound: 'medium', tyreAge: 20, tyreWear: 40,
    fuel: 30, wearPerLap: 2, fuelPerLap: 1.5,
  });
  assert.equal(analysis.source, 'manual');
  assert.equal(analysis.tyres.wearPerLap, 2);
  assert.equal(analysis.fuel.burnPerLap, 1.5);
  assert.ok(Math.abs(analysis.fuel.fuelToFinish - 55.5) < 1e-9);
  assert.ok(Math.abs(analysis.fuel.margin + 25.5) < 1e-9);
  assert.ok(Math.abs(analysis.fuel.savingPerLap - 25.5 / 37) < 1e-9);
  assert.equal(analysis.tyres.status, 'ok');
});

test('setManual switches the analyzer to manual values', () => {
  const analyzer = makeAnalyzer();
  analyzer.ingest(snapshot(1, { wear: 2, fuel: 50 }));
  const manual = analyzer.setManual({
    lap: 20, totalLaps: 57, compound: 'hard', tyreAge: 10, tyreWear: 30,
    fuel: 25, wearPerLap: 1.4, fuelPerLap: 1.7,
  });
  assert.equal(manual.source, 'manual');
  assert.equal(manual.tyres.wearPerLap, 1.4);
  assert.equal(manual.fuel.burnPerLap, 1.7);
  assert.equal(manual.fuel.current, 25);
  const auto = analyzer.setManual(null);
  assert.notEqual(auto.source, 'manual');
});

test('no samples fall back to the model', () => {
  const analysis = makeAnalyzer().compute();
  assert.equal(analysis.source, 'model');
  assert.equal(analysis.confidence, 0);
  assert.equal(analysis.tyres, null);
  assert.equal(analysis.fuel, null);
});
