/* Payment server for the shop. Runs as a Cloudflare Worker, and inside
   tools/dev-server.mjs when testing on your computer.

   Settings (environment):
     STRIPE_SECRET_KEY  secret, never put it in a file that is committed
     SITE_URL           address of the website, ending in /

   The browser only says WHAT is being bought. Prices, tax and pickup rules are read
   from the published site, so changing numbers in the browser has no effect. */

const TZ = "America/Chicago";
class Refused extends Error { constructor(message, status = 400) { super(message); this.status = status; } }

function centralNow(addHours = 0) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const wall = new Date(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
  return new Date(wall.getTime() + addHours * 3600000).toISOString().slice(0, 16);
}

async function siteContent(env) {
  const res = await fetch(new URL("data/site.json", env.SITE_URL), { cache: "no-store" });
  if (!res.ok) throw new Error("Could not read the menu: " + res.status);
  return res.json();
}

// Stripe's API takes form fields such as line_items[0][quantity]=2
function encode(value, prefix = "", out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(value)) {
    const key = prefix ? `${prefix}[${k}]` : k;
    if (v && typeof v === "object") encode(v, key, out); else if (v !== undefined && v !== "") out.append(key, v);
  }
  return out;
}
async function stripe(env, path, body) {
  const res = await fetch((env.STRIPE_API || "https://api.stripe.com/v1") + path, {
    method: body ? "POST" : "GET",
    headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY, ...(body && { "Content-Type": "application/x-www-form-urlencoded" }) },
    body: body && encode(body).toString(),
  });
  const data = await res.json();
  if (!res.ok) {
    // Details go to the server log only; customers get a general message
    console.error("Stripe error", res.status, data.error && data.error.type, data.error && data.error.message);
    const err = new Error("Stripe error");
    err.stripeStatus = res.status;
    throw err;
  }
  return data;
}

const clean = (v, max) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]+/g, " ").trim().slice(0, max) : "");

function checkPickup(hours, date, time) {
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !/^\d\d:\d\d$/.test(time)) throw new Refused("Please choose a pickup date and time.");
  const day = new Date(date + "T12:00:00Z");
  if (isNaN(day) || day.toISOString().slice(0, 10) !== date) throw new Refused("Please choose a valid pickup date.");
  if (!hours.days.includes(day.getUTCDay())) throw new Refused("We're closed on that day. Please choose another.");
  if (time < hours.open || time > hours.close) throw new Refused("Please choose a pickup time while we're open.");
  if (`${date}T${time}` < centralNow(hours.minNoticeHours)) throw new Refused(`We need at least ${hours.minNoticeHours} hours' notice. Please choose a later time.`);
  const [h, m] = time.split(":");
  return `${day.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" })} at ${((+h + 11) % 12) + 1}:${m} ${h < 12 ? "AM" : "PM"} CST`;
}

async function checkout(env, order) {
  const c = await siteContent(env);
  if (!c.shop.enabled || !c.shop.payments || !c.shop.payments.enabled) throw new Refused("Online payment is switched off right now. Please call us to order.", 403);

  const name = clean(order.name, 100), digits = clean(order.phone, 30).replace(/\D/g, "").replace(/^1(?=\d)/, ""), notes = clean(order.notes, 450);
  if (name.length < 2 || !/^[2-9]\d{2}[2-9]\d{6}$/.test(digits)) throw new Refused("Please enter your name and a valid US phone number.");
  const phone = `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  const pickup = checkPickup(c.hours, order.date, order.time);

  if (!Array.isArray(order.items) || !order.items.length || order.items.length > 90) throw new Refused("Your cart is empty.");
  let subtotal = 0;
  const seen = new Set();
  const lines = order.items.map((it) => {
    const product = c.products.find((p) => p.id === it.id && p.status === "available");
    const option = product && product.options.find((o) => o.id === it.option);
    const key = it.id + "|" + it.option;
    if (!option || seen.has(key)) throw new Refused("Something in your cart is no longer available. Please refresh the page.", 409);
    seen.add(key);
    if (typeof option.price !== "number" || !(option.price > 0)) throw new Refused(`${product.name} needs a price confirmed first. Please text or call in this order.`);
    if (!Number.isInteger(it.qty) || it.qty < 1 || it.qty > c.shop.maxPerItem) throw new Refused("Please check the quantities in your cart.");
    const cents = Math.round(option.price * 100);
    subtotal += cents * it.qty;
    return { quantity: it.qty, price_data: { currency: "usd", unit_amount: cents, product_data: { name: `${product.name} (${option.label})` } } };
  });
  const tax = Math.round((subtotal * (c.shop.taxPercent || 0)) / 100);
  if (tax) lines.push({ quantity: 1, price_data: { currency: "usd", unit_amount: tax, product_data: { name: "Sales tax" } } });
  if (subtotal + tax < 50) throw new Refused("Card payments start at $0.50.");
  if (order.expectedCents !== subtotal + tax) throw new Refused("Our prices have just changed. Please refresh the page to see the new total.", 409);

  const ref = /^CC-[A-Z0-9]{5}$/.test(order.ref) ? order.ref : "CC-ORDER";
  const summary = lines.map((l) => `${l.quantity} x ${l.price_data.product_data.name}`).join(", ");
  // Shown on the payment in the Stripe dashboard, so the bakery can prepare the order from there
  const metadata = { order_ref: ref, pickup, customer_name: name, customer_phone: phone, notes, items: summary.slice(0, 500) };
  const session = await stripe(env, "/checkout/sessions", {
    mode: "payment",
    line_items: lines,
    client_reference_id: ref,
    metadata,
    payment_intent_data: { description: `${ref}: pickup ${pickup}, ${name}, ${phone}`, metadata },
    // The pickup time was checked just now, so don't leave the payment page open for long (Stripe's minimum is 30 minutes)
    expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
    success_url: `${env.SITE_URL}order-complete.html?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${env.SITE_URL}shop.html?payment=cancelled`,
  });
  return { url: session.url };
}

// For the thank-you page. Leaves out the customer's name and phone number.
async function sessionInfo(env, id) {
  if (!/^cs_(test|live)_\w{8,200}$/.test(id || "")) throw new Refused("Unknown order.", 404);
  const s = await stripe(env, "/checkout/sessions/" + id);
  const m = s.metadata || {};
  return { paid: s.payment_status === "paid", ref: m.order_ref, pickup: m.pickup, items: m.items, total: s.amount_total / 100 };
}

export default {
  async fetch(request, env) {
    const site = new URL(env.SITE_URL).origin, origin = request.headers.get("Origin");
    const headers = {
      "Content-Type": "application/json", "Cache-Control": "no-store", Vary: "Origin",
      "Access-Control-Allow-Origin": site, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET, POST",
    };
    const reply = (body, status = 200) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers });
    if (request.method === "OPTIONS") return reply(null, 204);
    if (origin ? origin !== site : request.method !== "GET") return reply({ error: "Not allowed" }, 403);
    const url = new URL(request.url), path = url.pathname.replace(/^\/__stripe/, "");
    try {
      if (!env.STRIPE_SECRET_KEY) throw new Refused("The payment server has no Stripe key yet.", 503);
      if (path === "/checkout" && request.method === "POST") {
        const raw = await request.text();
        if (raw.length > 20000) throw new Refused("That order is too large.", 413);
        let order;
        try { order = JSON.parse(raw); } catch (e) { throw new Refused("That order could not be read."); }
        return reply(await checkout(env, order || {}));
      }
      if (path === "/session" && request.method === "GET") return reply(await sessionInfo(env, url.searchParams.get("id")));
      if (path === "/status" && request.method === "GET") {
        await stripe(env, "/checkout/sessions?limit=1");
        return reply({ mode: /_live_/.test(env.STRIPE_SECRET_KEY) ? "live" : "test" });
      }
      return reply({ error: "Not found" }, 404);
    } catch (e) {
      if (e instanceof Refused) return reply({ error: e.message }, e.status);
      if (!e.stripeStatus) console.error(e);
      if ([401, 403].includes(e.stripeStatus) && path === "/status") return reply({ error: "Stripe didn't accept the key. Check it was copied fully and may write Checkout Sessions." }, 502);
      return reply({ error: "We couldn't reach the payment service. Please try again, or text or call in your order." }, 502);
    }
  },
};
