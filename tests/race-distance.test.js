import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  raceDistancePresets, normalizeRaceDistance, resolveRaceLaps, raceDistancePercent,
  raceDistanceLabel, raceDistanceFromLaps, raceWearScale, raceWearConfig,
} from '../shared/strategy/race-distance.js';

const root = resolve(import.meta.dirname, '..');
const load = async (name) => JSON.parse(await readFile(resolve(root, 'data', name), 'utf8'));
const [tracksData, profiles, tyres] = await Promise.all([
  load('tracks.json'), load('game-profiles.json'), load('tyres.json'),
]);

const track = tracksData.tracks.find((t) => t.id === 'bahrain');
const profile = profiles.profiles.find((p) => p.id === 'f1-23');
const presets = raceDistancePresets(profile);

test('race presets resolve to the expected lap counts', () => {
  assert.equal(resolveRaceLaps(track, { mode: 'full' }, presets), 57);
  assert.equal(resolveRaceLaps(track, { mode: 'half' }, presets), 29);
  assert.equal(resolveRaceLaps(track, { mode: 'quarter' }, presets), 14);
  assert.equal(resolveRaceLaps(track, { mode: 'five' }, presets), 5);
  assert.ok(Math.abs(raceDistancePercent(track, { mode: 'quarter' }, presets) - 14 / 57) < 1e-9);
});

test('custom race distance is clamped and legacy data falls back safely', () => {
  assert.equal(resolveRaceLaps(track, { mode: 'custom', laps: 500 }, presets), 200);
  assert.equal(resolveRaceLaps(track, { mode: 'custom', laps: 0 }, presets), 57);
  assert.equal(resolveRaceLaps(track, { mode: 'custom', laps: 28 }, presets), 28);
  assert.deepEqual(normalizeRaceDistance(null, presets), { mode: 'full', laps: null });
  assert.deepEqual(normalizeRaceDistance({ mode: 'nope' }, presets), { mode: 'full', laps: null });
  assert.deepEqual(normalizeRaceDistance({ laps: 12.6 }, presets), { mode: 'custom', laps: 13 });
});

test('labels and lap matching map game totalLaps back to presets', () => {
  assert.match(raceDistanceLabel(track, { mode: 'half' }, presets), /50%.*29 圈/);
  assert.equal(raceDistanceLabel(track, { mode: 'five' }, presets), '5 圈');
  assert.match(raceDistanceLabel(track, { mode: 'custom', laps: 28 }, presets), /自定义.*28 圈/);
  assert.deepEqual(raceDistanceFromLaps(track, 14, presets), { mode: 'quarter', laps: null });
  assert.deepEqual(raceDistanceFromLaps(track, 5, presets), { mode: 'five', laps: null });
  assert.deepEqual(raceDistanceFromLaps(track, 30, presets), { mode: 'custom', laps: 30 });
});

test('short races increase the tyre wear multiplier', () => {
  const config = raceWearConfig(profile, tyres);
  assert.equal(raceWearScale(track, 57, null, config), 1);
  assert.ok(Math.abs(raceWearScale(track, 29, null, config) - 57 / 29) < 1e-9);
  assert.ok(Math.abs(raceWearScale(track, 14, null, config) - 57 / 14) < 1e-9);
  assert.ok(Math.abs(raceWearScale(track, 5, null, config) - 57 / 5) < 1e-9);
  assert.equal(raceWearScale(track, 5, 8, config), 8);
  assert.equal(raceWearScale(track, 5, 999, config), 20);
  assert.equal(raceWearScale(track, 200, null, config), 1);
});
