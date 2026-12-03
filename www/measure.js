/* Readings as the map reads them (sensors.social src/utils/pressureMmHg.js): older firmware sends
 * pressure in Pa (or Pa×100) and noise as noise_avg / noise_max. Normalised once, where rows arrive,
 * so every screen and the chart see mmHg and noiseavg / noisemax. Pure functions here (npm test). */
const PA_TO_MMHG = 1 / 133.3223684211;
const PASCAL_THRESHOLD = 3000;
const PASCAL_TIMES_100_THRESHOLD = 200000;

function pressureToMmHg(value) {
  const n = Number(value);
  if (typeof value === "string" || !Number.isFinite(n)) return value;
  let x = n;
  if (x > PASCAL_TIMES_100_THRESHOLD) x /= 100;
  if (x >= PASCAL_THRESHOLD) x *= PA_TO_MMHG;
  return x;
}

const NOISE_MAX = ["noisemax", "noise_max", "noiseMax", "dba_max", "dbamax", "noisemax_dba", "dba", "noise"];
const NOISE_AVG = ["noiseavg", "noise_avg", "noiseAvg", "dba_avg", "dbaavg", "noiseavg_dba"];
const firstOf = (data, keys) => keys.map((k) => data[k]).find((v) => v != null && v !== "");

function normalizeData(data) {
  if (!data || typeof data !== "object") return data;
  const out = { ...data };
  if (out.pressure != null) out.pressure = pressureToMmHg(out.pressure);
  if (out.noisemax == null) { const v = firstOf(out, NOISE_MAX); if (v != null) out.noisemax = v; }
  if (out.noiseavg == null) { const v = firstOf(out, NOISE_AVG); if (v != null) out.noiseavg = v; }
  return out;
}

/* Sensor ids: Robonomics addresses (SS58, start with 4) and the older 64-hex ids that about a third
 * of the map's sensors still report under. */
const SS58 = /^[1-9A-HJ-NP-Za-km-z]{46,48}$/;
const HEX_ID = /^(?:0x)?([0-9a-fA-F]{64})$/;
const HEX_IN_TEXT = /(?:^|[^0-9a-fA-Fx])(?:0x)?([0-9a-fA-F]{64})(?![0-9a-fA-F])/;

/** The canonical sensor id in s (lower-case hex without 0x), or null. */
function hexIdOf(s) {
  const m = String(s).trim().match(HEX_ID) || String(s).match(HEX_IN_TEXT);
  return m ? m[1].toLowerCase() : null;
}
const isSensorId = (s) => SS58.test(s) || HEX_ID.test(s);

/** Readings averaged into n equal buckets over [start, start+span): what the chart draws. */
function bucketize(pts, start, span, n) {
  const step = span / n;
  const buckets = Array.from({ length: n }, () => [0, 0]);
  for (const [t, v] of pts) {
    const i = Math.min(n - 1, Math.floor((t - start) / step));
    if (i >= 0) { buckets[i][0] += v; buckets[i][1]++; }
  }
  return buckets.map(([s, c], i) => (c ? [start + (i + 0.5) * step, s / c] : null));
}

/** Lowest / average / highest of the drawn line, so the numbers match the chart. */
function lineStats(series) {
  const vals = series.filter(Boolean).map((x) => x[1]);
  if (!vals.length) return null;
  return { lo: Math.min(...vals), avg: vals.reduce((a, b) => a + b, 0) / vals.length, hi: Math.max(...vals) };
}

if (typeof module !== "undefined") module.exports = { pressureToMmHg, normalizeData, hexIdOf, isSensorId, bucketize, lineStats };
