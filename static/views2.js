"use strict";
/* Views part 2: pipeline, tasks, calendar, quotes, products, reports, team, settings. */

/* ================= pipeline ================= */
const PIPE = { q: "", owner: "" };
async function viewPipeline(root) {
  const p = new URLSearchParams();
  if (PIPE.q) p.set("q", PIPE.q);
  if (PIPE.owner) p.set("owner_id", PIPE.owner);
  const deals = await api(`/deals?${p}`);
  const open = deals.filter((d) => !["won", "lost"].includes(d.stage));
  root.innerHTML = `<div class="page-head"><div><h1>Pipeline</h1><div class="sub">${open.length} open deals worth ${esc(inrC(open.reduce((a, d) => a + d.value, 0)))} · forecast ${esc(inrC(open.reduce((a, d) => a + d.value * d.probability / 100, 0)))}</div></div>
    <div class="actions"><div class="pop-wrap"><button class="btn" data-pop="data" id="pl-more">${icon("download", "sm")} Import / Export</button></div><button class="btn primary" id="pl-add">${icon("plus", "sm")} Add deal</button></div></div>
    <div class="toolbar"><input class="input search" id="pl-q" type="search" placeholder="Search deals" aria-label="Search deals" value="${esc(PIPE.q)}">
      ${canManage() ? `<select class="select" id="pl-owner" aria-label="Owner"><option value="">All owners</option>${S.users.filter((u) => u.active).map((u) => `<option value="${u.id}" ${String(PIPE.owner) === String(u.id) ? "selected" : ""}>${esc(u.name)}</option>`).join("")}</select>` : ""}</div>
    ${deals.length || PIPE.q ? "" : emptyState("briefcase", "No deals yet", "Deals track a sale from first conversation to close. Add your first one, then drag it across the stages.", `<button class="btn primary" id="pl-empty">${icon("plus", "sm")} Add deal</button>`)}
    <div class="board" ${!deals.length && !PIPE.q ? "hidden" : ""}>${STAGES.map((s) => {
      const items = deals.filter((d) => d.stage === s.id);
      return `<div class="col" data-stage="${s.id}" style="--c:${s.color}"><div class="col-head"><div class="row"><strong>${esc(s.label)}</strong><span class="n">${items.length}</span></div><div class="sum">${esc(inrC(items.reduce((a, d) => a + d.value, 0)))}</div></div>
        ${items.map((d) => { const late = !["won", "lost"].includes(d.stage) && d.expected_close && daysUntil(d.expected_close) < 0;
          return `<div class="dcard" draggable="true" data-id="${d.id}" tabindex="0" role="button" aria-label="${esc(d.title)}"><div class="t">${esc(d.title)}</div><div class="co">${esc(d.company_name || d.contact_name || "No company")}</div>
            <div class="foot"><span class="val">${esc(inrC(d.value))}</span>${avatar(d.owner_name, "sm")}</div>
            ${d.expected_close ? `<div class="meta ${late ? "late" : ""}">${icon("calendar", "sm")} ${late ? "Overdue · " : ""}${esc(fmtShort(d.expected_close))}</div>` : ""}</div>`; }).join("")}
        <button class="col-add" data-add-stage="${s.id}">${icon("plus", "sm")} Add</button></div>`;
    }).join("")}</div>`;
  const add = () => dealForm();
  $("#pl-add", root).onclick = add;
  const ea = $("#pl-empty", root); if (ea) ea.onclick = add;
  $("#pl-more", root).onclick = (e) => popMenu(e.currentTarget, `<button data-pick="export">${icon("download", "sm")} Export deals as CSV</button><button data-pick="import">${icon("upload", "sm")} Import deals from CSV</button>`, (a) => (a === "export" ? downloadURL("/api/export/deals") : openImport("deals", "deals")));
  $("#pl-q", root).addEventListener("change", (e) => { PIPE.q = e.target.value.trim(); S.refreshView(); });
  const ow = $("#pl-owner", root); if (ow) ow.onchange = () => { PIPE.owner = ow.value; S.refreshView(); };
  on(root, "click", "[data-add-stage]", (e, b) => dealForm({}, { stage: b.dataset.addStage, probability: STAGE_PROB[b.dataset.addStage] }));
  on(root, "click", ".dcard", (e, c) => openRecord("deal", c.dataset.id));
  on(root, "keydown", ".dcard", (e, c) => { if (e.key === "Enter") openRecord("deal", c.dataset.id); });
  on(root, "dragstart", ".dcard", (e, c) => { e.dataTransfer.setData("text/plain", c.dataset.id); e.dataTransfer.effectAllowed = "move"; c.classList.add("dragging"); });
  on(root, "dragend", ".dcard", (e, c) => c.classList.remove("dragging"));
  $$(".col", root).forEach((col) => {
    col.addEventListener("dragover", (e) => { e.preventDefault(); col.classList.add("over"); });
    col.addEventListener("dragleave", (e) => { if (!col.contains(e.relatedTarget)) col.classList.remove("over"); });
    col.addEventListener("drop", async (e) => {
      e.preventDefault(); col.classList.remove("over");
      const deal = deals.find((x) => x.id === Number(e.dataTransfer.getData("text/plain")));
      if (!deal) return;
      try { if (await setDealStage(deal, col.dataset.stage)) await changed(); } catch (ex) { toast(ex.message, { error: true }); }
    });
  });
}

/* ================= tasks ================= */
const TASKF = { state: "open", priority: "", q: "" };
async function viewTasks(root) {
  const tasks = await api("/tasks");
  root.innerHTML = `<div class="page-head"><div><h1>Tasks</h1><div class="sub">${tasks.filter((t) => !t.done).length} open · ${tasks.filter((t) => t.done).length} completed</div></div><div class="actions"><button class="btn primary" id="tk-add">${icon("plus", "sm")} Add task</button></div></div>
    <form class="quick-add" id="tk-quick"><input class="input" name="title" placeholder="Quick add: type a task and press Enter (due today)" aria-label="Quick add task"><button class="btn" type="submit">Add</button></form>
    <div class="toolbar"><div class="seg" role="group" aria-label="Show">${[["open", "Open"], ["done", "Completed"], ["all", "All"]].map(([k, l]) => `<button data-state="${k}" class="${TASKF.state === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <select class="select" id="tk-pr" aria-label="Priority"><option value="">Any priority</option>${PRIORITIES.map((p) => `<option value="${p.id}" ${TASKF.priority === p.id ? "selected" : ""}>${p.label}</option>`).join("")}</select>
      <input class="input search" id="tk-q" type="search" placeholder="Search tasks" aria-label="Search tasks" value="${esc(TASKF.q)}"></div><div id="tk-list"></div>`;
  const draw = () => {
    const t0 = todayISO(), q = TASKF.q.toLowerCase();
    let list = tasks.filter((t) => (TASKF.state === "all" || (TASKF.state === "done") === !!t.done) && (!TASKF.priority || t.priority === TASKF.priority) && (!q || t.title.toLowerCase().includes(q)));
    const groups = TASKF.state === "done" ? [["Completed", list]] : [
      ["Overdue", list.filter((t) => !t.done && t.due_date && t.due_date < t0)], ["Today", list.filter((t) => !t.done && t.due_date === t0)],
      ["Upcoming", list.filter((t) => !t.done && t.due_date > t0)], ["No date", list.filter((t) => !t.done && !t.due_date)], ["Completed", list.filter((t) => t.done)],
    ];
    const html = groups.filter(([, g]) => g.length).map(([name, g]) => `<div class="task-group"><h5>${name} <span class="pill ${name === "Overdue" ? "overdue" : ""}">${g.length}</span></h5>${g.map((t) => `<div class="task ${t.done ? "done" : ""}">
      <input type="checkbox" data-done="${t.id}" ${t.done ? "checked" : ""} aria-label="Mark ${esc(t.title)} as done"><div><div class="tt">${esc(t.title)}</div>
      <div class="sub">${esc(dueInfo(t).text)}${t.contact_name ? ` · ${esc(t.contact_name)}` : ""}${t.deal_title ? ` · ${esc(t.deal_title)}` : ""}${t.lead_name ? ` · ${esc(t.lead_name)}` : ""}${canManage() && t.owner_name ? ` · ${esc(t.owner_name)}` : ""}</div></div>
      <div class="actions">${pill(t.priority[0].toUpperCase() + t.priority.slice(1), t.priority)}<button class="btn ghost icon sm" data-edit="${t.id}" aria-label="Edit task">${icon("edit", "sm")}</button><button class="btn ghost icon sm" data-del="${t.id}" aria-label="Delete task">${icon("trash", "sm")}</button></div></div>`).join("")}</div>`).join("");
    $("#tk-list", root).innerHTML = html || emptyState("checksq", TASKF.state === "done" ? "Nothing completed yet" : "No tasks here", TASKF.state === "open" ? "You're clear. Add a follow-up so no lead goes cold." : "Try changing the filters.", TASKF.state === "open" ? `<button class="btn primary" id="tk-empty">${icon("plus", "sm")} Add task</button>` : "");
    const e = $("#tk-empty", root); if (e) e.onclick = () => openTaskForm();
  };
  $("#tk-add", root).onclick = () => openTaskForm();
  $("#tk-quick", root).onsubmit = async (e) => {
    e.preventDefault();
    const title = e.target.title.value.trim();
    if (!title) return;
    try { await post("/tasks", { title, due_date: todayISO() }); toast("Task added"); await changed(); } catch (ex) { toast(ex.message, { error: true }); }
  };
  on(root, "click", "[data-state]", (e, b) => { TASKF.state = b.dataset.state; $$("[data-state]", root).forEach((x) => x.classList.toggle("on", x === b)); draw(); });
  $("#tk-pr", root).onchange = (e) => { TASKF.priority = e.target.value; draw(); };
  $("#tk-q", root).oninput = (e) => { TASKF.q = e.target.value.trim(); draw(); };
  on(root, "change", "[data-done]", async (e, cb) => {
    try { await put(`/tasks/${cb.dataset.done}`, { done: cb.checked }); toast(cb.checked ? "Task completed" : "Task reopened"); await changed(); } catch (ex) { toast(ex.message, { error: true }); }
  });
  on(root, "click", "[data-edit]", (e, b) => openTaskForm(tasks.find((t) => t.id === Number(b.dataset.edit))));
  on(root, "click", "[data-del]", async (e, b) => {
    const t = tasks.find((x) => x.id === Number(b.dataset.del));
    try { await del(`/tasks/${t.id}`); await changed(); toast("Task deleted"); } catch (ex) { toast(ex.message, { error: true }); }
  });
  draw();
}

/* ================= calendar ================= */
const CAL = { ym: todayISO().slice(0, 7), sel: todayISO() };
async function viewCalendar(root) {
  const [tasks, deals] = await Promise.all([api("/tasks"), api("/deals")]);
  const [y, m] = CAL.ym.split("-").map(Number), first = new Date(y, m - 1, 1), start = new Date(y, m - 1, 1 - ((first.getDay() + 6) % 7));
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return isoOf(d); });
  const evFor = (iso) => [
    ...tasks.filter((t) => t.due_date === iso).map((t) => ({ kind: "task", id: t.id, text: t.title, cls: `${t.priority} ${t.done ? "done" : ""}`, done: t.done })),
    ...deals.filter((d) => d.expected_close === iso && !["won", "lost"].includes(d.stage)).map((d) => ({ kind: "deal", id: d.id, text: `${inrC(d.value)} ${d.title}`, cls: "deal" })),
  ];
  const t0 = todayISO(), sel = evFor(CAL.sel);
  root.innerHTML = `<div class="page-head"><div><h1>${esc(new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" }))}</h1><div class="sub">Task due dates and expected deal closes</div></div>
    <div class="actions"><button class="btn icon" id="cal-prev" aria-label="Previous month">${icon("left")}</button><button class="btn" id="cal-today">Today</button><button class="btn icon" id="cal-next" aria-label="Next month">${icon("right")}</button></div></div>
    <div class="cal-grid">${["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => `<div class="cal-dow">${d}</div>`).join("")}
    ${days.map((iso) => { const ev = evFor(iso), inM = iso.slice(0, 7) === CAL.ym;
      return `<div class="cal-day ${inM ? "" : "out"} ${iso === t0 ? "today" : ""} ${iso === CAL.sel ? "sel" : ""}" data-day="${iso}" tabindex="0" role="button" aria-label="${esc(fmtDate(iso))}, ${ev.length} items"><span class="dn">${Number(iso.slice(8))}</span>
        ${ev.slice(0, 2).map((e) => `<div class="ev ${e.cls}">${esc(e.text)}</div>`).join("")}${ev.length > 2 ? `<div class="ev-more">+${ev.length - 2} more</div>` : ""}</div>`; }).join("")}</div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h3>${esc(fmtDate(CAL.sel))}</h3><button class="btn sm" id="cal-add">${icon("plus", "sm")} Add task</button></div>
      ${sel.length ? `<ul class="list">${sel.map((e) => `<li><div class="grow">${e.kind === "deal" ? link("deal", e.id, e.text) : `<button class="linklike" data-cal-task="${e.id}">${esc(e.text)}</button>`}</div>${pill(e.kind === "deal" ? "Deal closes" : e.done ? "Done" : "Task", e.kind === "deal" ? "proposal" : e.done ? "won" : "")}</li>`).join("")}</ul>` : '<p class="sub" style="margin:0">Nothing scheduled for this day.</p>'}</div>`;
  const shift = (n) => { const d = new Date(y, m - 1 + n, 1); CAL.ym = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; S.refreshView(); };
  $("#cal-prev", root).onclick = () => shift(-1); $("#cal-next", root).onclick = () => shift(1);
  $("#cal-today", root).onclick = () => { CAL.ym = t0.slice(0, 7); CAL.sel = t0; S.refreshView(); };
  $("#cal-add", root).onclick = () => openTaskForm({}, { due_date: CAL.sel });
  on(root, "click", "[data-day]", (e, d) => { CAL.sel = d.dataset.day; S.refreshView(); });
  on(root, "keydown", "[data-day]", (e, d) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); CAL.sel = d.dataset.day; S.refreshView(); } });
  on(root, "click", "[data-cal-task]", (e, b) => openTaskForm(tasks.find((t) => t.id === Number(b.dataset.calTask))));
}

/* ================= quotes ================= */
function calcQuote(items, discount) {
  const sub = items.reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.price) || 0), 0), disc = sub * (Number(discount) || 0) / 100;
  const tax = items.reduce((a, i) => a + (Number(i.qty) || 0) * (Number(i.price) || 0) * (1 - (Number(discount) || 0) / 100) * (Number(i.tax_percent) || 0) / 100, 0);
  return { sub, disc, tax, total: sub - disc + tax };
}
async function quoteEditor(quote, prefill = {}) {
  const [deals, contacts, products] = await Promise.all([loadOpts("deals"), loadOpts("contacts"), api("/products?active=1")]);
  const q = quote || { items: [{ description: "", qty: 1, price: 0, tax_percent: 18 }], discount: 0, issue_date: todayISO(), valid_until: addDays(todayISO(), 15), ...prefill };
  let items = q.items.map((i) => ({ ...i }));
  const sel = (name, opts, val) => `<select class="select" name="${name}">${opts.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(val ?? "") ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`;
  const m = openModal({
    title: quote ? `Edit ${quote.number}` : "New quote", size: "lg",
    body: `<form id="qe" novalidate><div class="form-error" hidden></div><div class="form-grid">
      <div><label class="lbl">Deal</label>${sel("deal_id", deals, q.deal_id)}</div><div><label class="lbl">Contact</label>${sel("contact_id", contacts, q.contact_id)}</div>
      <div><label class="lbl">Issue date</label><input class="input" type="date" name="issue_date" value="${esc(q.issue_date)}"></div><div><label class="lbl">Valid until</label><input class="input" type="date" name="valid_until" value="${esc(q.valid_until)}"></div></div>
      <h4 style="margin:18px 0 8px">Line items</h4><table class="items-edit" style="width:100%"><thead><tr><th>Description</th><th style="width:70px">Qty</th><th style="width:110px">Price (₹)</th><th style="width:70px">Tax %</th><th style="width:34px"></th></tr></thead><tbody id="qe-items"></tbody></table>
      <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><button type="button" class="btn sm" id="qe-add">${icon("plus", "sm")} Add line</button>
        ${products.length ? `<select class="select" id="qe-prod" style="width:auto;max-width:240px" aria-label="Add a product"><option value="">Add from products…</option>${products.map((p) => `<option value="${p.id}">${esc(p.name)} (${esc(inr(p.price))})</option>`).join("")}</select>` : ""}</div>
      <div class="form-grid" style="margin-top:14px"><div><label class="lbl">Discount %</label><input class="input" type="number" name="discount" min="0" max="100" step="any" value="${esc(q.discount)}"></div><div class="totals-box" id="qe-tot" style="margin:0;width:auto"></div></div>
      <div style="margin-top:14px"><label class="lbl">Notes</label><textarea class="textarea" name="notes">${esc(q.notes || "")}</textarea></div></form>`,
    footer: `<button class="btn" data-x>Cancel</button><button class="btn primary" type="submit" form="qe">${quote ? "Save quote" : "Create quote"}</button>`,
  });
  const form = $("#qe", m.el), body = $("#qe-items", m.el);
  const drawTotals = () => {
    const t = calcQuote(items, form.elements.discount.value);
    $("#qe-tot", m.el).innerHTML = `<div><span>Subtotal</span><span>${esc(inr(t.sub))}</span></div>${t.disc ? `<div><span>Discount</span><span>-${esc(inr(t.disc))}</span></div>` : ""}<div><span>Tax</span><span>${esc(inr(t.tax))}</span></div><div class="grand"><span>Total</span><span>${esc(inr(t.total))}</span></div>`;
  };
  const drawItems = () => {
    body.innerHTML = items.map((it, i) => `<tr><td><input class="input" data-i="${i}" data-f="description" value="${esc(it.description)}" placeholder="Item or service" aria-label="Description"></td>
      <td><input class="input" type="number" min="0" step="any" data-i="${i}" data-f="qty" value="${esc(it.qty)}" aria-label="Quantity"></td><td><input class="input" type="number" min="0" step="any" data-i="${i}" data-f="price" value="${esc(it.price)}" aria-label="Price"></td>
      <td><input class="input" type="number" min="0" step="any" data-i="${i}" data-f="tax_percent" value="${esc(it.tax_percent)}" aria-label="Tax percent"></td><td><button type="button" class="btn ghost icon sm" data-rm="${i}" aria-label="Remove line">${icon("x", "sm")}</button></td></tr>`).join("");
    drawTotals();
  };
  on(m.el, "input", "[data-f]", (e, inp) => { items[Number(inp.dataset.i)][inp.dataset.f] = inp.value; drawTotals(); });
  form.elements.discount.addEventListener("input", drawTotals);
  on(m.el, "click", "[data-rm]", (e, b) => { if (items.length > 1) { items.splice(Number(b.dataset.rm), 1); drawItems(); } });
  $("#qe-add", m.el).onclick = () => { items.push({ description: "", qty: 1, price: 0, tax_percent: 18 }); drawItems(); };
  const pp = $("#qe-prod", m.el);
  if (pp) pp.onchange = () => {
    const p = products.find((x) => x.id === Number(pp.value));
    if (p) { if (items.length === 1 && !items[0].description) items = []; items.push({ description: p.name, qty: 1, price: p.price, tax_percent: p.tax_percent }); drawItems(); }
    pp.value = "";
  };
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = $('button[type="submit"]', m.el), err = $(".form-error", m.el);
    btn.disabled = true;
    try {
      const f = form.elements, payload = { deal_id: f.deal_id.value, contact_id: f.contact_id.value, issue_date: f.issue_date.value, valid_until: f.valid_until.value, discount: f.discount.value, notes: f.notes.value, items };
      const saved = quote ? await put(`/quotes/${quote.id}`, payload) : await post("/quotes", payload);
      m.close(); toast(quote ? "Quote saved" : `Quote ${saved.number} created`); await changed(); openQuote(saved.id);
    } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
  });
  drawItems();
}
function quoteDocHTML(q) {
  const s = S.settings;
  return `<div class="doc"><div class="doc-top"><div><h1>Quote</h1><div style="color:#76839a">${esc(q.number)}</div></div><div class="biz" style="text-align:right"><strong>${esc(s.business_name)}</strong>\n${esc([s.business_address, s.business_email, s.business_phone, s.tax_id && "GSTIN " + s.tax_id].filter(Boolean).join("\n"))}</div></div>
    <div class="meta-grid"><div><div class="k">Prepared for</div><strong>${esc(q.contact_name || q.company_name || "Customer")}</strong><div>${esc(q.company_name && q.contact_name ? q.company_name : "")}</div><div>${esc(q.contact_email || "")}</div></div>
      <div style="text-align:right"><div class="k">Issued</div>${esc(fmtDate(q.issue_date))}<div class="k" style="margin-top:6px">Valid until</div>${esc(fmtDate(q.valid_until))}</div></div>
    <table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Tax</th><th class="r">Amount</th></tr></thead><tbody>${q.items.map((i) => `<tr><td>${esc(i.description)}</td><td class="r">${esc(i.qty)}</td><td class="r">${esc(inr(i.price))}</td><td class="r">${esc(i.tax_percent)}%</td><td class="r">${esc(inr(i.qty * i.price))}</td></tr>`).join("")}</tbody></table>
    <div class="totals"><div><span>Subtotal</span><span>${esc(inr(q.subtotal))}</span></div>${q.discount ? `<div><span>Discount (${esc(q.discount)}%)</span><span>-${esc(inr(q.discount_amount))}</span></div>` : ""}<div><span>Tax</span><span>${esc(inr(q.tax))}</span></div><div class="grand"><span>Total</span><span>${esc(inr(q.total))}</span></div></div>
    ${q.notes ? `<div class="terms"><strong>Notes</strong><br>${esc(q.notes)}</div>` : ""}<div class="terms"><strong>Terms</strong><br>${esc(s.quote_terms)}</div></div>`;
}
async function openQuote(id) {
  let q;
  try { q = await api(`/quotes/${id}`); } catch (ex) { return toast(ex.message, { error: true }); }
  const m = openModal({
    title: q.number, size: "lg", body: `<div class="actions" style="margin-bottom:12px"><span class="sub">Status</span><select class="select" id="q-status" style="width:auto" aria-label="Quote status">${["draft", "sent", "accepted", "rejected"].map((s) => `<option value="${s}" ${q.status === s ? "selected" : ""}>${s[0].toUpperCase() + s.slice(1)}</option>`).join("")}</select>
      ${q.deal_id ? `<button class="linklike" data-open="deal:${q.deal_id}">${esc(q.deal_title || "View deal")}</button>` : ""}</div>${quoteDocHTML(q)}`,
    footer: `<span class="left"><button class="btn danger" id="q-del">${icon("trash", "sm")} Delete</button></span><button class="btn" id="q-edit">${icon("edit", "sm")} Edit</button><button class="btn primary" id="q-print">${icon("print", "sm")} Print or save PDF</button>`,
  });
  $("#q-status", m.el).onchange = async (e) => { try { await put(`/quotes/${id}`, { status: e.target.value }); toast("Quote marked " + e.target.value); await changed(); } catch (ex) { toast(ex.message, { error: true }); } };
  $("#q-edit", m.el).onclick = () => { m.close(); quoteEditor(q); };
  $("#q-del", m.el).onclick = async () => { if (await confirmBox({ title: "Delete quote?", message: `${q.number} will be removed. This can't be undone.` })) { await del(`/quotes/${id}`); m.close(); toast("Quote deleted"); await changed(); } };
  $("#q-print", m.el).onclick = () => {
    let area = $("#print-area");
    if (!area) { area = document.createElement("div"); area.id = "print-area"; document.body.appendChild(area); }
    area.innerHTML = quoteDocHTML(q);
    window.print();
  };
}
async function viewQuotes(root) {
  const quotes = await api("/quotes");
  root.innerHTML = `<div class="page-head"><div><h1>Quotes</h1><div class="sub">${quotes.length} quotes · ${esc(inrC(quotes.filter((q) => q.status === "accepted").reduce((a, q) => a + q.total, 0)))} accepted</div></div><div class="actions"><button class="btn primary" id="qt-add">${icon("plus", "sm")} New quote</button></div></div>
    <div class="table-card">${quotes.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Number</th><th>Customer</th><th>Deal</th><th>Issued</th><th>Valid until</th><th>Status</th><th class="num">Total</th></tr></thead><tbody>${quotes.map((q) => `<tr data-id="${q.id}"><td><strong>${esc(q.number)}</strong></td><td>${esc(q.company_name || q.contact_name || "")}</td><td>${esc(q.deal_title || "")}</td><td>${esc(fmtDate(q.issue_date))}</td><td>${esc(fmtDate(q.valid_until))}</td><td>${pill(q.status[0].toUpperCase() + q.status.slice(1), q.status)}</td><td class="num">${esc(inr(q.total))}</td></tr>`).join("")}</tbody></table></div>`
      : emptyState("file", "No quotes yet", "Build a professional quote from your product list and print it or save it as a PDF.", `<button class="btn primary" id="qt-empty">${icon("plus", "sm")} New quote</button>`)}</div>`;
  $("#qt-add", root).onclick = () => quoteEditor(null);
  const e = $("#qt-empty", root); if (e) e.onclick = () => quoteEditor(null);
  on(root, "click", "tbody tr", (ev, tr) => openQuote(Number(tr.dataset.id)));
}

/* ================= products ================= */
async function viewProducts(root) {
  const products = await api("/products"), can = canManage();
  root.innerHTML = `<div class="page-head"><div><h1>Products</h1><div class="sub">${products.length} items you can add to quotes</div></div>${can ? `<div class="actions"><button class="btn primary" id="pr-add">${icon("plus", "sm")} Add product</button></div>` : ""}</div>
    <div class="table-card">${products.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>SKU</th><th class="num">Price</th><th class="num">Tax</th><th>Status</th></tr></thead><tbody>${products.map((p) => `<tr data-id="${p.id}"><td><strong>${esc(p.name)}</strong><div class="sub">${esc(p.description || "")}</div></td><td>${esc(p.sku || "")}</td><td class="num">${esc(inr(p.price))}</td><td class="num">${esc(p.tax_percent)}%</td><td>${pill(p.active ? "Active" : "Hidden", p.active ? "ok" : "low")}</td></tr>`).join("")}</tbody></table></div>`
      : emptyState("package", "No products yet", can ? "Add the products and services you sell so quotes take seconds." : "Ask a manager to add products.", can ? `<button class="btn primary" id="pr-empty">${icon("plus", "sm")} Add product</button>` : "")}</div>`;
  const form = (p = {}) => openForm({
    title: p.id ? "Edit product" : "Add product", values: { tax_percent: 18, active: 1, ...p },
    fields: [{ name: "name", label: "Name", required: true }, { name: "sku", label: "SKU", half: true }, { name: "price", label: "Price (₹)", type: "number", attrs: 'min="0" step="any"', half: true }, { name: "tax_percent", label: "Tax %", type: "number", attrs: 'min="0" step="any"', half: true },
      { name: "active", label: "Available for quotes", type: "checkbox", half: true }, { name: "description", label: "Description", type: "textarea" }],
    left: p.id ? '<button type="button" class="btn danger" id="pr-del">Delete</button>' : "", submitLabel: p.id ? "Save changes" : "Add product",
    onSubmit: async (d) => { p.id ? await put(`/products/${p.id}`, d) : await post("/products", d); toast(p.id ? "Product saved" : "Product added"); await changed(); },
  });
  if (!can) return;
  $("#pr-add", root).onclick = () => form();
  const e = $("#pr-empty", root); if (e) e.onclick = () => form();
  on(root, "click", "tbody tr", (ev, tr) => {
    const p = products.find((x) => x.id === Number(tr.dataset.id)), m = form(p);
    $("#pr-del", m.el).onclick = async () => { if (await confirmBox({ title: "Delete product?", message: `"${p.name}" will be removed from the list. Existing quotes keep their line items.` })) { await del(`/products/${p.id}`); m.close(); toast("Product deleted"); await changed(); } };
  });
}

/* ================= reports ================= */
async function viewReports(root) {
  const r = await api("/reports");
  const totalWon = r.monthly.reduce((a, m) => a + m.won_value, 0), wonN = r.monthly.reduce((a, m) => a + m.won_count, 0);
  root.innerHTML = `<div class="page-head"><div><h1>Reports</h1><div class="sub">Sales performance over the last 12 months</div></div><div class="actions"><button class="btn" data-export="deals">${icon("download", "sm")} Export deals</button><button class="btn" data-export="leads">${icon("download", "sm")} Export leads</button></div></div>
    <div class="grid g-kpi"><div class="tile"><div class="k">Revenue won (12 months)</div><div class="v">${esc(inrC(totalWon))}</div><div class="s">${wonN} deals</div></div>
      <div class="tile"><div class="k">Average deal size</div><div class="v">${esc(inrC(r.avg_deal))}</div><div class="s">Across won deals</div></div>
      <div class="tile"><div class="k">Average sales cycle</div><div class="v">${r.avg_cycle_days === null ? "–" : r.avg_cycle_days + " days"}</div><div class="s">Created to won</div></div></div>
    <div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Won vs lost by month</h3><div class="legend"><span><i class="dot" style="background:var(--teal)"></i>Won</span><span><i class="dot" style="background:var(--rust)"></i>Lost</span></div></div>
      ${groupedBars(r.monthly.map((m) => ({ ...m, label: monthLabel(m.month) })), [{ key: "won_value", label: "Won", color: "var(--teal)" }, { key: "lost_value", label: "Lost", color: "var(--rust)" }])}</div>
    <div class="grid g-eq"><div class="card"><div class="card-head"><h3>Forecast by expected close</h3></div>${r.forecast.length ? `${barChart(r.forecast.map((f) => ({ label: monthLabel(f.m), value: f.w })), { color: "var(--blue)", highlightLast: false })}<p class="hint">Weighted by win probability. Open deals only.</p>` : '<p class="sub">Add expected close dates to open deals to see a forecast.</p>'}</div>
      <div class="card"><div class="card-head"><h3>Lead sources</h3></div>${r.by_source.length ? `<table class="tbl"><thead><tr><th>Source</th><th class="num">Leads</th><th class="num">Converted</th><th class="num">Rate</th></tr></thead><tbody>${r.by_source.map((s) => `<tr style="cursor:default"><td>${esc(s.source)}</td><td class="num">${s.total}</td><td class="num">${s.converted}</td><td class="num">${s.total ? Math.round((s.converted / s.total) * 100) : 0}%</td></tr>`).join("")}</tbody></table>` : '<p class="sub">No leads yet.</p>'}</div></div>
    <div class="grid ${r.by_rep.length ? "g-eq" : ""}">${r.by_rep.length ? `<div class="card"><div class="card-head"><h3>Performance by rep</h3></div><div class="table-wrap"><table class="tbl"><thead><tr><th>Rep</th><th class="num">Won</th><th class="num">Won value</th><th class="num">Lost</th><th class="num">Open value</th></tr></thead><tbody>${r.by_rep.map((u) => `<tr style="cursor:default"><td>${esc(u.name)}</td><td class="num">${u.won_count}</td><td class="num">${esc(inrC(u.won_value))}</td><td class="num">${u.lost_count}</td><td class="num">${esc(inrC(u.open_value))}</td></tr>`).join("")}</tbody></table></div></div>` : ""}
      <div class="card"><div class="card-head"><h3>Why deals are lost</h3></div>${r.lost_reasons.length ? hbars(r.lost_reasons.map((l) => ({ label: l.reason, value: l.c, text: `${l.c} · ${inrC(l.v)}`, color: "var(--rust)" }))) : '<p class="sub">No lost deals recorded.</p>'}</div></div>`;
  on(root, "click", "[data-export]", (e, b) => downloadURL(`/api/export/${b.dataset.export}`));
}

/* ================= team ================= */
const ROLE_LABEL = { admin: "Admin", manager: "Manager", rep: "Sales rep" };
async function viewTeam(root) {
  const users = await api("/users");
  S.users = users;
  root.innerHTML = `<div class="page-head"><div><h1>Team</h1><div class="sub">${users.filter((u) => u.active).length} active members</div></div>${isAdmin() ? `<div class="actions"><button class="btn primary" id="tm-add">${icon("plus", "sm")} Add member</button></div>` : ""}</div>
    <div class="card" style="margin-bottom:16px"><div class="sub"><b style="color:var(--text)">Admins</b> manage the team and settings. <b style="color:var(--text)">Managers</b> see everyone's records and reports. <b style="color:var(--text)">Sales reps</b> see only the records they own.</div></div>
    <div class="table-card"><div class="table-wrap"><table class="tbl"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th></tr></thead><tbody>${users.map((u) => `<tr data-id="${u.id}" ${isAdmin() ? "" : 'style="cursor:default"'}><td>${nameCell(u.name, u.id === S.user.id ? "You" : "")}</td><td>${esc(u.email)}</td><td>${pill(ROLE_LABEL[u.role], u.role === "admin" ? "proposal" : u.role === "manager" ? "contacted" : "low")}</td><td>${pill(u.active ? "Active" : "Deactivated", u.active ? "ok" : "bad")}</td></tr>`).join("")}</tbody></table></div></div>`;
  if (!isAdmin()) return;
  const roleOpts = Object.entries(ROLE_LABEL).map(([k, v]) => ({ value: k, label: v }));
  $("#tm-add", root).onclick = () => openForm({
    title: "Add team member", submitLabel: "Add member", values: { role: "rep" }, hint: "They can sign in right away. Share the password with them securely.",
    fields: [{ name: "name", label: "Full name", required: true }, { name: "email", label: "Work email", type: "email", required: true, half: true }, { name: "role", label: "Role", type: "select", options: roleOpts, half: true }, { name: "password", label: "Temporary password", type: "password", required: true, hint: "At least 8 characters", autocomplete: "new-password" }],
    onSubmit: async (d) => { await post("/users", d); toast("Member added"); await changed(); },
  });
  on(root, "click", "tbody tr", (e, tr) => {
    const u = users.find((x) => x.id === Number(tr.dataset.id));
    openForm({
      title: `Edit ${u.name}`, values: u, submitLabel: "Save changes",
      fields: [{ name: "name", label: "Full name", required: true }, { name: "role", label: "Role", type: "select", options: roleOpts, half: true }, { name: "active", label: "Active account", type: "checkbox", half: true }, { name: "password", label: "Reset password", type: "password", hint: "Leave empty to keep the current password", autocomplete: "new-password" }],
      onSubmit: async (d) => { if (!d.password) delete d.password; await put(`/users/${u.id}`, d); toast("Member saved"); await changed(); },
    });
  });
}

/* ================= settings ================= */
async function viewSettings(root) {
  const s = S.settings;
  root.innerHTML = `<div class="page-head"><div><h1>Settings</h1><div class="sub">Your account${isAdmin() ? " and business details" : ""}</div></div></div>
    <div class="grid g-eq"><div class="card"><div class="card-head"><h3>Your profile</h3></div><form id="st-prof" novalidate><div class="form-error" hidden></div><div class="form-grid"><div class="span2"><label class="lbl" for="st-name">Name</label><input class="input" id="st-name" name="name" value="${esc(S.user.name)}"></div>
        <div class="span2"><label class="lbl">Email</label><input class="input" value="${esc(S.user.email)}" disabled></div></div><div style="margin-top:14px"><button class="btn primary" type="submit">Save profile</button></div></form></div>
      <div class="card"><div class="card-head"><h3>Change password</h3></div><form id="st-pw" novalidate><div class="form-error" hidden></div><div class="form-grid"><div class="span2"><label class="lbl" for="pw-c">Current password</label><input class="input" id="pw-c" type="password" name="current" autocomplete="current-password"></div>
        <div class="span2"><label class="lbl" for="pw-n">New password</label><input class="input" id="pw-n" type="password" name="new" autocomplete="new-password"><div class="hint">At least 8 characters</div></div></div><div style="margin-top:14px"><button class="btn primary" type="submit">Update password</button></div></form></div></div>
    ${isAdmin() ? `<div class="card" style="margin-bottom:16px"><div class="card-head"><h3>Business details</h3><span class="sub">Shown on quotes</span></div><form id="st-biz" novalidate><div class="form-error" hidden></div><div class="form-grid">
        <div><label class="lbl">Business name</label><input class="input" name="business_name" value="${esc(s.business_name)}"></div><div><label class="lbl">GSTIN / Tax ID</label><input class="input" name="tax_id" value="${esc(s.tax_id)}"></div>
        <div><label class="lbl">Email</label><input class="input" type="email" name="business_email" value="${esc(s.business_email)}"></div><div><label class="lbl">Phone</label><input class="input" name="business_phone" value="${esc(s.business_phone)}"></div>
        <div class="span2"><label class="lbl">Address</label><input class="input" name="business_address" value="${esc(s.business_address)}"></div>
        <div><label class="lbl">Monthly sales target (₹)</label><input class="input" type="number" min="0" step="any" name="monthly_target" value="${esc(s.monthly_target)}"></div>
        <div class="span2"><label class="lbl">Quote terms</label><textarea class="textarea" name="quote_terms">${esc(s.quote_terms)}</textarea></div></div><div style="margin-top:14px"><button class="btn primary" type="submit">Save business details</button></div></form></div>
      <div class="card"><div class="card-head"><h3>Data</h3></div><p class="sub" style="margin-top:0">Export lists as CSV from each page, or from Reports. Sample data fills an empty CRM with a realistic example so you can explore.</p><div class="actions"><button class="btn" id="st-seed">Add sample data</button></div></div>` : ""}`;
  const handle = (id, fn, okMsg) => { const f = $(id, root); if (!f) return; f.onsubmit = async (e) => { e.preventDefault(); const box = $(".form-error", f); box.hidden = true; try { await fn(Object.fromEntries(new FormData(f).entries()), f); toast(okMsg); } catch (ex) { box.textContent = ex.message; box.hidden = false; } }; };
  handle("#st-prof", async (d) => { const r = await put("/auth/profile", d); S.user.name = r.name; S.refreshChrome && S.refreshChrome(); }, "Profile saved");
  handle("#st-pw", async (d, f) => { await post("/auth/password", d); f.reset(); }, "Password updated");
  handle("#st-biz", async (d) => { S.settings = await put("/settings", d); }, "Business details saved");
  const seed = $("#st-seed", root);
  if (seed) seed.onclick = async () => { try { await post("/seed"); toast("Sample data added"); S.users = await api("/users"); location.hash = "#/dashboard"; await changed(); } catch (ex) { toast(ex.message, { error: true }); } };
}
