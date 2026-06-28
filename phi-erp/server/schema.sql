-- ════════════════════════════════════════════════════════════
-- PHI Group ERP — Database Schema (SQLite)
-- ════════════════════════════════════════════════════════════

-- ── USERS & ROLES (RBAC) ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS roles (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT UNIQUE NOT NULL,         -- e.g. 'CFO', 'Finance Manager', 'Accountant'
  description TEXT,
  level       INTEGER NOT NULL DEFAULT 0    -- approval authority level (0=none, higher = more authority)
);

CREATE TABLE IF NOT EXISTS users (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  username    TEXT UNIQUE NOT NULL,
  full_name   TEXT NOT NULL,
  password    TEXT NOT NULL,                -- hashed
  role_id     INTEGER REFERENCES roles(id),
  status      TEXT DEFAULT 'active',        -- active / inactive
  created_at  TEXT DEFAULT (datetime('now'))
);

-- ── CHART OF ACCOUNTS ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS coa (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  type        TEXT NOT NULL,                -- Asset, Liability, Equity, Income, Expense
  parent_id   INTEGER REFERENCES coa(id),
  is_group    INTEGER DEFAULT 0,
  status      TEXT DEFAULT 'active',        -- active / pending / rejected
  current_step INTEGER DEFAULT 0,
  rule_id     INTEGER REFERENCES approval_rules(id),
  created_by  INTEGER REFERENCES users(id)
);

-- ── COST CENTERS ───────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS cost_centers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  parent_id   INTEGER REFERENCES cost_centers(id),
  budget      REAL DEFAULT 0,
  status      TEXT DEFAULT 'active',        -- active / pending / rejected
  current_step INTEGER DEFAULT 0,
  rule_id     INTEGER REFERENCES approval_rules(id),
  created_by  INTEGER REFERENCES users(id)
);

-- ── LEDGERS (sub-ledgers under COA) ───────────────────────────
CREATE TABLE IF NOT EXISTS ledgers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  coa_id      INTEGER REFERENCES coa(id),
  opening_balance REAL DEFAULT 0,
  balance_type TEXT DEFAULT 'Dr',          -- Dr / Cr
  party_type  TEXT DEFAULT 'none',         -- none / customer / supplier
  party_id    INTEGER,                     -- references customers.id or suppliers.id depending on party_type
  status      TEXT DEFAULT 'active',       -- active / pending / rejected
  current_step INTEGER DEFAULT 0,
  rule_id     INTEGER REFERENCES approval_rules(id),
  created_by  INTEGER REFERENCES users(id)
);

-- ── CUSTOMERS ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS customers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  phone       TEXT,
  email       TEXT,
  address     TEXT,
  credit_limit REAL DEFAULT 0,
  status      TEXT DEFAULT 'active',       -- active / pending / rejected
  current_step INTEGER DEFAULT 0,
  rule_id     INTEGER REFERENCES approval_rules(id),
  created_by  INTEGER REFERENCES users(id)
);

-- ── SUPPLIERS ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS suppliers (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  code        TEXT UNIQUE NOT NULL,
  name        TEXT NOT NULL,
  phone       TEXT,
  email       TEXT,
  address     TEXT,
  tin         TEXT,
  status      TEXT DEFAULT 'active',       -- active / pending / rejected
  current_step INTEGER DEFAULT 0,
  rule_id     INTEGER REFERENCES approval_rules(id),
  created_by  INTEGER REFERENCES users(id)
);

-- ── PROJECTS ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS projects (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  code             TEXT UNIQUE NOT NULL,
  name             TEXT NOT NULL,
  project_type     TEXT DEFAULT 'construction',
  location         TEXT,
  client_name      TEXT,
  start_date       TEXT,
  end_date         TEXT,
  status           TEXT DEFAULT 'ongoing',
  budget           REAL DEFAULT 0,
  total_units      INTEGER DEFAULT 0,
  cost_center_id   INTEGER REFERENCES cost_centers(id),
  description      TEXT,
  approval_status  TEXT DEFAULT 'active',
  current_step     INTEGER DEFAULT 0,
  rule_id          INTEGER REFERENCES approval_rules(id),
  created_by       INTEGER REFERENCES users(id)
);

-- ── PROJECT PHASES (Construction / Interior) ────────────────────
CREATE TABLE IF NOT EXISTS project_phases (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  phase_no       INTEGER NOT NULL DEFAULT 1,
  name           TEXT NOT NULL,
  description    TEXT,
  contractor     TEXT,
  contractor_contact TEXT,
  start_date     TEXT,
  end_date       TEXT,
  budget         REAL DEFAULT 0,
  actual_cost    REAL DEFAULT 0,
  status         TEXT DEFAULT 'pending',   -- pending / active / completed / on_hold
  created_at     TEXT DEFAULT (datetime('now'))
);

-- ── PROJECT UNITS (Real Estate) ────────────────────────────────
CREATE TABLE IF NOT EXISTS project_units (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floor_plan_id  INTEGER REFERENCES floor_plans(id),  -- which floor/block this unit belongs to
  unit_no        TEXT NOT NULL,
  floor_no       TEXT,
  unit_type      TEXT DEFAULT 'apartment',  -- apartment / shop / office / parking
  size_sqft      REAL DEFAULT 0,
  rate_per_sqft  REAL DEFAULT 0,           -- price per sqft (auto-calculates sale_price)
  sale_price     REAL DEFAULT 0,           -- total sale price = size_sqft × rate_per_sqft (overridable)
  booked_amount  REAL DEFAULT 0,
  status         TEXT DEFAULT 'available',  -- available / booked / sold / reserved / on_hold / expired
  buyer_id       INTEGER REFERENCES customers(id),
  booking_date   TEXT,
  booking_expiry TEXT,                      -- auto-set: booking_date + validity_days
  handover_date  TEXT,
  notes          TEXT,
  -- Visual grid position on floor plan overlay
  grid_row       INTEGER,                   -- row position on floor plan grid
  grid_col       INTEGER,                   -- col position on floor plan grid
  -- Locking (prevent double-booking race condition)
  locked_by      INTEGER REFERENCES users(id),   -- user who has it selected right now
  locked_at      TEXT,                           -- lock timestamp (expires after 5 min)
  -- Revenue Center (Cost Center) for income tracking
  cost_center_id INTEGER REFERENCES cost_centers(id),
  created_at     TEXT DEFAULT (datetime('now'))
);

-- ── MASTER DATA APPROVAL ACTIONS / HISTORY ────────────────────
CREATE TABLE IF NOT EXISTS master_approval_actions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  record_type   TEXT NOT NULL,              -- coa / ledger / cost_center / project / customer / supplier
  record_id     INTEGER NOT NULL,
  step_index    INTEGER NOT NULL,
  role_required TEXT NOT NULL,
  action        TEXT NOT NULL,              -- submit / approve / reject / return
  comment       TEXT,
  user_id       INTEGER REFERENCES users(id),
  acted_at      TEXT DEFAULT (datetime('now'))
);

-- ── APPROVAL WORKFLOW RULES (CONFIGURABLE) ────────────────────
-- Each rule defines a chain of approval steps for a voucher type
-- and an amount range. Steps are stored as JSON array of role_ids
-- in required order, e.g. ["Accountant","Finance Manager","CFO"]
CREATE TABLE IF NOT EXISTS approval_rules (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  voucher_type  TEXT NOT NULL,              -- JV, PV, RV, BV, CV, ALL
  min_amount    REAL DEFAULT 0,
  max_amount    REAL,                       -- NULL = no upper limit
  steps_json    TEXT NOT NULL,              -- JSON array: [{"role":"Accountant","label":"Check"}, ...]
  active        INTEGER DEFAULT 1,
  priority      INTEGER DEFAULT 0           -- higher priority rule wins if multiple match
);

-- ── VOUCHERS ───────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS vouchers (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_no    TEXT UNIQUE NOT NULL,
  voucher_type  TEXT NOT NULL,              -- JV, PV, RV, BV, CV
  voucher_date  TEXT NOT NULL,
  fiscal_year   TEXT,
  company       TEXT,
  branch        TEXT,
  cost_center_id INTEGER REFERENCES cost_centers(id),
  reference_no  TEXT,
  narration     TEXT,
  total_debit   REAL DEFAULT 0,
  total_credit  REAL DEFAULT 0,
  status        TEXT DEFAULT 'draft',       -- draft / pending / approved / rejected / posted / returned
  current_step  INTEGER DEFAULT 0,          -- index into approval chain (0 = not yet submitted)
  rule_id       INTEGER REFERENCES approval_rules(id),
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT DEFAULT (datetime('now')),
  updated_at    TEXT DEFAULT (datetime('now'))
);

-- ── VOUCHER LINES ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS voucher_lines (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_id    INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  line_no       INTEGER NOT NULL,
  ledger_id     INTEGER REFERENCES ledgers(id),
  sub_ledger    TEXT,
  cost_center_id INTEGER REFERENCES cost_centers(id),
  project_id    INTEGER REFERENCES projects(id),
  description   TEXT,
  debit         REAL DEFAULT 0,
  credit        REAL DEFAULT 0
);

-- ── APPROVAL ACTIONS / HISTORY ─────────────────────────────────
CREATE TABLE IF NOT EXISTS approval_actions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_id    INTEGER NOT NULL REFERENCES vouchers(id) ON DELETE CASCADE,
  step_index    INTEGER NOT NULL,           -- which step in the chain this action resolves
  role_required TEXT NOT NULL,
  action        TEXT NOT NULL,              -- submit / check / approve / reject / return / post
  comment       TEXT,
  user_id       INTEGER REFERENCES users(id),
  acted_at      TEXT DEFAULT (datetime('now'))
);

-- ── AUDIT LOG ──────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS audit_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  module      TEXT NOT NULL,
  record_type TEXT,
  record_id   TEXT,
  action      TEXT NOT NULL,
  details     TEXT,
  user_id     INTEGER REFERENCES users(id),
  created_at  TEXT DEFAULT (datetime('now'))
);

-- ── ATTACHMENTS ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS attachments (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_id  INTEGER REFERENCES vouchers(id) ON DELETE CASCADE,
  filename    TEXT NOT NULL,
  filepath    TEXT NOT NULL,
  uploaded_at TEXT DEFAULT (datetime('now'))
);

-- ── ENTITIES (Multi-Company / Legal Entities) ──────────────────
CREATE TABLE IF NOT EXISTS entities (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  code          TEXT UNIQUE NOT NULL,
  name          TEXT NOT NULL,
  type          TEXT DEFAULT 'subsidiary',  -- subsidiary / division / branch / associate
  address       TEXT DEFAULT '',
  tin           TEXT DEFAULT '',
  trade_license TEXT DEFAULT '',
  status        TEXT DEFAULT 'active',      -- active / inactive
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT DEFAULT (datetime('now'))
);

-- ── COMPANY SETTINGS (singleton row, id=1) ─────────────────────
CREATE TABLE IF NOT EXISTS company_settings (
  id                    INTEGER PRIMARY KEY CHECK (id = 1),
  company_name          TEXT NOT NULL DEFAULT 'PHI Group Holdings Ltd',
  address               TEXT DEFAULT '',
  phone                 TEXT DEFAULT '',
  email                 TEXT DEFAULT '',
  tin                   TEXT DEFAULT '',
  logo_path             TEXT DEFAULT '',
  currency_symbol       TEXT DEFAULT 'BDT',
  booking_validity_days INTEGER DEFAULT 3,   -- days before unconfirmed booking expires
  updated_at            TEXT DEFAULT (datetime('now'))
);

-- ── FLOOR PLANS (per Project, uploadable layout image) ─────────
-- Each floor/block of a project can have an uploaded image as
-- the visual background for the unit grid overlay.
CREATE TABLE IF NOT EXISTS floor_plans (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  floor_label  TEXT NOT NULL,               -- e.g. "Ground Floor", "Block A", "Floor 5"
  floor_order  INTEGER DEFAULT 0,           -- display sort order
  image_path   TEXT,                        -- uploaded floor plan image path
  grid_rows    INTEGER DEFAULT 10,          -- grid dimensions for unit overlay
  grid_cols    INTEGER DEFAULT 10,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT DEFAULT (datetime('now'))
);

-- ── BOOKINGS (booking history & audit trail) ───────────────────
-- Every booking event is recorded here for full audit trail.
-- The canonical status lives on project_units.status but all
-- transitions (book → expire → unlock → sold) are logged here.
CREATE TABLE IF NOT EXISTS bookings (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  unit_id        INTEGER NOT NULL REFERENCES project_units(id) ON DELETE CASCADE,
  project_id     INTEGER NOT NULL REFERENCES projects(id),
  customer_id    INTEGER NOT NULL REFERENCES customers(id),
  booked_by      INTEGER REFERENCES users(id),  -- Sales Officer
  booking_date   TEXT NOT NULL DEFAULT (datetime('now')),
  expiry_date    TEXT,                           -- booking_date + validity_days
  booking_amount REAL DEFAULT 0,                 -- initial booking money
  status         TEXT DEFAULT 'pending',         -- pending / confirmed / expired / cancelled / sold
  unlocked_by    INTEGER REFERENCES users(id),   -- Super Admin who unlocked if expired
  unlocked_at    TEXT,
  notes          TEXT,
  voucher_id     INTEGER REFERENCES vouchers(id),-- linked RV when payment collected
  created_at     TEXT DEFAULT (datetime('now'))
);

-- ── COLLECTIONS (payment collection → RV auto-generator) ───────
CREATE TABLE IF NOT EXISTS collections (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id      INTEGER NOT NULL REFERENCES bookings(id),
  unit_id         INTEGER NOT NULL REFERENCES project_units(id),
  project_id      INTEGER NOT NULL REFERENCES projects(id),
  customer_id     INTEGER NOT NULL REFERENCES customers(id),
  amount          REAL NOT NULL,
  payment_mode    TEXT NOT NULL,            -- cash / cheque / bank_transfer
  bank_ledger_id  INTEGER REFERENCES ledgers(id),  -- which Bank/Cash ledger to debit
  reference_no    TEXT,                    -- cheque no. / transfer ref
  collection_date TEXT NOT NULL DEFAULT (datetime('now')),
  narration       TEXT,
  voucher_id      INTEGER REFERENCES vouchers(id),  -- auto-generated Draft RV
  collected_by    INTEGER REFERENCES users(id),
  created_at      TEXT DEFAULT (datetime('now'))
);
