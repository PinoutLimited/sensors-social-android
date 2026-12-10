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

/** GET http://<host><path> through native HTTP; JSON is parsed unless as = "text". */
async function deviceGet(host, path, { timeout = 4000, as = "json" } = {}) {
  if (!isLocalHost(host)) throw new Error("Not an address on this Wi-Fi");
  const H = typeof window !== "undefined" && window.Capacitor?.Plugins?.CapacitorHttp;
  if (!H) throw new Error("Works in the phone app only");
  const r = await H.request({ method: "GET", url: `http://${host}${path}`, connectTimeout: timeout, readTimeout: timeout, responseType: "text" });
  if (r.status !== 200) throw new Error("HTTP " + r.status);
  if (as === "text") return typeof r.data === "string" ? r.data : JSON.stringify(r.data);
  return typeof r.data === "string" ? JSON.parse(r.data) : r.data;
}

if (typeof module !== "undefined") module.exports = { isLocalHost, localHostOf, liveData, statusAddress };
