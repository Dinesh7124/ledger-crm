"use strict";
/* App shell: auth screens, layout, router, global search, notifications, theme. */

const app = $("#app");
const THEME_KEY = "ledger-theme";
function getTheme() { try { return localStorage.getItem(THEME_KEY) || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"); } catch (_) { return "light"; } }
function setTheme(t) { document.documentElement.dataset.theme = t; try { localStorage.setItem(THEME_KEY, t); } catch (_) {} }
setTheme(getTheme());

const ROUTES = {
  dashboard: { label: "Dashboard", icon: "home", view: viewDashboard, group: "Overview" },
  pipeline: { label: "Pipeline", icon: "board", view: viewPipeline, group: "Sales" },
  leads: { label: "Leads", icon: "target", view: viewLeads, group: "Sales" },
  contacts: { label: "Contacts", icon: "users", view: viewContacts, group: "Sales" },
  companies: { label: "Companies", icon: "building", view: viewCompanies, group: "Sales" },
  tasks: { label: "Tasks", icon: "checksq", view: viewTasks, group: "Work", badge: true },
  calendar: { label: "Calendar", icon: "calendar", view: viewCalendar, group: "Work" },
  quotes: { label: "Quotes", icon: "file", view: viewQuotes, group: "Work" },
  products: { label: "Products", icon: "package", view: viewProducts, group: "Work" },
  reports: { label: "Reports", icon: "chart", view: viewReports, group: "Insights" },
  automations: { label: "Automations", icon: "zap", view: viewAutomations, group: "Admin", manage: true },
  team: { label: "Team", icon: "user", view: viewTeam, group: "Admin" },
  settings: { label: "Settings", icon: "sliders", view: viewSettings, group: "Admin" },
};

/* ---------- auth screens ---------- */
function authShell(inner) {
  app.innerHTML = `<div class="auth"><div class="auth-art"><div class="brandmark"><span class="logo">${icon("logo")}</span>Ledger<small>CRM</small></div>
    <div><h2>Know where every deal stands.</h2><p>Leads, contacts, pipeline, tasks and quotes in one place, built for sales teams that move fast.</p></div>
    <div class="bars" aria-hidden="true"><i style="height:35%"></i><i style="height:52%"></i><i style="height:44%"></i><i style="height:70%"></i><i style="height:62%"></i><i style="height:88%"></i><i style="height:100%"></i></div></div>
    <div class="auth-form"><div class="auth-card">${inner}</div></div></div>`;
}
function bindAuth(formSel, fn) {
  const f = $(formSel), err = $(".form-error", f), btn = $('button[type="submit"]', f);
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); err.hidden = true; btn.disabled = true;
    try { await fn(Object.fromEntries(new FormData(f).entries()), f); } catch (ex) { err.textContent = ex.message; err.hidden = false; btn.disabled = false; }
  });
}
function showLogin() {
  authShell(`<h1>Sign in</h1><p class="sub">Welcome back. Enter your details to continue.</p><form id="lf" novalidate><div class="form-error" hidden></div>
    <div class="field"><label class="lbl" for="l-email">Email</label><input class="input" id="l-email" name="email" type="email" autocomplete="username" autofocus></div>
    <div class="field"><label class="lbl" for="l-pw">Password</label><input class="input" id="l-pw" name="password" type="password" autocomplete="current-password"></div>
    <button class="btn primary" type="submit" style="width:100%;padding:11px">Sign in</button></form>`);
  bindAuth("#lf", async (d) => { await post("/auth/login", d); await boot(); });
}
function showSetup() {
  authShell(`<h1>Set up your CRM</h1><p class="sub">Create the admin account. You can invite your team afterwards.</p><form id="sf" novalidate><div class="form-error" hidden></div>
    <div class="field"><label class="lbl" for="s-biz">Business name</label><input class="input" id="s-biz" name="business_name" placeholder="Your company"></div>
    <div class="field"><label class="lbl" for="s-name">Your name</label><input class="input" id="s-name" name="name" autocomplete="name"></div>
    <div class="field"><label class="lbl" for="s-email">Email</label><input class="input" id="s-email" name="email" type="email" autocomplete="username"></div>
    <div class="field"><label class="lbl" for="s-pw">Password</label><input class="input" id="s-pw" name="password" type="password" autocomplete="new-password"><div class="hint">At least 8 characters</div></div>
    <label class="check" style="margin-bottom:16px"><input type="checkbox" name="sample" checked> Start with sample data so I can explore</label>
    <button class="btn primary" type="submit" style="width:100%;padding:11px">Create account</button></form>`);
  bindAuth("#sf", async (d, f) => { d.sample = f.elements.sample.checked; await post("/auth/setup", d); await boot(); });
}

/* ---------- shell ---------- */
function navHTML() {
  const groups = {};
  Object.entries(ROUTES).forEach(([k, r]) => { if (r.manage && !canManage()) return; (groups[r.group] = groups[r.group] || []).push([k, r]); });
  return Object.entries(groups).map(([g, items]) => `<div class="nav-group"><h6>${g}</h6><nav class="nav" aria-label="${g}">${items.map(([k, r]) => `<a href="#/${k}" data-route="${k}">${icon(r.icon)}<span>${r.label}</span>${r.badge ? '<b class="count" id="task-badge" hidden></b>' : ""}</a>`).join("")}</nav></div>`).join("");
}
function buildShell() {
  app.innerHTML = `<div class="shell"><aside class="side" id="side"><div class="brandmark"><span class="logo">${icon("logo")}</span>Ledger<small>CRM</small></div>${navHTML()}
    <div class="side-user">${avatar(S.user.name)}<div style="min-width:0"><div id="su-name" style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(S.user.name)}</div><small>${esc(S.user.role)}</small></div></div></aside>
    <div class="main"><header class="topbar"><button class="btn ghost icon menu-btn" id="menu-btn" aria-label="Open menu">${icon("menu")}</button>
      <button class="search-btn" id="search-btn" aria-label="Search">${icon("search", "sm")}<span>Search contacts, deals, leads…</span><kbd>Ctrl K</kbd></button><div class="spacer"></div>
      <div class="pop-wrap"><button class="btn ghost icon" id="add-btn" data-pop="add" aria-label="Create new" title="Create new">${icon("plus")}</button></div>
      <button class="btn ghost icon" id="theme-btn" aria-label="Toggle dark mode" title="Toggle dark mode"></button>
      <div class="pop-wrap" style="position:relative"><button class="btn ghost icon" id="bell-btn" data-pop="bell" aria-label="Notifications" title="Notifications">${icon("bell")}<span class="badge-dot" id="bell-count" hidden></span></button></div>
      <div class="pop-wrap"><button class="btn ghost" id="user-btn" data-pop="user" aria-label="Account menu">${avatar(S.user.name, "sm")}</button></div></header>
      <main class="content" id="view" tabindex="-1"></main></div></div>`;
  const themeBtn = $("#theme-btn"), paint = () => (themeBtn.innerHTML = icon(document.documentElement.dataset.theme === "dark" ? "sun" : "moon"));
  paint();
  themeBtn.onclick = () => { setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"); paint(); };
  $("#menu-btn").onclick = () => $("#side").classList.toggle("open");
  $("#side").addEventListener("click", (e) => { if (e.target.closest("a")) $("#side").classList.remove("open"); });
  $("#search-btn").onclick = openPalette;
  $("#add-btn").onclick = (e) => popMenu(e.currentTarget, ["lead:target:New lead", "contact:user:New contact", "company:building:New company", "deal:briefcase:New deal", "task:checksq:New task", "quote:file:New quote"].map((s) => { const [k, i, l] = s.split(":"); return `<button data-pick="${k}">${icon(i, "sm")} ${l}</button>`; }).join(""),
    (k) => ({ lead: () => leadForm(), contact: () => contactForm(), company: () => companyForm(), deal: () => dealForm(), task: () => openTaskForm(), quote: () => quoteEditor(null) })[k]());
  $("#user-btn").onclick = (e) => popMenu(e.currentTarget, `<div class="pop-head"><strong>${esc(S.user.name)}</strong><div class="sub">${esc(S.user.email)}</div></div><hr><button data-pick="settings">${icon("sliders", "sm")} Settings</button><button data-pick="out">${icon("logout", "sm")} Sign out</button>`,
    async (k) => { if (k === "settings") location.hash = "#/settings"; else { try { await post("/auth/logout"); } catch (_) {} closeDrawer(); S.user = null; showLogin(); } });
  $("#bell-btn").onclick = async (e) => {
    const btn = e.currentTarget;
    let n; try { n = await api("/notifications"); } catch (ex) { return toast(ex.message, { error: true }); }
    const sec = (title, arr, fmt) => (arr.length ? `<div class="notif-sec">${title}</div>${arr.map(fmt).join("")}` : "");
    const html = n.count ? sec("Overdue tasks", n.overdue, (t) => `<a class="pop-item" href="#/tasks">${icon("alert", "sm")}<span>${esc(t.title)}<br><span class="sub">Due ${esc(fmtDate(t.due_date))}</span></span></a>`)
      + sec("Due today", n.due_today, (t) => `<a class="pop-item" href="#/tasks">${icon("clock", "sm")}<span>${esc(t.title)}</span></a>`)
      + sec("Deals closing this week", n.closing_soon, (d) => `<button data-pick="deal:${d.id}">${icon("briefcase", "sm")}<span>${esc(d.title)}<br><span class="sub">${esc(fmtDate(d.expected_close))} · ${esc(inrC(d.value))}</span></span></button>`)
      + sec("No update in 2 weeks", n.stale, (d) => `<button data-pick="deal:${d.id}">${icon("zap", "sm")}<span>${esc(d.title)}<br><span class="sub">Last touched ${esc(fmtDate(d.last_update))}</span></span></button>`)
      : `<div class="pop-head"><strong>You're all caught up</strong><div class="sub">No overdue tasks or deals that need attention.</div></div>`;
    popMenu(btn, html, (k) => { const [t, id] = k.split(":"); openRecord(t, id); }, "wide");
  };
  S.refreshChrome = refreshChrome;
}
async function refreshChrome() {
  try {
    const [n, d] = await Promise.all([api("/notifications"), api("/dashboard")]);
    const bc = $("#bell-count"), tb = $("#task-badge");
    if (bc) { bc.textContent = n.count; bc.hidden = !n.count; }
    const open = d.overdue_tasks + d.tasks_due_today;
    if (tb) { tb.textContent = open; tb.hidden = !open; }
    const nm = $("#su-name"); if (nm) nm.textContent = S.user.name;
  } catch (_) {}
}

/* ---------- command palette ---------- */
function openPalette() {
  const NAVS = Object.entries(ROUTES).map(([k, r]) => ({ kind: "go", id: k, title: `Go to ${r.label}`, sub: "", icon: r.icon }));
  const ACTIONS = [
    { kind: "act", id: "lead", title: "New lead", icon: "plus" }, { kind: "act", id: "contact", title: "New contact", icon: "plus" }, { kind: "act", id: "deal", title: "New deal", icon: "plus" },
    { kind: "act", id: "task", title: "New task", icon: "plus" }, { kind: "act", id: "quote", title: "New quote", icon: "plus" },
  ];
  const wrap = document.createElement("div");
  wrap.className = "modal-wrap";
  wrap.innerHTML = `<div class="overlay" data-x></div><div class="cmd" role="dialog" aria-modal="true" aria-label="Search"><input id="cmd-q" placeholder="Search contacts, companies, deals, leads, or type a command" autocomplete="off" aria-label="Search"><div class="cmd-list" id="cmd-list" role="listbox"></div></div>`;
  document.body.appendChild(wrap);
  const prev = document.activeElement, entry = { el: wrap, close: () => { wrap.remove(); dropOverlay(wrap); prev && prev.focus && prev.focus(); } };
  overlays.push(entry);
  wrap.addEventListener("click", (e) => { if (e.target.closest("[data-x]")) entry.close(); });
  const input = $("#cmd-q", wrap), list = $("#cmd-list", wrap);
  let items = [], sel = 0, seq = 0;
  const draw = () => {
    let last = "", html = "";
    items.forEach((it, i) => {
      if (it.group !== last) { html += `<h6>${esc(it.group)}</h6>`; last = it.group; }
      html += `<div class="cmd-item ${i === sel ? "sel" : ""}" role="option" data-i="${i}">${icon(it.icon || "search", "sm")}<span>${esc(it.title)}</span><small>${esc(it.sub || "")}</small></div>`;
    });
    list.innerHTML = html || '<p class="sub" style="padding:14px">No matches. Try another name.</p>';
    const s = $(".cmd-item.sel", list); s && s.scrollIntoView({ block: "nearest" });
  };
  const pickItem = (it) => {
    entry.close();
    if (it.kind === "go") location.hash = `#/${it.id}`;
    else if (it.kind === "act") ({ lead: () => leadForm(), contact: () => contactForm(), deal: () => dealForm(), task: () => openTaskForm(), quote: () => quoteEditor(null) })[it.id]();
    else openRecord(it.kind, it.id);
  };
  const run = async () => {
    const q = input.value.trim(), my = ++seq;
    const local = [...ACTIONS, ...NAVS].filter((x) => !q || x.title.toLowerCase().includes(q.toLowerCase())).slice(0, q ? 4 : 12).map((x) => ({ ...x, group: x.kind === "go" ? "Pages" : "Actions" }));
    let found = [];
    if (q.length >= 2) {
      try {
        const r = await api("/search?q=" + encodeURIComponent(q));
        if (my !== seq) return;
        const map = { contacts: ["contact", "user", "Contacts"], companies: ["company", "building", "Companies"], deals: ["deal", "briefcase", "Deals"], leads: ["lead", "target", "Leads"] };
        Object.entries(map).forEach(([k, [kind, ic, g]]) => r[k].forEach((x) => found.push({ kind, id: x.id, title: x.title, sub: x.sub, icon: ic, group: g })));
      } catch (_) {}
    }
    items = [...found, ...local]; sel = 0; draw();
  };
  input.addEventListener("input", debounce(run, 150));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); sel = Math.min(items.length - 1, sel + 1); draw(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); sel = Math.max(0, sel - 1); draw(); }
    else if (e.key === "Enter" && items[sel]) { e.preventDefault(); pickItem(items[sel]); }
  });
  on(list, "click", "[data-i]", (e, el) => pickItem(items[Number(el.dataset.i)]));
  input.focus(); run();
}
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && S.user) { e.preventDefault(); if (!$(".cmd")) openPalette(); }
});

/* ---------- router ---------- */
let routeSeq = 0;
async function route() {
  if (!S.user) return;
  const key = (location.hash.replace(/^#\//, "").split("?")[0]) || "dashboard", r = ROUTES[key] || ROUTES.dashboard, cur = ROUTES[key] ? key : "dashboard";
  $$(".nav a").forEach((a) => { const on_ = a.dataset.route === cur; a.classList.toggle("active", on_); on_ ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"); });
  document.title = `${r.label} · Ledger CRM`;
  closePop(); closeDrawer();
  const my = ++routeSeq;
  /* Each render builds into a fresh container, so event listeners never pile up across routes or refreshes. */
  const render = async () => {
    const old = $("#view"), fresh = old.cloneNode(false);
    try { await r.view(fresh); } catch (ex) {
      fresh.innerHTML = emptyState("alert", "Couldn't load this page", ex.message, '<button class="btn primary" data-retry>Try again</button>');
      $("[data-retry]", fresh).onclick = () => route();
    }
    if (my !== routeSeq) return;
    const y = window.scrollY;
    $("#view").replaceWith(fresh);
    window.scrollTo(0, y);
  };
  S.refreshView = () => (my === routeSeq ? render() : null);
  $("#view").innerHTML = '<p class="sub">Loading…</p>';
  await render();
  if (my === routeSeq) window.scrollTo(0, 0);
  refreshChrome();
}
window.addEventListener("hashchange", route);

/* ---------- boot ---------- */
S.onUnauthed = () => { if (S.user) { S.user = null; closeDrawer(); showLogin(); toast("Your session ended. Sign in again.", { error: true }); } };
async function boot() {
  let st;
  try { st = await api("/auth/status"); } catch (ex) { app.innerHTML = `<div class="auth"><div class="auth-form" style="grid-column:1/-1"><div class="auth-card"><h1>Can't reach the server</h1><p class="sub">${esc(ex.message)}</p><button class="btn primary" onclick="location.reload()">Reload</button></div></div></div>`; return; }
  if (st.setup_needed) return showSetup();
  if (!st.user) return showLogin();
  S.user = st.user;
  try { [S.users, S.settings] = await Promise.all([api("/users"), api("/settings")]); } catch (_) {}
  buildShell();
  if (isRep()) { $$('.nav a[data-route="team"]').forEach((a) => (a.hidden = false)); }
  await route();
}
boot();
