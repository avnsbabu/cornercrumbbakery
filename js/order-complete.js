/* Thank-you page after paying. Asks the payment server whether the payment really went through. */
CC.start(async function () {
  "use strict";
  const el = CC.el, box = document.querySelector("#order-result");
  const id = new URLSearchParams(location.search).get("session_id");
  const call = () => el("a", { class: "btn btn-ghost", href: "tel:" + CC.info.tel }, "Call " + CC.info.phone);
  const show = (title, ...kids) => box.replaceChildren(el("h1", {}, title), ...kids);
  try {
    if (!id) throw new Error("There's no order to show here.");
    const o = await CC.payments.session(id);
    if (!o.paid) {
      show("Payment Not Finished", el("p", {}, "Stripe hasn't confirmed this payment yet. If you were charged, refresh this page in a minute or call us."),
        el("div", { class: "hero-actions" }, el("a", { class: "btn", href: "shop.html#cart" }, "Back to Cart"), call()));
      return;
    }
    const row = (k, v) => el("div", {}, el("dt", {}, k), el("dd", {}, v));
    show("Thank You!", el("p", {}, "Your payment went through and your order is in."),
      el("dl", { class: "order-facts" }, row("Order", o.ref), row("Pickup", o.pickup), row("Items", o.items), row("Paid", CC.money(o.total)), row("Where", CC.info.address)),
      el("p", {}, "Please keep your order number. If anything needs changing, call us as soon as you can."),
      el("div", { class: "hero-actions" }, el("a", { class: "btn", href: "index.html" }, "Back to Home"), call()));
    // Count each order once, even if this page is refreshed
    const done = "cc-paid-" + id;
    let counted = false;
    try { counted = !!localStorage.getItem(done); localStorage.setItem(done, "1"); } catch (e) { /* private mode */ }
    if (!counted) {
      CC.analytics.track("purchase", { transaction_id: o.ref, currency: "USD", value: o.total, items: CC.cart.lines().map((l) => CC.analytics.item(l.product, l.option, l.qty)) });
      CC.cart.clear();
    }
  } catch (e) {
    show("We Couldn't Load Your Order", el("p", { role: "alert" }, e.message), el("div", { class: "hero-actions" }, call()));
  }
});
