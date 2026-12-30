import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateSetup } from '../shared/setup/model.js';
import { setupFromBaseline } from '../shared/setup/params.js';
import { buildRacePlans, formatPlanTime } from '../shared/strategy/planner.js';
import { replanRace } from '../shared/strategy/replan.js';

const root = resolve(import.meta.dirname, '..');
const load = async (name) => JSON.parse(await readFile(resolve(root, 'data', name), 'utf8'));
const [tracksData, carsData, profiles, baselines, tyres] = await Promise.all([
  load('tracks.json'), load('cars.json'), load('game-profiles.json'), load('baselines.json'), load('tyres.json'),
]);

const profile = profiles.profiles.find((p) => p.id === 'f1-23');
const track = tracksData.tracks.find((t) => t.id === 'bahrain');
const car = carsData.cars.find((c) => c.id === 'redbull');
const driver = {
  experience: 70, brakingAggression: 55, trailBraking: 65, throttleAggression: 55,
  smoothness: 70, kerbUse: 60, consistency: 75, tyreManagement: 70,
  preferredBalance: 0, assists: 20,
};
const setup = setupFromBaseline(profile, baselines.tracks.bahrain.dry);
const setupEval = evaluateSetup({
  profile, setup, track, car, driver,
  conditions: { wetness: 0, sessionType: 'race', fuel: 60 }, objective: 'race',
});

function makePlan(overrides = {}) {
  return buildRacePlans({
    track, car, driver, setupEval, tyresData: tyres,
    totalLaps: track.laps, risk: 0.5, mandatoryStop: true,
    wetness: 0, rainChance: 0.1, ...overrides,
  });
}

test('race planner returns valid contiguous stints', () => {
  const result = makePlan();
  assert.ok(result.plans.length >= 1);
  assert.ok(result.best);
  for (const plan of result.plans) {
    assert.ok(plan.stints.length >= 2);
    assert.equal(plan.stints[0].startLap, 0);
    assert.equal(plan.stints[plan.stints.length - 1].endLap, track.laps);
    for (let i = 1; i < plan.stints.length; i++) {
      assert.equal(plan.stints[i].startLap, plan.stints[i - 1].endLap);
    }
    const roles = new Set(plan.stints.map((s) => s.role));
    assert.ok(roles.size >= 2, 'mandatory two compounds');
    assert.ok(plan.pitLaps.every((lap, i) => i === 0 || lap > plan.pitLaps[i - 1]));
    assert.ok(plan.totalTime > 0);
    assert.ok(plan.fuelStart <= 110);
    assert.ok(plan.monteCarlo.p10 <= plan.monteCarlo.p50);
    assert.ok(plan.monteCarlo.p50 <= plan.monteCarlo.p90);
  }
  assert.ok(formatPlanTime(result.best.totalTime).includes(':'));
});

test('wet race planner uses wet compounds and no mandatory dry stop', () => {
  const result = makePlan({ wetness: 0.8, rainChance: 0.8, mandatoryStop: true });
  assert.ok(result.plans.length >= 1);
  for (const plan of result.plans) {
    for (const stint of plan.stints) assert.ok(['inter', 'wet'].includes(stint.role), stint.role);
  }
});

test('sprint planner allows a short race', () => {
  const result = makePlan({ totalLaps: 19, sprint: true, mandatoryStop: false });
  assert.equal(result.ctx.totalLaps, 19);
  assert.ok(result.best.stints[result.best.stints.length - 1].endLap === 19);
});

test('short races stay contiguous and scale tyre wear', () => {
  for (const laps of [5, 14, 29, 57]) {
    const result = makePlan({ totalLaps: laps, mandatoryStop: laps > 5, raceWearScale: 57 / laps });
    assert.equal(result.ctx.totalLaps, laps);
    assert.equal(result.ctx.raceWearScale, 57 / laps);
    assert.ok(result.ctx.raceKm > 0);
    for (const plan of result.plans) {
      assert.equal(plan.stints[0].startLap, 0);
      assert.equal(plan.stints[plan.stints.length - 1].endLap, laps);
      for (let i = 1; i < plan.stints.length; i++) {
        assert.equal(plan.stints[i].startLap, plan.stints[i - 1].endLap);
        assert.ok(plan.stints[i].endLap > plan.stints[i].startLap);
      }
      assert.ok(plan.fuelStart <= 110);
    }
  }
});

test('five-lap race can be planned with or without a mandatory stop', () => {
  const stop = makePlan({ totalLaps: 5, mandatoryStop: true, raceWearScale: 11.4 });
  assert.ok(stop.plans.length >= 1);
  assert.ok(stop.best.stints.length >= 2);
  assert.ok(stop.best.pitLaps.every((lap) => lap >= 1 && lap < 5));

  const noStop = makePlan({ totalLaps: 5, mandatoryStop: false, raceWearScale: 11.4 });
  assert.ok(noStop.plans.length >= 1);
  assert.ok(noStop.best.stints.length >= 1);
  assert.equal(noStop.best.stints[noStop.best.stints.length - 1].endLap, 5);

  const oneLap = makePlan({ totalLaps: 1, mandatoryStop: true, raceWearScale: 57 });
  assert.ok(oneLap.plans.length >= 1);
  assert.equal(oneLap.best.stints[oneLap.best.stints.length - 1].endLap, 1);
});

test('replan returns actions and alerts from current state', () => {
  const plan = makePlan();
  const state = {
    lap: 20, totalLaps: track.laps, position: 4,
    compound: 'medium', tyreAge: 20, tyreWear: 62, fuel: 45,
    gapAhead: 4, gapBehind: 2, wetness: 0, sc: false, damage: 0,
  };
  const result = replanRace({
    track, car, driver, setupEval, tyresData: tyres, state,
    activePlan: plan.best, risk: 0.5, mandatoryStop: true,
  });
  assert.ok(result.actions.length >= 1);
  assert.ok(result.best);
  assert.ok(Array.isArray(result.alerts));
  assert.ok(result.best.totalTime > 0);
  assert.ok(result.stay.totalTime > 0);
  assert.ok(result.actions.every((a) => Number.isFinite(a.score)));
});

test('critical tyre wear and wet track raise alerts', () => {
  const plan = makePlan();
  const worn = replanRace({
    track, car, driver, setupEval, tyresData: tyres,
    state: {
      lap: 30, totalLaps: track.laps, compound: 'medium', tyreAge: 32, tyreWear: 92,
      fuel: 30, gapAhead: 4, wetness: 0, sc: false, damage: 0,
    },
    activePlan: plan.best, risk: 0.5,
  });
  assert.ok(worn.alerts.some((a) => a.id === 'tyre-cliff'));

  const wet = replanRace({
    track, car, driver, setupEval, tyresData: tyres,
    state: {
      lap: 20, totalLaps: track.laps, compound: 'medium', tyreAge: 20, tyreWear: 60,
      fuel: 50, gapAhead: 4, wetness: 0.7, sc: false, damage: 0,
    },
    activePlan: plan.best, risk: 0.5,
  });
  assert.ok(wet.alerts.some((a) => a.id === 'rain-tyres'));
  assert.ok(wet.actions.length >= 1);
});
