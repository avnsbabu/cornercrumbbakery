// Card payment tests against a stand-in for Stripe (no real Stripe account is used)
import http from "node:http";
export default async function ({ test, assert, open, text, fresh, BASE, tmp, readFileSync, writeFileSync, path }) {
  console.log("\n Card payments");
  const file = path.join(tmp, "data/site.json"), original = readFileSync(file, "utf8");
  const c = JSON.parse(original);
  c.shop.payments = { enabled: true, endpoint: "" }; c.shop.taxPercent = 8.25;
  c.products[0].options[0].price = 4.35; c.products[1].status = "soldout"; // pies stay unpriced
  writeFileSync(file, JSON.stringify(c));
  let last = null, status = "paid", down = false;
  const mock = http.createServer(async (req, res) => {
    let body = ""; for await (const d of req) body += d;
    const send = (code, j) => { res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(j)); };
    if (down) return send(500, { error: { message: "secret detail" } });
    if (req.method === "POST") { last = new URLSearchParams(body); return send(200, { url: BASE + "order-complete.html?session_id=cs_test_abcdefgh123" }); }
    if (req.url.includes("limit=1")) return send(200, { data: [] });
    send(200, { payment_status: status, amount_total: 1413, customer_details: { email: "private@example.com" },
      metadata: { order_ref: last?.get("metadata[order_ref]"), pickup: last?.get("metadata[pickup]"), items: last?.get("metadata[items]"), customer_phone: "2145550199" } });
  });
  await new Promise((r) => mock.listen(Number(new URL(BASE).port) + 10, "127.0.0.1", r));

  const fill = async (p) => {
    await p.type("#f-name", "Pat Buyer"); await p.type("#f-phone", "2145550199");
    await p.$eval("#f-date", (e) => { e.value = e.min; }); await p.select("#f-time", "20:00");
    await p.click('#checkout-form [type="submit"]');
  };
  const soon = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const order = (o = {}) => ({ name: "Pat Buyer", phone: "2145550199", date: soon, time: "12:00", notes: "", ref: "CC-ABCDE", expectedCents: 1413, items: [{ id: "cupcakes", option: "each", qty: 3 }], ...o });
  const post = async (body, origin = BASE.slice(0, -1)) => {
    last = null;
    const r = await fetch(BASE + "__stripe/checkout", { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };

  await test("pay by card: cart > Stripe > thank-you page, cart emptied, counted once", async () => {
    const ctx = await fresh(), p = await open("shop.html", { ctx });
    await p.$eval("#p-cupcakes .buy input", (i) => { i.value = 3; }); await p.click("#p-cupcakes .buy .btn");
    await fill(p);
    assert((await text(p, "#pay-now")).toUpperCase() === "PAY $14.13 BY CARD", await text(p, "#pay-now"));
    await Promise.all([p.waitForNavigation({ waitUntil: "domcontentloaded" }), p.click("#pay-now")]);
    await p.waitForSelector(".order-facts");
    assert(last.get("line_items[0][price_data][unit_amount]") === "435" && last.get("line_items[0][quantity]") === "3" && last.get("line_items[1][price_data][unit_amount]") === "108", last.toString());
    assert(last.get("payment_intent_data[metadata][customer_phone]").includes("555-0199") && /Cupcakes/.test(last.get("metadata[items]")), "order details missing in Stripe");
    const left = last.get("expires_at") - Date.now() / 1000;
    assert(left > 1800 && left < 1900, "payment page should expire after about 31 minutes");
    assert((await text(p, "#order-result")).includes("$14.13"), "total missing");
    assert((await p.evaluate(() => localStorage.getItem("cc-cart"))) === "[]", "cart not emptied");
    await p.evaluateOnNewDocument(() => { window.seen = []; document.addEventListener("cc:track", (e) => window.seen.push(e.detail.name)); });
    await p.reload({ waitUntil: "domcontentloaded" }); await p.waitForSelector(".order-facts");
    assert(!(await p.evaluate(() => window.seen)).includes("purchase"), "refresh counted the sale twice");
    await ctx.close();
  });
  await test("unpaid or cancelled: no thank-you, cart kept", async () => {
    const ctx = await fresh(), p = await open("shop.html", { ctx });
    await p.click("#p-cupcakes .buy .btn");
    status = "unpaid";
    const q = await open("order-complete.html?session_id=cs_test_abcdefgh123", { ctx });
    await q.waitForSelector("#order-result h1");
    assert(/not finished/i.test(await text(q, "#order-result")), "unpaid order shown as paid");
    status = "paid";
    const r = await open("shop.html?payment=cancelled", { ctx });
    assert(/weren't charged/.test(await text(r, "#cart")) && (await text(r, "[data-cart-count]")) === "1", "cancel message or cart missing");
    await ctx.close();
  });
  await test("no pay button for unpriced items, or when payments are off", async () => {
    const ctx = await fresh(), p = await open("shop.html", { ctx });
    await p.click("#p-pies .buy .btn"); await fill(p);
    assert(!(await p.$("#pay-now")) && (await p.$("#send-sms")), "unpriced cart should be text or call only");
    await ctx.close();
    writeFileSync(file, JSON.stringify({ ...c, shop: { ...c.shop, payments: { enabled: false, endpoint: "" } } }));
    const ctx2 = await fresh(), q = await open("shop.html", { ctx: ctx2 });
    await q.click("#p-cupcakes .buy .btn"); await fill(q);
    assert(!(await q.$("#pay-now")), "pay button shown while off");
    assert((await post(order())).status === 403, "server took an order while off");
    await ctx2.close(); writeFileSync(file, JSON.stringify(c));
  });
  await test("server rejects changed prices, bad carts, bad times and other websites", async () => {
    assert((await post(order())).url, "valid order refused");
    await post(order({ phone: "18189170671" }));
    assert(last.get("metadata[customer_phone]") === "(818) 917-0671", "country code not handled: " + last.get("metadata[customer_phone]"));
    const cases = {
      "lower total": [{ expectedCents: 1 }, 409], "sold out": [{ items: [{ id: "celebration-cakes", option: "whole-cake", qty: 1 }] }, 409],
      unpriced: [{ items: [{ id: "pies", option: "whole-pie", qty: 1 }] }, 400], negative: [{ items: [{ id: "cupcakes", option: "each", qty: -1 }] }, 400],
      fraction: [{ items: [{ id: "cupcakes", option: "each", qty: 0.5 }] }, 400], "too many": [{ items: [{ id: "cupcakes", option: "each", qty: 51 }] }, 400],
      empty: [{ items: [] }, 400], "past date": [{ date: "2020-01-01" }, 400], "after closing": [{ time: "23:00" }, 400], "no phone": [{ phone: "" }, 400], "short phone": [{ phone: "1818917067" }, 400],
    };
    for (const [name, [change, code]] of Object.entries(cases)) {
      const r = await post(order(change));
      assert(r.status === code && !last, `${name}: got ${r.status}, sent to Stripe: ${!!last}`);
    }
    assert((await post(order(), "https://evil.example")).status === 403, "other website allowed");
  });
  await test("no private data or Stripe error details leak", async () => {
    const info = await (await fetch(BASE + "__stripe/session?id=cs_test_abcdefgh123")).text();
    assert(!/private@|555/.test(info), info);
    down = true;
    const r = await post(order());
    down = false;
    assert(r.status === 502 && !/secret/.test(r.error), JSON.stringify(r));
  });
  await test("admin: connection check reports test mode", async () => {
    const ctx = await fresh(), p = await open("admin/#shop", { ctx });
    await p.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent === "Test connection").click());
    await p.waitForFunction(() => document.querySelector("#view").innerText.includes("Connected to Stripe in test mode"), { polling: 100 });
    await ctx.close();
  });
  await test("content saved before payments existed still works", async () => {
    const old = JSON.parse(original); delete old.shop.payments;
    writeFileSync(file, JSON.stringify(old));
    const ctx = await fresh(), a = await open("admin/#shop", { ctx }), s = await open("shop.html", { ctx });
    assert((await text(a, "#view")).includes("Card payments (Stripe)"), "shop settings did not open");
    await s.click("#p-cupcakes .buy .btn"); await fill(s);
    assert(!(await s.$("#pay-now")) && (await s.$("#send-sms")), "shop should fall back to text or call");
    await ctx.close();
  });
  mock.close(); mock.closeAllConnections();
  writeFileSync(file, original);
}
