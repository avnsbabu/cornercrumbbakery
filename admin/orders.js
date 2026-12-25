/* Order book. Orders arrive by text message, so they are pasted in here.
   Customer details stay in this browser: the GitHub repository is public. */
(function () {
  "use strict";
  const el = CC.el;
  const STATUSES = ["New", "Confirmed", "Ready", "Picked up", "Cancelled"];

  function parse(raw) {
    const text = raw.replace(/\r/g, "").trim();
    const line = (k) => { const m = text.match(new RegExp("^" + k + ": *(.*)$", "m")); return m ? m[1].trim() : ""; };
    if (!/^Corner Crumb order/m.test(text) || !line("Name")) return null;
    const items = text.match(/^Items:\n((?:- .*(?:\n|$))+)/m);
    const notes = text.match(/^Notes: ([\s\S]*)$/m);
    return {
      ref: (text.match(/^Corner Crumb order (CC-\w+)/m) || [])[1] || "Custom",
      name: line("Name"), phone: line("Phone"), pickup: line("Pickup"),
      items: items ? items[1].trim().replace(/^- /gm, "") : `${line("Treat")} (servings: ${line("Servings")})`,
      total: line("Estimated total"), notes: notes ? notes[1].trim() : "",
    };
  }

  function csv(orders) {
    const cols = ["ref", "status", "name", "phone", "pickup", "items", "total", "notes", "added"];
    // A leading quote stops spreadsheets from running customer text as a formula
    const cell = (v) => `"${String(v || "").replace(/^([=+\-@\t])/, "'$1").replace(/"/g, '""')}"`;
    return [cols.join(","), ...orders.map((o) => cols.map((k) => cell(o[k])).join(","))].join("\r\n");
  }

  async function render(view, toast) {
    const orders = (await CC.db.get("orders")) || [];
    const save = async () => { await CC.db.set("orders", orders); render(view, toast); };
    const box = el("textarea", { rows: "6", "aria-label": "Order text", placeholder: "Corner Crumb order CC-…\nName: …" });
    const add = async () => {
      const o = parse(box.value);
      if (!o) return toast("That doesn't look like an order. Paste the whole text message.", true);
      if (o.ref !== "Custom" && orders.some((x) => x.ref === o.ref)) return toast(`Order ${o.ref} is already in the list.`, true);
      orders.unshift({ ...o, status: "New", added: new Date().toLocaleString("en-US") });
      await save();
      toast("Order added");
    };
    const download = () => {
      const a = el("a", { href: URL.createObjectURL(new Blob(["\ufeff" + csv(orders)], { type: "text/csv" })), download: "corner-crumb-orders.csv" });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    view.replaceChildren(
      el("h1", {}, "Orders"),
      el("p", { class: "lead" }, "Customers send their order to your phone by text. Paste the message here to track it. Orders are kept only in this browser on this device, so export a copy regularly."),
      el("section", { class: "card" }, el("h2", {}, "Add an order"), box, el("button", { type: "button", class: "btn", onclick: add }, "Add order")),
      el("section", { class: "card" },
        el("div", { class: "row between" }, el("h2", {}, `Order list (${orders.length})`), orders.length > 0 && el("button", { type: "button", class: "btn ghost", onclick: download }, "Export CSV")),
        !orders.length && el("p", {}, "No orders yet."),
        orders.map((o, i) => el("article", { class: "order" },
          el("div", {}, el("strong", {}, `${o.ref} · ${o.name}`), el("div", {}, o.phone), el("div", {}, "Pickup: " + o.pickup)),
          el("div", { class: "pre" }, o.items + (o.total ? "\nTotal: " + o.total : "") + (o.notes ? "\nNotes: " + o.notes : "")),
          el("div", { class: "row" },
            el("select", { "aria-label": `Status of ${o.ref}`, onchange: (e) => { o.status = e.target.value; save(); } },
              STATUSES.map((s) => el("option", { selected: s === o.status }, s))),
            el("button", { type: "button", class: "link danger", onclick: () => { if (confirm(`Delete order ${o.ref} for ${o.name}?`)) { orders.splice(i, 1); save(); } } }, "Delete"))))));
  }
  window.Orders = { render, parse, csv };
})();
