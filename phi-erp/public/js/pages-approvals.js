'use strict';

// ════════════════════════════════════════════════════════════
// MY APPROVAL QUEUE
// ════════════════════════════════════════════════════════════
async function renderApprovalQueue() {
  const queue = await API.get('/approval-queue');
  const vq = queue.vouchers || [];
  const mq = queue.masterData || [];

  const vRows = vq.map(v => `
    <tr>
      <td class="mono">${esc(v.voucher_no)}</td>
      <td>${esc(VOUCHER_TYPES[v.voucher_type] || v.voucher_type)}</td>
      <td>${fmtDate(v.voucher_date)}</td>
      <td>${esc(v.narration || '—')}</td>
      <td class="mono" style="text-align:right">${fmtMoney(Math.max(v.total_debit, v.total_credit))}</td>
      <td>Step ${v.current_step}/${v.totalSteps}: <b>${esc(v.currentStepLabel)}</b> <span style="color:var(--text3)">(${esc(v.currentStepRole)})</span></td>
      <td><button class="btn btn-sm btn-primary" onclick="navigate('voucher-view','${v.id}')"><i class="ti ti-eye"></i> Review</button></td>
    </tr>`).join('');

  const typeIcons = { coa: 'ti-sitemap', ledger: 'ti-address-book', cost_center: 'ti-chart-pie', customer: 'ti-users', supplier: 'ti-truck', project: 'ti-building-skyscraper' };
  const mRows = mq.map(m => `
    <tr>
      <td><span class="badge" style="background:#eff6ff;color:#1e40af"><i class="ti ${typeIcons[m.recordType]||'ti-file'}"></i> ${esc(m.recordLabel)}</span></td>
      <td class="mono">${esc(m.code)}</td>
      <td>${esc(m.name)}</td>
      <td>Step ${m.currentStep}/${m.totalSteps}: <b>${esc(m.currentStepLabel)}</b> <span style="color:var(--text3)">(${esc(m.currentStepRole)})</span></td>
      <td>
        <div style="display:flex;gap:6px;align-items:center">
          <input class="form-control" style="width:180px;font-size:12px" placeholder="Comment…" id="mc-${m.recordType}-${m.id}">
          <button class="btn btn-success btn-sm" onclick="actOnMasterItem('${m.recordType}',${m.id})"><i class="ti ti-check"></i> Approve</button>
          <button class="btn btn-danger btn-sm" onclick="actOnMasterItem('${m.recordType}',${m.id},'reject')"><i class="ti ti-x"></i> Reject</button>
        </div>
      </td>
    </tr>`).join('');

  const total = vq.length + mq.length;
  document.getElementById('page-content').innerHTML = `
    <div class="alert alert-info">
      <i class="ti ti-info-circle"></i>
      <div>Showing items awaiting <b>your role's</b> action (${esc(CURRENT_USER.role_name)}).
      ${total === 0 ? 'Nothing pending right now.' : `<b>${total} item${total>1?'s':''}</b> waiting.`}</div>
    </div>

    <div class="card" style="margin-bottom:14px">
      <div class="card-header"><div class="card-title"><i class="ti ti-receipt-2"></i> Vouchers Pending Approval</div></div>
      <div class="table-container"><table>
        <thead><tr><th>Voucher No</th><th>Type</th><th>Date</th><th>Narration</th><th style="text-align:right">Amount</th><th>Current Step</th><th></th></tr></thead>
        <tbody>${vRows || '<tr><td colspan="7" style="text-align:center;color:var(--text3);padding:18px"><i class="ti ti-circle-check" style="color:var(--success)"></i> No vouchers pending.</td></tr>'}</tbody>
      </table></div>
    </div>

    <div class="card">
      <div class="card-header"><div class="card-title"><i class="ti ti-database"></i> Master Data Pending Approval</div></div>
      <div class="alert" style="margin:12px 16px 0;background:#fffbeb;border-color:#fde68a;color:#92400e;font-size:12px">
        <i class="ti ti-lock"></i> Items below are <b>not yet active</b> — they cannot be used in vouchers until approved.
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Type</th><th>Code</th><th>Name</th><th>Current Step</th><th>Action</th></tr></thead>
        <tbody>${mRows || '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:18px"><i class="ti ti-circle-check" style="color:var(--success)"></i> No master data pending.</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

async function actOnMasterItem(recordType, id, action = 'approve') {
  const comment = document.getElementById(`mc-${recordType}-${id}`)?.value.trim() || '';
  if (action === 'reject' && !comment) {
    if (!confirm('Reject without a comment? It is recommended to explain why.')) return;
  }
  try {
    await API.post(`/${recordType === 'cost_center' ? 'cost-centers' : recordType === 'coa' ? 'coa' : recordType + 's'}/${id}/action`, { action, comment });
    showToast(action === 'approve' ? 'Item approved and activated' : 'Item rejected', action === 'approve' ? 'success' : 'danger');
    refreshApprovalBadge();
    renderApprovalQueue();
  } catch (e) { showToast(e.message, 'danger'); }
}

// ════════════════════════════════════════════════════════════
// APPROVAL RULES CONFIGURATION
// ════════════════════════════════════════════════════════════
async function renderApprovalRules() {
  const [rules, roles] = await Promise.all([API.get('/approval-rules'), API.get('/roles')]);

  const canConfigure = CURRENT_USER.role_level >= 90;

  const rows = rules.map(r => {
    const chain = r.steps.map((s, i) => `<span class="achain-step" style="padding:3px 9px;font-size:11px">${esc(s.label)} <span style="color:var(--text3)">(${esc(s.role)})</span></span>`).join(' <i class="ti ti-arrow-right" style="color:var(--text4);font-size:11px"></i> ');
    const range = r.max_amount == null ? `≥ ${fmtMoney(r.min_amount)}` : `${fmtMoney(r.min_amount)} – ${fmtMoney(r.max_amount)}`;
    return `
      <tr>
        <td>${esc(r.name)}</td>
        <td><span class="badge" style="background:#eff6ff;color:#1e40af">${esc(r.voucher_type)}</span></td>
        <td class="mono" style="font-size:12px">${range}</td>
        <td>${chain}</td>
        <td>${r.active ? '<span class="badge" style="background:#f0fdf4;color:#15803d">Active</span>' : '<span class="badge" style="background:#f3f4f6;color:#6b7280">Inactive</span>'}</td>
        <td>${canConfigure ? `<button class="btn btn-sm" onclick='openEditRuleModal(${JSON.stringify(r).replace(/'/g, "&#39;")})'><i class="ti ti-edit"></i></button>` : ''}</td>
      </tr>`;
  }).join('');

  const note = canConfigure
    ? `<div class="alert alert-info"><i class="ti ti-info-circle"></i> Define which roles must approve each voucher type at different amount thresholds. Rules are matched by voucher type (or "ALL") and amount range; highest priority wins among matches.</div>`
    : `<div class="alert alert-warning"><i class="ti ti-lock"></i> Only the CFO or Super Admin can create or edit approval rules. You can view the current configuration below.</div>`;

  document.getElementById('page-content').innerHTML = `
    ${note}
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-adjustments"></i> Approval Rules</div>
        ${canConfigure ? `<button class="btn btn-sm btn-primary" onclick="openNewRuleModal()"><i class="ti ti-plus"></i> New Rule</button>` : ''}
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Rule Name</th><th>Voucher Type</th><th>Amount Range (BDT)</th><th>Approval Chain</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" style="text-align:center;color:var(--text3)">No rules configured</td></tr>'}</tbody>
      </table></div>
    </div>
    <div class="card" style="margin-top:14px">
      <div class="card-header"><div class="card-title"><i class="ti ti-users"></i> Roles &amp; Authority Levels</div></div>
      <div class="table-container"><table>
        <thead><tr><th>Role</th><th>Description</th><th style="text-align:right">Authority Level</th></tr></thead>
        <tbody>${roles.map(r => `<tr><td>${esc(r.name)}</td><td style="color:var(--text3)">${esc(r.description||'')}</td><td class="mono" style="text-align:right">${r.level}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

let ruleStepCounter = 0;

function ruleStepRowHtml(roleOptions, step) {
  ruleStepCounter++;
  const id = ruleStepCounter;
  return `
    <div class="form-grid" id="rule-step-${id}" style="grid-template-columns: 2fr 2fr 36px; margin-bottom:8px; align-items:end">
      <div class="form-group"><label>Role required</label>
        <select class="form-control" data-role="step-role">${roleOptions.map(r => `<option value="${esc(r.name)}" ${step && step.role === r.name ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>
      </div>
      <div class="form-group"><label>Step label</label>
        <input class="form-control" data-role="step-label" value="${esc(step ? step.label : '')}" placeholder="e.g. Check / Approve">
      </div>
      <button class="btn btn-icon btn-sm" style="margin-bottom:1px" onclick="document.getElementById('rule-step-${id}').remove()"><i class="ti ti-trash" style="color:var(--danger)"></i></button>
    </div>`;
}

async function openNewRuleModal() {
  const roles = await API.get('/roles');
  ruleStepCounter = 0;
  openModal('New Approval Rule', `
    <div class="form-grid">
      <div class="form-group" style="grid-column:1/-1"><label>Rule Name</label><input class="form-control" id="rule-name" placeholder="e.g. High-value purchase orders"></div>
      <div class="form-group"><label>Voucher Type</label>
        <select class="form-control" id="rule-vtype">
          <option value="ALL">ALL (applies to every type)</option>
          ${Object.keys(VOUCHER_TYPES).map(k => `<option value="${k}">${k} — ${VOUCHER_TYPES[k]}</option>`).join('')}
        </select>
      </div>
      <div class="form-group"><label>Priority (higher wins on ties)</label><input class="form-control" id="rule-priority" type="number" value="0"></div>
      <div class="form-group"><label>Min Amount (BDT)</label><input class="form-control" id="rule-min" type="number" value="0"></div>
      <div class="form-group"><label>Max Amount (BDT, blank = no limit)</label><input class="form-control" id="rule-max" type="number"></div>
    </div>
    <hr style="border:none;border-top:1px solid var(--border);margin:16px 0">
    <div style="font-size:12px;font-weight:500;margin-bottom:8px">Approval Chain (in order)</div>
    <div id="rule-steps-container">${ruleStepRowHtml(roles)}</div>
    <button class="btn btn-sm" onclick="document.getElementById('rule-steps-container').insertAdjacentHTML('beforeend', ruleStepRowHtml(${JSON.stringify(roles).replace(/"/g, '&quot;')}))"><i class="ti ti-plus"></i> Add Step</button>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitNewRule()"><i class="ti ti-check"></i> Save Rule</button>
  `);
}

function openEditRuleModal(rule) {
  API.get('/roles').then(roles => {
    ruleStepCounter = 0;
    const stepsHtml = rule.steps.map(s => ruleStepRowHtml(roles, s)).join('');
    openModal(`Edit Rule: ${rule.name}`, `
      <div class="form-grid">
        <div class="form-group" style="grid-column:1/-1"><label>Rule Name</label><input class="form-control" id="rule-name" value="${esc(rule.name)}"></div>
        <div class="form-group"><label>Voucher Type</label>
          <select class="form-control" id="rule-vtype">
            <option value="ALL" ${rule.voucher_type==='ALL'?'selected':''}>ALL (applies to every type)</option>
            ${Object.keys(VOUCHER_TYPES).map(k => `<option value="${k}" ${rule.voucher_type===k?'selected':''}>${k} — ${VOUCHER_TYPES[k]}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Priority</label><input class="form-control" id="rule-priority" type="number" value="${rule.priority}"></div>
        <div class="form-group"><label>Min Amount (BDT)</label><input class="form-control" id="rule-min" type="number" value="${rule.min_amount}"></div>
        <div class="form-group"><label>Max Amount (BDT, blank = no limit)</label><input class="form-control" id="rule-max" type="number" value="${rule.max_amount ?? ''}"></div>
        <div class="form-group"><label>Status</label>
          <select class="form-control" id="rule-active"><option value="1" ${rule.active?'selected':''}>Active</option><option value="0" ${!rule.active?'selected':''}>Inactive</option></select>
        </div>
      </div>
      <hr style="border:none;border-top:1px solid var(--border);margin:16px 0">
      <div style="font-size:12px;font-weight:500;margin-bottom:8px">Approval Chain (in order)</div>
      <div id="rule-steps-container">${stepsHtml}</div>
      <button class="btn btn-sm" onclick="document.getElementById('rule-steps-container').insertAdjacentHTML('beforeend', ruleStepRowHtml(${JSON.stringify(roles).replace(/"/g, '&quot;')}))"><i class="ti ti-plus"></i> Add Step</button>
    `, `
      <button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="submitEditRule(${rule.id})"><i class="ti ti-check"></i> Save Changes</button>
    `);
  });
}

function collectRuleSteps() {
  const steps = [];
  document.querySelectorAll('#rule-steps-container > div').forEach(row => {
    const role = row.querySelector('[data-role="step-role"]').value;
    const label = row.querySelector('[data-role="step-label"]').value.trim();
    if (role && label) steps.push({ role, label });
  });
  return steps;
}

async function submitNewRule() {
  const steps = collectRuleSteps();
  if (steps.length === 0) return showToast('Add at least one approval step', 'warning');
  const name = document.getElementById('rule-name').value.trim();
  if (!name) return showToast('Rule name is required', 'warning');
  const maxRaw = document.getElementById('rule-max').value;
  try {
    await API.post('/approval-rules', {
      name,
      voucher_type: document.getElementById('rule-vtype').value,
      min_amount: Number(document.getElementById('rule-min').value) || 0,
      max_amount: maxRaw === '' ? null : Number(maxRaw),
      priority: Number(document.getElementById('rule-priority').value) || 0,
      steps,
    });
    closeModal();
    showToast('Approval rule created', 'success');
    renderApprovalRules();
  } catch (e) { showToast(e.message, 'danger'); }
}

async function submitEditRule(id) {
  const steps = collectRuleSteps();
  if (steps.length === 0) return showToast('Add at least one approval step', 'warning');
  const maxRaw = document.getElementById('rule-max').value;
  try {
    await API.put(`/approval-rules/${id}`, {
      name: document.getElementById('rule-name').value.trim(),
      voucher_type: document.getElementById('rule-vtype').value,
      min_amount: Number(document.getElementById('rule-min').value) || 0,
      max_amount: maxRaw === '' ? null : Number(maxRaw),
      priority: Number(document.getElementById('rule-priority').value) || 0,
      active: document.getElementById('rule-active').value === '1',
      steps,
    });
    closeModal();
    showToast('Approval rule updated', 'success');
    renderApprovalRules();
  } catch (e) { showToast(e.message, 'danger'); }
}
