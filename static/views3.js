"use strict";
/* Automations: rules that create tasks, log notes, move deals and add tags without manual work. */

const AUTO_OPEN_STAGES = STAGES.filter((s) => s.id !== "won" && s.id !== "lost");
const AUTO_TRIGGERS = [
  { id: "deal_stage_changed", label: "A deal changes stage", deal: true, cond: { key: "stage", label: "Only when the new stage is", options: () => STAGES.map((s) => ({ value: s.id, label: s.label })) } },
  { id: "deal_idle", label: "A deal has had no update for 14 days", deal: true, cond: { key: "stage", label: "Only when the deal is in", options: () => AUTO_OPEN_STAGES.map((s) => ({ value: s.id, label: s.label })) } },
  { id: "lead_created", label: "A new lead is added", lead: true, cond: { key: "source", label: "Only when the lead source is", options: () => SOURCES.map((s) => ({ value: s, label: s })) } },
  { id: "task_overdue", label: "A task becomes overdue", cond: { key: "priority", label: "Only when the task priority is", options: () => PRIORITIES.map((p) => ({ value: p.id, label: p.label })) } },
  { id: "quote_accepted", label: "A quote is accepted", deal: true, cond: null },
];
const AUTO_ACTIONS = [
  { id: "create_task", label: "Create a task for the owner" },
  { id: "notify_owner", label: "Alert the owner (high-priority task due today)" },
  { id: "create_activity", label: "Log a note on the record" },
  { id: "update_deal_stage", label: "Move the deal to a stage" },
  { id: "add_tag", label: "Add a tag" },
];
const AUTO_TEMPLATES = [
  { name: "Won deal: start onboarding", trigger: "deal_stage_changed", conditions: { stage: "won" }, action: "create_task", config: { title: "Kick off onboarding", due_in_days: 2, priority: "high" }, why: "Never let a signed customer wait for a first step." },
  { name: "New lead: make first contact", trigger: "lead_created", conditions: {}, action: "create_task", config: { title: "Make first contact", due_in_days: 1, priority: "high" }, why: "Every new lead gets a call task due tomorrow." },
  { name: "Proposal sent: follow up", trigger: "deal_stage_changed", conditions: { stage: "proposal" }, action: "create_task", config: { title: "Follow up on proposal", due_in_days: 3, priority: "medium" }, why: "A reminder three days after a deal reaches Proposal." },
  { name: "Quiet deal: nudge the owner", trigger: "deal_idle", conditions: {}, action: "notify_owner", config: { message: "Deal has gone quiet for two weeks. Reach out." }, why: "Flags open deals nobody has touched in 14 days." },
  { name: "Overdue task: alert the owner", trigger: "task_overdue", conditions: {}, action: "notify_owner", config: { message: "You have an overdue task. Please update it." }, why: "Puts overdue work back at the top of the list." },
  { name: "Lost deal: win-back reminder", trigger: "deal_stage_changed", conditions: { stage: "lost" }, action: "create_task", config: { title: "Win-back check-in", due_in_days: 90, priority: "low" }, why: "Come back to lost deals after three months." },
  { name: "Quote accepted: mark deal won", trigger: "quote_accepted", conditions: {}, action: "update_deal_stage", config: { stage: "won" }, why: "Closes the deal as soon as the customer accepts." },
];

const autoJSON = (v) => { try { return typeof v === "string" ? JSON.parse(v || "{}") : v || {}; } catch (_) { return {}; } };
const autoTrigger = (id) => AUTO_TRIGGERS.find((t) => t.id === id) || AUTO_TRIGGERS[0];

function autoCondText(r) {
  const t = autoTrigger(r.trigger), c = autoJSON(r.conditions);
  if (!t.cond || !c[t.cond.key]) return "";
  const v = c[t.cond.key], opt = t.cond.options().find((o) => String(o.value).toLowerCase() === String(v).toLowerCase());
  return ` and the ${t.cond.key === "stage" ? "stage is" : t.cond.key === "source" ? "source is" : "priority is"} <b>${esc(opt ? opt.label : v)}</b>`;
}
function autoActionText(r) {
  const c = autoJSON(r.config), days = Number(c.due_in_days || 0);
  switch (r.action) {
    case "create_task": return `create the task <b>“${esc(c.title || "Automated follow-up")}”</b> due ${days ? `in ${days} day${days === 1 ? "" : "s"}` : "today"}`;
    case "notify_owner": return `alert the owner: <b>“${esc(c.message || "Notification")}”</b>`;
    case "create_activity": return `log the note <b>“${esc(c.subject || "Automation")}”</b>`;
    case "update_deal_stage": return `move the deal to <b>${esc(stageMeta(c.stage).label)}</b>`;
    case "add_tag": return `add the tag <b>“${esc(c.tag || "")}”</b>`;
    default: return esc(r.action);
  }
}
const autoSentence = (r) => `When ${esc(autoTrigger(r.trigger).label.toLowerCase())}${autoCondText(r)}, ${autoActionText(r)}.`;

async function viewAutomations(root) {
  if (!canManage()) { root.innerHTML = emptyState("sliders", "Managers and admins only", "Ask an admin or manager to set up automations."); return; }
  const rules = await api("/automations"), admin = isAdmin();
  const have = new Set(rules.map((r) => r.name));
  const offers = AUTO_TEMPLATES.filter((t) => !have.has(t.name));
  const active = rules.filter((r) => r.active).length;

  root.innerHTML = `<div class="page-head"><div><h1>Automations</h1><div class="sub">${rules.length} rule${rules.length === 1 ? "" : "s"} · ${active} on</div></div>
      <div class="actions">${admin ? `<button class="btn" id="au-run">${icon("sliders", "sm")} Check idle deals and overdue tasks now</button>` : ""}<button class="btn primary" id="au-add">${icon("plus", "sm")} New rule</button></div></div>
    <div class="card" style="margin-bottom:16px"><div class="sub">Rules run on their own when something happens in the CRM. Idle deals and overdue tasks are checked every 10 minutes while the server is running. Tasks and alerts go to the record's owner.</div></div>
    <div class="table-card" style="margin-bottom:16px">${rules.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Rule</th><th>Status</th><th class="num">Runs</th><th>Last run</th></tr></thead><tbody>${rules.map((r) => `<tr data-id="${r.id}"><td><strong>${esc(r.name)}</strong><div class="sub">${autoSentence(r)}</div></td>
        <td><label class="check"><input type="checkbox" data-toggle="${r.id}" ${r.active ? "checked" : ""}> ${r.active ? "On" : "Off"}</label></td><td class="num">${Number(r.runs || 0)}</td><td>${r.last_run ? esc(fmtDate(r.last_run.slice(0, 10))) : '<span class="sub">Never</span>'}</td></tr>`).join("")}</tbody></table></div>`
      : emptyState("sliders", "No automations yet", "Start from a ready-made rule below, or build your own.", "")}</div>
    ${offers.length ? `<div class="card-head" style="margin:8px 0"><h3>Ready-made rules</h3></div><div class="grid g-eq">${offers.map((t, i) => `<div class="card"><div class="card-head"><h3>${esc(t.name)}</h3></div><p class="sub" style="margin-top:0">${esc(t.why)}</p><p style="margin:8px 0 14px">${autoSentence({ ...t, conditions: t.conditions, config: t.config })}</p><button class="btn" data-tpl="${i}">${icon("plus", "sm")} Add this rule</button></div>`).join("")}</div>` : ""}`;

  const ruleForm = (rule = {}) => {
    const cond = autoJSON(rule.conditions), cfg = autoJSON(rule.config);
    const t0 = autoTrigger(rule.trigger);
    const values = {
      name: rule.name || "", trigger: rule.trigger || "deal_stage_changed", action: rule.action || "create_task",
      cond_value: t0.cond ? cond[t0.cond.key] || "" : "", active: rule.id ? !!rule.active : true,
      a_title: cfg.title || cfg.message || cfg.subject || "", a_due: cfg.due_in_days ?? 1, a_priority: cfg.priority || "medium",
      a_stage: cfg.stage || "won", a_tag: cfg.tag || "",
    };
    const m = openForm({
      title: rule.id ? "Edit rule" : "New rule", values, size: "lg", submitLabel: rule.id ? "Save rule" : "Create rule",
      left: rule.id ? '<button type="button" class="btn danger" id="au-del">Delete</button>' : "",
      fields: [
        { name: "name", label: "Rule name", required: true, placeholder: "e.g. Won deal: start onboarding" },
        { name: "trigger", label: "When this happens", type: "select", options: AUTO_TRIGGERS.map((t) => ({ value: t.id, label: t.label })) },
        { name: "cond_value", label: "Only when", type: "select", options: [{ value: "", label: "Anything" }] },
        { name: "action", label: "Do this", type: "select", options: AUTO_ACTIONS.map((a) => ({ value: a.id, label: a.label })) },
        { name: "a_title", label: "Task title", half: true },
        { name: "a_due", label: "Due in (days)", type: "number", attrs: 'min="0" max="365"', half: true },
        { name: "a_priority", label: "Priority", type: "select", options: PRIORITIES.map((p) => ({ value: p.id, label: p.label })), half: true },
        { name: "a_stage", label: "Move deal to", type: "select", options: STAGES.map((s) => ({ value: s.id, label: s.label })), half: true },
        { name: "a_tag", label: "Tag", placeholder: "e.g. needs-attention", half: true },
        { name: "active", label: "Rule is on", type: "checkbox" },
      ],
      onSubmit: async (d) => {
        const t = autoTrigger(d.trigger);
        if (d.action === "update_deal_stage" && !t.deal) throw new Error("“Move the deal” only works with deal or quote triggers.");
        if (d.action === "add_tag" && !t.deal && !t.lead) throw new Error("Tags can be added when a deal, quote or lead is involved.");
        if (["create_task", "notify_owner", "create_activity"].includes(d.action) && !String(d.a_title).trim()) throw new Error("Please fill in the text for this action.");
        if (d.action === "add_tag" && !String(d.a_tag).trim()) throw new Error("Tag is required.");
        const config = {
          create_task: { title: d.a_title.trim(), due_in_days: Math.max(0, parseInt(d.a_due, 10) || 0), priority: d.a_priority },
          notify_owner: { message: d.a_title.trim() }, create_activity: { subject: d.a_title.trim() },
          update_deal_stage: { stage: d.a_stage }, add_tag: { tag: d.a_tag.trim() },
        }[d.action];
        const body = { name: d.name.trim(), trigger: d.trigger, action: d.action, active: d.active, config, conditions: t.cond && d.cond_value ? { [t.cond.key]: d.cond_value } : {} };
        rule.id ? await put(`/automations/${rule.id}`, body) : await post("/automations", body);
        toast(rule.id ? "Rule saved" : "Rule created"); await changed();
      },
    });
    const f = $("form", m.el), box = (name) => f.elements[name].closest(".form-grid > div");
    const sync = () => {
      const t = autoTrigger(f.elements.trigger.value), a = f.elements.action.value, sel = f.elements.cond_value;
      const keep = sel.value || values.cond_value;
      box("cond_value").style.display = t.cond ? "" : "none";
      if (t.cond) {
        $("label", box("cond_value")).textContent = t.cond.label;
        sel.innerHTML = `<option value="">Anything</option>` + t.cond.options().map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`).join("");
        sel.value = t.cond.options().some((o) => String(o.value).toLowerCase() === String(keep).toLowerCase()) ? keep : "";
      }
      const show = { a_title: ["create_task", "notify_owner", "create_activity"], a_due: ["create_task"], a_priority: ["create_task"], a_stage: ["update_deal_stage"], a_tag: ["add_tag"] };
      Object.entries(show).forEach(([n, acts]) => { box(n).style.display = acts.includes(a) ? "" : "none"; });
      $("label", box("a_title")).textContent = a === "notify_owner" ? "Alert message" : a === "create_activity" ? "Note text" : "Task title";
    };
    f.elements.trigger.addEventListener("change", () => { values.cond_value = ""; sync(); });
    f.elements.action.addEventListener("change", sync);
    sync();
    if (rule.id) $("#au-del", m.el).onclick = async () => {
      if (!(await confirmBox({ title: "Delete rule?", message: `“${rule.name}” will stop running. Records it already created stay.` }))) return;
      try { await del(`/automations/${rule.id}`); m.close(); toast("Rule deleted"); await changed(); } catch (ex) { toast(ex.message, { error: true }); }
    };
    return m;
  };

  $("#au-add", root).onclick = () => ruleForm();
  const run = $("#au-run", root);
  if (run) run.onclick = async () => {
    run.disabled = true;
    try { const r = await post("/jobs/run-now"); toast(`Checked ${r.processed} record${r.processed === 1 ? "" : "s"}, ran ${r.actions} action${r.actions === 1 ? "" : "s"}`); await changed(); }
    catch (ex) { toast(ex.message, { error: true }); run.disabled = false; }
  };
  on(root, "click", "[data-tpl]", async (e, b) => {
    const t = offers[Number(b.dataset.tpl)]; b.disabled = true;
    try { await post("/automations", { name: t.name, trigger: t.trigger, conditions: t.conditions, action: t.action, config: t.config, active: true }); toast("Rule added and switched on"); await changed(); }
    catch (ex) { toast(ex.message, { error: true }); b.disabled = false; }
  });
  on(root, "change", "[data-toggle]", async (e, cb) => {
    try { await put(`/automations/${cb.dataset.toggle}`, { active: cb.checked }); toast(cb.checked ? "Rule turned on" : "Rule turned off"); await changed(); }
    catch (ex) { cb.checked = !cb.checked; toast(ex.message, { error: true }); }
  });
  on(root, "click", "tbody tr", (e, tr) => {
    if (e.target.closest("label, input")) return;
    ruleForm(rules.find((r) => r.id === Number(tr.dataset.id)));
  });
}
