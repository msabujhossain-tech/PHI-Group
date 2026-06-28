'use strict';
/**
 * PHI Group ERP — Financial Reports Engine
 * Prepared as per IAS 1 (Financial Statements Presentation),
 * IAS 7 (Cash Flow Statements), and double-entry accounting standards.
 *
 * Key accounting principles applied:
 * - Assets = Liabilities + Equity (Balance Sheet equation)
 * - Net Profit flows into Retained Earnings (Equity)
 * - Cash Flow: Direct Method — actual cash & bank movements only
 * - Opening Balance: from ledger.opening_balance (set at system setup)
 * - Period movements: only from POSTED vouchers within the date range
 */

const { db } = require('./db');

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════
function dateFilter(alias, from, to) {
  const parts = [], params = [];
  if (from) { parts.push(`${alias} >= ?`); params.push(from); }
  if (to)   { parts.push(`${alias} <= ?`); params.push(to); }
  return { sql: parts.length ? 'AND ' + parts.join(' AND ') : '', params };
}
function ccFilter(alias, id)   { return id ? { sql: `AND ${alias} = ?`, params: [id] } : { sql:'', params:[] }; }
function projFilter(alias, id) { return id ? { sql: `AND ${alias} = ?`, params: [id] } : { sql:'', params:[] }; }
function entityFilter(id)      { return id ? { sql: 'AND v.entity_id = ?', params: [Number(id)] } : { sql:'', params:[] }; }

// Get ledger closing balance: opening_balance + all posted movements up to a date
function ledgerBalance(ledgerId, asOf) {
  const l = db.prepare('SELECT opening_balance, balance_type FROM ledgers WHERE id=?').get(ledgerId);
  if (!l) return 0;
  const df = dateFilter('v.voucher_date', null, asOf);
  const mv = db.prepare(`
    SELECT COALESCE(SUM(vl.debit),0) AS d, COALESCE(SUM(vl.credit),0) AS c
    FROM voucher_lines vl
    JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted' ${df.sql}
    WHERE vl.ledger_id=?
  `).get(...df.params, ledgerId);
  return l.opening_balance + mv.d - mv.c;
}

// ═══════════════════════════════════════════════════════════════
// 1. TRIAL BALANCE (IAS 1)
// Shows opening balance + period movements + closing balance for
// every active ledger. Closing Dr = Total Assets/Expenses side;
// Closing Cr = Total Liability/Equity/Income side.
// ═══════════════════════════════════════════════════════════════
function trialBalance(from, to, costCenterId, projectId, entityId) {
  const df = dateFilter('v.voucher_date', from, to);
  const cf = ccFilter('vl.cost_center_id', costCenterId);
  const pf = projFilter('vl.project_id', projectId);
  const ef = entityFilter(entityId);

  // Opening balance: sum of ALL posted vouchers BEFORE the from date
  const obDf = from ? { sql: 'AND v.voucher_date < ?', params: [from] } : { sql: '', params: [] };

  const rows = db.prepare(`
    SELECT
      l.id, l.code, l.name, l.balance_type, l.opening_balance,
      c.type AS account_type, c.code AS coa_code, c.name AS coa_name,
      COALESCE(SUM(CASE WHEN v.voucher_date >= ? AND v.voucher_date <= ? THEN vl.debit  ELSE 0 END),0) AS period_debit,
      COALESCE(SUM(CASE WHEN v.voucher_date >= ? AND v.voucher_date <= ? THEN vl.credit ELSE 0 END),0) AS period_credit,
      COALESCE(SUM(CASE WHEN (? IS NULL OR v.voucher_date < ?) THEN vl.debit  ELSE 0 END),0) AS pre_debit,
      COALESCE(SUM(CASE WHEN (? IS NULL OR v.voucher_date < ?) THEN vl.credit ELSE 0 END),0) AS pre_credit
    FROM ledgers l
    LEFT JOIN coa c ON c.id = l.coa_id
    LEFT JOIN voucher_lines vl ON vl.ledger_id = l.id
    LEFT JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted' ${ef.sql} ${cf.sql} ${pf.sql}
    WHERE l.status = 'active'
    GROUP BY l.id
    ORDER BY c.code, l.code
  `).all(
    from||'0000-01-01', to||'9999-12-31',
    from||'0000-01-01', to||'9999-12-31',
    from, from,
    from, from,
    ...ef.params, ...cf.params, ...pf.params
  );

  let totalDr = 0, totalCr = 0;
  const lines = rows.map(r => {
    // True opening = ledger.opening_balance + pre-period movements
    const trueOpening = r.opening_balance + r.pre_debit - r.pre_credit;
    // Closing = opening + period movements
    const closing = trueOpening + r.period_debit - r.period_credit;
    const closingDr = closing > 0 ? closing : 0;
    const closingCr = closing < 0 ? Math.abs(closing) : 0;
    totalDr += closingDr;
    totalCr += closingCr;
    return {
      ...r,
      opening_balance: trueOpening,
      period_debit: r.period_debit,
      period_credit: r.period_credit,
      closing, closingDr, closingCr
    };
  }).filter(r => r.opening_balance !== 0 || r.period_debit !== 0 || r.period_credit !== 0);

  return { lines, totalDr, totalCr, balanced: Math.abs(totalDr - totalCr) < 0.01 };
}

// ═══════════════════════════════════════════════════════════════
// 2. BALANCE SHEET (IAS 1 — Statement of Financial Position)
// Assets = Liabilities + Equity
// Equity includes: Paid-up Capital + Retained Earnings + Current Period Net Profit
// ═══════════════════════════════════════════════════════════════
function balanceSheet(asOf, from, entityId) {
  const ef = entityFilter(entityId);
  // All vouchers up to asOf date
  const df = dateFilter('v.voucher_date', null, asOf);

  // Get all ledgers with their net balance as of asOf
  const rows = db.prepare(`
    SELECT
      c.type AS account_type, c.code AS coa_code, c.name AS coa_name, c.is_group,
      l.code AS ledger_code, l.name AS ledger_name,
      l.opening_balance, l.balance_type,
      COALESCE(SUM(vl.debit),0)  AS period_debit,
      COALESCE(SUM(vl.credit),0) AS period_credit
    FROM ledgers l
    LEFT JOIN coa c ON c.id = l.coa_id
    LEFT JOIN voucher_lines vl ON vl.ledger_id = l.id
    LEFT JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted' ${ef.sql} ${df.sql}
    WHERE l.status = 'active' AND c.type IN ('Asset','Liability','Equity')
    GROUP BY l.id
    ORDER BY c.type, c.code, l.code
  `).all(...ef.params, ...df.params);

  // Also compute net profit for the period (Income - Expense)
  // to include in Equity as "Retained Earnings — Current Period"
  const plRows = db.prepare(`
    SELECT
      c.type AS account_type,
      COALESCE(SUM(vl.debit),0)  AS total_debit,
      COALESCE(SUM(vl.credit),0) AS total_credit
    FROM ledgers l
    LEFT JOIN coa c ON c.id = l.coa_id
    INNER JOIN voucher_lines vl ON vl.ledger_id = l.id
    INNER JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted' ${ef.sql} ${df.sql}
    WHERE l.status = 'active' AND c.type IN ('Income','Expense')
    GROUP BY c.type
  `).all(...ef.params, ...df.params);

  let totalIncome = 0, totalExpense = 0;
  plRows.forEach(r => {
    if (r.account_type === 'Income')  totalIncome  = r.total_credit - r.total_debit;
    if (r.account_type === 'Expense') totalExpense = r.total_debit  - r.total_credit;
  });
  const netProfit = totalIncome - totalExpense;

  const sections = { Asset: [], Liability: [], Equity: [] };
  const totals   = { Asset: 0,  Liability: 0,  Equity: 0  };

  rows.forEach(r => {
    // Net balance = opening + movements
    let bal = r.opening_balance + r.period_debit - r.period_credit;
    const section = r.account_type;
    if (!sections[section]) return;

    // For Assets: positive = Dr balance (normal)
    // For Liabilities & Equity: positive = Cr balance (normal)
    if (section === 'Asset') {
      if (bal === 0) return; // hide zero balances
      sections[section].push({ ...r, balance: bal });
      totals[section] += bal;
    } else {
      // Liability/Equity: Cr side is positive
      const crBal = r.opening_balance - r.period_debit + r.period_credit;
      if (crBal === 0) return;
      sections[section].push({ ...r, balance: crBal });
      totals[section] += crBal;
    }
  });

  // Add Net Profit to Equity (IAS 1 — P&L surplus flows to equity)
  if (netProfit !== 0) {
    sections.Equity.push({
      ledger_code: '—',
      ledger_name: netProfit >= 0 ? 'Net Profit (Current Period)' : 'Net Loss (Current Period)',
      balance: netProfit,
      coa_name: 'Retained Earnings',
      _synthetic: true
    });
    totals.Equity += netProfit;
  }

  const totalLE = totals.Liability + totals.Equity;
  const balanced = Math.abs(totals.Asset - totalLE) < 0.01;

  return { sections, totals, asOf, netProfit, balanced };
}

// ═══════════════════════════════════════════════════════════════
// 3. INCOME STATEMENT / P&L (IAS 1)
// Revenue - Cost of Revenue = Gross Profit
// Gross Profit - Operating Expenses = Operating Profit (EBIT)
// EBIT - Finance Cost = Net Profit Before Tax
// ═══════════════════════════════════════════════════════════════
function incomeStatement(from, to, costCenterId, projectId, entityId) {
  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);
  const cf = ccFilter('vl.cost_center_id', costCenterId);
  const pf = projFilter('vl.project_id', projectId);

  const rows = db.prepare(`
    SELECT
      c.type AS account_type, c.code AS coa_code, c.name AS coa_name,
      l.code AS ledger_code, l.name AS ledger_name,
      COALESCE(SUM(vl.debit),0)  AS total_debit,
      COALESCE(SUM(vl.credit),0) AS total_credit
    FROM ledgers l
    LEFT JOIN coa c ON c.id = l.coa_id
    INNER JOIN voucher_lines vl ON vl.ledger_id = l.id
    INNER JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted'
      ${ef.sql} ${df.sql} ${cf.sql} ${pf.sql}
    WHERE l.status = 'active' AND c.type IN ('Income','Expense')
    GROUP BY l.id
    HAVING total_debit > 0 OR total_credit > 0
    ORDER BY c.type DESC, c.code, l.code
  `).all(...ef.params, ...df.params, ...cf.params, ...pf.params);

  // Classify expenses by COA code for multi-level P&L
  const income  = rows.filter(r => r.account_type === 'Income');
  const expense = rows.filter(r => r.account_type === 'Expense');

  // Separate Cost of Revenue (4xxx-5001) vs Operating Expenses (5002+) vs Finance Cost (6xxx)
  const costOfRevenue   = expense.filter(r => r.coa_code && r.coa_code.startsWith('4'));
  const operatingExp    = expense.filter(r => {
    const c = r.coa_code || '';
    return c.startsWith('5') || c.startsWith('6') || c.startsWith('7');
  });
  const financeExp      = expense.filter(r => (r.coa_code||'').startsWith('8'));
  const otherExp        = expense.filter(r => !['4','5','6','7','8'].includes((r.coa_code||'')[0]));

  const totalIncome       = income.reduce((s,r)  => s + r.total_credit - r.total_debit,  0);
  const totalCOR          = costOfRevenue.reduce((s,r) => s + r.total_debit - r.total_credit, 0);
  const grossProfit       = totalIncome - totalCOR;
  const totalOpExp        = operatingExp.reduce((s,r)  => s + r.total_debit - r.total_credit, 0);
  const ebit              = grossProfit - totalOpExp;
  const totalFinance      = financeExp.reduce((s,r)   => s + r.total_debit - r.total_credit, 0);
  const totalOtherExp     = otherExp.reduce((s,r)     => s + r.total_debit - r.total_credit, 0);
  const totalExpense      = totalCOR + totalOpExp + totalFinance + totalOtherExp;
  const netProfit         = totalIncome - totalExpense;

  return {
    income, costOfRevenue, operatingExp, financeExp, otherExp,
    totalIncome, totalCOR, grossProfit, totalOpExp, ebit,
    totalFinance, totalOtherExp, totalExpense, netProfit,
    // legacy fields for backward compat
    expense
  };
}

// ═══════════════════════════════════════════════════════════════
// 4. CASH FLOW STATEMENT (IAS 7 — Direct Method)
// Three sections:
//   A. Operating Activities  — from operations (collections, payments)
//   B. Investing Activities  — asset purchases/sales
//   C. Financing Activities  — loans, capital injection
// Identifies cash/bank ledgers only (excludes AR/AP)
// ═══════════════════════════════════════════════════════════════
function cashFlow(from, to, entityId) {
  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);

  // Identify REAL cash & bank ledgers only
  // Exclude: AR sub-ledgers (party_type='customer'), AP sub-ledgers (party_type='supplier')
  // Include: only non-party Asset ledgers with 'cash' or 'bank' in name
  const cashLedgers = db.prepare(`
    SELECT l.id, l.name, l.opening_balance FROM ledgers l
    JOIN coa c ON c.id = l.coa_id
    WHERE l.status = 'active'
      AND l.party_type = 'none'
      AND c.type = 'Asset'
      AND c.is_group = 0
      AND (
        LOWER(c.name) LIKE '%cash%' OR LOWER(c.name) LIKE '%bank%'
        OR LOWER(l.name) LIKE '%cash%' OR LOWER(l.name) LIKE '%bank%'
      )
  `).all();

  if (!cashLedgers.length) return {
    operating: { inflows:[], outflows:[], net:0 },
    investing:  { inflows:[], outflows:[], net:0 },
    financing:  { inflows:[], outflows:[], net:0 },
    openingCash: 0, closingCash: 0, netChange: 0
  };

  const ids = cashLedgers.map(l => l.id);
  const ph  = ids.map(() => '?').join(',');

  const rows = db.prepare(`
    SELECT
      v.voucher_no, v.voucher_type, v.voucher_date, v.narration,
      vl.debit, vl.credit, vl.description,
      l.id AS ledger_id, l.name AS ledger_name,
      c2.type AS counterpart_type,
      -- Get the counterpart account type (what is the other side of this entry?)
      GROUP_CONCAT(DISTINCT c2.type) AS all_counterpart_types
    FROM voucher_lines vl
    JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted' ${ef.sql} ${df.sql}
    JOIN ledgers l ON l.id = vl.ledger_id
    -- Find counterpart lines in same voucher
    LEFT JOIN voucher_lines vl2 ON vl2.voucher_id = vl.voucher_id AND vl2.ledger_id != vl.ledger_id
    LEFT JOIN ledgers l2 ON l2.id = vl2.ledger_id
    LEFT JOIN coa c2 ON c2.id = l2.coa_id
    WHERE vl.ledger_id IN (${ph})
    GROUP BY vl.id
    ORDER BY v.voucher_date, v.id
  `).all(...ef.params, ...df.params, ...ids);

  // Classify each cash movement into Operating / Investing / Financing
  // Based on IAS 7:
  // Operating: Income/Expense/AR/AP related
  // Investing: Fixed Asset purchases/sales
  // Financing: Equity/Loan transactions
  function classify(row) {
    const ct = (row.all_counterpart_types || '').toLowerCase();
    const vt = (row.voucher_type || '').toUpperCase();
    if (['RV','PV','JV'].includes(vt)) {
      if (ct.includes('income') || ct.includes('expense') || ct.includes('asset')) return 'operating';
      if (ct.includes('equity') || ct.includes('liability')) return 'financing';
    }
    if (vt === 'CPV') return 'investing'; // Capital Payment Voucher
    // Default: operating
    return 'operating';
  }

  const sections = {
    operating: { inflows: [], outflows: [], net: 0 },
    investing:  { inflows: [], outflows: [], net: 0 },
    financing:  { inflows: [], outflows: [], net: 0 },
  };

  rows.forEach(r => {
    const sec = classify(r);
    const entry = { ...r, amount: r.debit > 0 ? r.debit : r.credit };
    if (r.debit > 0) {
      sections[sec].inflows.push({ ...entry, amount: r.debit });
      sections[sec].net += r.debit;
    } else if (r.credit > 0) {
      sections[sec].outflows.push({ ...entry, amount: r.credit });
      sections[sec].net -= r.credit;
    }
  });

  // Opening cash balance (opening_balance of all cash/bank ledgers + pre-period movements)
  let openingCash = 0;
  cashLedgers.forEach(l => {
    let bal = l.opening_balance;
    if (from) {
      const pre = db.prepare(`
        SELECT COALESCE(SUM(vl.debit),0) AS d, COALESCE(SUM(vl.credit),0) AS c
        FROM voucher_lines vl
        JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted' AND v.voucher_date < ?
        WHERE vl.ledger_id=?
      `).get(from, l.id);
      bal += pre.d - pre.c;
    }
    openingCash += bal;
  });

  const netChange  = sections.operating.net + sections.investing.net + sections.financing.net;
  const closingCash = openingCash + netChange;

  // Legacy fields for backward compat
  const allInflows  = [...sections.operating.inflows, ...sections.investing.inflows, ...sections.financing.inflows];
  const allOutflows = [...sections.operating.outflows,...sections.investing.outflows,...sections.financing.outflows];
  const totalIn   = allInflows.reduce((s,r)  => s + r.amount, 0);
  const totalOut  = allOutflows.reduce((s,r) => s + r.amount, 0);

  return {
    operating: sections.operating,
    investing:  sections.investing,
    financing:  sections.financing,
    openingCash, closingCash, netChange,
    // legacy
    inflows: allInflows, outflows: allOutflows, totalIn, totalOut, netFlow: totalIn - totalOut
  };
}

// ═══════════════════════════════════════════════════════════════
// 5. LEDGER STATEMENT
// ═══════════════════════════════════════════════════════════════
function ledgerStatement(ledgerId, from, to, entityId) {
  if (!ledgerId) return { ledger: null, lines: [], openingBalance: 0, closingBalance: 0 };
  const ledger = db.prepare(`SELECT l.*, c.name AS coa_name FROM ledgers l LEFT JOIN coa c ON c.id=l.coa_id WHERE l.id=?`).get(ledgerId);
  if (!ledger) return { ledger: null, lines: [], openingBalance: 0, closingBalance: 0 };

  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);

  // True opening: ledger.opening_balance + all movements BEFORE from date
  let openingBalance = ledger.opening_balance;
  if (from) {
    const pre = db.prepare(`
      SELECT COALESCE(SUM(vl.debit),0) AS d, COALESCE(SUM(vl.credit),0) AS c
      FROM voucher_lines vl
      JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted' AND v.voucher_date < ?
      WHERE vl.ledger_id=?
    `).get(from, ledgerId);
    openingBalance += pre.d - pre.c;
  }

  const lines = db.prepare(`
    SELECT
      v.voucher_no, v.voucher_type, v.voucher_date, v.narration,
      vl.description, vl.debit, vl.credit
    FROM voucher_lines vl
    JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted' ${ef.sql} ${df.sql}
    WHERE vl.ledger_id = ?
    ORDER BY v.voucher_date, v.id
  `).all(...ef.params, ...df.params, ledgerId);

  let balance = openingBalance;
  const withBal = lines.map(l => {
    balance += l.debit - l.credit;
    return { ...l, runningBalance: balance };
  });

  return { ledger, lines: withBal, openingBalance, closingBalance: balance };
}

// ═══════════════════════════════════════════════════════════════
// 6. CUSTOMER AR REPORT
// ═══════════════════════════════════════════════════════════════
function customerAR(customerId, from, to, entityId) {
  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);
  const cf = customerId ? { sql: 'AND c.id = ?', params: [customerId] } : { sql: '', params: [] };

  const rows = db.prepare(`
    SELECT
      c.code AS cust_code, c.name AS cust_name,
      l.code AS ledger_code, l.name AS ledger_name, l.opening_balance,
      COALESCE(SUM(vl.debit),0)  AS total_debit,
      COALESCE(SUM(vl.credit),0) AS total_credit
    FROM customers c
    JOIN ledgers l ON l.party_type='customer' AND l.party_id=c.id AND l.status='active'
    LEFT JOIN voucher_lines vl ON vl.ledger_id=l.id
    LEFT JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted' ${df.sql} ${ef.sql}
    WHERE c.status='active' ${cf.sql}
    GROUP BY c.id ORDER BY c.code
  `).all(...df.params, ...ef.params, ...cf.params);

  return rows.map(r => ({
    ...r,
    balance: r.opening_balance + r.total_debit - r.total_credit,
  }));
}

// ═══════════════════════════════════════════════════════════════
// 7. SUPPLIER AP REPORT
// ═══════════════════════════════════════════════════════════════
function supplierAP(supplierId, from, to, entityId) {
  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);
  const sf = supplierId ? { sql: 'AND s.id = ?', params: [supplierId] } : { sql: '', params: [] };

  const rows = db.prepare(`
    SELECT
      s.code AS supp_code, s.name AS supp_name,
      l.code AS ledger_code, l.name AS ledger_name, l.opening_balance,
      COALESCE(SUM(vl.debit),0)  AS total_debit,
      COALESCE(SUM(vl.credit),0) AS total_credit
    FROM suppliers s
    JOIN ledgers l ON l.party_type='supplier' AND l.party_id=s.id AND l.status='active'
    LEFT JOIN voucher_lines vl ON vl.ledger_id=l.id
    LEFT JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted' ${df.sql} ${ef.sql}
    WHERE s.status='active' ${sf.sql}
    GROUP BY s.id ORDER BY s.code
  `).all(...df.params, ...ef.params, ...sf.params);

  return rows.map(r => ({
    ...r,
    balance: r.opening_balance - r.total_debit + r.total_credit,
  }));
}

// ═══════════════════════════════════════════════════════════════
// 8. COST CENTER REPORT
// ═══════════════════════════════════════════════════════════════
function getAllChildCcIds(parentId) {
  const all = db.prepare('SELECT id, parent_id FROM cost_centers').all();
  const result = new Set();
  function collect(id) {
    result.add(id);
    all.filter(c => c.parent_id === id).forEach(c => collect(c.id));
  }
  collect(parentId);
  return [...result];
}

function costCenterReport(costCenterId, from, to, entityId) {
  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);
  let cf;
  if (costCenterId) {
    const allIds = getAllChildCcIds(Number(costCenterId));
    const ph = allIds.map(() => '?').join(',');
    cf = { sql: `AND vl.cost_center_id IN (${ph})`, params: allIds };
  } else {
    cf = { sql: '', params: [] };
  }

  return db.prepare(`
    SELECT
      cc.id AS cc_id, cc.code AS cc_code, cc.name AS cc_name,
      cc.budget, cc.parent_id,
      p.code AS parent_code, p.name AS parent_name,
      c.type AS account_type,
      l.code AS ledger_code, l.name AS ledger_name,
      COALESCE(SUM(vl.debit),0)  AS total_debit,
      COALESCE(SUM(vl.credit),0) AS total_credit
    FROM cost_centers cc
    JOIN voucher_lines vl ON vl.cost_center_id=cc.id
    JOIN vouchers v ON v.id=vl.voucher_id AND v.status='posted' ${df.sql} ${ef.sql}
    JOIN ledgers l ON l.id=vl.ledger_id
    LEFT JOIN coa c ON c.id=l.coa_id
    LEFT JOIN cost_centers p ON p.id=cc.parent_id
    WHERE 1=1 ${cf.sql}
    GROUP BY cc.id, l.id ORDER BY cc.code, c.type, l.code
  `).all(...df.params, ...ef.params, ...cf.params);
}

// ═══════════════════════════════════════════════════════════════
// 9. PROJECT REPORT
// ═══════════════════════════════════════════════════════════════
function projectReport(projectId, from, to, entityId) {
  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);

  const proj = projectId
    ? db.prepare('SELECT id, cost_center_id FROM projects WHERE id = ?').get(projectId)
    : null;
  const ccId = proj?.cost_center_id || null;
  const matchSql = projectId
    ? `AND (vl.project_id = ${projectId}${ccId ? ` OR vl.cost_center_id = ${ccId} OR v.cost_center_id = ${ccId}` : ''})`
    : '';

  return db.prepare(`
    SELECT
      p.code AS proj_code, p.name AS proj_name, p.budget, p.status AS proj_status,
      c.type AS account_type,
      l.code AS ledger_code, l.name AS ledger_name,
      COALESCE(SUM(vl.debit),0)  AS total_debit,
      COALESCE(SUM(vl.credit),0) AS total_credit
    FROM projects p
    JOIN voucher_lines vl ON (vl.project_id = p.id OR (p.cost_center_id IS NOT NULL AND vl.cost_center_id = p.cost_center_id))
    JOIN vouchers v ON v.id = vl.voucher_id AND v.status = 'posted' ${df.sql} ${ef.sql}
    JOIN ledgers l ON l.id = vl.ledger_id
    LEFT JOIN coa c ON c.id = l.coa_id
    WHERE 1=1 ${matchSql}
    GROUP BY p.id, l.id ORDER BY p.code, c.type, l.code
  `).all(...df.params, ...ef.params);
}

// ═══════════════════════════════════════════════════════════════
// 10. VOUCHER REGISTER
// ═══════════════════════════════════════════════════════════════
function voucherRegister(from, to, voucherType, entityId, costCenterId, status) {
  const df = dateFilter('v.voucher_date', from, to);
  const ef = entityFilter(entityId);
  const tf = voucherType ? { sql: 'AND v.voucher_type = ?', params: [voucherType] } : { sql: '', params: [] };
  const sf = status ? { sql: 'AND v.status = ?', params: [status] } : { sql: "AND v.status = 'posted'", params: [] };

  return db.prepare(`
    SELECT
      v.id, v.voucher_no, v.voucher_type, v.voucher_date,
      v.narration, v.reference_no, v.total_debit, v.total_credit, v.status,
      u.full_name AS created_by_name,
      cc.name AS cost_center_name
    FROM vouchers v
    LEFT JOIN users u ON u.id=v.created_by
    LEFT JOIN cost_centers cc ON cc.id=v.cost_center_id
    WHERE 1=1 ${df.sql} ${ef.sql} ${tf.sql} ${sf.sql}
    ORDER BY v.voucher_date, v.voucher_no
  `).all(...df.params, ...ef.params, ...tf.params, ...sf.params);
}

module.exports = {
  trialBalance, balanceSheet, incomeStatement, cashFlow,
  ledgerStatement, customerAR, supplierAP,
  costCenterReport, projectReport, voucherRegister
};
