'use strict';
const { db } = require('./db');
const { roleSatisfies, logAudit } = require('./workflow');

// Map record_type -> table info
const TABLES = {
  coa:         { table: 'coa',         statusCol: 'status',          label: 'Chart of Account' },
  ledger:      { table: 'ledgers',     statusCol: 'status',          label: 'Ledger' },
  cost_center: { table: 'cost_centers',statusCol: 'status',          label: 'Cost Center' },
  customer:    { table: 'customers',   statusCol: 'status',          label: 'Customer' },
  supplier:    { table: 'suppliers',   statusCol: 'status',          label: 'Supplier' },
  project:     { table: 'projects',    statusCol: 'approval_status', label: 'Project' },
};

// Map record_type -> approval_rules.voucher_type candidates (most specific first)
const RULE_TYPES = {
  coa:         ['MASTER_COA',         'MASTER_ALL'],
  ledger:      ['MASTER_LEDGER',      'MASTER_ALL'],
  cost_center: ['MASTER_COST_CENTER', 'MASTER_ALL'],
  customer:    ['MASTER_CUSTOMER',    'MASTER_ALL'],
  supplier:    ['MASTER_SUPPLIER',    'MASTER_ALL'],
  project:     ['MASTER_PROJECT',     'MASTER_ALL'],
};

function findMasterRule(recordType) {
  const candidates = RULE_TYPES[recordType] || ['MASTER_ALL'];
  for (const vt of candidates) {
    const rule = db.prepare(`
      SELECT * FROM approval_rules
      WHERE active = 1 AND voucher_type = ?
      ORDER BY priority DESC LIMIT 1
    `).get(vt);
    if (rule) return rule;
  }
  return null;
}

function getRecord(recordType, id) {
  const t = TABLES[recordType];
  if (!t) throw new Error(`Unknown record type: ${recordType}`);
  return db.prepare(`SELECT * FROM "${t.table}" WHERE id = ?`).get(id);
}

function getStatusCol(recordType) {
  return TABLES[recordType]?.statusCol || 'status';
}

function getSteps(rule) {
  return JSON.parse(rule.steps_json);
}

/**
 * Submit a newly-created master data record into the approval chain.
 * If no rule found, activates immediately (bypass).
 */
function submitMasterRecord(recordType, recordId, userId, label) {
  const t = TABLES[recordType];
  if (!t) throw new Error(`Unknown record type: ${recordType}`);
  const rule = findMasterRule(recordType);
  const statusCol = getStatusCol(recordType);

  if (!rule) {
    // No rule configured — auto-approve (activate immediately)
    db.prepare(`UPDATE "${t.table}" SET "${statusCol}" = 'active' WHERE id = ?`).run(recordId);
    logAudit(t.label, recordType, String(recordId), 'auto-approve', `No approval rule configured — activated immediately`, userId);
    return { status: 'active', chain: [] };
  }

  db.prepare(`UPDATE "${t.table}" SET "${statusCol}" = 'pending', current_step = 1, rule_id = ? WHERE id = ?`)
    .run(rule.id, recordId);

  db.prepare(`INSERT INTO master_approval_actions (record_type, record_id, step_index, role_required, action, user_id) VALUES (?,?,?,?,?,?)`)
    .run(recordType, recordId, 0, 'N/A', 'submit', userId);

  const steps = getSteps(rule);
  logAudit(t.label, recordType, String(recordId), 'submit', `"${label}" submitted for approval via rule "${rule.name}"`, userId);
  return getMasterRecordStatus(recordType, recordId);
}

/**
 * Approve / Reject a pending master data record at its current step.
 */
function actOnMasterRecord(recordType, recordId, userId, action, comment = '') {
  const t = TABLES[recordType];
  if (!t) throw new Error(`Unknown record type: ${recordType}`);
  const statusCol = getStatusCol(recordType);
  const rec = getRecord(recordType, recordId);
  if (!rec) throw new Error(`${t.label} not found`);

  const recStatus = rec[statusCol];
  if (recStatus !== 'pending') throw new Error(`${t.label} is not pending approval (status: ${recStatus})`);
  if (!rec.rule_id) throw new Error(`${t.label} has no approval rule attached`);

  const rule = db.prepare('SELECT * FROM approval_rules WHERE id = ?').get(rec.rule_id);
  const steps = getSteps(rule);
  const stepIdx = rec.current_step;
  if (stepIdx < 1 || stepIdx > steps.length) throw new Error(`No pending step found`);

  const step = steps[stepIdx - 1];
  const user = db.prepare(`
    SELECT u.*, r.name AS role_name, r.level AS role_level
    FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?
  `).get(userId);
  if (!user) throw new Error('User not found');

  if (!roleSatisfies({ name: user.role_name, level: user.role_level }, step.role)) {
    throw new Error(`You do not have permission to ${action} this ${t.label} at step "${step.label}" (requires: ${step.role})`);
  }
  if (!['approve', 'reject'].includes(action)) throw new Error('Invalid action — use approve or reject');

  db.prepare(`INSERT INTO master_approval_actions (record_type, record_id, step_index, role_required, action, comment, user_id) VALUES (?,?,?,?,?,?,?)`)
    .run(recordType, recordId, stepIdx, step.role, action, comment, userId);

  if (action === 'reject') {
    db.prepare(`UPDATE "${t.table}" SET "${statusCol}" = 'rejected' WHERE id = ?`).run(recordId);
    logAudit(t.label, recordType, String(recordId), 'reject', `Rejected at "${step.label}" by ${user.full_name}: ${comment || '(no comment)'}`, userId);
  } else {
    const nextStep = stepIdx + 1;
    if (nextStep > steps.length) {
      db.prepare(`UPDATE "${t.table}" SET "${statusCol}" = 'active', current_step = ? WHERE id = ?`).run(nextStep, recordId);
      logAudit(t.label, recordType, String(recordId), 'activate', `Final approval by ${user.full_name} at "${step.label}" — record is now active`, userId);

      // If it's a customer/supplier being activated — also activate any pending sub-ledgers
      if (recordType === 'customer' || recordType === 'supplier') {
        const pending = db.prepare(`SELECT id FROM ledgers WHERE party_type = ? AND party_id = ? AND status = 'pending'`)
          .all(recordType, recordId);
        for (const lg of pending) {
          db.prepare(`UPDATE ledgers SET status = 'active' WHERE id = ?`).run(lg.id);
          logAudit('Ledger', 'ledger', String(lg.id), 'activate', `Auto-activated with parent ${t.label} #${recordId}`, userId);
        }
      }
    } else {
      db.prepare(`UPDATE "${t.table}" SET current_step = ? WHERE id = ?`).run(nextStep, recordId);
      logAudit(t.label, recordType, String(recordId), 'approve', `Approved at "${step.label}" by ${user.full_name} — moved to "${steps[nextStep-1].label}"`, userId);
    }
  }
  return getMasterRecordStatus(recordType, recordId);
}

/**
 * Get record + approval chain status + history.
 */
function getMasterRecordStatus(recordType, recordId) {
  const t = TABLES[recordType];
  const rec = getRecord(recordType, recordId);
  if (!rec) return null;
  const statusCol = getStatusCol(recordType);
  let chain = [];
  if (rec.rule_id) {
    const rule = db.prepare('SELECT * FROM approval_rules WHERE id = ?').get(rec.rule_id);
    if (rule) {
      const recStatus = rec[statusCol];
      chain = getSteps(rule).map((s, i) => ({
        index: i + 1, role: s.role, label: s.label,
        done: rec.current_step > i + 1 || recStatus === 'active',
        current: rec.current_step === i + 1 && recStatus === 'pending',
      }));
    }
  }
  const history = db.prepare(`
    SELECT a.*, u.full_name AS user_name
    FROM master_approval_actions a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.record_type = ? AND a.record_id = ? ORDER BY a.id ASC
  `).all(recordType, recordId);
  return { ...rec, approvalStatus: rec[statusCol], chain, history };
}

/**
 * Get all pending master data records where the given user's role can act.
 */
function getMasterQueueForUser(userId) {
  const user = db.prepare(`
    SELECT u.*, r.name AS role_name, r.level AS role_level
    FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?
  `).get(userId);
  if (!user) return [];
  const userRole = { name: user.role_name, level: user.role_level };

  const results = [];
  for (const [recordType, info] of Object.entries(TABLES)) {
    const statusCol = info.statusCol;
    const pending = db.prepare(`SELECT * FROM "${info.table}" WHERE "${statusCol}" = 'pending'`).all();
    for (const rec of pending) {
      if (!rec.rule_id) continue;
      const rule = db.prepare('SELECT * FROM approval_rules WHERE id = ?').get(rec.rule_id);
      if (!rule) continue;
      const steps = getSteps(rule);
      const step = steps[rec.current_step - 1];
      if (!step) continue;
      if (roleSatisfies(userRole, step.role)) {
        results.push({
          recordType,
          recordLabel: info.label,
          id: rec.id,
          code: rec.code,
          name: rec.name,
          currentStepLabel: step.label,
          currentStepRole: step.role,
          totalSteps: steps.length,
          currentStep: rec.current_step,
          approvalStatus: rec[statusCol],
        });
      }
    }
  }
  return results;
}

module.exports = { submitMasterRecord, actOnMasterRecord, getMasterRecordStatus, getMasterQueueForUser, findMasterRule };
