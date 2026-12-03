const { test } = require("node:test");
const assert = require("node:assert/strict");
const { pressureToMmHg, normalizeData, hexIdOf, isSensorId, bucketize, lineStats } = require("../www/measure.js");

test("pressure in Pa and Pa×100 becomes mmHg, mmHg stays", () => {
  assert.equal(Math.round(pressureToMmHg(100800)), 756);
  assert.equal(Math.round(pressureToMmHg(10080000)), 756);
  assert.equal(pressureToMmHg(756.1), 756.1);
  assert.equal(pressureToMmHg("e.abc"), "e.abc");
});

test("noise_avg / noise_max are read as noiseavg / noisemax, existing keys win", () => {
  assert.deepEqual(normalizeData({ noise_avg: 41, noise_max: 58 }), { noise_avg: 41, noise_max: 58, noiseavg: 41, noisemax: 58 });
  assert.equal(normalizeData({ noisemax: 60, noise: 50 }).noisemax, 60);
  assert.equal(normalizeData({ pm25: 3 }).noiseavg, undefined);
});

test("64-hex sensor ids are accepted, with or without 0x, lower-cased", () => {
  const h = "879378CE17" + "a".repeat(48) + "b522b1";
  assert.equal(hexIdOf(h), h.toLowerCase());
  assert.equal(hexIdOf("0x" + h), h.toLowerCase());
  assert.equal(hexIdOf("sensor " + h + " on the map"), h.toLowerCase());
  assert.equal(hexIdOf("abc"), null);
  assert.ok(isSensorId(h.toLowerCase()));
  assert.ok(isSensorId("4DKWeKZ57reSKz7NPJBFHPog47Q12rMNeA1dMCKYgy3yNVNJ"));
  assert.ok(!isSensorId("Auburn Horseradish"));
});

test("Highest is the top of the drawn line, not a single spike", () => {
  const pts = [[0, 10], [1, 10], [2, 70], [3, 10], [10, 12], [11, 14]];
  const series = bucketize(pts, 0, 20, 2);
  assert.deepEqual(series, [[5, 25], [15, 13]]);
  const st = lineStats(series);
  assert.equal(st.hi, 25);
  assert.equal(st.lo, 13);
  assert.equal(lineStats([null]), null);
});
