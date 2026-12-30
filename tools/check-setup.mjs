import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateSetup } from '../shared/setup/model.js';
import { optimizeSetup } from '../shared/setup/optimizer.js';
import { setupFromBaseline } from '../shared/setup/params.js';
import { diagnoseSymptom } from '../shared/setup/diagnose.js';

const root = resolve(import.meta.dirname, '..');
const load = async (f) => JSON.parse(await readFile(resolve(root, 'data', f), 'utf8'));
const [profiles, tracksData, carsData, baselines] = await Promise.all([
  load('game-profiles.json'), load('tracks.json'), load('cars.json'), load('baselines.json'),
]);
const profile = profiles.profiles.find((p) => p.id === 'f1-23');
const track = tracksData.tracks.find((t) => t.id === 'bahrain');
const car = carsData.cars.find((c) => c.id === 'redbull');
const baseline = setupFromBaseline(profile, baselines.tracks[track.id].dry);
const driver = { experience: 70, brakingAggression: 50, trailBraking: 60, throttleAggression: 50, smoothness: 70, kerbUse: 50, consistency: 75, tyreManagement: 70, preferredBalance: 0 };

const context = { profile, setup: baseline, baseline, baselineData: baselines.tracks[track.id].dry, track, car, driver, conditions: { wetness: 0, sessionType: 'race', fuel: 70 }, objective: 'race' };
console.log('baseline score', evaluateSetup(context).score, evaluateSetup(context).lapPenalty, evaluateSetup(context).metrics);
const result = optimizeSetup(context, {});
console.log('source', result.source, 'gain', result.gain, 'score', result.evaluation.score, 'conf', result.confidence);
console.log('changes', result.changes.map((c) => `${c.id} ${c.from}->${c.to}`).join(', '));
console.log('sensitivity', result.sensitivity.slice(0, 5));
console.log('warnings', result.warnings);
console.log('metrics', result.evaluation.metrics);
console.log('diagnose', diagnoseSymptom(profile, baseline, 'understeerSlow', 1));
const wetBaseline = setupFromBaseline(profile, baselines.tracks[track.id].wet);
const wetContext = { ...context, setup: wetBaseline, baseline: wetBaseline, conditions: { wetness: 0.7, sessionType: 'race', fuel: 70 }, objective: 'wet' };
const wetResult = optimizeSetup(wetContext, {});
console.log('WET source', wetResult.source, 'gain', wetResult.gain, 'changes', wetResult.changes.map((c) => `${c.id} ${c.from}->${c.to}`).join(', '));
