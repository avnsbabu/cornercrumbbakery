// End-to-end smoke tests for the Corner Crumb site.
// Usage: npm test. Starts its own server on a temporary copy, so your content is never touched.
// Env: BASE_URL tests a deployed site instead (admin saving tests are skipped),
//      CHROME_PATH (default macOS Chrome)
import puppeteer from "puppeteer-core";
import { mkdirSync, mkdtempSync, cpSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const PROJECT = new URL("..", import.meta.url).pathname;
const PART = process.env.PART; // "site" or "admin"; run.mjs runs both at once
const PORT = PART === "admin" ? 8098 : 8099;
let active = PART !== "admin";
const BASE = process.env.BASE_URL || `http://127.0.0.1:${PORT}/`;
let server, tmp;
if (!process.env.BASE_URL) {
  tmp = mkdtempSync(path.join(tmpdir(), "corner-crumb-"));
  for (const f of ["index.html", "shop.html", "order-complete.html", "admin", "css", "js", "data", "assets"]) cpSync(PROJECT + f, path.join(tmp, f), { recursive: true });
  // Start from blank prices so the tests don't depend on what the bakery currently charges
  const menu = path.join(tmp, "data/site.json"), content = JSON.parse(readFileSync(menu, "utf8"));
  content.products.forEach((p) => p.options.forEach((o) => (o.price = null)));
  content.shop.taxPercent = 0; content.shop.payments = { enabled: false, endpoint: "" };
  writeFileSync(menu, JSON.stringify(content, null, 2) + "\n");
  server = spawn(process.execPath, [PROJECT + "tools/dev-server.mjs"], { env: { ...process.env, SITE_ROOT: tmp, PORT, STRIPE_SECRET_KEY: "sk_test_fake", STRIPE_API: `http://127.0.0.1:${PORT + 10}/v1` }, stdio: ["ignore", "pipe", "inherit"] });
  await new Promise((ok, no) => { server.stdout.once("data", ok); server.once("exit", () => no(new Error("test server did not start"))); });
  process.on("exit", () => { server.kill(); rmSync(tmp, { recursive: true, force: true }); });
}
const CHROME = process.env.CHROME_PATH || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const SHOTS = new URL("./screenshots/", import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });

let passed = 0, failed = 0;
async function test(name, fn) {
  if (!active) return;
  try { await fn(); passed++; console.log(`  ✓ ${name}`); }
  catch (e) { failed++; console.log(`  ✗ ${name}\n      ${e.message}`); }
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, protocolTimeout: 30000, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);

const consoleErrors = [];
const badResponses = [];
page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
page.on("pageerror", (e) => consoleErrors.push(e.message));
page.on("response", (r) => {
  const u = r.url();
  if (u.startsWith(BASE) && r.status() >= 400) badResponses.push(`${r.status()} ${u}`);
});

console.log(`\nTesting ${BASE}\n`);
await page.setViewport({ width: 1366, height: 900 });
await page.goto(BASE, { waitUntil: "networkidle2" });

await test("page title and business details present", async () => {
  const title = await page.title();
  assert(title.includes("Corner Crumb"), `title was "${title}"`);
  const text = await page.$eval("body", (b) => b.innerText);
  for (const s of ["1120 Faith Ln", "Anna, TX", "Sai Akunuru", "(818) 675-6640"]) {
    assert(text.includes(s), `missing "${s}"`);
  }
});

await test("phone links use the correct number", async () => {
  const tels = await page.$$eval('a[href^="tel:"]', (as) => as.map((a) => a.getAttribute("href")));
  assert(tels.length >= 3, "expected several tel: links");
  assert(tels.every((t) => t === "tel:+18186756640"), `wrong tel links: ${tels}`);
});

await test("all dessert categories are covered", async () => {
  const text = (await page.$eval("#treats", (s) => s.innerText)).toLowerCase();
  for (const k of ["cupcake", "pastr", "cake", "biscuit", "brownie", "cookie", "pie", "tart"]) {
    assert(text.includes(k), `treats section missing "${k}"`);
  }
});

await test("every local image loads (no broken images)", async () => {
  // Scroll through so lazy images load
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); }
    window.scrollTo(0, 0);
  });
  // force-load hidden tab panel images
  await page.evaluate(() => document.querySelectorAll("img[loading=lazy]").forEach((i) => (i.loading = "eager")));
  await new Promise((r) => setTimeout(r, 1500));
  const broken = await page.$$eval("img", (imgs) =>
    imgs.filter((i) => i.getAttribute("src") && !(i.complete && i.naturalWidth > 0)).map((i) => i.getAttribute("src")));
  assert(broken.length === 0, `broken: ${broken.join(", ")}`);
});

await test("all images have alt attributes", async () => {
  const missing = await page.$$eval("img", (imgs) => imgs.filter((i) => !i.hasAttribute("alt")).map((i) => i.src));
  assert(missing.length === 0, `missing alt: ${missing.join(", ")}`);
});

await test("all in-page anchors point to existing ids", async () => {
  const bad = await page.$$eval('a[href^="#"]', (as) =>
    as.map((a) => a.getAttribute("href")).filter((h) => h.length > 1 && !document.querySelector(h)));
  assert(bad.length === 0, `dangling anchors: ${bad}`);
});

await test("treat filter shows only the chosen category", async () => {
  await page.click('.filter[data-filter="pies"]');
  const vis = await page.$$eval(".treat", (ts) => ts.filter((t) => getComputedStyle(t).display !== "none").map((t) => t.dataset.cat));
  assert(vis.length === 2 && vis.every((c) => c === "pies"), `visible: ${vis}`);
  await page.click('.filter[data-filter="all"]');
  const all = await page.$$eval(".treat", (ts) => ts.filter((t) => getComputedStyle(t).display !== "none").length);
  assert(all === 12, `expected 12 treats after reset, got ${all}`);
});

await test("craft tabs switch panels (click + arrow keys)", async () => {
  await page.click("#tab-pie");
  let shown = await page.$$eval('[role="tabpanel"]', (ps) => ps.filter((p) => !p.hidden).map((p) => p.id));
  assert(shown.length === 1 && shown[0] === "panel-pie", `after click: ${shown}`);
  await page.keyboard.press("ArrowRight");
  shown = await page.$$eval('[role="tabpanel"]', (ps) => ps.filter((p) => !p.hidden).map((p) => p.id));
  assert(shown[0] === "panel-tart", `after ArrowRight: ${shown}`);
  const sel = await page.$eval("#tab-tart", (t) => t.getAttribute("aria-selected"));
  assert(sel === "true", "tart tab not aria-selected");
});

await test("gallery lightbox opens and closes with Escape", async () => {
  await page.click(".g-item");
  assert(await page.$eval("#lightbox", (l) => !l.hidden), "lightbox did not open");
  await page.keyboard.press("Escape");
  assert(await page.$eval("#lightbox", (l) => l.hidden), "lightbox did not close");
});

await test("order form blocks empty submission with errors", async () => {
  await page.$eval("#order-form", (f) => f.scrollIntoView());
  await page.click('#order-form button[type="submit"]');
  const errors = await page.$$eval("#order-form .has-error", (e) => e.length);
  assert(errors === 5, `expected 5 field errors, got ${errors}`);
  assert(await page.$eval("#form-success", (s) => s.hidden), "success shown on invalid form");
});

// Opens the site with the browser clock frozen at a given UTC instant
async function pageAt(isoUtc) {
  const p = await browser.newPage();
  await p.evaluateOnNewDocument((iso) => {
    const T = new Date(iso).getTime(); const R = Date;
    class FD extends R { constructor(...a) { super(...(a.length ? a : [T])); } static now() { return T; } }
    window.Date = FD;
  }, isoUtc);
  await p.goto(BASE, { waitUntil: "networkidle2" });
  return p;
}

await test("hours 9 AM–8 PM CST and 4–48h call-ahead shown", async () => {
  const text = await page.$eval("body", (b) => b.innerText);
  assert(text.includes("9:00 AM to 8:00 PM") && /open every day/i.test(text), "business hours missing");
  assert(/4 hours to 48 hours|4 to 48 hours/.test(text), "call-ahead policy missing");
  const slots = await page.$$eval("#f-time option[value]:not([value=''])", (o) => o.map((x) => x.value));
  assert(slots[0] === "09:00" && slots[slots.length - 1] === "20:00", `slots ${slots[0]}..${slots.at(-1)}`);
});

await test("1:00 PM CST: same-day pickup needs 4h notice, shows Open now", async () => {
  const p = await pageAt("2026-12-22T19:00:00Z"); // 1:00 PM CST
  assert((await p.$eval("#f-date", (e) => e.min)) === "2026-12-22", "min date should be today");
  assert((await p.$eval("#open-status", (e) => e.textContent)) === "Open now", "should be open");
  await p.$eval("#f-date", (e) => { e.value = "2026-12-22"; });
  await p.select("#f-time", "15:00");
  await p.$eval("#f-time", (e) => e.dispatchEvent(new Event("blur")));
  let msg = await p.$eval("#f-time + .error", (e) => e.textContent);
  assert(msg.includes("4 hours"), `3:00 PM should be rejected, got "${msg}"`);
  await p.select("#f-time", "17:00");
  await p.$eval("#f-time", (e) => e.dispatchEvent(new Event("blur")));
  msg = await p.$eval("#f-time + .error", (e) => e.textContent);
  assert(msg === "", `5:00 PM should be accepted, got "${msg}"`);
  await p.close();
});

await test("5:00 PM CST: earliest pickup rolls to tomorrow", async () => {
  const p = await pageAt("2026-12-22T23:00:00Z"); // 5:00 PM CST -> +4h = 9 PM, after close
  assert((await p.$eval("#f-date", (e) => e.min)) === "2026-12-23", "min date should be tomorrow");
  await p.close();
});

await test("8:30 PM CST shows Closed now", async () => {
  const p = await pageAt("2026-12-23T02:30:00Z");
  assert((await p.$eval("#open-status", (e) => e.textContent)) === "Closed now", "should be closed");
  await p.close();
});

await test("valid order builds a summary with SMS link (input escaped)", async () => {
  await page.type("#f-name", "Test <b>Baker</b>");
  await page.type("#f-phone", "2145550199");
  await page.select("#f-treat", "Tarts");
  const ok = await page.$eval("#f-date", (el) => el.min);
  await page.$eval("#f-date", (el, v) => { el.value = v; }, ok);
  await page.select("#f-time", "20:00");
  await page.type("#f-notes", "Lemon curd please");
  await page.click('#order-form button[type="submit"]');
  const s = await page.$eval("#form-success", (el) => ({ hidden: el.hidden, html: el.innerHTML, text: el.innerText }));
  assert(!s.hidden, "success not shown");
  assert(s.text.includes("Tart") && s.text.includes("Lemon curd"), "summary missing order details");
  assert(s.text.includes("8:00 PM CST"), "summary missing pickup time");
  assert(s.text.includes("(214) 555-0199"), "phone was not formatted");
  assert(!s.html.includes("<b>Baker"), "user input was injected as HTML");
  const href = await page.$eval("#send-sms", (a) => a.getAttribute("href"));
  assert(href.startsWith("sms:+18186756640"), `bad sms href ${href}`);
});

await page.screenshot({ path: SHOTS + "desktop-full.png", fullPage: true });

await test("mobile: hamburger opens nav and no horizontal overflow", async () => {
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await page.goto(BASE, { waitUntil: "networkidle2" });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  assert(overflow <= 1, `page overflows horizontally by ${overflow}px`);
  await page.click(".nav-toggle");
  await new Promise((r) => setTimeout(r, 450));
  const open = await page.$eval("#site-nav", (n) => n.classList.contains("is-open") && n.getBoundingClientRect().height > 100);
  assert(open, "mobile nav did not open");
  await page.screenshot({ path: SHOTS + "mobile-nav.png" });
  await page.click('#site-nav a[href="#treats"]');
  assert(!(await page.$eval("#site-nav", (n) => n.classList.contains("is-open"))), "nav did not close after link click");
  await page.screenshot({ path: SHOTS + "mobile-full.png", fullPage: true });
});

await test("no console errors and no failed local requests", async () => {
  assert(badResponses.length === 0, badResponses.join("; "));
  const relevant = consoleErrors.filter((e) => !/maps|google|gstatic/i.test(e));
  assert(relevant.length === 0, relevant.join("; "));
});

active = PART !== "site";
if (active) await import("./admin-shop.mjs").then((m) => m.default({ browser, test, assert, BASE, SHOTS, tmp, readFileSync, writeFileSync, existsSync, path }));

await browser.close();
console.log(`\n${passed} passed, ${failed} failed. Screenshots in ${SHOTS}\n`);
process.exit(failed ? 1 : 0);
