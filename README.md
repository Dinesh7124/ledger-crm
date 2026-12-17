# Ledger CRM

A full sales CRM for small and mid-size teams: leads, contacts, companies, deals pipeline,
tasks, calendar, quotes, products, reports, team roles, and a light/dark interface.

**Stack:** Flask + SQLite backend, vanilla JavaScript frontend (no build step, no npm).

## Run

```bash
pip install -r requirements.txt
python app.py
```

Open http://localhost:5000. On first visit you create the admin account, with an option to
start with sample data. The database (`crm.db`) and a session key (`.secret_key`) are created
automatically next to `app.py`.

Options (environment variables): `PORT`, `HOST` (default `127.0.0.1`; use `0.0.0.0` to share
on your network), `CRM_DB` (database path), `SECRET_KEY` (overrides the generated key),
`LEDGER_SCHEDULER=0` (turn off the background job for idle deals and overdue tasks),
`LEDGER_TRUST_PROXY=1` (only when behind a reverse proxy you control, so the client IP is read from
`X-Forwarded-For`), `LEDGER_DEBUG=1` (Flask debugger, local development only; never together with
`HOST=0.0.0.0`).

## Features

- **Dashboard:** monthly target progress, open pipeline and forecast, win rate, revenue trend,
  deals by stage, tasks needing attention, deals closing soon, lead sources, team leaderboard,
  recent activity
- **Pipeline:** kanban board with drag and drop; asks for a lost reason when a deal is lost
- **Leads:** status, score, source, estimated value; one-click convert to contact, company and deal
- **Contacts and Companies:** full profiles, tags, owners, linked deals, notes
- **Activity timeline:** log notes, calls, meetings and emails on any record; stage changes are logged automatically
- **Tasks:** priorities, due dates, overdue and due-today flags, quick add, link to contacts, deals or leads
- **Calendar:** month view of task due dates and expected deal closes
- **Quotes and Products:** product catalogue, line items with tax and discount, quote numbers,
  status tracking, printable document (print or save as PDF)
- **Reports:** won vs lost by month, forecast, lead source conversion, lost reasons, average deal size
  and sales cycle, performance by rep
- **Automations (Admin and Manager):** rules that run by themselves. Triggers: a deal changes stage, a deal is idle
  for 14 days, a lead is added (or imported), a task becomes overdue, a quote is accepted. Actions: create a task,
  alert the owner (a high-priority task due today, so it shows in Tasks and the bell), log a note, move the deal
  to a stage, add a tag. Seven ready-made rules can be added with one click. Idle deals and overdue tasks are
  checked every 10 minutes while the server runs, and never create the same follow-up twice.
- **Webhooks (API):** `deal.won`, `deal.lost`, `lead.converted` and `quote.accepted` events are posted to your URLs
  in the background, signed with `X-Ledger-Signature` (HMAC-SHA256 of the body using the secret key).
- **Global search:** press Ctrl+K (or Cmd+K) to jump to any record or action
- **Notifications:** overdue tasks, deals closing this week, deals with no update in 2 weeks
- **CSV import and export** for contacts, companies, leads and deals
- **Team and roles:** Admin (everything), Manager (all records and reports), Sales rep (only their own records)
- **Settings:** profile, password, business details for quotes, monthly target
- Light and dark theme, works on phones

## Security notes

- Passwords are hashed; sessions use signed cookies; login is rate limited after 5 failed attempts.
- Sales reps can only read and change records they own. This is enforced on the server.
- Exports neutralise spreadsheet formulas.
- For a real deployment, run behind HTTPS with a production server (for example
  `gunicorn -w 1 app:app`), set `SECRET_KEY`, and back up `crm.db` regularly.
- Login throttling is kept in memory, so use a single worker process or put a proxy rate limit in front.
- The database runs in WAL mode, so `crm.db-wal` and `crm.db-shm` appear next to it while the app runs. To back up,
  stop the app and copy all three files, or use `sqlite3 crm.db ".backup backup.db"`.
- Webhook URLs are set by admins and are called from the server, so only add endpoints you trust.

## Files

- `app.py`: API and database
- `static/index.html`, `style.css`: shell and design system
- `static/core.js`: helpers, forms, charts, overlays
- `static/views1.js`, `views2.js`: screens
- `static/views3.js`: automations screen
- `static/app.js`: sign-in, layout, router, search
