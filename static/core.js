"use strict";
/* Ledger CRM core: helpers, API client, overlays, forms, charts. No dependencies. */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const on = (root, evt, sel, fn) => root.addEventListener(evt, (e) => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); });
const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/* ---------- state ---------- */
const S = { user: null, users: [], settings: {}, refreshView: null, onUnauthed: null };
const isRep = () => S.user && S.user.role === "rep";
const isAdmin = () => S.user && S.user.role === "admin";
const isManager = () => S.user && S.user.role === "manager";
const canManage = () => S.user && S.user.role !== "rep";

/* ---------- domain constants ---------- */
const STAGES = [
  { id: "new", label: "New", color: "var(--st-new)" }, { id: "qualified", label: "Qualified", color: "var(--st-qualified)" },
  { id: "proposal", label: "Proposal", color: "var(--st-proposal)" }, { id: "negotiation", label: "Negotiation", color: "var(--st-negotiation)" },
  { id: "won", label: "Won", color: "var(--st-won)" }, { id: "lost", label: "Lost", color: "var(--st-lost)" },
];
const STAGE_PROB = { new: 10, qualified: 25, proposal: 50, negotiation: 75, won: 100, lost: 0 };
const stageMeta = (id) => STAGES.find((s) => s.id === id) || STAGES[0];
const LEAD_STATUSES = [
  { id: "new", label: "New" }, { id: "contacted", label: "Contacted" }, { id: "qualified", label: "Qualified" },
  { id: "unqualified", label: "Unqualified" }, { id: "converted", label: "Converted" },
];
const SOURCES = ["Website", "Referral", "LinkedIn", "Trade show", "Cold call", "Ads", "Other"];
const SIZES = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1000+"];
const LOST_REASONS = ["Price too high", "Chose competitor", "Budget freeze", "No decision", "Bad timing", "Requirements changed", "Other"];
const PRIORITIES = [{ id: "low", label: "Low" }, { id: "medium", label: "Medium" }, { id: "high", label: "High" }];
const ACT = {
  note: { label: "Note", icon: "note" }, call: { label: "Call", icon: "phone" }, meeting: { label: "Meeting", icon: "users" },
  email: { label: "Email", icon: "mail" }, system: { label: "Update", icon: "zap" },
};

/* ---------- icons ---------- */
const ICON = {
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  briefcase: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  target: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  checksq: '<polyline points="9 11 12 14 22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/>',
  calendar: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  file: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>',
  package: '<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>',
  chart: '<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>',
  sliders: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  search: '<circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  plus: '<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
  sun: '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>',
  menu: '<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>',
  x: '<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>',
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
  mail: '<path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  trash: '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  right: '<polyline points="9 18 15 12 9 6"/>', left: '<polyline points="15 18 9 12 15 6"/>', down: '<polyline points="6 9 12 15 18 9"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  building: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4"/><line x1="8" y1="6" x2="8.01" y2="6"/><line x1="12" y1="6" x2="12.01" y2="6"/><line x1="16" y1="6" x2="16.01" y2="6"/><line x1="8" y1="10" x2="8.01" y2="10"/><line x1="12" y1="10" x2="12.01" y2="10"/><line x1="16" y1="10" x2="16.01" y2="10"/><line x1="8" y1="14" x2="8.01" y2="14"/><line x1="12" y1="14" x2="12.01" y2="14"/><line x1="16" y1="14" x2="16.01" y2="14"/>',
  note: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  print: '<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>',
  trend: '<polyline points="23 6 13.5 15.5 8.5 10.5 1 18"/><polyline points="17 6 23 6 23 12"/>',
  zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
  list: '<line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/>',
  board: '<path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7m0-18H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7m0-18v18"/>',
  alert: '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  lock: '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  rupee: '<path d="M6 3h12"/><path d="M6 8h12"/><path d="M6 13l8.5 8"/><path d="M6 13h3a5 5 0 0 0 0-10"/>',
  logo: '<path d="M5 4v13a3 3 0 0 0 3 3h11"/><path d="M9 9h7"/><path d="M9 13h4"/>',
};
const icon = (n, cls = "") => `<svg class="i ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICON[n] || ""}</svg>`;

/* ---------- formatting ---------- */
const inr = (n) => "₹" + Math.round(Number(n) || 0).toLocaleString("en-IN");
function inrC(n) {
  n = Number(n) || 0;
  const a = Math.abs(n), sign = n < 0 ? "-" : "";
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(a >= 1e8 ? 0 : 2).replace(/\.?0+$/, "")} Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(a >= 1e6 ? 1 : 2).replace(/\.?0+$/, "")} L`;
  if (a >= 1e3) return `${sign}₹${(a / 1e3).toFixed(1).replace(/\.0$/, "")}K`;
  return `${sign}₹${Math.round(a)}`;
}
const pad2 = (n) => String(n).padStart(2, "0");
const isoOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const todayISO = () => isoOf(new Date());
const parseISO = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const addDays = (iso, n) => { const d = parseISO(iso); d.setDate(d.getDate() + n); return isoOf(d); };
const daysUntil = (iso) => Math.round((parseISO(iso) - parseISO(todayISO())) / 86400000);
const fmtDate = (s) => (s ? parseISO(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "");
const fmtShort = (s) => (s ? parseISO(s).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "");
const monthLabel = (ym) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "short" }); };
function relTime(ts) {
  if (!ts) return "";
  const d = new Date(String(ts).replace(" ", "T")), diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)} min ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} hr ago`;
  const days = Math.floor(diff / 86400);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return fmtDate(String(ts).slice(0, 10));
}
function dueInfo(t) {
  if (t.done || !t.due_date) return { cls: "", text: t.due_date ? fmtDate(t.due_date) : "No date" };
  const d = daysUntil(t.due_date);
  if (d < 0) return { cls: "overdue", text: `Overdue by ${-d} day${d === -1 ? "" : "s"}` };
  if (d === 0) return { cls: "today", text: "Due today" };
  if (d === 1) return { cls: "", text: "Tomorrow" };
  return { cls: "", text: fmtShort(t.due_date) };
}

/* ---------- small renderers ---------- */
const hue = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const initials = (n) => String(n || "?").replace(/^(Dr|Mr|Ms|Mrs)\.?\s+/i, "").trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const avatar = (name, cls = "") => `<span class="avatar ${cls}" style="background:hsl(${hue(name || "?")} 42% 40%)" title="${esc(name || "Unassigned")}">${esc(initials(name))}</span>`;
const pill = (text, kind = "") => `<span class="pill ${esc(kind)}">${esc(text)}</span>`;
const stagePill = (id) => `<span class="pill ${esc(id)}">${esc(stageMeta(id).label)}</span>`;
const statusLabel = (id) => (LEAD_STATUSES.find((s) => s.id === id) || { label: id }).label;
const tagsHTML = (t) => (t ? String(t).split(",").map((x) => x.trim()).filter(Boolean).map((x) => `<span class="tag">${esc(x)}</span>`).join("") : "");
const link = (type, id, text) => (id ? `<button class="linklike" data-open="${type}:${id}">${esc(text)}</button>` : "");
const emptyState = (ic, title, text, btn = "") => `<div class="empty"><div class="ill">${icon(ic)}</div><h3>${esc(title)}</h3><p>${esc(text)}</p>${btn}</div>`;
const ownerCell = (name) => (name ? `<span class="cell-main">${avatar(name, "sm")}<span>${esc(name)}</span></span>` : '<span class="sub">Unassigned</span>');

/* ---------- API ---------- */
async function api(path, opts = {}) {
  const method = opts.method || "GET";
  const init = { method, credentials: "same-origin", headers: {} };
  if (method !== "GET" && method !== "DELETE") {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(opts.body ?? {});
  }
  let res;
  try { res = await fetch("/api" + path, init); } catch (_) { throw new Error("Can't reach the server. Check your connection and try again."); }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith("/auth/") && S.onUnauthed) S.onUnauthed();
  if (!res.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}
const post = (p, body) => api(p, { method: "POST", body });
const put = (p, body) => api(p, { method: "PUT", body });
const del = (p) => api(p, { method: "DELETE" });

/* ---------- toast ---------- */
function toast(msg, o = {}) {
  let host = $(".toasts");
  if (!host) { host = document.createElement("div"); host.className = "toasts"; host.setAttribute("role", "status"); document.body.appendChild(host); }
  const t = document.createElement("div");
  t.className = "toast" + (o.error ? " err" : "");
  t.innerHTML = `<span>${esc(msg)}</span>${o.action ? `<button>${esc(o.action.label)}</button>` : ""}`;
  if (o.action) t.querySelector("button").onclick = () => { o.action.fn(); t.remove(); };
  host.appendChild(t);
  setTimeout(() => t.remove(), o.action ? 6000 : o.error ? 5000 : 2600);
}

/* ---------- overlays ---------- */
const overlays = [];
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && overlays.length) overlays[overlays.length - 1].close(); });
const dropOverlay = (el) => { const i = overlays.findIndex((o) => o.el === el); if (i >= 0) overlays.splice(i, 1); };

function openModal({ title, body, size = "", footer = "", backdrop = true, onMount }) {
  const prev = document.activeElement;
  const wrap = document.createElement("div");
  wrap.className = "modal-wrap";
  wrap.innerHTML = `<div class="overlay" ${backdrop ? "data-x" : ""}></div>
    <div class="modal ${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="modal-head"><h2>${esc(title)}</h2><button type="button" class="btn ghost icon" data-x aria-label="Close">${icon("x")}</button></div>
      <div class="modal-body">${body}</div>${footer ? `<div class="modal-foot">${footer}</div>` : ""}</div>`;
  document.body.appendChild(wrap);
  const m = { el: wrap, closed: false, onClose: null };
  m.close = () => {
    if (m.closed) return;
    m.closed = true; wrap.remove(); dropOverlay(wrap);
    if (prev && prev.focus && document.contains(prev)) prev.focus();
    m.onClose && m.onClose();
  };
  overlays.push({ el: wrap, close: m.close });
  wrap.addEventListener("click", (e) => { if (e.target.closest("[data-x]")) m.close(); });
  const first = $("input:not([type=hidden]):not([type=checkbox]):not([type=file]), select, textarea", wrap);
  if (first) first.focus();
  onMount && onMount(wrap, m);
  return m;
}

function confirmBox({ title, message, confirmLabel = "Delete", danger = true }) {
  return new Promise((resolve) => {
    let answered = false;
    const m = openModal({
      title, size: "sm", body: `<p style="margin:4px 0 8px">${esc(message)}</p>`,
      footer: `<button class="btn" data-x>Cancel</button><button class="btn ${danger ? "solid-danger" : "primary"}" id="cf-ok">${esc(confirmLabel)}</button>`,
    });
    $("#cf-ok", m.el).onclick = () => { answered = true; m.close(); resolve(true); };
    $("#cf-ok", m.el).focus();
    m.onClose = () => { if (!answered) resolve(false); };
  });
}

/* ---------- forms ---------- */
let formSeq = 0;
function fieldHTML(f, v) {
  const id = `ff${formSeq}-${f.name}`, span = f.half ? "" : "span2";
  v = v ?? f.default ?? "";
  if (f.type === "checkbox") return `<div class="${span}"><label class="check"><input type="checkbox" name="${f.name}" ${v ? "checked" : ""}> ${esc(f.label)}</label></div>`;
  let ctl;
  if (f.type === "select") {
    let o = f.options;
    if (v !== "" && !o.some((x) => String(x.value) === String(v))) o = [...o, { value: v, label: v }];
    ctl = `<select class="select" id="${id}" name="${f.name}">${o.map((x) => `<option value="${esc(x.value)}" ${String(x.value) === String(v) ? "selected" : ""}>${esc(x.label)}</option>`).join("")}</select>`;
  } else if (f.type === "textarea") {
    ctl = `<textarea class="textarea" id="${id}" name="${f.name}" ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""}>${esc(v)}</textarea>`;
  } else {
    ctl = `<input class="input" id="${id}" name="${f.name}" type="${f.type || "text"}" value="${esc(v)}" ${f.attrs || ""} ${f.placeholder ? `placeholder="${esc(f.placeholder)}"` : ""} ${f.autocomplete ? `autocomplete="${f.autocomplete}"` : ""}>`;
  }
  return `<div class="${span}"><label class="lbl" for="${id}">${esc(f.label)}${f.required ? " *" : ""}</label>${ctl}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ""}</div>`;
}
function formHTML(fields, values = {}) {
  formSeq++;
  return `<div class="form-grid">${fields.filter(Boolean).map((f) => fieldHTML(f, values[f.name])).join("")}</div>`;
}
function readForm(form, fields) {
  const out = {};
  fields.filter(Boolean).forEach((f) => {
    const el = form.elements[f.name];
    if (!el) return;
    out[f.name] = f.type === "checkbox" ? el.checked : el.value;
  });
  return out;
}
function openForm({ title, fields, values = {}, submitLabel = "Save", size = "", onSubmit, left = "", hint = "" }) {
  fields = fields.filter(Boolean);
  const fid = `mf${++formSeq}`;
  const m = openModal({
    title, size,
    body: `<form id="${fid}" novalidate><div class="form-error" hidden></div>${hint ? `<p class="sub" style="margin-top:0">${esc(hint)}</p>` : ""}${formHTML(fields, values)}</form>`,
    footer: `${left ? `<span class="left">${left}</span>` : ""}<button type="button" class="btn" data-x>Cancel</button><button type="submit" form="${fid}" class="btn primary">${esc(submitLabel)}</button>`,
  });
  const form = $("#" + fid, m.el), errBox = $(".form-error", form), submit = $('button[type="submit"]', m.el);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const data = readForm(form, fields);
    const missing = fields.find((f) => f.required && !String(data[f.name] ?? "").trim());
    const fail = (msg) => { errBox.textContent = msg; errBox.hidden = false; submit.disabled = false; };
    if (missing) return fail(`${missing.label} is required.`);
    submit.disabled = true;
    try { await onSubmit(data, m); m.close(); } catch (ex) { fail(ex.message); }
  });
  return m;
}

/* ---------- drawer (record panels with back stack) ---------- */
const dstack = [];
function showDrawer({ title, html, key, reopen, onMount }) {
  let d = $(".drawer");
  if (!d) {
    const ov = document.createElement("div");
    ov.className = "overlay"; ov.id = "drawer-ov";
    d = document.createElement("aside");
    d.className = "drawer"; d.setAttribute("role", "dialog"); d.setAttribute("aria-modal", "true");
    d.innerHTML = `<div class="drawer-head"><button class="btn ghost icon" data-back aria-label="Back" hidden>${icon("left")}</button><strong class="dtitle" style="flex:1"></strong><button class="btn ghost icon" data-close aria-label="Close">${icon("x")}</button></div><div class="drawer-body"></div>`;
    document.body.append(ov, d);
    ov.onclick = closeDrawer;
    d.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) closeDrawer();
      else if (e.target.closest("[data-back]")) { dstack.pop(); const prev = dstack[dstack.length - 1]; prev && prev.reopen(); }
    });
    overlays.push({ el: d, close: closeDrawer });
  }
  if (key && (!dstack.length || dstack[dstack.length - 1].key !== key)) dstack.push({ key, reopen });
  $(".dtitle", d).textContent = title;
  $("[data-back]", d).hidden = dstack.length < 2;
  const body = $(".drawer-body", d);
  const top = body.scrollTop;
  body.innerHTML = html;
  body.scrollTop = top;
  onMount && onMount(body);
}
function closeDrawer() {
  const d = $(".drawer");
  if (!d) return;
  d.remove(); $("#drawer-ov") && $("#drawer-ov").remove(); dropOverlay(d); dstack.length = 0;
}
const refreshDrawer = () => { const t = dstack[dstack.length - 1]; return $(".drawer") && t ? t.reopen() : null; };
async function changed() {
  await Promise.all([S.refreshView ? S.refreshView() : null, refreshDrawer(), S.refreshChrome ? S.refreshChrome() : null].filter(Boolean));
}

/* ---------- popover menus ---------- */
let openPop = null;
const closePop = () => { if (openPop) { openPop.remove(); openPop = null; } };
function popMenu(anchor, html, handler, cls = "") {
  const wrap = anchor.closest(".pop-wrap") || anchor.parentElement;
  if (openPop && openPop.parentElement === wrap) return closePop();
  closePop();
  const p = document.createElement("div");
  p.className = "pop " + cls; p.innerHTML = html;
  wrap.appendChild(p); openPop = p;
  p.addEventListener("click", (e) => {
    const t = e.target.closest("[data-pick]");
    if (t) { closePop(); handler && handler(t.dataset.pick, t); }
  });
  return p;
}
document.addEventListener("click", (e) => { if (openPop && !openPop.contains(e.target) && !e.target.closest("[data-pop]")) closePop(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePop(); });

/* ---------- select option loaders ---------- */
const userOpts = (blank = "Unassigned") => [{ value: "", label: blank }, ...S.users.filter((u) => u.active).map((u) => ({ value: u.id, label: u.name }))];
async function loadOpts(kind) {
  if (kind === "companies") return [{ value: "", label: "No company" }, ...(await api("/companies")).map((c) => ({ value: c.id, label: c.name }))];
  if (kind === "contacts") return [{ value: "", label: "No contact" }, ...(await api("/contacts")).map((c) => ({ value: c.id, label: c.company_name ? `${c.name} (${c.company_name})` : c.name }))];
  if (kind === "deals") return [{ value: "", label: "No deal" }, ...(await api("/deals")).map((d) => ({ value: d.id, label: d.title }))];
  return [];
}
const ownerField = () => (canManage() ? { name: "owner_id", label: "Owner", type: "select", options: userOpts(), half: true } : null);

/* ---------- charts (inline SVG) ---------- */
function barChart(data, { h = 220, color = "var(--blue)", fmt = inrC, highlightLast = true } = {}) {
  const W = 560, pad = { l: 8, r: 8, t: 24, b: 26 }, max = Math.max(1, ...data.map((d) => d.value));
  const bw = (W - pad.l - pad.r) / data.length, iw = Math.min(54, bw * 0.58), ch = h - pad.t - pad.b;
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="Bar chart">`;
  [0, 0.5, 1].forEach((p) => { const y = pad.t + ch * (1 - p); svg += `<line class="grid-l" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/>`; });
  data.forEach((d, i) => {
    const bh = (d.value / max) * ch, x = pad.l + i * bw + (bw - iw) / 2, y = pad.t + ch - bh;
    const fill = highlightLast && i === data.length - 1 ? "var(--accent)" : color;
    svg += `<g><title>${esc(d.label)}: ${esc(fmt(d.value))}</title><rect x="${x}" y="${y}" width="${iw}" height="${Math.max(bh, d.value > 0 ? 2 : 0)}" rx="5" fill="${fill}"/>
      <text class="val" x="${x + iw / 2}" y="${y - 6}" text-anchor="middle">${d.value > 0 ? esc(fmt(d.value)) : ""}</text>
      <text x="${x + iw / 2}" y="${h - 8}" text-anchor="middle">${esc(d.label)}</text></g>`;
  });
  return svg + "</svg>";
}
function groupedBars(data, series, { h = 240, fmt = inrC } = {}) {
  const W = 700, pad = { l: 8, r: 8, t: 14, b: 26 }, max = Math.max(1, ...data.flatMap((d) => series.map((s) => d[s.key])));
  const gw = (W - pad.l - pad.r) / data.length, bw = Math.min(20, gw * 0.3), ch = h - pad.t - pad.b;
  let svg = `<svg class="chart" viewBox="0 0 ${W} ${h}" role="img" aria-label="Grouped bar chart">`;
  [0, 0.5, 1].forEach((p) => { const y = pad.t + ch * (1 - p); svg += `<line class="grid-l" x1="${pad.l}" x2="${W - pad.r}" y1="${y}" y2="${y}"/>`; });
  data.forEach((d, i) => {
    const gx = pad.l + i * gw + (gw - bw * series.length - 4 * (series.length - 1)) / 2;
    series.forEach((s, j) => {
      const bh = (d[s.key] / max) * ch, x = gx + j * (bw + 4);
      svg += `<rect x="${x}" y="${pad.t + ch - bh}" width="${bw}" height="${Math.max(bh, d[s.key] > 0 ? 2 : 0)}" rx="4" fill="${s.color}"><title>${esc(d.label)} · ${esc(s.label)}: ${esc(fmt(d[s.key]))}</title></rect>`;
    });
    svg += `<text x="${pad.l + i * gw + gw / 2}" y="${h - 8}" text-anchor="middle">${esc(d.label)}</text>`;
  });
  return svg + "</svg>";
}
const DONUT_COLORS = ["#3f7cc4", "#f5a524", "#1f9d7a", "#c4503c", "#8a6fd1", "#4cb5c9", "#a0a8b8"];
function donut(items, centerLabel = "") {
  const total = items.reduce((a, b) => a + b.value, 0), R = 52, C = 2 * Math.PI * R;
  let off = 0, segs = "";
  items.forEach((it, i) => {
    const len = total ? (it.value / total) * C : 0;
    segs += `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${DONUT_COLORS[i % DONUT_COLORS.length]}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"><title>${esc(it.label)}: ${it.value}</title></circle>`;
    off += len;
  });
  const svg = `<svg viewBox="0 0 140 140" role="img" aria-label="Donut chart"><circle cx="70" cy="70" r="${R}" fill="none" stroke="var(--surface-2)" stroke-width="18"/>${segs}
    <text x="70" y="68" text-anchor="middle" style="font-size:24px;font-weight:700;fill:var(--text)">${total}</text><text x="70" y="86" text-anchor="middle" style="font-size:11px;fill:var(--muted)">${esc(centerLabel)}</text></svg>`;
  const legend = items.map((it, i) => `<span><i class="dot" style="background:${DONUT_COLORS[i % DONUT_COLORS.length]}"></i>${esc(it.label)} <b>${it.value}</b></span>`).join("");
  return `<div class="donut-wrap">${svg}<div class="legend" style="flex-direction:column">${legend}</div></div>`;
}
function hbars(rows) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return rows.map((r) => `<div class="hbar"><span>${esc(r.label)}${r.sub ? ` <span class="sub">${esc(r.sub)}</span>` : ""}</span><div class="bar"><i style="width:${(r.value / max) * 100}%;background:${r.color || "var(--blue)"}"></i></div><span class="amt">${esc(r.text)}</span></div>`).join("");
}

/* ---------- CSV ---------- */
function parseCSV(text) {
  text = text.replace(/^﻿/, "");
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((c) => c.trim() !== "")) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  const head = (rows.shift() || []).map((h) => h.trim().toLowerCase().replace(/\s+/g, "_"));
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()])));
}
function downloadURL(url) { const a = document.createElement("a"); a.href = url; a.download = ""; document.body.appendChild(a); a.click(); a.remove(); }
const CSV_COLUMNS = {
  contacts: "name, email, phone, job_title, company, source, tags, notes", companies: "name, industry, website, phone, email, address, city, size, tags, notes",
  leads: "name, email, phone, company, source, status, score, value, tags, notes", deals: "title, contact, company, value, stage, probability, expected_close, notes",
};
function openImport(entity, label) {
  const m = openModal({
    title: `Import ${label}`,
    body: `<p class="sub" style="margin-top:0">Choose a CSV file with a header row. Columns: <b>${esc(CSV_COLUMNS[entity])}</b>. Only the first column is required.</p>
      <div class="form-error" hidden></div>
      <input type="file" accept=".csv,text/csv" class="input" id="imp-file">
      <p class="hint">Need a starting point? <button class="linklike" id="imp-tpl">Download a template</button></p>
      <div id="imp-prev" class="sub"></div>`,
    footer: `<button class="btn" data-x>Cancel</button><button class="btn primary" id="imp-go" disabled>${icon("upload")} Import</button>`,
  });
  let rows = [];
  const err = $(".form-error", m.el);
  $("#imp-tpl", m.el).onclick = () => {
    const blob = new Blob([CSV_COLUMNS[entity].replace(/, /g, ",") + "\n"], { type: "text/csv" });
    downloadURL(URL.createObjectURL(blob));
  };
  $("#imp-file", m.el).onchange = async (e) => {
    err.hidden = true;
    const f = e.target.files[0];
    if (!f) return;
    if (f.size > 4e6) { err.textContent = "That file is too large. Keep it under 4 MB."; err.hidden = false; return; }
    rows = parseCSV(await f.text());
    $("#imp-prev", m.el).textContent = rows.length ? `${rows.length} row${rows.length === 1 ? "" : "s"} ready to import.` : "No rows found in that file.";
    $("#imp-go", m.el).disabled = !rows.length;
  };
  $("#imp-go", m.el).onclick = async (e) => {
    e.target.disabled = true;
    try {
      const r = await post(`/import/${entity}`, { rows });
      m.close();
      toast(`Imported ${r.imported} ${label}${r.skipped ? `, skipped ${r.skipped}` : ""}`, r.skipped ? { error: true } : {});
      if (r.errors.length) toast(r.errors[0], { error: true });
      changed();
    } catch (ex) { err.textContent = ex.message; err.hidden = false; e.target.disabled = false; }
  };
}
