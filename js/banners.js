/* Marketing: scrolling announcement bar and banner carousel (Admin > Marketing) */
(function () {
  "use strict";
  const el = CC.el;

  function ticker(cfg) {
    const messages = cfg.messages.filter(CC.isLive);
    if (!cfg.enabled || !messages.length) return;
    const group = (copy) => el("div", { class: "ticker-group", "aria-hidden": copy ? "true" : null },
      messages.map((m) => {
        const url = CC.link(m.url), text = CC.fill(m.text);
        return url ? el("a", { href: url, tabindex: copy ? "-1" : null, "data-promo": m.id }, text) : el("span", {}, text);
      }));
    // Enough copies that the strip is never empty on wide screens
    const copies = Math.max(2, Math.ceil(12 / messages.length));
    const track = el("div", { class: "ticker-track" }, Array.from({ length: copies }, (_, i) => group(i > 0)));
    track.style.setProperty("--copies", copies);
    track.style.animationDuration = Math.max(5, cfg.secondsPerLoop) + "s";
    const pause = el("button", { class: "ticker-pause", type: "button", "aria-label": "Pause announcements" }, "❚❚");
    pause.addEventListener("click", () => {
      const off = track.classList.toggle("is-paused");
      pause.textContent = off ? "▶" : "❚❚";
      pause.setAttribute("aria-label", off ? "Play announcements" : "Pause announcements");
    });
    document.querySelector(".site-header").prepend(
      el("div", { class: "ticker", role: "region", "aria-label": "Announcements" }, track, pause));
    document.documentElement.classList.add("has-ticker");
  }

  function carousel(cfg) {
    const host = document.querySelector("[data-banners]");
    if (!host) return;
    const page = host.dataset.banners;
    const banners = cfg.banners.filter((b) => CC.isLive(b) && (b.placement === "both" || b.placement === page));
    if (!cfg.enabled || !banners.length) return;

    const promo = (b, i) => ({ promotion_id: b.id, promotion_name: b.title, creative_slot: `${page}_${i + 1}` });
    const slides = banners.map((b, i) => {
      const url = CC.link(b.url), src = CC.img(b.image);
      return el("div", { class: "banner", role: "group", "aria-roledescription": "slide", "aria-label": `${i + 1} of ${banners.length}` },
        src && el("img", { src, alt: b.alt }),
        el("div", { class: "banner-text" }, el("h2", {}, CC.fill(b.title)), b.text && el("p", {}, CC.fill(b.text)),
          url && b.buttonText && el("a", {
            class: "btn btn-light", href: url, onclick: () => CC.analytics.track("select_promotion", promo(b, i)),
          }, b.buttonText)));
    });
    const root = el("section", { class: "carousel", "aria-roledescription": "carousel", "aria-label": "Promotions" }, slides);
    host.replaceChildren(root);

    let now = 0, timer = null, playing = !CC.reduceMotion && banners.length > 1;
    const seen = new Set();
    const dots = banners.map((b, i) => el("button", { type: "button", class: "dot", "aria-label": `Show banner ${i + 1}`, onclick: () => { show(i); stop(); } }));
    function show(i) {
      now = (i + slides.length) % slides.length;
      slides.forEach((s, n) => { s.classList.toggle("is-current", n === now); s.inert = n !== now; });
      dots.forEach((d, n) => d.setAttribute("aria-current", String(n === now)));
      if (!seen.has(now)) { seen.add(now); CC.analytics.track("view_promotion", promo(banners[now], now)); }
    }
    const pause = el("button", { type: "button", class: "carousel-btn", onclick: () => (playing ? stop() : play()) });
    function label() { pause.textContent = playing ? "❚❚" : "▶"; pause.setAttribute("aria-label", playing ? "Pause banners" : "Play banners"); }
    function play() { playing = true; label(); clearInterval(timer); timer = setInterval(() => { if (!root.matches(":hover, :focus-within")) show(now + 1); }, Math.max(3, cfg.secondsPerSlide) * 1000); }
    function stop() { playing = false; label(); clearInterval(timer); }
    if (banners.length > 1) {
      root.append(el("div", { class: "carousel-controls" },
        el("button", { type: "button", class: "carousel-btn", "aria-label": "Previous banner", onclick: () => { show(now - 1); stop(); } }, "‹"),
        dots,
        el("button", { type: "button", class: "carousel-btn", "aria-label": "Next banner", onclick: () => { show(now + 1); stop(); } }, "›"), pause));
    }
    show(0);
    if (playing) play(); else label();
  }

  CC.banners = {
    render() { ticker(CC.content.marketing.ticker); carousel(CC.content.marketing.carousel); },
  };
})();
