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

if (typeof module !== "undefined") module.exports = { isLocalHost, localHostOf, statusAddress };
