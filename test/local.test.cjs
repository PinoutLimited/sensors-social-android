const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isLocalHost, localHostOf, liveData, statusAddress } = require("../www/local.js");

test("only private IPv4 and .local names count as local", () => {
  for (const h of ["192.168.16.19", "10.0.0.7", "172.16.1.1", "172.31.255.1", "169.254.3.4", "altruist-insight-6164.local", "altruist-oscar.local."])
    assert.equal(isLocalHost(h), true, h);
  for (const h of ["8.8.8.8", "172.32.0.1", "192.168.1.300", "roseman.robonomics.network", "local", "", "evil.local.example.com"])
    assert.equal(isLocalHost(h), false, h);
});

test("typed or pasted addresses become a bare local host", () => {
  assert.equal(localHostOf(" 192.168.16.19 "), "192.168.16.19");
  assert.equal(localHostOf("http://192.168.13.46/config"), "192.168.13.46");
  assert.equal(localHostOf("Altruist-Oscar.local:80"), "altruist-oscar.local");
  assert.equal(localHostOf("https://sensors.social/"), "");
});

// /data.json of the living-room Insight, 10 Dec 2026 (firmware R-INS_2026-12-testing+2fa5c09)
const INSIGHT = '{"software_version":"R-INS_2026-12-testing+2fa5c09", "sensor_id":"206EF1146164", "sensordatavalues":[{"value_type":"signal","value":"-48"},{"value_type":"SCD4x_co2","value":"968"},{"value_type":"SCD4x_temperature","value":"24.91348"},{"value_type":"SCD4x_humidity","value":"40.96832"},{"value_type":"BME680_temperature","value":"23.56156"},{"value_type":"BME680_pressure","value":"102025"},{"value_type":"BME680_humidity","value":"43.38492"},{"value_type":"BME680_voc_phrase","value":"detected in air (low)"},{"value_type":"BME680_voc_ppb","value":"375"}]}';
// /data.json of an office Urban, 10 Dec 2026
const URBAN = '{"software_version":"R-URB_2026-11.02-testing+9e205bd", "sensor_id":"1051DB010F3C", "sensordatavalues":[{"value_type":"signal","value":"-83"},{"value_type":"BME280_humidity","value":"48.0293"},{"value_type":"BME280_temperature","value":"17.24023"},{"value_type":"BME280_pressure","value":"101599"},{"value_type":"PCBA_noiseMax","value":"53"},{"value_type":"PCBA_noiseAvg","value":"50"},{"value_type":"SDS_P1","value":"3.75"},{"value_type":"SDS_P2","value":"2.25"}]}';

test("Insight data.json: CO₂, SCD4x climate as the firmware sends to the map, pressure in Pa", () => {
  const l = liveData(INSIGHT);
  assert.equal(l.software, "R-INS_2026-12-testing+2fa5c09");
  assert.equal(l.board, "206EF1146164");
  assert.deepEqual(l.data, { co2: 968, temperature: 24.91348, humidity: 40.96832, pressure: 102025 });
});

test("Urban data.json: SDS P1/P2 are PM10/PM2.5, PCBA noise, BME280 climate", () => {
  assert.deepEqual(liveData(URBAN).data, { humidity: 48.0293, temperature: 17.24023, pressure: 101599, noisemax: 53, noiseavg: 50, pm10: 3.75, pm25: 2.25 });
});

test("BME680 climate is used when there is no SCD4x, and bad bodies give null", () => {
  const j = { sensordatavalues: [{ value_type: "BME680_temperature", value: "21.5" }, { value_type: "SDS_P2", value: "" }] };
  assert.deepEqual(liveData(j).data, { temperature: 21.5 });
  assert.equal(liveData("<html>"), null);
  assert.equal(liveData({}), null);
});

test("sensor address from the open /status page", () => {
  // markup of the status page top bar, office Urban, 10 Dec 2026
  const html = "ta-copy='4FFsYZpSVHEcrud722XXNLJVF8eZEwNCDEytH3ihz8FEo4rg' data-copied='Copied'><span class='app-topbar__chip-addr-lbl'>Robonomics address</span><span class='app-topbar__chip-addr-val'>4FFsYZpSVHEcrud722XXNLJVF8eZEwNCDEytH3ihz8FEo4rg</span></button>";
  assert.equal(statusAddress(html), "4FFsYZpSVHEcrud722XXNLJVF8eZEwNCDEytH3ihz8FEo4rg");
  assert.equal(statusAddress("<p>Robonomics address Not Set</p>"), "");
});

const { historySource, historyDays, parseHistoryCsv, fillGaps } = require("../www/local.js");

// /history/index.json of the living-room Insight, firmware ea3ac9c, 10 Dec 2026 (fields shortened)
const INDEX = { format: "history1", card: true, sensors: [
  { name: "BME680", fields: ["temperature", "pressure", "humidity", "voc_ppb"], days: [{ day: "2026-12-10", size: 4656 }] },
  { name: "SCD4x", fields: ["co2", "temperature", "humidity"], days: [{ day: "2026-12-10", size: 980 }, { day: "2026-12-09", size: 10 }] }] };

test("history source: SCD4x for CO₂ and climate, BME680 for pressure, nothing without a card", () => {
  assert.deepEqual(historySource(INDEX, "co2"), { folder: "SCD4x", field: "co2", days: ["2026-12-09", "2026-12-10"] });
  assert.equal(historySource(INDEX, "temperature").folder, "SCD4x");
  assert.equal(historySource(INDEX, "pressure").folder, "BME680");
  assert.equal(historySource(INDEX, "pm25"), null);
  assert.equal(historySource({ card: false, sensors: [] }, "co2"), null);
});

test("history days: the period plus a day of margin each side", () => {
  const days = ["2026-11-01", "2026-12-08", "2026-12-09", "2026-12-10"];
  const end = Date.UTC(2026, 11, 10, 10) / 1000;
  assert.deepEqual(historyDays(days, end - 86400, end), ["2026-12-08", "2026-12-09", "2026-12-10"]);
});

test("day CSV: repeated headers skipped, cut last line dropped (rows from the living room, 10 Dec)", () => {
  const csv = "timestamp,co2,temperature,humidity\n1796891776,1039.00,24.49,41.29\ntimestamp,co2,temperature,humidity\n1796892376,968.00,24.91,40.97\n1796892676,96";
  assert.deepEqual(parseHistoryCsv(csv, "co2"), [[1796891776, 1039], [1796892376, 968]]);
  assert.deepEqual(parseHistoryCsv(csv, "humidity"), [[1796891776, 41.29], [1796892376, 40.97]]);
  assert.deepEqual(parseHistoryCsv(csv, "pm25"), []);
});

test("device points fill only the map's gaps", () => {
  const map = [[1000, 1], [1300, 1], [5000, 1]];
  const dev = [[1100, 2], [2500, 2], [3000, 2], [4500, 2]];
  const r = fillGaps(map, dev, 600);
  assert.equal(r.added, 2);
  assert.deepEqual(r.points, [[1000, 1], [1300, 1], [2500, 2], [3000, 2], [5000, 1]]);
  assert.equal(fillGaps([], dev).added, 4);
});

const { modelFromDevice } = require("../www/local.js");

test("model: default hostname first, then what the device measures, else unknown", () => {
  assert.equal(modelFromDevice("altruist-insight-6164.local", { pm25: 3 }), "insight");
  assert.equal(modelFromDevice("altruist-urban-0f3c.local", {}), "urban");
  assert.equal(modelFromDevice("kitchen.local", liveData(INSIGHT).data), "insight");
  assert.equal(modelFromDevice("", liveData(URBAN).data), "urban");
  assert.equal(modelFromDevice("kitchen.local", {}), "");
});
