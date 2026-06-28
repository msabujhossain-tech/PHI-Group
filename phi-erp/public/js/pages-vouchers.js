'use strict';

const VOUCHER_TYPES = {
  JV: 'Journal Voucher',
  PV: 'Payment Voucher',
  RV: 'Receipt Voucher',
  BV: 'Bank Voucher',
  CV: 'Contra Voucher',
};

const STATUS_META = {
  draft:    { label: 'Draft',    color: 'var(--text4)',   bg: '#f3f4f6' },
  pending:  { label: 'Pending Approval', color: '#92400e', bg: '#fffbeb' },
  approved: { label: 'Approved', color: '#1e40af', bg: '#eff6ff' },
  posted:   { label: 'Posted',   color: '#15803d', bg: '#f0fdf4' },
  rejected: { label: 'Rejected', color: '#991b1b', bg: '#fef2f2' },
  returned: { label: 'Returned', color: '#7c3aed', bg: '#faf5ff' },
};

function statusBadge(status) {
  const m = STATUS_META[status] || STATUS_META.draft;
  return `<span class="badge" style="background:${m.bg};color:${m.color}">${m.label}</span>`;
}

// ════════════════════════════════════════════════════════════
// VOUCHER LIST
// ════════════════════════════════════════════════════════════
async function renderVouchersList() {
  const vouchers = await API.get('/vouchers');

  const rows = vouchers.map(v => `
    <tr style="cursor:pointer" onclick="navigate('voucher-view','${v.id}')">
      <td class="mono">${esc(v.voucher_no)}</td>
      <td>${esc(VOUCHER_TYPES[v.voucher_type] || v.voucher_type)}</td>
      <td>${fmtDate(v.voucher_date)}</td>
      <td>${esc(v.narration || '—')}</td>
      <td class="mono" style="text-align:right">${fmtMoney(v.total_debit)}</td>
      <td class="mono" style="text-align:right">${fmtMoney(v.total_credit)}</td>
      <td>${statusBadge(v.status)}</td>
      <td>${esc(v.created_by_name || '')}</td>
    </tr>`).join('');

  document.getElementById('page-content').innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-receipt-2"></i> All Vouchers</div>
        <button class="btn btn-sm btn-primary" onclick="navigate('voucher-new')"><i class="ti ti-plus"></i> New Voucher</button>
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Voucher No</th><th>Type</th><th>Date</th><th>Narration</th><th style="text-align:right">Debit</th><th style="text-align:right">Credit</th><th>Status</th><th>Created By</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="8" style="text-align:center;color:var(--text3);padding:24px">No vouchers yet. <a href="#" onclick="navigate(\'voucher-new\');return false">Create one</a>.</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

// ════════════════════════════════════════════════════════════
// NEW VOUCHER FORM
// ════════════════════════════════════════════════════════════
let voucherLineCounter = 0;
let voucherLedgers = [];
let voucherCostCenters = [];
let voucherProjects = [];

async function renderVoucherForm() {
  const [ledgers, costCenters, projects, coa, entities] = await Promise.all([
    API.get('/ledgers'), API.get('/cost-centers'), API.get('/projects'), API.get('/coa'), API.get('/entities'),
  ]);
  voucherLedgers = ledgers;
  voucherCostCenters = costCenters;
  voucherProjects = projects;
  // Build COA type map
  coaTypeMap = {};
  coa.forEach(c => { coaTypeMap[c.id] = c.type; });
  voucherLineCounter = 0;

  const today = new Date().toISOString().slice(0, 10);
  const activeEntities = entities.filter(e => e.status === 'active');

  document.getElementById('page-content').innerHTML = `
    <div class="card">
      <div class="card-header"><div class="card-title"><i class="ti ti-book-2"></i> New Voucher</div></div>
      <div class="card-body">
        <div class="form-grid form-grid-4" style="margin-bottom:16px">
          <div class="form-group"><label>Voucher Type</label>
            <select class="form-control" id="v-type" onchange="onVoucherTypeChange()">
              ${Object.entries(VOUCHER_TYPES).map(([k, v]) => `<option value="${k}">${k} — ${v}</option>`).join('')}
            </select>
          </div>
          <div class="form-group"><label>Date</label><input class="form-control" id="v-date" type="date" value="${today}"></div>
          <div class="form-group"><label>Reference No</label><input class="form-control" id="v-reference" placeholder="optional"></div>
          <div class="form-group"><label>Entity / Company <span style="color:var(--danger)">*</span></label>
            <select class="form-control" id="v-entity" required>
              <option value="">— Select Entity —</option>
              ${activeEntities.map(e => `<option value="${e.id}">${esc(e.code)} — ${esc(e.name)}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-group" style="margin-bottom:16px"><label>Narration</label><textarea class="form-control" id="v-narration" placeholder="Describe this transaction…"></textarea></div>
        <div id="v-type-hint" style="font-size:12px;color:var(--accent);margin-bottom:10px;padding:6px 10px;background:#eff6ff;border-radius:6px;display:none"></div>

        <div class="table-container">
          <table class="voucher-lines">
            <thead><tr>
              <th style="width:26%">Ledger</th>
              <th style="width:18%">Cost Center</th>
              <th style="width:18%">Project</th>
              <th>Description</th>
              <th style="width:120px;text-align:right">Debit</th>
              <th style="width:120px;text-align:right">Credit</th>
              <th style="width:36px"></th>
            </tr></thead>
            <tbody id="voucher-lines-body"></tbody>
            <tfoot>
              <tr>
                <td colspan="4" style="text-align:right">Totals</td>
                <td style="text-align:right" id="v-total-debit" class="mono">0.00</td>
                <td style="text-align:right" id="v-total-credit" class="mono">0.00</td>
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div style="margin-top:10px;display:flex;align-items:center;justify-content:space-between">
          <button class="btn btn-sm" onclick="addVoucherLine()"><i class="ti ti-plus"></i> Add Line</button>
          <div id="v-balance-pill"></div>
        </div>
      </div>
      <div class="card-footer">
        <div style="font-size:12px;color:var(--text3)">A voucher must be balanced (Debit = Credit) before it can be submitted for approval.</div>
        <div style="display:flex;gap:10px">
          <button class="btn" onclick="saveVoucherDraft()"><i class="ti ti-device-floppy"></i> Save Draft</button>
          <button class="btn btn-primary" onclick="saveAndSubmitVoucher()"><i class="ti ti-send"></i> Save &amp; Submit for Approval</button>
        </div>
      </div>
    </div>`;

  addVoucherLine();
  addVoucherLine();
  // Show type hint
  const hintEl = document.getElementById('v-type-hint');
  if (hintEl) hintEl.style.display = '';
  onVoucherTypeChange();
}

// Ledger filtering by voucher type
// PV (Payment): debit = expense/AP/asset ledgers, credit = cash/bank
// RV (Receipt): debit = cash/bank, credit = income/AR ledgers
// BV/CV: only cash/bank ledgers
// JV: all ledgers
const LEDGER_TYPE_FILTER = {
  PV: { debit:  ['Expense','Liability','Asset'], credit: ['Asset'] },  // Asset=cash/bank on credit side
  RV: { debit:  ['Asset'],                       credit: ['Income','Asset'] },
  BV: { debit:  ['Asset'],                       credit: ['Asset'] },
  CV: { debit:  ['Asset'],                       credit: ['Asset'] },
  JV: null, // all
};

// COA type lookup (cached after first load)
let coaTypeMap = {};

function getLedgerCOAType(ledger) {
  return coaTypeMap[ledger.coa_id] || null;
}

function filteredLedgers(side, voucherType) {
  const filter = LEDGER_TYPE_FILTER[voucherType];
  if (!filter) return voucherLedgers.filter(l => l.status === 'active');
  const allowed = filter[side] || [];
  return voucherLedgers.filter(l => {
    if (l.status !== 'active') return false;
    if (!l.coa_id) return true; // no COA linked — show anyway
    const coaType = getLedgerCOAType(l);
    return !coaType || allowed.includes(coaType);
  });
}

function ledgerOptions(selected, side) {
  const vtype = document.getElementById('v-type')?.value || 'JV';
  const list = filteredLedgers(side || 'debit', vtype);
  if (list.length === 0) {
    // fallback: show all active
    return `<option value="">— select ledger —</option>` + voucherLedgers.filter(l => l.status === 'active').map(l => {
      const partyTag = l.party_name ? ` (${l.party_name})` : '';
      return `<option value="${l.id}" ${String(l.id) === String(selected) ? 'selected' : ''}>${esc(l.code)} — ${esc(l.name)}${esc(partyTag)}</option>`;
    }).join('');
  }
  return `<option value="">— select ledger —</option>` + list.map(l => {
    const partyTag = l.party_name ? ` (${l.party_name})` : '';
    return `<option value="${l.id}" ${String(l.id) === String(selected) ? 'selected' : ''}>${esc(l.code)} — ${esc(l.name)}${esc(partyTag)}</option>`;
  }).join('');
}
function costCenterOptions(selected) {
  return `<option value="">—</option>` + voucherCostCenters.map(c =>
    `<option value="${c.id}" ${String(c.id) === String(selected) ? 'selected' : ''}>${esc(c.code)}</option>`).join('');
}
function projectOptions(selected) {
  return `<option value="">—</option>` + voucherProjects.map(p =>
    `<option value="${p.id}" ${String(p.id) === String(selected) ? 'selected' : ''}>${esc(p.code)}</option>`).join('');
}

function onVoucherTypeChange() {
  // Refresh all existing ledger dropdowns in lines
  document.querySelectorAll('#voucher-lines-body tr').forEach(tr => {
    const sel = tr.querySelector('[data-role="ledger"]');
    const debit = Number(tr.querySelector('[data-role="debit"]').value) || 0;
    const credit = Number(tr.querySelector('[data-role="credit"]').value) || 0;
    const side = credit > 0 ? 'credit' : 'debit';
    const current = sel.value;
    sel.innerHTML = ledgerOptions(current, side);
  });
  // Show helper hint for PV/RV
  const vtype = document.getElementById('v-type')?.value;
  const hintEl = document.getElementById('v-type-hint');
  if (hintEl) {
    const hints = {
      PV: '💡 PV — Payment Voucher: Debit = Expense/Supplier AP, Credit = Cash/Bank',
      RV: '💡 RV — Receipt Voucher: Debit = Cash/Bank, Credit = Income/Customer AR',
      BV: '💡 BV — Bank Voucher: both sides are cash/bank accounts',
      CV: '💡 CV — Contra Voucher: transfer between cash/bank accounts',
      JV: '💡 JV — Journal Voucher: all ledgers available',
    };
    hintEl.textContent = hints[vtype] || '';
  }
}

function buildLedgerAutocomplete(id, side) {
  const vtype = document.getElementById('v-type')?.value || 'JV';
  const list = filteredLedgers(side || 'debit', vtype);
  const allLedgers = list.length ? list : voucherLedgers.filter(l => l.status === 'active');
  return `
    <div class="ledger-autocomplete" style="position:relative">
      <input type="text" class="form-control" data-role="ledger-search" data-line="${id}"
        placeholder="Search ledger..." autocomplete="off"
        style="font-size:12px"
        oninput="filterLedgerDropdown(this)"
        onfocus="showLedgerDropdown(this)"
        onblur="setTimeout(()=>hideLedgerDropdown(this),200)">
      <input type="hidden" data-role="ledger" value="">
      <div class="ledger-dropdown" style="display:none;position:fixed;z-index:99999;
        background:var(--card);border:1px solid var(--border);border-radius:6px;
        max-height:220px;overflow-y:auto;box-shadow:0 4px 16px rgba(0,0,0,0.15)">
        ${allLedgers.map(l => {
          const partyTag = l.party_name ? ` (${l.party_name})` : '';
          return `<div class="ledger-option" data-id="${l.id}" data-label="${esc(l.code)} — ${esc(l.name)}${esc(partyTag)}"
            style="padding:7px 12px;cursor:pointer;font-size:12px;border-bottom:1px solid var(--border)"
            onmousedown="selectLedgerOption(this)">
            <span style="color:var(--accent);font-weight:600">${esc(l.code)}</span>
            <span style="color:var(--text2)"> — ${esc(l.name)}${esc(partyTag)}</span>
          </div>`;
        }).join('')}
      </div>
    </div>`;
}
function showLedgerDropdown(inp) {
  const dd = inp.nextElementSibling.nextElementSibling;
  filterLedgerDropdown(inp);
  // Position dropdown relative to viewport using fixed positioning
  const rect = inp.getBoundingClientRect();
  dd.style.position = 'fixed';
  dd.style.top = (rect.bottom + 2) + 'px';
  dd.style.left = rect.left + 'px';
  dd.style.width = Math.max(rect.width, 280) + 'px';
  dd.style.display = 'block';
}
function hideLedgerDropdown(inp) {
  const dd = inp.nextElementSibling.nextElementSibling;
  dd.style.display = 'none';
}
function filterLedgerDropdown(inp) {
  const q = inp.value.toLowerCase();
  const dd = inp.nextElementSibling.nextElementSibling;
  dd.style.display = 'block';
  let anyVisible = false;
  dd.querySelectorAll('.ledger-option').forEach(opt => {
    const match = opt.dataset.label.toLowerCase().includes(q);
    opt.style.display = match ? '' : 'none';
    if (match) anyVisible = true;
  });
  // clear hidden value if text changed
  inp.nextElementSibling.value = '';
}
function selectLedgerOption(opt) {
  const dd = opt.closest('.ledger-dropdown');
  const container = dd.closest('.ledger-autocomplete');
  const inp = container.querySelector('[data-role="ledger-search"]');
  const hidden = container.querySelector('[data-role="ledger"]');
  inp.value = opt.dataset.label;
  hidden.value = opt.dataset.id;
  dd.style.display = 'none';
  // trigger balance recalc
  const tr = container.closest('tr');
  if (tr) {
    const debitInp = tr.querySelector('[data-role="debit"]');
    if (debitInp) onLineAmountChange(debitInp);
  }
}

function addVoucherLine() {
  voucherLineCounter++;
  const id = voucherLineCounter;
  const tbody = document.getElementById('voucher-lines-body');
  const tr = document.createElement('tr');
  tr.id = `vline-${id}`;
  // Default: first line debit side, subsequent lines credit side for PV/RV
  const vtype = document.getElementById('v-type')?.value || 'JV';
  const side = id === 1 ? 'debit' : 'credit';
  tr.innerHTML = `
    <td style="min-width:200px">${buildLedgerAutocomplete(id, side)}</td>
    <td><select class="form-control" data-role="costcenter">${costCenterOptions()}</select></td>
    <td><select class="form-control" data-role="project">${projectOptions()}</select></td>
    <td><input class="form-control" data-role="description" placeholder="Line description"></td>
    <td><input class="form-control" data-role="debit" type="number" step="0.01" min="0" style="text-align:right" placeholder="0.00"></td>
    <td><input class="form-control" data-role="credit" type="number" step="0.01" min="0" style="text-align:right" placeholder="0.00"></td>
    <td style="text-align:center"><button class="btn btn-icon btn-sm" onclick="removeVoucherLine(${id})" title="Remove line"><i class="ti ti-trash" style="color:var(--danger)"></i></button></td>
  `;
  tbody.appendChild(tr);
  tr.querySelectorAll('input[data-role="debit"], input[data-role="credit"]').forEach(inp => {
    inp.addEventListener('input', () => {
      // Update the ledger dropdown side hint when user types in debit/credit
      const row = inp.closest('tr');
      const debit = Number(row.querySelector('[data-role="debit"]').value) || 0;
      const credit = Number(row.querySelector('[data-role="credit"]').value) || 0;
      const newSide = credit > 0 ? 'credit' : 'debit';
      const ledgerSel = row.querySelector('[data-role="ledger"]');
      if (ledgerSel.dataset.side !== newSide) {
        ledgerSel.dataset.side = newSide;
        const cur = ledgerSel.value;
        ledgerSel.innerHTML = ledgerOptions(cur, newSide);
      }
      updateVoucherTotals();
    });
  });
  updateVoucherTotals();
}

function onLineAmountChange(sel) { /* handled by input events above */ }

function removeVoucherLine(id) {
  const tbody = document.getElementById('voucher-lines-body');
  if (tbody.children.length <= 2) return showToast('A voucher needs at least 2 lines', 'warning');
  document.getElementById(`vline-${id}`).remove();
  updateVoucherTotals();
}

function updateVoucherTotals() {
  let totalDebit = 0, totalCredit = 0;
  document.querySelectorAll('#voucher-lines-body tr').forEach(tr => {
    totalDebit += Number(tr.querySelector('[data-role="debit"]').value) || 0;
    totalCredit += Number(tr.querySelector('[data-role="credit"]').value) || 0;
  });
  document.getElementById('v-total-debit').textContent = fmtMoney(totalDebit);
  document.getElementById('v-total-credit').textContent = fmtMoney(totalCredit);

  const balanced = totalDebit === totalCredit && totalDebit > 0;
  const pill = document.getElementById('v-balance-pill');
  if (totalDebit === 0 && totalCredit === 0) {
    pill.innerHTML = `<span class="balance-pill" style="background:var(--bg);color:var(--text3)">Enter amounts to begin</span>`;
  } else if (balanced) {
    pill.innerHTML = `<span class="balance-pill balance-ok"><i class="ti ti-circle-check"></i> Balanced — Dr ${fmtMoney(totalDebit)} = Cr ${fmtMoney(totalCredit)}</span>`;
  } else {
    const diff = Math.abs(totalDebit - totalCredit);
    pill.innerHTML = `<span class="balance-pill balance-bad"><i class="ti ti-alert-circle"></i> Out of balance by ${fmtMoney(diff)}</span>`;
  }
}

function collectVoucherPayload() {
  const lines = [];
  document.querySelectorAll('#voucher-lines-body tr').forEach(tr => {
    const ledger_id = tr.querySelector('[data-role="ledger"]').value || null;
    const cost_center_id = tr.querySelector('[data-role="costcenter"]').value || null;
    const project_id = tr.querySelector('[data-role="project"]').value || null;
    const description = tr.querySelector('[data-role="description"]').value.trim();
    const debit = Number(tr.querySelector('[data-role="debit"]').value) || 0;
    const credit = Number(tr.querySelector('[data-role="credit"]').value) || 0;
    if (ledger_id || description || debit || credit) {
      lines.push({ ledger_id, cost_center_id, project_id, description, debit, credit });
    }
  });
  return {
    voucher_type: document.getElementById('v-type').value,
    voucher_date: document.getElementById('v-date').value,
    reference_no: document.getElementById('v-reference').value.trim(),
    entity_id: document.getElementById('v-entity')?.value ? parseInt(document.getElementById('v-entity').value) : null,
    narration: document.getElementById('v-narration').value.trim(),
    lines,
  };
}

async function saveVoucherDraft() {
  const payload = collectVoucherPayload();
  if (payload.lines.length < 2) return showToast('Add at least 2 journal lines', 'warning');
  for (const l of payload.lines) {
    if (!l.ledger_id) return showToast('Select a ledger for every line', 'warning');
  }
  try {
    const r = await API.post('/vouchers', payload);
    showToast(`Voucher ${r.voucher_no} saved as draft`, 'success');
    navigate('voucher-view', r.id);
  } catch (e) { showToast(e.message, 'danger'); }
}

async function saveAndSubmitVoucher() {
  const payload = collectVoucherPayload();
  if (payload.lines.length < 2) return showToast('Add at least 2 journal lines', 'warning');
  for (const l of payload.lines) {
    if (!l.ledger_id) return showToast('Select a ledger for every line', 'warning');
  }
  let totalDebit = 0, totalCredit = 0;
  payload.lines.forEach(l => { totalDebit += l.debit; totalCredit += l.credit; });
  if (totalDebit !== totalCredit) return showToast('Voucher is not balanced — Debit must equal Credit', 'danger');
  if (totalDebit === 0) return showToast('Voucher amount cannot be zero', 'warning');

  try {
    const r = await API.post('/vouchers', payload);
    await API.post(`/vouchers/${r.id}/submit`);
    showToast(`Voucher ${r.voucher_no} submitted for approval`, 'success');
    refreshApprovalBadge();
    navigate('voucher-view', r.id);
  } catch (e) { showToast(e.message, 'danger'); }
}

// ════════════════════════════════════════════════════════════
// VOUCHER DETAIL VIEW
// ════════════════════════════════════════════════════════════
async function renderVoucherView(id) {
  if (!id) return navigate('vouchers');
  const v = await API.get(`/vouchers/${id}`);

  const linesRows = v.lines.map(l => `
    <tr>
      <td class="mono">${esc(l.ledger_code || '')}</td>
      <td>${esc(l.ledger_name || '')}</td>
      <td>${esc(l.cc_code || '—')}</td>
      <td>${esc(l.project_code || '—')}</td>
      <td>${esc(l.description || '')}</td>
      <td class="mono" style="text-align:right">${l.debit ? fmtMoney(l.debit) : ''}</td>
      <td class="mono" style="text-align:right">${l.credit ? fmtMoney(l.credit) : ''}</td>
    </tr>`).join('');

  let chainHtml = '';
  if (v.chain && v.chain.length) {
    chainHtml = `<div class="achain">` + v.chain.map((s, i) => {
      const cls = s.done ? 'done' : (s.current ? 'current' : '');
      const icon = s.done ? 'ti-circle-check' : (s.current ? 'ti-clock' : 'ti-circle');
      const arrow = i < v.chain.length - 1 ? `<span class="achain-arrow"><i class="ti ti-arrow-right"></i></span>` : '';
      return `<div class="achain-step ${cls}"><i class="ti ${icon}"></i> ${esc(s.label)} (${esc(s.role)})</div>${arrow}`;
    }).join('') + `</div>`;
  } else if (v.status === 'draft') {
    chainHtml = `<div class="alert alert-info"><i class="ti ti-info-circle"></i> This voucher is a draft. Submit it for approval to start the workflow.</div>`;
  } else if (v.status === 'rejected') {
    chainHtml = `<div class="alert alert-danger"><i class="ti ti-circle-x"></i> This voucher was rejected. See history below.</div>`;
  } else if (v.status === 'returned') {
    chainHtml = `<div class="alert alert-warning"><i class="ti ti-corner-up-left"></i> This voucher was returned to the drafter for corrections. Edit and resubmit.</div>`;
  }

  const historyRows = (v.history || []).map(h => `
    <tr>
      <td class="mono" style="font-size:11px;color:var(--text3);white-space:nowrap">${esc(h.acted_at)}</td>
      <td><span class="badge" style="background:#eff6ff;color:#1e40af">${esc(h.action)}</span></td>
      <td>${esc(h.role_required)}</td>
      <td>${esc(h.user_name || '')}</td>
      <td>${esc(h.comment || '—')}</td>
    </tr>`).join('');

  // Determine if current user can act on this voucher right now
  let actionButtons = '';
  if (v.status === 'pending') {
    const queueRes = await API.get('/approval-queue');
    const canAct = (queueRes.vouchers || []).some(q => q.id === v.id);
    if (canAct) {
      const step = v.chain.find(s => s.current);
      actionButtons = `
        <div class="alert alert-warning" style="margin-bottom:0">
          <i class="ti ti-user-check"></i>
          <div>
            <div style="font-weight:500">Action required: ${esc(step.label)} (${esc(step.role)})</div>
            <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap">
              <input class="form-control" id="action-comment" placeholder="Optional comment…" style="min-width:240px">
              <button class="btn btn-success btn-sm" onclick="actOnVoucher(${v.id},'approve')"><i class="ti ti-check"></i> Approve</button>
              <button class="btn btn-sm" style="border-color:var(--purple);color:var(--purple)" onclick="actOnVoucher(${v.id},'return')"><i class="ti ti-corner-up-left"></i> Return</button>
              <button class="btn btn-danger btn-sm" onclick="actOnVoucher(${v.id},'reject')"><i class="ti ti-x"></i> Reject</button>
            </div>
          </div>
        </div>`;
    } else {
      actionButtons = `<div class="alert alert-info" style="margin-bottom:0"><i class="ti ti-clock"></i> Waiting on another approver — no action needed from you right now.</div>`;
    }
  }

  let submitBtn = '';
  if (v.status === 'draft' || v.status === 'returned') {
    submitBtn = `<button class="btn btn-primary" onclick="submitExistingVoucher(${v.id})"><i class="ti ti-send"></i> Submit for Approval</button>`;
  }

  document.getElementById('page-content').innerHTML = `
    <div class="card" style="margin-bottom:14px">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-receipt-2"></i> ${esc(v.voucher_no)} — ${esc(VOUCHER_TYPES[v.voucher_type] || v.voucher_type)} ${statusBadge(v.status)}</div>
        <button class="btn btn-sm" onclick="navigate('vouchers')"><i class="ti ti-arrow-left"></i> Back to list</button>
        <button class="btn btn-sm" onclick="printVoucher(${v.id})"><i class="ti ti-printer"></i> Print</button>
        ${submitBtn}
      </div>
      <div class="card-body">
        <div class="form-grid form-grid-4" style="margin-bottom:14px">
          <div><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:0.6px">Entity / Company</div><div style="font-weight:600">${v.entity ? `${esc(v.entity.code)} — ${esc(v.entity.name)}` : '<span style="color:var(--text3)">—</span>'}</div></div>
          <div><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:0.6px">Date</div><div>${fmtDate(v.voucher_date)}</div></div>
          <div><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:0.6px">Reference</div><div>${esc(v.reference_no || '—')}</div></div>
          <div><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:0.6px">Created By</div><div>${esc(v.created_by_name || '')}</div></div>
          <div><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:0.6px">Total Amount</div><div class="mono">${fmtMoney(Math.max(v.total_debit, v.total_credit))}</div></div>
        </div>
        <div style="margin-bottom:14px"><div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px">Narration</div><div>${esc(v.narration || '—')}</div></div>

        ${chainHtml}
        ${actionButtons}
      </div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="card-header"><div class="card-title"><i class="ti ti-list"></i> Journal Lines</div></div>
      <div class="table-container"><table>
        <thead><tr><th>Ledger Code</th><th>Ledger Name</th><th>Cost Center</th><th>Project</th><th>Description</th><th style="text-align:right">Debit</th><th style="text-align:right">Credit</th></tr></thead>
        <tbody>${linesRows}</tbody>
        <tfoot><tr><td colspan="5" style="text-align:right;font-weight:500">Totals</td>
          <td class="mono" style="text-align:right;font-weight:500">${fmtMoney(v.total_debit)}</td>
          <td class="mono" style="text-align:right;font-weight:500">${fmtMoney(v.total_credit)}</td></tr></tfoot>
      </table></div>
    </div>

    <div class="card">
      <div class="card-header"><div class="card-title"><i class="ti ti-history"></i> Approval History</div></div>
      <div class="table-container"><table>
        <thead><tr><th>Timestamp</th><th>Action</th><th>Role</th><th>User</th><th>Comment</th></tr></thead>
        <tbody>${historyRows || '<tr><td colspan="5" style="text-align:center;color:var(--text3)">No history yet</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

async function submitExistingVoucher(id) {
  try {
    await API.post(`/vouchers/${id}/submit`);
    showToast('Voucher submitted for approval', 'success');
    refreshApprovalBadge();
    renderVoucherView(id);
  } catch (e) { showToast(e.message, 'danger'); }
}

async function actOnVoucher(id, action) {
  const comment = document.getElementById('action-comment')?.value.trim() || '';
  if (action === 'reject' && !comment) {
    if (!confirm('Reject without a comment? It is recommended to explain why.')) return;
  }
  try {
    const result = await API.post(`/vouchers/${id}/action`, { action, comment });
    const messages = { approve: 'Approved', reject: 'Voucher rejected', return: 'Voucher returned to drafter' };
    const type = action === 'approve' ? (result.status === 'posted' ? 'success' : 'success') : (action === 'reject' ? 'danger' : 'warning');
    showToast(result.status === 'posted' ? `${messages[action]} — voucher fully approved and posted` : messages[action], type);
    refreshApprovalBadge();
    renderVoucherView(id);
  } catch (e) { showToast(e.message, 'danger'); }
}

// ════════════════════════════════════════════════════════════
// VOUCHER PRINT SLIP
// ════════════════════════════════════════════════════════════
async function printVoucher(id) {
  const v = await API.get(`/vouchers/${id}`);
  await getCompanySettings();

  const linesRows = v.lines.map(l => `
    <tr>
      <td class="mono">${esc(l.ledger_code || '')}</td>
      <td>${esc(l.ledger_name || '')}</td>
      <td>${esc(l.cc_code || '—')}</td>
      <td>${esc(l.description || '')}</td>
      <td class="num">${l.debit ? fmtMoney(l.debit) : ''}</td>
      <td class="num">${l.credit ? fmtMoney(l.credit) : ''}</td>
    </tr>`).join('');

  // Build signatory boxes from approval history
  const history = v.history || [];
  const getApprover = (role) => {
    const match = history.find(h =>
      h.action === 'approve' &&
      (h.role_required || '').toLowerCase().includes(role.toLowerCase())
    );
    return match ? { name: match.user_name || '', date: match.acted_at ? match.acted_at.split('T')[0] : '' } : { name: '', date: '' };
  };

  const preparedBy  = { name: v.created_by_name || '', date: v.voucher_date || '' };
  const checkedBy   = getApprover('accountant');
  const cfoBy       = getApprover('cfo');
  // Chairman / Final = last approval in chain
  const lastApprove = [...history].reverse().find(h => h.action === 'approve' && !['accountant'].some(r => (h.role_required||'').toLowerCase().includes(r)));
  const chairmanBy  = lastApprove ? { name: lastApprove.user_name || '', date: lastApprove.acted_at ? lastApprove.acted_at.split('T')[0] : '' } : { name: '', date: '' };

  const signBox = (title, person) => `
    <div class="sign-box">
      <div class="sign-title">${title}</div>
      <div class="sign-name">${esc(person.name)}</div>
      <div class="sign-date">${person.date ? fmtDate(person.date) : ''}</div>
      <div class="sign-line-area"></div>
      <div class="sign-label">Signature & Seal</div>
    </div>`;

  const docTitle = `${VOUCHER_TYPES[v.voucher_type] || v.voucher_type} (${v.voucher_type})`;
  const extra = `<div class="ph-period">Voucher No: <b>${esc(v.voucher_no)}</b> &nbsp;|&nbsp; Status: ${esc((STATUS_META[v.status]||{}).label || v.status)}</div>`;
  const headerHtml = buildPrintHeaderHtml(docTitle, { from: v.voucher_date, to: v.voucher_date, extra });

  const cs = COMPANY_SETTINGS || {};
  const logoSrc = cs.logo_path
    ? (cs.logo_path.startsWith('/uploads/') ? cs.logo_path.replace('/uploads/','/data-uploads/') : cs.logo_path)
    : null;

  const w = window.open('', '_blank');
  w.document.write(`<!DOCTYPE html><html><head>
  <title>${esc(v.voucher_no)} — ${esc(cs.company_name||'PHI Group ERP')}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: Arial, sans-serif; font-size: 11px; color: #1e293b; margin: 20px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th { background: #1e2a4a; color: #fff; padding: 5px 8px; text-align: left; font-size: 10px; }
    td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; }
    td.num, th.num { text-align: right; font-family: monospace; }
    tr.grand-total td { background: #1e2a4a; color: #fff; font-weight: bold; }
    .section-label { font-size: 11px; font-weight: bold; color: #1e2a4a; margin: 16px 0 6px; text-transform: uppercase; letter-spacing: .5px; border-bottom: 2px solid #1e2a4a; padding-bottom: 3px; }
    .meta-grid { display: grid; grid-template-columns: 1fr 1fr 1fr 1fr; gap: 8px; margin-bottom: 10px; font-size: 10px; }
    .meta-grid b { display:block; color:#64748b; font-size: 9px; text-transform: uppercase; letter-spacing: .5px; margin-bottom: 2px; }
    .narration-box { font-size: 11px; padding: 8px 10px; border: 1px solid #e2e8f0; border-radius:4px; margin: 10px 0; background:#f8fafc; }
    /* Signatory section */
    .sign-row { display: flex; justify-content: space-between; gap:12px; margin-top: 50px; }
    .sign-box { flex:1; text-align: center; border: 1px solid #cbd5e1; border-radius: 6px; padding: 10px 6px 8px; }
    .sign-title { font-size: 10px; font-weight: 700; color: #1e2a4a; text-transform: uppercase; letter-spacing:.5px; margin-bottom: 4px; background:#e8edf5; margin: -10px -6px 8px; padding:5px; border-radius:4px 4px 0 0; }
    .sign-name { font-size: 11px; font-weight: 600; color: #1e293b; min-height: 16px; margin-bottom: 2px; }
    .sign-date { font-size: 9px; color: #64748b; min-height: 14px; margin-bottom: 35px; }
    .sign-line-area { border-top: 1px solid #94a3b8; margin: 0 8px 4px; }
    .sign-label { font-size: 9px; color: #94a3b8; }
    @media print { body { margin: 8px; } .sign-box { break-inside: avoid; } }
    ${PRINT_HEADER_CSS}
  </style></head><body>
  ${headerHtml}
  <div class="meta-grid">
    <div><b>Date</b>${fmtDate(v.voucher_date)}</div>
    <div><b>Reference No</b>${esc(v.reference_no || '—')}</div>
    <div><b>Prepared By</b>${esc(v.created_by_name || '')}</div>
    <div><b>Total Amount</b>${fmtMoney(Math.max(v.total_debit, v.total_credit))}</div>
  </div>
  <div class="narration-box"><b>Narration:</b> ${esc(v.narration || '—')}</div>

  <div class="section-label">Journal Lines</div>
  <table>
    <thead><tr><th>Ledger Code</th><th>Ledger Name</th><th>Cost Center</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th></tr></thead>
    <tbody>${linesRows}</tbody>
    <tfoot><tr class="grand-total"><td colspan="4">TOTAL</td><td class="num">${fmtMoney(v.total_debit)}</td><td class="num">${fmtMoney(v.total_credit)}</td></tr></tfoot>
  </table>

  <div class="sign-row">
    ${signBox('Prepared By', preparedBy)}
    ${signBox('Checked By', checkedBy)}
    ${signBox('CFO Approval', cfoBy)}
    ${signBox('Chairman / Final Approval', chairmanBy)}
  </div>
  </body></html>`);
  w.document.close();
  setTimeout(() => w.print(), 600);
}
