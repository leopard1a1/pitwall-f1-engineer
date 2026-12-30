// Compile community F1 23 baseline setups from F1Laps meta pages.
// This is a one-off build-time helper; the app itself has no network dependency.
import { writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(__dirname, '..', 'data', 'baselines.json');

const TRACKS = [
  ['bahrain', '巴林', 'Sakhir'],
  ['saudi_arabia', '沙特阿拉伯', 'Jeddah'],
  ['australia', '澳大利亚', 'Albert Park'],
  ['azerbaijan', '阿塞拜疆', 'Baku'],
  ['miami', '迈阿密', 'Miami'],
  ['imola', '艾米利亚-罗马涅', 'Imola'],
  ['monaco', '摩纳哥', 'Monaco'],
  ['spain', '西班牙', 'Barcelona'],
  ['canada', '加拿大', 'Montreal'],
  ['austria', '奥地利', 'Red Bull Ring'],
  ['silverstone', '英国', 'Silverstone'],
  ['hungary', '匈牙利', 'Hungaroring'],
  ['spa', '比利时', 'Spa-Francorchamps'],
  ['netherlands', '荷兰', 'Zandvoort'],
  ['monza', '意大利', 'Monza'],
  ['singapore', '新加坡', 'Marina Bay'],
  ['japan', '日本', 'Suzuka'],
  ['qatar', '卡塔尔', 'Lusail'],
  ['usa', '美国', 'COTA'],
  ['mexico', '墨西哥', 'Mexico City'],
  ['brazil', '巴西', 'Interlagos'],
  ['las_vegas', '拉斯维加斯', 'Las Vegas'],
  ['abudhabi', '阿布扎比', 'Yas Marina'],
];

const LABEL_TO_KEY = {
  'Front Wing': 'frontWing',
  'Rear Wing': 'rearWing',
  'Differential On Throttle': 'diffOn',
  'Differential Off Throttle': 'diffOff',
  'Front Camber': 'frontCamber',
  'Rear Camber': 'rearCamber',
  'Front Toe': 'frontToe',
  'Rear Toe': 'rearToe',
  'Front Suspension': 'frontSusp',
  'Rear Suspension': 'rearSusp',
  'Front Anti-Roll Bar': 'frontArb',
  'Rear Anti-Roll Bar': 'rearArb',
  'Front Ride Height': 'frontRide',
  'Rear Ride Height': 'rearRide',
  'Brake Pressure': 'brakePressure',
  'Front Brake Bias': 'brakeBias',
  'Front Right Tyre Pressure': 'tyrePressureFR',
  'Front Left Tyre Pressure': 'tyrePressureFL',
  'Rear Right Tyre Pressure': 'tyrePressureRR',
  'Rear Left Tyre Pressure': 'tyrePressureRL',
};

const num = (raw) => {
  const cleaned = String(raw)
    .replace(/&nbsp;/g, ' ')
    .replace(/[%°]/g, '')
    .replace(/psi/gi, '')
    .replace(/[^\d.+-]/g, '')
    .trim();
  const n = Number.parseFloat(cleaned);
  return Number.isFinite(n) ? n : null;
};

function extractPairs(html) {
  const start = html.indexOf('The Setup You Need');
  if (start < 0) return [];
  const slice = html.slice(start);
  const re =
    /<dt[^>]*>([^<]+)<\/dt>[\s\S]*?<dd[^>]*class="[^"]*text-right[^"]*"[^>]*>\s*([^<]+?)\s*<\/dd>/g;
  const pairs = [];
  let m;
  while ((m = re.exec(slice))) {
    const label = m[1].replace(/&amp;/g, '&').trim();
    const key = LABEL_TO_KEY[label];
    if (key) pairs.push([key, num(m[2])]);
  }
  return pairs;
}

function toSetup(pairs, fallback = {}) {
  const setup = { ...fallback };
  for (const [key, value] of pairs) {
    if (value !== null) setup[key] = value;
  }
  return setup;
}

async function fetchWithRetry(url, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        headers: {
          'user-agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36',
        },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } catch (err) {
      if (i === tries - 1) throw err;
      await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
}

const out = {
  schemaVersion: 1,
  source: 'F1Laps F1 23 community meta setups (top 100 per track)',
  sourceUrl: 'https://www.f1laps.com/f1-23/setups/',
  fetchedAt: new Date().toISOString(),
  note: 'Community reference values, rounded to the nearest game click by the app. Not official data.',
  tracks: {},
};

for (const [slug, zh, circuit] of TRACKS) {
  const url = `https://www.f1laps.com/f1-23/setups/${slug}/meta/`;
  try {
    const html = await fetchWithRetry(url);
    const pairs = extractPairs(html);
    if (pairs.length < 20) {
      console.warn(`! ${slug}: only ${pairs.length} pairs`);
      continue;
    }
    const dryPairs = pairs.slice(0, 20);
    const wetPairs = pairs.slice(20, 40);
    out.tracks[slug] = {
      name: zh,
      circuit,
      dry: toSetup(dryPairs),
      wet: wetPairs.length >= 20 ? toSetup(wetPairs) : null,
    };
    console.log(
      `✓ ${slug.padEnd(14)} dry=${dryPairs.length} wet=${wetPairs.length} fw=${out.tracks[slug].dry.frontWing}`
    );
  } catch (err) {
    console.error(`✗ ${slug}: ${err.message}`);
  }
  await new Promise((r) => setTimeout(r, 120));
}

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8');
console.log(`\nWrote ${OUT} (${Object.keys(out.tracks).length} tracks)`);
