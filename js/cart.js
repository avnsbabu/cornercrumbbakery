/* Shopping cart, kept in this browser. Prices always come from the current
   site content, never from storage, so an old cart can't show an old price. */
(function () {
  "use strict";
  const KEY = "cc-cart";
  let rows = [];
  const listeners = [];

  function read() {
    try { const v = JSON.parse(localStorage.getItem(KEY)); rows = Array.isArray(v) ? v : []; } catch (e) { rows = []; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(rows)); } catch (e) { /* private mode: cart lasts for this page only */ }
    changed();
  }
  const max = () => CC.content.shop.maxPerItem || 50;
  const clamp = (n) => Math.min(max(), Math.max(0, Math.floor(Number(n)) || 0));

  // Rows joined with live products. Items that were removed or sold out are left out.
  function lines() {
    return rows.map((r) => {
      const product = CC.content.products.find((p) => p.id === r.id && p.status === "available");
      const option = product && product.options.find((o) => o.id === r.option);
      const qty = clamp(r.qty);
      return option && qty ? { product, option, qty, total: CC.hasPrice(option) ? option.price * qty : null } : null;
    }).filter(Boolean);
  }
  function totals() {
    const ls = lines();
    const subtotal = ls.reduce((s, l) => s + (l.total || 0), 0);
    const tax = Math.round(subtotal * (CC.content.shop.taxPercent || 0)) / 100;
    return { count: ls.reduce((s, l) => s + l.qty, 0), subtotal, tax, total: subtotal + tax, unpriced: ls.some((l) => l.total === null) };
  }
  function setQty(id, optionId, qty) {
    const row = rows.find((r) => r.id === id && r.option === optionId);
    const before = row ? row.qty : 0;
    qty = clamp(qty);
    if (row) row.qty = qty; else rows.push({ id, option: optionId, qty });
    rows = rows.filter((r) => r.qty > 0);
    save();
    const product = CC.content.products.find((p) => p.id === id);
    const option = product && product.options.find((o) => o.id === optionId);
    const diff = qty - before;
    if (option && diff) {
      const params = { items: [CC.analytics.item(product, option, Math.abs(diff))] };
      if (CC.hasPrice(option)) { params.currency = "USD"; params.value = option.price * Math.abs(diff); }
      CC.analytics.track(diff > 0 ? "add_to_cart" : "remove_from_cart", params);
    }
  }
  function changed() {
    const { count } = totals();
    document.querySelectorAll("[data-cart-count]").forEach((n) => { n.textContent = count; });
    document.querySelectorAll("[data-cart-link]").forEach((n) => { n.hidden = !count && !("always" in n.dataset); });
    listeners.forEach((fn) => fn());
  }

  CC.cart = {
    init() {
      read(); changed();
      addEventListener("storage", (e) => { if (e.key === KEY) { read(); changed(); } });
    },
    lines, totals, setQty,
    add(id, optionId, qty) {
      const row = rows.find((r) => r.id === id && r.option === optionId);
      setQty(id, optionId, (row ? row.qty : 0) + qty);
    },
    clear() { rows = []; save(); },
    onChange(fn) { listeners.push(fn); },
  };
})();
