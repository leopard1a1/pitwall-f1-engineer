import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { evaluateSetup } from '../shared/setup/model.js';
import { setupFromBaseline } from '../shared/setup/params.js';
import { buildRacePlans, formatPlanTime } from '../shared/strategy/planner.js';
import { replanRace } from '../shared/strategy/replan.js';

const root = resolve(import.meta.dirname, '..');
const load = async (f) => JSON.parse(await readFile(resolve(root, 'data', f), 'utf8'));
const [profiles, tracksData, carsData, baselines, tyresData] = await Promise.all([
  load('game-profiles.json'), load('tracks.json'), load('cars.json'), load('baselines.json'), load('tyres.json'),
]);
const profile = profiles.profiles.find((p) => p.id === 'f1-23');
const driver = { experience: 70, brakingAggression: 55, trailBraking: 65, throttleAggression: 55, smoothness: 70, kerbUse: 60, consistency: 75, tyreManagement: 70, preferredBalance: 0 };
const track = tracksData.tracks.find((t) => t.id === 'bahrain');
const car = carsData.cars.find((c) => c.id === 'redbull');
const setup = setupFromBaseline(profile, baselines.tracks[track.id].dry);
const setupEval = evaluateSetup({ profile, setup, track, car, driver, conditions: { wetness: 0, sessionType: 'race', fuel: 60 }, objective: 'race' });
const plan = buildRacePlans({ track, car, driver, setupEval, tyresData, totalLaps: track.laps, risk: 0.5, mandatoryStop: true });
console.log('best', plan.best.label, formatPlanTime(plan.best.totalTime), plan.best.pitLaps, plan.best.stints.map(s => `${s.role} ${s.startLap}-${s.endLap}`));
const state = { lap: 20, totalLaps: track.laps, position: 4, compound: 'medium', tyreAge: 20, tyreWear: 62, fuel: 45, gapAhead: 4.2, gapBehind: 2.1, wetness: 0, sc: false, damage: 5 };
const result = replanRace({ track, car, driver, setupEval, tyresData, state, activePlan: plan.best, risk: 0.5, mandatoryStop: true });
console.log('summary', result.summary);
console.log('alerts', result.alerts);
for (const a of result.actions) console.log(a.label, 'time', formatPlanTime(a.totalTime), 'gain', a.gain.toFixed(2), 'risk', (a.riskScore * 100).toFixed(0), 'score', a.score.toFixed(1));
// wet state
const wetState = { ...state, wetness: 0.7, tyreWear: 70 };
const wetResult = replanRace({ track, car, driver, setupEval, tyresData, state: wetState, activePlan: plan.best, risk: 0.5 });
console.log('wet summary', wetResult.summary, wetResult.alerts.map(a => a.title));
console.log('wet actions', wetResult.actions.slice(0, 4).map(a => a.label));
