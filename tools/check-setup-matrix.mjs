import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateSetup } from '../shared/setup/model.js';
import { optimizeSetup } from '../shared/setup/optimizer.js';
import { setupFromBaseline } from '../shared/setup/params.js';

const root = resolve(import.meta.dirname, '..');
const load = async (f) => JSON.parse(await readFile(resolve(root, 'data', f), 'utf8'));
const [profiles, tracksData, carsData, baselines] = await Promise.all([
  load('game-profiles.json'), load('tracks.json'), load('cars.json'), load('baselines.json'),
]);
const profile = profiles.profiles.find((p) => p.id === 'f1-23');
const driver = { experience: 70, brakingAggression: 55, trailBraking: 65, throttleAggression: 55, smoothness: 70, kerbUse: 60, consistency: 75, tyreManagement: 70, preferredBalance: 0 };

for (const trackId of ['bahrain', 'monza', 'monaco', 'spa', 'singapore']) {
  const track = tracksData.tracks.find((t) => t.id === trackId);
  const car = carsData.cars.find((c) => c.id === 'redbull');
  const baseline = setupFromBaseline(profile, baselines.tracks[trackId].dry);
  for (const objective of ['qualifying', 'race', 'tyreSave']) {
    const context = { profile, setup: baseline, baseline, baselineData: baselines.tracks[trackId].dry, track, car, driver, conditions: { wetness: 0, sessionType: objective === 'qualifying' ? 'qualifying' : 'race', fuel: 60 }, objective };
    const t0 = performance.now();
    const result = optimizeSetup(context, {});
    const ms = performance.now() - t0;
    console.log(`\n${trackId} ${objective} ${ms.toFixed(0)}ms gain=${result.gain.toFixed(3)} changes=${result.changes.length}`);
    console.log(result.changes.map((c) => `${c.id}:${c.from}->${c.to}`).join(' '));
    console.log('metrics', Object.fromEntries(Object.entries(result.evaluation.metrics).map(([k, v]) => [k, Math.round(v)])));
  }
}
