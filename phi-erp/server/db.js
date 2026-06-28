'use strict';
const { DatabaseSync } = require('node:sqlite');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

// Use PHI_DATA_DIR env var when running inside packaged Electron app
// (points to writable resources/data folder outside the asar archive)
// Fallback to project/data/ for normal browser/dev mode
const DATA_DIR = process.env.PHI_DATA_DIR
  ? process.env.PHI_DATA_DIR
  : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'phi-erp.db');
const isNew = !fs.existsSync(DB_PATH);

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA journal_mode = WAL;');

// ── Run schema ──
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
db.exec(schema);

// ── Migrations for existing databases (idempotent) ──
function columnExists(table, column) {
  try {
    const cols = db.prepare(`PRAGMA table_info("${table}")`).all();
    return cols.some(c => c.name === column);
  } catch(e) { return false; }
}
function tableExists(table) {
  return !!db.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`).get(table);
}

// Ledgers
if (!columnExists('ledgers', 'party_type'))   db.exec(`ALTER TABLE ledgers ADD COLUMN party_type TEXT DEFAULT 'none'`);
if (!columnExists('ledgers', 'party_id'))     db.exec(`ALTER TABLE ledgers ADD COLUMN party_id INTEGER`);
if (!columnExists('ledgers', 'current_step')) db.exec(`ALTER TABLE ledgers ADD COLUMN current_step INTEGER DEFAULT 0`);
if (!columnExists('ledgers', 'rule_id'))      db.exec(`ALTER TABLE ledgers ADD COLUMN rule_id INTEGER`);
if (!columnExists('ledgers', 'created_by'))   db.exec(`ALTER TABLE ledgers ADD COLUMN created_by INTEGER`);

// COA
if (!columnExists('coa', 'current_step')) db.exec(`ALTER TABLE coa ADD COLUMN current_step INTEGER DEFAULT 0`);
if (!columnExists('coa', 'rule_id'))      db.exec(`ALTER TABLE coa ADD COLUMN rule_id INTEGER`);
if (!columnExists('coa', 'created_by'))   db.exec(`ALTER TABLE coa ADD COLUMN created_by INTEGER`);

// Cost Centers
if (!columnExists('cost_centers', 'current_step')) db.exec(`ALTER TABLE cost_centers ADD COLUMN current_step INTEGER DEFAULT 0`);
if (!columnExists('cost_centers', 'rule_id'))      db.exec(`ALTER TABLE cost_centers ADD COLUMN rule_id INTEGER`);
if (!columnExists('cost_centers', 'created_by'))   db.exec(`ALTER TABLE cost_centers ADD COLUMN created_by INTEGER`);

// Customers
if (!columnExists('customers', 'current_step')) db.exec(`ALTER TABLE customers ADD COLUMN current_step INTEGER DEFAULT 0`);
if (!columnExists('customers', 'rule_id'))      db.exec(`ALTER TABLE customers ADD COLUMN rule_id INTEGER`);
if (!columnExists('customers', 'created_by'))   db.exec(`ALTER TABLE customers ADD COLUMN created_by INTEGER`);

// Suppliers
if (!columnExists('suppliers', 'current_step')) db.exec(`ALTER TABLE suppliers ADD COLUMN current_step INTEGER DEFAULT 0`);
if (!columnExists('suppliers', 'rule_id'))      db.exec(`ALTER TABLE suppliers ADD COLUMN rule_id INTEGER`);
if (!columnExists('suppliers', 'created_by'))   db.exec(`ALTER TABLE suppliers ADD COLUMN created_by INTEGER`);

// Projects
if (!columnExists('projects', 'approval_status')) db.exec(`ALTER TABLE projects ADD COLUMN approval_status TEXT DEFAULT 'active'`);
if (!columnExists('projects', 'current_step'))    db.exec(`ALTER TABLE projects ADD COLUMN current_step INTEGER DEFAULT 0`);
if (!columnExists('projects', 'rule_id'))         db.exec(`ALTER TABLE projects ADD COLUMN rule_id INTEGER`);
if (!columnExists('projects', 'created_by'))      db.exec(`ALTER TABLE projects ADD COLUMN created_by INTEGER`);
if (!columnExists('projects', 'project_type'))    db.exec(`ALTER TABLE projects ADD COLUMN project_type TEXT DEFAULT 'construction'`);
if (!columnExists('projects', 'client_name'))     db.exec(`ALTER TABLE projects ADD COLUMN client_name TEXT`);
if (!columnExists('projects', 'start_date'))      db.exec(`ALTER TABLE projects ADD COLUMN start_date TEXT`);
if (!columnExists('projects', 'end_date'))        db.exec(`ALTER TABLE projects ADD COLUMN end_date TEXT`);
if (!columnExists('projects', 'cost_center_id'))  db.exec(`ALTER TABLE projects ADD COLUMN cost_center_id INTEGER REFERENCES cost_centers(id)`);
if (!columnExists('projects', 'description'))     db.exec(`ALTER TABLE projects ADD COLUMN description TEXT`);
if (!tableExists('project_phases')) {
  db.exec(`CREATE TABLE project_phases (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id  INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    phase_no    INTEGER NOT NULL DEFAULT 1,
    name        TEXT NOT NULL,
    description TEXT,
    contractor  TEXT,
    start_date  TEXT,
    end_date    TEXT,
    budget      REAL DEFAULT 0,
    status      TEXT DEFAULT 'pending',
    created_at  TEXT DEFAULT (datetime('now'))
  )`);
}

// Master approval actions table
if (!tableExists('master_approval_actions')) {
  db.exec(`CREATE TABLE master_approval_actions (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    record_type   TEXT NOT NULL,
    record_id     INTEGER NOT NULL,
    step_index    INTEGER NOT NULL,
    role_required TEXT NOT NULL,
    action        TEXT NOT NULL,
    comment       TEXT,
    user_id       INTEGER REFERENCES users(id),
    acted_at      TEXT DEFAULT (datetime('now'))
  )`);
}

// Project units table (Real Estate)
if (!tableExists('project_units')) {
  db.exec(`CREATE TABLE project_units (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id     INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    floor_plan_id  INTEGER REFERENCES floor_plans(id),
    unit_no        TEXT NOT NULL,
    floor_no       TEXT,
    unit_type      TEXT DEFAULT 'apartment',
    size_sqft      REAL DEFAULT 0,
    sale_price     REAL DEFAULT 0,
    booked_amount  REAL DEFAULT 0,
    status         TEXT DEFAULT 'available',
    buyer_id       INTEGER REFERENCES customers(id),
    booking_date   TEXT,
    booking_expiry TEXT,
    handover_date  TEXT,
    notes          TEXT,
    grid_row       INTEGER,
    grid_col       INTEGER,
    locked_by      INTEGER REFERENCES users(id),
    locked_at      TEXT,
    cost_center_id INTEGER REFERENCES cost_centers(id),
    created_at     TEXT DEFAULT (datetime('now'))
  )`);
}

// ── PHASE 1 MIGRATIONS: new columns on existing tables ──────────

// company_settings → booking_validity_days
if (!columnExists('company_settings', 'booking_validity_days'))
  db.exec(`ALTER TABLE company_settings ADD COLUMN booking_validity_days INTEGER DEFAULT 3`);

// project_units → new columns
const puCols = db.prepare("PRAGMA table_info(project_units)").all().map(c => c.name);
if (!puCols.includes('floor_plan_id'))  db.exec(`ALTER TABLE project_units ADD COLUMN floor_plan_id INTEGER REFERENCES floor_plans(id)`);
if (!puCols.includes('booking_expiry')) db.exec(`ALTER TABLE project_units ADD COLUMN booking_expiry TEXT`);
if (!puCols.includes('grid_row'))       db.exec(`ALTER TABLE project_units ADD COLUMN grid_row INTEGER`);
if (!puCols.includes('grid_col'))       db.exec(`ALTER TABLE project_units ADD COLUMN grid_col INTEGER`);
if (!puCols.includes('locked_by'))      db.exec(`ALTER TABLE project_units ADD COLUMN locked_by INTEGER REFERENCES users(id)`);
if (!puCols.includes('locked_at'))      db.exec(`ALTER TABLE project_units ADD COLUMN locked_at TEXT`);
if (!puCols.includes('cost_center_id')) db.exec(`ALTER TABLE project_units ADD COLUMN cost_center_id INTEGER REFERENCES cost_centers(id)`);
if (!puCols.includes('rate_per_sqft'))  db.exec(`ALTER TABLE project_units ADD COLUMN rate_per_sqft REAL DEFAULT 0`);

// ── PHASE 1 NEW TABLES ───────────────────────────────────────────

// floor_plans table
if (!tableExists('floor_plans')) {
  db.exec(`CREATE TABLE floor_plans (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id   INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    floor_label  TEXT NOT NULL,
    floor_order  INTEGER DEFAULT 0,
    image_path   TEXT,
    grid_rows    INTEGER DEFAULT 10,
    grid_cols    INTEGER DEFAULT 10,
    created_by   INTEGER REFERENCES users(id),
    created_at   TEXT DEFAULT (datetime('now'))
  )`);
}

// bookings table (booking history / audit trail)
if (!tableExists('bookings')) {
  db.exec(`CREATE TABLE bookings (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    unit_id        INTEGER NOT NULL REFERENCES project_units(id) ON DELETE CASCADE,
    project_id     INTEGER NOT NULL REFERENCES projects(id),
    customer_id    INTEGER NOT NULL REFERENCES customers(id),
    booked_by      INTEGER REFERENCES users(id),
    booking_date   TEXT NOT NULL DEFAULT (datetime('now')),
    expiry_date    TEXT,
    booking_amount REAL DEFAULT 0,
    status         TEXT DEFAULT 'pending',
    unlocked_by    INTEGER REFERENCES users(id),
    unlocked_at    TEXT,
    notes          TEXT,
    voucher_id     INTEGER REFERENCES vouchers(id),
    created_at     TEXT DEFAULT (datetime('now'))
  )`);
}

// collections table (payment → draft RV generator)
if (!tableExists('collections')) {
  db.exec(`CREATE TABLE collections (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id      INTEGER NOT NULL REFERENCES bookings(id),
    unit_id         INTEGER NOT NULL REFERENCES project_units(id),
    project_id      INTEGER NOT NULL REFERENCES projects(id),
    customer_id     INTEGER NOT NULL REFERENCES customers(id),
    amount          REAL NOT NULL,
    payment_mode    TEXT NOT NULL,
    bank_ledger_id  INTEGER REFERENCES ledgers(id),
    reference_no    TEXT,
    collection_date TEXT NOT NULL DEFAULT (datetime('now')),
    narration       TEXT,
    voucher_id      INTEGER REFERENCES vouchers(id),
    collected_by    INTEGER REFERENCES users(id),
    created_at      TEXT DEFAULT (datetime('now'))
  )`);
}
// Add new columns to project_phases if missing
const ppCols = db.prepare("PRAGMA table_info(project_phases)").all().map(c => c.name);
if (!ppCols.includes('contractor_contact')) db.exec("ALTER TABLE project_phases ADD COLUMN contractor_contact TEXT");
if (!ppCols.includes('actual_cost'))        db.exec("ALTER TABLE project_phases ADD COLUMN actual_cost REAL DEFAULT 0");
if (!ppCols.includes('cost_center_id'))     db.exec("ALTER TABLE project_phases ADD COLUMN cost_center_id INTEGER REFERENCES cost_centers(id)");
// Add new columns to projects if missing
const prCols = db.prepare("PRAGMA table_info(projects)").all().map(c => c.name);
if (!prCols.includes('project_type')) db.exec("ALTER TABLE projects ADD COLUMN project_type TEXT DEFAULT 'construction'");
if (!prCols.includes('client_name'))  db.exec("ALTER TABLE projects ADD COLUMN client_name TEXT");
if (!prCols.includes('start_date'))   db.exec("ALTER TABLE projects ADD COLUMN start_date TEXT");
if (!prCols.includes('end_date'))     db.exec("ALTER TABLE projects ADD COLUMN end_date TEXT");
if (!prCols.includes('description'))  db.exec("ALTER TABLE projects ADD COLUMN description TEXT");

// Entities table (Multi-Company)
if (!tableExists('entities')) {
  db.exec(`CREATE TABLE entities (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    code          TEXT UNIQUE NOT NULL,
    name          TEXT NOT NULL,
    type          TEXT DEFAULT 'subsidiary',
    address       TEXT DEFAULT '',
    tin           TEXT DEFAULT '',
    trade_license TEXT DEFAULT '',
    status        TEXT DEFAULT 'active',
    created_by    INTEGER REFERENCES users(id),
    created_at    TEXT DEFAULT (datetime('now'))
  )`);
  // Seed a default entity from company settings
  const cs = db.prepare('SELECT company_name FROM company_settings WHERE id=1').get();
  const defaultName = cs?.company_name || 'PHI Group Holdings Ltd';
  db.prepare(`INSERT OR IGNORE INTO entities (id, code, name, type, status)
    VALUES (1, 'ENT-001', ?, 'subsidiary', 'active')`).run(defaultName);
}
// Add entity_id to vouchers if missing
const vCols = db.prepare("PRAGMA table_info(vouchers)").all().map(c => c.name);
if (!vCols.includes('entity_id')) {
  db.exec("ALTER TABLE vouchers ADD COLUMN entity_id INTEGER REFERENCES entities(id)");
}

// Company settings table (singleton)
if (!tableExists('company_settings')) {
  db.exec(`CREATE TABLE company_settings (
    id                    INTEGER PRIMARY KEY CHECK (id = 1),
    company_name          TEXT NOT NULL DEFAULT 'PHI Group Holdings Ltd',
    address               TEXT DEFAULT '',
    phone                 TEXT DEFAULT '',
    email                 TEXT DEFAULT '',
    tin                   TEXT DEFAULT '',
    logo_path             TEXT DEFAULT '',
    currency_symbol       TEXT DEFAULT 'BDT',
    booking_validity_days INTEGER DEFAULT 3,
    updated_at            TEXT DEFAULT (datetime('now'))
  )`);
}
if (!db.prepare('SELECT 1 FROM company_settings WHERE id = 1').get()) {
  db.prepare(`INSERT INTO company_settings (id, company_name, address, phone, email, tin, logo_path, currency_symbol, booking_validity_days)
    VALUES (1, 'PHI Group Holdings Ltd', '', '', '', '', '', 'BDT', 3)`).run();
}

function hash(pw) {
  return crypto.createHash('sha256').update(pw).digest('hex');
}

function seed() {
  const roleCount = db.prepare('SELECT COUNT(*) AS c FROM roles').get().c;
  if (roleCount > 0) return; // already seeded

  console.log('[DB] Seeding initial data...');

  // ── Roles (level = approval authority strength) ──
  const insRole = db.prepare('INSERT INTO roles (name, description, level) VALUES (?,?,?)');
  insRole.run('Super Admin', 'Full system access', 100);
  insRole.run('CFO', 'Chief Financial Officer — final approval authority', 90);
  insRole.run('Finance Manager', 'Approves mid-level transactions', 60);
  insRole.run('Accountant', 'Creates & checks vouchers', 30);
  insRole.run('Sales Manager', 'Booking & invoice management', 20);
  insRole.run('Viewer', 'Read-only access', 0);

  // ── Users ──
  const insUser = db.prepare('INSERT INTO users (username, full_name, password, role_id, status) VALUES (?,?,?,?,?)');
  insUser.run('admin',  'Arif Khan',     hash('admin123'),  2, 'active'); // CFO
  insUser.run('super',  'Sumon Rahman',  hash('super123'),  1, 'active'); // Super Admin
  insUser.run('fmgr',   'Karim Hossain', hash('fmgr123'),   3, 'active'); // Finance Manager
  insUser.run('acct',   'Nasrin Begum',  hash('acct123'),   4, 'active'); // Accountant
  insUser.run('sales',  'Rahim Ali',     hash('sales123'),  5, 'active'); // Sales Manager
  insUser.run('viewer', 'Test User',     hash('view123'),   6, 'active'); // Viewer

  // ── Chart of Accounts ──
  const insCoa = db.prepare('INSERT INTO coa (code, name, type, parent_id, is_group) VALUES (?,?,?,?,?)');
  const coa = (code, name, type, parent = null, group = 0) => insCoa.run(code, name, type, parent, group).lastInsertRowid;

  const assets = coa('1000', 'Assets', 'Asset', null, 1);
  const curAssets = coa('1100', 'Current Assets', 'Asset', assets, 1);
  coa('1101', 'Cash in Hand', 'Asset', curAssets);
  coa('1102', 'Bank — BRAC', 'Asset', curAssets);
  coa('1103', 'Bank — DBBL', 'Asset', curAssets);
  coa('1110', 'Accounts Receivable', 'Asset', curAssets);
  const fixedAssets = coa('1200', 'Fixed Assets', 'Asset', assets, 1);
  coa('1201', 'Land & Buildings', 'Asset', fixedAssets);
  coa('1202', 'Vehicles', 'Asset', fixedAssets);
  coa('1203', 'Office Equipment', 'Asset', fixedAssets);

  const liab = coa('2000', 'Liabilities', 'Liability', null, 1);
  const curLiab = coa('2100', 'Current Liabilities', 'Liability', liab, 1);
  coa('2101', 'Accounts Payable / Supplier Payable', 'Liability', curLiab);
  coa('2102', 'VAT Payable', 'Liability', curLiab);
  coa('2103', 'TDS Payable', 'Liability', curLiab);

  const equity = coa('3000', 'Equity', 'Equity', null, 1);
  coa('3001', 'Owner Capital', 'Equity', equity);
  coa('3002', 'Retained Earnings', 'Equity', equity);

  const income = coa('4000', 'Income', 'Income', null, 1);
  coa('4001', 'Sales Revenue', 'Income', income);
  coa('4002', 'Construction Revenue', 'Income', income);
  coa('4003', 'Other Income', 'Income', income);

  const expense = coa('5000', 'Expenses', 'Expense', null, 1);
  coa('5001', 'Salary Expense', 'Expense', expense);
  coa('5002', 'Depreciation Expense', 'Expense', expense);
  coa('5003', 'Construction Materials', 'Expense', expense);
  coa('5004', 'Operating Expense', 'Expense', expense);
  coa('5005', 'Utility Expense', 'Expense', expense);

  // ── Cost Centers ──
  const insCC = db.prepare('INSERT INTO cost_centers (code, name, parent_id, budget) VALUES (?,?,?,?)');
  insCC.run('CC-001', 'Real Estate Division', null, 50000000);
  insCC.run('CC-002', 'Construction Division', null, 80000000);
  insCC.run('CC-003', 'Interior Division', null, 20000000);
  insCC.run('CC-004', 'Admin & Finance', null, 15000000);
  insCC.run('CC-006', 'Green Valley Site', null, 42000000);
  insCC.run('CC-007', 'Uttara Heights Site', null, 65000000);

  // ── Ledgers (linked to COA) ──
  const insLedger = db.prepare('INSERT INTO ledgers (code, name, coa_id, opening_balance, balance_type) VALUES (?,?,?,?,?)');
  const coaIdByCode = (code) => db.prepare('SELECT id FROM coa WHERE code = ?').get(code).id;
  insLedger.run('LG-1001', 'Cash in Hand', coaIdByCode('1101'), 500000, 'Dr');
  insLedger.run('LG-1002', 'Bank — BRAC', coaIdByCode('1102'), 12000000, 'Dr');
  insLedger.run('LG-1003', 'Bank — DBBL', coaIdByCode('1103'), 8000000, 'Dr');
  insLedger.run('LG-1004', 'Accounts Receivable', coaIdByCode('1110'), 47000000, 'Dr');
  insLedger.run('LG-2001', 'Supplier Payable', coaIdByCode('2101'), 21000000, 'Cr');
  insLedger.run('LG-4001', 'Sales Revenue', coaIdByCode('4001'), 0, 'Cr');
  insLedger.run('LG-4002', 'Construction Revenue', coaIdByCode('4002'), 0, 'Cr');
  insLedger.run('LG-5001', 'Salary Expense', coaIdByCode('5001'), 0, 'Dr');
  insLedger.run('LG-5002', 'Depreciation Expense', coaIdByCode('5002'), 0, 'Dr');
  insLedger.run('LG-5003', 'Construction Materials', coaIdByCode('5003'), 0, 'Dr');
  insLedger.run('LG-5004', 'Operating Expense', coaIdByCode('5004'), 0, 'Dr');

  // ── Customers ──
  const insCust = db.prepare('INSERT INTO customers (code, name, phone, email, credit_limit) VALUES (?,?,?,?,?)');
  const custIds = {};
  custIds['CUST-0001'] = insCust.run('CUST-0001', 'Karim Hossain', '01711-000001', 'karim@example.com', 2000000).lastInsertRowid;
  custIds['CUST-0002'] = insCust.run('CUST-0002', 'Mrs. Fatema', '01711-000002', 'fatema@example.com', 5000000).lastInsertRowid;
  custIds['CUST-0003'] = insCust.run('CUST-0003', 'Bashir Ahmed', '01711-000003', 'bashir@example.com', 1000000).lastInsertRowid;

  // ── Suppliers ──
  const insSupp = db.prepare('INSERT INTO suppliers (code, name, phone, tin) VALUES (?,?,?,?)');
  const suppIds = {};
  suppIds['SUPP-0001'] = insSupp.run('SUPP-0001', 'Cement World Ltd', '02-9000001', 'TIN-100001').lastInsertRowid;
  suppIds['SUPP-0002'] = insSupp.run('SUPP-0002', 'Atlas Construction', '02-9000002', 'TIN-100002').lastInsertRowid;
  suppIds['SUPP-0003'] = insSupp.run('SUPP-0003', 'DESCO Power', '02-9000003', 'TIN-100003').lastInsertRowid;

  // ── Auto-create AR/AP sub-ledgers for each seeded customer/supplier ──
  const insSubLedger = db.prepare(`
    INSERT INTO ledgers (code, name, coa_id, opening_balance, balance_type, party_type, party_id)
    VALUES (?,?,?,?,?,?,?)
  `);
  const arCoaId = coaIdByCode('1110');
  const apCoaId = coaIdByCode('2101');
  let subLedgerSeq = 1;
  for (const [code, id] of Object.entries(custIds)) {
    const cust = db.prepare('SELECT name FROM customers WHERE id = ?').get(id);
    insSubLedger.run(`AR-${String(subLedgerSeq++).padStart(4, '0')}`, `AR — ${cust.name}`, arCoaId, 0, 'Dr', 'customer', id);
  }
  for (const [code, id] of Object.entries(suppIds)) {
    const supp = db.prepare('SELECT name FROM suppliers WHERE id = ?').get(id);
    insSubLedger.run(`AP-${String(subLedgerSeq++).padStart(4, '0')}`, `AP — ${supp.name}`, apCoaId, 0, 'Cr', 'supplier', id);
  }

  // ── Projects ──
  const insProj = db.prepare('INSERT INTO projects (code, name, location, status, budget, total_units) VALUES (?,?,?,?,?,?)');
  insProj.run('GVR-001', 'Green Valley Residences', 'Bashundhara', 'ongoing', 420000000, 120);
  insProj.run('UHT-001', 'Uttara Heights A', 'Uttara Sector 7', 'construction', 650000000, 180);
  insProj.run('MGC-001', 'Mirpur Garden City', 'Mirpur DOHS', 'ongoing', 280000000, 200);

  // ── Approval Rules (configurable per voucher type / amount) ──
  const insRule = db.prepare('INSERT INTO approval_rules (name, voucher_type, min_amount, max_amount, steps_json, priority) VALUES (?,?,?,?,?,?)');
  // Voucher rules
  insRule.run('Standard small txns', 'ALL', 0, 100000,
    JSON.stringify([{ role: 'Accountant', label: 'Check' }, { role: 'Finance Manager', label: 'Approve' }]), 1);
  insRule.run('Medium txns', 'ALL', 100000.01, 1000000,
    JSON.stringify([{ role: 'Accountant', label: 'Check' }, { role: 'Finance Manager', label: 'Approve L1' }, { role: 'CFO', label: 'Approve L2' }]), 2);
  insRule.run('High value txns', 'ALL', 1000000.01, null,
    JSON.stringify([{ role: 'Accountant', label: 'Check' }, { role: 'Finance Manager', label: 'Approve L1' }, { role: 'CFO', label: 'Approve L2' }, { role: 'Super Admin', label: 'Final Sign-off' }]), 3);
  // Master data rules (amount=0 since master data has no amount)
  insRule.run('Master Data — Standard', 'MASTER_ALL', 0, null,
    JSON.stringify([{ role: 'Finance Manager', label: 'Approve' }]), 1);
  insRule.run('Master Data — COA/Ledger', 'MASTER_LEDGER', 0, null,
    JSON.stringify([{ role: 'Finance Manager', label: 'Review' }, { role: 'CFO', label: 'Approve' }]), 2);
  insRule.run('Master Data — COA', 'MASTER_COA', 0, null,
    JSON.stringify([{ role: 'Finance Manager', label: 'Review' }, { role: 'CFO', label: 'Approve' }]), 2);

  console.log('[DB] Seed complete.');
}

seed();

/**
 * Auto-create an AR (for customers) or AP (for suppliers) sub-ledger
 * linked to a party. Used when a new customer/supplier is created via API.
 */
function createSubLedgerForParty(partyType, partyId, code, name) {
  const coaCode = partyType === 'customer' ? '1110' : '2101';
  const coaRow = db.prepare('SELECT id FROM coa WHERE code = ?').get(coaCode);
  const balanceType = partyType === 'customer' ? 'Dr' : 'Cr';
  const prefix = partyType === 'customer' ? 'AR' : 'AP';
  const ledgerCode = `${prefix}-${code.replace(/[^0-9]/g, '').padStart(4, '0') || String(partyId).padStart(4, '0')}`;
  const ledgerName = `${prefix} — ${name}`;
  try {
    const r = db.prepare(`
      INSERT INTO ledgers (code, name, coa_id, opening_balance, balance_type, party_type, party_id)
      VALUES (?,?,?,?,?,?,?)
    `).run(ledgerCode, ledgerName, coaRow ? coaRow.id : null, 0, balanceType, partyType, partyId);
    return r.lastInsertRowid;
  } catch (e) {
    // code collision (rare) - retry with party id suffix
    const r = db.prepare(`
      INSERT INTO ledgers (code, name, coa_id, opening_balance, balance_type, party_type, party_id)
      VALUES (?,?,?,?,?,?,?)
    `).run(`${prefix}-P${partyId}`, ledgerName, coaRow ? coaRow.id : null, 0, balanceType, partyType, partyId);
    return r.lastInsertRowid;
  }
}

module.exports = { db, hash, isNew, createSubLedgerForParty };
