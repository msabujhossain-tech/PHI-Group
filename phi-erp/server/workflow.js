'use strict';
const { db } = require('./db');

/**
 * Find the best-matching approval rule for a voucher type & amount.
 * Rules with voucher_type matching exactly take priority over 'ALL'.
 * Among matches, highest `priority` wins.
 */
function findRule(voucherType, amount) {
  const rules = db.prepare(`
    SELECT * FROM approval_rules
    WHERE active = 1
      AND (voucher_type = ? OR voucher_type = 'ALL')
      AND min_amount <= ?
      AND (max_amount IS NULL OR max_amount >= ?)
    ORDER BY (voucher_type = ?) DESC, priority DESC
    LIMIT 1
  `).get(voucherType, amount, amount, voucherType);
  return rules || null;
}

function getSteps(rule) {
  return JSON.parse(rule.steps_json);
}

/**
 * Role hierarchy check: does a user's role satisfy the role required
 * for a given step? We allow same role OR any role with higher `level`
 * to act on behalf of a lower-required step (escalation), but exact
 * match is preferred. Super Admin (level 100) can act at any step.
 */
function roleSatisfies(userRole, requiredRoleName) {
  if (!userRole) return false;
  if (userRole.name === requiredRoleName) return true;
  if (userRole.name === 'Super Admin') return true;
  const required = db.prepare('SELECT * FROM roles WHERE name = ?').get(requiredRoleName);
  if (!required) return false;
  // allow a strictly higher-authority role to also approve (escalation)
  return userRole.level > required.level;
}

/**
 * Submit a voucher into the approval chain.
 * Determines the rule based on voucher_type + total amount,
 * sets status='pending', current_step=1 (1-indexed: first step pending).
 */
function submitVoucher(voucherId, userId) {
  const v = db.prepare('SELECT * FROM vouchers WHERE id = ?').get(voucherId);
  if (!v) throw new Error('Voucher not found');
  if (v.status !== 'draft' && v.status !== 'returned') {
    throw new Error(`Cannot submit a voucher with status '${v.status}'`);
  }

  const amount = Math.max(v.total_debit, v.total_credit);
  if (v.total_debit !== v.total_credit) {
    throw new Error('Voucher is not balanced — total debit must equal total credit');
  }
  if (amount <= 0) {
    throw new Error('Voucher has no amount — add journal lines before submitting');
  }

  const rule = findRule(v.voucher_type, amount);
  if (!rule) throw new Error('No approval rule configured for this voucher type/amount');

  db.prepare(`
    UPDATE vouchers SET status = 'pending', current_step = 1, rule_id = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(rule.id, voucherId);

  db.prepare(`
    INSERT INTO approval_actions (voucher_id, step_index, role_required, action, user_id)
    VALUES (?, 0, 'N/A', 'submit', ?)
  `).run(voucherId, userId);

  logAudit('Voucher', 'voucher', v.voucher_no, 'submit', `Submitted for approval (rule: ${rule.name})`, userId);

  return getVoucherWithStatus(voucherId);
}

/**
 * Process an approval action (approve / reject / return) on the
 * current pending step of a voucher, by a given user.
 */
function actOnVoucher(voucherId, userId, action, comment = '') {
  const v = db.prepare('SELECT * FROM vouchers WHERE id = ?').get(voucherId);
  if (!v) throw new Error('Voucher not found');
  if (v.status !== 'pending') throw new Error(`Voucher is not pending approval (status: ${v.status})`);
  if (!v.rule_id) throw new Error('Voucher has no approval rule attached');

  const rule = db.prepare('SELECT * FROM approval_rules WHERE id = ?').get(v.rule_id);
  const steps = getSteps(rule);
  const stepIdx = v.current_step; // 1-indexed
  if (stepIdx < 1 || stepIdx > steps.length) throw new Error('Voucher has no pending step');

  const step = steps[stepIdx - 1];

  const user = db.prepare(`
    SELECT u.*, r.name AS role_name, r.level AS role_level
    FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?
  `).get(userId);
  if (!user) throw new Error('User not found');

  const userRole = { name: user.role_name, level: user.role_level };
  if (!roleSatisfies(userRole, step.role)) {
    throw new Error(`You do not have permission to ${action} this voucher at step "${step.label}" (requires role: ${step.role})`);
  }

  if (!['approve', 'reject', 'return'].includes(action)) {
    throw new Error('Invalid action');
  }

  db.prepare(`
    INSERT INTO approval_actions (voucher_id, step_index, role_required, action, comment, user_id)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(voucherId, stepIdx, step.role, action, comment, userId);

  if (action === 'reject') {
    db.prepare(`UPDATE vouchers SET status = 'rejected', updated_at = datetime('now') WHERE id = ?`).run(voucherId);
    logAudit('Voucher', 'voucher', v.voucher_no, 'reject', `Rejected at step "${step.label}" by ${user.full_name}: ${comment || '(no comment)'}`, userId);
  } else if (action === 'return') {
    db.prepare(`UPDATE vouchers SET status = 'returned', current_step = 0, updated_at = datetime('now') WHERE id = ?`).run(voucherId);
    logAudit('Voucher', 'voucher', v.voucher_no, 'return', `Returned to drafter at step "${step.label}" by ${user.full_name}: ${comment || '(no comment)'}`, userId);
  } else if (action === 'approve') {
    const nextStep = stepIdx + 1;
    if (nextStep > steps.length) {
      // fully approved -> posted
      db.prepare(`UPDATE vouchers SET status = 'posted', current_step = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStep, voucherId);
      logAudit('Voucher', 'voucher', v.voucher_no, 'post', `Final approval by ${user.full_name} (${step.label}) — voucher posted to ledger`, userId);
    } else {
      db.prepare(`UPDATE vouchers SET status = 'pending', current_step = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStep, voucherId);
      logAudit('Voucher', 'voucher', v.voucher_no, 'approve', `Approved at step "${step.label}" by ${user.full_name} — moved to step "${steps[nextStep - 1].label}"`, userId);
    }
  }

  return getVoucherWithStatus(voucherId);
}

/**
 * Returns voucher plus a friendly description of where it stands
 * in the approval chain (chain steps, current step label, etc).
 */
function getVoucherWithStatus(voucherId) {
  const v = db.prepare('SELECT * FROM vouchers WHERE id = ?').get(voucherId);
  if (!v) return null;
  let chain = [];
  if (v.rule_id) {
    const rule = db.prepare('SELECT * FROM approval_rules WHERE id = ?').get(v.rule_id);
    chain = getSteps(rule).map((s, i) => ({
      index: i + 1,
      role: s.role,
      label: s.label,
      done: v.current_step > i + 1 || v.status === 'posted',
      current: v.current_step === i + 1 && v.status === 'pending'
    }));
  }
  const history = db.prepare(`
    SELECT a.*, u.full_name AS user_name
    FROM approval_actions a LEFT JOIN users u ON u.id = a.user_id
    WHERE a.voucher_id = ? ORDER BY a.id ASC
  `).all(voucherId);
  return { ...v, chain, history };
}

/**
 * Get all vouchers pending approval where the given user's role
 * can act on the current step (i.e., their personal approval queue).
 */
function getApprovalQueueForUser(userId) {
  const user = db.prepare(`
    SELECT u.*, r.name AS role_name, r.level AS role_level
    FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?
  `).get(userId);
  if (!user) return [];

  const pending = db.prepare(`SELECT * FROM vouchers WHERE status = 'pending'`).all();
  const result = [];
  for (const v of pending) {
    const rule = db.prepare('SELECT * FROM approval_rules WHERE id = ?').get(v.rule_id);
    if (!rule) continue;
    const steps = getSteps(rule);
    const step = steps[v.current_step - 1];
    if (!step) continue;
    if (roleSatisfies({ name: user.role_name, level: user.role_level }, step.role)) {
      result.push({ ...v, currentStepLabel: step.label, currentStepRole: step.role, totalSteps: steps.length });
    }
  }
  return result;
}

function logAudit(module, recordType, recordId, action, details, userId) {
  db.prepare(`
    INSERT INTO audit_log (module, record_type, record_id, action, details, user_id)
    VALUES (?,?,?,?,?,?)
  `).run(module, recordType, String(recordId), action, details, userId || null);
}

module.exports = {
  findRule,
  getSteps,
  submitVoucher,
  actOnVoucher,
  getVoucherWithStatus,
  getApprovalQueueForUser,
  logAudit,
  roleSatisfies,
};
