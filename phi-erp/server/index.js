'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { db, hash, createSubLedgerForParty } = require('./db');
const workflow = require('./workflow');
const masterWF = require('./master-workflow');
const reports  = require('./reports');

const PORT = process.env.PORT || 4173;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

// ── Simple in-memory session store ──
const sessions = new Map(); // token -> userId

function getCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  header.split(';').forEach(part => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  });
  return out;
}

function getCurrentUser(req) {
  const cookies = getCookies(req);
  const token = cookies.phi_session;
  if (!token || !sessions.has(token)) return null;
  const userId = sessions.get(token);
  return db.prepare(`
    SELECT u.id, u.username, u.full_name, u.status, r.id AS role_id, r.name AS role_name, r.level AS role_level
    FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?
  `).get(userId);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

function serveStatic(req, res, pathname) {
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end('Forbidden'); return; }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) filePath = path.join(PUBLIC_DIR, 'index.html');
    const ext = path.extname(filePath).toLowerCase();
    fs.readFile(filePath, (err2, data) => {
      if (err2) { res.writeHead(404); res.end('Not found'); return; }
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(data);
    });
  });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { resolve({}); }
    });
    req.on('error', reject);
  });
}

// ════════════════════════════════════════════════════════════
function requireAuth(req, res) {
  const user = getCurrentUser(req);
  if (!user) { sendJson(res, 401, { error: 'Not authenticated' }); return null; }
  return user;
}

function nextVoucherNo(type) {
  const year = new Date().getFullYear();
  const prefix = `${type}-${year}-`;
  const row = db.prepare(`SELECT voucher_no FROM vouchers WHERE voucher_no LIKE ? ORDER BY id DESC LIMIT 1`).get(prefix + '%');
  let next = 1;
  if (row) next = parseInt(row.voucher_no.split('-').pop(), 10) + 1;
  return prefix + String(next).padStart(4, '0');
}

const routes = [];
function route(method, pattern, handler) {
  const paramNames = [];
  const regexStr = '^' + pattern.replace(/:[^/]+/g, (m) => { paramNames.push(m.slice(1)); return '([^/]+)'; }) + '$';
  routes.push({ method, regex: new RegExp(regexStr), paramNames, handler });
}

// ── AUTH ──
route('POST', '/api/login', async (req, res, params, query, body) => {
  const { username, password } = body;
  const u = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!u || u.password !== hash(password) || u.status !== 'active') {
    return sendJson(res, 401, { error: 'Invalid username or password' });
  }
  const token = crypto.randomBytes(24).toString('hex');
  sessions.set(token, u.id);
  res.setHeader('Set-Cookie', `phi_session=${token}; HttpOnly; Path=/; SameSite=Lax`);
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(u.role_id);
  workflow.logAudit('Auth', 'user', u.username, 'login', `${u.full_name} logged in`, u.id);
  sendJson(res, 200, { id: u.id, username: u.username, full_name: u.full_name, status: u.status, role_id: role.id, role_name: role.name, role_level: role.level });
});

route('POST', '/api/logout', async (req, res) => {
  const cookies = getCookies(req);
  if (cookies.phi_session) sessions.delete(cookies.phi_session);
  res.setHeader('Set-Cookie', `phi_session=; HttpOnly; Path=/; Max-Age=0`);
  sendJson(res, 200, { ok: true });
});

route('GET', '/api/me', async (req, res) => {
  const user = getCurrentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Not authenticated' });
  sendJson(res, 200, user);
});

// ── MASTER DATA ──
route('GET', '/api/coa', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  sendJson(res, 200, db.prepare('SELECT * FROM coa ORDER BY code').all());
});
route('POST', '/api/coa', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 100) return sendJson(res, 403, { error: 'Only Super Admin can create Chart of Accounts entries' });
  const { code, name, type, parent_id, is_group } = body;
  const r = db.prepare('INSERT INTO coa (code, name, type, parent_id, is_group, status, created_by) VALUES (?,?,?,?,?,\'pending\',?)')
    .run(code, name, type, parent_id || null, is_group ? 1 : 0, user.id);
  const id = Number(r.lastInsertRowid);
  masterWF.submitMasterRecord('coa', id, user.id, `${code} — ${name}`);
  workflow.logAudit('COA', 'coa', code, 'create', `Created COA account ${code} — ${name} (pending approval)`, user.id);
  sendJson(res, 200, { id });
});
route('PUT', '/api/coa/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 100) return sendJson(res, 403, { error: 'Only Super Admin can edit Chart of Accounts entries' });
  const { code, name, type, parent_id, is_group, status } = body;
  const existing = db.prepare('SELECT * FROM coa WHERE id = ?').get(p.id);
  if (!existing) return sendJson(res, 404, { error: 'COA account not found' });
  db.prepare(`UPDATE coa SET
    code = COALESCE(?, code), name = COALESCE(?, name), type = COALESCE(?, type),
    parent_id = ?, is_group = COALESCE(?, is_group), status = COALESCE(?, status)
    WHERE id = ?`).run(code ?? null, name ?? null, type ?? null, parent_id !== undefined ? (parent_id || null) : existing.parent_id,
    is_group !== undefined ? (is_group ? 1 : 0) : null, status ?? null, p.id);
  workflow.logAudit('COA', 'coa', existing.code, 'update', `Updated COA account #${p.id} — ${name || existing.name} by Super Admin`, user.id);
  sendJson(res, 200, { ok: true });
});
route('POST', '/api/coa/:id/action', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { action, comment } = body;
  try { sendJson(res, 200, masterWF.actOnMasterRecord('coa', p.id, user.id, action, comment)); }
  catch (e) { sendJson(res, 400, { error: e.message }); }
});

route('GET', '/api/cost-centers', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  const all = db.prepare(`
    SELECT cc.*, p.code AS parent_code, p.name AS parent_name
    FROM cost_centers cc LEFT JOIN cost_centers p ON p.id = cc.parent_id
    ORDER BY cc.code
  `).all();
  // Compute level by walking parent chain
  const byId = {};
  all.forEach(c => { byId[c.id] = c; });
  all.forEach(c => {
    let level = 1, cur = c, visited = new Set([c.id]);
    while (cur.parent_id && byId[cur.parent_id] && !visited.has(cur.parent_id)) {
      level++; visited.add(cur.parent_id); cur = byId[cur.parent_id];
    }
    c.level = level;
  });
  sendJson(res, 200, all);
});
route('POST', '/api/cost-centers', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { code, name, parent_id, budget } = body;
  if (!code || !name) return sendJson(res, 400, { error: 'Code and name are required' });
  if (db.prepare('SELECT 1 FROM cost_centers WHERE code = ?').get(code))
    return sendJson(res, 400, { error: `Cost center code "${code}" already exists` });
  if (parent_id && !db.prepare('SELECT 1 FROM cost_centers WHERE id = ?').get(parent_id))
    return sendJson(res, 400, { error: 'Parent cost center not found' });
  const r = db.prepare('INSERT INTO cost_centers (code, name, parent_id, budget, status, created_by) VALUES (?,?,?,?,\'pending\',?)')
    .run(code, name, parent_id || null, budget || 0, user.id);
  const id = Number(r.lastInsertRowid);
  // Auto-approve if no approval rule configured
  const rule = db.prepare(`SELECT * FROM approval_rules WHERE (voucher_type='ALL' OR voucher_type='cost_center') AND active=1 LIMIT 1`).get();
  if (!rule) {
    db.prepare("UPDATE cost_centers SET status='active' WHERE id=?").run(id);
  } else {
    masterWF.submitMasterRecord('cost_center', id, user.id, `${code} — ${name}`);
  }
  workflow.logAudit('CostCenter', 'cost_center', code, 'create', `Created cost center ${code} — ${name}`, user.id);
  sendJson(res, 200, { id });
});
route('PUT', '/api/cost-centers/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO or Super Admin can edit Cost Centers' });
  const existing = db.prepare('SELECT * FROM cost_centers WHERE id = ?').get(p.id);
  if (!existing) return sendJson(res, 404, { error: 'Cost center not found' });
  const { code, name, budget, status, parent_id } = body;
  if (parent_id && Number(parent_id) === Number(p.id))
    return sendJson(res, 400, { error: 'A cost center cannot be its own parent' });
  db.prepare(`UPDATE cost_centers SET code=COALESCE(?,code), name=COALESCE(?,name),
    budget=COALESCE(?,budget), status=COALESCE(?,status),
    parent_id=CASE WHEN ? IS NOT NULL THEN ? ELSE parent_id END WHERE id=?`)
    .run(code ?? null, name ?? null, budget ?? null, status ?? null,
      parent_id !== undefined ? (parent_id || null) : null,
      parent_id !== undefined ? (parent_id || null) : null, p.id);
  workflow.logAudit('CostCenter', 'cost_center', existing.code, 'update', `Updated cost center "${existing.name}"`, user.id);
  sendJson(res, 200, { ok: true });
});
route('POST', '/api/cost-centers/:id/action', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { action, comment } = body;
  try { sendJson(res, 200, masterWF.actOnMasterRecord('cost_center', p.id, user.id, action, comment)); }
  catch (e) { sendJson(res, 400, { error: e.message }); }
});

route('GET', '/api/ledgers', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  const ledgers = db.prepare(`
    SELECT l.*, c.code AS coa_code, c.name AS coa_name
    FROM ledgers l LEFT JOIN coa c ON c.id = l.coa_id ORDER BY l.code
  `).all();
  const withParty = ledgers.map(l => {
    let party_name = null;
    if (l.party_type === 'customer' && l.party_id) {
      const c = db.prepare('SELECT name FROM customers WHERE id = ?').get(l.party_id);
      party_name = c ? c.name : null;
    } else if (l.party_type === 'supplier' && l.party_id) {
      const s = db.prepare('SELECT name FROM suppliers WHERE id = ?').get(l.party_id);
      party_name = s ? s.name : null;
    }
    return { ...l, party_name };
  });
  sendJson(res, 200, withParty);
});
route('POST', '/api/ledgers', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { code, name, coa_id, opening_balance, balance_type, party_type, party_id } = body;
  const r = db.prepare('INSERT INTO ledgers (code, name, coa_id, opening_balance, balance_type, party_type, party_id, status, created_by) VALUES (?,?,?,?,?,?,?,\'pending\',?)')
    .run(code, name, coa_id || null, opening_balance || 0, balance_type || 'Dr', party_type || 'none', party_id || null, user.id);
  const id = Number(r.lastInsertRowid);
  masterWF.submitMasterRecord('ledger', id, user.id, `${code} — ${name}`);
  workflow.logAudit('Ledger', 'ledger', code, 'create', `Created ledger ${code} — ${name} (pending approval)`, user.id);
  sendJson(res, 200, { id });
});
route('PUT', '/api/ledgers/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO or Super Admin can edit Ledgers' });
  const { name, coa_id, opening_balance, balance_type, status } = body;
  const existing = db.prepare('SELECT * FROM ledgers WHERE id = ?').get(p.id);
  if (!existing) return sendJson(res, 404, { error: 'Ledger not found' });
  // Check if ledger has posted transactions — warn if opening_balance changed
  if (opening_balance !== undefined && opening_balance !== existing.opening_balance) {
    const txCount = db.prepare(`SELECT COUNT(*) as c FROM voucher_lines vl
      JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted'
      WHERE vl.ledger_id=?`).get(p.id);
    if (txCount.c > 0) {
      // Allow but log warning
      workflow.logAudit('Ledger', 'ledger', existing.code, 'warning',
        `Opening balance changed on ledger with ${txCount.c} posted transactions`, user.id);
    }
  }
  db.prepare(`UPDATE ledgers SET name=COALESCE(?,name), coa_id=COALESCE(?,coa_id),
    opening_balance=COALESCE(?,opening_balance), balance_type=COALESCE(?,balance_type),
    status=COALESCE(?,status) WHERE id=?`)
    .run(name ?? null, coa_id ?? null, opening_balance ?? null, balance_type ?? null, status ?? null, p.id);
  workflow.logAudit('Ledger', 'ledger', existing.code, 'update',
    `Updated ledger "${existing.name}"${name && name !== existing.name ? ` → renamed to "${name}"` : ''}`, user.id);
  sendJson(res, 200, { ok: true });
});
route('POST', '/api/ledgers/:id/action', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { action, comment } = body;
  try { sendJson(res, 200, masterWF.actOnMasterRecord('ledger', p.id, user.id, action, comment)); }
  catch (e) { sendJson(res, 400, { error: e.message }); }
});

route('GET', '/api/customers', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  sendJson(res, 200, db.prepare('SELECT * FROM customers ORDER BY code').all());
});
route('POST', '/api/customers', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { code, name, phone, email, address, credit_limit } = body;
  const r = db.prepare('INSERT INTO customers (code, name, phone, email, address, credit_limit, status, created_by) VALUES (?,?,?,?,?,?,\'pending\',?)')
    .run(code, name, phone || '', email || '', address || '', credit_limit || 0, user.id);
  const customerId = Number(r.lastInsertRowid);
  // Auto-create sub-ledger (also pending, will activate when customer is approved)
  const ledgerId = createSubLedgerForParty('customer', customerId, code, name);
  masterWF.submitMasterRecord('customer', customerId, user.id, `${code} — ${name}`);
  workflow.logAudit('Customer', 'customer', code, 'create', `Created customer ${code} — ${name} (pending approval, AR sub-ledger #${ledgerId} created)`, user.id);
  sendJson(res, 200, { id: customerId, ledger_id: Number(ledgerId) });
});
route('PUT', '/api/customers/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 60) return sendJson(res, 403, { error: 'Only Finance Manager or above can edit Customers' });
  const { code, name, phone, email, address, credit_limit, status } = body;
  const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(p.id);
  if (!existing) return sendJson(res, 404, { error: 'Customer not found' });
  db.prepare(`UPDATE customers SET code=COALESCE(?,code), name=COALESCE(?,name), phone=COALESCE(?,phone),
    email=COALESCE(?,email), address=COALESCE(?,address), credit_limit=COALESCE(?,credit_limit), status=COALESCE(?,status) WHERE id=?`)
    .run(code ?? null, name ?? null, phone ?? null, email ?? null, address ?? null, credit_limit ?? null, status ?? null, p.id);
  workflow.logAudit('Customer', 'customer', existing.code, 'update', `Updated customer #${p.id} — ${name || existing.name}`, user.id);
  sendJson(res, 200, { ok: true });
});
route('POST', '/api/customers/:id/action', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { action, comment } = body;
  try { sendJson(res, 200, masterWF.actOnMasterRecord('customer', p.id, user.id, action, comment)); }
  catch (e) { sendJson(res, 400, { error: e.message }); }
});

route('GET', '/api/suppliers', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  sendJson(res, 200, db.prepare('SELECT * FROM suppliers ORDER BY code').all());
});
route('POST', '/api/suppliers', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { code, name, phone, email, address, tin } = body;
  const r = db.prepare('INSERT INTO suppliers (code, name, phone, email, address, tin, status, created_by) VALUES (?,?,?,?,?,?,\'pending\',?)')
    .run(code, name, phone || '', email || '', address || '', tin || '', user.id);
  const supplierId = Number(r.lastInsertRowid);
  const ledgerId = createSubLedgerForParty('supplier', supplierId, code, name);
  masterWF.submitMasterRecord('supplier', supplierId, user.id, `${code} — ${name}`);
  workflow.logAudit('Supplier', 'supplier', code, 'create', `Created supplier ${code} — ${name} (pending approval, AP sub-ledger #${ledgerId} created)`, user.id);
  sendJson(res, 200, { id: supplierId, ledger_id: Number(ledgerId) });
});
route('PUT', '/api/suppliers/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 60) return sendJson(res, 403, { error: 'Only Finance Manager or above can edit Suppliers' });
  const { code, name, phone, email, address, tin, status } = body;
  const existing = db.prepare('SELECT * FROM suppliers WHERE id = ?').get(p.id);
  if (!existing) return sendJson(res, 404, { error: 'Supplier not found' });
  db.prepare(`UPDATE suppliers SET code=COALESCE(?,code), name=COALESCE(?,name), phone=COALESCE(?,phone),
    email=COALESCE(?,email), address=COALESCE(?,address), tin=COALESCE(?,tin), status=COALESCE(?,status) WHERE id=?`)
    .run(code ?? null, name ?? null, phone ?? null, email ?? null, address ?? null, tin ?? null, status ?? null, p.id);
  workflow.logAudit('Supplier', 'supplier', existing.code, 'update', `Updated supplier #${p.id} — ${name || existing.name}`, user.id);
  sendJson(res, 200, { ok: true });
});
route('POST', '/api/suppliers/:id/action', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { action, comment } = body;
  try { sendJson(res, 200, masterWF.actOnMasterRecord('supplier', p.id, user.id, action, comment)); }
  catch (e) { sendJson(res, 400, { error: e.message }); }
});

route('GET', '/api/projects', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  const projects = db.prepare(`
    SELECT p.*, cc.code AS cc_code, cc.name AS cc_name,
      u.full_name AS created_by_name
    FROM projects p
    LEFT JOIN cost_centers cc ON cc.id = p.cost_center_id
    LEFT JOIN users u ON u.id = p.created_by
    ORDER BY p.code
  `).all();
  sendJson(res, 200, projects);
});

route('GET', '/api/projects/:id', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  const proj = db.prepare(`
    SELECT p.*, cc.code AS cc_code, cc.name AS cc_name, u.full_name AS created_by_name
    FROM projects p
    LEFT JOIN cost_centers cc ON cc.id = p.cost_center_id
    LEFT JOIN users u ON u.id = p.created_by
    WHERE p.id = ?`).get(p.id);
  if (!proj) return sendJson(res, 404, { error: 'Project not found' });

  const phases = db.prepare('SELECT * FROM project_phases WHERE project_id = ? ORDER BY phase_no').all(p.id);
  const units  = db.prepare(`
    SELECT pu.*, c.name AS buyer_name, c.phone AS buyer_phone
    FROM project_units pu LEFT JOIN customers c ON c.id = pu.buyer_id
    WHERE pu.project_id = ? ORDER BY pu.floor_no, pu.unit_no`).all(p.id);

  // Financial summary — collect ALL relevant CC IDs:
  // 1. Project's own CC   2. All Phase Sub-CCs   3. Unit-level Revenue CCs
  const allCcIds = [];
  if (proj.cost_center_id) allCcIds.push(proj.cost_center_id);
  db.prepare('SELECT cost_center_id FROM project_phases WHERE project_id = ? AND cost_center_id IS NOT NULL')
    .all(p.id).forEach(r => { if (!allCcIds.includes(r.cost_center_id)) allCcIds.push(r.cost_center_id); });
  // Also include unit-level cost centers (Revenue Centers for income tracking)
  db.prepare('SELECT DISTINCT cost_center_id FROM project_units WHERE project_id = ? AND cost_center_id IS NOT NULL')
    .all(p.id).forEach(r => { if (!allCcIds.includes(r.cost_center_id)) allCcIds.push(r.cost_center_id); });

  let actual_cost = 0, actual_income = 0;

  const buildFinQuery = (whereClause, params) => {
    return db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN c.type IN ('Expense') THEN vl.debit - vl.credit  ELSE 0 END), 0) AS actual_cost,
        COALESCE(SUM(CASE WHEN c.type IN ('Income')  THEN vl.credit - vl.debit  ELSE 0 END), 0) AS actual_income,
        COALESCE(SUM(CASE WHEN c.type IN ('Asset','Liability','Equity') AND vl.credit > 0 THEN vl.credit ELSE 0 END), 0) AS ar_credits
      FROM voucher_lines vl
      JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted'
      JOIN ledgers l ON l.id = vl.ledger_id
      LEFT JOIN coa c ON c.id = l.coa_id
      ${whereClause}
    `).get(...params);
  };

  if (allCcIds.length > 0) {
    const ph = allCcIds.map(() => '?').join(',');
    const fin = buildFinQuery(
      `WHERE vl.project_id = ? OR vl.cost_center_id IN (${ph}) OR v.cost_center_id IN (${ph})`,
      [p.id, ...allCcIds, ...allCcIds]
    );
    actual_cost   = fin.actual_cost;
    // Actual income = Income ledger credits + AR sub-ledger credits (from RV collections)
    actual_income = fin.actual_income + fin.ar_credits;
  } else {
    const fin = buildFinQuery(`WHERE vl.project_id = ?`, [p.id]);
    actual_cost   = fin.actual_cost;
    actual_income = fin.actual_income + fin.ar_credits;
  }

  // Unit summary (Real Estate)
  const unitSummary = {
    total: units.length,
    available: units.filter(u => u.status === 'available').length,
    booked:    units.filter(u => u.status === 'booked').length,
    sold:      units.filter(u => u.status === 'sold').length,
    reserved:  units.filter(u => u.status === 'reserved').length,
    total_sale_value: units.reduce((s, u) => s + (u.sale_price || 0), 0),
    total_booked_value: units.filter(u => ['booked','sold'].includes(u.status)).reduce((s, u) => s + (u.sale_price || 0), 0),
  };

  // Approval history
  const history = db.prepare(`
    SELECT a.*, u.full_name AS user_name FROM master_approval_actions a
    LEFT JOIN users u ON u.id = a.user_id
    WHERE a.record_type = 'project' AND a.record_id = ?
    ORDER BY a.acted_at`).all(p.id);

  sendJson(res, 200, { ...proj, phases, units, unitSummary, actual_cost, actual_income, history });
});

route('POST', '/api/projects', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { code, name, project_type, location, client_name, start_date, end_date, budget, total_units, description, division_cc_id } = body;
  if (!code || !name) return sendJson(res, 400, { error: 'Code and name are required' });
  if (db.prepare('SELECT 1 FROM projects WHERE code = ?').get(code)) return sendJson(res, 400, { error: `Project code "${code}" already exists` });

  // Validate division CC if provided
  const divCcId = division_cc_id ? parseInt(division_cc_id) : null;
  if (divCcId && !db.prepare('SELECT 1 FROM cost_centers WHERE id = ?').get(divCcId))
    return sendJson(res, 400, { error: 'Selected Division Cost Center not found' });

  // Auto-create a dedicated Cost Center for this project (Level 2 under Division)
  const ccCode = `CC-PRJ-${code}`;
  const existingCC = db.prepare('SELECT id FROM cost_centers WHERE code = ?').get(ccCode);
  let ccId = existingCC ? existingCC.id : null;
  if (!ccId) {
    const ccResult = db.prepare(`INSERT INTO cost_centers (code, name, parent_id, budget, status, created_by)
      VALUES (?, ?, ?, ?, 'active', ?)`).run(ccCode, `Project: ${name}`, divCcId, budget || 0, user.id);
    ccId = Number(ccResult.lastInsertRowid);
  } else if (divCcId) {
    // Update parent if CC already existed but now has a division link
    db.prepare('UPDATE cost_centers SET parent_id = ? WHERE id = ? AND parent_id IS NULL').run(divCcId, ccId);
  }

  // Determine approval rule
  const rule = db.prepare(`SELECT * FROM approval_rules WHERE voucher_type IN ('ALL') AND active = 1 ORDER BY priority DESC LIMIT 1`).get();

  const r = db.prepare(`INSERT INTO projects
    (code, name, project_type, location, client_name, start_date, end_date, budget, total_units, description, cost_center_id, approval_status, current_step, rule_id, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?,?)`).run(
    code, name, project_type || 'construction', location || '', client_name || '',
    start_date || '', end_date || '', budget || 0, total_units || 0, description || '',
    ccId,
    rule ? 'pending' : 'active',
    rule ? rule.id : null,
    user.id
  );
  const projId = Number(r.lastInsertRowid);
  workflow.logAudit('Project', 'project', code, 'create', `Created project "${name}" (${project_type||'construction'}) with auto Cost Center ${ccCode}${divCcId ? ` under Division CC #${divCcId}` : ''}`, user.id);
  sendJson(res, 200, { id: projId, cost_center_id: ccId, cc_code: ccCode });
});

route('PUT', '/api/projects/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const proj = db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id);
  if (!proj) return sendJson(res, 404, { error: 'Project not found' });
  const { name, project_type, location, client_name, start_date, end_date, budget, total_units, description, status, cost_center_id, division_cc_id } = body;
  db.prepare(`UPDATE projects SET
    name=COALESCE(?,name), project_type=COALESCE(?,project_type), location=COALESCE(?,location),
    client_name=COALESCE(?,client_name), start_date=COALESCE(?,start_date), end_date=COALESCE(?,end_date),
    budget=COALESCE(?,budget), total_units=COALESCE(?,total_units), description=COALESCE(?,description),
    status=COALESCE(?,status), cost_center_id=COALESCE(?,cost_center_id) WHERE id=?`
  ).run(name??null, project_type??null, location??null, client_name??null, start_date??null, end_date??null,
    budget??null, total_units??null, description??null, status??null,
    cost_center_id !== undefined ? cost_center_id : null,
    p.id);
  // Sync cost center budget if budget changed
  const newCcId = cost_center_id ?? proj.cost_center_id;
  if (budget !== undefined && newCcId) {
    db.prepare('UPDATE cost_centers SET budget = ? WHERE id = ?').run(budget, newCcId);
  }
  // If division_cc_id provided, update the project's CC parent (re-link under division)
  if (division_cc_id !== undefined && newCcId) {
    const divCcId = division_cc_id ? parseInt(division_cc_id) : null;
    db.prepare('UPDATE cost_centers SET parent_id = ? WHERE id = ?').run(divCcId, newCcId);
    // Also re-parent all phase CCs under the project CC (they should already be, but ensure)
    db.prepare(`UPDATE cost_centers SET parent_id = ? WHERE id IN (
      SELECT cost_center_id FROM project_phases WHERE project_id = ? AND cost_center_id IS NOT NULL
    )`).run(newCcId, p.id);
  }
  workflow.logAudit('Project', 'project', proj.code, 'update', `Updated project "${proj.name}"${cost_center_id ? ` — linked CC #${cost_center_id}` : ''}${division_cc_id ? ` — Division CC #${division_cc_id}` : ''}`, user.id);
  sendJson(res, 200, { ok: true });
});

// ── PROJECT PHASES ──
route('GET', '/api/projects/:id/phases', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  const proj = db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id);
  if (!proj) return sendJson(res, 404, { error: 'Project not found' });

  const phases = db.prepare(
    'SELECT ph.*, cc.code AS cc_code, cc.name AS cc_name FROM project_phases ph LEFT JOIN cost_centers cc ON cc.id = ph.cost_center_id WHERE ph.project_id = ? ORDER BY ph.phase_no'
  ).all(p.id);

  // Auto-calculate actual_cost for each phase from posted vouchers via its Sub-CC
  const enriched = phases.map(ph => {
    let actual_cost = ph.actual_cost || 0;
    if (ph.cost_center_id) {
      const fin = db.prepare(`
        SELECT COALESCE(SUM(CASE WHEN vl.debit > 0 THEN vl.debit ELSE 0 END), 0) AS total_debit
        FROM voucher_lines vl
        JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted'
        WHERE vl.cost_center_id = ? OR v.cost_center_id = ?
      `).get(ph.cost_center_id, ph.cost_center_id);
      actual_cost = fin.total_debit;
    }
    return { ...ph, actual_cost };
  });

  sendJson(res, 200, enriched);
});

route('POST', '/api/projects/:id/phases', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const proj = db.prepare('SELECT * FROM projects WHERE id = ?').get(p.id);
  if (!proj) return sendJson(res, 404, { error: 'Project not found' });

  const { name, description, contractor, contractor_contact, start_date, end_date, budget, status } = body;
  if (!name) return sendJson(res, 400, { error: 'Phase name is required' });

  const maxPhase = db.prepare('SELECT COALESCE(MAX(phase_no),0) AS m FROM project_phases WHERE project_id = ?').get(p.id);
  const phaseNo = maxPhase.m + 1;

  // Auto-create Sub Cost Center for this phase
  // Parent = project's cost center; code = CC-PRJ-{proj_code}-P{phase_no}
  const projCode = proj.code.replace(/[^a-zA-Z0-9-]/g, '');
  const subCcCode = `CC-PRJ-${projCode}-P${phaseNo}`;
  const subCcName = `${proj.name} — Phase ${phaseNo}: ${name}`;

  let subCcId = null;
  const existingCC = db.prepare('SELECT id FROM cost_centers WHERE code = ?').get(subCcCode);
  if (existingCC) {
    subCcId = existingCC.id;
  } else {
    const ccResult = db.prepare(`INSERT INTO cost_centers (code, name, parent_id, budget, status, created_by)
      VALUES (?, ?, ?, ?, 'active', ?)`).run(subCcCode, subCcName, proj.cost_center_id || null, budget || 0, user.id);
    subCcId = Number(ccResult.lastInsertRowid);
  }

  const r = db.prepare(`INSERT INTO project_phases
    (project_id, phase_no, name, description, contractor, contractor_contact, start_date, end_date, budget, status, cost_center_id)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`
  ).run(p.id, phaseNo, name, description || '', contractor || '', contractor_contact || '',
    start_date || '', end_date || '', budget || 0, status || 'pending', subCcId);

  workflow.logAudit('Project', 'project_phase', proj.code, 'create',
    `Added Phase ${phaseNo} "${name}" with Sub-CC ${subCcCode}`, user.id);

  sendJson(res, 200, { id: Number(r.lastInsertRowid), cost_center_id: subCcId, cc_code: subCcCode });
});

route('PUT', '/api/projects/:id/phases/:phaseId', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const ph = db.prepare('SELECT * FROM project_phases WHERE id = ? AND project_id = ?').get(p.phaseId, p.id);
  if (!ph) return sendJson(res, 404, { error: 'Phase not found' });

  const { name, description, contractor, contractor_contact, start_date, end_date, budget, status } = body;

  db.prepare(`UPDATE project_phases SET
    name=COALESCE(?,name), description=COALESCE(?,description),
    contractor=COALESCE(?,contractor), contractor_contact=COALESCE(?,contractor_contact),
    start_date=COALESCE(?,start_date), end_date=COALESCE(?,end_date),
    budget=COALESCE(?,budget), status=COALESCE(?,status)
    WHERE id=? AND project_id=?`
  ).run(name??null, description??null, contractor??null, contractor_contact??null,
    start_date??null, end_date??null, budget??null, status??null, p.phaseId, p.id);

  // Sync Sub-CC budget and name if changed
  if (ph.cost_center_id) {
    if (budget !== undefined) db.prepare('UPDATE cost_centers SET budget = ? WHERE id = ?').run(budget, ph.cost_center_id);
    if (name) db.prepare("UPDATE cost_centers SET name = ? WHERE id = ?")
      .run(`${db.prepare('SELECT name FROM projects WHERE id=?').get(p.id)?.name} — Phase ${ph.phase_no}: ${name}`, ph.cost_center_id);
  }

  sendJson(res, 200, { ok: true });
});

route('DELETE', '/api/projects/:id/phases/:phaseId', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 70) return sendJson(res, 403, { error: 'Insufficient permission' });
  const ph = db.prepare('SELECT * FROM project_phases WHERE id = ? AND project_id = ?').get(p.phaseId, p.id);
  if (!ph) return sendJson(res, 404, { error: 'Phase not found' });

  // Deactivate (not delete) the Sub-CC so historical vouchers remain intact
  if (ph.cost_center_id) {
    db.prepare("UPDATE cost_centers SET status = 'inactive' WHERE id = ?").run(ph.cost_center_id);
  }
  db.prepare('DELETE FROM project_phases WHERE id = ? AND project_id = ?').run(p.phaseId, p.id);
  sendJson(res, 200, { ok: true });
});

// ── PROJECT UNITS ──
route('GET', '/api/projects/:id/units', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  const units = db.prepare(`SELECT pu.*, c.name AS buyer_name, c.phone AS buyer_phone
    FROM project_units pu LEFT JOIN customers c ON c.id = pu.buyer_id
    WHERE pu.project_id = ? ORDER BY pu.floor_no, pu.unit_no`).all(p.id);
  sendJson(res, 200, units);
});
route('POST', '/api/projects/:id/units', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { unit_no, floor_no, unit_type, size_sqft, rate_per_sqft, sale_price, status, buyer_id, booking_date, handover_date, notes } = body;
  if (!unit_no) return sendJson(res, 400, { error: 'Unit number is required' });
  // Auto-calculate sale_price from size × rate if sale_price not explicitly given
  const sz = size_sqft || 0;
  const rate = rate_per_sqft || 0;
  const totalPrice = sale_price != null ? sale_price : (sz > 0 && rate > 0 ? sz * rate : 0);
  const r = db.prepare(`INSERT INTO project_units (project_id,unit_no,floor_no,unit_type,size_sqft,rate_per_sqft,sale_price,status,buyer_id,booking_date,handover_date,notes)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).run(p.id, unit_no, floor_no||'', unit_type||'apartment', sz, rate, totalPrice, status||'available', buyer_id||null, booking_date||'', handover_date||'', notes||'');
  sendJson(res, 200, { id: Number(r.lastInsertRowid) });
});
route('PUT', '/api/projects/:id/units/:unitId', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { unit_no, floor_no, unit_type, size_sqft, rate_per_sqft, sale_price, booked_amount, status, buyer_id, booking_date, handover_date, notes } = body;
  // If size or rate changed and sale_price not explicitly set → auto-recalculate
  let finalPrice = sale_price ?? null;
  if (finalPrice === null && (size_sqft != null || rate_per_sqft != null)) {
    const existing = db.prepare('SELECT size_sqft, rate_per_sqft FROM project_units WHERE id=?').get(p.unitId);
    const sz   = size_sqft       ?? existing?.size_sqft       ?? 0;
    const rate = rate_per_sqft   ?? existing?.rate_per_sqft   ?? 0;
    if (sz > 0 && rate > 0) finalPrice = sz * rate;
  }
  db.prepare(`UPDATE project_units SET unit_no=COALESCE(?,unit_no), floor_no=COALESCE(?,floor_no),
    unit_type=COALESCE(?,unit_type), size_sqft=COALESCE(?,size_sqft), rate_per_sqft=COALESCE(?,rate_per_sqft),
    sale_price=COALESCE(?,sale_price), booked_amount=COALESCE(?,booked_amount), status=COALESCE(?,status),
    buyer_id=COALESCE(?,buyer_id), booking_date=COALESCE(?,booking_date),
    handover_date=COALESCE(?,handover_date), notes=COALESCE(?,notes)
    WHERE id=? AND project_id=?`).run(
    unit_no??null, floor_no??null, unit_type??null, size_sqft??null, rate_per_sqft??null,
    finalPrice, booked_amount??null, status??null, buyer_id??null,
    booking_date??null, handover_date??null, notes??null, p.unitId, p.id);
  sendJson(res, 200, { ok: true });
});
route('DELETE', '/api/projects/:id/units/:unitId', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 70) return sendJson(res, 403, { error: 'Insufficient permission' });
  db.prepare('DELETE FROM project_units WHERE id = ? AND project_id = ?').run(p.unitId, p.id);
  sendJson(res, 200, { ok: true });
});

// ═══════════════════════════════════════════════════════════════
// ── PHASE 2: FLOOR PLANS, BOOKING, COLLECTION APIS ─────────────
// ═══════════════════════════════════════════════════════════════

// ── Helper: auto-expire stale bookings ────────────────────────
function autoExpireBookings() {
  const now = new Date().toISOString();
  // Find bookings that are pending and past expiry
  const expired = db.prepare(`
    SELECT b.id, b.unit_id FROM bookings b
    WHERE b.status = 'pending' AND b.expiry_date IS NOT NULL AND b.expiry_date < ?
  `).all(now);
  for (const bk of expired) {
    db.prepare(`UPDATE bookings SET status='expired' WHERE id=?`).run(bk.id);
    db.prepare(`UPDATE project_units SET status='available', buyer_id=NULL, booking_expiry=NULL,
      locked_by=NULL, locked_at=NULL WHERE id=? AND status='booked'`).run(bk.unit_id);
  }
  // Also clear stale UI locks (5-min lock window for concurrent users)
  const lockCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  db.prepare(`UPDATE project_units SET locked_by=NULL, locked_at=NULL
    WHERE locked_at IS NOT NULL AND locked_at < ? AND status='available'`).run(lockCutoff);
}

// ── FLOOR PLANS ───────────────────────────────────────────────

// GET all floor plans for a project
route('GET', '/api/projects/:id/floor-plans', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  autoExpireBookings();
  const plans = db.prepare(`
    SELECT fp.*,
      (SELECT COUNT(*) FROM project_units pu WHERE pu.floor_plan_id = fp.id) AS total_units,
      (SELECT COUNT(*) FROM project_units pu WHERE pu.floor_plan_id = fp.id AND pu.status='available') AS available_units
    FROM floor_plans fp WHERE fp.project_id = ? ORDER BY fp.floor_order, fp.id
  `).all(p.id);
  sendJson(res, 200, plans);
});

// POST create a new floor plan
route('POST', '/api/projects/:id/floor-plans', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 20) return sendJson(res, 403, { error: 'Insufficient permission' });
  const { floor_label, floor_order, grid_rows, grid_cols, image_data } = body;
  if (!floor_label) return sendJson(res, 400, { error: 'Floor label is required' });

  let imagePath = null;
  if (image_data && image_data.startsWith('data:image/')) {
    // Save base64 image to disk
    const matches = image_data.match(/^data:image\/(\w+);base64,(.+)$/);
    if (matches) {
      const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
      const buf = Buffer.from(matches[2], 'base64');
      const fname = `fp_${p.id}_${Date.now()}.${ext}`;
      const uploadsDir = path.join(__dirname, '..', 'data', 'uploads');
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(uploadsDir, fname), buf);
      imagePath = `/data-uploads/${fname}`;
    }
  }

  const r = db.prepare(`INSERT INTO floor_plans (project_id, floor_label, floor_order, grid_rows, grid_cols, image_path, created_by)
    VALUES (?,?,?,?,?,?,?)`).run(p.id, floor_label, floor_order || 0, grid_rows || 10, grid_cols || 10, imagePath, user.id);
  workflow.logAudit('Project', 'floor_plan', p.id, 'create', `Added floor plan "${floor_label}" to project #${p.id}`, user.id);
  sendJson(res, 200, { id: Number(r.lastInsertRowid), image_path: imagePath });
});

// PUT update floor plan (image, label, grid size)
route('PUT', '/api/projects/:id/floor-plans/:planId', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 20) return sendJson(res, 403, { error: 'Insufficient permission' });
  const plan = db.prepare('SELECT * FROM floor_plans WHERE id=? AND project_id=?').get(p.planId, p.id);
  if (!plan) return sendJson(res, 404, { error: 'Floor plan not found' });
  const { floor_label, floor_order, grid_rows, grid_cols, image_data } = body;

  let imagePath = plan.image_path;
  if (image_data && image_data.startsWith('data:image/')) {
    const matches = image_data.match(/^data:image\/(\w+);base64,(.+)$/);
    if (matches) {
      const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
      const buf = Buffer.from(matches[2], 'base64');
      const fname = `fp_${p.id}_${Date.now()}.${ext}`;
      const uploadsDir = path.join(__dirname, '..', 'data', 'uploads');
      if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
      fs.writeFileSync(path.join(uploadsDir, fname), buf);
      imagePath = `/data-uploads/${fname}`;
    }
  }

  db.prepare(`UPDATE floor_plans SET floor_label=COALESCE(?,floor_label), floor_order=COALESCE(?,floor_order),
    grid_rows=COALESCE(?,grid_rows), grid_cols=COALESCE(?,grid_cols), image_path=? WHERE id=?`
  ).run(floor_label??null, floor_order??null, grid_rows??null, grid_cols??null, imagePath, p.planId);
  sendJson(res, 200, { ok: true, image_path: imagePath });
});

// DELETE floor plan
route('DELETE', '/api/projects/:id/floor-plans/:planId', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 70) return sendJson(res, 403, { error: 'Insufficient permission' });
  db.prepare('DELETE FROM floor_plans WHERE id=? AND project_id=?').run(p.planId, p.id);
  sendJson(res, 200, { ok: true });
});

// GET all units for a specific floor plan (with live status)
route('GET', '/api/projects/:id/floor-plans/:planId/units', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  autoExpireBookings();
  const units = db.prepare(`
    SELECT pu.*, c.name AS buyer_name, c.phone AS buyer_phone, c.code AS buyer_code
    FROM project_units pu
    LEFT JOIN customers c ON c.id = pu.buyer_id
    WHERE pu.floor_plan_id = ? AND pu.project_id = ?
    ORDER BY pu.grid_row, pu.grid_col, pu.unit_no
  `).all(p.planId, p.id);
  sendJson(res, 200, units);
});

// POST place/update a unit on the grid (admin setup)
route('POST', '/api/projects/:id/floor-plans/:planId/units', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 20) return sendJson(res, 403, { error: 'Insufficient permission' });
  const { unit_no, floor_no, unit_type, size_sqft, rate_per_sqft, sale_price, grid_row, grid_col, cost_center_id, notes } = body;
  if (!unit_no) return sendJson(res, 400, { error: 'Unit number is required' });
  // Check grid cell not already occupied
  const clash = db.prepare('SELECT id FROM project_units WHERE floor_plan_id=? AND grid_row=? AND grid_col=? AND project_id=?')
    .get(p.planId, grid_row, grid_col, p.id);
  if (clash) return sendJson(res, 400, { error: `Grid cell (${grid_row},${grid_col}) already has a unit` });
  const sz = size_sqft || 0;
  const rate = rate_per_sqft || 0;
  const totalPrice = sale_price != null ? sale_price : (sz > 0 && rate > 0 ? sz * rate : 0);
  const r = db.prepare(`INSERT INTO project_units
    (project_id, floor_plan_id, unit_no, floor_no, unit_type, size_sqft, rate_per_sqft, sale_price, status, grid_row, grid_col, cost_center_id, notes)
    VALUES (?,?,?,?,?,?,?,?,'available',?,?,?,?)`
  ).run(p.id, p.planId, unit_no, floor_no||'', unit_type||'apartment', sz, rate, totalPrice, grid_row||0, grid_col||0, cost_center_id||null, notes||'');
  sendJson(res, 200, { id: Number(r.lastInsertRowid) });
});

// ── UNIT LOCKING (race-condition prevention) ──────────────────

// POST lock a unit (5-min soft lock while Sales Officer fills form)
route('POST', '/api/projects/:id/units/:unitId/lock', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  autoExpireBookings();
  const unit = db.prepare('SELECT * FROM project_units WHERE id=? AND project_id=?').get(p.unitId, p.id);
  if (!unit) return sendJson(res, 404, { error: 'Unit not found' });
  if (unit.status !== 'available') return sendJson(res, 409, { error: `Unit is ${unit.status} — cannot lock` });
  // Check if already locked by another user
  if (unit.locked_by && unit.locked_by !== user.id) {
    const lockAge = unit.locked_at ? (Date.now() - new Date(unit.locked_at).getTime()) : 999999;
    if (lockAge < 5 * 60 * 1000) return sendJson(res, 409, { error: 'Unit is currently being selected by another user' });
  }
  const now = new Date().toISOString();
  db.prepare('UPDATE project_units SET locked_by=?, locked_at=? WHERE id=?').run(user.id, now, p.unitId);
  sendJson(res, 200, { ok: true, locked_until: new Date(Date.now() + 5 * 60 * 1000).toISOString() });
});

// POST release lock (when user cancels booking form)
route('POST', '/api/projects/:id/units/:unitId/unlock', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  const unit = db.prepare('SELECT * FROM project_units WHERE id=? AND project_id=?').get(p.unitId, p.id);
  if (!unit) return sendJson(res, 404, { error: 'Unit not found' });
  // Only the locking user or admin can release
  if (unit.locked_by !== user.id && user.role_level < 90)
    return sendJson(res, 403, { error: 'You did not lock this unit' });
  db.prepare('UPDATE project_units SET locked_by=NULL, locked_at=NULL WHERE id=?').run(p.unitId);
  sendJson(res, 200, { ok: true });
});

// ── BOOKING ───────────────────────────────────────────────────

// POST book a unit (Sales Officer)
route('POST', '/api/projects/:id/units/:unitId/book', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  autoExpireBookings();
  const { customer_id, booking_amount, notes } = body;
  if (!customer_id) return sendJson(res, 400, { error: 'Customer is required' });

  const unit = db.prepare('SELECT * FROM project_units WHERE id=? AND project_id=?').get(p.unitId, p.id);
  if (!unit) return sendJson(res, 404, { error: 'Unit not found' });
  if (unit.status !== 'available') return sendJson(res, 409, { error: `Unit "${unit.unit_no}" is already ${unit.status}` });
  // Check lock belongs to this user (or no lock)
  if (unit.locked_by && unit.locked_by !== user.id) {
    const lockAge = unit.locked_at ? (Date.now() - new Date(unit.locked_at).getTime()) : 999999;
    if (lockAge < 5 * 60 * 1000) return sendJson(res, 409, { error: 'Unit is locked by another user — try again shortly' });
  }

  const customer = db.prepare('SELECT * FROM customers WHERE id=?').get(customer_id);
  if (!customer) return sendJson(res, 404, { error: 'Customer not found' });

  // Get booking validity from company settings
  const settings = db.prepare('SELECT booking_validity_days FROM company_settings WHERE id=1').get();
  const validityDays = settings?.booking_validity_days || 3;
  const now = new Date();
  const expiry = new Date(now.getTime() + validityDays * 24 * 60 * 60 * 1000);

  // Create booking record
  const bk = db.prepare(`INSERT INTO bookings
    (unit_id, project_id, customer_id, booked_by, booking_date, expiry_date, booking_amount, status, notes)
    VALUES (?,?,?,?,?,?,?,'pending',?)`
  ).run(unit.id, p.id, customer_id, user.id, now.toISOString(), expiry.toISOString(), booking_amount||0, notes||'');

  // Update unit status
  db.prepare(`UPDATE project_units SET status='booked', buyer_id=?, booking_date=?, booking_expiry=?,
    booked_amount=?, locked_by=NULL, locked_at=NULL WHERE id=?`
  ).run(customer_id, now.toISOString(), expiry.toISOString(), booking_amount||0, unit.id);

  workflow.logAudit('Project', 'booking', p.id, 'book',
    `Unit ${unit.unit_no} booked for customer ${customer.name} — expires ${expiry.toDateString()}`, user.id);
  sendJson(res, 200, {
    booking_id: Number(bk.lastInsertRowid),
    unit_no: unit.unit_no,
    customer_name: customer.name,
    expiry_date: expiry.toISOString(),
    validity_days: validityDays
  });
});

// POST Super Admin unlock expired booking
route('POST', '/api/bookings/:bookingId/unlock', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only Super Admin can unlock bookings' });
  const booking = db.prepare('SELECT * FROM bookings WHERE id=?').get(p.bookingId);
  if (!booking) return sendJson(res, 404, { error: 'Booking not found' });
  const { notes } = body;
  const now = new Date().toISOString();
  // Reset booking to pending with new expiry
  const settings = db.prepare('SELECT booking_validity_days FROM company_settings WHERE id=1').get();
  const validityDays = settings?.booking_validity_days || 3;
  const newExpiry = new Date(Date.now() + validityDays * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(`UPDATE bookings SET status='pending', expiry_date=?, unlocked_by=?, unlocked_at=?, notes=COALESCE(?,notes) WHERE id=?`)
    .run(newExpiry, user.id, now, notes||null, p.bookingId);
  db.prepare(`UPDATE project_units SET status='booked', booking_expiry=? WHERE id=?`)
    .run(newExpiry, booking.unit_id);
  workflow.logAudit('Project', 'booking', booking.unit_id, 'unlock',
    `Booking #${p.bookingId} unlocked by Super Admin — new expiry ${new Date(newExpiry).toDateString()}`, user.id);
  sendJson(res, 200, { ok: true, new_expiry: newExpiry });
});

// GET bookings list (for a project or all)
route('GET', '/api/bookings', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  autoExpireBookings();
  const projectId = q.project_id ? parseInt(q.project_id) : null;
  const status = q.status || null;
  const bookings = db.prepare(`
    SELECT b.*, pu.unit_no, pu.floor_no, pu.sale_price, pu.size_sqft,
           c.name AS customer_name, c.code AS customer_code, c.phone AS customer_phone,
           u.full_name AS booked_by_name, pr.name AS project_name, pr.code AS project_code
    FROM bookings b
    JOIN project_units pu ON pu.id = b.unit_id
    JOIN customers c ON c.id = b.customer_id
    LEFT JOIN users u ON u.id = b.booked_by
    JOIN projects pr ON pr.id = b.project_id
    WHERE (? IS NULL OR b.project_id = ?)
      AND (? IS NULL OR b.status = ?)
    ORDER BY b.created_at DESC
  `).all(projectId, projectId, status, status);
  sendJson(res, 200, bookings);
});

// GET single booking detail
route('GET', '/api/bookings/:bookingId', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  const booking = db.prepare(`
    SELECT b.*, pu.unit_no, pu.floor_no, pu.sale_price, pu.size_sqft, pu.unit_type,
           pu.grid_row, pu.grid_col, pu.cost_center_id,
           c.name AS customer_name, c.code AS customer_code, c.phone AS customer_phone,
           u.full_name AS booked_by_name, pr.name AS project_name, pr.code AS project_code,
           cc.code AS cc_code, cc.name AS cc_name
    FROM bookings b
    JOIN project_units pu ON pu.id = b.unit_id
    JOIN customers c ON c.id = b.customer_id
    LEFT JOIN users u ON u.id = b.booked_by
    JOIN projects pr ON pr.id = b.project_id
    LEFT JOIN cost_centers cc ON cc.id = pu.cost_center_id
    WHERE b.id = ?
  `).get(p.bookingId);
  if (!booking) return sendJson(res, 404, { error: 'Booking not found' });
  // Get collections for this booking
  const collections = db.prepare(`
    SELECT col.*, l.name AS bank_ledger_name, v.voucher_no, v.status AS voucher_status
    FROM collections col
    LEFT JOIN ledgers l ON l.id = col.bank_ledger_id
    LEFT JOIN vouchers v ON v.id = col.voucher_id
    WHERE col.booking_id = ? ORDER BY col.created_at DESC
  `).all(p.bookingId);
  sendJson(res, 200, { ...booking, collections });
});

// ── COLLECTIONS (Payment → Draft RV auto-generator) ───────────

// POST collect payment → auto-generate Draft Receipt Voucher
route('POST', '/api/bookings/:bookingId/collect', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const booking = db.prepare(`
    SELECT b.*, pu.unit_no, pu.cost_center_id, pu.sale_price,
           c.name AS customer_name, pr.cost_center_id AS project_cc_id,
           pr.code AS project_code, pr.name AS project_name
    FROM bookings b
    JOIN project_units pu ON pu.id = b.unit_id
    JOIN customers c ON c.id = b.customer_id
    JOIN projects pr ON pr.id = b.project_id
    WHERE b.id = ?
  `).get(p.bookingId);
  if (!booking) return sendJson(res, 404, { error: 'Booking not found' });
  if (!['pending','confirmed'].includes(booking.status))
    return sendJson(res, 400, { error: `Cannot collect on a booking with status "${booking.status}"` });

  const { amount, payment_mode, bank_ledger_id, reference_no, collection_date, narration } = body;
  if (!amount || amount <= 0) return sendJson(res, 400, { error: 'Amount must be greater than 0' });
  if (!payment_mode) return sendJson(res, 400, { error: 'Payment mode is required' });
  if (!bank_ledger_id) return sendJson(res, 400, { error: 'Bank/Cash ledger is required' });

  // Get Customer AR sub-ledger
  const arLedger = db.prepare(`SELECT * FROM ledgers WHERE party_type='customer' AND party_id=?`).get(booking.customer_id);
  if (!arLedger) return sendJson(res, 400, { error: 'Customer AR sub-ledger not found — please check Ledgers' });

  // Use unit's cost center or fall back to project's cost center
  const revCcId = booking.cost_center_id || booking.project_cc_id;

  // Build voucher narration
  const autoNarration = narration ||
    `Collection from ${booking.customer_name} for Unit ${booking.unit_no} — ${booking.project_name} (${payment_mode.toUpperCase()})`;

  // Create Draft Receipt Voucher
  const voucherNo = nextVoucherNo('RV');
  const vDate = collection_date || new Date().toISOString().split('T')[0];
  const fiscalYear = `${new Date(vDate).getFullYear()}-${new Date(vDate).getFullYear() + 1}`;

  const vr = db.prepare(`
    INSERT INTO vouchers (voucher_no, voucher_type, voucher_date, fiscal_year, narration,
      cost_center_id, reference_no, total_debit, total_credit, status, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,'draft',?)`
  ).run(voucherNo, 'RV', vDate, fiscalYear, autoNarration, revCcId, reference_no||'',
    amount, amount, user.id);
  const voucherId = Number(vr.lastInsertRowid);

  // Insert voucher lines:
  // Line 1: Dr Bank/Cash Ledger
  // Line 2: Cr Customer AR Sub-ledger (tagged with project + revenue center)
  const insLine = db.prepare(`
    INSERT INTO voucher_lines (voucher_id, line_no, ledger_id, cost_center_id, project_id, description, debit, credit)
    VALUES (?,?,?,?,?,?,?,?)`);
  insLine.run(voucherId, 1, bank_ledger_id, revCcId, booking.project_id,
    `Cash/Bank receipt — ${payment_mode}${reference_no ? ' Ref: ' + reference_no : ''}`, amount, 0);
  insLine.run(voucherId, 2, arLedger.id, revCcId, booking.project_id,
    `AR — ${booking.customer_name} — Unit ${booking.unit_no}`, 0, amount);

  // Find and apply approval rule — gracefully fall back to draft if no rule
  let voucherStatus = 'draft';
  try {
    const rule = db.prepare(`
      SELECT * FROM approval_rules
      WHERE voucher_type IN ('RV','ALL') AND active=1
        AND min_amount <= ? AND (max_amount IS NULL OR max_amount >= ?)
      ORDER BY priority DESC LIMIT 1`).get(amount, amount);
    if (rule) {
      workflow.submitVoucher(voucherId, user.id);
      voucherStatus = 'pending';
    }
  } catch(ruleErr) {
    // No approval rule configured or other submit error — keep as draft
    console.log('[Collection] No approval rule for RV — keeping as draft:', ruleErr.message);
  }

  // Save collection record
  const colr = db.prepare(`INSERT INTO collections
    (booking_id, unit_id, project_id, customer_id, amount, payment_mode, bank_ledger_id,
     reference_no, collection_date, narration, voucher_id, collected_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`
  ).run(p.bookingId, booking.unit_id, booking.project_id, booking.customer_id,
    amount, payment_mode, bank_ledger_id, reference_no||'', vDate, autoNarration, voucherId, user.id);

  // Update booking status to confirmed (payment initiated)
  db.prepare(`UPDATE bookings SET status='confirmed', voucher_id=? WHERE id=?`).run(voucherId, p.bookingId);
  db.prepare(`UPDATE project_units SET status='booked', booked_amount=booked_amount+? WHERE id=?`)
    .run(amount, booking.unit_id);

  workflow.logAudit('Project', 'collection', booking.project_id, 'collect',
    `Collection BDT ${amount} from ${booking.customer_name} — Unit ${booking.unit_no} — RV ${voucherNo} created`, user.id);

  sendJson(res, 200, {
    collection_id: Number(colr.lastInsertRowid),
    voucher_id: voucherId,
    voucher_no: voucherNo,
    voucher_status: voucherStatus,
    amount,
    narration: autoNarration
  });
});

// ── SERVE UPLOADED FLOOR PLAN IMAGES ─────────────────────────
// (Static file serving for /uploads/* is handled below in server)

// ── APPROVAL RULES ──
route('GET', '/api/approval-rules', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  const rules = db.prepare('SELECT * FROM approval_rules ORDER BY voucher_type, priority').all();
  sendJson(res, 200, rules.map(r => ({ ...r, steps: JSON.parse(r.steps_json) })));
});
route('POST', '/api/approval-rules', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO/Admin can configure approval rules' });
  const { name, voucher_type, min_amount, max_amount, steps, priority, active } = body;
  if (!Array.isArray(steps) || steps.length === 0) return sendJson(res, 400, { error: 'steps must be a non-empty array' });
  for (const s of steps) {
    if (!s.role || !s.label) return sendJson(res, 400, { error: 'each step requires role and label' });
    const roleExists = db.prepare('SELECT 1 FROM roles WHERE name = ?').get(s.role);
    if (!roleExists) return sendJson(res, 400, { error: `Unknown role: ${s.role}` });
  }
  const r = db.prepare(`
    INSERT INTO approval_rules (name, voucher_type, min_amount, max_amount, steps_json, priority, active)
    VALUES (?,?,?,?,?,?,?)
  `).run(name, voucher_type, min_amount || 0, max_amount ?? null, JSON.stringify(steps), priority || 0, active === false ? 0 : 1);
  workflow.logAudit('ApprovalRule', 'approval_rule', String(r.lastInsertRowid), 'create', `Created rule "${name}" for ${voucher_type}`, user.id);
  sendJson(res, 200, { id: Number(r.lastInsertRowid) });
});
route('PUT', '/api/approval-rules/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO/Admin can configure approval rules' });
  const { name, voucher_type, min_amount, max_amount, steps, priority, active } = body;
  if (steps) {
    for (const s of steps) {
      const roleExists = db.prepare('SELECT 1 FROM roles WHERE name = ?').get(s.role);
      if (!roleExists) return sendJson(res, 400, { error: `Unknown role: ${s.role}` });
    }
  }
  db.prepare(`
    UPDATE approval_rules SET
      name = COALESCE(?, name), voucher_type = COALESCE(?, voucher_type),
      min_amount = COALESCE(?, min_amount), max_amount = ?,
      steps_json = COALESCE(?, steps_json), priority = COALESCE(?, priority),
      active = COALESCE(?, active)
    WHERE id = ?
  `).run(name ?? null, voucher_type ?? null, min_amount ?? null, max_amount ?? null, steps ? JSON.stringify(steps) : null, priority ?? null, active === undefined ? null : (active ? 1 : 0), p.id);
  workflow.logAudit('ApprovalRule', 'approval_rule', p.id, 'update', `Updated rule #${p.id}`, user.id);
  sendJson(res, 200, { ok: true });
});

route('GET', '/api/roles', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  sendJson(res, 200, db.prepare('SELECT * FROM roles ORDER BY level DESC').all());
});

// ── ENTITY MANAGEMENT ──
route('GET', '/api/entities', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  sendJson(res, 200, db.prepare('SELECT * FROM entities ORDER BY code').all());
});
route('GET', '/api/entities/:id', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  const e = db.prepare('SELECT * FROM entities WHERE id = ?').get(p.id);
  if (!e) return sendJson(res, 404, { error: 'Entity not found' });
  sendJson(res, 200, e);
});
route('POST', '/api/entities', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO or Super Admin can manage entities' });
  const { code, name, type, address, tin, trade_license } = body;
  if (!code || !name) return sendJson(res, 400, { error: 'Code and name are required' });
  if (db.prepare('SELECT 1 FROM entities WHERE code = ?').get(code))
    return sendJson(res, 400, { error: `Entity code "${code}" already exists` });
  const r = db.prepare(`INSERT INTO entities (code, name, type, address, tin, trade_license, status, created_by)
    VALUES (?,?,?,?,?,?,'active',?)`).run(code, name, type || 'subsidiary', address || '', tin || '', trade_license || '', user.id);
  workflow.logAudit('Entity', 'entity', code, 'create', `Created entity "${name}"`, user.id);
  sendJson(res, 200, { id: Number(r.lastInsertRowid) });
});
route('PUT', '/api/entities/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO or Super Admin can manage entities' });
  const e = db.prepare('SELECT * FROM entities WHERE id = ?').get(p.id);
  if (!e) return sendJson(res, 404, { error: 'Entity not found' });
  const { name, type, address, tin, trade_license, status } = body;
  db.prepare(`UPDATE entities SET name=COALESCE(?,name), type=COALESCE(?,type),
    address=COALESCE(?,address), tin=COALESCE(?,tin), trade_license=COALESCE(?,trade_license),
    status=COALESCE(?,status) WHERE id=?`).run(name??null, type??null, address??null, tin??null, trade_license??null, status??null, p.id);
  workflow.logAudit('Entity', 'entity', e.code, 'update', `Updated entity "${e.name}"`, user.id);
  sendJson(res, 200, { ok: true });
});
route('GET', '/api/users', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 100) return sendJson(res, 403, { error: 'Only Super Admin can view user accounts' });
  const users = db.prepare(`
    SELECT u.id, u.username, u.full_name, u.status, u.role_id, r.name AS role_name, r.level AS role_level
    FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.id
  `).all();
  sendJson(res, 200, users);
});
route('POST', '/api/users', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 100) return sendJson(res, 403, { error: 'Only Super Admin can create user accounts' });
  const { username, full_name, password, role_id, status } = body;
  if (!username || !full_name || !password || !role_id) return sendJson(res, 400, { error: 'username, full_name, password and role_id are required' });
  if (password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters' });
  const existing = db.prepare('SELECT 1 FROM users WHERE username = ?').get(username);
  if (existing) return sendJson(res, 400, { error: `Username "${username}" is already taken` });
  const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(role_id);
  if (!role) return sendJson(res, 400, { error: 'Invalid role' });
  const r = db.prepare('INSERT INTO users (username, full_name, password, role_id, status) VALUES (?,?,?,?,?)')
    .run(username, full_name, hash(password), role_id, status === 'inactive' ? 'inactive' : 'active');
  workflow.logAudit('User', 'user', username, 'create', `Created user "${username}" (${full_name}) with role ${role.name}`, user.id);
  sendJson(res, 200, { id: Number(r.lastInsertRowid) });
});
route('PUT', '/api/users/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 100) return sendJson(res, 403, { error: 'Only Super Admin can edit user accounts' });
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(p.id);
  if (!existing) return sendJson(res, 404, { error: 'User not found' });
  const { full_name, role_id, status, password } = body;
  if (role_id) {
    const role = db.prepare('SELECT * FROM roles WHERE id = ?').get(role_id);
    if (!role) return sendJson(res, 400, { error: 'Invalid role' });
  }
  if (password && password.length < 6) return sendJson(res, 400, { error: 'Password must be at least 6 characters' });
  if (Number(p.id) === user.id && status === 'inactive') return sendJson(res, 400, { error: 'You cannot deactivate your own account' });

  db.prepare(`UPDATE users SET
    full_name = COALESCE(?, full_name), role_id = COALESCE(?, role_id), status = COALESCE(?, status),
    password = COALESCE(?, password)
    WHERE id = ?`).run(full_name ?? null, role_id ?? null, status ?? null, password ? hash(password) : null, p.id);

  const actions = [];
  if (full_name) actions.push('name');
  if (role_id) actions.push('role');
  if (status) actions.push(`status=${status}`);
  if (password) actions.push('password reset');
  workflow.logAudit('User', 'user', existing.username, 'update', `Updated user "${existing.username}" (${actions.join(', ') || 'no changes'})`, user.id);
  sendJson(res, 200, { ok: true });
});

// ── SELF-SERVICE: CHANGE OWN PASSWORD ──
route('POST', '/api/change-password', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { current_password, new_password } = body;
  if (!current_password || !new_password) return sendJson(res, 400, { error: 'current_password and new_password are required' });
  if (new_password.length < 6) return sendJson(res, 400, { error: 'New password must be at least 6 characters' });
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  if (u.password !== hash(current_password)) return sendJson(res, 401, { error: 'Current password is incorrect' });
  db.prepare('UPDATE users SET password = ? WHERE id = ?').run(hash(new_password), user.id);
  workflow.logAudit('User', 'user', u.username, 'update', `${u.full_name} changed their own password`, user.id);
  sendJson(res, 200, { ok: true });
});

// ── COMPANY SETTINGS ──
route('GET', '/api/branding', async (req, res) => {
  // Public endpoint — no auth required, used by the login screen
  const s = db.prepare('SELECT company_name, logo_path FROM company_settings WHERE id = 1').get();
  sendJson(res, 200, s || { company_name: 'PHI Group Holdings Ltd', logo_path: '' });
});
route('GET', '/api/company-settings', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  const s = db.prepare('SELECT * FROM company_settings WHERE id = 1').get();
  sendJson(res, 200, s);
});
route('PUT', '/api/company-settings', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO or Super Admin can change company settings' });
  const { company_name, address, phone, email, tin, currency_symbol, booking_validity_days } = body;
  db.prepare(`UPDATE company_settings SET
    company_name = COALESCE(?, company_name), address = COALESCE(?, address),
    phone = COALESCE(?, phone), email = COALESCE(?, email), tin = COALESCE(?, tin),
    currency_symbol = COALESCE(?, currency_symbol),
    booking_validity_days = COALESCE(?, booking_validity_days),
    updated_at = datetime('now')
    WHERE id = 1`).run(company_name ?? null, address ?? null, phone ?? null, email ?? null, tin ?? null,
      currency_symbol ?? null, booking_validity_days ?? null);
  workflow.logAudit('Settings', 'company_settings', '1', 'update', 'Updated company settings', user.id);
  sendJson(res, 200, db.prepare('SELECT * FROM company_settings WHERE id = 1').get());
});
route('POST', '/api/company-settings/logo', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  if (user.role_level < 90) return sendJson(res, 403, { error: 'Only CFO or Super Admin can change the company logo' });
  const { data_url } = body; // e.g. "data:image/png;base64,AAAA..."
  if (!data_url || !data_url.startsWith('data:image/')) return sendJson(res, 400, { error: 'Invalid image data' });
  const match = data_url.match(/^data:image\/(png|jpeg|jpg|svg\+xml|webp);base64,(.+)$/);
  if (!match) return sendJson(res, 400, { error: 'Unsupported image format. Use PNG, JPG, SVG or WEBP.' });
  let ext = match[1] === 'svg+xml' ? 'svg' : match[1];
  if (ext === 'jpeg') ext = 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) return sendJson(res, 400, { error: 'Logo image must be under 2MB' });

  const uploadsDir = path.join(PUBLIC_DIR, 'uploads');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  // Remove any previous logo files
  fs.readdirSync(uploadsDir).filter(f => f.startsWith('logo.')).forEach(f => fs.unlinkSync(path.join(uploadsDir, f)));
  const filename = `logo.${ext}`;
  fs.writeFileSync(path.join(uploadsDir, filename), buf);

  const logoPath = `/uploads/${filename}?v=${Date.now()}`;
  db.prepare(`UPDATE company_settings SET logo_path = ?, updated_at = datetime('now') WHERE id = 1`).run(logoPath);
  workflow.logAudit('Settings', 'company_settings', '1', 'update', 'Uploaded new company logo', user.id);
  sendJson(res, 200, { logo_path: logoPath });
});

// ── VOUCHERS ──
route('GET', '/api/vouchers', async (req, res, p, query) => {
  const user = requireAuth(req, res); if (!user) return;
  const { status, type, entity_id } = query;
  let q = `SELECT v.*, u.full_name AS created_by_name, e.code AS entity_code, e.name AS entity_name FROM vouchers v LEFT JOIN users u ON u.id = v.created_by LEFT JOIN entities e ON e.id = v.entity_id WHERE 1=1`;
  const params = [];
  if (status)    { q += ' AND v.status = ?';      params.push(status); }
  if (type)      { q += ' AND v.voucher_type = ?'; params.push(type); }
  if (entity_id) { q += ' AND v.entity_id = ?';   params.push(entity_id); }
  q += ' ORDER BY v.id DESC';
  sendJson(res, 200, db.prepare(q).all(...params));
});

route('GET', '/api/vouchers/:id', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  const v = workflow.getVoucherWithStatus(p.id);
  if (!v) return sendJson(res, 404, { error: 'Not found' });
  // Attach entity info
  const entity = v.entity_id ? db.prepare('SELECT id, code, name FROM entities WHERE id = ?').get(v.entity_id) : null;
  const lines = db.prepare(`
    SELECT vl.*, l.code AS ledger_code, l.name AS ledger_name,
           cc.code AS cc_code, cc.name AS cc_name,
           pr.code AS project_code, pr.name AS project_name
    FROM voucher_lines vl
    LEFT JOIN ledgers l ON l.id = vl.ledger_id
    LEFT JOIN cost_centers cc ON cc.id = vl.cost_center_id
    LEFT JOIN projects pr ON pr.id = vl.project_id
    WHERE vl.voucher_id = ? ORDER BY vl.line_no
  `).all(p.id);
  sendJson(res, 200, { ...v, entity, lines });
});

route('POST', '/api/vouchers', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { voucher_type, voucher_date, fiscal_year, company, branch, entity_id, cost_center_id, reference_no, narration, lines } = body;
  if (!voucher_type || !voucher_date) return sendJson(res, 400, { error: 'voucher_type and voucher_date are required' });
  if (!Array.isArray(lines) || lines.length < 2) return sendJson(res, 400, { error: 'At least 2 journal lines are required' });

  let totalDebit = 0, totalCredit = 0;
  for (const l of lines) { totalDebit += Number(l.debit) || 0; totalCredit += Number(l.credit) || 0; }

  const voucherNo = nextVoucherNo(voucher_type);
  const r = db.prepare(`
    INSERT INTO vouchers (voucher_no, voucher_type, voucher_date, fiscal_year, company, branch, entity_id, cost_center_id, reference_no, narration, total_debit, total_credit, status, created_by)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'draft',?)
  `).run(voucherNo, voucher_type, voucher_date, fiscal_year || '', company || '', branch || '', entity_id || null, cost_center_id || null, reference_no || '', narration || '', totalDebit, totalCredit, user.id);

  const voucherId = r.lastInsertRowid;
  const insLine = db.prepare(`
    INSERT INTO voucher_lines (voucher_id, line_no, ledger_id, sub_ledger, cost_center_id, project_id, description, debit, credit)
    VALUES (?,?,?,?,?,?,?,?,?)
  `);
  lines.forEach((l, i) => {
    insLine.run(voucherId, i + 1, l.ledger_id || null, l.sub_ledger || '', l.cost_center_id || null, l.project_id || null, l.description || '', Number(l.debit) || 0, Number(l.credit) || 0);
  });

  workflow.logAudit('Voucher', 'voucher', voucherNo, 'create', `Created ${voucher_type} voucher ${voucherNo} (draft) — Dr ${totalDebit} / Cr ${totalCredit}`, user.id);
  sendJson(res, 200, { id: Number(voucherId), voucher_no: voucherNo, total_debit: totalDebit, total_credit: totalCredit, balanced: totalDebit === totalCredit });
});

route('PUT', '/api/vouchers/:id', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const v = db.prepare('SELECT * FROM vouchers WHERE id = ?').get(p.id);
  if (!v) return sendJson(res, 404, { error: 'Not found' });
  if (!['draft', 'returned'].includes(v.status)) return sendJson(res, 400, { error: `Cannot edit voucher with status '${v.status}'` });

  const { voucher_date, fiscal_year, company, branch, entity_id, cost_center_id, reference_no, narration, lines } = body;
  let totalDebit = v.total_debit, totalCredit = v.total_credit;
  if (Array.isArray(lines)) {
    totalDebit = 0; totalCredit = 0;
    for (const l of lines) { totalDebit += Number(l.debit) || 0; totalCredit += Number(l.credit) || 0; }
    db.prepare('DELETE FROM voucher_lines WHERE voucher_id = ?').run(p.id);
    const insLine = db.prepare(`
      INSERT INTO voucher_lines (voucher_id, line_no, ledger_id, sub_ledger, cost_center_id, project_id, description, debit, credit)
      VALUES (?,?,?,?,?,?,?,?,?)
    `);
    lines.forEach((l, i) => {
      insLine.run(p.id, i + 1, l.ledger_id || null, l.sub_ledger || '', l.cost_center_id || null, l.project_id || null, l.description || '', Number(l.debit) || 0, Number(l.credit) || 0);
    });
  }

  db.prepare(`
    UPDATE vouchers SET voucher_date=COALESCE(?,voucher_date), fiscal_year=COALESCE(?,fiscal_year),
      company=COALESCE(?,company), branch=COALESCE(?,branch), entity_id=COALESCE(?,entity_id),
      cost_center_id=?, reference_no=COALESCE(?,reference_no),
      narration=COALESCE(?,narration), total_debit=?, total_credit=?, updated_at=datetime('now')
    WHERE id=?
  `).run(voucher_date ?? null, fiscal_year ?? null, company ?? null, branch ?? null, entity_id ?? null, cost_center_id || null, reference_no ?? null, narration ?? null, totalDebit, totalCredit, p.id);

  workflow.logAudit('Voucher', 'voucher', v.voucher_no, 'update', `Edited voucher ${v.voucher_no}`, user.id);
  sendJson(res, 200, { ok: true, total_debit: totalDebit, total_credit: totalCredit, balanced: totalDebit === totalCredit });
});

route('POST', '/api/vouchers/:id/submit', async (req, res, p) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, workflow.submitVoucher(p.id, user.id)); }
  catch (e) { sendJson(res, 400, { error: e.message }); }
});

route('POST', '/api/vouchers/:id/action', async (req, res, p, q, body) => {
  const user = requireAuth(req, res); if (!user) return;
  const { action, comment } = body;
  try { sendJson(res, 200, workflow.actOnVoucher(p.id, user.id, action, comment)); }
  catch (e) { sendJson(res, 400, { error: e.message }); }
});

route('GET', '/api/approval-queue', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  const voucherQueue = workflow.getApprovalQueueForUser(user.id);
  const masterQueue = masterWF.getMasterQueueForUser(user.id);
  sendJson(res, 200, { vouchers: voucherQueue, masterData: masterQueue });
});

// ════════════════════════════════════════════════════════════
// REPORTS
// ════════════════════════════════════════════════════════════
route('GET', '/api/reports/trial-balance', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.trialBalance(q.from, q.to, q.cost_center_id, q.project_id, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/balance-sheet', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.balanceSheet(q.as_of, q.from, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/income-statement', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.incomeStatement(q.from, q.to, q.cost_center_id, q.project_id, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/cash-flow', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.cashFlow(q.from, q.to, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/ledger-statement', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.ledgerStatement(q.ledger_id, q.from, q.to, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/customer-ar', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.customerAR(q.customer_id, q.from, q.to, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/supplier-ap', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.supplierAP(q.supplier_id, q.from, q.to, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/cost-center', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.costCenterReport(q.cost_center_id, q.from, q.to, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/project', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.projectReport(q.project_id, q.from, q.to, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});
route('GET', '/api/reports/voucher-register', async (req, res, p, q) => {
  const user = requireAuth(req, res); if (!user) return;
  try { sendJson(res, 200, reports.voucherRegister(q.from, q.to, q.voucher_type, q.entity_id)); }
  catch(e) { sendJson(res, 500, { error: e.message }); }
});

// ── AUDIT ──
route('GET', '/api/audit', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  sendJson(res, 200, db.prepare(`
    SELECT a.*, u.full_name AS user_name
    FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
    ORDER BY a.id DESC LIMIT 500
  `).all());
});

// ── DASHBOARD ──
route('GET', '/api/dashboard', async (req, res) => {
  const user = requireAuth(req, res); if (!user) return;
  const counts = db.prepare(`SELECT status, COUNT(*) AS c FROM vouchers GROUP BY status`).all();
  const totals = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status='posted' THEN total_credit ELSE 0 END),0) AS posted_credit,
      COALESCE(SUM(CASE WHEN status='posted' THEN total_debit ELSE 0 END),0) AS posted_debit
    FROM vouchers
  `).get();
  const voucherQueue = workflow.getApprovalQueueForUser(user.id);
  const masterQueue = masterWF.getMasterQueueForUser(user.id);
  const pendingForMe = voucherQueue.length + masterQueue.length;
  sendJson(res, 200, { counts, totals, pendingForMe });
});

// ════════════════ EXECUTIVE DASHBOARD API ════════════════════
route('GET', '/api/executive-dashboard', async (req, res, p, query) => {
  const user = requireAuth(req, res); if (!user) return;

  try {
    // ── 1. Cash & Bank Balances (using correct schema columns) ──
    const cashBankRows = db.prepare(`
      SELECT l.id, l.name, l.code, COALESCE(l.opening_balance,0) AS opening_balance,
        COALESCE(SUM(CASE WHEN vl.debit  > 0 AND v.status='posted' THEN vl.debit  ELSE 0 END),0) AS total_dr,
        COALESCE(SUM(CASE WHEN vl.credit > 0 AND v.status='posted' THEN vl.credit ELSE 0 END),0) AS total_cr
      FROM ledgers l
      LEFT JOIN voucher_lines vl ON vl.ledger_id = l.id
      LEFT JOIN vouchers v ON v.id = vl.voucher_id
      WHERE l.status='active' AND (LOWER(l.name) LIKE '%cash%' OR LOWER(l.name) LIKE '%bank%')
      GROUP BY l.id
    `).all();
    let totalCash = 0, totalBank = 0;
    cashBankRows.forEach(r => {
      const bal = r.opening_balance + r.total_dr - r.total_cr;
      if (r.name.toLowerCase().includes('cash')) totalCash += bal;
      else totalBank += bal;
    });

    // ── 2. Total AR (Receivable) ──
    const arRows = db.prepare(`
      SELECT COALESCE(SUM(l.opening_balance),0) AS ob,
        COALESCE(SUM(CASE WHEN vl.debit  > 0 AND v.status='posted' THEN vl.debit  ELSE 0 END),0) AS dr,
        COALESCE(SUM(CASE WHEN vl.credit > 0 AND v.status='posted' THEN vl.credit ELSE 0 END),0) AS cr
      FROM ledgers l
      LEFT JOIN voucher_lines vl ON vl.ledger_id = l.id
      LEFT JOIN vouchers v ON v.id = vl.voucher_id
      WHERE l.status='active' AND l.code LIKE 'AR-%'
    `).get();
    const totalAR = (arRows.ob||0) + (arRows.dr||0) - (arRows.cr||0);

    // ── 3. Total AP (Payable) ──
    const apRows = db.prepare(`
      SELECT COALESCE(SUM(l.opening_balance),0) AS ob,
        COALESCE(SUM(CASE WHEN vl.debit  > 0 AND v.status='posted' THEN vl.debit  ELSE 0 END),0) AS dr,
        COALESCE(SUM(CASE WHEN vl.credit > 0 AND v.status='posted' THEN vl.credit ELSE 0 END),0) AS cr
      FROM ledgers l
      LEFT JOIN voucher_lines vl ON vl.ledger_id = l.id
      LEFT JOIN vouchers v ON v.id = vl.voucher_id
      WHERE l.status='active' AND l.code LIKE 'AP-%'
    `).get();
    const totalAP = (apRows.ob||0) + (apRows.cr||0) - (apRows.dr||0);

    // ── 4. Monthly Revenue vs Expense (last 6 months) ──
    const monthlyData = db.prepare(`
      SELECT strftime('%Y-%m', v.voucher_date) AS month,
        COALESCE(SUM(CASE WHEN l.code LIKE '4%' AND vl.credit > 0 THEN vl.credit ELSE 0 END),0) AS revenue,
        COALESCE(SUM(CASE WHEN (l.code LIKE '5%' OR l.code LIKE '6%' OR l.code LIKE '8%') AND vl.debit > 0 THEN vl.debit ELSE 0 END),0) AS expense
      FROM vouchers v
      JOIN voucher_lines vl ON vl.voucher_id = v.id
      JOIN ledgers l ON l.id = vl.ledger_id
      WHERE v.status='posted' AND v.voucher_date >= date('now','-6 months')
      GROUP BY month ORDER BY month
    `).all();

    // ── 5. Cost Breakdown by Category (Pie) ──
    const costBreakdown = db.prepare(`
      SELECT
        CASE
          WHEN LOWER(l.name) LIKE '%salary%' OR LOWER(l.name) LIKE '%payroll%' THEN 'Salary & HR'
          WHEN LOWER(l.name) LIKE '%depreci%' THEN 'Depreciation'
          WHEN LOWER(l.name) LIKE '%material%' OR LOWER(l.name) LIKE '%construction%' THEN 'Construction'
          WHEN l.code LIKE '6%' THEN 'Finance Cost'
          WHEN l.code LIKE '8%' THEN 'Other Expense'
          ELSE 'Operating Expense'
        END AS category,
        COALESCE(SUM(vl.debit),0) AS total
      FROM vouchers v
      JOIN voucher_lines vl ON vl.voucher_id = v.id
      JOIN ledgers l ON l.id = vl.ledger_id
      WHERE v.status='posted' AND vl.debit > 0
        AND (l.code LIKE '5%' OR l.code LIKE '6%' OR l.code LIKE '8%')
      GROUP BY category HAVING total > 0 ORDER BY total DESC
    `).all();

    // ── 6. Project P&L Matrix ──
    const projects = db.prepare(`SELECT id, name, code, budget, cost_center_id FROM projects WHERE status != 'archived'`).all();
    const projectPL = projects.map(proj => {
      const ccId = proj.cost_center_id || null;
      const pid  = proj.id || null;
      let rev = 0, exp = 0;
      try {
        if (ccId !== null) {
          const income = db.prepare(`
            SELECT COALESCE(SUM(vl.credit),0) AS total FROM vouchers v
            JOIN voucher_lines vl ON vl.voucher_id=v.id
            JOIN ledgers l ON l.id=vl.ledger_id
            WHERE v.status='posted' AND vl.credit > 0 AND l.code LIKE '4%'
              AND (v.cost_center_id = ? OR vl.cost_center_id = ? OR vl.project_id = ?)
          `).get(ccId, ccId, pid);
          const cost = db.prepare(`
            SELECT COALESCE(SUM(vl.debit),0) AS total FROM vouchers v
            JOIN voucher_lines vl ON vl.voucher_id=v.id
            JOIN ledgers l ON l.id=vl.ledger_id
            WHERE v.status='posted' AND vl.debit > 0
              AND (l.code LIKE '5%' OR l.code LIKE '6%' OR l.code LIKE '8%')
              AND (v.cost_center_id = ? OR vl.cost_center_id = ? OR vl.project_id = ?)
          `).get(ccId, ccId, pid);
          rev = income.total||0; exp = cost.total||0;
        } else {
          // No cost center — match by project_id only
          const income = db.prepare(`
            SELECT COALESCE(SUM(vl.credit),0) AS total FROM vouchers v
            JOIN voucher_lines vl ON vl.voucher_id=v.id
            JOIN ledgers l ON l.id=vl.ledger_id
            WHERE v.status='posted' AND vl.credit > 0 AND l.code LIKE '4%' AND vl.project_id = ?
          `).get(pid);
          const cost = db.prepare(`
            SELECT COALESCE(SUM(vl.debit),0) AS total FROM vouchers v
            JOIN voucher_lines vl ON vl.voucher_id=v.id
            JOIN ledgers l ON l.id=vl.ledger_id
            WHERE v.status='posted' AND vl.debit > 0
              AND (l.code LIKE '5%' OR l.code LIKE '6%' OR l.code LIKE '8%') AND vl.project_id = ?
          `).get(pid);
          rev = income.total||0; exp = cost.total||0;
        }
      } catch(e) { rev = 0; exp = 0; }
      return { name: proj.name, code: proj.code, budget: proj.budget||0, revenue: rev, expense: exp, profit: rev-exp, margin: rev>0?((rev-exp)/rev*100):0 };
    });

    // ── 7. AR Ageing ──
    const arAgeing = db.prepare(`
      SELECT c.name AS customer,
        COALESCE(SUM(CASE WHEN CAST(julianday('now')-julianday(v.voucher_date) AS INTEGER) <= 30 AND vl.debit > 0 THEN vl.debit ELSE 0 END),0) AS d0_30,
        COALESCE(SUM(CASE WHEN CAST(julianday('now')-julianday(v.voucher_date) AS INTEGER) BETWEEN 31 AND 60 AND vl.debit > 0 THEN vl.debit ELSE 0 END),0) AS d31_60,
        COALESCE(SUM(CASE WHEN CAST(julianday('now')-julianday(v.voucher_date) AS INTEGER) BETWEEN 61 AND 90 AND vl.debit > 0 THEN vl.debit ELSE 0 END),0) AS d61_90,
        COALESCE(SUM(CASE WHEN CAST(julianday('now')-julianday(v.voucher_date) AS INTEGER) > 90 AND vl.debit > 0 THEN vl.debit ELSE 0 END),0) AS d90plus
      FROM customers c
      JOIN ledgers l ON l.party_id=c.id AND l.party_type='customer'
      JOIN voucher_lines vl ON vl.ledger_id=l.id
      JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted'
      GROUP BY c.id HAVING (d0_30+d31_60+d61_90+d90plus)>0
      ORDER BY (d0_30+d31_60+d61_90+d90plus) DESC LIMIT 10
    `).all();

    // ── 8. Budget vs Actual ──
    const budgetVsActual = projectPL.filter(p => p.budget > 0 || p.expense > 0).slice(0, 6);

    // ── 9. Unit Stats ──
    const unitStats = db.prepare(`
      SELECT COUNT(*) AS total,
        SUM(CASE WHEN status='available' THEN 1 ELSE 0 END) AS available,
        SUM(CASE WHEN status='booked'    THEN 1 ELSE 0 END) AS booked,
        SUM(CASE WHEN status='sold'      THEN 1 ELSE 0 END) AS sold,
        SUM(CASE WHEN status='reserved'  THEN 1 ELSE 0 END) AS reserved
      FROM project_units
    `).get();

    // ── 10. Collection Efficiency ──
    const collEff = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN voucher_type='RV' AND status='posted' THEN total_debit ELSE 0 END),0) AS collected,
        COALESCE(SUM(CASE WHEN voucher_type='RV' THEN total_debit ELSE 0 END),0) AS total_invoiced
      FROM vouchers
    `).get();

    const totalRevenue = monthlyData.reduce((a,r)=>a+r.revenue,0);
    const totalExpense = monthlyData.reduce((a,r)=>a+r.expense,0);

    sendJson(res, 200, {
      kpi: { totalCash, totalBank, totalAR, totalAP,
             netWorkingCapital: (totalCash+totalBank+totalAR) - totalAP,
             quickRatio: totalAP > 0 ? ((totalCash+totalBank+totalAR)/totalAP) : null },
      monthlyData, costBreakdown, projectPL, arAgeing, budgetVsActual, unitStats,
      collectionEfficiency: collEff,
      totals: { revenue: totalRevenue, expense: totalExpense, netProfit: totalRevenue-totalExpense }
    });

  } catch(err) {
    console.error('Executive Dashboard error:', err);
    sendJson(res, 500, { error: err.message });
  }
});

// ════════════════════════════════════════════════════════════
const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://${req.headers.host}`);
    const pathname = decodeURIComponent(u.pathname);
    const query = Object.fromEntries(u.searchParams.entries());

    if (pathname.startsWith('/api/')) {
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = pathname.match(r.regex);
        if (!m) continue;
        const params = {};
        r.paramNames.forEach((name, i) => params[name] = m[i + 1]);
        const body = (req.method === 'POST' || req.method === 'PUT') ? await readBody(req) : {};
        return await r.handler(req, res, params, query, body);
      }
      return sendJson(res, 404, { error: 'API route not found' });
    }

    // Serve floor plan images from data/uploads/
    if (pathname.startsWith('/data-uploads/')) {
      const fname = path.basename(pathname);
      const fpath = path.join(__dirname, '..', 'data', 'uploads', fname);
      if (!fpath.startsWith(path.join(__dirname, '..', 'data', 'uploads'))) {
        res.writeHead(403); res.end('Forbidden'); return;
      }
      fs.readFile(fpath, (err, data) => {
        if (err) { res.writeHead(404); res.end('Not found'); return; }
        const ext = path.extname(fname).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        res.end(data);
      });
      return;
    }

    serveStatic(req, res, pathname);
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { error: 'Internal server error', detail: e.message });
  }
});

server.listen(PORT, () => {
  console.log(`\n  ════════════════════════════════════════════════════`);
  console.log(`   PHI Group ERP server running at http://localhost:${PORT}`);
  console.log(`  ════════════════════════════════════════════════════\n`);
  console.log(`  Login credentials:`);
  console.log(`   CFO            : admin / admin123`);
  console.log(`   Super Admin    : super / super123`);
  console.log(`   Finance Manager: fmgr  / fmgr123`);
  console.log(`   Accountant     : acct  / acct123`);
  console.log(`   Sales Manager  : sales / sales123`);
  console.log(`   Viewer         : viewer / view123\n`);
});
