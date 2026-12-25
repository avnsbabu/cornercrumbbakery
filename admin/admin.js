/* Admin: edits a draft copy of data/site.json. The draft autosaves in this browser
   and nothing reaches customers until it is published. */
(async function () {
  "use strict";
  const el = CC.el, $ = (s) => document.querySelector(s);
  const view = $("#view");
  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  let draft, isLocal = false, saveTimer = null;

  /* ================= Draft ================= */
  const fresh = (content) => ({ content, images: {}, deleted: [], base: JSON.stringify(content) });
  const dirty = () => JSON.stringify(draft.content) !== draft.base;
  async function store() {
    clearTimeout(saveTimer);
    if (dirty()) await CC.db.set("draft", draft); else await CC.db.del("draft");
  }
  function changed() {
    CC.use(draft.content);
    showState();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => store().catch(() => toast("Your browser couldn't save this draft. Publish soon, or free up space.", true)), 300);
  }
  function showState() {
    const d = dirty();
    $("#state").textContent = d ? "Unpublished changes" : "Up to date";
    $("#state").classList.toggle("is-dirty", d);
  }
  async function newestContent() {
    if (!isLocal) {
      if (Publish.github.connected()) return Publish.github.read(Publish.github.branch);
      // The live site takes a minute or two to rebuild after publishing
      const last = await CC.db.get("published");
      if (last && Date.now() - last.time < 10 * 60000) return last.content;
    }
    return CC.fetchContent();
  }
  async function loadFresh() {
    draft = fresh(await newestContent());
    CC.setDraftImages(draft.images);
    await CC.db.del("draft");
    changed();
  }

  let toastTimer;
  function toast(msg, bad) {
    const t = $("#toast");
    t.textContent = msg; t.className = "toast" + (bad ? " bad" : ""); t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 7000 : 3000);
  }

  /* ================= Form building blocks ================= */
  const button = (text, onclick, cls = "btn ghost", props) => el("button", { type: "button", class: cls, onclick, ...props }, text);
  const newId = (prefix) => prefix + "-" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "item";

  let bound = [];
  function field(label, obj, key, o = {}) {
    let input;
    const set = (v) => {
      obj[key] = v;
      // The same value can be on screen twice (price list and product details)
      bound.forEach((b) => { if (b.obj === obj && b.key === key && b.input !== input) b.input.value = v === null ? "" : v; });
      changed();
    };
    if (o.type === "checkbox") {
      input = el("input", { type: "checkbox", checked: !!obj[key], onchange: () => set(input.checked) });
      return el("label", { class: "check" }, input, label);
    }
    if (o.options) {
      input = el("select", { onchange: () => set(input.value) }, o.options.map(([v, t]) => el("option", { value: v, selected: v === obj[key] }, t)));
    } else if (o.type === "textarea") {
      input = el("textarea", { rows: String(o.rows || 3), oninput: () => set(input.value) });
      input.value = obj[key];
    } else if (o.type === "number" || o.type === "price") {
      input = el("input", { type: "number", min: String(o.min || 0), step: o.type === "price" ? "0.01" : o.step || "1", placeholder: o.placeholder,
        oninput: () => { if (o.type === "price") set(input.value === "" ? null : Math.round(Number(input.value) * 100) / 100); else set(Number(input.value)); } });
      input.value = obj[key] === null ? "" : obj[key];
    } else {
      input = el("input", { type: o.type || "text", placeholder: o.placeholder, oninput: () => set(o.trim ? input.value.trim() : input.value) });
      input.value = obj[key];
    }
    bound.push({ obj, key, input });
    if (o.bare) { input.setAttribute("aria-label", label); return input; }
    return el("label", { class: "field" + (o.wide ? " wide" : "") }, el("span", {}, label), input, o.help && el("small", {}, o.help));
  }

  // Reorderable list of editable cards
  function list(arr, { title, body, make, addLabel, rerender, noun, canDelete }) {
    const move = (i, d) => { arr.splice(i + d, 0, arr.splice(i, 1)[0]); changed(); rerender(); };
    return el("div", { class: "list" },
      arr.map((item, i) => {
        const name = title(item) || "Untitled";
        const box = el("details", { class: "item", open: openItems.has(item), ontoggle: () => (box.open ? openItems.add(item) : openItems.delete(item)) },
          el("summary", {}, name), el("div", { class: "item-body", oninput: () => { box.firstChild.textContent = title(item) || "Untitled"; } }, body(item),
            el("div", { class: "row item-tools" },
              i > 0 && button("Move up", () => move(i, -1), "link", { "aria-label": `Move ${name} up` }),
              i < arr.length - 1 && button("Move down", () => move(i, 1), "link", { "aria-label": `Move ${name} down` }),
              button("Delete", () => {
                const no = canDelete && canDelete(item);
                if (no) return toast(no, true);
                if (!confirm(`Delete ${noun} "${name}"?`)) return;
                arr.splice(i, 1); changed(); rerender();
              }, "link danger", { "aria-label": `Delete ${name}` }))));
        return box;
      }),
      make && button(addLabel, () => { const n = make(); arr.push(n); openItems.add(n); changed(); rerender(); }));
  }
  const openItems = new WeakSet();
  const card = (title, ...kids) => el("section", { class: "card" }, title && el("h2", {}, title), ...kids);
  const grid = (...kids) => el("div", { class: "grid" }, ...kids);
  const page = (title, lead, ...kids) => view.replaceChildren(...[el("h1", {}, title), lead && el("p", { class: "lead" }, lead), ...kids].filter(Boolean));

  /* ================= Images ================= */
  // Shrinks photos for the web and strips hidden data such as GPS location
  async function prepare(file) {
    let bmp;
    try { bmp = await createImageBitmap(file); } catch (e) { throw new Error(`"${file.name}" can't be read as an image. Use JPG, PNG or WebP.`); }
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = el("canvas", { width: Math.round(bmp.width * scale), height: Math.round(bmp.height * scale) });
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    return cv.toDataURL("image/jpeg", 0.82);
  }
  async function addImage(file) {
    const data = await prepare(file);
    const path = `assets/images/uploads/${slug(file.name.replace(/\.\w+$/, ""))}-${Date.now().toString(36)}.jpg`;
    draft.images[path] = data;
    draft.content.images.push({ path, alt: "" });
    return path;
  }
  function picker(label, onPath, cls) {
    const input = el("input", { type: "file", accept: "image/jpeg,image/png,image/webp", class: "sr", onchange: async () => {
      if (!input.files[0]) return;
      try { await onPath(await addImage(input.files[0])); } catch (e) { toast(e.message, true); }
    } });
    return el("label", { class: cls || "btn ghost" }, label, input);
  }
  const used = (path) => {
    const { images, ...rest } = draft.content;
    return JSON.stringify(rest).split(JSON.stringify(path)).length - 1;
  };
  function imageField(label, obj, rerender) {
    const thumb = el("img", { alt: "", class: "thumb" });
    const show = () => { const s = CC.img(obj.image); thumb.hidden = !s; if (s) thumb.src = s; };
    show();
    const select = el("select", { "aria-label": label, onchange: () => {
      obj.image = select.value;
      const lib = draft.content.images.find((i) => i.path === select.value);
      obj.alt = lib ? lib.alt : "";
      changed(); rerender();
    } }, el("option", { value: "" }, "No image"), draft.content.images.map((i) => el("option", { value: i.path, selected: i.path === obj.image }, i.path.split("/").pop())));
    return el("div", { class: "image-field wide" }, thumb, el("div", {},
      el("span", { class: "label" }, label),
      el("div", { class: "row" }, select, picker("Upload new", (p) => { obj.image = p; obj.alt = ""; changed(); rerender(); })),
      field("Image description (read aloud to blind visitors)", obj, "alt")));
  }

  /* ================= Validation ================= */
  const WORKER = /^https:\/\/[\w.-]+\.workers\.dev$/;
  function problems() {
    const c = draft.content, out = [];
    const bad = (where, msg) => out.push({ where, msg });
    if (c.business.phone.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").length !== 10) bad("business", "Phone number needs 10 digits.");
    for (const k of ["name", "contact", "street", "city", "state"]) if (!c.business[k].trim()) bad("business", `Business ${k} is empty.`);
    if (!/^\d\d:\d\d$/.test(c.hours.open) || !/^\d\d:\d\d$/.test(c.hours.close) || c.hours.open >= c.hours.close) bad("business", "Closing time must be after opening time.");
    if (!c.hours.days.length) bad("business", "Choose at least one open day.");
    if (!(c.hours.minNoticeHours >= 0) || c.hours.minNoticeHours > c.hours.maxNoticeHours) bad("business", "Shortest notice can't be longer than the longest notice.");
    if (!c.hero.image) bad("content", "The top photo is missing.");
    if (c.shop.taxPercent > 30) bad("shop", "Tax percent looks too high.");
    if (!(c.shop.maxPerItem >= 1)) bad("shop", "Most of one item per order must be at least 1.");
    const pay = c.shop.payments || {};
    if (pay.endpoint && !WORKER.test(pay.endpoint)) bad("shop", "The payment server address should look like https://corner-crumb-payments.yourname.workers.dev");
    if (pay.enabled && !pay.endpoint && !isLocal) bad("shop", "Card payments are on, but the payment server address is empty.");
    c.categories.forEach((k) => { if (!k.name.trim()) bad("products", "A category has no name."); });
    c.products.forEach((p) => {
      const n = p.name.trim() || "Unnamed product";
      if (!p.name.trim()) bad("products", "A product has no name.");
      if (!p.options.length) bad("products", `${n}: add at least one size.`);
      p.options.forEach((o) => {
        if (!o.label.trim()) bad("products", `${n}: a size has no name.`);
        if (o.price !== null && !(o.price >= 0)) bad("products", `${n}: a price is not valid.`);
      });
      if (!p.image) bad("products", `${n}: choose an image.`);
    });
    const m = c.marketing;
    [...m.ticker.messages.map((x) => [x, x.text]), ...m.carousel.banners.map((x) => [x, x.title])].forEach(([x, t]) => {
      if (!t.trim()) bad("marketing", "A banner or message has no text.");
      if (x.url && !CC.link(x.url)) bad("marketing", `"${t}": the link isn't valid.`);
      if (x.start && x.end && x.start > x.end) bad("marketing", `"${t}": the last day is before the first day.`);
    });
    c.gallery.forEach((g) => { if (!g.image) bad("images", "A gallery photo has no image."); });
    c.craft.forEach((k) => { if (!k.image) bad("concepts", `${k.name}: choose an image.`); });
    const a = c.analytics;
    if ((a.enabled || a.measurementId) && !/^G-[A-Z0-9]+$/.test(a.measurementId)) bad("analytics", "The Measurement ID should look like G-ABC123XYZ.");
    return out;
  }
  const unpriced = () => draft.content.products.filter((p) => p.status !== "hidden" && p.options.some((o) => o.price === null));

  /* ================= Pages ================= */
  const pages = {
    dashboard: ["Dashboard", () => {
      const c = draft.content, miss = unpriced(), errs = problems();
      const live = [...c.marketing.ticker.messages, ...c.marketing.carousel.banners].filter(CC.isLive).length;
      const stat = (n, label, to) => el("a", { class: "stat", href: "#" + to }, el("strong", {}, n), label);
      page("Dashboard", "Edit anything here, preview it, then publish. Changes save automatically as a private draft.",
        el("div", { class: "stats" }, stat(c.products.length, "Products", "products"), stat(live, "Banners and messages showing", "marketing"),
          stat(c.images.length, "Images", "images"), stat(c.analytics.enabled ? "On" : "Off", "Google Analytics", "analytics")),
        card("To do",
          el("ul", { class: "todo" },
            errs.map((e) => el("li", { class: "bad" }, el("a", { href: "#" + e.where }, e.msg))),
            miss.length > 0 && el("li", {}, el("a", { href: "#products" }, `${miss.length} products have sizes without a price.`), " Customers see \"Price on request\" for those."),
            !c.analytics.enabled && el("li", {}, el("a", { href: "#analytics" }, "Connect Google Analytics"), " to see visits and orders started."),
            dirty() && el("li", {}, el("a", { href: "#publish" }, "Publish your changes"), " so customers can see them."),
            !errs.length && !miss.length && c.analytics.enabled && !dirty() && el("li", {}, "All done."))));
    }],

    products: ["Products & prices", function again() {
      const c = draft.content, cats = () => c.categories.map((k) => [k.id, k.name]);
      const statuses = [["available", "Available"], ["soldout", "Sold out"], ["hidden", "Hidden"]];
      page("Products & prices", "Leave a price blank to show \"Price on request\".",
        card("Quick price list", el("div", { class: "scroll" }, el("table", {}, el("thead", {}, el("tr", {}, ["Product", "Size", "Price ($)", "Status"].map((h) => el("th", {}, h)))),
          el("tbody", {}, c.products.flatMap((p) => p.options.map((o, i) => el("tr", {},
            el("td", {}, i ? "" : p.name), el("td", {}, o.label),
            el("td", {}, field(`Price of ${p.name}, ${o.label}`, o, "price", { type: "price", bare: true, placeholder: "On request" })),
            el("td", {}, i ? "" : field(`Status of ${p.name}`, p, "status", { options: statuses, bare: true })))))))) ),
        card("Product details", list(c.products, {
          noun: "product", title: (p) => p.name, rerender: again, addLabel: "Add product",
          make: () => ({ id: newId("p"), name: "", tag: "", category: (c.categories[0] || {}).id || "", description: "", image: "", alt: "", status: "available", showOnHome: true, options: [{ id: "o1", label: "Each", price: null }] }),
          body: (p) => grid(field("Name", p, "name"), field("Category", p, "category", { options: cats() }), field("Label on photo card", p, "tag"), field("Status", p, "status", { options: statuses }),
            field("Description", p, "description", { type: "textarea", wide: true }), imageField("Photo", p, again), field("Show on the home page", p, "showOnHome", { type: "checkbox" }),
            el("div", { class: "wide" }, el("span", { class: "label" }, "Sizes and prices"),
              p.options.map((o, i) => el("div", { class: "row" }, field("Size name", o, "label", { bare: true }), field(`Price for size ${i + 1}`, o, "price", { type: "price", bare: true, placeholder: "On request" }),
                p.options.length > 1 && button("Remove", () => { p.options.splice(i, 1); changed(); again(); }, "link danger", { "aria-label": `Remove size ${o.label}` }))),
              button("Add size", () => { p.options.push({ id: newId("o"), label: "", price: null }); changed(); again(); }))),
        })),
        card("Categories", list(c.categories, {
          noun: "category", title: (k) => k.name, rerender: again, addLabel: "Add category", make: () => ({ id: newId("c"), name: "" }),
          canDelete: (k) => c.products.some((p) => p.category === k.id) && "Move this category's products to another category first.",
          body: (k) => field("Name", k, "name"),
        })));
    }],

    orders: ["Orders", () => Orders.render(view, toast)],

    shop: ["Shop settings", () => {
      const s = draft.content.shop;
      s.payments = s.payments || { enabled: false, endpoint: "" }; // content saved before payments existed
      const result = el("p", { role: "status" });
      const testConnection = async () => {
        const at = isLocal ? "/__stripe" : s.payments.endpoint;
        result.className = ""; result.textContent = "Checking…";
        try {
          if (!isLocal && !WORKER.test(at)) throw new Error("Enter the payment server address first.");
          const res = await fetch(at + "/status").catch(() => { throw new Error("No answer from that address. Check it, and that the payment server is deployed."); });
          const j = await res.json();
          if (!res.ok) throw new Error(j.error);
          result.textContent = j.mode === "live" ? "Connected to Stripe in LIVE mode. Real cards will be charged." : "Connected to Stripe in test mode. No real money moves.";
        } catch (e) { result.className = "error"; result.textContent = e.message; }
      };
      page("Shop settings", "Customers build a cart, then pay by card if you turn that on, or text or call in the order.",
        card(null, grid(field("Shop is open for orders", s, "enabled", { type: "checkbox" }), field("Introduction", s, "intro", { type: "textarea", wide: true }),
          field("Sales tax (%)", s, "taxPercent", { type: "number", step: "0.001", help: "Added to the estimated total. 0 hides the tax line. Many bakery items are tax-exempt in Texas, so check before setting this." }),
          field("Most of one item per order", s, "maxPerItem", { type: "number", min: 1 }))),
        card("Card payments (Stripe)", el("p", {}, "Customers pay on Stripe's secure page. Paid orders appear in your Stripe dashboard with the items, pickup time and phone number. Carts with an unpriced item can't be paid online."),
          grid(field("Take card payments", s.payments, "enabled", { type: "checkbox" }),
            field("Payment server address", s.payments, "endpoint", { trim: true, wide: true, placeholder: "https://corner-crumb-payments.yourname.workers.dev", help: "STRIPE.md explains how to set this up. Never type a Stripe key here: everything on this page is public." })),
          isLocal && el("p", {}, "On this computer, payments use the test key in your .env file instead of this address."),
          el("div", { class: "row" }, button("Test connection", testConnection)), result),
        card("Pickup rules", el("p", {}, "Opening hours and order notice are under ", el("a", { href: "#business" }, "Business & hours"), ".")));
    }],

    marketing: ["Marketing & banners", function again() {
      const m = draft.content.marketing;
      const dates = (x) => [field("First day (optional)", x, "start", { type: "date" }), field("Last day (optional)", x, "end", { type: "date" })];
      const linkHelp = "For example shop.html, index.html#order or https://…";
      const flag = (x, t) => (t || "Untitled") + (CC.isLive(x) ? "" : " (not showing)");
      page("Marketing & banners", null,
        card("Scrolling announcement bar", el("p", {}, "Runs across the top of every page. You can use {hours}, {days}, {notice}, {phone} and {address} and they stay up to date."),
          grid(field("Show the bar", m.ticker, "enabled", { type: "checkbox" }), field("Seconds per loop (higher is slower)", m.ticker, "secondsPerLoop", { type: "number", min: 5 })),
          list(m.ticker.messages, {
            noun: "message", title: (x) => flag(x, x.text), rerender: again, addLabel: "Add message", make: () => ({ id: newId("t"), text: "", url: "", active: true, start: "", end: "" }),
            body: (x) => grid(field("Message", x, "text", { wide: true }), field("Link (optional)", x, "url", { help: linkHelp, trim: true }), field("Active", x, "active", { type: "checkbox" }), dates(x)),
          })),
        card("Banners", el("p", {}, "Large photo banners. With more than one, they rotate."),
          grid(field("Show banners", m.carousel, "enabled", { type: "checkbox" }), field("Seconds per banner", m.carousel, "secondsPerSlide", { type: "number", min: 3 })),
          list(m.carousel.banners, {
            noun: "banner", title: (x) => flag(x, x.title), rerender: again, addLabel: "Add banner",
            make: () => ({ id: newId("b"), title: "", text: "", image: "", alt: "", buttonText: "", url: "", placement: "both", active: true, start: "", end: "" }),
            body: (x) => grid(field("Headline", x, "title"), field("Where", x, "placement", { options: [["home", "Home page"], ["shop", "Shop page"], ["both", "Both"]] }),
              field("Text", x, "text", { type: "textarea", rows: 2, wide: true }), imageField("Photo", x, again), field("Button text", x, "buttonText"), field("Button link", x, "url", { help: linkHelp, trim: true }),
              field("Active", x, "active", { type: "checkbox" }), dates(x)),
          })));
    }],

    images: ["Images & gallery", function again() {
      const c = draft.content;
      const replace = (old) => (path) => {
        const swap = (o) => Object.entries(o).forEach(([k, v]) => { if (v === old) o[k] = path; else if (v && typeof v === "object") swap(v); });
        const { images, ...rest } = c;
        images.find((i) => i.path === path).alt = images.find((i) => i.path === old).alt;
        swap(rest);
        remove(old);
      };
      const remove = (path) => {
        c.images.splice(c.images.findIndex((i) => i.path === path), 1);
        if (draft.images[path]) delete draft.images[path]; else draft.deleted.push(path);
        changed(); again();
      };
      page("Images & gallery", "Photos are resized automatically. Only upload photos you took or have a license to use commercially.",
        card("Image library", el("div", { class: "row" }, picker("Upload image", () => { changed(); again(); }, "btn")),
          el("div", { class: "library" }, c.images.map((i) => {
            const n = used(i.path), name = i.path.split("/").pop();
            return el("figure", {}, el("img", { src: CC.img(i.path), alt: i.alt, loading: "lazy" }),
              el("figcaption", {}, el("strong", {}, name), el("small", {}, n ? `Used in ${n} place${n > 1 ? "s" : ""}` : "Not used"),
                field(`Default description of ${name}`, i, "alt", { bare: true, placeholder: "Description" }),
                el("div", { class: "row" }, picker("Replace", replace(i.path), "link"),
                  !n && button("Delete", () => { if (confirm(`Delete ${name}?`)) remove(i.path); }, "link danger", { "aria-label": `Delete ${name}` }))));
          }))),
        card("Home page gallery", list(c.gallery, {
          noun: "gallery photo", title: (g) => g.alt || g.image.split("/").pop(), rerender: again, addLabel: "Add photo to gallery", make: () => ({ image: "", alt: "", size: "normal" }),
          body: (g) => grid(imageField("Photo", g, again), field("Shape", g, "size", { options: [["normal", "Normal"], ["tall", "Tall"], ["wide", "Wide"]] })),
        })));
    }],

    content: ["Home page text", function again() {
      const c = draft.content;
      page("Home page text", null,
        card("Top of page", grid(field("Introduction", c.hero, "text", { type: "textarea", wide: true }), imageField("Background photo", c.hero, again))),
        card("Four highlights", c.values.map((v, i) => grid(field(`Heading ${i + 1}`, v, "title"), field(`Text ${i + 1}`, v, "text")))),
        card("Our Story", grid(field("Heading", c.story, "title"), field("Text", c.story, "text", { type: "textarea", rows: 8, wide: true, help: "Leave an empty line between paragraphs." }), imageField("Photo", c.story, again))));
    }],

    concepts: ["Baking concepts", function again() {
      const c = draft.content;
      page("Baking concepts", "The tabs in \"The Craft Behind Every Crumb\".", card(null, list(c.craft, {
        noun: "concept", title: (k) => k.name, rerender: again, addLabel: "Add concept", make: () => ({ id: newId("k"), name: "", title: "", concept: "", text: "", steps: ["", "", "", ""], image: "", alt: "" }),
        body: (k) => grid(field("Tab name", k, "name"), field("Heading", k, "title"), field("Key concept", k, "concept", { wide: true }), field("Explanation", k, "text", { type: "textarea", rows: 4, wide: true }),
          k.steps.map((s, i) => field(`Step ${i + 1}`, k.steps, i)), imageField("Photo", k, again)),
      })));
    }],

    business: ["Business & hours", () => {
      const c = draft.content, b = c.business, h = c.hours;
      page("Business & hours", "Used everywhere on the site, including the map, call buttons and order form.",
        card("Contact", grid(field("Business name", b, "name", { help: "Used for search engines. The logo is separate." }), field("Contact person", b, "contact"), field("Role", b, "contactRole"), field("Phone", b, "phone", { type: "tel" }), field("Street", b, "street"), field("City", b, "city"), field("State", b, "state"))),
        card("Hours (Central Time)", grid(field("Opens", h, "open", { type: "time" }), field("Closes", h, "close", { type: "time" })),
          el("fieldset", {}, el("legend", {}, "Open days"), el("div", { class: "row" }, DAYS.map((d, i) => {
            const box = el("input", { type: "checkbox", checked: h.days.includes(i), onchange: () => { h.days = DAYS.map((_, n) => n).filter((n) => (n === i ? box.checked : h.days.includes(n))); changed(); } });
            return el("label", { class: "check" }, box, d);
          })))),
        card("Order notice", grid(field("Shortest notice, small orders (hours)", h, "minNoticeHours", { type: "number", help: "The order forms enforce this one." }), field("Longest notice, large orders (hours)", h, "maxNoticeHours", { type: "number", help: "Shown to customers. You confirm it when you call." }))));
    }],

    analytics: ["Google Analytics", () => {
      const a = draft.content.analytics;
      const events = [["page_view", "Someone opens a page (automatic)"], ["view_item_list", "Shop products are shown"], ["add_to_cart / remove_from_cart", "Cart changes, with item and value"], ["view_cart", "Cart is seen with items in it"],
        ["begin_checkout", "Customer starts the pickup form"], ["generate_lead", "Order summary created (shop or custom order)"], ["add_payment_info", "Customer goes to Stripe to pay"], ["purchase", "Card payment completed, with value"], ["order_text_click", "Text My Order is tapped"], ["contact_call", "A phone link is tapped"],
        ["get_directions", "A map link is tapped"], ["view_promotion / select_promotion", "Banner shown or tapped"], ["filter_treats, view_concept", "Menu filter or baking tab used"]];
      page("Google Analytics", "Reports appear in Google Analytics, not here.",
        card("Connect", grid(field("Measurement ID", a, "measurementId", { placeholder: "G-XXXXXXXXXX", trim: true, help: "In Google Analytics: Admin, then Data streams, then your web stream." }),
          field("Turn on tracking", a, "enabled", { type: "checkbox" }), field("Debug mode (logs events to the browser console)", a, "debug", { type: "checkbox" })),
          el("p", {}, "Google Analytics uses cookies. Check whether you need a privacy notice before turning it on.")),
        card("What gets tracked", el("table", {}, el("tbody", {}, events.map(([k, v]) => el("tr", {}, el("td", {}, el("code", {}, k)), el("td", {}, v))))),
          el("p", {}, "Customer names, phone numbers and notes are never sent.")));
    }],

    publish: ["Publish", function again() {
      const errs = problems(), gh = Publish.github, d = dirty();
      const status = el("p", { role: "status" });
      const run = async (force) => {
        status.textContent = isLocal ? "Saving…" : "Publishing…"; status.className = "";
        go.disabled = true;
        try {
          await store();
          await (isLocal ? Publish.local : gh).save(draft, force);
          if (!isLocal) await CC.db.set("published", { content: draft.content, time: Date.now() });
          const shown = draft.images; // keep showing new photos until the live site has them
          draft = fresh(draft.content);
          CC.setDraftImages({ ...shown });
          await store(); showState(); again();
          toast(isLocal ? "Saved to your project folder" : "Published. The live site updates in a minute or two.");
        } catch (e) {
          status.textContent = e.message; status.className = "error"; go.disabled = false;
          if (e instanceof Publish.Conflict) status.append(" ", button("Publish anyway", () => run(true), "link danger"));
        }
      };
      const go = button(isLocal ? "Save to project folder" : "Publish to live site", () => run(false), "btn", { id: "publish-now", disabled: !d || errs.length > 0 || (!isLocal && !gh.connected()) });

      const repo = { name: gh.repo(), token: "" };
      const repoIn = el("input", { type: "text", value: repo.name }), tokenIn = el("input", { type: "password", autocomplete: "off", id: "gh-token" });
      const connect = async () => {
        try {
          await gh.connect(repoIn.value.trim(), tokenIn.value.trim());
          if (!dirty()) await loadFresh();
          toast("Connected to GitHub"); again();
        } catch (e) { toast(e.message, true); }
      };
      page("Publish", isLocal ? "You're running on your own computer. Saving updates the project files. Commit and push them to update the live site." : "Publishing saves your changes to GitHub, and the live site rebuilds itself.",
        errs.length > 0 && card("Fix these first", el("ul", { class: "todo" }, errs.map((e) => el("li", { class: "bad" }, el("a", { href: "#" + e.where }, e.msg))))),
        !isLocal && card("GitHub connection", gh.connected()
          ? el("div", { class: "row between" }, el("p", {}, `Connected to ${gh.repo()}. The connection ends when you close this tab.`), button("Disconnect", () => { gh.disconnect(); again(); }))
          : el("div", {}, el("p", {}, "Paste a GitHub access token to prove you own the site. It's kept in this tab only."),
            el("ol", {}, el("li", {}, "Open ", el("a", { href: "https://github.com/settings/personal-access-tokens/new", target: "_blank", rel: "noopener" }, "GitHub's new token page"), "."),
              el("li", {}, "Under Repository access, choose Only select repositories and pick this one."), el("li", {}, "Under Permissions, set Contents to Read and write. Leave the rest alone."), el("li", {}, "Generate it and paste it below. Never share it or save it in a file.")),
            grid(el("label", { class: "field" }, el("span", {}, "Repository"), repoIn), el("label", { class: "field" }, el("span", {}, "Access token"), tokenIn)), button("Connect", connect, "btn"))),
        card(d ? "Your draft has changes" : "Nothing to publish", el("div", { class: "row" }, go, d && button("Discard draft", async () => {
          if (!confirm("Throw away every unpublished change?")) return;
          try { await loadFresh(); toast("Draft discarded"); again(); } catch (e) { toast(e.message, true); }
        }, "link danger")), status));
    }],
  };

  /* ================= Start ================= */
  function route(focus) {
    const id = pages[location.hash.slice(1)] ? location.hash.slice(1) : "dashboard";
    document.querySelectorAll("#nav a").forEach((a) => (a.hash === "#" + id ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
    bound = [];
    pages[id][1]();
    if (focus) { scrollTo(0, 0); view.focus({ preventScroll: true }); }
  }
  $("#nav").append(...Object.entries(pages).map(([id, [name]]) => el("a", { href: "#" + id }, name)));
  $("#preview").addEventListener("click", async () => {
    const tab = window.open("about:blank"); // opened first so popup blockers allow it
    try {
      await store();
      if (tab) tab.location = CC.ROOT + (["products", "shop"].includes(location.hash.slice(1)) ? "shop.html" : "index.html") + "?preview=1";
    } catch (e) { if (tab) tab.close(); toast("Couldn't open the preview: " + e.message, true); }
  });

  try {
    isLocal = await Publish.local.available();
    $("#go-publish").textContent = isLocal ? "Save" : "Publish";
    draft = await CC.db.get("draft");
    if (draft) { CC.setDraftImages(draft.images); CC.use(draft.content); showState(); } else await loadFresh();
    addEventListener("hashchange", () => route(true));
    route();
    document.documentElement.dataset.ready = "true";
  } catch (e) {
    console.error(e);
    view.replaceChildren(el("h1", {}, "Couldn't load the admin"), el("p", {}, e.message));
  }
})();
