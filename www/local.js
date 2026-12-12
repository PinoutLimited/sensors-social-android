/* Altruist devices on the phone's own Wi-Fi. The WebView runs on https://localhost, so a device's
 * http://192.168.x.x pages are mixed content and CORS-blocked for fetch(); requests go through the
 * native CapacitorHttp plugin instead (no CORS, cleartext allowed only for local hosts — see
 * android/app/src/main/res/xml/network_security_config.xml and NSAllowsLocalNetworking in Info.plist).
 * The pure functions at the bottom are covered by npm test. */
"use strict";

const PRIVATE_V4 = [/^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./];
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

/** A host the app may reach over plain HTTP: a private IPv4 address or an mDNS name. */
function isLocalHost(host) {
  const h = String(host || "").trim().toLowerCase().replace(/\.$/, "");
  const m = h.match(IPV4);
  if (m) return m.slice(1).every((n) => +n <= 255) && PRIVATE_V4.some((r) => r.test(h));
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.local$/.test(h);
}

/** What the user typed or pasted (an IP, a .local name, a URL) → a bare host, or "" if not local. */
function localHostOf(text) {
  let s = String(text || "").trim();
  try { if (/^https?:\/\//i.test(s)) s = new URL(s).hostname; } catch { return ""; }
  s = s.replace(/[/:].*$/, "");
  return isLocalHost(s) ? s.toLowerCase().replace(/\.$/, "") : "";
}

/* data.json lists values as "<sensor>_<type>" (webserver/pages/dataJSON.cpp): SCD4x_co2, SDS_P1,
 * BME280_pressure, PCBA_noiseAvg… The map keys below are the ones RoSeMAN rows carry, so live values
 * go through the same normalizeData, scales and formatting as the map's. Temperature and humidity:
 * the firmware sends the SCD4x pair to the map when there is one (message_formatter.cpp), so do we. */
const LIVE_TYPES = { P1: "pm10", P2: "pm25", co2: "co2", noiseAvg: "noiseavg", noiseMax: "noisemax",
  temperature: "temperature", humidity: "humidity", pressure: "pressure" };
const CLIMATE_FIRST = ["SCD4x", "BME680", "BME280", "BMP280"];

/** /data.json body → { software, board (chip id), data: { pm25, co2, … } } with numbers only, or null. */
function liveData(body) {
  let j = body;
  if (typeof j === "string") { try { j = JSON.parse(j); } catch { return null; } }
  const vals = Array.isArray(j?.sensordatavalues) ? j.sensordatavalues : null;
  if (!vals) return null;
  const data = {};
  const climateFrom = {};
  for (const { value_type: vt, value } of vals) {
    const i = String(vt || "").indexOf("_");
    if (i < 1) continue;
    const sensor = vt.slice(0, i), key = LIVE_TYPES[vt.slice(i + 1)];
    const n = Number(value);
    if (!key || value === "" || value == null || !Number.isFinite(n)) continue;
    if (key === "temperature" || key === "humidity") {
      const rank = (s) => { const r = CLIMATE_FIRST.indexOf(s); return r < 0 ? CLIMATE_FIRST.length : r; };
      if (key in climateFrom && rank(climateFrom[key]) <= rank(sensor)) continue;
      climateFrom[key] = sensor;
    } else if (key in data) continue;
    data[key] = n;
  }
  return { software: String(j.software_version || ""), board: String(j.sensor_id || ""), data };
}

/** The sensor address on the device's open /status page, for devices whose /device-info.json sits
 * behind the web password (or firmware without it). The page labels it "Robonomics address". */
function statusAddress(html) {
  const text = String(html || "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
  const m = text.match(/Robonomics address\s*:?\s*([1-9A-HJ-NP-Za-km-z]{46,48})(?![1-9A-HJ-NP-Za-km-z])/);
  return m ? m[1] : "";
}

/** GET http://<host><path> through native HTTP; JSON is parsed unless as = "text", or "full" for
 * { text, headers } with lower-case header names. */
async function deviceGet(host, path, { timeout = 4000, as = "json" } = {}) {
  if (!isLocalHost(host)) throw new Error("Not an address on this Wi-Fi");
  const H = typeof window !== "undefined" && window.Capacitor?.Plugins?.CapacitorHttp;
  if (!H) throw new Error("Works in the phone app only");
  const r = await H.request({ method: "GET", url: `http://${host}${path}`, connectTimeout: timeout, readTimeout: timeout, responseType: "text" });
  if (r.status !== 200) throw Object.assign(new Error("HTTP " + r.status), { status: r.status });
  if (as === "full") {
    const h = Object.fromEntries(Object.entries(r.headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
    return { text: typeof r.data === "string" ? r.data : "", headers: h };
  }
  if (as === "text") return typeof r.data === "string" ? r.data : JSON.stringify(r.data);
  return typeof r.data === "string" ? JSON.parse(r.data) : r.data;
}

/** Insight or Urban, from what the device says about itself: the default hostname carries the model
 * (altruist-insight-6164.local); a renamed one doesn't, then CO₂ without PM means Insight and PM means
 * Urban. "" when neither tells (a fresh device before its first measurement). */
function modelFromDevice(hostname, data) {
  const h = String(hostname || "").toLowerCase();
  if (h.includes("insight")) return "insight";
  if (h.includes("urban")) return "urban";
  const ks = Object.keys(data || {});
  if (ks.includes("pm25") || ks.includes("pm10")) return "urban";
  if (ks.includes("co2")) return "insight";
  return "";
}

/* ---------- history from an Insight's SD card (firmware: docs/local-history-api.md) ---------- */
/* Which folder and CSV column hold a map key, best first. Pressure is in Pa there, as in data.json. */
const HISTORY_SOURCES = {
  co2: [["SCD4x", "co2"]],
  temperature: [["SCD4x", "temperature"], ["BME680", "temperature"], ["BME280", "temperature"]],
  humidity: [["SCD4x", "humidity"], ["BME680", "humidity"], ["BME280", "humidity"]],
  pressure: [["BME680", "pressure"], ["BME280", "pressure"], ["BMP280", "pressure"]],
  pm10: [["SDS", "P1"]],
  pm25: [["SDS", "P2"]],
  noiseavg: [["ICS43434", "noiseAvg"]],
  noisemax: [["ICS43434", "noiseMax"]],
};

/** { folder, field, days: ["YYYY-MM-DD", …] } for a map key in /history/index.json, or null. */
function historySource(index, key) {
  if (!index?.card || !Array.isArray(index.sensors)) return null;
  for (const [folder, field] of HISTORY_SOURCES[key] || []) {
    const s = index.sensors.find((x) => x.name === folder && (x.fields || []).includes(field));
    if (s) return { folder, field, days: (s.days || []).map((d) => d.day).sort() };
  }
  return null;
}

/** Day files that can hold readings of [start, end] (epoch s): files are named by the device's local
 * date, so one day of margin each side covers any time zone. */
function historyDays(days, start, end) {
  const iso = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const lo = iso(start - 86400), hi = iso(end + 86400);
  return days.filter((d) => d >= lo && d <= hi);
}

/** [[timestamp, value], …] of one column from a day CSV. Header lines can repeat inside a file
 * (firmware #217) and columns are found by the latest header; a cut last line is skipped. */
function parseHistoryCsv(text, field) {
  const out = [];
  let col = -1;
  const lines = String(text || "").split("\n");
  if (!String(text).endsWith("\n")) lines.pop();
  for (const raw of lines) {
    const cells = raw.trim().split(",");
    if (cells[0] === "timestamp") { col = cells.indexOf(field); continue; }
    if (col < 1 || cells.length <= col) continue;
    const t = Number(cells[0]), v = Number(cells[col]);
    if (Number.isInteger(t) && t > 1.6e9 && cells[col] !== "" && Number.isFinite(v)) out.push([t, v]);
  }
  return out;
}

/** Device points only where the map has nothing within gap seconds: the map stays the source where
 * it has data, the device fills its holes. Both inputs sorted by time; result sorted. */
function fillGaps(mapPts, devPts, gap = 900) {
  const ts = mapPts.map((p) => p[0]);
  const near = (t) => {
    let lo = 0, hi = ts.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ts[m] < t) lo = m + 1; else hi = m; }
    return (lo < ts.length && ts[lo] - t <= gap) || (lo > 0 && t - ts[lo - 1] <= gap);
  };
  const added = devPts.filter((p) => !near(p[0]));
  return { points: [...mapPts, ...added].sort((a, b) => a[0] - b[0]), added: added.length };
}

if (typeof module !== "undefined") module.exports = { isLocalHost, localHostOf, liveData, statusAddress, modelFromDevice, historySource, historyDays, parseHistoryCsv, fillGaps };
