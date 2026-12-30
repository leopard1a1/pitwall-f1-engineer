import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateSetup } from '../shared/setup/model.js';
import { setupFromBaseline } from '../shared/setup/params.js';
import { buildRacePlans } from '../shared/strategy/planner.js';
import { formatPlanTime } from '../shared/strategy/planner.js';

const root = resolve(import.meta.dirname, '..');
const load = async (f) => JSON.parse(await readFile(resolve(root, 'data', f), 'utf8'));
const [profiles, tracksData, carsData, baselines, tyresData] = await Promise.all([
  load('game-profiles.json'), load('tracks.json'), load('cars.json'), load('baselines.json'), load('tyres.json'),
]);
const profile = profiles.profiles.find((p) => p.id === 'f1-23');
const driver = { experience: 70, brakingAggression: 55, trailBraking: 65, throttleAggression: 55, smoothness: 70, kerbUse: 60, consistency: 75, tyreManagement: 70, preferredBalance: 0 };
for (const trackId of ['bahrain', 'monza', 'monaco', 'spa']) {
  const track = tracksData.tracks.find((t) => t.id === trackId);
  const car = carsData.cars.find((c) => c.id === 'redbull');
  const setup = setupFromBaseline(profile, baselines.tracks[trackId].dry);
  const setupEval = evaluateSetup({ profile, setup, track, car, driver, conditions: { wetness: 0, sessionType: 'race', fuel: 60 }, objective: 'race' });
  const t0 = performance.now();
  const result = buildRacePlans({ track, car, driver, setupEval, tyresData, totalLaps: track.laps, risk: 0.5, mandatoryStop: true });
  console.log(`\n${trackId} ${(performance.now() - t0).toFixed(0)}ms plans=${result.plans.length} best=${result.best.label} time=${formatPlanTime(result.best.totalTime)} fuel=${result.ctx.fuelStart.toFixed(1)}`);
  for (const p of result.plans) {
    console.log(`  ${p.label.padEnd(22)} time=${formatPlanTime(p.totalTime)} delta=${p.deltaToBest.toFixed(2)} risk=${(p.riskScore * 100).toFixed(0)}% pits=${p.pitLaps.join(',')} mc=${p.monteCarlo.p10.toFixed(0)}/${p.monteCarlo.p50.toFixed(0)}/${p.monteCarlo.p90.toFixed(0)} cliff=${(p.monteCarlo.cliffProbability * 100).toFixed(0)}%`);
    console.log('   stints', p.stints.map(s => `${s.role} ${s.startLap}-${s.endLap} ageEnd=${s.endAge} wear=${s.wear.toFixed(0)}`).join(' | '));
  }
}
