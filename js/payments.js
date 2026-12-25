/* Talks to the payment server (stripe/worker.js). No card details touch this site. */
(function () {
  "use strict";
  const isLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
  const settings = () => CC.content.shop.payments || {};
  // On your computer the local server handles payments, using a Stripe test key
  const endpoint = () => (isLocal ? "/__stripe" : settings().endpoint);

  async function call(path, body) {
    let res;
    try {
      res = await fetch(endpoint() + path, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    } catch (e) { throw new Error("We couldn't reach the payment service. Please try again, or text or call in your order."); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Payment isn't available right now. Please text or call in your order.");
    return data;
  }
  CC.payments = {
    // Previews show unpublished prices, which the payment server would refuse
    available: () => !!(settings().enabled && endpoint() && !CC.preview),
    checkout: (order) => call("/checkout", order),
    session: (id) => call("/session?id=" + encodeURIComponent(id)),
  };
})();
