import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateSetup, predictedGain, metricsArray, objectiveWeights } from '../shared/setup/model.js';
import { optimizeSetup } from '../shared/setup/optimizer.js';
import { setupFromBaseline, getRange, clampParam, SETUP_PARAMS } from '../shared/setup/params.js';
import { diagnoseSymptom, applyDiagnosis } from '../shared/setup/diagnose.js';

const root = resolve(import.meta.dirname, '..');
const load = async (name) => JSON.parse(await readFile(resolve(root, 'data', name), 'utf8'));
const [tracksData, carsData, profiles, baselines] = await Promise.all([
  load('tracks.json'), load('cars.json'), load('game-profiles.json'), load('baselines.json'),
]);

const profile = profiles.profiles.find((p) => p.id === 'f1-23');
const track = tracksData.tracks.find((t) => t.id === 'bahrain');
const car = carsData.cars.find((c) => c.id === 'redbull');
const driver = {
  experience: 70, brakingAggression: 55, trailBraking: 65, throttleAggression: 55,
  smoothness: 70, kerbUse: 60, consistency: 75, tyreManagement: 70,
  preferredBalance: 0, assists: 20,
};
const baselineData = baselines.tracks[track.id].dry;
const wetBaselineData = baselines.tracks[track.id].wet;
const baseline = setupFromBaseline(profile, baselineData);
const wetBaseline = setupFromBaseline(profile, wetBaselineData);
const conditions = { wetness: 0, sessionType: 'race', trackTemp: 28, fuel: 70 };
const context = {
  profile, setup: baseline, baseline, baselineData, wetBaseline,
  track, car, driver, conditions, objective: 'race', calibration: { samples: 0 },
};

test('baseline evaluates inside legal setup ranges', () => {
  for (const param of SETUP_PARAMS) {
    const range = getRange(profile, param.id);
    assert.ok(baseline[param.id] >= range.min && baseline[param.id] <= range.max, param.id);
  }
  const evaluation = evaluateSetup(context);
  assert.ok(Number.isFinite(evaluation.score));
  assert.ok(evaluation.score > 0);
  assert.ok(evaluation.metrics.lowSpeed >= 0 && evaluation.metrics.lowSpeed <= 100);
  assert.equal(metricsArray(evaluation).length, 10);
});

test('optimizer improves or preserves score, respects locks and ranges', () => {
  const current = evaluateSetup(context);
  const result = optimizeSetup(context, { locked: ['frontWing'] });
  assert.equal(result.setup.frontWing, baseline.frontWing);
  for (const param of SETUP_PARAMS) {
    const range = getRange(profile, param.id);
    assert.ok(result.setup[param.id] >= range.min - 1e-9 && result.setup[param.id] <= range.max + 1e-9, param.id);
  }
  assert.ok(result.evaluation.score <= current.score + 1e-9);
  assert.ok(Number.isFinite(result.gain));
  assert.ok(result.changes.length <= 6);
  assert.ok(result.confidence >= 0 && result.confidence <= 100);
});

test('optimizer is deterministic for the same context', () => {
  const a = optimizeSetup(context, {});
  const b = optimizeSetup(context, {});
  assert.deepEqual(a.setup, b.setup);
  assert.equal(a.score ?? a.evaluation.score, b.score ?? b.evaluation.score);
});

test('wet conditions push ride height up and reduce diff lock', () => {
  const wetContext = {
    ...context,
    setup: baseline,
    conditions: { ...conditions, wetness: 0.7 },
    objective: 'wet',
  };
  const result = optimizeSetup(wetContext, {});
  assert.ok(result.setup.rearRide >= 40, `rear ride ${result.setup.rearRide}`);
  assert.ok(result.setup.diffOn <= wetBaseline.diffOn, `diffOn ${result.setup.diffOn}`);
  assert.ok(result.setup.frontRide >= baseline.frontRide, `front ride ${result.setup.frontRide}`);
});

test('more front wing increases downforce-related metrics and drag', () => {
  const more = evaluateSetup({ ...context, setup: { ...baseline, frontWing: clampParam(profile, 'frontWing', baseline.frontWing + 8) } });
  const less = evaluateSetup({ ...context, setup: { ...baseline, frontWing: clampParam(profile, 'frontWing', baseline.frontWing - 8) } });
  assert.ok(more.metrics.lowSpeed > less.metrics.lowSpeed);
  assert.ok(more.metrics.highSpeed >= less.metrics.highSpeed - 2);
  assert.ok(more.metrics.straightLine < less.metrics.straightLine);
});

test('symptom diagnosis returns bounded one-or-two-click changes', () => {
  const diagnosis = diagnoseSymptom(profile, baseline, 'understeerSlow', 1);
  assert.ok(diagnosis);
  assert.ok(diagnosis.changes.length >= 1 && diagnosis.changes.length <= 2);
  const next = applyDiagnosis(profile, baseline, diagnosis);
  for (const param of SETUP_PARAMS) {
    const range = getRange(profile, param.id);
    assert.ok(next[param.id] >= range.min && next[param.id] <= range.max);
  }
  assert.notDeepEqual(next, baseline);
});

test('short races increase the tyre-life weight in setup scoring', () => {
  const short = objectiveWeights('race', driver, 'race', 11.4);
  const full = objectiveWeights('race', driver, 'race', 1);
  assert.ok(short.tyre > full.tyre, `${short.tyre} vs ${full.tyre}`);
  const shortEval = evaluateSetup({ ...context, conditions: { ...conditions, raceWearScale: 11.4 } });
  const fullEval = evaluateSetup({ ...context, conditions: { ...conditions, raceWearScale: 1 } });
  assert.ok(shortEval.raceWearScale === 11.4);
  assert.ok(shortEval.weights.tyre > fullEval.weights.tyre);
});

test('preview game profiles are data-complete and usable by the engine', () => {
  for (const id of ['f1-24', 'f1-25']) {
    const preview = profiles.profiles.find((p) => p.id === id);
    assert.ok(preview, id);
    for (const param of SETUP_PARAMS) {
      const range = getRange(preview, param.id);
      assert.ok(Number.isFinite(range.min) && Number.isFinite(range.max) && range.step > 0, `${id}.${param.id}`);
    }
    const previewSetup = setupFromBaseline(preview, baselineData);
    const previewContext = {
      ...context,
      profile: preview,
      setup: previewSetup,
      baseline: previewSetup,
    };
    const result = optimizeSetup(previewContext, {});
    assert.ok(result.setup);
    for (const param of SETUP_PARAMS) {
      const range = getRange(preview, param.id);
      assert.ok(result.setup[param.id] >= range.min && result.setup[param.id] <= range.max, `${id}.${param.id}`);
    }
  }
});
