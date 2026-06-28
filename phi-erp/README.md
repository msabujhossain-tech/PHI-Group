# PHI Group ERP — Finance Management System

A working accounting ERP with a **real configurable multi-step approval workflow**
for vouchers (Journal, Payment, Receipt, Bank, Contra). Built with a Node.js
backend (zero external dependencies — uses Node's built-in SQLite), and a
browser-based frontend that also runs as a desktop app via Electron.

---

## 1. What changed vs. the original prototype

The file you sent (`phi-erp.zip`) was a **front-end visual prototype**:
navigation, layout and a few modules (COA, Cost Centers, Ledgers, Customers,
Suppliers, Projects, Voucher Entry screen) had real-looking UI, but:

- All data was hardcoded JavaScript arrays — nothing was saved.
- "Submit / Approve / Reject" buttons just showed a toast notification —
  no actual workflow existed.
- There was no login, no roles, no database.
- Several sidebar pages (Bank & Cash, Fixed Assets, Inventory, AI Analysis,
  Invoices, Bills, Employees, Security, Reports) were placeholders with no
  logic behind them.

**This version replaces the prototype with a working system**:

| Area | Status |
|---|---|
| Login & roles (RBAC) | ✅ Working — 6 roles, 5 demo users |
| Chart of Accounts | ✅ Working — stored in SQLite, create new accounts |
| Cost Centers | ✅ Working |
| Ledgers | ✅ Working — linked to COA |
| Customers / Suppliers | ✅ Working |
| Projects | ✅ Working (read-only list for now) |
| **Voucher Entry** | ✅ Working — real double-entry lines, balance check |
| **Voucher Submission** | ✅ Working — validates Dr = Cr before submit |
| **Approval Workflow Engine** | ✅ **NEW** — configurable, multi-step, role-based |
| **Approval Queue** | ✅ **NEW** — per-user "what's waiting on me" |
| **Approval Rules Configuration** | ✅ **NEW** — CFO/Admin can define chains per voucher type & amount |
| Audit Log | ✅ Working — every action is logged |
| Bank & Cash, Fixed Assets, Inventory, Invoices, Bills, Employees, AI modules | ⏸ Removed from this build (were empty placeholders) — can be added next |

---

## 2. How to run it (one-click)

### Option A — Browser mode (fastest, works immediately)

**Windows:** double-click `START.bat`
**macOS / Linux:** double-click `START.sh` (or run `./START.sh` in Terminal)

This starts the local server and opens the app in your default browser at
`http://localhost:4173`. Requires **Node.js 22+** installed
(download from [nodejs.org](https://nodejs.org) if needed — one-time install).

No `npm install` is needed for this mode — the server uses only Node's
built-in modules.

### Option B — True desktop app (no browser window, runs like a normal program)

1. Run **`SETUP-DESKTOP-APP.bat`** (Windows) or **`SETUP-DESKTOP-APP.sh`**
   (Mac/Linux) **once**. This needs internet access to download Electron
   (~150MB, one time only).
2. After that, **`START.bat` / `START.sh`** will automatically open PHI Group
   ERP as a real desktop window — no browser needed.

### Option C — Build a distributable `.exe` / `.app` installer

After running setup once:

```
npm run dist-win     (on Windows, produces an installer in /dist)
npm run dist-mac     (on macOS)
npm run dist-linux   (on Linux)
```

You can then share the installer file with your team — they won't need
Node.js installed at all.

---

## 3. Login credentials (demo data)

| Role | Username | Password | Approval Authority |
|---|---|---|---|
| Super Admin | `super` | `super123` | Level 100 — can approve anything |
| CFO | `admin` | `admin123` | Level 90 |
| Finance Manager | `fmgr` | `fmgr123` | Level 60 |
| Accountant | `acct` | `acct123` | Level 30 |
| Sales Manager | `sales` | `sales123` | Level 20 |
| Viewer | `viewer` | `view123` | Level 0 — read-only |

You can change passwords / add users by editing `server/db.js` (seed data)
or — for production use — we should add a Users management screen next.

---

## 4. How voucher submission & approval works (the part you asked about)

### Step 1 — Create a voucher
Go to **New Voucher**. Fill in voucher type, date, narration, and add at
least 2 journal lines. The system shows a live **balance pill** — a voucher
**cannot be submitted unless Total Debit = Total Credit**.

You can:
- **Save Draft** — keeps it editable, not yet in the approval queue.
- **Save & Submit for Approval** — validates balance, then submits.

### Step 2 — The system picks an approval chain automatically
When you submit, the engine looks at the voucher's **type** and **amount**
and matches it against the **Approval Rules** (see below) to determine the
chain of approvers — e.g.:

- Up to 100,000 BDT → Accountant (Check) → Finance Manager (Approve)
- 100,000.01 – 1,000,000 BDT → Accountant → Finance Manager → CFO
- Above 1,000,000 BDT → Accountant → Finance Manager → CFO → Super Admin

### Step 3 — Approvers act from their Approval Queue
Each approver logs in and opens **Approval Queue** (sidebar) — it shows
only vouchers currently waiting on **their role**. Opening a voucher shows:

- The full approval chain with progress (done / current / upcoming steps)
- An action box: **Approve**, **Return** (sends back to drafter for edits),
  or **Reject** (stops the voucher permanently), with an optional comment

### Step 4 — Final approval posts the voucher
When the last step in the chain is approved, the voucher status becomes
**Posted** and it's recorded in the ledger totals on the dashboard. Every
step is recorded in the voucher's **Approval History** and the global
**Audit Log**.

### Configuring approval rules
Go to **Approval Rules** (CFO/Super Admin only can edit). You can:
- Create rules per voucher type (or "ALL" types)
- Set a minimum/maximum amount range
- Define any sequence of roles as approval steps, with custom labels
- Set priority if multiple rules could match the same voucher

This means **you decide the rules** — e.g. "all Bank Vouchers above
500,000 need CFO + Super Admin", or "Receipt Vouchers under 50,000 only
need Accountant check" — without touching code.

---

## 5. Project structure

```
phi-erp-app/
├── server/
│   ├── index.js       — HTTP server & all API routes (no dependencies)
│   ├── db.js           — SQLite connection + seed data
│   ├── schema.sql      — database schema
│   └── workflow.js      — approval workflow engine
├── public/             — frontend (HTML/CSS/JS)
│   ├── index.html
│   ├── css/main.css
│   └── js/
│       ├── api.js              — fetch helper
│       ├── app.js               — auth, navigation, dashboard
│       ├── pages-master.js      — COA, cost centers, ledgers, customers, suppliers, projects, audit
│       ├── pages-vouchers.js    — voucher list/entry/detail
│       └── pages-approvals.js   — approval queue & rules config
├── electron/main.js     — desktop app wrapper
├── data/phi-erp.db       — SQLite database (auto-created on first run)
├── START.bat / START.sh
└── SETUP-DESKTOP-APP.bat / .sh
```

---

## 6. Data & backups

All data lives in `data/phi-erp.db` (a single SQLite file). To back up,
just copy that file. To reset to a fresh demo state, stop the app and
delete `data/phi-erp.db` (it will be recreated with seed data on next start).

---

## 7. Suggested next steps

- Add Users management screen (currently edit via `server/db.js`)
- Add the remaining modules as real features: Bank & Cash, Fixed Assets,
  Inventory, Invoices/Bills with their own approval flows
- Add PDF voucher printing
- Add multi-currency support if PHI Group deals in USD/other currencies
- Migrate to PostgreSQL/MySQL if multiple users need to work over a network
  simultaneously (current SQLite setup is best for single-machine or small
  office LAN use)
