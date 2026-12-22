/* Corner Crumb Bakery: site interactions (no dependencies) */
(function () {
  "use strict";
  document.documentElement.classList.add("js");

  const $ = (sel, ctx = document) => ctx.querySelector(sel);
  const $$ = (sel, ctx = document) => Array.from(ctx.querySelectorAll(sel));
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------- Footer year ---------- */
  const yearEl = $("#year");
  if (yearEl) yearEl.textContent = String(new Date().getFullYear());

  /* ---------- Mobile nav ---------- */
  const toggle = $(".nav-toggle");
  const nav = $("#site-nav");
  function setNav(open) {
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
    nav.classList.toggle("is-open", open);
  }
  toggle.addEventListener("click", () => setNav(toggle.getAttribute("aria-expanded") !== "true"));
  $$("a", nav).forEach((a) => a.addEventListener("click", () => setNav(false)));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setNav(false); });

  /* ---------- Header state, back-to-top, hero parallax ---------- */
  const header = $(".site-header");
  const toTop = $(".to-top");
  const heroBg = $(".hero-bg");
  let ticking = false;
  function onScroll() {
    const y = window.scrollY;
    header.classList.toggle("is-scrolled", y > 20);
    toTop.classList.toggle("is-visible", y > 700);
    if (heroBg && !reduceMotion && y < window.innerHeight) {
      heroBg.style.transform = `translateY(${y * 0.25}px) scale(1.06)`;
    }
    ticking = false;
  }
  window.addEventListener("scroll", () => {
    if (!ticking) { requestAnimationFrame(onScroll); ticking = true; }
  }, { passive: true });
  onScroll();

  /* ---------- Active nav link ---------- */
  const navLinks = $$('.site-nav a[href^="#"]');
  const sections = navLinks.map((a) => $(a.getAttribute("href"))).filter(Boolean);
  if ("IntersectionObserver" in window) {
    const spy = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          navLinks.forEach((a) => a.classList.toggle("is-current", a.getAttribute("href") === "#" + entry.target.id));
        }
      });
    }, { rootMargin: "-45% 0px -50% 0px" });
    sections.forEach((s) => spy.observe(s));
  }

  /* ---------- Reveal on scroll ---------- */
  const reveals = $$(".reveal");
  if ("IntersectionObserver" in window && !reduceMotion) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) { entry.target.classList.add("is-in"); io.unobserve(entry.target); }
      });
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add("is-in"));
  }

  /* ---------- Treat filters ---------- */
  const filters = $$(".filter");
  const treats = $$(".treat");
  filters.forEach((btn) => {
    btn.addEventListener("click", () => {
      const f = btn.dataset.filter;
      filters.forEach((b) => {
        const on = b === btn;
        b.classList.toggle("is-active", on);
        b.setAttribute("aria-pressed", String(on));
      });
      treats.forEach((card) => {
        const show = f === "all" || card.dataset.cat === f;
        card.classList.toggle("is-hidden", !show);
        if (show) card.classList.add("is-in");
      });
    });
  });

  /* ---------- Craft tabs (WAI-ARIA tabs pattern) ---------- */
  const tabs = $$('.craft-tabs [role="tab"]');
  function selectTab(tab, focus) {
    tabs.forEach((t) => {
      const on = t === tab;
      t.setAttribute("aria-selected", String(on));
      t.tabIndex = on ? 0 : -1;
      $("#" + t.getAttribute("aria-controls")).hidden = !on;
    });
    if (focus) tab.focus();
    tab.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => selectTab(tab, false));
    tab.addEventListener("keydown", (e) => {
      let next = null;
      if (e.key === "ArrowRight") next = tabs[(i + 1) % tabs.length];
      if (e.key === "ArrowLeft") next = tabs[(i - 1 + tabs.length) % tabs.length];
      if (e.key === "Home") next = tabs[0];
      if (e.key === "End") next = tabs[tabs.length - 1];
      if (next) { e.preventDefault(); selectTab(next, true); }
    });
  });

  /* ---------- Gallery lightbox ---------- */
  const lb = $("#lightbox");
  const lbImg = $("img", lb);
  const lbClose = $(".lightbox-close", lb);
  let lastFocus = null;
  function openLb(src, alt) {
    lastFocus = document.activeElement;
    lbImg.src = src; lbImg.alt = alt || "";
    lb.hidden = false;
    document.body.style.overflow = "hidden";
    lbClose.focus();
  }
  function closeLb() {
    lb.hidden = true;
    lbImg.src = "";
    document.body.style.overflow = "";
    if (lastFocus) lastFocus.focus();
  }
  $$(".g-item").forEach((item) => {
    item.addEventListener("click", () => openLb(item.dataset.full, $("img", item).alt));
  });
  lbClose.addEventListener("click", closeLb);
  lb.addEventListener("click", (e) => { if (e.target === lb) closeLb(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !lb.hidden) closeLb(); });
  lb.addEventListener("keydown", (e) => { if (e.key === "Tab") { e.preventDefault(); lbClose.focus(); } });

  /* ---------- Custom order form ---------- */
  const form = $("#order-form");
  const success = $("#form-success");
  const dateInput = $("#f-date");
  const timeInput = $("#f-time");

  // Business rules: open 9:00 AM–8:00 PM Central; orders need 4–48 hours' notice
  const OPEN_HOUR = 9, CLOSE_HOUR = 20, MIN_NOTICE_HOURS = 4;
  const TZ = "America/Chicago";

  // Current Central wall-clock time as "YYYY-MM-DDTHH:MM" (optionally shifted by N hours)
  function centralNow(addHours = 0) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hourCycle: "h23",
      }).formatToParts(new Date()).map((p) => [p.type, p.value])
    );
    const wall = new Date(`${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00Z`);
    wall.setUTCHours(wall.getUTCHours() + addHours);
    return wall.toISOString().slice(0, 16);
  }

  // Pickup slots every 30 minutes, 9:00 AM through 8:00 PM
  for (let m = OPEN_HOUR * 60; m <= CLOSE_HOUR * 60; m += 30) {
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    const h12 = ((Math.floor(m / 60) + 11) % 12) + 1;
    const opt = document.createElement("option");
    opt.value = `${hh}:${mm}`;
    opt.textContent = `${h12}:${mm} ${m < 720 ? "AM" : "PM"}`;
    timeInput.append(opt);
  }

  // Earliest pickup date is today (Central), or tomorrow if 4h notice runs past closing
  const earliest = centralNow(MIN_NOTICE_HOURS);
  const earliestDate = earliest.slice(11, 16) > `${CLOSE_HOUR}:00` ? centralNow(24).slice(0, 10) : earliest.slice(0, 10);
  dateInput.min = earliestDate < centralNow().slice(0, 10) ? centralNow().slice(0, 10) : earliestDate;

  // "Open now" badge in the contact section
  const status = $("#open-status");
  if (status) {
    const hm = centralNow().slice(11, 16);
    const open = hm >= `0${OPEN_HOUR}:00` && hm < `${CLOSE_HOUR}:00`;
    status.textContent = open ? "Open now" : "Closed now";
    status.classList.add(open ? "is-open" : "is-closed");
  }

  const validators = {
    name: (v) => v.trim().length >= 2 || "Please tell us your name.",
    phone: (v) => v.replace(/\D/g, "").length >= 10 || "Please enter a 10-digit phone number.",
    treat: (v) => v !== "" || "Please choose a treat.",
    date: (v) => {
      if (!v) return "Please pick a pickup date.";
      return v >= dateInput.min || "That date has passed. Please choose another.";
    },
    time: (v) => {
      if (!v) return "Please pick a pickup time.";
      if (v < `0${OPEN_HOUR}:00` || v > `${CLOSE_HOUR}:00`) return "Pickups are between 9:00 AM and 8:00 PM CST.";
      if (dateInput.value && `${dateInput.value}T${v}` < centralNow(MIN_NOTICE_HOURS)) {
        return "We need at least 4 hours' notice. Please choose a later time.";
      }
      return true;
    },
  };
  // Re-check the time whenever the date changes
  dateInput.addEventListener("change", () => { if (timeInput.value) validateField("time"); });

  function validateField(name) {
    const input = form.elements[name];
    const field = input.closest(".field");
    const result = validators[name](input.value);
    const msg = result === true ? "" : result;
    field.classList.toggle("has-error", !!msg);
    $(".error", field).textContent = msg;
    input.setAttribute("aria-invalid", msg ? "true" : "false");
    return !msg;
  }

  Object.keys(validators).forEach((name) => {
    const input = form.elements[name];
    input.addEventListener("blur", () => validateField(name));
    input.addEventListener("input", () => {
      if (input.closest(".field").classList.contains("has-error")) validateField(name);
    });
  });

  // Format phone as (555) 555-5555 while typing
  const phone = form.elements.phone;
  phone.addEventListener("input", () => {
    const d = phone.value.replace(/\D/g, "").slice(0, 10);
    let out = d;
    if (d.length > 6) out = `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
    else if (d.length > 3) out = `(${d.slice(0, 3)}) ${d.slice(3)}`;
    phone.value = out;
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const results = Object.keys(validators).map(validateField);
    if (results.includes(false)) {
      const firstBad = $(".has-error input, .has-error select", form);
      if (firstBad) firstBad.focus();
      return;
    }
    const data = Object.fromEntries(new FormData(form).entries());
    const dayName = new Date(data.date + "T12:00:00").toLocaleDateString(undefined, {
      weekday: "long", month: "long", day: "numeric",
    });
    const pretty = `${dayName} at ${timeInput.selectedOptions[0].textContent} CST`;
    const summary =
      `Corner Crumb order request\n` +
      `Name: ${data.name.trim()}\nPhone: ${data.phone}\n` +
      `Treat: ${data.treat}\nServings: ${data.servings || "-"}\nPickup: ${pretty}` +
      (data.notes.trim() ? `\nNotes: ${data.notes.trim()}` : "");

    // Built with textContent so user input is never parsed as HTML
    success.replaceChildren();
    const title = document.createElement("strong");
    title.textContent = `Almost done, ${data.name.trim().split(" ")[0]}!`;
    const body = document.createElement("p");
    body.textContent = `Your ${data.treat.toLowerCase()} request for ${pretty} is ready. Send it to Sai by text, or call, and we'll confirm details and pricing. Larger orders may need up to 48 hours' notice.`;
    const pre = document.createElement("pre");
    pre.className = "order-summary";
    pre.textContent = summary;
    const actions = document.createElement("div");
    actions.className = "hero-actions";
    const sms = document.createElement("a");
    sms.className = "btn";
    sms.id = "send-sms";
    sms.href = "sms:+18186756640?&body=" + encodeURIComponent(summary);
    sms.textContent = "Text My Order";
    const call = document.createElement("a");
    call.className = "btn btn-ghost";
    call.href = "tel:+18186756640";
    call.textContent = "Call (818) 675-6640";
    actions.append(sms, call);
    success.append(title, body, pre, actions);
    success.hidden = false;
    success.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
  });
})();
