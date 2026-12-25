/* Shared content layer. Loads data/site.json (edited from /admin/) and exposes
   small helpers on window.CC used by every public page and by the admin. */
(function () {
  "use strict";
  const ROOT = new URL("../", document.currentScript.src).href;
  const CC = (window.CC = { ROOT });
  document.documentElement.classList.add("js");
  CC.reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- DOM helpers (text is never parsed as HTML) ---------- */
  CC.el = function (tag, props, ...kids) {
    const node = document.createElement(tag);
    Object.entries(props || {}).forEach(([k, v]) => {
      if (v === undefined || v === null || v === false) return;
      if (k === "class") node.className = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else if (k in node && typeof v !== "string") node[k] = v;
      else node.setAttribute(k, v === true ? "" : v);
    });
    node.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== false));
    return node;
  };
  CC.get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);

  /* ---------- Admin draft storage (this browser only) ---------- */
  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open("corner-crumb-admin", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("kv");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("kv", mode);
        const req = fn(tx.objectStore("kv"));
        tx.oncomplete = () => { open.result.close(); resolve(req.result); };
        tx.onerror = tx.onabort = () => { open.result.close(); reject(tx.error); };
      };
    });
  }
  CC.db = {
    get: (k) => idb("readonly", (s) => s.get(k)),
    set: (k, v) => idb("readwrite", (s) => s.put(v, k)),
    del: (k) => idb("readwrite", (s) => s.delete(k)),
  };

  /* ---------- Safe URLs ---------- */
  let draftImages = {};
  CC.setDraftImages = (map) => { draftImages = map || {}; };
  CC.img = function (path) {
    if (draftImages[path]) return draftImages[path];
    if (/^https:\/\//.test(path)) return path;
    return /^assets\/images\/[\w./-]+$/.test(path || "") && !path.includes("..") ? ROOT + path : "";
  };
  // Returns the link if its scheme is allowed, otherwise "" (blocks javascript: etc.)
  CC.link = function (url) {
    try {
      const ok = ["http:", "https:", "tel:", "mailto:", "sms:"].includes(new URL(url, ROOT).protocol);
      return url && ok ? url.trim() : "";
    } catch (e) { return ""; }
  };

  /* ---------- Formatting ---------- */
  const TZ = "America/Chicago";
  const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  // Central wall-clock time as "YYYY-MM-DDTHH:MM", shifted by N hours
  CC.centralNow = function (addHours = 0) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    const wall = new Date(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`);
    return new Date(wall.getTime() + addHours * 3600000).toISOString().slice(0, 16);
  };
  CC.time12 = function (hm) {
    const [h, m] = hm.split(":").map(Number);
    return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  };
  // Digits of a US number without the country code: "+1 818…" and "1818…" become "818…".
  // Area codes never start with 1, so a leading 1 is always the country code.
  CC.phoneDigits = (v) => v.replace(/\D/g, "").replace(/^1(?=\d)/, "");
  CC.validPhone = (v) => /^[2-9]\d{2}[2-9]\d{6}$/.test(CC.phoneDigits(v));
  // (818) 675-6640. Extra digits are kept, never cut off, so mistakes stay visible.
  CC.formatPhone = function (v) {
    const d = CC.phoneDigits(v);
    if (d.length > 10 || d.length < 4) return d;
    return d.length > 6 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : `(${d.slice(0, 3)}) ${d.slice(3)}`;
  };
  CC.isOpenDay = (c, date) => c.hours.days.includes(new Date(date + "T12:00:00Z").getUTCDay());
  CC.money = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(n);
  CC.hasPrice = (o) => typeof o.price === "number" && o.price >= 0;
  CC.priceLabel = function (product) {
    const prices = product.options.filter(CC.hasPrice).map((o) => o.price);
    if (!prices.length) return "";
    return (product.options.length > 1 ? "From " : "") + CC.money(Math.min(...prices));
  };
  // True when an item is switched on and today (Central) is inside its optional dates
  CC.isLive = function (item) {
    const today = CC.centralNow().slice(0, 10);
    return item.active && (!item.start || item.start <= today) && (!item.end || item.end >= today);
  };

  function derived(c) {
    const b = c.business, h = c.hours;
    return {
      phone: b.phone,
      tel: "+1" + b.phone.replace(/\D/g, "").slice(-10),
      city: `${b.city}, ${b.state}`,
      address: `${b.street}, ${b.city}, ${b.state}`,
      hours: `${CC.time12(h.open)} to ${CC.time12(h.close)}`,
      days: h.days.length === 7 ? "every day" : h.days.map((d) => DAYS[d]).join(", "),
      notice: h.minNoticeHours === h.maxNoticeHours ? `${h.minNoticeHours} hours` : `${h.minNoticeHours} to ${h.maxNoticeHours} hours`,
    };
  }
  // Replaces {hours}, {days}, {notice}, {phone}, {address} in marketing text
  CC.fill = (text) => text.replace(/\{(\w+)\}/g, (m, k) => CC.info[k] || m);

  /* ---------- Loading ---------- */
  CC.fetchContent = async function () {
    const res = await fetch(ROOT + "data/site.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("Could not load site content (" + res.status + ")");
    return res.json();
  };
  CC.use = function (content) { CC.content = content; CC.info = derived(content); };

  // ?preview=1 (opened from the admin) shows the unpublished draft in this tab only
  async function loadPublic() {
    const q = new URLSearchParams(location.search).get("preview");
    if (q === "1") sessionStorage.setItem("cc-preview", "1");
    if (q === "0") sessionStorage.removeItem("cc-preview");
    let draft = null;
    if (sessionStorage.getItem("cc-preview")) draft = await CC.db.get("draft").catch(() => null);
    if (draft) {
      CC.preview = true;
      CC.setDraftImages(draft.images);
      document.body.append(CC.el("div", { class: "preview-bar", role: "status" },
        "Previewing your unpublished draft ", CC.el("a", { href: "?preview=0" }, "Exit preview")));
    }
    CC.use(draft ? draft.content : await CC.fetchContent());
    return CC.content;
  }

  /* ---------- Fill in elements marked with data-* attributes ---------- */
  CC.bind = function () {
    const c = CC.content, i = CC.info;
    const each = (sel, fn) => document.querySelectorAll(sel).forEach(fn);
    each("[data-content]", (n) => {
      const key = n.dataset.content;
      const v = key[0] === "@" ? i[key.slice(1)] : CC.get(c, key);
      if (v !== undefined && v !== null) n.textContent = v;
    });
    each("[data-paragraphs]", (n) => n.replaceChildren(
      ...(CC.get(c, n.dataset.paragraphs) || "").split(/\n\s*\n/).map((t) => CC.el("p", {}, t))));
    each("[data-image]", (n) => {
      const o = CC.get(c, n.dataset.image), src = CC.img(o.image);
      if (src && n.src !== src) n.src = src;
      n.alt = o.alt;
    });
    each("[data-tel]", (n) => { n.href = "tel:" + i.tel; });
    const addr = encodeURIComponent(i.address);
    each("[data-map]", (n) => {
      if (n.dataset.map === "search") n.href = "https://www.google.com/maps/search/?api=1&query=" + addr;
      if (n.dataset.map === "dir") n.href = "https://www.google.com/maps/dir/?api=1&destination=" + addr;
      if (n.dataset.map === "embed") {
        const src = `https://www.google.com/maps/embed?origin=mfe&pb=!1m3!2m1!1s${addr}!6i15`;
        if (n.src !== src) n.src = src;
      }
    });
    each("#year", (n) => { n.textContent = new Date().getFullYear(); });
    document.documentElement.classList.toggle("shop-off", !c.shop.enabled);
  };

  /* ---------- Behavior shared by every public page ---------- */
  function chrome() {
    const toggle = document.querySelector(".nav-toggle"), nav = document.querySelector("#site-nav");
    const setNav = (open) => {
      toggle.setAttribute("aria-expanded", String(open));
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      nav.classList.toggle("is-open", open);
    };
    toggle.addEventListener("click", () => setNav(toggle.getAttribute("aria-expanded") !== "true"));
    nav.addEventListener("click", (e) => { if (e.target.closest("a")) setNav(false); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setNav(false); });
    const onScroll = () => {
      document.querySelector(".site-header").classList.toggle("is-scrolled", scrollY > 20);
      document.querySelector(".to-top").classList.toggle("is-visible", scrollY > 700);
    };
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  CC.reveal = function () {
    const items = document.querySelectorAll(".reveal:not(.is-in)");
    if (CC.reduceMotion || !("IntersectionObserver" in window)) { items.forEach((n) => n.classList.add("is-in")); return; }
    const io = new IntersectionObserver((entries) => entries.forEach((e) => {
      if (e.isIntersecting) { e.target.classList.add("is-in"); io.unobserve(e.target); }
    }), { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    items.forEach((n) => io.observe(n));
  };

  // Entry point for public pages: load, bind, run the page's own render, then shared extras
  CC.start = async function (render) {
    chrome();
    try {
      await loadPublic();
    } catch (err) {
      console.error(err);
      const box = document.querySelector("[data-load-error]");
      if (box) box.replaceChildren(CC.el("p", { class: "load-error" }, "We couldn't load our menu just now. Please refresh, or call us to order."));
      document.querySelectorAll(".reveal").forEach((n) => n.classList.add("is-in"));
      return;
    }
    CC.bind();
    CC.analytics.init();
    CC.banners.render();
    CC.cart.init();
    render(CC.content);
    CC.reveal();
    // Content was added after the browser's own jump to #section, so jump again
    const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView({ behavior: "instant" });
    document.documentElement.dataset.ready = "true";
  };
})();
