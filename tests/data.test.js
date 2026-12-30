import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { getRange, SETUP_PARAMS } from '../shared/setup/params.js';

const root = resolve(import.meta.dirname, '..');
const load = async (name) => JSON.parse(await readFile(resolve(root, 'data', name), 'utf8'));

const [tracksData, carsData, tyres, profiles, baselines] = await Promise.all([
  load('tracks.json'), load('cars.json'), load('tyres.json'), load('game-profiles.json'), load('baselines.json'),
]);

test('track database is complete and unique', () => {
  assert.ok(tracksData.tracks.length >= 22);
  const ids = new Set(tracksData.tracks.map((t) => t.id));
  assert.equal(ids.size, tracksData.tracks.length);
  for (const track of tracksData.tracks) {
    assert.ok(track.name && track.circuit && track.country);
    assert.ok(track.laps > 10 && track.laps < 100);
    assert.ok(track.lengthKm > 2 && track.lengthKm < 8);
    assert.equal(track.compounds.length, 3);
    for (const value of Object.values(track.demands)) {
      assert.ok(value >= 0 && value <= 100, `${track.id} demand ${value}`);
    }
    assert.ok(track.pitLoss >= 15 && track.pitLoss <= 30);
    assert.ok(track.scChance >= 0 && track.scChance <= 1);
    assert.ok(track.rainChance >= 0 && track.rainChance <= 1);
  }
});

test('cars and tyres have required fields', () => {
  assert.equal(carsData.cars.length, 10);
  for (const car of carsData.cars) {
    assert.ok(car.id && car.name && car.color);
    for (const key of ['power', 'downforce', 'drag', 'mechanical', 'braking', 'tyreLife']) {
      assert.ok(car.attributes[key] >= 0 && car.attributes[key] <= 100, `${car.id}.${key}`);
    }
  }
  assert.ok(tyres.compounds.length >= 7);
  const ids = new Set(tyres.compounds.map((c) => c.id));
  for (const id of ['C1', 'C2', 'C3', 'C4', 'C5', 'inter', 'wet']) assert.ok(ids.has(id), id);
});

test('game profiles define ranges for every setup parameter', () => {
  const profile = profiles.profiles.find((p) => p.id === 'f1-23');
  assert.ok(profile);
  assert.equal(profile.status, 'active');
  assert.equal(profile.udpPort, 20777);
  assert.ok(profile.raceDistances?.some((d) => d.id === 'quarter'));
  assert.ok(profile.raceWear?.mode === 'inverse');
  for (const param of SETUP_PARAMS) {
    const range = getRange(profile, param.id);
    assert.ok(Number.isFinite(range.min) && Number.isFinite(range.max) && range.step > 0, param.id);
    assert.ok(range.max > range.min, param.id);
  }
});

test('tyres expose a race-length wear multiplier configuration', () => {
  assert.ok(tyres.raceWear);
  assert.ok(tyres.raceWear.min >= 1);
  assert.ok(tyres.raceWear.max >= tyres.raceWear.min);
});

test('community baselines cover every track and stay inside the F1 23 setup ranges', () => {
  const profile = profiles.profiles.find((p) => p.id === 'f1-23');
  assert.equal(Object.keys(baselines.tracks).length, tracksData.tracks.length);
  for (const track of tracksData.tracks) {
    const entry = baselines.tracks[track.id];
    assert.ok(entry?.dry, `${track.id} dry baseline`);
    for (const param of SETUP_PARAMS) {
      const value = entry.dry[param.id];
      const range = getRange(profile, param.id);
      assert.ok(Number.isFinite(value), `${track.id}.${param.id} missing`);
      assert.ok(value >= range.min - 1e-6 && value <= range.max + 1e-6, `${track.id}.${param.id} ${value} outside ${range.min}-${range.max}`);
    }
  }
});
