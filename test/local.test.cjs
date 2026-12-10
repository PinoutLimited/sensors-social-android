const { test } = require("node:test");
const assert = require("node:assert/strict");
const { isLocalHost, localHostOf } = require("../www/local.js");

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

