'use strict';

// ════════════════════════════════════════════════════════════
// GLOBAL STATE
// ════════════════════════════════════════════════════════════
let CURRENT_USER = null;
let CURRENT_PAGE = 'dashboard';

const PAGE_TITLES = {
  dashboard:      ['Finance Dashboard', 'PHI ERP › Finance Dashboard'],
  executive:      ['Executive Dashboard', 'PHI ERP › Executive Dashboard'],
  reports:        ['Reports', 'PHI ERP › Reports'],
  approvals:      ['Approval Queue', 'PHI ERP › Approvals › My Queue'],
  'approval-rules': ['Approval Rules', 'PHI ERP › Approvals › Rules Configuration'],
  coa:            ['Chart of Accounts', 'PHI ERP › Accounting › Chart of Accounts'],
  costcenter:     ['Cost Centers', 'PHI ERP › Accounting › Cost Centers'],
  ledgers:        ['Ledgers', 'PHI ERP › Accounting › Ledgers'],
  vouchers:       ['Vouchers', 'PHI ERP › Accounting › Vouchers'],
  'voucher-new':  ['New Voucher', 'PHI ERP › Accounting › New Voucher'],
  'voucher-view': ['Voucher Details', 'PHI ERP › Accounting › Vouchers › Details'],
  customers:      ['Customers', 'PHI ERP › Receivables › Customers'],
  suppliers:      ['Suppliers', 'PHI ERP › Payables › Suppliers'],
  projects:       ['Projects', 'PHI ERP › Projects'],
  audit:          ['Audit Log', 'PHI ERP › System › Audit Log'],
  settings:       ['Company Settings', 'PHI ERP › System › Company Settings'],
  users:          ['User Management', 'PHI ERP › System › User Management'],
  entities:       ['Entity Management', 'PHI ERP › System › Entity Management'],
};

// Apply company name/logo to the sidebar UI
function applyCompanyBranding() {
  const cs = COMPANY_SETTINGS || {};

  // Sidebar company name
  const nameEl = document.getElementById('sidebar-company-name') ||
                 document.querySelector('.sidebar-company .company-name');
  if (nameEl && cs.company_name) nameEl.textContent = cs.company_name;

  // Sidebar system name (top logo area)
  const sysNameEl = document.getElementById('sidebar-system-name');
  if (sysNameEl && cs.company_name) sysNameEl.textContent = cs.company_name;

  // Sidebar logo slot
  const logoSlot = document.getElementById('sidebar-logo-slot');
  if (logoSlot) {
    if (cs.logo_path) {
      // Logo served from public/uploads/ directly
      logoSlot.innerHTML = `<img src="${cs.logo_path}" alt="logo"
        style="width:38px;height:38px;object-fit:contain;border-radius:8px;background:#fff;padding:2px"
        onerror="this.outerHTML='<div class=\'logo-icon\'><i class=\'ti ti-layers-intersect\'></i></div>'">`;
    } else {
      logoSlot.innerHTML = `<i class="ti ti-layers-intersect"></i>`;
    }
  }

  // Page title
  if (cs.company_name) {
    document.title = `${cs.company_name} — Finance Management System`;
  }
}

// ════════════════════════════════════════════════════════════
// AUTH / BOOTSTRAP
// ════════════════════════════════════════════════════════════
window.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('login-form').addEventListener('submit', onLoginSubmit);

  const pwToggle = document.getElementById('login-pw-toggle');
  const pwInput = document.getElementById('login-password');
  if (pwToggle && pwInput) {
    pwToggle.addEventListener('click', () => {
      const showing = pwInput.type === 'text';
      pwInput.type = showing ? 'password' : 'text';
      pwToggle.classList.toggle('ti-eye', showing);
      pwToggle.classList.toggle('ti-eye-off', !showing);
    });
  }

  loadLoginBranding();

  try {
    const me = await API.get('/me');
    onLoggedIn(me);
  } catch (e) {
    showLogin();
  }
});

// Apply company name/logo to the login screen (public, no auth needed)
async function loadLoginBranding() {
  try {
    const b = await API.get('/branding');
    const nameEl = document.getElementById('login-company-name');
    if (nameEl && b.company_name) nameEl.textContent = b.company_name;
    const logoSlot = document.getElementById('login-logo-slot');
    if (logoSlot && b.logo_path) {
      // Logo is stored in public/uploads/ — served directly as /uploads/logo.xxx
      // Strip any query string for display but keep for cache-busting in src
      const src = b.logo_path; // e.g. /uploads/logo.png?v=123456
      logoSlot.innerHTML = `<img src="${src}" alt="logo"
        style="width:64px;height:64px;object-fit:contain;border-radius:12px;background:#fff;padding:4px"
        onerror="this.style.display='none'">`;
    }
    if (b.company_name) document.title = `${b.company_name} — Finance Management System`;
  } catch (e) { /* ignore — defaults remain */ }
}

function showLogin() {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('app-layout').classList.add('hidden');
}

async function onLoginSubmit(e) {
  e.preventDefault();
  const username = document.getElementById('login-username').value.trim();
  const password = document.getElementById('login-password').value;
  const errEl = document.getElementById('login-error');
  errEl.innerHTML = '';
  try {
    const me = await API.post('/login', { username, password });
    onLoggedIn(me);
  } catch (err) {
    errEl.innerHTML = `<div class="alert alert-danger"><i class="ti ti-alert-circle"></i> ${esc(err.message)}</div>`;
  }
}

function onLoggedIn(me) {
  CURRENT_USER = me;
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-layout').classList.remove('hidden');

  const initials = (me.full_name || me.username || '?').split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase();
  document.getElementById('user-avatar').textContent = initials;
  document.getElementById('user-name').textContent = me.full_name;
  document.getElementById('user-role').textContent = `${me.role_name} · PHI Group`;

  refreshApprovalBadge();
  getCompanySettings(true);
  applyCompanyBranding();
  if (me.role_level >= 100) document.getElementById('nav-users').classList.remove('hidden');
  if (me.role_level >= 90)  document.getElementById('nav-entities').classList.remove('hidden');
  navigate('dashboard');
}

async function logout() {
  await API.post('/logout');
  CURRENT_USER = null;
  document.getElementById('login-username').value = '';
  document.getElementById('login-password').value = '';
  showLogin();
}

async function refreshApprovalBadge() {
  try {
    const q = await API.get('/approval-queue');
    const total = (q.vouchers?.length || 0) + (q.masterData?.length || 0);
    const badge = document.getElementById('badge-approvals');
    const dot = document.getElementById('notif-dot');
    if (total > 0) {
      badge.textContent = total;
      badge.classList.remove('hidden');
      dot.classList.remove('hidden');
    } else {
      badge.classList.add('hidden');
      dot.classList.add('hidden');
    }
  } catch (e) { /* ignore */ }
}

// ════════════════════════════════════════════════════════════
// COMPANY SETTINGS (cached) + SHARED PRINT HEADER
// ════════════════════════════════════════════════════════════
let COMPANY_SETTINGS = null;

async function getCompanySettings(force) {
  if (COMPANY_SETTINGS && !force) return COMPANY_SETTINGS;
  try { COMPANY_SETTINGS = await API.get('/company-settings'); }
  catch (e) { COMPANY_SETTINGS = { company_name: 'PHI Group Holdings Ltd', address:'', phone:'', email:'', tin:'', logo_path:'', currency_symbol:'BDT' }; }
  return COMPANY_SETTINGS;
}

/**
 * Build the standard print header HTML used by every printable
 * report and voucher slip.
 *
 * @param {string} docTitle    e.g. "Trial Balance", "Payment Voucher"
 * @param {object} opts
 *   opts.from / opts.to  - date range strings (yyyy-mm-dd) — shown as "Period: DD MMM YYYY to DD MMM YYYY"
 *   opts.asOf            - single "as of" date (Balance Sheet) — shown alongside an optional from
 *   opts.extra           - extra HTML line(s) appended under the period line (e.g. voucher no)
 */
function buildPrintHeaderHtml(docTitle, opts = {}) {
  const cs = COMPANY_SETTINGS || {};
  const logoHtml = cs.logo_path
    ? `<img src="${cs.logo_path}" class="ph-logo" alt="logo">`
    : `<div class="ph-logo ph-logo-placeholder"><i class="ti ti-layers-intersect"></i></div>`;

  let periodHtml = '';
  if (opts.asOf) {
    periodHtml = opts.from
      ? `Period: ${fmtDate(opts.from)} to ${fmtDate(opts.asOf)} (As of ${fmtDate(opts.asOf)})`
      : `As of: ${fmtDate(opts.asOf)}`;
  } else if (opts.from || opts.to) {
    periodHtml = `Period: ${opts.from ? fmtDate(opts.from) : 'Beginning'} to ${opts.to ? fmtDate(opts.to) : 'Today'}`;
  } else {
    periodHtml = 'Period: All dates';
  }

  const contactBits = [cs.address, cs.phone ? `Tel: ${cs.phone}` : '', cs.email, cs.tin ? `TIN: ${cs.tin}` : '']
    .filter(Boolean).join(' &nbsp;|&nbsp; ');

  return `
  <div class="print-header">
    <div class="ph-left">
      ${logoHtml}
      <div class="ph-company">
        <div class="ph-company-name">${esc(cs.company_name || 'PHI Group Holdings Ltd')}</div>
        ${contactBits ? `<div class="ph-company-contact">${contactBits}</div>` : ''}
      </div>
    </div>
    <div class="ph-right">
      <div class="ph-doc-title">${esc(docTitle)}</div>
      <div class="ph-period">${periodHtml}</div>
      ${opts.extra || ''}
      <div class="ph-print-date">Print Date: ${new Date().toLocaleString('en-GB', { day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit' })}</div>
    </div>
  </div>`;
}

const PRINT_HEADER_CSS = `
  .print-header { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; border-bottom:2px solid #1e2a4a; padding-bottom:10px; margin-bottom:14px; }
  .ph-left { display:flex; align-items:center; gap:10px; }
  .ph-logo { width:48px; height:48px; object-fit:contain; }
  .ph-logo-placeholder { width:48px; height:48px; border-radius:8px; background:#1e2a4a; color:#fff; display:flex; align-items:center; justify-content:center; font-size:22px; }
  .ph-company-name { font-size:15px; font-weight:bold; color:#1e2a4a; }
  .ph-company-contact { font-size:9px; color:#64748b; margin-top:2px; max-width:360px; }
  .ph-right { text-align:right; font-size:10px; color:#374151; }
  .ph-doc-title { font-size:13px; font-weight:bold; color:#1e2a4a; margin-bottom:2px; }
  .ph-period { font-size:10px; color:#374151; }
  .ph-print-date { font-size:9px; color:#94a3b8; margin-top:2px; }
`;


async function navigate(page, param) {
  CURRENT_PAGE = page;
  document.querySelectorAll('.nav-item').forEach(el => el.classList.toggle('active', el.dataset.page === page));

  const titles = PAGE_TITLES[page] || [page, 'PHI ERP'];
  document.getElementById('page-title').textContent = titles[0];
  document.getElementById('page-breadcrumb').textContent = titles[1];

  const content = document.getElementById('page-content');
  content.innerHTML = `<div style="text-align:center;padding:60px;color:var(--text3)"><i class="ti ti-loader-2" style="font-size:24px"></i><div style="margin-top:8px;font-size:13px">Loading…</div></div>`;

  try {
    let result;
    switch (page) {
      case 'dashboard': result = renderDashboard(); break;
      case 'executive': result = renderExecutiveDashboard(); break;
      case 'reports':   result = renderReports(); break;
      case 'approvals': result = renderApprovalQueue(); break;
      case 'approval-rules': result = renderApprovalRules(); break;
      case 'coa': result = renderCOA(); break;
      case 'costcenter': result = renderCostCenters(); break;
      case 'ledgers': result = renderLedgers(); break;
      case 'vouchers': result = renderVouchersList(); break;
      case 'voucher-new': result = renderVoucherForm(); break;
      case 'voucher-view': result = renderVoucherView(param); break;
      case 'customers': result = renderCustomers(); break;
      case 'suppliers': result = renderSuppliers(); break;
      case 'projects': result = renderProjects(); break;
      case 'audit': result = renderAuditLog(); break;
      case 'settings': result = renderCompanySettings(); break;
      case 'users': result = renderUserManagement(); break;
      case 'entities': result = renderEntityManagement(); break;
      default: content.innerHTML = `<div class="alert alert-warning"><i class="ti ti-alert-triangle"></i> Page "${esc(page)}" not implemented.</div>`; return;
    }
    // Handle async errors
    if (result && typeof result.catch === 'function') {
      result.catch(e => {
        content.innerHTML = `<div class="alert alert-danger"><i class="ti ti-alert-circle"></i> ${esc(e.message)}</div>`;
        console.error('Page error:', e);
      });
    }
  } catch (e) {
    content.innerHTML = `<div class="alert alert-danger"><i class="ti ti-alert-circle"></i> ${esc(e.message)}</div>`;
    console.error('Navigate error:', e);
  }
}

// ════════════════════════════════════════════════════════════
// TOAST
// ════════════════════════════════════════════════════════════
function showToast(message, type = 'info') {
  const icons = { success: 'ti-circle-check', danger: 'ti-alert-circle', warning: 'ti-alert-triangle', info: 'ti-info-circle' };
  const colors = { success: 'var(--success)', danger: 'var(--danger)', warning: 'var(--warning)', info: 'var(--accent)' };
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<i class="ti ${icons[type] || icons.info}" style="color:${colors[type] || colors.info};font-size:17px"></i><span>${esc(message)}</span>`;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity 0.3s'; setTimeout(() => el.remove(), 300); }, 3500);
}

// ════════════════════════════════════════════════════════════
// MODAL
// ════════════════════════════════════════════════════════════
function openModal(title, bodyHtml, footerHtml) {
  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-content').innerHTML = bodyHtml;
  document.getElementById('modal-footer').innerHTML = footerHtml || `<button class="btn" onclick="closeModal()">Close</button>`;
  document.getElementById('modal-overlay').classList.remove('hidden');
}
function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
}

// ════════════════════════════════════════════════════════════
// DASHBOARD
// ════════════════════════════════════════════════════════════
async function renderDashboard() {
  const [dash, queueRes, vouchers] = await Promise.all([
    API.get('/dashboard'),
    API.get('/approval-queue'),
    API.get('/vouchers'),
  ]);
  const queue = [...(queueRes.vouchers || [])];
  const masterQueue = queueRes.masterData || [];

  const countsByStatus = {};
  dash.counts.forEach(c => countsByStatus[c.status] = c.c);

  const statusMeta = {
    draft:    { label: 'Draft',    color: 'var(--text4)',   icon: 'ti-pencil' },
    pending:  { label: 'Pending Approval', color: 'var(--warning)', icon: 'ti-clock' },
    approved: { label: 'Approved', color: 'var(--info)',    icon: 'ti-thumb-up' },
    posted:   { label: 'Posted',   color: 'var(--success)', icon: 'ti-circle-check' },
    rejected: { label: 'Rejected', color: 'var(--danger)',  icon: 'ti-circle-x' },
    returned: { label: 'Returned', color: 'var(--purple)',  icon: 'ti-corner-up-left' },
  };

  const kpiHtml = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-accent" style="background:var(--accent)"></div>
        <div class="kpi-label">Total Vouchers</div>
        <div class="kpi-value">${vouchers.length}</div>
        <div class="kpi-footer"><i class="ti ti-receipt-2"></i> All voucher types</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-accent" style="background:var(--warning)"></div>
        <div class="kpi-label">Pending Approval</div>
        <div class="kpi-value">${countsByStatus.pending || 0}</div>
        <div class="kpi-footer"><i class="ti ti-clock"></i> Awaiting next approver</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-accent" style="background:var(--success)"></div>
        <div class="kpi-label">Posted (Total Dr)</div>
        <div class="kpi-value">${fmtMoney(dash.totals.posted_debit)}</div>
        <div class="kpi-footer"><i class="ti ti-cash"></i> BDT posted to ledger</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-accent" style="background:var(--purple)"></div>
        <div class="kpi-label">Your Approval Queue</div>
        <div class="kpi-value">${queue.length + masterQueue.length}</div>
        <div class="kpi-footer"><i class="ti ti-user-check"></i> ${queue.length} voucher${queue.length!==1?'s':''} + ${masterQueue.length} master data</div>
      </div>
    </div>`;

  let queueHtml = '';
  if (queue.length > 0) {
    queueHtml = queue.slice(0, 5).map(v => `
      <div class="apq-item">
        <div class="apq-icon" style="background:#fffbeb;color:var(--warning)"><i class="ti ti-clock"></i></div>
        <div class="apq-info">
          <div class="apq-title">${esc(v.voucher_no)} — ${esc(v.narration || v.voucher_type)}</div>
          <div class="apq-sub">Step ${v.current_step}/${v.totalSteps}: ${esc(v.currentStepLabel)} (${esc(v.currentStepRole)})</div>
        </div>
        <div class="apq-amount">${fmtMoney(Math.max(v.total_debit, v.total_credit))}</div>
        <div class="apq-actions">
          <button class="btn btn-sm btn-primary" onclick="navigate('voucher-view','${v.id}')">Review</button>
        </div>
      </div>`).join('');
  } else {
    queueHtml = `<div style="text-align:center;padding:24px;color:var(--text3);font-size:13px"><i class="ti ti-circle-check" style="font-size:24px;display:block;margin-bottom:6px;color:var(--success)"></i>Nothing waiting on your approval.</div>`;
  }

  const recentHtml = vouchers.slice(0, 8).map(v => {
    const meta = statusMeta[v.status] || statusMeta.draft;
    return `
      <div class="activity-item" style="cursor:pointer" onclick="navigate('voucher-view','${v.id}')">
        <div class="activity-icon-wrap" style="background:${meta.color}15;color:${meta.color}"><i class="ti ${meta.icon}"></i></div>
        <div class="activity-body">
          <div class="activity-title">${esc(v.voucher_no)} — ${esc(v.narration || v.voucher_type)}</div>
          <div class="activity-time">${esc(v.created_by_name || '')} · ${fmtDate(v.voucher_date)} · <span style="color:${meta.color}">${meta.label}</span></div>
        </div>
        <div class="activity-amount">${fmtMoney(Math.max(v.total_debit, v.total_credit))}</div>
      </div>`;
  }).join('') || `<div style="text-align:center;padding:24px;color:var(--text3);font-size:13px">No vouchers yet. Create one from "New Voucher".</div>`;

  document.getElementById('page-content').innerHTML = `
    ${kpiHtml}
    <div class="form-grid" style="grid-template-columns: 1.3fr 1fr; align-items:start">
      <div class="card">
        <div class="card-header"><div class="card-title"><i class="ti ti-receipt-2"></i> Recent Vouchers</div>
          <button class="btn btn-sm" onclick="navigate('vouchers')">View all</button></div>
        <div class="card-body" style="padding-top:6px">${recentHtml}</div>
      </div>
      <div class="card">
        <div class="card-header"><div class="card-title"><i class="ti ti-checkbox"></i> Your Approval Queue</div>
          <button class="btn btn-sm" onclick="navigate('approvals')">Open queue</button></div>
        <div class="card-body" style="padding-top:6px">${queueHtml}</div>
      </div>
    </div>`;
}
