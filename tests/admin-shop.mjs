// Shop, marketing, analytics and admin tests (run from site.test.mjs)
export default async function ({ browser, test, assert, BASE, SHOTS, tmp, readFileSync, writeFileSync, existsSync, path }) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const errors = [];
  async function open(url, { ctx = browser, before } = {}) {
    const p = await ctx.newPage();
    await p.setViewport({ width: 1366, height: 900 });
    await p.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
    p.on("pageerror", (e) => errors.push(`${url}: ${e.message}`));
    p.on("dialog", (d) => d.accept());
    if (before) await before(p);
    await p.goto(BASE + url, { waitUntil: "domcontentloaded" });
    await p.waitForSelector("html[data-ready]");
    return p;
  }
  const text = (p, s) => p.$eval(s, (e) => e.innerText);
  // Serves altered site content to one page without touching files
  const withContent = (edit) => async (p) => {
    const content = await (await fetch(BASE + "data/site.json")).json();
    content.products.forEach((x) => x.options.forEach((o) => (o.price = null)));
    content.shop.taxPercent = 0;
    edit(content);
    await p.setRequestInterception(true);
    p.on("request", (r) => {
      if (r.url().endsWith("data/site.json")) r.respond({ contentType: "application/json", body: JSON.stringify(content) });
      else if (r.url().includes("googletagmanager")) r.respond({ contentType: "text/javascript", body: "" });
      else r.continue();
    });
  };
  const fresh = () => browser.createBrowserContext();

  console.log("\n Shop");
  await test("shop: add, change quantity, totals, survives reload", async () => {
    const ctx = await fresh();
    const p = await open("shop.html", { ctx, before: withContent((c) => { c.products[0].options[0].price = 4.5; c.shop.taxPercent = 10; c.products[1].status = "soldout"; c.products[2].status = "hidden"; }) });
    assert((await p.$$(".product")).length === 11, "hidden product should not be listed");
    assert((await p.$$(".is-soldout .buy")).length === 0 && (await p.$$(".is-soldout")).length === 1, "sold out product should not be buyable");
    await p.$eval("#p-cupcakes .buy input", (i) => { i.value = 3; });
    await p.click("#p-cupcakes .buy .btn");
    assert((await text(p, "#cart-totals")).replace(/\s+/g, " ") === "Subtotal $13.50 Tax $1.35 Estimated total $14.85", await text(p, "#cart-totals"));
    await p.click('[aria-label^="One more Cupcakes"]');
    assert(await p.evaluate(() => document.activeElement.getAttribute("aria-label")?.startsWith("One more")), "focus was lost");
    await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector("html[data-ready]");
    assert((await text(p, "[data-cart-count]")) === "4", "cart not kept after reload");
    await ctx.close();
  });
  await test("shop: checkout builds an order that the admin order book can read", async () => {
    const ctx = await fresh();
    const p = await open("shop.html", { ctx, before: withContent((c) => { c.products[0].options[0].price = 4; }) });
    await p.click("#p-cupcakes .buy .btn"); await p.click("#p-pies .buy .btn");
    await p.type("#f-name", "Test <i>Buyer</i>"); await p.type("#f-phone", "2145550199");
    await p.$eval("#f-date", (e) => { e.value = e.min; }); await p.select("#f-time", "20:00"); await p.type("#f-notes", "No nuts");
    await p.click('#checkout-form [type="submit"]');
    const summary = await text(p, ".order-summary");
    assert(/Cupcakes \(Each\): \$4\.00/.test(summary) && /Pies \(Whole pie\): price to confirm/.test(summary), summary);
    assert(summary.includes("$4.00 + items to confirm"), "total should flag unpriced items");
    assert(!(await p.$(".form-success i")), "customer text was treated as HTML");
    const a = await open("admin/#orders", { ctx });
    await a.$eval("#view textarea", (t, v) => { t.value = v; }, summary);
    await a.click("#view .btn"); await a.waitForSelector(".order");
    const row = await text(a, ".order");
    assert(row.includes("Test <i>Buyer</i>") && row.includes("1 x Pies") && row.includes("No nuts"), row);
    const csv = await a.evaluate(() => Orders.csv([{ ref: "x", name: "=HYPERLINK(1)" }]));
    assert(csv.includes(`"'=HYPERLINK(1)"`), "CSV formula not neutralised");
    await ctx.close();
  });
  await test("phone: country code is dropped and no digit is ever cut off", async () => {
    const sel = "#f-phone";
    for (const url of ["shop.html", "index.html"]) {
      const ctx = await fresh(), p = await open(url, { ctx });
      if (url === "shop.html") await p.click("#p-cupcakes .buy .btn");
      const enter = async (v, paste) => {
        await p.$eval(sel, (i) => { i.value = ""; });
        if (paste) await p.$eval(sel, (i, x) => { i.value = x; i.dispatchEvent(new Event("input", { bubbles: true })); }, v); else await p.type(sel, v);
        await p.$eval(sel, (i) => i.dispatchEvent(new Event("blur")));
        return p.$eval(sel, (i) => [i.value, i.closest(".field").querySelector(".error").textContent]);
      };
      for (const v of ["18189170671", "8189170671", "+1 818-917-0671", "1 (818) 917-0671", "818.917.0671"]) for (const paste of [false, true]) {
        const [shown, err] = await enter(v, paste);
        assert(shown === "(818) 917-0671" && !err, `${url}: ${v} became "${shown}" ${err}`);
      }
      for (const v of ["818917067", "81891706712", "0189170671", "8181170671"]) assert((await enter(v))[1], `${url}: accepted ${v}`);
      await ctx.close();
    }
  });
  await test("cart: order button is never cut off and the cart scrolls on its own", async () => {
    const ctx = await fresh(), p = await open("shop.html", { ctx });
    for (const id of ["cupcakes", "pies", "tarts"]) await p.click(`#p-${id} .buy .btn`);
    for (const [width, height] of [[1465, 900], [1366, 650], [1000, 768], [1920, 1080]]) {
      await p.setViewport({ width, height });
      await p.evaluate(() => { scrollTo(0, 1500); document.querySelector("#cart").scrollTop = 0; });
      await wait(150);
      const cut = await p.evaluate(() => {
        const b = document.querySelector(".cart-submit .btn").getBoundingClientRect(), c = document.querySelector("#cart").getBoundingClientRect();
        const top = document.elementFromPoint(b.x + b.width / 2, b.bottom - 4);
        return b.bottom > c.bottom || b.bottom > innerHeight || !top.closest(".cart-submit");
      });
      const gap = await p.evaluate(() => Math.abs(document.querySelector("#cart").getBoundingClientRect().bottom - document.querySelector(".cart-submit").getBoundingClientRect().bottom));
      assert(gap < 2, `text can show below the button at ${width}x${height} (${gap}px gap)`);
      assert(!cut, `button cut off at ${width}x${height}`);
    }
    await p.setViewport({ width: 1366, height: 650 });
    await p.evaluate(() => scrollTo(0, 1500)); await wait(150);
    const before = await p.evaluate(() => scrollY), box = await (await p.$("#cart")).boundingBox();
    await p.mouse.move(box.x + 60, box.y + 60);
    for (let i = 0; i < 8; i++) { await p.mouse.wheel({ deltaY: 400 }); await wait(60); }
    const after = await p.evaluate(() => { const c = document.querySelector("#cart"); return { page: scrollY, end: c.scrollTop + c.clientHeight >= c.scrollHeight - 2, moved: c.scrollTop > 0 }; });
    assert(after.moved && after.end, "cart did not scroll to its end");
    assert(after.page === before, `page moved by ${after.page - before}px while scrolling the cart`);
    await ctx.close();
  });
  await test("shop: switched off hides shop links and shows call message", async () => {
    const before = withContent((c) => { c.shop.enabled = false; });
    const p = await open("shop.html", { before });
    assert((await text(p, "#shop-paused")).includes("(818) 675-6640"), "paused message missing");
    const h = await open("index.html", { before });
    assert(await h.$$eval('a[href^="shop.html"]', (as) => as.every((a) => !a.offsetParent)), "shop links still visible");
    await p.close(); await h.close();
  });

  console.log("\n Marketing and analytics");
  await test("banners: schedule, placement and unsafe links are respected", async () => {
    const p = await open("index.html", { before: withContent((c) => {
      const m = c.marketing, b = m.carousel.banners[0];
      m.carousel.banners = [{ ...b, title: "Good" }, { ...b, title: "Evil", url: "javascript:alert(1)" }, { ...b, title: "Expired", end: "2020-01-01" }, { ...b, title: "ShopOnly", placement: "shop" }, { ...b, title: "Off", active: false }];
      m.ticker.messages[0].text = "Open {hours}";
    }) });
    const titles = await p.$$eval(".banner h2", (n) => n.map((x) => x.textContent));
    assert(titles.join() === "Good,Evil", titles.join());
    assert((await p.$$('a[href^="javascript"]')).length === 0, "javascript: link rendered");
    assert((await text(p, ".ticker")).includes("Open 9:00 AM to 8:00 PM"), "ticker token not filled");
    await p.click('[aria-label="Next banner"]');
    assert((await p.$eval(".banner.is-current h2", (n) => n.textContent)) === "Evil", "next button did not work");
    await p.close();
  });
  await test("analytics: off by default, sends GA4 events without personal data when on", async () => {
    const off = await open("shop.html");
    assert(await off.evaluate(() => !window.gtag && !document.querySelector('script[src*="googletagmanager"]')), "GA loaded while off");
    await off.close();
    const ctx = await fresh();
    const p = await open("shop.html", { ctx, before: withContent((c) => { c.analytics = { enabled: true, measurementId: "G-TEST123", debug: false }; }) });
    await p.click("#p-cupcakes .buy .btn");
    await p.type("#f-name", "Private Person"); await p.type("#f-phone", "2145550199");
    await p.$eval("#f-date", (e) => { e.value = e.min; }); await p.select("#f-time", "20:00");
    await p.click('#checkout-form [type="submit"]');
    const sent = await p.evaluate(() => JSON.stringify(window.dataLayer.map((a) => Array.from(a))));
    for (const e of ["G-TEST123", "view_item_list", "add_to_cart", "begin_checkout", "generate_lead"]) assert(sent.includes(e), "missing " + e);
    assert(!/Private|555/.test(sent), "personal data sent to analytics");
    await ctx.close();
  });
  await test("shop and admin: no sideways scrolling on a phone", async () => {
    for (const url of ["shop.html", "admin/#products", "admin/#marketing", "admin/#images", "admin/#publish"]) {
      const p = await open(url);
      await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
      await wait(150);
      const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert(over <= 1, `${url} overflows by ${over}px`);
      await p.close();
    }
  });

  if (!tmp) return;
  await (await import("./payments.mjs")).default({ test, assert, open, text, fresh, BASE, tmp, readFileSync, writeFileSync, path });
  console.log("\n Admin");
  const live = () => JSON.parse(readFileSync(path.join(tmp, "data/site.json"), "utf8"));
  const original = readFileSync(path.join(tmp, "data/site.json"), "utf8");
  const reset = () => writeFileSync(path.join(tmp, "data/site.json"), original);
  const go = async (p, id) => { await p.evaluate((h) => { location.hash = h; }, id); await wait(80); };
  const PRICE = '[aria-label="Price of Cupcakes, Each"]';

  await test("admin: every section opens", async () => {
    const p = await open("admin/");
    for (const id of await p.$$eval("#nav a", (as) => as.map((a) => a.hash))) {
      await go(p, id);
      assert((await text(p, "#view h1")).length > 3, id + " is blank");
      assert(!/\b(null|undefined|NaN)\b/.test(await text(p, "#view")), id + " shows a raw null/undefined");
    }
    await p.close();
  });
  await test("admin: price, banner and photo go draft > preview > saved", async () => {
    const ctx = await fresh();
    const p = await open("admin/#products", { ctx });
    await p.type(PRICE, "3.75");
    assert(await p.$$eval('[aria-label="Price for size 1"]', (n) => n[0].value === "3.75"), "duplicate price field out of sync");
    await go(p, "#marketing");
    await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Add banner").click());
    await p.evaluate(() => {
      const f = [...document.querySelectorAll("details[open] label")].find((l) => l.textContent.startsWith("Headline")).querySelector("input");
      f.value = "Test Sale"; f.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await go(p, "#images");
    const up = await p.$('.library ~ *, #view input[type="file"]');
    await up.uploadFile(path.join(tmp, "assets/images/logo.png"));
    await p.waitForFunction(() => document.querySelectorAll(".library figure").length === 23);
    await wait(500);
    assert(live().products[0].options[0].price === null, "draft leaked to the live file");
    const pre = await open("index.html?preview=1", { ctx });
    assert((await text(pre, "body")).includes("Previewing your unpublished draft"), "preview bar missing");
    assert(await pre.$$eval(".banner h2", (n) => n.some((x) => x.textContent === "Test Sale")), "draft banner not previewed");
    const pub = await open("index.html", { ctx });
    assert(!(await pub.$$eval(".banner h2", (n) => n.some((x) => x.textContent === "Test Sale"))), "draft visible without preview");
    await p.bringToFront(); // hidden tabs do not redraw, which would stall the waits below
    await p.reload(); await p.waitForSelector("html[data-ready]");
    await go(p, "#publish");
    await p.click("#publish-now");
    await p.waitForFunction(() => document.querySelector("#state").textContent === "Up to date");
    const now = live(), img = now.images.at(-1).path;
    assert(now.products[0].options[0].price === 3.75 && now.marketing.carousel.banners.at(-1).title === "Test Sale", "not saved");
    assert(existsSync(path.join(tmp, img)) && readFileSync(path.join(tmp, img))[0] === 0xff, "photo file not saved as JPEG");
    await ctx.close(); reset();
  });
  await test("admin: replacing a photo updates every place it is used", async () => {
    const ctx = await fresh();
    const p = await open("admin/#images", { ctx });
    const old = "assets/images/gallery-black-forest.jpg";
    const input = await p.evaluateHandle(() => [...document.querySelectorAll(".library figure")].find((f) => f.textContent.includes("gallery-black-forest")).querySelector('input[type="file"]'));
    await input.uploadFile(path.join(tmp, "assets/images/cake.jpg"));
    await p.waitForFunction(() => !document.querySelector("#view").innerText.includes("gallery-black-forest"));
    await go(p, "#publish"); await p.click("#publish-now");
    await p.waitForFunction(() => document.querySelector("#state").textContent === "Up to date");
    assert(!JSON.stringify(live()).includes(old) && !existsSync(path.join(tmp, old)), "old photo still in use or on disk");
    await ctx.close(); reset();
  });
  await test("admin: mistakes block saving, and outside changes are not overwritten", async () => {
    const ctx = await fresh();
    const p = await open("admin/#products", { ctx });
    await p.type(PRICE, "-5"); await go(p, "#publish");
    assert(await p.$eval("#publish-now", (b) => b.disabled), "negative price could be published");
    await go(p, "#products");
    await p.$eval(PRICE, (i) => { i.value = "5"; i.dispatchEvent(new Event("input", { bubbles: true })); });
    const c = live(); c.hero.text = "Changed elsewhere"; writeFileSync(path.join(tmp, "data/site.json"), JSON.stringify(c));
    await go(p, "#publish"); await p.click("#publish-now");
    await p.waitForFunction(() => document.querySelector("#view").innerText.includes("changed somewhere else"));
    assert(live().hero.text === "Changed elsewhere", "overwrote the other change");
    await ctx.close(); reset();
  });
  await test("local server: refuses other websites and unsafe paths", async () => {
    const post = (origin, body) => fetch(BASE + "__admin/save", { method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body) }).then((r) => r.status);
    assert((await post("https://evil.example", { content: live() })) === 403, "cross-site save allowed");
    assert((await post(BASE.slice(0, -1), { content: live(), images: { "../x.jpg": "data:,a" } })) === 400, "path escape allowed");
    assert((await post(BASE.slice(0, -1), { content: live(), deleted: ["index.html"] })) === 400, "could delete site code");
  });
  await test("live site mode: connects and publishes to GitHub as one commit", async () => {
    const ctx = await fresh(), calls = [];
    const content = JSON.parse(original);
    const p = await open("admin/#publish", { ctx, before: async (pg) => {
      await pg.setRequestInterception(true);
      pg.on("request", (r) => {
        const u = r.url(), m = r.method(), cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" };
        if (u.includes("/__admin/ping")) return r.respond({ status: 404, body: "" });
        if (!u.startsWith("https://api.github.com/")) return r.continue();
        if (m === "OPTIONS") return r.respond({ status: 204, headers: cors });
        const api = u.replace("https://api.github.com/repos/avnsbabu/cornercrumbbakery", "").split("?")[0];
        const json = (b, status = 200) => r.respond({ status, headers: cors, contentType: "application/json", body: JSON.stringify(b) });
        if (r.headers().authorization !== "Bearer good") return json({}, 401);
        calls.push({ m, api, body: r.postData() && JSON.parse(r.postData()) });
        if (api === "") return json({ permissions: { push: true } });
        if (api.startsWith("/contents/")) return json(content);
        if (api.startsWith("/git/ref/")) return json({ object: { sha: "head1" } });
        if (api === "/git/commits/head1") return json({ tree: { sha: "tree1" } });
        return json({ sha: "new" });
      });
    } });
    assert(await p.$eval("#publish-now", (b) => b.disabled), "could publish without connecting");
    const connect = () => p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Connect").click());
    await p.type("#gh-token", "bad"); await connect();
    await p.waitForFunction(() => document.querySelector("#toast").textContent.includes("didn't accept"));
    await p.$eval("#gh-token", (i) => { i.value = "good"; }); await connect();
    await p.waitForFunction(() => document.querySelector("#view").innerText.includes("Connected to avnsbabu"));
    assert(await p.evaluate(() => !JSON.stringify(localStorage).includes("good")), "token written to permanent storage");
    await go(p, "#products"); await p.type(PRICE, "6"); await go(p, "#publish"); await p.click("#publish-now");
    await p.waitForFunction(() => document.querySelector("#state").textContent === "Up to date");
    const tree = calls.find((c) => c.api === "/git/trees").body, ref = calls.at(-1);
    assert(tree.base_tree === "tree1" && JSON.parse(tree.tree[0].content).products[0].options[0].price === 6, "wrong content committed");
    assert(ref.m === "PATCH" && ref.body.force === false && calls.filter((c) => c.api === "/git/commits").length === 1, "should be one non-forced commit");
    await ctx.close();
  });
  await test("no script errors on shop or admin", async () => assert(!errors.length, errors.join("; ")));
}
