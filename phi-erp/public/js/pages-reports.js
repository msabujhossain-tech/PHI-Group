'use strict';

// ── Report registry ───────────────────────────────────────────────────────────
const REPORT_LIST = [
  { id: 'trial-balance',     icon: 'ti-scale',              label: 'Trial Balance',            desc: 'All ledgers with debit/credit totals and closing balances' },
  { id: 'balance-sheet',     icon: 'ti-building-bank',      label: 'Balance Sheet',            desc: 'Assets vs Liabilities & Equity as of a date' },
  { id: 'income-statement',  icon: 'ti-trending-up',        label: 'Income Statement / P&L',   desc: 'Revenue, expenses and net profit for a period' },
  { id: 'cash-flow',         icon: 'ti-cash',               label: 'Cash Flow Summary',        desc: 'Cash inflows and outflows through cash/bank accounts' },
  { id: 'ledger-statement',  icon: 'ti-address-book',       label: 'Ledger Statement',         desc: 'Transaction history and running balance for a single ledger' },
  { id: 'customer-ar',       icon: 'ti-users',              label: 'Customer AR Report',       desc: 'Accounts receivable balance per customer' },
  { id: 'supplier-ap',       icon: 'ti-truck',              label: 'Supplier AP Report',       desc: 'Accounts payable balance per supplier' },
  { id: 'cost-center',       icon: 'ti-chart-pie',          label: 'Cost Center Report',       desc: 'Income and expenses broken down by division/site' },
  { id: 'project',           icon: 'ti-building-skyscraper',label: 'Project Report',           desc: 'Financial activity per real estate project' },
  { id: 'voucher-register',  icon: 'ti-receipt-2',          label: 'Voucher Register',         desc: 'Complete list of all vouchers in a date range' },
];

let reportCostCenters = [];
let reportLedgers     = [];
let reportCustomers   = [];
let reportSuppliers   = [];
let reportProjects    = [];
let reportEntities    = [];
let currentReportId   = null;
let currentReportData = null;
let currentReportRange = { from: '', to: '', asOf: '', entityId: '' };

// ── Main Reports Hub ──────────────────────────────────────────────────────────
async function renderReports() {
  [reportCostCenters, reportLedgers, reportCustomers, reportSuppliers, reportProjects, reportEntities] = await Promise.all([
    API.get('/cost-centers'), API.get('/ledgers'), API.get('/customers'), API.get('/suppliers'), API.get('/projects'), API.get('/entities'),
  ]);

  const cards = REPORT_LIST.map(r => `
    <div class="report-card" onclick="openReport('${r.id}')">
      <div class="report-card-icon"><i class="ti ${r.icon}"></i></div>
      <div class="report-card-body">
        <div class="report-card-title">${r.label}</div>
        <div class="report-card-desc">${r.desc}</div>
      </div>
      <i class="ti ti-chevron-right" style="color:var(--text4);flex-shrink:0"></i>
    </div>`).join('');

  document.getElementById('page-content').innerHTML = `
    <style>
      .report-card { display:flex;align-items:center;gap:14px;padding:14px 16px;background:var(--card);border:1px solid var(--border);border-radius:var(--radius);margin-bottom:8px;cursor:pointer;transition:box-shadow .15s,border-color .15s; }
      .report-card:hover { border-color:var(--accent);box-shadow:0 2px 8px rgba(37,99,235,.1); }
      .report-card-icon { width:40px;height:40px;border-radius:10px;background:#eff6ff;color:var(--accent);display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:18px; }
      .report-card-body { flex:1; }
      .report-card-title { font-size:13px;font-weight:500;color:var(--text);margin-bottom:2px; }
      .report-card-desc  { font-size:11.5px;color:var(--text3); }
      .report-filter-bar { display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;padding:14px 16px;background:var(--bg);border-bottom:1px solid var(--border); }
      .report-filter-bar .form-group { margin:0;min-width:150px; }
      .report-filter-bar label { font-size:11px; }
      .report-result { padding:0; }
      .report-table { width:100%;border-collapse:collapse;font-size:12px; }
      .report-table th { background:var(--navy);color:#fff;padding:7px 10px;text-align:left;font-weight:500;font-size:11.5px; }
      .report-table th.num { text-align:right; }
      .report-table td { padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text2); }
      .report-table td.num { text-align:right;font-family:'DM Mono',monospace;font-size:11.5px; }
      .report-table tr:nth-child(even) td { background:var(--bg); }
      .report-table tr.section-header td { background:#1e2a4a;color:#fff;font-weight:500;font-size:11.5px; }
      .report-table tr.subtotal td { background:#f0f4ff;font-weight:500;border-top:1.5px solid var(--accent); }
      .report-table tr.grand-total td { background:var(--navy);color:#fff;font-weight:700;font-size:12px; }
      .report-table tr.profit-row td { background:#f0fdf4;color:#15803d;font-weight:700; }
      .report-table tr.loss-row td { background:#fef2f2;color:#991b1b;font-weight:700; }
      .report-section-label { font-size:11px;color:var(--accent);font-weight:600;padding:8px 16px 2px;text-transform:uppercase;letter-spacing:.5px; }
      .report-toolbar { display:flex;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border);background:var(--card); }
      .report-title-bar { padding:12px 16px;border-bottom:1px solid var(--border); }
      .report-title-bar h2 { font-size:15px;font-weight:600;color:var(--navy);margin:0 0 2px; }
      .report-title-bar p { font-size:11.5px;color:var(--text3);margin:0; }
    </style>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:0">
      ${cards}
    </div>`;
}

// ── Open a specific report ────────────────────────────────────────────────────
async function openReport(reportId) {
  currentReportId = reportId;
  currentReportData = null;
  const meta = REPORT_LIST.find(r => r.id === reportId);

  const today = new Date().toISOString().slice(0, 10);
  const firstOfYear = today.slice(0, 4) + '-01-01';

  const ccOpts = `<option value="">All Cost Centers</option>` + reportCostCenters.filter(c=>c.status==='active').map(c=>`<option value="${c.id}">${esc(c.code)} — ${esc(c.name)}</option>`).join('');
  const projOpts = `<option value="">All Projects</option>` + reportProjects.map(p=>`<option value="${p.id}">${esc(p.code)} — ${esc(p.name)}</option>`).join('');
  const lgOpts = `<option value="">— select ledger —</option>` + reportLedgers.filter(l=>l.status==='active').map(l=>`<option value="${l.id}">${esc(l.code)} — ${esc(l.name)}${l.party_name?' ('+l.party_name+')':''}</option>`).join('');
  const custOpts = `<option value="">All Customers</option>` + reportCustomers.filter(c=>c.status==='active').map(c=>`<option value="${c.id}">${esc(c.code)} — ${esc(c.name)}</option>`).join('');
  const suppOpts = `<option value="">All Suppliers</option>` + reportSuppliers.filter(s=>s.status==='active').map(s=>`<option value="${s.id}">${esc(s.code)} — ${esc(s.name)}</option>`).join('');
  const vtypeOpts = `<option value="">All Types</option><option>JV</option><option>PV</option><option>RV</option><option>BV</option><option>CV</option>`;
  const statusOpts = `<option value="posted">Posted</option><option value="">All Statuses</option><option value="pending">Pending</option><option value="draft">Draft</option>`;
  const entityOpts = `<option value="">All Entities (Consolidated)</option>` + (reportEntities||[]).filter(e=>e.status==='active').map(e=>`<option value="${e.id}">${esc(e.code)} — ${esc(e.name)}</option>`).join('');
  const entityFilter = `<div class="form-group"><label>Entity / Company</label><select class="form-control" id="rf-entity">${entityOpts}</select></div>`;

  // Build filter bar per report type
  const filtersByReport = {
    'trial-balance':    `${entityFilter}<div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div><div class="form-group"><label>Cost Center</label><select class="form-control" id="rf-cc">${ccOpts}</select></div><div class="form-group"><label>Project</label><select class="form-control" id="rf-proj">${projOpts}</select></div>`,
    'balance-sheet':    `${entityFilter}<div class="form-group"><label>From Date (optional)</label><input class="form-control" id="rf-from" type="date"></div><div class="form-group"><label>As of Date</label><input class="form-control" id="rf-asof" type="date" value="${today}"></div>`,
    'income-statement': `${entityFilter}<div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div><div class="form-group"><label>Cost Center</label><select class="form-control" id="rf-cc">${ccOpts}</select></div><div class="form-group"><label>Project</label><select class="form-control" id="rf-proj">${projOpts}</select></div>`,
    'cash-flow':        `${entityFilter}<div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div>`,
    'ledger-statement': `${entityFilter}<div class="form-group"><label>Ledger <span style="color:red">*</span></label><select class="form-control" id="rf-ledger">${lgOpts}</select></div><div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div>`,
    'customer-ar':      `${entityFilter}<div class="form-group"><label>Customer</label><select class="form-control" id="rf-cust">${custOpts}</select></div><div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div>`,
    'supplier-ap':      `${entityFilter}<div class="form-group"><label>Supplier</label><select class="form-control" id="rf-supp">${suppOpts}</select></div><div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div>`,
    'cost-center':      `${entityFilter}<div class="form-group"><label>Cost Center</label><select class="form-control" id="rf-cc">${ccOpts}</select></div><div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div>`,
    'project':          `${entityFilter}<div class="form-group"><label>Project</label><select class="form-control" id="rf-proj">${projOpts}</select></div><div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div>`,
    'voucher-register': `${entityFilter}<div class="form-group"><label>From Date</label><input class="form-control" id="rf-from" type="date" value="${firstOfYear}"></div><div class="form-group"><label>To Date</label><input class="form-control" id="rf-to" type="date" value="${today}"></div><div class="form-group"><label>Voucher Type</label><select class="form-control" id="rf-vtype">${vtypeOpts}</select></div><div class="form-group"><label>Status</label><select class="form-control" id="rf-status">${statusOpts}</select></div><div class="form-group"><label>Cost Center</label><select class="form-control" id="rf-cc">${ccOpts}</select></div>`,
  };

  document.getElementById('page-content').innerHTML = `
    <style>
      .report-card { display:flex;align-items:center;gap:14px;padding:14px 16px;background:var(--card);border:1px solid var(--border);border-radius:var(--radius);margin-bottom:8px;cursor:pointer;transition:box-shadow .15s,border-color .15s; }
      .report-card:hover { border-color:var(--accent);box-shadow:0 2px 8px rgba(37,99,235,.1); }
      .report-card-icon { width:40px;height:40px;border-radius:10px;background:#eff6ff;color:var(--accent);display:flex;align-items:center;justify-content:center;flex-shrink:0;font-size:18px; }
      .report-card-body { flex:1; }
      .report-card-title { font-size:13px;font-weight:500;color:var(--text);margin-bottom:2px; }
      .report-card-desc  { font-size:11.5px;color:var(--text3); }
      .report-filter-bar { display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;padding:14px 16px;background:var(--bg);border-bottom:1px solid var(--border); }
      .report-filter-bar .form-group { margin:0;min-width:150px; }
      .report-filter-bar label { font-size:11px; }
      .report-table { width:100%;border-collapse:collapse;font-size:12px; }
      .report-table th { background:var(--navy);color:#fff;padding:7px 10px;text-align:left;font-weight:500;font-size:11.5px; }
      .report-table th.num { text-align:right; }
      .report-table td { padding:6px 10px;border-bottom:1px solid var(--border);color:var(--text2); }
      .report-table td.num { text-align:right;font-family:'DM Mono',monospace;font-size:11.5px; }
      .report-table tr:nth-child(even) td { background:var(--bg); }
      .report-table tr.section-header td { background:#1e2a4a;color:#fff;font-weight:500;font-size:11.5px; }
      .report-table tr.subtotal td { background:#f0f4ff;font-weight:500;border-top:1.5px solid var(--accent); }
      .report-table tr.grand-total td { background:var(--navy);color:#fff;font-weight:700;font-size:12px; }
      .report-table tr.profit-row td { background:#f0fdf4;color:#15803d;font-weight:700; }
      .report-table tr.loss-row td { background:#fef2f2;color:#991b1b;font-weight:700; }
      .report-toolbar { display:flex;gap:8px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border);background:var(--card); }
      .report-title-bar { padding:12px 16px;border-bottom:1px solid var(--border); }
      .report-title-bar h2 { font-size:15px;font-weight:600;color:var(--navy);margin:0 0 2px; }
      .report-title-bar p { font-size:11.5px;color:var(--text3);margin:0; }
    </style>
    <div class="card">
      <div class="report-toolbar">
        <button class="btn btn-sm" onclick="renderReports()"><i class="ti ti-arrow-left"></i> All Reports</button>
        <span style="font-size:13px;font-weight:500;color:var(--navy)">${meta.label}</span>
        <div style="flex:1"></div>
        <div style="display:flex;gap:4px;align-items:center">
          <button class="btn btn-sm" onclick="exportReportExcel()" title="Export to Excel (.xlsx CSV)">
            <i class="ti ti-file-spreadsheet" style="color:#15803d"></i> Excel
          </button>
          <button class="btn btn-sm" onclick="exportReportCSV()" title="Export as CSV">
            <i class="ti ti-file-text" style="color:#0369a1"></i> CSV
          </button>
          <button class="btn btn-sm" onclick="exportReportPDF()" title="Save as PDF">
            <i class="ti ti-file-type-pdf" style="color:#dc2626"></i> PDF
          </button>
          <button class="btn btn-sm" onclick="printReport()" title="Print">
            <i class="ti ti-printer" style="color:#7c3aed"></i> Print
          </button>
        </div>
      </div>
      <div class="report-filter-bar">
        ${filtersByReport[reportId] || ''}
        <button class="btn btn-primary btn-sm" onclick="runReport()"><i class="ti ti-player-play"></i> Run Report</button>
      </div>
      <div id="report-output" style="padding:0">
        <div style="text-align:center;padding:40px;color:var(--text3);font-size:13px">
          <i class="ti ti-chart-bar" style="font-size:28px;display:block;margin-bottom:8px;color:var(--border)"></i>
          Set your filters above and click <b>Generate</b> to run the report.
        </div>
      </div>
    </div>`;
}

// ── Run report ────────────────────────────────────────────────────────────────
async function runReport() {
  const out = document.getElementById('report-output');
  out.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text3)"><i class="ti ti-loader-2" style="font-size:22px"></i><div style="margin-top:8px">Generating report…</div></div>`;

  const g = id => document.getElementById(id)?.value || '';
  const from = g('rf-from'), to = g('rf-to'), cc = g('rf-cc'), proj = g('rf-proj');
  const entityId = g('rf-entity');
  currentReportRange = { from, to, asOf: g('rf-asof'), entityId };

  try {
    let params, data, html;
    switch (currentReportId) {
      case 'trial-balance':
        params = new URLSearchParams({ from, to, cost_center_id: cc, project_id: proj, entity_id: entityId });
        data = await API.get(`/reports/trial-balance?${params}`);
        currentReportData = data;
        html = renderTrialBalance(data, from, to);
        break;
      case 'balance-sheet':
        params = new URLSearchParams({ as_of: g('rf-asof'), from, entity_id: entityId });
        data = await API.get(`/reports/balance-sheet?${params}`);
        currentReportData = data;
        html = renderBalanceSheet(data, from);
        break;
      case 'income-statement':
        params = new URLSearchParams({ from, to, entity_id: entityId });
        data = await API.get(`/reports/income-statement?${params}`);
        currentReportData = data;
        html = renderIncomeStatement(data, from, to);
        break;
      case 'cash-flow':
        params = new URLSearchParams({ from, to, entity_id: entityId });
        data = await API.get(`/reports/cash-flow?${params}`);
        currentReportData = data;
        html = renderCashFlow(data, from, to);
        break;
      case 'ledger-statement':
        if (!g('rf-ledger')) { showToast('Please select a ledger', 'warning'); out.innerHTML = ''; return; }
        params = new URLSearchParams({ ledger_id: g('rf-ledger'), from, to, entity_id: entityId });
        data = await API.get(`/reports/ledger-statement?${params}`);
        currentReportData = data;
        html = renderLedgerStatement(data, from, to);
        break;
      case 'customer-ar':
        params = new URLSearchParams({ customer_id: g('rf-cust'), from, to, entity_id: entityId });
        data = await API.get(`/reports/customer-ar?${params}`);
        currentReportData = data;
        html = renderCustomerAR(data, from, to);
        break;
      case 'supplier-ap':
        params = new URLSearchParams({ supplier_id: g('rf-supp'), from, to, entity_id: entityId });
        data = await API.get(`/reports/supplier-ap?${params}`);
        currentReportData = data;
        html = renderSupplierAP(data, from, to);
        break;
      case 'cost-center':
        params = new URLSearchParams({ cost_center_id: cc, from, to, entity_id: entityId });
        data = await API.get(`/reports/cost-center?${params}`);
        currentReportData = data;
        html = renderCostCenter(data, from, to);
        break;
      case 'project':
        params = new URLSearchParams({ project_id: proj, from, to, entity_id: entityId });
        data = await API.get(`/reports/project?${params}`);
        currentReportData = data;
        html = renderProject(data, from, to);
        break;
      case 'voucher-register':
        params = new URLSearchParams({ from, to, voucher_type: g('rf-vtype'), entity_id: entityId, status: g('rf-status') });
        data = await API.get(`/reports/voucher-register?${params}`);
        currentReportData = data;
        html = renderVoucherRegister(data, from, to);
        break;
      default: html = '<div style="padding:20px">Unknown report</div>';
    }
    out.innerHTML = html;
  } catch (e) {
    out.innerHTML = `<div class="alert alert-danger" style="margin:16px"><i class="ti ti-alert-circle"></i> ${esc(e.message)}</div>`;
  }
}

// ── Render helpers ────────────────────────────────────────────────────────────
function rptHeader(title, subtitle) {
  return `<div class="report-title-bar"><h2>${title}</h2><p>${subtitle}</p></div>`;
}
function numCell(n, cls='') {
  const v = Number(n)||0;
  const color = v < 0 ? 'color:#dc2626' : '';
  return `<td class="num ${cls}" style="${color}">${fmtMoney(Math.abs(v))}</td>`;
}
function periodLabel(from, to) {
  return from || to ? `Period: ${from ? fmtDate(from) : 'beginning'} to ${to ? fmtDate(to) : 'today'}` : 'All periods';
}

// ── 1. Trial Balance ──────────────────────────────────────────────────────────
function renderTrialBalance(d, from, to) {
  const rows = d.lines.map(l => `
    <tr>
      <td class="mono" style="font-size:11px">${esc(l.coa_code||'')} ${esc(l.coa_name||'')}</td>
      <td class="mono">${esc(l.code)}</td>
      <td>${esc(l.name)}</td>
      <td><span class="badge" style="background:#eff6ff;color:#1e40af;font-size:10px">${esc(l.account_type||'')}</span></td>
      ${numCell(l.opening_balance)}
      ${numCell(l.period_debit)}
      ${numCell(l.period_credit)}
      ${numCell(l.closingDr)}
      ${numCell(l.closingCr)}
    </tr>`).join('');
  return rptHeader('Trial Balance', periodLabel(from,to)) + `
    <div class="table-container"><table class="report-table">
      <thead><tr><th><i class="ti ti-sitemap"></i> COA</th><th><i class="ti ti-hash"></i> Code</th><th><i class="ti ti-book"></i> Ledger Name</th><th><i class="ti ti-tag"></i> Type</th><th class="num"><i class="ti ti-clock"></i> Opening Bal</th><th class="num"><i class="ti ti-arrow-down-circle"></i> Period Dr</th><th class="num"><i class="ti ti-arrow-up-circle"></i> Period Cr</th><th class="num"><i class="ti ti-minus-circle"></i> Closing Dr</th><th class="num"><i class="ti ti-plus-circle"></i> Closing Cr</th></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot><tr class="grand-total"><td colspan="4"><i class="ti ti-calculator"></i> TOTAL</td>${numCell(d.totalDr,'')}<td></td>${numCell(d.totalCr,'')}</tr></tfoot>
    </table></div>
    <div style="padding:8px 16px;font-size:11.5px;color:${d.balanced?'#15803d':'#dc2626'}">
      <i class="ti ${d.balanced?'ti-circle-check':'ti-alert-circle'}"></i>
      ${d.balanced ? '<b>Trial Balance is BALANCED</b> — All debits equal all credits ✓' : `⚠ Out of balance by ${fmtMoney(Math.abs(d.totalDr - d.totalCr))}`}
    </div>`;
}

// ── 2. Balance Sheet (IAS 1 — Statement of Financial Position) ────────────────
function renderBalanceSheet(d, from) {
  const asOf = fmtDate(d.asOf);
  const balCheck = d.balanced
    ? `<div style="padding:8px 16px;font-size:11.5px;color:#15803d"><i class="ti ti-circle-check"></i> Balance Sheet is BALANCED — Assets = Liabilities + Equity ✓</div>`
    : `<div style="padding:8px 16px;font-size:11.5px;color:#dc2626"><i class="ti ti-alert-circle"></i> Out of balance by ${fmtMoney(Math.abs((d.totals.Asset||0) - (d.totals.Liability||0) - (d.totals.Equity||0)))}</div>`;

  function sectionRows(items) {
    if (!items || !items.length) return `<tr><td colspan="2" style="text-align:center;padding:10px;color:var(--text3);font-size:11px">No transactions</td></tr>`;
    return items.map(r => `
      <tr>
        <td style="padding-left:24px;font-size:11.5px;color:var(--text2)">
          ${r._synthetic ? `<i style="font-size:10px;color:#64748b">${esc(r.ledger_name)}</i>` : `${esc(r.ledger_code)} — ${esc(r.ledger_name)}`}
        </td>
        ${numCell(r.balance, r.balance < 0 ? 'loss-amt' : '')}
      </tr>`).join('');
  }

  const totalLE = (d.totals.Liability||0) + (d.totals.Equity||0);

  return rptHeader('Statement of Financial Position (Balance Sheet)', `As of ${asOf}`) + `
  <div style="display:grid;grid-template-columns:1fr 1fr;gap:0;border:1px solid var(--border);border-radius:8px;overflow:hidden">

    <!-- LEFT: ASSETS -->
    <div style="border-right:1px solid var(--border)">
      <div style="padding:8px 14px;background:#eff6ff;font-size:11px;font-weight:700;color:#1e40af;text-transform:uppercase;letter-spacing:.5px;border-bottom:1px solid var(--border)">
        <i class="ti ti-building-bank" style="margin-right:6px"></i> ASSETS
      </div>
      <table class="report-table" style="margin:0">
        <thead><tr><th><i class="ti ti-book-2"></i> Account</th><th class="num"><i class="ti ti-currency-taka"></i> BDT</th></tr></thead>
        <tbody>
          <tr class="section-header"><td><i class="ti ti-building-skyscraper"></i> NON-CURRENT ASSETS</td><td class="num">${fmtMoney(0)}</td></tr>
          <tr><td colspan="2" style="text-align:center;padding:6px;color:var(--text3);font-size:11px">— Add Fixed Assets via Opening Balance Journal —</td></tr>
          <tr class="section-header"><td><i class="ti ti-wallet"></i> CURRENT ASSETS</td><td class="num">${fmtMoney(d.totals.Asset||0)}</td></tr>
          ${sectionRows(d.sections.Asset)}
          <tr class="grand-total"><td><i class="ti ti-sum"></i> TOTAL ASSETS</td>${numCell(d.totals.Asset||0)}</tr>
        </tbody>
      </table>
    </div>

    <!-- RIGHT: LIABILITIES & EQUITY -->
    <div>
      <div style="padding:8px 14px;background:#fdf4ff;font-size:11px;font-weight:700;color:#7c3aed;text-transform:uppercase;letter-spacing:.5px;border-bottom:1px solid var(--border)">
        <i class="ti ti-scale" style="margin-right:6px"></i> LIABILITIES & EQUITY
      </div>
      <table class="report-table" style="margin:0">
        <thead><tr><th><i class="ti ti-book-2"></i> Account</th><th class="num"><i class="ti ti-currency-taka"></i> BDT</th></tr></thead>
        <tbody>
          <tr class="section-header"><td><i class="ti ti-credit-card"></i> CURRENT LIABILITIES</td><td class="num">${fmtMoney(d.totals.Liability||0)}</td></tr>
          ${sectionRows(d.sections.Liability)}
          <tr class="subtotal"><td><i class="ti ti-calculator"></i> Total Liabilities</td>${numCell(d.totals.Liability||0)}</tr>

          <tr class="section-header"><td><i class="ti ti-crown"></i> EQUITY</td><td class="num">${fmtMoney(d.totals.Equity||0)}</td></tr>
          ${sectionRows(d.sections.Equity)}
          ${d.netProfit !== 0 ? '' : ''}
          <tr class="subtotal"><td><i class="ti ti-calculator"></i> Total Equity</td>${numCell(d.totals.Equity||0)}</tr>

          <tr class="grand-total"><td><i class="ti ti-sum"></i> TOTAL LIABILITIES & EQUITY</td>${numCell(totalLE)}</tr>
        </tbody>
      </table>
    </div>

  </div>
  ${balCheck}
  <div style="padding:6px 16px;font-size:10px;color:var(--text3)">
    <i class="ti ti-info-circle"></i>
    Note: Non-current assets, long-term liabilities and paid-up capital are reflected only after Opening Balance Journal (OBJ) entries are posted.
    Net profit for the period is automatically included in Equity as per IAS 1.
  </div>`;
}

// ── 3. Income Statement (IAS 1 — Multi-level P&L) ────────────────────────────
function renderIncomeStatement(d, from, to) {
  const pLabel = periodLabel(from, to);

  function expRows(items, label) {
    if (!items || !items.length) return '';
    const rows = items.map(r => `
      <tr>
        <td style="padding-left:24px;font-size:11.5px">${esc(r.ledger_code)} — ${esc(r.ledger_name)}</td>
        ${numCell(r.total_debit - r.total_credit)}
      </tr>`).join('');
    const total = items.reduce((s,r) => s + r.total_debit - r.total_credit, 0);
    return `<tr class="section-header"><td><i class="ti ti-minus"></i> ${label}</td><td class="num">${fmtMoney(total)}</td></tr>${rows}`;
  }

  const incRows = (d.income||[]).map(r => `
    <tr>
      <td style="padding-left:24px;font-size:11.5px">${esc(r.ledger_code)} — ${esc(r.ledger_name)}</td>
      ${numCell(r.total_credit - r.total_debit)}
    </tr>`).join('');

  const gpClass  = d.grossProfit  >= 0 ? 'profit-row' : 'loss-row';
  const ebitClass= d.ebit         >= 0 ? 'profit-row' : 'loss-row';
  const netClass = d.netProfit    >= 0 ? 'profit-row' : 'loss-row';
  const gpLabel  = d.grossProfit  >= 0 ? '<i class="ti ti-trending-up"></i> GROSS PROFIT' : '<i class="ti ti-trending-down"></i> GROSS LOSS';
  const ebitLabel= d.ebit         >= 0 ? '<i class="ti ti-chart-bar"></i> OPERATING PROFIT (EBIT)' : '<i class="ti ti-chart-bar"></i> OPERATING LOSS';
  const netLabel = d.netProfit    >= 0 ? '<i class="ti ti-rosette"></i> NET PROFIT BEFORE TAX' : '<i class="ti ti-alert-triangle"></i> NET LOSS BEFORE TAX';

  const hasCOR     = (d.costOfRevenue||[]).length > 0;
  const hasOpExp   = (d.operatingExp||[]).length > 0;
  const hasFinance = (d.financeExp||[]).length > 0;
  const hasOther   = (d.otherExp||[]).length > 0;

  return rptHeader('Income Statement / Profit & Loss', pLabel) + `
  <div class="table-container"><table class="report-table">
    <thead><tr><th><i class="ti ti-list"></i> Particulars</th><th class="num"><i class="ti ti-currency-taka"></i> BDT</th></tr></thead>
    <tbody>
      <!-- REVENUE -->
      <tr class="section-header"><td><i class="ti ti-trending-up"></i> REVENUE</td><td class="num">${fmtMoney(d.totalIncome)}</td></tr>
      ${incRows || '<tr><td colspan="2" style="text-align:center;color:var(--text3);font-size:11px;padding:8px"><i class="ti ti-inbox"></i> No revenue posted in this period</td></tr>'}
      <tr class="subtotal"><td><i class="ti ti-calculator"></i> Total Revenue</td>${numCell(d.totalIncome)}</tr>

      <!-- COST OF REVENUE -->
      ${hasCOR ? expRows(d.costOfRevenue, 'COST OF REVENUE / DIRECT COSTS') : ''}
      ${hasCOR ? `<tr class="${gpClass}" style="font-size:12px"><td>${gpLabel}</td>${numCell(Math.abs(d.grossProfit))}</tr>` : ''}

      <!-- OPERATING EXPENSES -->
      ${hasOpExp ? expRows(d.operatingExp, 'OPERATING EXPENSES') : ''}
      <tr class="${ebitClass}" style="font-size:12px"><td>${ebitLabel}</td>${numCell(Math.abs(d.ebit))}</tr>

      <!-- FINANCE COSTS -->
      ${hasFinance ? expRows(d.financeExp, 'FINANCE COSTS') : ''}

      <!-- OTHER EXPENSES -->
      ${hasOther ? expRows(d.otherExp, 'OTHER EXPENSES') : ''}

      <!-- ALL EXPENSES TOTAL (if no sub-classification) -->
      ${!hasCOR && !hasOpExp && !hasFinance && !hasOther && (d.expense||[]).length > 0 ? `
        <tr class="section-header"><td>EXPENSES</td><td class="num">${fmtMoney(d.totalExpense)}</td></tr>
        ${(d.expense||[]).map(r=>`<tr><td style="padding-left:24px;font-size:11.5px">${esc(r.ledger_code)} — ${esc(r.ledger_name)}</td>${numCell(r.total_debit - r.total_credit)}</tr>`).join('')}
        <tr class="subtotal"><td><i class="ti ti-calculator"></i> Total Expenses</td>${numCell(d.totalExpense)}</tr>
      ` : ''}

      <!-- NET PROFIT / LOSS -->
      <tr class="${netClass}" style="font-size:13px;font-weight:700">
        <td>${netLabel}</td>${numCell(Math.abs(d.netProfit))}
      </tr>
    </tbody>
  </table></div>
  <div style="padding:6px 16px;font-size:10px;color:var(--text3)">
    <i class="ti ti-info-circle"></i>
    Note: Per IAS 1, this net profit is automatically reflected in the Equity section of the Balance Sheet as Retained Earnings.
  </div>`;
}

// ── 4. Cash Flow Statement (IAS 7 — Direct Method) ───────────────────────────
function renderCashFlow(d, from, to) {
  const pLabel = periodLabel(from, to);

  function cfSection(title, data, icon, color) {
    if (!data) return '';
    const inRows  = (data.inflows||[]).map(r =>
      `<tr><td>${fmtDate(r.voucher_date)}</td><td class="mono">${esc(r.voucher_no)}</td>
       <td>${esc(r.narration||'')}</td><td>${esc(r.ledger_name)}</td>
       ${numCell(r.amount)}<td></td></tr>`).join('');
    const outRows = (data.outflows||[]).map(r =>
      `<tr><td>${fmtDate(r.voucher_date)}</td><td class="mono">${esc(r.voucher_no)}</td>
       <td>${esc(r.narration||'')}</td><td>${esc(r.ledger_name)}</td>
       <td></td>${numCell(r.amount)}</tr>`).join('');
    const totalIn  = (data.inflows||[]).reduce((s,r) => s+r.amount, 0);
    const totalOut = (data.outflows||[]).reduce((s,r) => s+r.amount, 0);
    const net      = data.net !== undefined ? data.net : (totalIn - totalOut);
    const netClass = net >= 0 ? '#15803d' : '#dc2626';

    return `
      <tr class="section-header"><td colspan="6"><i class="ti ${icon}"></i> ${title}</td></tr>
      <tr style="background:#f0fdf4"><td colspan="4" style="padding-left:16px;font-size:10px;font-weight:600;color:#64748b">RECEIPTS / INFLOWS</td>
        <td class="num" style="font-size:10px;font-weight:600;color:#64748b">INFLOW (Dr)</td>
        <td class="num" style="font-size:10px;font-weight:600;color:#64748b">OUTFLOW (Cr)</td></tr>
      ${inRows  || '<tr><td colspan="6" style="text-align:center;color:var(--text3);font-size:10px;padding:5px">No inflows</td></tr>'}
      <tr style="background:#fef2f2"><td colspan="4" style="padding-left:16px;font-size:10px;font-weight:600;color:#64748b">PAYMENTS / OUTFLOWS</td><td></td><td></td></tr>
      ${outRows || '<tr><td colspan="6" style="text-align:center;color:var(--text3);font-size:10px;padding:5px">No outflows</td></tr>'}
      <tr class="subtotal"><td colspan="4">Net ${title}</td>${numCell(Math.abs(net))}<td></td></tr>
      <tr style="background:#f8fafc"><td colspan="5" style="padding-left:16px;font-size:11px;font-weight:600;color:${netClass}">
        ${net >= 0 ? '▲ Net Cash Inflow' : '▼ Net Cash Outflow'}: <b>${fmtMoney(Math.abs(net))}</b></td><td></td></tr>`;
  }

  const openingCash = d.openingCash || 0;
  const closingCash = d.closingCash || 0;
  const netChange   = d.netChange   || 0;

  return rptHeader('Cash Flow Statement', pLabel) + `
  <div class="table-container"><table class="report-table">
    <thead><tr>
      <th><i class="ti ti-calendar"></i> Date</th><th><i class="ti ti-file-invoice"></i> Voucher No</th><th><i class="ti ti-notes"></i> Narration</th><th><i class="ti ti-book"></i> Account</th>
      <th class="num"><i class="ti ti-arrow-down-circle" style="color:#86efac"></i> Inflow (Dr)</th><th class="num"><i class="ti ti-arrow-up-circle" style="color:#fca5a5"></i> Outflow (Cr)</th>
    </tr></thead>
    <tbody>
      ${cfSection('A. OPERATING ACTIVITIES', d.operating, 'ti-settings-2', '#15803d')}
      ${cfSection('B. INVESTING ACTIVITIES', d.investing, 'ti-chart-bar', '#0369a1')}
      ${cfSection('C. FINANCING ACTIVITIES', d.financing, 'ti-cash', '#7c3aed')}

      <!-- RECONCILIATION -->
      <tr class="section-header"><td colspan="6"><i class="ti ti-refresh"></i> CASH & BANK RECONCILIATION</td></tr>
      <tr><td colspan="4" style="padding-left:16px;font-size:11.5px"><i class="ti ti-door-enter"></i> Opening Cash & Bank Balance (${from ? fmtDate(from) : 'Beginning'})</td>
        ${numCell(openingCash)}<td></td></tr>
      <tr><td colspan="4" style="padding-left:16px;font-size:11.5px"><i class="ti ti-plus"></i> Add: Net Change in Cash</td>
        ${netChange >= 0 ? numCell(netChange) : `<td></td>`}${netChange < 0 ? numCell(Math.abs(netChange)) : `<td></td>`}</tr>
      <tr class="grand-total"><td colspan="4"><i class="ti ti-door-exit"></i> CLOSING CASH & BANK BALANCE (${to ? fmtDate(to) : 'End'})</td>
        ${numCell(closingCash)}<td></td></tr>
    </tbody>
  </table></div>
  <div style="padding:6px 16px;font-size:10px;color:var(--text3)">
    <i class="ti ti-info-circle"></i>
    IAS 7 Direct Method — Cash flows classified by Operating, Investing and Financing activities.
    Only actual Bank/Cash ledger movements included; AR/AP sub-ledger entries excluded.
  </div>`;
}

// ── 5. Ledger Statement ───────────────────────────────────────────────────────
function renderLedgerStatement(d, from, to) {
  if (!d.ledger) return '<div style="padding:20px;color:var(--text3)">No ledger selected or no data found.</div>';
  const rows = d.lines.map(r => `
    <tr>
      <td>${fmtDate(r.voucher_date)}</td>
      <td class="mono">${esc(r.voucher_no)}</td>
      <td><span class="badge" style="background:#eff6ff;color:#1e40af;font-size:10px">${esc(r.voucher_type)}</span></td>
      <td>${esc(r.narration||'')} ${r.description?'<span style="color:var(--text3)">— '+esc(r.description)+'</span>':''}</td>
      ${numCell(r.debit)}
      ${numCell(r.credit)}
      ${numCell(r.runningBalance)}
    </tr>`).join('');
  return rptHeader(`Ledger Statement — ${d.ledger.code} ${d.ledger.name}`, periodLabel(from,to)) + `
    <div class="table-container"><table class="report-table">
      <thead><tr><th><i class="ti ti-calendar-event"></i> Date</th><th><i class="ti ti-file-invoice"></i> Voucher No</th><th><i class="ti ti-tag"></i> Type</th><th><i class="ti ti-notes"></i> Description</th><th class="num"><i class="ti ti-arrow-down-circle" style="color:#86efac"></i> Debit</th><th class="num"><i class="ti ti-arrow-up-circle" style="color:#fca5a5"></i> Credit</th><th class="num"><i class="ti ti-scale"></i> Balance</th></tr></thead>
      <tbody>
        <tr style="background:#f8fafc"><td colspan="4" style="color:var(--text3);font-style:italic"><i class="ti ti-door-enter"></i> Opening Balance</td>${numCell(0)}<td></td>${numCell(d.openingBalance)}</tr>
        ${rows||'<tr><td colspan="7" style="text-align:center;color:var(--text3)">No transactions in this period</td></tr>'}
      </tbody>
      <tfoot><tr class="grand-total"><td colspan="4"><i class="ti ti-door-exit"></i> CLOSING BALANCE</td><td></td><td></td>${numCell(d.closingBalance)}</tr></tfoot>
    </table></div>`;
}

// ── 6. Customer AR ────────────────────────────────────────────────────────────
function renderCustomerAR(rows, from, to) {
  const trs = rows.map(r => `
    <tr>
      <td class="mono">${esc(r.cust_code)}</td>
      <td>${esc(r.cust_name)}</td>
      <td class="mono">${esc(r.ledger_code)}</td>
      ${numCell(r.opening_balance)}
      ${numCell(r.total_debit)}
      ${numCell(r.total_credit)}
      ${numCell(r.balance, r.balance>0?'':'')}
    </tr>`).join('');
  const totBal = rows.reduce((s,r)=>s+r.balance, 0);
  return rptHeader('Customer AR Report', periodLabel(from,to)) + `
    <div class="table-container"><table class="report-table">
      <thead><tr><th><i class="ti ti-hash"></i> Code</th><th><i class="ti ti-user"></i> Customer</th><th><i class="ti ti-address-book"></i> AR Ledger</th><th class="num"><i class="ti ti-clock"></i> Opening Bal</th><th class="num"><i class="ti ti-arrow-down-circle" style="color:#86efac"></i> Total Dr</th><th class="num"><i class="ti ti-arrow-up-circle" style="color:#fca5a5"></i> Total Cr</th><th class="num"><i class="ti ti-alert-circle" style="color:#f59e0b"></i> Balance Due</th></tr></thead>
      <tbody>${trs||'<tr><td colspan="7" style="text-align:center;color:var(--text3)">No active customers</td></tr>'}</tbody>
      <tfoot><tr class="grand-total"><td colspan="6"><i class="ti ti-sum"></i> TOTAL AR BALANCE</td>${numCell(totBal)}</tr></tfoot>
    </table></div>`;
}

// ── 7. Supplier AP ────────────────────────────────────────────────────────────
function renderSupplierAP(rows, from, to) {
  const trs = rows.map(r => `
    <tr>
      <td class="mono">${esc(r.supp_code)}</td>
      <td>${esc(r.supp_name)}</td>
      <td class="mono">${esc(r.ledger_code)}</td>
      ${numCell(r.opening_balance)}
      ${numCell(r.total_debit)}
      ${numCell(r.total_credit)}
      ${numCell(r.balance)}
    </tr>`).join('');
  const totBal = rows.reduce((s,r)=>s+r.balance, 0);
  return rptHeader('Supplier AP Report', periodLabel(from,to)) + `
    <div class="table-container"><table class="report-table">
      <thead><tr><th><i class="ti ti-hash"></i> Code</th><th><i class="ti ti-truck"></i> Supplier</th><th><i class="ti ti-address-book"></i> AP Ledger</th><th class="num"><i class="ti ti-clock"></i> Opening Bal</th><th class="num"><i class="ti ti-arrow-down-circle" style="color:#86efac"></i> Total Dr</th><th class="num"><i class="ti ti-arrow-up-circle" style="color:#fca5a5"></i> Total Cr</th><th class="num"><i class="ti ti-alert-circle" style="color:#ef4444"></i> Balance Payable</th></tr></thead>
      <tbody>${trs||'<tr><td colspan="7" style="text-align:center;color:var(--text3)">No active suppliers</td></tr>'}</tbody>
      <tfoot><tr class="grand-total"><td colspan="6"><i class="ti ti-sum"></i> TOTAL AP BALANCE</td>${numCell(totBal)}</tr></tfoot>
    </table></div>`;
}

// ── 8. Cost Center ────────────────────────────────────────────────────────────
function renderCostCenter(rows, from, to) {
  const byCC = {};
  rows.forEach(r => { if(!byCC[r.cc_code]) byCC[r.cc_code]={name:r.cc_name,budget:r.budget,rows:[]}; byCC[r.cc_code].rows.push(r); });
  let html = rptHeader('Cost Center Report', periodLabel(from,to));
  for (const [code, cc] of Object.entries(byCC)) {
    const totalExp = cc.rows.filter(r=>r.account_type==='Expense').reduce((s,r)=>s+r.total_debit-r.total_credit,0);
    const trs = cc.rows.map(r=>`<tr><td style="padding-left:20px"><span class="badge" style="background:#eff6ff;color:#1e40af;font-size:10px">${esc(r.account_type)}</span> ${esc(r.ledger_code)} — ${esc(r.ledger_name)}</td>${numCell(r.total_debit)}${numCell(r.total_credit)}</tr>`).join('');
    html += `<div class="table-container" style="margin-bottom:12px"><table class="report-table">
      <thead><tr><th colspan="3">${esc(code)} — ${esc(cc.name)} (Budget: BDT ${fmtMoney(cc.budget)})</th></tr><tr><th><i class="ti ti-book"></i> Account</th><th class="num"><i class="ti ti-arrow-down-circle"></i> Debit</th><th class="num"><i class="ti ti-arrow-up-circle"></i> Credit</th></tr></thead>
      <tbody>${trs}</tbody>
      <tfoot><tr class="subtotal"><td><i class='ti ti-calculator'></i> Total Expense</td>${numCell(totalExp)}<td></td></tr></tfoot>
    </table></div>`;
  }
  if (!rows.length) html += '<div style="padding:20px;color:var(--text3)">No transactions found for the selected cost center and period.</div>';
  return html;
}

// ── 9. Project ────────────────────────────────────────────────────────────────
function renderProject(rows, from, to) {
  const byProj = {};
  rows.forEach(r => { if(!byProj[r.proj_code]) byProj[r.proj_code]={name:r.proj_name,budget:r.budget,status:r.proj_status,rows:[]}; byProj[r.proj_code].rows.push(r); });
  let html = rptHeader('Project Report', periodLabel(from,to));
  for (const [code, proj] of Object.entries(byProj)) {
    const totalExp = proj.rows.filter(r=>r.account_type==='Expense').reduce((s,r)=>s+r.total_debit-r.total_credit,0);
    const totalInc = proj.rows.filter(r=>r.account_type==='Income').reduce((s,r)=>s+r.total_credit-r.total_debit,0);
    const trs = proj.rows.map(r=>`<tr><td style="padding-left:20px"><span class="badge" style="background:#eff6ff;color:#1e40af;font-size:10px">${esc(r.account_type)}</span> ${esc(r.ledger_code)} — ${esc(r.ledger_name)}</td>${numCell(r.total_debit)}${numCell(r.total_credit)}</tr>`).join('');
    html += `<div class="table-container" style="margin-bottom:12px"><table class="report-table">
      <thead><tr><th colspan="3">${esc(code)} — ${esc(proj.name)} | Status: ${esc(proj.status)} | Budget: BDT ${fmtMoney(proj.budget)}</th></tr><tr><th><i class="ti ti-book"></i> Account</th><th class="num"><i class="ti ti-arrow-down-circle"></i> Debit</th><th class="num"><i class="ti ti-arrow-up-circle"></i> Credit</th></tr></thead>
      <tbody>${trs}</tbody>
      <tfoot>
        <tr class="subtotal"><td><i class='ti ti-trending-up'></i> Total Income</td><td></td>${numCell(totalInc)}</tr>
        <tr class="subtotal"><td><i class='ti ti-minus'></i> Total Expense</td>${numCell(totalExp)}<td></td></tr>
        <tr class="${totalInc-totalExp>=0?'profit-row':'loss-row'}"><td>${totalInc-totalExp>=0?'<i class="ti ti-rosette"></i> Project Surplus':'<i class="ti ti-alert-triangle"></i> Project Deficit'}</td>${numCell(Math.abs(totalInc-totalExp))}<td></td></tr>
      </tfoot>
    </table></div>`;
  }
  if (!rows.length) html += '<div style="padding:20px;color:var(--text3)">No transactions linked to projects in this period.</div>';
  return html;
}

// ── 10. Voucher Register ──────────────────────────────────────────────────────
function renderVoucherRegister(rows, from, to) {
  const statColor = { posted:'#15803d', pending:'#92400e', draft:'#6b7280', rejected:'#991b1b', returned:'#7c3aed' };
  const trs = rows.map(r => `
    <tr onclick="navigate('voucher-view','${r.id}')" style="cursor:pointer">
      <td>${fmtDate(r.voucher_date)}</td>
      <td class="mono">${esc(r.voucher_no)}</td>
      <td><span class="badge" style="background:#eff6ff;color:#1e40af;font-size:10px">${esc(r.voucher_type)}</span></td>
      <td>${esc(r.narration||'')}</td>
      <td>${esc(r.reference_no||'—')}</td>
      <td>${esc(r.cost_center_name||'—')}</td>
      ${numCell(r.total_debit)}
      ${numCell(r.total_credit)}
      <td><span class="badge" style="background:${statColor[r.status]||'#6b7280'}15;color:${statColor[r.status]||'#6b7280'}">${r.status}</span></td>
      <td style="font-size:11px;color:var(--text3)">${esc(r.created_by_name||'')}</td>
    </tr>`).join('');
  const totDr = rows.reduce((s,r)=>s+r.total_debit,0);
  const totCr = rows.reduce((s,r)=>s+r.total_credit,0);
  return rptHeader(`Voucher Register (${rows.length} vouchers)`, periodLabel(from,to)) + `
    <div class="table-container"><table class="report-table">
      <thead><tr><th><i class="ti ti-calendar-event"></i> Date</th><th><i class="ti ti-file-invoice"></i> Voucher No</th><th><i class="ti ti-tag"></i> Type</th><th><i class="ti ti-notes"></i> Narration</th><th><i class="ti ti-link"></i> Reference</th><th><i class="ti ti-chart-pie"></i> Cost Center</th><th class="num"><i class="ti ti-arrow-down-circle" style="color:#86efac"></i> Debit</th><th class="num"><i class="ti ti-arrow-up-circle" style="color:#fca5a5"></i> Credit</th><th><i class="ti ti-activity"></i> Status</th><th><i class="ti ti-user"></i> Created By</th></tr></thead>
      <tbody>${trs||'<tr><td colspan="10" style="text-align:center;color:var(--text3)">No vouchers found</td></tr>'}</tbody>
      <tfoot><tr class="grand-total"><td colspan="6">TOTALS (${rows.length} vouchers)</td>${numCell(totDr)}${numCell(totCr)}<td colspan="2"></td></tr></tfoot>
    </table></div>`;
}

// ── Print / PDF ───────────────────────────────────────────────────────────────
async function printReport() {
  const out = document.getElementById('report-output');
  if (!out || out.innerHTML.includes('Generate')) { showToast('Generate the report first', 'warning'); return; }
  const meta = REPORT_LIST.find(r => r.id === currentReportId);

  await getCompanySettings();

  const range = currentReportRange || {};
  const headerOpts = currentReportId === 'balance-sheet'
    ? { asOf: range.asOf, from: range.from }
    : { from: range.from, to: range.to };

  const headerHtml = buildPrintHeaderHtml(meta?.label || 'Report', headerOpts);

  const w = window.open('', '_blank');
  w.document.write(`<!DOCTYPE html><html><head><title>${meta?.label||'Report'} — ${esc((COMPANY_SETTINGS&&COMPANY_SETTINGS.company_name)||'PHI Group ERP')}</title>
  <style>
    body { font-family: Arial, sans-serif; font-size: 11px; color: #1e293b; margin: 20px; }
    h1 { font-size: 16px; color: #1e2a4a; margin-bottom: 2px; }
    .subtitle { font-size: 10px; color: #64748b; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { background: #1e2a4a; color: #fff; padding: 5px 8px; text-align: left; font-size: 10px; }
    th.num { text-align: right; }
    td { padding: 4px 8px; border-bottom: 1px solid #e2e8f0; }
    td.num { text-align: right; font-family: monospace; }
    tr:nth-child(even) td { background: #f8fafc; }
    tr.section-header td { background: #1e2a4a; color: #fff; font-weight: bold; }
    tr.subtotal td { background: #e0e7ff; font-weight: bold; border-top: 1.5px solid #2563eb; }
    tr.grand-total td { background: #1e2a4a; color: #fff; font-weight: bold; }
    tr.profit-row td { background: #f0fdf4; color: #15803d; font-weight: bold; }
    tr.loss-row td { background: #fef2f2; color: #991b1b; font-weight: bold; }
    .badge { display: inline-block; padding: 1px 5px; border-radius: 3px; font-size: 9px; }
    .report-title-bar h2 { font-size: 14px; color: #1e2a4a; }
    .report-title-bar p { font-size: 9px; color: #64748b; }
    @media print { body { margin: 8px; } }
    ${PRINT_HEADER_CSS}
  </style></head><body>
  ${headerHtml}
  ${out.innerHTML}
  </body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 600);
}

// ── Excel Export ──────────────────────────────────────────────────────────────
function exportReportExcel() {
  if (!currentReportData) { showToast('Generate the report first', 'warning'); return; }
  const meta = REPORT_LIST.find(r => r.id === currentReportId);

  // Build CSV (opens in Excel)
  let csv = '';
  const q = s => `"${String(s||'').replace(/"/g, '""')}"`;
  const row = (...cols) => cols.map(q).join(',') + '\r\n';

  csv += row('PHI Group ERP — ' + (meta?.label||'Report'));
  csv += row('Generated:', new Date().toLocaleString());
  csv += '\r\n';

  switch (currentReportId) {
    case 'trial-balance': {
      const d = currentReportData;
      csv += row('COA Code','COA Name','Ledger Code','Ledger Name','Account Type','Opening Bal','Period Dr','Period Cr','Closing Dr','Closing Cr');
      d.lines.forEach(l => csv += row(l.coa_code,l.coa_name,l.code,l.name,l.account_type,l.opening_balance,l.period_debit,l.period_credit,l.closingDr,l.closingCr));
      csv += row('','','','','TOTAL','',d.totalDr,'',d.totalCr,'');
      break;
    }
    case 'income-statement': {
      const d = currentReportData;
      csv += row('Type','Ledger Code','Ledger Name','Debit','Credit','Net Amount');
      d.income.forEach(r => csv += row('Income',r.ledger_code,r.ledger_name,r.total_debit,r.total_credit,r.total_credit-r.total_debit));
      csv += row('','','TOTAL INCOME','','',d.totalIncome);
      d.expense.forEach(r => csv += row('Expense',r.ledger_code,r.ledger_name,r.total_debit,r.total_credit,r.total_debit-r.total_credit));
      csv += row('','','TOTAL EXPENSE','','',d.totalExpense);
      csv += row('','',d.netProfit>=0?'NET PROFIT':'NET LOSS','','',Math.abs(d.netProfit));
      break;
    }
    case 'ledger-statement': {
      const d = currentReportData;
      csv += row('Date','Voucher No','Type','Narration','Description','Debit','Credit','Running Balance');
      csv += row('Opening Balance','','','','','','',d.openingBalance);
      d.lines.forEach(l => csv += row(l.voucher_date,l.voucher_no,l.voucher_type,l.narration,l.description,l.debit,l.credit,l.runningBalance));
      csv += row('Closing Balance','','','','','','',d.closingBalance);
      break;
    }
    case 'voucher-register': {
      csv += row('Date','Voucher No','Type','Narration','Reference','Status','Debit','Credit','Created By');
      currentReportData.forEach(r => csv += row(r.voucher_date,r.voucher_no,r.voucher_type,r.narration,r.reference_no,r.status,r.total_debit,r.total_credit,r.created_by_name));
      break;
    }
    case 'customer-ar': {
      csv += row('Customer Code','Customer Name','AR Ledger','Opening Balance','Period Dr','Period Cr','Balance Due');
      currentReportData.forEach(r => csv += row(r.cust_code,r.cust_name,r.ledger_code,r.opening_balance,r.total_debit,r.total_credit,r.balance));
      break;
    }
    case 'supplier-ap': {
      csv += row('Supplier Code','Supplier Name','AP Ledger','Opening Balance','Period Dr','Period Cr','Balance Payable');
      currentReportData.forEach(r => csv += row(r.supp_code,r.supp_name,r.ledger_code,r.opening_balance,r.total_debit,r.total_credit,r.balance));
      break;
    }
    case 'cash-flow': {
      const d = currentReportData;
      csv += row('Date','Voucher No','Narration','Account','Inflow','Outflow');
      d.inflows.forEach(r  => csv += row(r.voucher_date,r.voucher_no,r.narration,r.ledger_name,r.amount,''));
      d.outflows.forEach(r => csv += row(r.voucher_date,r.voucher_no,r.narration,r.ledger_name,'',r.amount));
      csv += row('','','TOTAL','',d.totalIn,d.totalOut);
      csv += row('','','NET FLOW','',d.netFlow,'');
      break;
    }
    default: {
      // Generic: dump as JSON rows
      if (Array.isArray(currentReportData)) {
        const keys = Object.keys(currentReportData[0]||{});
        csv += row(...keys);
        currentReportData.forEach(r => csv += row(...keys.map(k => r[k])));
      }
    }
  }

  const blob = new Blob(['\uFEFF' + csv], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `PHI-ERP-${currentReportId}-${new Date().toISOString().slice(0,10)}.xlsx`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('Excel downloaded ✓', 'success');
}

// ── Export CSV ────────────────────────────────────────────────
function exportReportCSV() {
  if (!currentReportData) { showToast('Generate the report first', 'warning'); return; }
  const meta = REPORT_LIST.find(r => r.id === currentReportId);
  let csv = '';
  const q = s => `"${String(s||'').replace(/"/g, '""')}"`;
  const row = (...cols) => cols.map(q).join(',') + '\r\n';
  csv += row((meta?.label||'Report') + ' — PHI Group ERP');
  csv += row('Generated:', new Date().toLocaleString());
  csv += '\r\n';
  switch (currentReportId) {
    case 'trial-balance': {
      const d = currentReportData;
      csv += row('COA Code','COA Name','Ledger Code','Ledger Name','Type','Opening Bal','Period Dr','Period Cr','Closing Dr','Closing Cr');
      d.lines.forEach(l => csv += row(l.coa_code,l.coa_name,l.code,l.name,l.account_type,l.opening_balance,l.period_debit,l.period_credit,l.closingDr,l.closingCr));
      csv += row('','','','','TOTAL','',d.totalDr,'',d.totalCr,'');
      break;
    }
    case 'income-statement': {
      const d = currentReportData;
      csv += row('Type','Ledger Code','Ledger Name','Debit','Credit','Net');
      d.income.forEach(r => csv += row('Income',r.ledger_code,r.ledger_name,r.total_debit,r.total_credit,r.total_credit-r.total_debit));
      csv += row('','','TOTAL INCOME','','',d.totalIncome);
      d.expense.forEach(r => csv += row('Expense',r.ledger_code,r.ledger_name,r.total_debit,r.total_credit,r.total_debit-r.total_credit));
      csv += row('','','TOTAL EXPENSE','','',d.totalExpense);
      csv += row('','',d.netProfit>=0?'NET PROFIT':'NET LOSS','','',Math.abs(d.netProfit));
      break;
    }
    case 'ledger-statement': {
      const d = currentReportData;
      csv += row('Date','Voucher No','Type','Narration','Description','Debit','Credit','Running Balance');
      csv += row('Opening Balance','','','','','','',d.openingBalance);
      d.lines.forEach(l => csv += row(l.voucher_date,l.voucher_no,l.voucher_type,l.narration,l.description,l.debit,l.credit,l.runningBalance));
      csv += row('Closing Balance','','','','','','',d.closingBalance);
      break;
    }
    case 'voucher-register':
      csv += row('Date','Voucher No','Type','Narration','Reference','Status','Debit','Credit','Created By');
      currentReportData.forEach(r => csv += row(r.voucher_date,r.voucher_no,r.voucher_type,r.narration,r.reference_no,r.status,r.total_debit,r.total_credit,r.created_by_name));
      break;
    case 'customer-ar':
      csv += row('Customer Code','Customer Name','AR Ledger','Opening Balance','Period Dr','Period Cr','Balance Due');
      currentReportData.forEach(r => csv += row(r.cust_code,r.cust_name,r.ledger_code,r.opening_balance,r.total_debit,r.total_credit,r.balance));
      break;
    case 'supplier-ap':
      csv += row('Supplier Code','Supplier Name','AP Ledger','Opening Balance','Period Dr','Period Cr','Balance Payable');
      currentReportData.forEach(r => csv += row(r.supp_code,r.supp_name,r.ledger_code,r.opening_balance,r.total_debit,r.total_credit,r.balance));
      break;
    case 'cash-flow': {
      const d = currentReportData;
      csv += row('Date','Voucher No','Narration','Account','Inflow','Outflow');
      d.inflows.forEach(r  => csv += row(r.voucher_date,r.voucher_no,r.narration,r.ledger_name,r.amount,''));
      d.outflows.forEach(r => csv += row(r.voucher_date,r.voucher_no,r.narration,r.ledger_name,'',r.amount));
      csv += row('','','NET CASH FLOW','',d.netFlow,'');
      break;
    }
    default:
      if (Array.isArray(currentReportData) && currentReportData.length) {
        const keys = Object.keys(currentReportData[0]);
        csv += row(...keys);
        currentReportData.forEach(r => csv += row(...keys.map(k => r[k])));
      }
  }
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement('a');
  a.href = url;
  a.download = `PHI-ERP-${currentReportId}-${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('CSV downloaded ✓', 'success');
}

// ── Export PDF — opens print dialog with PDF-optimised layout ──
async function exportReportPDF() {
  if (!currentReportData) return showToast('Generate the report first', 'warning');
  await getCompanySettings();
  const cs   = COMPANY_SETTINGS || {};
  const meta = REPORT_LIST.find(r => r.id === currentReportId);
  const reportOutput = document.getElementById('report-output');
  if (!reportOutput || !reportOutput.innerHTML.trim())
    return showToast('Nothing to export — generate report first', 'warning');

  const logoSrc  = cs.logo_path || null;
  const dateStr  = new Date().toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });
  const fileName = `PHI-ERP-${currentReportId}-${new Date().toISOString().slice(0,10)}`;

  const logoHtml = logoSrc
    ? `<img src="${logoSrc}" style="height:52px;object-fit:contain;border-radius:8px;background:#fff;padding:3px;border:1px solid #e2e8f0" onerror="this.style.display='none'">`
    : `<div style="width:52px;height:52px;background:#1e2a4a;border-radius:10px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:22px;font-weight:700">P</div>`;

  const w = window.open('', '_blank');
  if (!w) return showToast('Pop-up blocked — please allow pop-ups and try again', 'warning');

  w.document.write(`<!DOCTYPE html><html><head>
  <meta charset="UTF-8">
  <title>${fileName}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: Arial, sans-serif; font-size: 11px; color: #1e293b; padding: 18px; }
    /* Header */
    .pdf-header { display: flex; align-items: center; gap: 14px; border-bottom: 2.5px solid #1e2a4a; padding-bottom: 10px; margin-bottom: 14px; }
    .pdf-co-name { font-size: 17px; font-weight: 800; color: #1e2a4a; }
    .pdf-rpt-title { font-size: 12px; color: #475569; margin-top: 3px; font-weight: 600; }
    .pdf-meta { margin-left: auto; text-align: right; font-size: 10px; color: #64748b; line-height: 1.6; }
    /* Tables */
    table { width: 100%; border-collapse: collapse; margin: 8px 0; font-size: 10.5px; }
    th { background: #1e2a4a; color: #fff; padding: 5px 7px; text-align: left; font-size: 10px; letter-spacing: .2px; }
    td { padding: 4px 7px; border-bottom: 1px solid #e9ecef; vertical-align: top; }
    .num, th.num { text-align: right; font-family: 'Courier New', monospace; }
    tr:nth-child(even) td { background: #f9fafb; }
    .section-header td { background: #e8edf5 !important; color: #1e2a4a !important; font-weight: 700 !important; }
    .section-total  td { background: #dde3f0 !important; font-weight: 600 !important; }
    .grand-total    td { background: #1e2a4a !important; color: #fff !important; font-weight: 700 !important; }
    /* Cards (summary boxes) */
    .summary-cards { display: grid; grid-template-columns: repeat(4,1fr); gap: 8px; margin-bottom: 12px; }
    .s-card { border: 1px solid #e2e8f0; border-radius: 6px; padding: 8px 10px; }
    .s-label { font-size: 9px; color: #94a3b8; text-transform: uppercase; letter-spacing: .4px; font-weight: 600; }
    .s-value { font-size: 13px; font-weight: 700; color: #1e2a4a; margin-top: 2px; }
    /* Print */
    @media print {
      body { padding: 10px; }
      thead { display: table-header-group; }
      tr { page-break-inside: avoid; }
    }
  </style>
  </head><body>
  <div class="pdf-header">
    ${logoHtml}
    <div>
      <div class="pdf-co-name">${esc(cs.company_name || 'PHI Group ERP')}</div>
      <div class="pdf-rpt-title">${meta?.label || 'Report'}</div>
    </div>
    <div class="pdf-meta">
      Print Date: <b>${dateStr}</b><br>
      System: PHI Group ERP
    </div>
  </div>
  ${reportOutput.innerHTML}
  </body></html>`);
  w.document.close();

  // Auto-trigger print (browser Save as PDF)
  w.onload = () => {
    w.focus();
    setTimeout(() => {
      w.print();
    }, 500);
  };
  // Fallback if onload already fired
  setTimeout(() => { try { w.print(); } catch(e) {} }, 900);
}

