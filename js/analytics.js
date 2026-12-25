/* Google Analytics 4. Turn on in Admin > Analytics by entering a G-XXXXXXX ID.
   Add your own events anywhere with:  CC.analytics.track("event_name", { key: "value" })
   Never pass names, phone numbers or order notes: Google's terms forbid personal data. */
(function () {
  "use strict";
  let live = false, debug = false;

  function track(name, params = {}) {
    if (live) window.gtag("event", name, params);
    if (debug) console.info("[analytics]", name, params, live ? "(sent)" : "(not sent)");
    // Hook for other tools (Meta Pixel, Tag Manager...): listen for "cc:track" on document
    document.dispatchEvent(new CustomEvent("cc:track", { detail: { name, params } }));
  }

  function init() {
    const a = CC.content.analytics;
    debug = !!a.debug;
    if (a.enabled && /^G-[A-Z0-9]+$/.test(a.measurementId) && !CC.preview) {
      window.dataLayer = window.dataLayer || [];
      window.gtag = function () { window.dataLayer.push(arguments); };
      window.gtag("js", new Date());
      window.gtag("config", a.measurementId, debug ? { debug_mode: true } : {});
      const s = document.createElement("script");
      s.async = true;
      s.src = "https://www.googletagmanager.com/gtag/js?id=" + a.measurementId;
      document.head.append(s);
      live = true;
    }
    document.addEventListener("click", (e) => {
      const link = e.target.closest("a[href]");
      if (!link) return;
      if (link.href.startsWith("tel:")) track("contact_call", { page: location.pathname });
      if (link.href.startsWith("sms:")) track("order_text_click", { page: location.pathname });
      if (link.dataset.map) track("get_directions", { page: location.pathname });
    });
  }

  // GA4 ecommerce item shape
  function item(product, option, quantity) {
    const out = { item_id: product.id, item_name: product.name, item_category: product.category };
    if (option) { out.item_variant = option.label; if (CC.hasPrice(option)) out.price = option.price; }
    if (quantity) out.quantity = quantity;
    return out;
  }

  CC.analytics = { init, track, item };
})();
