"use strict";
/* Views part 1: forms, record drawers, dashboard, contacts, companies, leads. */

/* ================= entity forms ================= */
async function contactForm(rec = {}, prefill = {}) {
  const companies = await loadOpts("companies");
  const v = { ...prefill, ...rec };
  openForm({
    title: rec.id ? "Edit contact" : "Add contact", values: v, size: "lg",
    fields: [
      { name: "name", label: "Full name", required: true, half: true },
      { name: "job_title", label: "Job title", half: true },
      { name: "email", label: "Email", type: "email", half: true }, { name: "phone", label: "Phone", type: "tel", half: true },
      { name: "company_id", label: "Company", type: "select", options: companies, half: true },
      { name: "source", label: "Source", type: "select", options: [{ value: "", label: "Not set" }, ...SOURCES.map((s) => ({ value: s, label: s }))], half: true },
      { name: "tags", label: "Tags", hint: "Separate with commas", half: true }, ownerField(),
      { name: "notes", label: "Notes", type: "textarea" },
    ],
    submitLabel: rec.id ? "Save changes" : "Add contact",
    onSubmit: async (d) => {
      const saved = rec.id ? await put(`/contacts/${rec.id}`, d) : await post("/contacts", d);
      toast(rec.id ? "Contact saved" : "Contact added");
      await changed();
      if (!rec.id && prefill.openAfter !== false) openRecord("contact", saved.id);
    },
  });
}
async function companyForm(rec = {}) {
  openForm({
    title: rec.id ? "Edit company" : "Add company", values: rec, size: "lg",
    fields: [
      { name: "name", label: "Company name", required: true, half: true }, { name: "industry", label: "Industry", half: true },
      { name: "website", label: "Website", half: true, placeholder: "https://" }, { name: "city", label: "City", half: true },
      { name: "phone", label: "Phone", type: "tel", half: true }, { name: "email", label: "Email", type: "email", half: true },
      { name: "size", label: "Company size", type: "select", options: [{ value: "", label: "Not set" }, ...SIZES.map((s) => ({ value: s, label: s + " employees" }))], half: true },
      { name: "tags", label: "Tags", hint: "Separate with commas", half: true },
      { name: "address", label: "Address" }, ownerField(), { name: "notes", label: "Notes", type: "textarea" },
    ],
    submitLabel: rec.id ? "Save changes" : "Add company",
    onSubmit: async (d) => {
      const saved = rec.id ? await put(`/companies/${rec.id}`, d) : await post("/companies", d);
      toast(rec.id ? "Company saved" : "Company added");
      await changed();
      if (!rec.id) openRecord("company", saved.id);
    },
  });
}
async function leadForm(rec = {}) {
  openForm({
    title: rec.id ? "Edit lead" : "Add lead", values: { status: "new", score: 30, ...rec }, size: "lg",
    fields: [
      { name: "name", label: "Contact name", required: true, half: true }, { name: "company", label: "Company name", half: true },
      { name: "email", label: "Email", type: "email", half: true }, { name: "phone", label: "Phone", type: "tel", half: true },
      { name: "source", label: "Source", type: "select", options: [{ value: "", label: "Not set" }, ...SOURCES.map((s) => ({ value: s, label: s }))], half: true },
      { name: "status", label: "Status", type: "select", options: LEAD_STATUSES.filter((s) => s.id !== "converted").map((s) => ({ value: s.id, label: s.label })), half: true },
      { name: "score", label: "Score (0 to 100)", type: "number", attrs: 'min="0" max="100"', half: true, hint: "How likely this lead is to buy" },
      { name: "value", label: "Estimated value (₹)", type: "number", attrs: 'min="0" step="any"', half: true },
      { name: "tags", label: "Tags", half: true }, ownerField(), { name: "notes", label: "Notes", type: "textarea" },
    ].map((f) => (f && f.name === "status" && rec.status === "converted" ? { ...f, options: LEAD_STATUSES.map((s) => ({ value: s.id, label: s.label })) } : f)),
    submitLabel: rec.id ? "Save changes" : "Add lead",
    onSubmit: async (d) => {
      const saved = rec.id ? await put(`/leads/${rec.id}`, d) : await post("/leads", d);
      toast(rec.id ? "Lead saved" : "Lead added");
      await changed();
      if (!rec.id) openRecord("lead", saved.id);
    },
  });
}
async function dealForm(rec = {}, prefill = {}) {
  const [contacts, companies] = await Promise.all([loadOpts("contacts"), loadOpts("companies")]);
  const v = { stage: "new", probability: 10, ...prefill, ...rec };
  const m = openForm({
    title: rec.id ? "Edit deal" : "Add deal", values: v, size: "lg",
    fields: [
      { name: "title", label: "Deal name", required: true },
      { name: "contact_id", label: "Contact", type: "select", options: contacts, half: true }, { name: "company_id", label: "Company", type: "select", options: companies, half: true },
      { name: "value", label: "Value (₹)", type: "number", attrs: 'min="0" step="any"', half: true },
      { name: "stage", label: "Stage", type: "select", options: STAGES.map((s) => ({ value: s.id, label: s.label })), half: true },
      { name: "probability", label: "Win probability (%)", type: "number", attrs: 'min="0" max="100"', half: true },
      { name: "expected_close", label: "Expected close", type: "date", half: true }, ownerField(),
      { name: "lost_reason", label: "Lost reason", type: "select", options: [{ value: "", label: "Not applicable" }, ...LOST_REASONS.map((s) => ({ value: s, label: s }))], half: true },
      { name: "notes", label: "Notes", type: "textarea" },
    ],
    submitLabel: rec.id ? "Save changes" : "Add deal",
    onSubmit: async (d) => {
      if (d.stage !== "lost") d.lost_reason = "";
      if (rec.id && d.stage === rec.stage && Number(d.probability) === Number(rec.probability)) delete d.probability;
      const saved = rec.id ? await put(`/deals/${rec.id}`, d) : await post("/deals", d);
      toast(rec.id ? "Deal saved" : "Deal added");
      await changed();
      if (!rec.id) openRecord("deal", saved.id);
    },
  });
  const f = $("form", m.el);
  f.elements.stage.addEventListener("change", () => { f.elements.probability.value = STAGE_PROB[f.elements.stage.value]; });
}
async function openTaskForm(rec = {}, prefill = {}) {
  const [contacts, deals] = await Promise.all([loadOpts("contacts"), loadOpts("deals")]);
  openForm({
    title: rec.id ? "Edit task" : "Add task", values: { priority: "medium", due_date: todayISO(), ...prefill, ...rec },
    fields: [
      { name: "title", label: "Task", required: true, placeholder: "e.g. Send revised proposal" },
      { name: "due_date", label: "Due date", type: "date", half: true }, { name: "priority", label: "Priority", type: "select", options: PRIORITIES.map((p) => ({ value: p.id, label: p.label })), half: true },
      { name: "contact_id", label: "Contact", type: "select", options: contacts, half: true }, { name: "deal_id", label: "Deal", type: "select", options: deals, half: true },
      ownerField(), { name: "description", label: "Details", type: "textarea" },
    ],
    submitLabel: rec.id ? "Save changes" : "Add task",
    onSubmit: async (d) => {
      if (rec.id) await put(`/tasks/${rec.id}`, d); else await post("/tasks", { ...d, lead_id: prefill.lead_id || null });
      toast(rec.id ? "Task saved" : "Task added");
      await changed();
    },
  });
}
async function askLostReason(deal) {
  return new Promise((resolve) => {
    let done = false;
    const m = openForm({
      title: "Mark deal as lost", size: "sm", submitLabel: "Mark as lost", values: { lost_reason: deal.lost_reason || "" },
      hint: "Recording why you lost helps you improve later.",
      fields: [{ name: "lost_reason", label: "Reason", type: "select", options: [{ value: "", label: "Not recorded" }, ...LOST_REASONS.map((s) => ({ value: s, label: s }))] }],
      onSubmit: async (d) => { done = true; resolve(d.lost_reason); },
    });
    m.onClose = () => { if (!done) resolve(null); };
  });
}
async function setDealStage(deal, stage) {
  if (deal.stage === stage) return false;
  const body = { stage };
  if (stage === "lost") {
    const reason = await askLostReason(deal);
    if (reason === null) return false;
    body.lost_reason = reason;
  }
  await put(`/deals/${deal.id}`, body);
  toast(`Moved to ${stageMeta(stage).label}`);
  return true;
}

const ENTITY_LABEL = { contact: "contact", company: "company", lead: "lead", deal: "deal", task: "task" };
const ENTITY_PATH = { contact: "contacts", company: "companies", lead: "leads", deal: "deals", task: "tasks" };
async function deleteRecord(type, id, name, closeAfter = true) {
  const sure = await confirmBox({ title: `Delete ${ENTITY_LABEL[type]}?`, message: `"${name}" and its notes and tasks will be removed. This can't be undone.` });
  if (!sure) return false;
  await del(`/${ENTITY_PATH[type]}/${id}`);
  toast(`${ENTITY_LABEL[type][0].toUpperCase() + ENTITY_LABEL[type].slice(1)} deleted`);
  if (closeAfter) closeDrawer();
  await changed();
  return true;
}

/* ================= record drawers ================= */
function timelineHTML(acts, emptyText = "No activity yet. Log a call, meeting or note above.") {
  if (!acts.length) return `<p class="sub" style="margin:0">${esc(emptyText)}</p>`;
  return `<ul class="tl">${acts.map((a) => {
    const t = ACT[a.type] || ACT.note;
    return `<li class="${esc(a.type)}"><span class="ico ${esc(a.type)}">${icon(t.icon, "sm")}</span>
      <div><div class="t"><strong>${esc(a.subject || t.label)}</strong></div>${a.body ? `<div class="body">${esc(a.body)}</div>` : ""}
      <div class="meta">${esc(a.user_name || "System")} · ${esc(relTime(a.created_at))}</div></div>
      ${a.type !== "system" ? `<button class="btn ghost icon sm" data-del-act="${a.id}" aria-label="Delete activity">${icon("trash", "sm")}</button>` : "<span></span>"}</li>`;
  }).join("")}</ul>`;
}
function composerHTML(linkKey, linkId) {
  return `<div class="composer" data-link="${linkKey}:${linkId}">
    <div class="seg" role="group" aria-label="Activity type">${["note", "call", "meeting", "email"].map((k, i) => `<button type="button" data-atype="${k}" class="${i === 0 ? "on" : ""}">${ACT[k].label}</button>`).join("")}</div>
    <input class="input" placeholder="Subject (optional)" data-asub><textarea class="textarea" placeholder="What happened?" data-abody></textarea>
    <button class="btn primary sm" data-log>Log activity</button></div>`;
}
function tasksMini(tasks) {
  if (!tasks.length) return '<p class="sub" style="margin:0">No tasks yet.</p>';
  return `<ul class="mini">${tasks.map((t) => {
    const di = dueInfo(t);
    return `<li><input type="checkbox" data-task-done="${t.id}" ${t.done ? "checked" : ""} aria-label="Mark ${esc(t.title)} as done">
      <div class="grow"><div class="${t.done ? "done-t" : ""}">${esc(t.title)}</div><div class="sub">${esc(di.text)}</div></div>
      ${di.cls ? pill(di.text, di.cls) : ""}<button class="btn ghost icon sm" data-edit-task="${t.id}" aria-label="Edit task">${icon("edit", "sm")}</button></li>`;
  }).join("")}</ul>`;
}
function bindRecord(body, ctx) {
  let atype = "note";
  on(body, "click", "[data-atype]", (e, b) => { atype = b.dataset.atype; $$("[data-atype]", body).forEach((x) => x.classList.toggle("on", x === b)); });
  on(body, "click", "[data-log]", async (e, b) => {
    const comp = b.closest(".composer"), [k, id] = comp.dataset.link.split(":");
    const subject = $("[data-asub]", comp).value, text = $("[data-abody]", comp).value;
    if (!subject.trim() && !text.trim()) return toast("Add a subject or some notes first.", { error: true });
    b.disabled = true;
    try { await post("/activities", { type: atype, subject, body: text, [k]: Number(id) }); toast("Activity logged"); await changed(); } catch (ex) { toast(ex.message, { error: true }); b.disabled = false; }
  });
  on(body, "click", "[data-del-act]", async (e, b) => { try { await del(`/activities/${b.dataset.delAct}`); await changed(); } catch (ex) { toast(ex.message, { error: true }); } });
  on(body, "change", "[data-task-done]", async (e, cb) => { try { await put(`/tasks/${cb.dataset.taskDone}`, { done: cb.checked }); await changed(); } catch (ex) { toast(ex.message, { error: true }); } });
  on(body, "click", "[data-edit-task]", async (e, b) => { openTaskForm(await api(`/tasks/${b.dataset.editTask}`)); });
  on(body, "click", "[data-add-task]", () => openTaskForm({}, ctx.taskPrefill || {}));
  on(body, "click", "[data-focus-log]", () => { const t = $("[data-abody]", body); t && (t.scrollIntoView({ block: "center" }), t.focus()); });
}
const kv = (k, v, full) => `<div class="${full ? "full" : ""}"><div class="k">${esc(k)}</div><div class="v">${v || '<span class="sub">Not set</span>'}</div></div>`;

async function renderContactDrawer(id) {
  let c;
  try { c = await api(`/contacts/${id}`); } catch (ex) { closeDrawer(); return toast(ex.message, { error: true }); }
  const [acts, tasks, deals] = await Promise.all([api(`/activities?contact_id=${id}`), api(`/tasks?contact_id=${id}`), api(`/deals?contact_id=${id}`)]);
  showDrawer({
    title: "Contact", key: `contact:${id}`, reopen: () => renderContactDrawer(id),
    html: `<div class="hero-row">${avatar(c.name, "lg")}<div><h2>${esc(c.name)}</h2><div class="sub">${esc([c.job_title, c.company_name].filter(Boolean).join(" at "))}</div></div></div>
      <div class="quick">${c.phone ? `<a class="btn" href="tel:${esc(c.phone)}">${icon("phone", "sm")} Call</a>` : ""}${c.email ? `<a class="btn" href="mailto:${esc(c.email)}">${icon("mail", "sm")} Email</a>` : ""}
        <button class="btn" data-focus-log>${icon("note", "sm")} Log activity</button><button class="btn" data-new-deal>${icon("briefcase", "sm")} New deal</button>
        <button class="btn" data-edit>${icon("edit", "sm")} Edit</button><button class="btn danger" data-delete>${icon("trash", "sm")} Delete</button></div>
      <div class="sec"><h4>Details</h4><div class="kv">${kv("Email", c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "")}${kv("Phone", c.phone ? `<a href="tel:${esc(c.phone)}">${esc(c.phone)}</a>` : "")}
        ${kv("Company", link("company", c.company_id, c.company_name))}${kv("Source", esc(c.source))}${kv("Owner", c.owner_name ? esc(c.owner_name) : "")}${kv("Added", esc(fmtDate((c.created_at || "").slice(0, 10))))}
        ${kv("Tags", tagsHTML(c.tags), true)}${c.notes ? kv("Notes", `<span style="white-space:pre-wrap">${esc(c.notes)}</span>`, true) : ""}</div></div>
      <div class="sec"><h4>Deals (${deals.length})</h4>${deals.length ? `<ul class="list">${deals.map((d) => `<li><div class="grow">${link("deal", d.id, d.title)}<div class="sub">${esc(inr(d.value))}</div></div>${stagePill(d.stage)}</li>`).join("")}</ul>` : '<p class="sub" style="margin:0">No deals with this contact yet.</p>'}</div>
      <div class="sec"><h4>Tasks <button class="btn sm" data-add-task>${icon("plus", "sm")} Add</button></h4>${tasksMini(tasks)}</div>
      <div class="sec"><h4>Activity</h4>${composerHTML("contact_id", id)}${timelineHTML(acts)}</div>`,
    onMount: (body) => {
      bindRecord(body, { taskPrefill: { contact_id: id } });
      $("[data-edit]", body).onclick = () => contactForm(c);
      $("[data-delete]", body).onclick = () => deleteRecord("contact", id, c.name);
      $("[data-new-deal]", body).onclick = () => dealForm({}, { contact_id: id, company_id: c.company_id });
    },
  });
}

async function renderCompanyDrawer(id) {
  let c;
  try { c = await api(`/companies/${id}`); } catch (ex) { closeDrawer(); return toast(ex.message, { error: true }); }
  const [acts, contacts, deals] = await Promise.all([api(`/activities?company_id=${id}`), api(`/contacts?company_id=${id}`), api(`/deals?company_id=${id}`)]);
  const won = deals.filter((d) => d.stage === "won").reduce((a, d) => a + d.value, 0);
  const open = deals.filter((d) => !["won", "lost"].includes(d.stage)).reduce((a, d) => a + d.value, 0);
  showDrawer({
    title: "Company", key: `company:${id}`, reopen: () => renderCompanyDrawer(id),
    html: `<div class="hero-row"><span class="avatar lg" style="background:hsl(${hue(c.name)} 42% 40%);border-radius:14px">${icon("building")}</span><div><h2>${esc(c.name)}</h2><div class="sub">${esc([c.industry, c.city].filter(Boolean).join(" · "))}</div></div></div>
      <div class="quick">${c.phone ? `<a class="btn" href="tel:${esc(c.phone)}">${icon("phone", "sm")} Call</a>` : ""}${c.website ? `<a class="btn" target="_blank" rel="noopener" href="${esc(/^https?:\/\//.test(c.website) ? c.website : "https://" + c.website)}">Visit website</a>` : ""}
        <button class="btn" data-new-contact>${icon("user", "sm")} Add contact</button><button class="btn" data-new-deal>${icon("briefcase", "sm")} New deal</button>
        <button class="btn" data-edit>${icon("edit", "sm")} Edit</button><button class="btn danger" data-delete>${icon("trash", "sm")} Delete</button></div>
      <div class="grid g-eq" style="margin-bottom:14px"><div class="tile"><div class="k">Won revenue</div><div class="v">${esc(inrC(won))}</div></div><div class="tile"><div class="k">Open pipeline</div><div class="v">${esc(inrC(open))}</div></div></div>
      <div class="sec"><h4>Details</h4><div class="kv">${kv("Email", c.email ? `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>` : "")}${kv("Phone", esc(c.phone))}${kv("Website", esc(c.website))}${kv("Size", c.size ? esc(c.size) + " employees" : "")}
        ${kv("Address", esc(c.address), true)}${kv("Owner", esc(c.owner_name))}${kv("Tags", tagsHTML(c.tags))}${c.notes ? kv("Notes", `<span style="white-space:pre-wrap">${esc(c.notes)}</span>`, true) : ""}</div></div>
      <div class="sec"><h4>People (${contacts.length})</h4>${contacts.length ? `<ul class="list">${contacts.map((p) => `<li><div class="cell-main">${avatar(p.name, "sm")}<div>${link("contact", p.id, p.name)}<div class="sub">${esc(p.job_title)}</div></div></div></li>`).join("")}</ul>` : '<p class="sub" style="margin:0">No contacts at this company yet.</p>'}</div>
      <div class="sec"><h4>Deals (${deals.length})</h4>${deals.length ? `<ul class="list">${deals.map((d) => `<li><div class="grow">${link("deal", d.id, d.title)}<div class="sub">${esc(inr(d.value))}</div></div>${stagePill(d.stage)}</li>`).join("")}</ul>` : '<p class="sub" style="margin:0">No deals yet.</p>'}</div>
      <div class="sec"><h4>Activity</h4>${composerHTML("company_id", id)}${timelineHTML(acts)}</div>`,
    onMount: (body) => {
      bindRecord(body, {});
      $("[data-edit]", body).onclick = () => companyForm(c);
      $("[data-delete]", body).onclick = () => deleteRecord("company", id, c.name);
      $("[data-new-contact]", body).onclick = () => contactForm({}, { company_id: id });
      $("[data-new-deal]", body).onclick = () => dealForm({}, { company_id: id });
    },
  });
}

async function renderDealDrawer(id) {
  let d;
  try { d = await api(`/deals/${id}`); } catch (ex) { closeDrawer(); return toast(ex.message, { error: true }); }
  const [acts, tasks, quotes] = await Promise.all([api(`/activities?deal_id=${id}`), api(`/tasks?deal_id=${id}`), api(`/quotes?deal_id=${id}`)]);
  const idx = STAGES.findIndex((s) => s.id === d.stage), late = d.expected_close && !["won", "lost"].includes(d.stage) && daysUntil(d.expected_close) < 0;
  showDrawer({
    title: "Deal", key: `deal:${id}`, reopen: () => renderDealDrawer(id),
    html: `<div class="hero-row"><div style="flex:1"><h2>${esc(d.title)}</h2><div class="sub">${[d.company_name ? link("company", d.company_id, d.company_name) : "", d.contact_name ? link("contact", d.contact_id, d.contact_name) : ""].filter(Boolean).join(" · ") || "No company or contact"}</div></div>
        <div style="text-align:right"><div style="font-size:24px;font-weight:700">${esc(inr(d.value))}</div><div class="sub">${d.probability}% likely</div></div></div>
      <div class="stepper" role="group" aria-label="Deal stage">${STAGES.filter((s) => s.id !== "lost").map((s, i) => `<button data-stage="${s.id}" style="--c:${s.color}" class="${s.id === d.stage ? "on" : (idx > -1 && i < idx && d.stage !== "lost") ? "done" : ""}">${esc(s.label)}</button>`).join("")}</div>
      <div class="quick"><button class="btn" data-focus-log>${icon("note", "sm")} Log activity</button><button class="btn" data-new-quote>${icon("file", "sm")} New quote</button>
        ${d.stage !== "won" ? `<button class="btn" data-stage="won" style="color:var(--teal)">${icon("check", "sm")} Mark won</button>` : ""}${d.stage !== "lost" ? `<button class="btn danger" data-stage="lost">Mark lost</button>` : ""}
        <button class="btn" data-edit>${icon("edit", "sm")} Edit</button><button class="btn danger" data-delete>${icon("trash", "sm")} Delete</button></div>
      <div class="sec"><h4>Details ${stagePill(d.stage)}</h4><div class="kv">${kv("Expected close", d.expected_close ? `${esc(fmtDate(d.expected_close))}${late ? ` ${pill("Overdue", "overdue")}` : ""}` : "")}${kv("Owner", esc(d.owner_name))}
        ${kv("Weighted value", esc(inr(d.value * d.probability / 100)))}${kv("Created", esc(fmtDate((d.created_at || "").slice(0, 10))))}${d.stage === "lost" ? kv("Lost reason", esc(d.lost_reason || "Not recorded"), true) : ""}${d.notes ? kv("Notes", `<span style="white-space:pre-wrap">${esc(d.notes)}</span>`, true) : ""}</div></div>
      <div class="sec"><h4>Quotes (${quotes.length})</h4>${quotes.length ? `<ul class="list">${quotes.map((q) => `<li><div class="grow"><button class="linklike" data-open-quote="${q.id}">${esc(q.number)}</button><div class="sub">${esc(inr(q.total))} · valid until ${esc(fmtDate(q.valid_until))}</div></div>${pill(q.status[0].toUpperCase() + q.status.slice(1), q.status)}</li>`).join("")}</ul>` : '<p class="sub" style="margin:0">No quotes yet. Create one from your product list.</p>'}</div>
      <div class="sec"><h4>Tasks <button class="btn sm" data-add-task>${icon("plus", "sm")} Add</button></h4>${tasksMini(tasks)}</div>
      <div class="sec"><h4>Activity</h4>${composerHTML("deal_id", id)}${timelineHTML(acts)}</div>`,
    onMount: (body) => {
      bindRecord(body, { taskPrefill: { deal_id: id, contact_id: d.contact_id } });
      on(body, "click", "[data-stage]", async (e, b) => { try { if (await setDealStage(d, b.dataset.stage)) await changed(); } catch (ex) { toast(ex.message, { error: true }); } });
      on(body, "click", "[data-open-quote]", (e, b) => openQuote(Number(b.dataset.openQuote)));
      $("[data-edit]", body).onclick = () => dealForm(d);
      $("[data-delete]", body).onclick = () => deleteRecord("deal", id, d.title);
      $("[data-new-quote]", body).onclick = () => quoteEditor(null, { deal_id: id });
    },
  });
}

async function renderLeadDrawer(id) {
  let l;
  try { l = await api(`/leads/${id}`); } catch (ex) { closeDrawer(); return toast(ex.message, { error: true }); }
  const [acts, tasks] = await Promise.all([api(`/activities?lead_id=${id}`), api(`/tasks?lead_id=${id}`)]);
  const converted = l.status === "converted";
  showDrawer({
    title: "Lead", key: `lead:${id}`, reopen: () => renderLeadDrawer(id),
    html: `<div class="hero-row">${avatar(l.name, "lg")}<div style="flex:1"><h2>${esc(l.name)}</h2><div class="sub">${esc(l.company || "No company")}</div></div>${pill(statusLabel(l.status), l.status)}</div>
      <div class="quick">${converted ? (l.converted_contact_id ? `<button class="btn" data-open="contact:${l.converted_contact_id}">${icon("user", "sm")} View contact</button>` : "") : `<button class="btn primary" data-convert>${icon("check", "sm")} Convert to contact</button>`}
        ${l.phone ? `<a class="btn" href="tel:${esc(l.phone)}">${icon("phone", "sm")} Call</a>` : ""}${l.email ? `<a class="btn" href="mailto:${esc(l.email)}">${icon("mail", "sm")} Email</a>` : ""}
        <button class="btn" data-focus-log>${icon("note", "sm")} Log activity</button><button class="btn" data-edit>${icon("edit", "sm")} Edit</button><button class="btn danger" data-delete>${icon("trash", "sm")} Delete</button></div>
      ${converted ? "" : `<div class="sec"><h4>Status</h4><div class="seg" role="group" aria-label="Lead status">${LEAD_STATUSES.filter((s) => s.id !== "converted").map((s) => `<button data-lstatus="${s.id}" class="${l.status === s.id ? "on" : ""}">${esc(s.label)}</button>`).join("")}</div></div>`}
      <div class="sec"><h4>Details</h4><div class="kv">${kv("Email", l.email ? `<a href="mailto:${esc(l.email)}">${esc(l.email)}</a>` : "")}${kv("Phone", esc(l.phone))}${kv("Source", esc(l.source))}${kv("Estimated value", l.value ? esc(inr(l.value)) : "")}
        ${kv("Score", `<span class="score"><b>${l.score}</b><span class="progress"><i style="width:${l.score}%"></i></span></span>`)}${kv("Owner", esc(l.owner_name))}${kv("Tags", tagsHTML(l.tags), true)}${l.notes ? kv("Notes", `<span style="white-space:pre-wrap">${esc(l.notes)}</span>`, true) : ""}</div></div>
      <div class="sec"><h4>Tasks <button class="btn sm" data-add-task>${icon("plus", "sm")} Add</button></h4>${tasksMini(tasks)}</div>
      <div class="sec"><h4>Activity</h4>${composerHTML("lead_id", id)}${timelineHTML(acts)}</div>`,
    onMount: (body) => {
      bindRecord(body, { taskPrefill: { lead_id: id } });
      on(body, "click", "[data-lstatus]", async (e, b) => { try { await put(`/leads/${id}`, { status: b.dataset.lstatus }); await changed(); } catch (ex) { toast(ex.message, { error: true }); } });
      $("[data-edit]", body).onclick = () => leadForm(l);
      $("[data-delete]", body).onclick = () => deleteRecord("lead", id, l.name);
      const cv = $("[data-convert]", body);
      if (cv) cv.onclick = () => openForm({
        title: "Convert lead", size: "sm", submitLabel: "Convert", hint: `This creates a contact${l.company ? " and a company" : ""} from ${l.name}.`,
        values: { create_deal: true, deal_title: `${l.company || l.name} deal`, deal_value: l.value || 0 },
        fields: [{ name: "create_deal", label: "Also create a deal", type: "checkbox" }, { name: "deal_title", label: "Deal name" }, { name: "deal_value", label: "Deal value (₹)", type: "number", attrs: 'min="0" step="any"' }],
        onSubmit: async (d) => {
          const r = await post(`/leads/${id}/convert`, d);
          toast("Lead converted");
          await changed();
          openRecord(r.deal_id ? "deal" : "contact", r.deal_id || r.contact_id);
        },
      });
    },
  });
}

function openRecord(type, id) {
  id = Number(id);
  ({ contact: renderContactDrawer, company: renderCompanyDrawer, deal: renderDealDrawer, lead: renderLeadDrawer })[type]?.(id);
}
document.addEventListener("click", (e) => {
  const t = e.target.closest("[data-open]");
  if (!t) return;
  e.preventDefault(); e.stopPropagation();
  const [type, id] = t.dataset.open.split(":");
  openRecord(type, id);
});

/* ================= generic list page ================= */
const LIST_STATE = {};
function listPage(cfg) {
  return async function render(root) {
    const st = (LIST_STATE[cfg.key] = LIST_STATE[cfg.key] || { q: "", filters: {}, sort: cfg.sort || { key: "name", dir: 1 }, sel: new Set() });
    root.innerHTML = `<div class="page-head"><div><h1>${esc(cfg.title)}</h1><div class="sub" id="lp-sub">${esc(cfg.sub)}</div></div>
      <div class="actions"><div class="pop-wrap"><button class="btn" data-pop="data" id="lp-more">${icon("download", "sm")} Import / Export</button></div><button class="btn primary" id="lp-add">${icon("plus", "sm")} ${esc(cfg.addLabel)}</button></div></div>
      <div class="toolbar"><input class="input search" id="lp-q" type="search" placeholder="${esc(cfg.searchHint)}" aria-label="Search" value="${esc(st.q)}">
        ${(cfg.filters || []).map((f) => `<select class="select" data-filter="${f.name}" aria-label="${esc(f.label)}"><option value="">${esc(f.label)}</option>${f.options.map((o) => `<option value="${esc(o.value)}" ${String(st.filters[f.name] ?? "") === String(o.value) ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select>`).join("")}</div>
      <div id="lp-bulk"></div><div class="table-card" id="lp-table"></div>`;
    let rows = [];
    const draw = () => {
      const box = $("#lp-table", root), col = cfg.cols;
      const sorted = [...rows].sort((a, b) => {
        const c = col.find((x) => x.key === st.sort.key) || col[0], av = c.sortVal ? c.sortVal(a) : a[c.key], bv = c.sortVal ? c.sortVal(b) : b[c.key];
        const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av ?? "").localeCompare(String(bv ?? ""), undefined, { sensitivity: "base", numeric: true });
        return cmp * st.sort.dir;
      });
      st.sel = new Set([...st.sel].filter((id) => rows.some((r) => r.id === id)));
      $("#lp-sub", root).textContent = `${rows.length} ${rows.length === 1 ? cfg.one : cfg.many}`;
      if (!sorted.length) {
        const filtered = st.q || Object.values(st.filters).some(Boolean);
        box.innerHTML = filtered ? emptyState("search", "Nothing matches", "Try a different search or clear the filters.", '<button class="btn" id="lp-clear">Clear filters</button>')
          : emptyState(cfg.emptyIcon, cfg.emptyTitle, cfg.emptyText, `<button class="btn primary" id="lp-empty-add">${icon("plus", "sm")} ${esc(cfg.addLabel)}</button>`);
        const cl = $("#lp-clear", box); if (cl) cl.onclick = () => { st.q = ""; st.filters = {}; S.refreshView(); };
        const ea = $("#lp-empty-add", box); if (ea) ea.onclick = cfg.onAdd;
        renderBulk(); return;
      }
      box.innerHTML = `<div class="table-wrap"><table class="tbl"><thead><tr><th class="cb"><input type="checkbox" id="sel-all" aria-label="Select all" ${st.sel.size === rows.length ? "checked" : ""}></th>${col.map((c) => `<th class="${c.num ? "num " : ""}${c.sort === false ? "" : "sortable"}" ${c.sort === false ? "" : `data-sort="${c.key}"`} aria-sort="${st.sort.key === c.key ? (st.sort.dir > 0 ? "ascending" : "descending") : "none"}">${esc(c.label)}${st.sort.key === c.key ? (st.sort.dir > 0 ? " ↑" : " ↓") : ""}</th>`).join("")}</tr></thead>
        <tbody>${sorted.map((r) => `<tr data-id="${r.id}"><td class="cb"><input type="checkbox" data-sel="${r.id}" ${st.sel.has(r.id) ? "checked" : ""} aria-label="Select row"></td>${col.map((c) => `<td class="${c.num ? "num" : ""}">${c.render(r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
      renderBulk();
    };
    function renderBulk() {
      const b = $("#lp-bulk", root);
      if (!st.sel.size) { b.innerHTML = ""; return; }
      b.innerHTML = `<div class="bulkbar"><strong>${st.sel.size} selected</strong>${canManage() ? `<select class="select" id="bulk-owner" aria-label="Assign owner">${userOpts("Assign owner…").map((o) => `<option value="${o.value}">${esc(o.label)}</option>`).join("")}</select>` : ""}
        <button class="btn danger" id="bulk-del">${icon("trash", "sm")} Delete</button><button class="btn" id="bulk-clear">Clear</button></div>`;
    }
    async function load() {
      const p = new URLSearchParams();
      if (st.q) p.set("q", st.q);
      Object.entries(st.filters).forEach(([k, v]) => v && p.set(k, v));
      try { rows = await api(`/${cfg.key}?${p}`); } catch (ex) { $("#lp-table", root).innerHTML = emptyState("alert", "Couldn't load this list", ex.message); return; }
      draw();
    }
    $("#lp-add", root).onclick = cfg.onAdd;
    $("#lp-more", root).onclick = (e) => {
      popMenu(e.currentTarget, `<button data-pick="export">${icon("download", "sm")} Export as CSV</button><button data-pick="import">${icon("upload", "sm")} Import from CSV</button>`, (a) => {
        if (a === "export") downloadURL(`/api/export/${cfg.key}`); else openImport(cfg.key, cfg.many);
      });
    };
    $("#lp-q", root).addEventListener("input", debounce((e) => { st.q = e.target.value.trim(); load(); }, 220));
    on(root, "change", "[data-filter]", (e, s) => { st.filters[s.dataset.filter] = s.value; load(); });
    on(root, "click", "[data-sort]", (e, th) => { const k = th.dataset.sort; st.sort = { key: k, dir: st.sort.key === k ? -st.sort.dir : 1 }; draw(); });
    on(root, "click", "tbody tr", (e, tr) => { if (e.target.closest("input,a,button")) return; cfg.onOpen(Number(tr.dataset.id)); });
    on(root, "change", "[data-sel]", (e, cb) => { const id = Number(cb.dataset.sel); cb.checked ? st.sel.add(id) : st.sel.delete(id); renderBulk(); const all = $("#sel-all", root); if (all) all.checked = st.sel.size === rows.length; });
    on(root, "change", "#sel-all", (e, cb) => { st.sel = cb.checked ? new Set(rows.map((r) => r.id)) : new Set(); draw(); });
    on(root, "click", "#bulk-clear", () => { st.sel.clear(); draw(); });
    on(root, "change", "#bulk-owner", async (e, s) => {
      if (!s.value) return;
      try { await Promise.all([...st.sel].map((id) => put(`/${cfg.key}/${id}`, { owner_id: s.value }))); toast(`Reassigned ${st.sel.size} ${cfg.many}`); st.sel.clear(); await load(); } catch (ex) { toast(ex.message, { error: true }); }
    });
    on(root, "click", "#bulk-del", async () => {
      const n = st.sel.size;
      if (!(await confirmBox({ title: `Delete ${n} ${n === 1 ? cfg.one : cfg.many}?`, message: "They'll be removed along with their notes and tasks. This can't be undone." }))) return;
      try { await Promise.all([...st.sel].map((id) => del(`/${cfg.key}/${id}`))); toast(`Deleted ${n} ${n === 1 ? cfg.one : cfg.many}`); st.sel.clear(); await load(); } catch (ex) { toast(ex.message, { error: true }); }
    });
    await load();
  };
}

const nameCell = (name, sub, av = true) => `<div class="cell-main">${av ? avatar(name, "") : ""}<div><strong>${esc(name)}</strong>${sub ? `<small>${esc(sub)}</small>` : ""}</div></div>`;
const srcOpts = SOURCES.map((s) => ({ value: s, label: s }));
const ownerFilter = () => (canManage() ? [{ name: "owner_id", label: "All owners", options: S.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name })) }] : []);

const viewContacts = listPage({
  key: "contacts", title: "Contacts", one: "contact", many: "contacts", sub: "", searchHint: "Search name, email, phone or title", addLabel: "Add contact",
  emptyIcon: "users", emptyTitle: "No contacts yet", emptyText: "Add the people you sell to, or import a CSV to bring them in at once.",
  onAdd: () => contactForm(), onOpen: (id) => openRecord("contact", id),
  get filters() { return [{ name: "source", label: "All sources", options: srcOpts }, ...ownerFilter()]; },
  cols: [
    { key: "name", label: "Name", render: (r) => nameCell(r.name, r.job_title) },
    { key: "company_name", label: "Company", render: (r) => esc(r.company_name || "") },
    { key: "email", label: "Email", render: (r) => esc(r.email || "") }, { key: "phone", label: "Phone", render: (r) => esc(r.phone || "") },
    { key: "source", label: "Source", render: (r) => esc(r.source || "") }, { key: "deal_count", label: "Deals", num: true, render: (r) => r.deal_count },
    { key: "owner_name", label: "Owner", render: (r) => ownerCell(r.owner_name) },
  ],
});
const viewCompanies = listPage({
  key: "companies", title: "Companies", one: "company", many: "companies", sub: "", searchHint: "Search name, industry or city", addLabel: "Add company",
  emptyIcon: "building", emptyTitle: "No companies yet", emptyText: "Companies group your contacts and deals in one place.",
  onAdd: () => companyForm(), onOpen: (id) => openRecord("company", id),
  get filters() { return [{ name: "size", label: "Any size", options: SIZES.map((s) => ({ value: s, label: s })) }, ...ownerFilter()]; },
  cols: [
    { key: "name", label: "Company", render: (r) => `<div class="cell-main"><span class="avatar" style="background:hsl(${hue(r.name)} 42% 40%);border-radius:9px">${icon("building", "sm")}</span><div><strong>${esc(r.name)}</strong><small>${esc(r.website || "")}</small></div></div>` },
    { key: "industry", label: "Industry", render: (r) => esc(r.industry || "") }, { key: "city", label: "City", render: (r) => esc(r.city || "") },
    { key: "contact_count", label: "People", num: true, render: (r) => r.contact_count }, { key: "deal_count", label: "Deals", num: true, render: (r) => r.deal_count },
    { key: "won_value", label: "Won revenue", num: true, render: (r) => esc(inr(r.won_value)) }, { key: "owner_name", label: "Owner", render: (r) => ownerCell(r.owner_name) },
  ],
});
const viewLeads = listPage({
  key: "leads", title: "Leads", one: "lead", many: "leads", sub: "", searchHint: "Search name, company or email", addLabel: "Add lead", sort: { key: "score", dir: -1 },
  emptyIcon: "target", emptyTitle: "No leads yet", emptyText: "Capture new enquiries here, then convert the promising ones into contacts and deals.",
  onAdd: () => leadForm(), onOpen: (id) => openRecord("lead", id),
  get filters() { return [{ name: "status", label: "All statuses", options: LEAD_STATUSES.map((s) => ({ value: s.id, label: s.label })) }, { name: "source", label: "All sources", options: srcOpts }, ...ownerFilter()]; },
  cols: [
    { key: "name", label: "Lead", render: (r) => nameCell(r.name, r.company) }, { key: "status", label: "Status", render: (r) => pill(statusLabel(r.status), r.status) },
    { key: "score", label: "Score", render: (r) => `<span class="score"><b>${r.score}</b><span class="progress"><i style="width:${r.score}%;${r.score < 35 ? "background:var(--rust)" : r.score < 65 ? "background:var(--accent)" : ""}"></i></span></span>` },
    { key: "source", label: "Source", render: (r) => esc(r.source || "") }, { key: "value", label: "Est. value", num: true, render: (r) => (r.value ? esc(inr(r.value)) : "") },
    { key: "owner_name", label: "Owner", render: (r) => ownerCell(r.owner_name) },
  ],
});

/* ================= dashboard ================= */
async function viewDashboard(root) {
  const d = await api("/dashboard");
  const h = new Date().getHours(), greet = h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
  const pct = d.target ? Math.min(100, Math.round((d.won_month / d.target) * 100)) : 0, first = S.user.name.split(" ")[0];
  const stageRows = STAGES.map((s) => ({ label: s.label, value: d.by_stage[s.id].count, text: `${d.by_stage[s.id].count} · ${inrC(d.by_stage[s.id].value)}`, color: s.color }));
  root.innerHTML = `
    <div class="page-head"><div class="greeting" style="flex:1"><div><h1>${greet}, ${esc(first)}</h1><div class="sub">${d.tasks_due_today || d.overdue_tasks ? `You have ${d.tasks_due_today} task${d.tasks_due_today === 1 ? "" : "s"} due today${d.overdue_tasks ? ` and ${d.overdue_tasks} overdue` : ""}.` : "You're all caught up on tasks."}</div></div>
      <div class="actions"><button class="btn" data-quick="contact">${icon("user", "sm")} Contact</button><button class="btn" data-quick="lead">${icon("target", "sm")} Lead</button><button class="btn" data-quick="task">${icon("checksq", "sm")} Task</button><button class="btn primary" data-quick="deal">${icon("plus", "sm")} Deal</button></div></div></div>
    ${d.target ? `<div class="card" style="margin-bottom:16px"><div class="card-head" style="margin-bottom:10px"><h3>This month's target</h3><span class="sub"><b style="color:var(--text)">${esc(inr(d.won_month))}</b> of ${esc(inr(d.target))} · ${pct}%</span></div><div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div></div>` : ""}
    <div class="grid g-kpi">
      <a class="tile hero" href="#/pipeline"><div class="k"><span class="ic-chip">${icon("trend", "sm")}</span>Open pipeline</div><div class="v">${esc(inrC(d.pipeline_value))}</div><div class="s">${d.open_deals} open deals · forecast ${esc(inrC(d.weighted_forecast))}</div></a>
      <div class="tile"><div class="k"><span class="ic-chip">${icon("check", "sm")}</span>Won this month</div><div class="v">${esc(inrC(d.won_month))}</div><div class="s">${d.won_month_count} deal${d.won_month_count === 1 ? "" : "s"} closed</div></div>
      <div class="tile"><div class="k"><span class="ic-chip">${icon("target", "sm")}</span>Win rate</div><div class="v">${d.win_rate === null ? "–" : d.win_rate + "%"}</div><div class="s">${d.won_count} won all time</div></div>
      <a class="tile" href="#/leads"><div class="k"><span class="ic-chip">${icon("zap", "sm")}</span>Open leads</div><div class="v">${d.open_leads}</div><div class="s">${d.new_leads} added in 30 days</div></a>
      <a class="tile ${d.overdue_tasks ? "warn" : ""}" href="#/tasks"><div class="k"><span class="ic-chip" style="${d.overdue_tasks ? "background:var(--rust-soft);color:var(--rust)" : ""}">${icon("clock", "sm")}</span>Overdue tasks</div><div class="v">${d.overdue_tasks}</div><div class="s">${d.tasks_due_today} due today</div></a>
    </div>
    <div class="grid g-2">
      <div class="card"><div class="card-head"><h3>Revenue won, last 6 months</h3></div>${barChart(d.trend.map((t) => ({ label: monthLabel(t.month), value: t.value })))}</div>
      <div class="card"><div class="card-head"><h3>Deals by stage</h3><a href="#/pipeline" class="sub">Open pipeline</a></div>${hbars(stageRows)}</div>
    </div>
    <div class="grid g-3">
      <div class="card"><div class="card-head"><h3>Needs attention</h3><a href="#/tasks" class="sub">All tasks</a></div>${d.tasks.length ? `<ul class="mini">${d.tasks.map((t) => { const di = dueInfo(t); return `<li><input type="checkbox" data-task-done="${t.id}" aria-label="Mark ${esc(t.title)} as done"><div class="grow"><div>${esc(t.title)}</div><div class="sub">${esc(t.contact_name || t.deal_title || "")}</div></div>${pill(di.text, di.cls)}</li>`; }).join("")}</ul>` : `<p class="sub">Nothing overdue or due today. Nice work.</p>`}</div>
      <div class="card"><div class="card-head"><h3>Closing soon</h3></div>${d.closing_soon.length ? `<ul class="list">${d.closing_soon.map((x) => { const dd = daysUntil(x.expected_close); return `<li><div class="grow">${link("deal", x.id, x.title)}<div class="sub">${esc(x.company_name || "")} · ${esc(inrC(x.value))}</div></div>${pill(dd < 0 ? `${-dd}d late` : dd === 0 ? "Today" : `${dd}d`, dd < 0 ? "overdue" : dd <= 3 ? "today" : "")}</li>`; }).join("")}</ul>` : `<p class="sub">No open deals are due to close in the next 30 days.</p>`}</div>
      <div class="card"><div class="card-head"><h3>Lead sources</h3></div>${d.lead_sources.length ? donut(d.lead_sources.slice(0, 6).map((s) => ({ label: s.source, value: s.c })), "leads") : '<p class="sub">Add leads to see where they come from.</p>'}</div>
    </div>
    <div class="grid ${d.leaderboard.length ? "g-eq" : ""}">
      ${d.leaderboard.length ? `<div class="card"><div class="card-head"><h3>Team leaderboard</h3><span class="sub">Won, last 90 days</span></div><ul class="list">${d.leaderboard.map((u, i) => `<li><span class="rank ${i === 0 ? "r1" : ""}">${i + 1}</span><div class="cell-main grow">${avatar(u.name, "sm")}<div><strong>${esc(u.name)}</strong><small>${u.won_count} won · ${esc(inrC(u.open_value))} open</small></div></div><strong>${esc(inrC(u.won_value))}</strong></li>`).join("")}</ul></div>` : ""}
      <div class="card"><div class="card-head"><h3>Recent activity</h3></div>${d.recent_activities.length ? timelineHTML(d.recent_activities) : '<p class="sub">Activity from calls, meetings and deal changes will show up here.</p>'}</div>
    </div>`;
  on(root, "click", "[data-quick]", (e, b) => ({ contact: () => contactForm(), lead: () => leadForm(), task: () => openTaskForm(), deal: () => dealForm() })[b.dataset.quick]());
  on(root, "change", "[data-task-done]", async (e, cb) => { try { await put(`/tasks/${cb.dataset.taskDone}`, { done: cb.checked }); toast("Task completed"); await changed(); } catch (ex) { toast(ex.message, { error: true }); } });
  on(root, "click", "[data-del-act]", async (e, b) => { await del(`/activities/${b.dataset.delAct}`); changed(); });
}
