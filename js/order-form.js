/* Pickup order form used by Custom Orders (home) and Checkout (shop).
   There is no server: a valid form produces a summary to text or call in. */
(function () {
  "use strict";
  const el = CC.el;

  /* opts.build(data, pickup) returns { summary, message, event, params, pay },
     where pay is an optional { label, start } that adds a pay-by-card button,
     opts.check() may return an error message that blocks the order */
  CC.orderForm = function (form, opts) {
    const c = CC.content, h = c.hours, E = form.elements;
    const success = form.querySelector(".form-success");
    const { date, time, phone } = E;

    // Pickup slots every 30 minutes within business hours
    const mins = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
    for (let m = mins(h.open); m <= mins(h.close); m += 30) {
      const v = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      time.append(el("option", { value: v }, CC.time12(v)));
    }
    const lastSlot = time.options[time.options.length - 1].value;

    // Earliest day that is open and still has a slot far enough ahead
    const today = CC.centralNow().slice(0, 10);
    for (let i = 0; i < 60; i++) {
      const d = new Date(new Date(today + "T12:00:00Z").getTime() + i * 86400000).toISOString().slice(0, 10);
      if (CC.isOpenDay(c, d) && `${d}T${lastSlot}` >= CC.centralNow(h.minNoticeHours)) { date.min = d; break; }
    }

    const validators = {
      name: (v) => v.trim().length >= 2 || "Please tell us your name.",
      phone: (v) => v.replace(/\D/g, "").length >= 10 || "Please enter a 10-digit phone number.",
      treat: (v) => v !== "" || "Please choose a treat.",
      date: (v) => {
        if (!v) return "Please pick a pickup date.";
        if (v < date.min) return `The earliest pickup is ${pretty(date.min)}.`;
        return CC.isOpenDay(c, v) || `We're closed that day. We're open ${CC.info.days}.`;
      },
      time: (v) => {
        if (!v) return "Please pick a pickup time.";
        return !date.value || `${date.value}T${v}` >= CC.centralNow(h.minNoticeHours) ||
          `We need at least ${h.minNoticeHours} hours' notice. Please choose a later time.`;
      },
    };
    const names = Object.keys(validators).filter((n) => E[n]);
    const pretty = (d) => new Date(d + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

    function validate(name) {
      const input = E[name], field = input.closest(".field"), result = validators[name](input.value);
      const msg = result === true ? "" : result;
      field.classList.toggle("has-error", !!msg);
      field.querySelector(".error").textContent = msg;
      input.setAttribute("aria-invalid", String(!!msg));
      return !msg;
    }
    names.forEach((n) => {
      E[n].addEventListener("blur", () => validate(n));
      E[n].addEventListener("input", () => { if (E[n].closest(".field").classList.contains("has-error")) validate(n); });
    });
    date.addEventListener("change", () => { if (time.value) validate("time"); });
    phone.addEventListener("input", () => {
      const d = phone.value.replace(/\D/g, "").slice(0, 10);
      phone.value = d.length > 6 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : d.length > 3 ? `(${d.slice(0, 3)}) ${d.slice(3)}` : d;
    });

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      success.hidden = true;
      if (names.map(validate).includes(false)) { form.querySelector(".has-error input, .has-error select").focus(); return; }
      const data = Object.fromEntries(new FormData(form).entries());
      const blocked = opts.check && opts.check();
      if (blocked) {
        success.replaceChildren(el("strong", {}, blocked));
        success.hidden = false;
        return;
      }
      const pickup = `${pretty(data.date)} at ${CC.time12(data.time)} CST`;
      const out = opts.build(data, pickup);
      const error = el("p", { class: "error", role: "alert" });
      const pay = out.pay && el("button", { type: "button", class: "btn btn-block", id: "pay-now" }, out.pay.label);
      if (pay) pay.addEventListener("click", async () => {
        pay.disabled = true; pay.textContent = "Opening secure checkout…"; error.textContent = "";
        try { await out.pay.start(); } catch (err) { error.textContent = err.message; pay.disabled = false; pay.textContent = out.pay.label; }
      });
      const who = c.business.contact.split(" ")[0];
      success.replaceChildren(
        el("strong", {}, `Almost done, ${data.name.trim().split(" ")[0]}!`),
        el("p", {}, `${out.message} ${pay ? `Pay now by card, or send it to ${who} by text or phone and pay at pickup.` : `Send it to ${who} by text, or call, and we'll confirm details and pricing.`} Larger orders may need up to ${h.maxNoticeHours} hours' notice.`),
        el("pre", { class: "order-summary" }, out.summary),
        ...(pay ? [pay, error] : []),
        el("div", { class: "hero-actions" },
          el("a", { class: pay ? "btn btn-ghost" : "btn", id: "send-sms", href: `sms:${CC.info.tel}?&body=${encodeURIComponent(out.summary)}` }, "Text My Order"),
          el("a", { class: "btn btn-ghost", href: "tel:" + CC.info.tel }, "Call " + CC.info.phone)));
      success.hidden = false;
      success.scrollIntoView({ block: "nearest", behavior: CC.reduceMotion ? "auto" : "smooth" });
      CC.analytics.track(out.event, out.params);
    });
  };
})();
