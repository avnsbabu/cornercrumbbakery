/* Shop page: product list, cart and pickup checkout */
CC.start(function (c) {
  "use strict";
  const el = CC.el, $ = (s) => document.querySelector(s);
  if (!c.shop.enabled) { $("#shop-body").hidden = true; $("#shop-paused").hidden = false; return; }

  $("#shop-intro").textContent = c.shop.intro;
  const visible = c.products.filter((p) => p.status !== "hidden");
  const priceOf = (o) => (CC.hasPrice(o) ? CC.money(o.price) : "Price on request");

  /* ---------- Products ---------- */
  function card(p) {
    const soldOut = p.status === "soldout" || !p.options.length;
    const price = el("span", { class: "price", "aria-live": "polite" });
    const select = el("select", { "aria-label": `Size for ${p.name}` }, p.options.map((o) => el("option", { value: o.id }, o.label)));
    const qty = el("input", { type: "number", min: "1", max: String(c.shop.maxPerItem), value: "1", "aria-label": `Quantity of ${p.name}` });
    const option = () => p.options.find((o) => o.id === select.value);
    const refresh = () => { price.textContent = soldOut ? "Sold out" : priceOf(option()); };
    select.addEventListener("change", refresh);
    refresh();
    const add = el("button", { class: "btn btn-small", type: "button" }, "Add to Cart");
    add.addEventListener("click", () => {
      CC.cart.add(p.id, select.value, Math.max(1, Number(qty.value) || 1));
      $("#cart-status").textContent = `${p.name} added to your cart.`;
      add.textContent = "Added ✓";
      setTimeout(() => { add.textContent = "Add to Cart"; }, 1500);
    });
    return el("article", { class: "treat product" + (soldOut ? " is-soldout" : ""), id: "p-" + p.id, "data-cat": p.category },
      el("div", { class: "treat-img" }, el("img", { src: CC.img(p.image), alt: p.alt, loading: "lazy", width: "1200", height: "800" })),
      el("div", { class: "treat-body" }, el("h3", {}, p.name), el("p", {}, p.description),
        el("div", { class: "treat-foot" }, price),
        !soldOut && el("div", { class: "buy" }, select, qty, add)));
  }
  $("#shop-groups").append(...c.categories.map((k) => {
    const items = visible.filter((p) => p.category === k.id);
    return items.length && el("section", { class: "shop-group" }, el("h2", {}, k.name), el("div", { class: "treat-grid" }, items.map(card)));
  }).filter(Boolean));
  CC.analytics.track("view_item_list", { item_list_name: "Shop", items: visible.map((p) => CC.analytics.item(p)) });

  /* ---------- Cart ---------- */
  const form = $("#checkout-form");
  const cartItems = () => CC.cart.lines().map((l) => CC.analytics.item(l.product, l.option, l.qty));
  const cartValue = () => ({ currency: "USD", value: CC.cart.totals().subtotal, items: cartItems() });

  function renderCart() {
    const lines = CC.cart.lines(), t = CC.cart.totals();
    // Rebuilding the list would drop keyboard focus, so put it back on the same control
    const focused = document.activeElement && document.activeElement.dataset.key;
    $("#cart-lines").replaceChildren(...lines.map((l) => {
      const name = `${l.product.name}, ${l.option.label}`, key = `${l.product.id}|${l.option.id}`;
      const set = (n) => CC.cart.setQty(l.product.id, l.option.id, n);
      return el("li", {},
        el("div", { class: "cart-name" }, el("strong", {}, l.product.name), el("small", {}, `${l.option.label} · ${priceOf(l.option)}`)),
        el("div", { class: "cart-qty" },
          el("button", { type: "button", "data-key": key + "-", "aria-label": `One less ${name}`, onclick: () => set(l.qty - 1) }, "−"),
          el("span", {}, l.qty),
          el("button", { type: "button", "data-key": key + "+", "aria-label": `One more ${name}`, onclick: () => set(l.qty + 1) }, "+")),
        el("span", { class: "cart-total" }, l.total === null ? "TBC" : CC.money(l.total)),
        el("button", { type: "button", class: "cart-remove", "aria-label": `Remove ${name}`, onclick: () => set(0) }, "×"));
    }));
    if (focused) { const n = document.querySelector(`[data-key="${CSS.escape(focused)}"]`); if (n) n.focus(); }
    $("#cart-empty").hidden = lines.length > 0;
    form.hidden = $("#cart-totals").hidden = !lines.length;
    const row = (a, b) => el("div", {}, el("span", {}, a), el("span", {}, b));
    $("#cart-totals").replaceChildren(
      ...[t.tax > 0 && row("Subtotal", CC.money(t.subtotal)), t.tax > 0 && row("Tax", CC.money(t.tax)),
        row("Estimated total", t.unpriced ? (t.total ? CC.money(t.total) + " + items to confirm" : "To be confirmed") : CC.money(t.total))].filter(Boolean));
    form.querySelector(".form-success").hidden = true; // an earlier summary no longer matches the cart
  }
  CC.cart.onChange(renderCart);
  renderCart();

  new IntersectionObserver((entries, io) => {
    if (entries[0].isIntersecting && CC.cart.lines().length) { io.disconnect(); CC.analytics.track("view_cart", cartValue()); }
  }).observe($("#cart"));
  form.addEventListener("focusin", () => CC.analytics.track("begin_checkout", cartValue()), { once: true });

  /* ---------- Checkout ---------- */
  if (CC.payments.available()) $("#checkout-note").textContent = "Next, pay securely by card with Stripe, or text or call in your order.";
  if (new URLSearchParams(location.search).get("payment") === "cancelled") {
    $("#payment-cancelled").hidden = false;
    $("#cart").scrollIntoView();
  }
  CC.orderForm(form, {
    check: () => (CC.cart.lines().length ? "" : "Your cart is empty."),
    build: (d, pickup) => {
      const t = CC.cart.totals();
      const ref = "CC-" + Array.from(crypto.getRandomValues(new Uint8Array(5)), (b) => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[b % 32]).join("");
      const items = CC.cart.lines().map((l) => `- ${l.qty} x ${l.product.name} (${l.option.label}): ${l.total === null ? "price to confirm" : CC.money(l.total)}`);
      return {
        message: `Your order for ${pickup} is ready.`,
        summary: [`Corner Crumb order ${ref}`, `Name: ${d.name.trim()}`, `Phone: ${d.phone}`, `Pickup: ${pickup}`, "Items:", ...items,
          `Estimated total: ${t.unpriced ? (t.total ? CC.money(t.total) + " + items to confirm" : "to confirm") : CC.money(t.total)}`,
          ...(d.notes.trim() ? [`Notes: ${d.notes.trim()}`] : [])].join("\n"),
        // Only offered when every item has a price
        pay: CC.payments.available() && !t.unpriced && t.total >= 0.5 && {
          label: `Pay ${CC.money(t.total)} by Card`,
          start: async () => {
            const { url } = await CC.payments.checkout({
              ref, name: d.name, phone: d.phone, date: d.date, time: d.time, notes: d.notes, expectedCents: Math.round(t.total * 100),
              items: CC.cart.lines().map((l) => ({ id: l.product.id, option: l.option.id, qty: l.qty })),
            });
            CC.analytics.track("add_payment_info", { payment_type: "stripe", ...cartValue() });
            location.href = url;
          },
        },
        event: "generate_lead", params: { lead_type: "shop_order", order_ref: ref, ...cartValue() },
      };
    },
  });
});
