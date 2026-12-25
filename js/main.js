/* Home page: renders the menu, baking concepts and gallery from data/site.json */
CC.start(function (c) {
  "use strict";
  const el = CC.el;
  const $ = (s, ctx = document) => ctx.querySelector(s);
  const $$ = (s, ctx = document) => Array.from(ctx.querySelectorAll(s));

  /* ---------- Hero ---------- */
  const heroBg = $(".hero-bg");
  heroBg.style.setProperty("--hero-image", `url("${CC.img(c.hero.image)}")`);
  heroBg.setAttribute("aria-label", c.hero.alt);
  if (!CC.reduceMotion) {
    addEventListener("scroll", () => requestAnimationFrame(() => {
      if (scrollY < innerHeight) heroBg.style.transform = `translateY(${scrollY * 0.25}px) scale(1.06)`;
    }), { passive: true });
  }

  /* ---------- Search engine business data ---------- */
  const ld = JSON.parse($("#ld-json").textContent);
  const dayCodes = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
  Object.assign(ld, { name: c.business.name, telephone: CC.info.tel, openingHours: `${c.hours.days.map((d) => dayCodes[d]).join(",")} ${c.hours.open}-${c.hours.close}` });
  Object.assign(ld.address, { streetAddress: c.business.street, addressLocality: c.business.city, addressRegion: c.business.state });
  $("#ld-json").textContent = JSON.stringify(ld);

  /* ---------- Active nav link ---------- */
  const navLinks = $$('.site-nav a[href^="#"]');
  const spy = new IntersectionObserver((entries) => entries.forEach((entry) => {
    if (entry.isIntersecting) navLinks.forEach((a) => a.classList.toggle("is-current", a.getAttribute("href") === "#" + entry.target.id));
  }), { rootMargin: "-45% 0px -50% 0px" });
  navLinks.map((a) => $(a.getAttribute("href"))).filter(Boolean).forEach((s) => spy.observe(s));

  /* ---------- Treats ---------- */
  const shown = c.products.filter((p) => p.showOnHome && p.status !== "hidden");
  $("#treat-grid").append(...shown.map((p) => {
    const price = CC.priceLabel(p);
    return el("article", { class: "treat reveal", "data-cat": p.category },
      el("div", { class: "treat-img" }, el("img", { src: CC.img(p.image), alt: p.alt, loading: "lazy", width: "1200", height: "800" })),
      el("div", { class: "treat-body" }, p.tag && el("span", { class: "tag" }, p.tag), el("h3", {}, p.name), el("p", {}, p.description),
        el("div", { class: "treat-foot" }, el("span", { class: "price" }, p.status === "soldout" ? "Sold out" : price),
          p.status === "available" && el("a", { href: "shop.html#p-" + p.id }, "Order this", el("span", { class: "visually-hidden" }, ": " + p.name)))));
  }));
  const cats = [{ id: "all", name: "All" }, ...c.categories.filter((k) => shown.some((p) => p.category === k.id))];
  $(".filters").append(...cats.map((k, i) => el("button", {
    class: "filter" + (i ? "" : " is-active"), type: "button", "data-filter": k.id, "aria-pressed": String(!i),
    onclick: (e) => {
      $$(".filter").forEach((b) => { const on = b === e.currentTarget; b.classList.toggle("is-active", on); b.setAttribute("aria-pressed", String(on)); });
      $$(".treat").forEach((t) => { const show = k.id === "all" || t.dataset.cat === k.id; t.classList.toggle("is-hidden", !show); if (show) t.classList.add("is-in"); });
      CC.analytics.track("filter_treats", { category: k.id });
    },
  }, k.name)));

  /* ---------- Baking concepts (WAI-ARIA tabs) ---------- */
  const tabs = c.craft.map((k, i) => el("button", {
    role: "tab", type: "button", id: "tab-" + k.id, "aria-controls": "panel-" + k.id, "aria-selected": String(!i), tabindex: i ? "-1" : "0",
  }, k.name));
  const panels = c.craft.map((k, i) => el("div", { role: "tabpanel", id: "panel-" + k.id, "aria-labelledby": "tab-" + k.id, class: "craft-panel", hidden: i > 0 },
    el("img", { src: CC.img(k.image), alt: k.alt, loading: "lazy" }),
    el("div", {}, el("h3", {}, k.title), el("p", { class: "concept-key" }, "Key concept: ", el("strong", {}, k.concept)), el("p", {}, k.text),
      el("ul", { class: "steps" }, k.steps.map((s, n) => el("li", {}, el("span", {}, n + 1), s))))));
  $(".craft-tabs").append(...tabs);
  $(".craft-panels").append(...panels);
  function selectTab(i, focus) {
    tabs.forEach((t, n) => { t.setAttribute("aria-selected", String(n === i)); t.tabIndex = n === i ? 0 : -1; panels[n].hidden = n !== i; });
    if (focus) tabs[i].focus();
    tabs[i].scrollIntoView({ block: "nearest", inline: "nearest", behavior: CC.reduceMotion ? "auto" : "smooth" });
    CC.analytics.track("view_concept", { concept: c.craft[i].id });
  }
  tabs.forEach((t, i) => {
    t.addEventListener("click", () => selectTab(i));
    t.addEventListener("keydown", (e) => {
      const n = tabs.length, next = { ArrowRight: (i + 1) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }[e.key];
      if (next !== undefined) { e.preventDefault(); selectTab(next, true); }
    });
  });

  /* ---------- Gallery + lightbox ---------- */
  const lb = $("#lightbox"), lbImg = $("img", lb), lbClose = $(".lightbox-close", lb);
  let lastFocus = null;
  const closeLb = () => { lb.hidden = true; lbImg.removeAttribute("src"); document.body.style.overflow = ""; if (lastFocus) lastFocus.focus(); };
  $(".gallery").append(...c.gallery.map((g) => el("button", {
    type: "button", class: "g-item" + (g.size === "normal" ? "" : " g-" + g.size),
    onclick: (e) => {
      lastFocus = e.currentTarget;
      lbImg.src = CC.img(g.image); lbImg.alt = g.alt;
      lb.hidden = false; document.body.style.overflow = "hidden"; lbClose.focus();
    },
  }, el("img", { src: CC.img(g.image), alt: g.alt, loading: "lazy" }))));
  lbClose.addEventListener("click", closeLb);
  lb.addEventListener("click", (e) => { if (e.target === lb) closeLb(); });
  document.addEventListener("keydown", (e) => {
    if (lb.hidden) return;
    if (e.key === "Escape") closeLb();
    if (e.key === "Tab") { e.preventDefault(); lbClose.focus(); }
  });

  /* ---------- Open now badge ---------- */
  const now = CC.centralNow(), hm = now.slice(11);
  const open = CC.isOpenDay(c, now.slice(0, 10)) && hm >= c.hours.open && hm < c.hours.close;
  $("#open-status").textContent = open ? "Open now" : "Closed now";
  $("#open-status").classList.add(open ? "is-open" : "is-closed");

  /* ---------- Custom order form ---------- */
  const form = $("#order-form");
  form.elements.treat.append(...["Custom Cake", ...c.products.filter((p) => p.status !== "hidden").map((p) => p.name), "Dessert Table / Mixed"].map((n) => el("option", {}, n)));
  CC.orderForm(form, {
    build: (d, pickup) => ({
      message: `Your ${d.treat.toLowerCase()} request for ${pickup} is ready.`,
      summary: `Corner Crumb order request\nName: ${d.name.trim()}\nPhone: ${d.phone}\nTreat: ${d.treat}\nServings: ${d.servings || "-"}\nPickup: ${pickup}` +
        (d.notes.trim() ? `\nNotes: ${d.notes.trim()}` : ""),
      event: "generate_lead", params: { lead_type: "custom_order", treat: d.treat },
    }),
  });
});
