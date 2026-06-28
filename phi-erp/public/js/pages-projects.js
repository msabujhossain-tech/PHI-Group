'use strict';
// ════════════════════════════════════════════════════════════
// PROJECT MODULE — List · Create/Edit · Detail · Units · Phases
// ════════════════════════════════════════════════════════════

const PRJ_TYPE = {
  real_estate:  { label: 'Real Estate',  icon: 'ti-building-estate', color: '#2563eb', bg: '#eff6ff' },
  construction: { label: 'Construction', icon: 'ti-crane',           color: '#d97706', bg: '#fffbeb' },
  interior:     { label: 'Interior',     icon: 'ti-sofa',            color: '#7c3aed', bg: '#f5f3ff' },
  other:        { label: 'Other',        icon: 'ti-briefcase',       color: '#374151', bg: '#f3f4f6' },
};
const PRJ_STATUS = {
  planning:     { label: 'Planning',     color: '#6366f1', bg: '#eef2ff' },
  design:       { label: 'Design',       color: '#8b5cf6', bg: '#f5f3ff' },
  construction: { label: 'Construction', color: '#d97706', bg: '#fffbeb' },
  ongoing:      { label: 'Ongoing',      color: '#2563eb', bg: '#eff6ff' },
  handover:     { label: 'Handover',     color: '#0891b2', bg: '#ecfeff' },
  completed:    { label: 'Completed',    color: '#15803d', bg: '#f0fdf4' },
  on_hold:      { label: 'On Hold',      color: '#dc2626', bg: '#fef2f2' },
};
const UNIT_STATUS = {
  available: { label: 'Available', color: '#15803d', bg: '#f0fdf4' },
  booked:    { label: 'Booked',    color: '#d97706', bg: '#fffbeb' },
  sold:      { label: 'Sold',      color: '#2563eb', bg: '#eff6ff' },
  reserved:  { label: 'Reserved',  color: '#7c3aed', bg: '#f5f3ff' },
  on_hold:   { label: 'On Hold',   color: '#dc2626', bg: '#fef2f2' },
};
const PHASE_STATUS = {
  pending:   { label: 'Pending',   color: '#6366f1', bg: '#eef2ff' },
  active:    { label: 'Active',    color: '#2563eb', bg: '#eff6ff' },
  completed: { label: 'Completed', color: '#15803d', bg: '#f0fdf4' },
  on_hold:   { label: 'On Hold',   color: '#dc2626', bg: '#fef2f2' },
};

function prjBadge(type, meta) {
  const m = meta[type] || Object.values(meta)[0];
  return `<span class="badge" style="background:${m.bg};color:${m.color}">${m.label}</span>`;
}
function pct(used, total) {
  if (!total) return 0;
  return Math.min(100, Math.round((used / total) * 100));
}
function progressBar(used, total, color) {
  const p = pct(used, total);
  const c = p >= 90 ? '#dc2626' : p >= 70 ? '#d97706' : (color || '#2563eb');
  return `<div style="height:6px;background:#e2e8f0;border-radius:3px;overflow:hidden;margin-top:4px">
    <div style="height:100%;width:${p}%;background:${c};border-radius:3px;transition:width .4s"></div></div>
  <div style="font-size:10px;color:var(--text3);margin-top:2px">${p}% utilized</div>`;
}

// ═══════════════════════════════════════════════════════════
// 1. PROJECT LIST
// ═══════════════════════════════════════════════════════════
async function renderProjectsList() {
  let projects = [];
  try {
    projects = await API.get('/projects');
  } catch(e) {
    document.getElementById('page-content').innerHTML = `
      <div class="alert alert-danger"><i class="ti ti-alert-circle"></i> Failed to load projects: ${esc(e.message)}</div>`;
    return;
  }

  const cards = projects.map(p => {
    const t  = PRJ_TYPE[p.project_type]   || PRJ_TYPE.other;
    const s  = PRJ_STATUS[p.status]       || PRJ_STATUS.ongoing;
    const as = p.approval_status;
    const utilPct = pct(p.actual_cost || 0, p.budget);
    return `
    <div class="project-card" onclick="renderProjectDetail(${p.id})" style="cursor:pointer">
      <div style="padding:14px 16px 10px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start">
        <div>
          <div style="display:flex;align-items:center;gap:7px;margin-bottom:4px">
            <span style="width:28px;height:28px;border-radius:7px;background:${t.bg};color:${t.color};display:flex;align-items:center;justify-content:center">
              <i class="ti ${t.icon}" style="font-size:14px"></i></span>
            <span class="badge" style="background:${t.bg};color:${t.color};font-size:10px">${t.label}</span>
          </div>
          <div style="font-weight:600;font-size:13px;color:var(--text)">${esc(p.name)}</div>
          <div style="font-size:11px;color:var(--text3);margin-top:1px">${esc(p.code)}${p.location ? ' · ' + esc(p.location) : ''}</div>
        </div>
        <div style="text-align:right">
          ${prjBadge(p.status, PRJ_STATUS)}
          ${as === 'pending' ? `<div style="margin-top:4px"><span class="badge" style="background:#fffbeb;color:#d97706;font-size:10px">Pending Approval</span></div>` : ''}
        </div>
      </div>
      <div style="padding:12px 16px">
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
          <div>
            <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px">Budget</div>
            <div style="font-weight:600;font-size:13px;color:var(--text)">${fmtMoney(p.budget)}</div>
          </div>
          <div>
            <div style="font-size:10px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px">
              ${p.project_type === 'real_estate' ? 'Total Units' : 'Start Date'}</div>
            <div style="font-weight:600;font-size:13px;color:var(--text)">
              ${p.project_type === 'real_estate' ? (p.total_units || '—') : (p.start_date ? fmtDate(p.start_date) : '—')}</div>
          </div>
        </div>
        ${p.budget ? progressBar(p.actual_cost || 0, p.budget) : ''}
        ${p.client_name ? `<div style="font-size:11px;color:var(--text3);margin-top:8px"><i class="ti ti-user" style="font-size:10px"></i> ${esc(p.client_name)}</div>` : ''}
      </div>
    </div>`;
  }).join('');

  document.getElementById('page-content').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <div>
        <div style="font-size:16px;font-weight:600;color:var(--text)">Projects</div>
        <div style="font-size:12px;color:var(--text3)">${projects.length} project${projects.length !== 1 ? 's' : ''}</div>
      </div>
      <button class="btn btn-primary" onclick="openNewProjectModal()"><i class="ti ti-plus"></i> New Project</button>
    </div>
    ${projects.length ? `
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:14px">${cards}</div>`
    : `<div class="card" style="text-align:center;padding:48px;color:var(--text3)">
        <i class="ti ti-building-skyscraper" style="font-size:40px;display:block;margin-bottom:12px"></i>
        No projects yet. Click <b>New Project</b> to get started.
      </div>`}`;
}

// ═══════════════════════════════════════════════════════════
// 2. CREATE / EDIT PROJECT MODAL
// ═══════════════════════════════════════════════════════════
async function openNewProjectModal(editData) {
  const d = editData || {};
  const isEdit = !!d.id;
  const typeOpts = Object.entries(PRJ_TYPE).map(([k,v]) =>
    `<option value="${k}" ${d.project_type===k?'selected':''}>${v.label}</option>`).join('');
  const statusOpts = Object.entries(PRJ_STATUS).map(([k,v]) =>
    `<option value="${k}" ${d.status===k?'selected':''}>${v.label}</option>`).join('');

  // Load cost centers — for Division selection (new) and CC link (edit)
  let divCcOpts = '<option value="">— Select Division Cost Center —</option>';
  let ccOpts = '';
  try {
    const ccs = await API.get('/cost-centers');
    const activeCcs = ccs.filter(c => c.status === 'active');

    // For new project: show only Level-1 (no parent) CCs as Division options
    const level1Ccs = activeCcs.filter(c => !c.parent_id);
    divCcOpts = `<option value="">— None (standalone project) —</option>` +
      level1Ccs.map(c =>
        `<option value="${c.id}" ${d.division_cc_id == c.id ? 'selected' : ''}>${esc(c.code)} — ${esc(c.name)}</option>`
      ).join('');

    if (isEdit) {
      ccOpts = `<option value="">— Not linked —</option>` +
        activeCcs.map(c =>
          `<option value="${c.id}" ${d.cost_center_id == c.id ? 'selected' : ''}>${esc(c.code)} — ${esc(c.name)}</option>`
        ).join('');
    }
  } catch(e) {
    divCcOpts = '<option value="">— Could not load —</option>';
    if (isEdit) ccOpts = '<option value="">— Could not load —</option>';
  }

  openModal(isEdit ? `Edit Project — ${d.code}` : 'New Project', `
    <div class="form-grid">
      <div class="form-group"><label>Project Code *</label>
        <input class="form-control" id="np-code" value="${esc(d.code||'')}" placeholder="e.g. PRJ-2025-001" ${isEdit?'disabled':''}></div>
      <div class="form-group"><label>Project Type *</label>
        <select class="form-control" id="np-type" onchange="toggleProjectTypeFields()">${typeOpts}</select></div>
      <div class="form-group" style="grid-column:1/-1"><label>Project Name *</label>
        <input class="form-control" id="np-name" value="${esc(d.name||'')}" placeholder="Full project name"></div>
      <div class="form-group"><label>Location</label>
        <input class="form-control" id="np-location" value="${esc(d.location||'')}" placeholder="City / Area"></div>
      <div class="form-group"><label>Client / Owner Name</label>
        <input class="form-control" id="np-client" value="${esc(d.client_name||'')}" placeholder="Developer or Client"></div>
      <div class="form-group"><label>Start Date</label>
        <input class="form-control" id="np-start" type="date" value="${d.start_date||''}"></div>
      <div class="form-group"><label>End Date</label>
        <input class="form-control" id="np-end" type="date" value="${d.end_date||''}"></div>
      <div class="form-group"><label>Total Budget (BDT)</label>
        <input class="form-control" id="np-budget" type="number" min="0" value="${d.budget||''}"></div>
      <div class="form-group" id="np-units-wrap"><label>Total Units</label>
        <input class="form-control" id="np-units" type="number" min="0" value="${d.total_units||''}"></div>
      <div class="form-group"><label>Status</label>
        <select class="form-control" id="np-status">${statusOpts}</select></div>
      <div class="form-group" style="grid-column:1/-1">
        <label>Division Cost Center
          <span style="font-size:10px;color:var(--text3)">(Project CC will be created <b>under</b> this Division)</span>
        </label>
        <select class="form-control" id="np-div-cc">${divCcOpts}</select>
      </div>
      <div class="form-group" style="grid-column:1/-1"><label>Description</label>
        <textarea class="form-control" id="np-desc" rows="2">${esc(d.description||'')}</textarea></div>
      ${isEdit ? `
      <div class="form-group" style="grid-column:1/-1">
        <label>Link Cost Center <span style="font-size:10px;color:var(--text3)">(override auto-linked CC if needed)</span></label>
        <select class="form-control" id="np-cc">${ccOpts}</select>
      </div>` : ''}
    </div>
    <div style="font-size:11px;color:var(--text3);margin-top:6px;padding:8px;background:var(--bg2);border-radius:6px;border-left:3px solid var(--accent)">
      <i class="ti ti-info-circle"></i>
      <b>Cost Center Hierarchy:</b> Division → <b>Project (auto-created)</b> → Phase (auto-created on Add Phase)<br>
      ${isEdit
        ? 'Edit the CC link below if you need to override the auto-linked Cost Center.'
        : 'Select a Division above so this project\'s Cost Center sits correctly in the 3-level hierarchy.'
      }
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="${isEdit ? `saveEditProject(${d.id})` : 'submitNewProject()'}">
      <i class="ti ti-device-floppy"></i> ${isEdit ? 'Save Changes' : 'Create Project'}
    </button>
  `);
  toggleProjectTypeFields();
}

function toggleProjectTypeFields() {
  const t = document.getElementById('np-type')?.value;
  const unitsWrap = document.getElementById('np-units-wrap');
  if (unitsWrap) unitsWrap.style.display = t === 'real_estate' ? '' : 'none';
}

async function submitNewProject() {
  const divCcEl = document.getElementById('np-div-cc');
  const payload = {
    code: document.getElementById('np-code').value.trim(),
    name: document.getElementById('np-name').value.trim(),
    project_type: document.getElementById('np-type').value,
    location: document.getElementById('np-location').value.trim(),
    client_name: document.getElementById('np-client').value.trim(),
    start_date: document.getElementById('np-start').value,
    end_date: document.getElementById('np-end').value,
    budget: parseFloat(document.getElementById('np-budget').value) || 0,
    total_units: parseInt(document.getElementById('np-units').value) || 0,
    status: document.getElementById('np-status').value,
    description: document.getElementById('np-desc').value.trim(),
    division_cc_id: divCcEl && divCcEl.value ? parseInt(divCcEl.value) : null,
  };
  if (!payload.code || !payload.name) return showToast('Code and name are required', 'warning');
  try {
    const r = await API.post('/projects', payload);
    showToast(`Project "${payload.name}" created — Cost Center auto-linked${payload.division_cc_id ? ' under Division' : ''}`, 'success');
    closeModal();
    renderProjectsList();
  } catch (e) { showToast(e.message, 'danger'); }
}

async function saveEditProject(id) {
  const ccEl = document.getElementById('np-cc');
  const divCcEl = document.getElementById('np-div-cc');
  const payload = {
    name: document.getElementById('np-name').value.trim(),
    project_type: document.getElementById('np-type').value,
    location: document.getElementById('np-location').value.trim(),
    client_name: document.getElementById('np-client').value.trim(),
    start_date: document.getElementById('np-start').value,
    end_date: document.getElementById('np-end').value,
    budget: parseFloat(document.getElementById('np-budget').value) || 0,
    total_units: parseInt(document.getElementById('np-units').value) || 0,
    status: document.getElementById('np-status').value,
    description: document.getElementById('np-desc').value.trim(),
    cost_center_id: ccEl && ccEl.value ? parseInt(ccEl.value) : undefined,
    division_cc_id: divCcEl && divCcEl.value !== '' ? (divCcEl.value ? parseInt(divCcEl.value) : null) : undefined,
  };
  if (!payload.name) return showToast('Name is required', 'warning');
  try {
    await API.put(`/projects/${id}`, payload);
    showToast('Project updated', 'success');
    closeModal();
    renderProjectDetail(id);
  } catch (e) { showToast(e.message, 'danger'); }
}

// ═══════════════════════════════════════════════════════════
// 3. PROJECT DETAIL PAGE
// ═══════════════════════════════════════════════════════════
async function renderProjectDetail(id) {
  const content = document.getElementById('page-content');
  content.innerHTML =
    `<div style="padding:40px;text-align:center;color:var(--text3)"><i class="ti ti-loader-2" style="font-size:24px;animation:spin 1s linear infinite"></i> Loading...</div>`;

  let p;
  try {
    p = await API.get(`/projects/${id}`);
  } catch(e) {
    content.innerHTML = `<div class="alert alert-danger"><i class="ti ti-alert-circle"></i> Failed to load project: ${esc(e.message)}</div>`;
    return;
  }

  try {
  const t = PRJ_TYPE[p.project_type]  || PRJ_TYPE.other;
  const s = PRJ_STATUS[p.status]      || PRJ_STATUS.ongoing;
  const variance   = p.budget - (p.actual_cost || 0);
  const netProfit  = (p.actual_income || 0) - (p.actual_cost || 0);
  const isRE       = p.project_type === 'real_estate';
  const isCon      = ['construction','interior'].includes(p.project_type);

  // Safe local money formatter — immune to fmtMoney override
  const $m = n => { n = Number(n) || 0; return n.toLocaleString('en-US', {minimumFractionDigits:2, maximumFractionDigits:2}); };

  // Financial KPI cards
  const kpis = `
  <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;margin-bottom:18px">
    ${kpiCard('Total Budget',   $m(p.budget),              'ti-target',      '#2563eb')}
    ${kpiCard('Actual Cost',    $m(p.actual_cost||0),      'ti-trending-up', (p.actual_cost||0) > p.budget ? '#dc2626' : '#d97706')}
    ${kpiCard('Actual Income',  $m(p.actual_income||0),    'ti-cash',        '#15803d')}
    ${kpiCard('Variance',       $m(Math.abs(variance)),    'ti-arrows-diff', variance >= 0 ? '#15803d' : '#dc2626',
      variance >= 0 ? '✓ Under Budget' : '⚠ Over Budget')}
    ${kpiCard('Net P&L',        $m(Math.abs(netProfit)),   'ti-chart-bar',   netProfit >= 0 ? '#15803d' : '#dc2626',
      netProfit >= 0 ? 'Profit' : 'Loss')}
    ${isRE && p.unitSummary ? kpiCard('Units Sold', `${p.unitSummary.sold||0} / ${p.unitSummary.total||0}`,
      'ti-home-check', '#2563eb', `${p.unitSummary.available||0} available`) : ''}
  </div>`;

  // Budget utilization bar
  const budgetBar = p.budget > 0 ? `
  <div class="card" style="padding:16px;margin-bottom:14px">
    <div style="display:flex;justify-content:space-between;font-size:12px;font-weight:500;margin-bottom:6px">
      <span>Budget Utilization</span>
      <span>${pct(p.actual_cost||0, p.budget)}% of ${fmtMoney(p.budget)}</span>
    </div>
    ${progressBar(p.actual_cost||0, p.budget)}
  </div>` : '';

  // Tabs — Units tab shows for ALL project types (real estate + construction)
  const tabs = [];
  tabs.push({ id: 'units',  label: '<i class="ti ti-building"></i> Units / Inventory' });
  if (isCon) tabs.push({ id: 'phases', label: '<i class="ti ti-list-check"></i> Phases / Timeline' });
  tabs.push({ id: 'info', label: '<i class="ti ti-info-circle"></i> Project Info' });

  const tabHtml = tabs.map((tb, i) =>
    `<button class="tab-btn ${i===0?'active':''}" onclick="switchPrjTab('${tb.id}',this)">${tb.label}</button>`
  ).join('');

  document.getElementById('page-content').innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;margin-bottom:16px;flex-wrap:wrap">
      <button class="btn btn-sm" onclick="renderProjectsList()"><i class="ti ti-arrow-left"></i> Back</button>
      <div style="display:flex;align-items:center;gap:8px;flex:1">
        <span style="width:32px;height:32px;border-radius:8px;background:${t.bg};color:${t.color};display:flex;align-items:center;justify-content:center">
          <i class="ti ${t.icon}"></i></span>
        <div>
          <span style="font-size:16px;font-weight:600">${esc(p.name)}</span>
          <span style="font-size:11px;color:var(--text3);margin-left:8px">${esc(p.code)}</span>
        </div>
        ${prjBadge(p.project_type, PRJ_TYPE)} ${prjBadge(p.status, PRJ_STATUS)}
        ${p.approval_status === 'pending' ? `<span class="badge" style="background:#fffbeb;color:#d97706">Pending Approval</span>` : ''}
      </div>
      <button class="btn btn-sm" id="prj-edit-btn"><i class="ti ti-edit"></i> Edit</button>
    </div>

    ${kpis}
    ${budgetBar}

    <div class="tab-bar" style="margin-bottom:12px">${tabHtml}</div>
    <div id="prj-tab-content"></div>`;

  // Store project data globally for edit button and tab switching
  window._currentProject = p;
  window._projectCache = window._projectCache || {};
  window._projectCache[p.id] = p;

  document.getElementById('prj-edit-btn').addEventListener('click', () => {
    openNewProjectModal(window._projectCache[p.id]);
  });

  // Load first tab — always Units (works for all project types)
  renderUnitsTab(p);
  } catch(e) {
    document.getElementById('page-content').innerHTML =
      `<div class="alert alert-danger"><i class="ti ti-alert-circle"></i> Project render error: ${e.message}</div>`;
    console.error('renderProjectDetail error:', e);
  }
}

function kpiCard(label, value, icon, color, sub) {
  const safeVal = (value === undefined || value === null) ? '0.00' : String(value);
  const safeSub = (sub === undefined || sub === null) ? '' : String(sub);
  return `
  <div class="card" style="padding:14px;border-top:3px solid ${color}">
    <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
      <span style="width:24px;height:24px;border-radius:6px;background:${color}18;color:${color};display:flex;align-items:center;justify-content:center;flex-shrink:0">
        <i class="ti ${icon}" style="font-size:12px"></i></span>
      <span style="font-size:10px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.4px">${label}</span>
    </div>
    <div style="font-size:17px;font-weight:800;color:${color};line-height:1.2">${safeVal}</div>
    ${safeSub ? `<div style="font-size:10px;color:var(--text3);margin-top:4px;font-weight:500">${safeSub}</div>` : ''}
  </div>`;
}

function switchPrjTab(tabId, btn) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  const p = window._currentProject;
  if (!p) return;
  if (tabId === 'units')  return renderUnitsTab(p);
  if (tabId === 'phases') return renderPhasesTab(p);
  if (tabId === 'info')   return renderProjectInfoTab(p);
}

// ═══════════════════════════════════════════════════════════
// 4. UNITS TAB (Real Estate)
// ═══════════════════════════════════════════════════════════
// renderUnitsTab is defined in Phase 3 section below (full visual layout grid version)

async function openUnitModal(projId, u) {
  const isEdit = !!u;
  const customers = await API.get('/customers');
  const custOpts = `<option value="">— No buyer yet —</option>` +
    customers.map(c => `<option value="${c.id}" ${u && u.buyer_id == c.id ? 'selected' : ''}>${esc(c.name)} (${esc(c.code)})</option>`).join('');
  const statusOpts = Object.entries(UNIT_STATUS).map(([k,v]) =>
    `<option value="${k}" ${u && u.status === k ? 'selected' : (!u && k==='available' ? 'selected' : '')}>${v.label}</option>`).join('');
  const typeOpts = ['apartment','shop','office','parking','penthouse','duplex'].map(t =>
    `<option value="${t}" ${u && u.unit_type === t ? 'selected' : ''}>${t.charAt(0).toUpperCase()+t.slice(1)}</option>`).join('');

  openModal(isEdit ? `Edit Unit — ${u.unit_no}` : 'Add Unit', `
    <div class="form-grid">
      <div class="form-group"><label>Unit No *</label>
        <input class="form-control" id="un-no" value="${esc(u?.unit_no||'')}" placeholder="e.g. A-101"></div>
      <div class="form-group"><label>Floor No</label>
        <input class="form-control" id="un-floor" value="${esc(u?.floor_no||'')}" placeholder="e.g. 10th Floor"></div>
      <div class="form-group"><label>Unit Type</label>
        <select class="form-control" id="un-type">${typeOpts}</select></div>
      <div class="form-group"><label>Status</label>
        <select class="form-control" id="un-status">${statusOpts}</select></div>

      <!-- Pricing section -->
      <div style="grid-column:1/-1;background:var(--bg);border-radius:8px;padding:12px;border:1px solid var(--border)">
        <div style="font-size:11px;font-weight:600;color:var(--text3);margin-bottom:10px;text-transform:uppercase;letter-spacing:.5px">
          <i class="ti ti-calculator"></i> Pricing
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;align-items:end">
          <div class="form-group" style="margin:0">
            <label>Size (sqft)</label>
            <input class="form-control" id="un-size" type="number" min="0" step="0.01"
              value="${u?.size_sqft||''}" placeholder="e.g. 1250"
              oninput="calcUnitPrice()">
          </div>
          <div class="form-group" style="margin:0">
            <label>Rate per sqft (BDT)</label>
            <input class="form-control" id="un-rate" type="number" min="0" step="0.01"
              value="${u?.rate_per_sqft||''}" placeholder="e.g. 8500"
              oninput="calcUnitPrice()">
          </div>
          <div class="form-group" style="margin:0">
            <label>Total Sale Price (BDT)
              <span id="un-price-auto-tag" style="font-size:9px;color:#15803d;margin-left:4px">${(u?.rate_per_sqft && u?.size_sqft) ? '● Auto' : ''}</span>
            </label>
            <input class="form-control" id="un-price" type="number" min="0" step="0.01"
              value="${u?.sale_price||''}" placeholder="Auto-calculated"
              oninput="document.getElementById('un-price-auto-tag').textContent='● Manual'">
          </div>
        </div>
        <div id="un-price-preview" style="margin-top:8px;font-size:12px;color:var(--text3);min-height:18px">
          ${(u?.size_sqft && u?.rate_per_sqft) ? `${u.size_sqft.toLocaleString()} sqft × BDT ${u.rate_per_sqft.toLocaleString()} = <b style="color:#15803d">BDT ${(u.size_sqft*u.rate_per_sqft).toLocaleString()}</b>` : 'Enter size and rate to auto-calculate total price'}
        </div>
      </div>

      <div class="form-group" style="grid-column:1/-1"><label>Assign Buyer (Customer)</label>
        <select class="form-control" id="un-buyer">${custOpts}</select></div>
      <div class="form-group"><label>Booking Date</label>
        <input class="form-control" id="un-bookdate" type="date" value="${u?.booking_date||''}"></div>
      <div class="form-group"><label>Handover Date</label>
        <input class="form-control" id="un-handdate" type="date" value="${u?.handover_date||''}"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Notes</label>
        <textarea class="form-control" id="un-notes" rows="2">${esc(u?.notes||'')}</textarea></div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitUnit(${projId},${u ? u.id : 'null'})">
      <i class="ti ti-device-floppy"></i> ${isEdit ? 'Save' : 'Add Unit'}</button>
  `);
}

function calcUnitPrice() {
  const size = parseFloat(document.getElementById('un-size')?.value) || 0;
  const rate = parseFloat(document.getElementById('un-rate')?.value) || 0;
  const priceEl = document.getElementById('un-price');
  const previewEl = document.getElementById('un-price-preview');
  const tagEl = document.getElementById('un-price-auto-tag');
  if (size > 0 && rate > 0) {
    const total = size * rate;
    priceEl.value = total.toFixed(2);
    if (previewEl) previewEl.innerHTML = `${size.toLocaleString()} sqft × BDT ${rate.toLocaleString()} = <b style="color:#15803d">BDT ${total.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</b>`;
    if (tagEl) tagEl.textContent = '● Auto';
  } else {
    if (previewEl) previewEl.textContent = 'Enter size and rate to auto-calculate total price';
    if (tagEl) tagEl.textContent = '';
  }
}

async function submitUnit(projId, unitId) {
  const payload = {
    unit_no: document.getElementById('un-no').value.trim(),
    floor_no: document.getElementById('un-floor').value.trim(),
    unit_type: document.getElementById('un-type').value,
    size_sqft: parseFloat(document.getElementById('un-size').value) || 0,
    rate_per_sqft: parseFloat(document.getElementById('un-rate').value) || 0,
    sale_price: parseFloat(document.getElementById('un-price').value) || 0,
    status: document.getElementById('un-status').value,
    buyer_id: document.getElementById('un-buyer').value ? parseInt(document.getElementById('un-buyer').value) : null,
    booking_date: document.getElementById('un-bookdate').value,
    handover_date: document.getElementById('un-handdate').value,
    notes: document.getElementById('un-notes').value.trim(),
  };
  if (!payload.unit_no) return showToast('Unit No is required', 'warning');
  try {
    if (unitId) await API.put(`/projects/${projId}/units/${unitId}`, payload);
    else        await API.post(`/projects/${projId}/units`, payload);
    showToast(unitId ? 'Unit updated' : 'Unit added', 'success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch (e) { showToast(e.message, 'danger'); }
}

async function deleteUnit(projId, unitId) {
  if (!confirm('Delete this unit?')) return;
  try {
    await API.delete(`/projects/${projId}/units/${unitId}`);
    showToast('Unit deleted', 'success');
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch (e) { showToast(e.message, 'danger'); }
}

// ═══════════════════════════════════════════════════════════
// 5. PHASES TAB (Construction / Interior)
// ═══════════════════════════════════════════════════════════
async function renderPhasesTab(p) {
  window._currentProject = p;
  const phases = await API.get(`/projects/${p.id}/phases`);
  // Store phases in cache for edit modal lookup
  window._phaseCache = window._phaseCache || {};
  phases.forEach(ph => { window._phaseCache[ph.id] = ph; });
  const totalBudget = phases.reduce((s, ph) => s + (ph.budget || 0), 0);
  const totalActual = phases.reduce((s, ph) => s + (ph.actual_cost || 0), 0);

  const rows = phases.map(ph => {
    const ps = PHASE_STATUS[ph.status] || PHASE_STATUS.pending;
    const util = ph.budget > 0 ? pct(ph.actual_cost || 0, ph.budget) : 0;
    const barColor = util >= 90 ? '#dc2626' : util >= 70 ? '#d97706' : '#2563eb';
    return `<tr>
      <td style="font-weight:600;color:var(--text)">Phase ${ph.phase_no}</td>
      <td>${esc(ph.name)}</td>
      <td>${ph.contractor ? `<b>${esc(ph.contractor)}</b>${ph.contractor_contact ? `<br><span style="font-size:10px;color:var(--text3)">${esc(ph.contractor_contact)}</span>` : ''}` : '<span style="color:var(--text3)">—</span>'}</td>
      <td>${ph.start_date ? fmtDate(ph.start_date) : '—'}<br><span style="font-size:10px;color:var(--text3)">${ph.end_date ? 'to ' + fmtDate(ph.end_date) : ''}</span></td>
      <td class="num">${fmtMoney(ph.budget)}</td>
      <td class="num">${fmtMoney(ph.actual_cost || 0)}</td>
      <td style="min-width:100px">
        <div style="height:5px;background:#e2e8f0;border-radius:3px;overflow:hidden">
          <div style="height:100%;width:${util}%;background:${barColor};border-radius:3px"></div></div>
        <div style="font-size:10px;color:var(--text3);margin-top:2px">${util}%</div>
      </td>
      <td><span class="badge" style="background:${ps.bg};color:${ps.color}">${ps.label}</span></td>
      <td style="text-align:right">
        <button class="btn btn-sm" onclick="openPhaseModalById(${p.id}, ${ph.id})"><i class="ti ti-edit"></i></button>
        <button class="btn btn-sm btn-danger" onclick="deletePhase(${p.id},${ph.id})"><i class="ti ti-trash"></i></button>
      </td>
    </tr>`;
  }).join('');

  document.getElementById('prj-tab-content').innerHTML = `
    <div class="card">
      <div class="card-header">
        <div style="font-size:13px;font-weight:600">Construction Phases</div>
        <button class="btn btn-sm btn-primary" onclick="openPhaseModal(${p.id})"><i class="ti ti-plus"></i> Add Phase</button>
      </div>
      <div class="table-container"><table>
        <thead><tr><th>#</th><th>Phase Name</th><th>Contractor</th><th>Timeline</th><th class="num">Budget</th><th class="num">Actual Cost</th><th>Utilization</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text3)">No phases yet. Click <b>Add Phase</b>.</td></tr>`}</tbody>
        ${phases.length ? `<tfoot>
          <tr style="background:var(--bg);font-weight:600">
            <td colspan="4" style="padding:8px 14px;font-size:12px">Total</td>
            <td class="num" style="padding:8px 14px">${fmtMoney(totalBudget)}</td>
            <td class="num" style="padding:8px 14px">${fmtMoney(totalActual)}</td>
            <td colspan="3" style="padding:8px 14px;font-size:11px;color:${totalActual > totalBudget ? '#dc2626' : '#15803d'}">
              ${totalActual > totalBudget ? '▲ Over budget by ' + fmtMoney(totalActual - totalBudget) : '▼ Under by ' + fmtMoney(totalBudget - totalActual)}
            </td>
          </tr></tfoot>` : ''}
      </table></div>
    </div>`;
}

async function openPhaseModal(projId, ph) {
  const isEdit = !!ph;
  const statusOpts = Object.entries(PHASE_STATUS).map(([k,v]) =>
    `<option value="${k}" ${ph && ph.status === k ? 'selected' : (!ph && k==='pending' ? 'selected' : '')}>${v.label}</option>`).join('');

  openModal(isEdit ? `Edit Phase — ${ph.name}` : 'Add Construction Phase', `
    <div class="form-grid">
      <div class="form-group" style="grid-column:1/-1"><label>Phase Name *</label>
        <input class="form-control" id="ph-name" value="${esc(ph?.name||'')}" placeholder="e.g. Foundation Work"></div>
      <div class="form-group"><label>Contractor Name</label>
        <input class="form-control" id="ph-contractor" value="${esc(ph?.contractor||'')}" placeholder="Company or person name"></div>
      <div class="form-group"><label>Contractor Contact</label>
        <input class="form-control" id="ph-contact" value="${esc(ph?.contractor_contact||'')}" placeholder="Phone / Email"></div>
      <div class="form-group"><label>Start Date</label>
        <input class="form-control" id="ph-start" type="date" value="${ph?.start_date||''}"></div>
      <div class="form-group"><label>End Date</label>
        <input class="form-control" id="ph-end" type="date" value="${ph?.end_date||''}"></div>
      <div class="form-group"><label>Phase Budget (BDT)</label>
        <input class="form-control" id="ph-budget" type="number" min="0" value="${ph?.budget||''}"></div>
      <div class="form-group"><label>Actual Cost (BDT)</label>
        <input class="form-control" id="ph-actual" type="number" min="0" value="${ph?.actual_cost||''}"></div>
      <div class="form-group"><label>Status</label>
        <select class="form-control" id="ph-status">${statusOpts}</select></div>
      <div class="form-group" style="grid-column:1/-1"><label>Description</label>
        <textarea class="form-control" id="ph-desc" rows="2">${esc(ph?.description||'')}</textarea></div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitPhase(${projId},${ph ? ph.id : 'null'})">
      <i class="ti ti-device-floppy"></i> ${isEdit ? 'Save' : 'Add Phase'}</button>
  `);
}

async function submitPhase(projId, phaseId) {
  const payload = {
    name: document.getElementById('ph-name').value.trim(),
    contractor: document.getElementById('ph-contractor').value.trim(),
    contractor_contact: document.getElementById('ph-contact').value.trim(),
    start_date: document.getElementById('ph-start').value,
    end_date: document.getElementById('ph-end').value,
    budget: parseFloat(document.getElementById('ph-budget').value) || 0,
    actual_cost: parseFloat(document.getElementById('ph-actual').value) || 0,
    status: document.getElementById('ph-status').value,
    description: document.getElementById('ph-desc').value.trim(),
  };
  if (!payload.name) return showToast('Phase name is required', 'warning');
  try {
    if (phaseId) await API.put(`/projects/${projId}/phases/${phaseId}`, payload);
    else         await API.post(`/projects/${projId}/phases`, payload);
    showToast(phaseId ? 'Phase updated' : 'Phase added', 'success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderPhasesTab(proj);
  } catch (e) { showToast(e.message, 'danger'); }
}

async function deletePhase(projId, phaseId) {
  if (!confirm('Delete this phase?')) return;
  try {
    await API.delete(`/projects/${projId}/phases/${phaseId}`);
    showToast('Phase deleted', 'success');
    const proj = await API.get(`/projects/${projId}`);
    renderPhasesTab(proj);
  } catch (e) { showToast(e.message, 'danger'); }
}

// ═══════════════════════════════════════════════════════════
// 6. PROJECT INFO TAB
// ═══════════════════════════════════════════════════════════
function renderProjectInfoTab(p) {
  window._currentProject = p;
  const rows = [
    ['Project Code', p.code],
    ['Project Name', p.name],
    ['Type', PRJ_TYPE[p.project_type]?.label || p.project_type],
    ['Status', PRJ_STATUS[p.status]?.label || p.status],
    ['Location', p.location || '—'],
    ['Client / Owner', p.client_name || '—'],
    ['Start Date', p.start_date ? fmtDate(p.start_date) : '—'],
    ['End Date', p.end_date ? fmtDate(p.end_date) : '—'],
    ['Total Budget', fmtMoney(p.budget)],
    ['Total Units', p.total_units || '—'],
    ['Cost Center', p.cc_code ? `${p.cc_code} — ${p.cc_name}` : '—'],
    ['Approval Status', p.approval_status],
    ['Created By', p.created_by_name || '—'],
    ['Description', p.description || '—'],
  ].map(([k, v]) => `<tr><td style="font-weight:500;width:40%;color:var(--text2);padding:9px 14px">${k}</td><td style="padding:9px 14px">${esc(String(v))}</td></tr>`).join('');

  document.getElementById('prj-tab-content').innerHTML = `
    <div class="card">
      <div class="card-header"><div class="card-title">Project Information</div></div>
      <table style="width:100%;border-collapse:collapse">
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

// ── Cache-based wrappers (avoid inline JSON in onclick attributes) ──
function openUnitModalById(projId, unitId) {
  const u = (window._unitCache || {})[unitId];
  openUnitModal(projId, u);
}
function openPhaseModalById(projId, phaseId) {
  const ph = (window._phaseCache || {})[phaseId];
  openPhaseModal(projId, ph);
}

// ═══════════════════════════════════════════════════════════════
// PHASE 3 — FLOOR PLAN LAYOUT + BOOKING + COLLECTION FRONTEND
// ═══════════════════════════════════════════════════════════════

// ── Constants ──────────────────────────────────────────────────
const BOOKING_STATUS = {
  pending:   { label: 'Pending Payment', color: '#d97706', bg: '#fffbeb' },
  confirmed: { label: 'Confirmed',       color: '#15803d', bg: '#f0fdf4' },
  expired:   { label: 'Expired',         color: '#dc2626', bg: '#fef2f2' },
  cancelled: { label: 'Cancelled',       color: '#6b7280', bg: '#f3f4f6' },
  sold:      { label: 'Sold',            color: '#2563eb', bg: '#eff6ff' },
};

// ── OVERRIDE renderUnitsTab for Real Estate projects ────────────
// Replace the old table-only view with Floor Plan Grid + table toggle
async function renderUnitsTab(p) {
  window._currentProject = p;
  document.getElementById('prj-tab-content').innerHTML =
    `<div style="padding:40px;text-align:center;color:var(--text3)"><i class="ti ti-loader-2" style="font-size:24px;animation:spin 1s linear infinite"></i> Loading layout...</div>`;
  try {
    const [units, floorPlans] = await Promise.all([
      API.get(`/projects/${p.id}/units`),
      API.get(`/projects/${p.id}/floor-plans`),
    ]);
    window._unitCache = window._unitCache || {};
    units.forEach(u => { window._unitCache[u.id] = u; });
    window._floorPlans = floorPlans;
    window._allUnits   = units;
    renderLayoutView(p, floorPlans, units);
  } catch(e) {
    document.getElementById('prj-tab-content').innerHTML =
      `<div class="card card-body" style="color:var(--danger)"><i class="ti ti-alert-circle"></i> ${esc(e.message)}</div>`;
  }
}

// ── LAYOUT VIEW (main Units tab rendering) ─────────────────────
function renderLayoutView(p, floorPlans, allUnits) {
  const hasFloors = floorPlans.length > 0;
  // Summary pills across all units
  const summary = Object.entries(UNIT_STATUS).map(([k,v]) => {
    const count = allUnits.filter(u => u.status === k).length;
    if (!count) return '';
    return `<span class="badge" style="background:${v.bg};color:${v.color};font-size:11px;padding:4px 10px">${v.label}: <b>${count}</b></span>`;
  }).filter(Boolean).join(' ');

  const expiredCount = allUnits.filter(u => u.status === 'booked' && u.booking_expiry && new Date(u.booking_expiry) < new Date()).length;

  document.getElementById('prj-tab-content').innerHTML = `
    <div style="display:flex;flex-direction:column;gap:14px">
      <!-- Top action bar -->
      <div class="card">
        <div class="card-header" style="flex-wrap:wrap;gap:8px">
          <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;flex:1">${summary || '<span style="color:var(--text3);font-size:12px">No units yet</span>'}
            ${expiredCount ? `<span class="badge" style="background:#fef2f2;color:#dc2626;font-size:11px;padding:4px 10px;cursor:pointer" onclick="showExpiredBookings(${p.id})">⚠ ${expiredCount} Expired Booking${expiredCount>1?'s':''}</span>` : ''}
          </div>
          <div style="display:flex;gap:6px;align-items:center">
            <button class="btn btn-sm" onclick="toggleUnitView('grid')" id="view-grid-btn" title="Grid View"><i class="ti ti-layout-grid"></i></button>
            <button class="btn btn-sm" onclick="toggleUnitView('list')" id="view-list-btn" title="List View"><i class="ti ti-list"></i></button>
            <button class="btn btn-sm" onclick="openFloorPlanModal(${p.id})" title="Manage Floors"><i class="ti ti-stairs"></i> Floors</button>
            <button class="btn btn-sm btn-primary" onclick="openUnitModal(${p.id})"><i class="ti ti-plus"></i> Add Unit</button>
          </div>
        </div>
      </div>

      <!-- Floor Plan Grid or List view -->
      <div id="unit-view-container">
        ${hasFloors ? renderFloorTabs(p, floorPlans, allUnits) : renderUnitsListTable(p, allUnits)}
      </div>
    </div>`;

  // Set active view button
  const savedView = window._unitViewMode || (hasFloors ? 'grid' : 'list');
  toggleUnitView(savedView, true);
}

function toggleUnitView(mode, silent) {
  window._unitViewMode = mode;
  const p = window._currentProject;
  const floorPlans = window._floorPlans || [];
  const allUnits = window._allUnits || [];
  const container = document.getElementById('unit-view-container');
  if (!container) return;
  document.getElementById('view-grid-btn')?.classList.toggle('btn-primary', mode === 'grid');
  document.getElementById('view-list-btn')?.classList.toggle('btn-primary', mode === 'list');
  if (!silent) {
    container.innerHTML = mode === 'grid' && floorPlans.length
      ? renderFloorTabs(p, floorPlans, allUnits)
      : renderUnitsListTable(p, allUnits);
  }
}

// ── FLOOR TABS + GRID ──────────────────────────────────────────
function renderFloorTabs(p, floorPlans, allUnits) {
  if (!floorPlans.length) return renderUnitsListTable(p, allUnits);
  const tabs = floorPlans.map((fp, i) => {
    const fpUnits = allUnits.filter(u => u.floor_plan_id == fp.id);
    const avail = fpUnits.filter(u => u.status === 'available').length;
    return `<button class="btn btn-sm ${i===0?'btn-primary':''}" id="fp-tab-${fp.id}"
      onclick="switchFloorTab(${p.id},${fp.id},this)">
      ${esc(fp.floor_label)}
      <span style="margin-left:4px;padding:1px 6px;border-radius:10px;font-size:10px;background:rgba(255,255,255,0.25)">${avail} free</span>
    </button>`;
  }).join('');

  const firstFp = floorPlans[0];
  return `
    <div style="display:flex;flex-direction:column;gap:10px">
      <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
        ${tabs}
        <span style="flex:1"></span>
        <small style="color:var(--text3);font-size:11px">Click a unit to book / view details</small>
      </div>
      <div id="floor-grid-container">
        ${renderSingleFloorGrid(p, firstFp, allUnits.filter(u => u.floor_plan_id == firstFp.id))}
      </div>
    </div>`;
}

async function switchFloorTab(projId, planId, btn) {
  document.querySelectorAll('[id^="fp-tab-"]').forEach(b => b.classList.remove('btn-primary'));
  btn.classList.add('btn-primary');
  const container = document.getElementById('floor-grid-container');
  container.innerHTML = `<div style="padding:30px;text-align:center;color:var(--text3)"><i class="ti ti-loader-2" style="animation:spin 1s linear infinite"></i></div>`;
  try {
    const [plan] = (window._floorPlans||[]).filter(f=>f.id==planId);
    const units = await API.get(`/projects/${projId}/floor-plans/${planId}/units`);
    // Update cache
    units.forEach(u => { if(window._unitCache) window._unitCache[u.id]=u; });
    // Update allUnits for this floor
    if(window._allUnits) {
      window._allUnits = window._allUnits.filter(u=>u.floor_plan_id!=planId);
      window._allUnits.push(...units);
    }
    container.innerHTML = renderSingleFloorGrid({id:projId}, plan, units);
  } catch(e) { container.innerHTML = `<div style="color:var(--danger);padding:16px">${esc(e.message)}</div>`; }
}

function renderSingleFloorGrid(p, fp, units) {
  const rows = fp.grid_rows || 10;
  const cols = fp.grid_cols || 10;
  // Build unit lookup by grid position
  const byPos = {};
  units.forEach(u => { if(u.grid_row!=null && u.grid_col!=null) byPos[`${u.grid_row}_${u.grid_col}`] = u; });

  // Legend
  const legend = Object.entries(UNIT_STATUS).map(([k,v]) =>
    `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:var(--text2)">
      <span style="width:12px;height:12px;border-radius:3px;background:transparent;border:2px solid ${v.color}"></span>${v.label}
    </span>`).join('');

  // Build grid cells
  let gridHtml = '';
  for(let r=0; r<rows; r++) {
    for(let c=0; c<cols; c++) {
      const unit = byPos[`${r}_${c}`];
      if(!unit) {
        gridHtml += `<div class="fp-cell fp-empty" title="Empty — click to add unit"
          onclick="openAddUnitOnGrid(${p.id},${fp.id},${r},${c})"
          style="background:rgba(248,250,252,0.7);border:1px dashed rgba(148,163,184,0.6);
            cursor:pointer;border-radius:4px;display:flex;align-items:center;justify-content:center;
            color:rgba(148,163,184,0.8);font-size:11px;font-weight:600;
            min-height:${fp.image_path?'40':'52'}px">+</div>`;
      } else {
        const us = UNIT_STATUS[unit.status] || UNIT_STATUS.available;
        const isExpired = unit.status==='booked' && unit.booking_expiry && new Date(unit.booking_expiry)<new Date();
        const borderColor = isExpired ? '#dc2626' : us.color;
        const bgColor     = isExpired ? 'rgba(220,38,38,0.35)' :
                            unit.status==='available' ? 'rgba(22,163,74,0.18)' :
                            unit.status==='booked'    ? 'rgba(217,119,6,0.25)' :
                            unit.status==='sold'       ? 'rgba(37,99,235,0.25)' :
                            unit.status==='reserved'  ? 'rgba(124,58,237,0.25)' :
                                                         'rgba(220,38,38,0.18)';
        const expiryTag = isExpired ? `<div style="font-size:7px;color:#fff;font-weight:700;background:#dc2626;border-radius:2px;padding:0 2px">EXP</div>` : '';
        gridHtml += `
          <div class="fp-cell" onclick="onUnitCellClick(${p.id},${unit.id})"
            title="${esc(unit.unit_no)} — ${us.label}${unit.buyer_name?' — '+unit.buyer_name:''}"
            style="background:${bgColor};border:2.5px solid ${borderColor};border-radius:4px;cursor:pointer;
              display:flex;flex-direction:column;align-items:center;justify-content:center;
              min-height:${fp.image_path?'40':'52'}px;padding:3px 2px;transition:all 0.15s"
            onmouseenter="this.style.transform='scale(1.08)';this.style.boxShadow='0 2px 10px ${borderColor}99';this.style.zIndex='10'"
            onmouseleave="this.style.transform='';this.style.boxShadow='';this.style.zIndex=''">
            <div style="font-size:10px;font-weight:800;color:${borderColor};text-align:center;line-height:1.2">${esc(unit.unit_no)}</div>
            <div style="font-size:8px;color:${borderColor};text-align:center;opacity:0.9">${unit.size_sqft?unit.size_sqft+'sqft':''}</div>
            ${expiryTag}
          </div>`;
      }
    }
  }

  return `
    <div class="card">
      <div class="card-header" style="gap:8px">
        <div class="card-title"><i class="ti ti-building"></i> ${esc(fp.floor_label)}</div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">${legend}</div>
        <button class="btn btn-sm" onclick="openFloorPlanEditModal(${p.id},${fp.id})"><i class="ti ti-edit"></i> Edit Floor</button>
      </div>
      ${fp.image_path ? `
      <div style="position:relative;background:#fafafa;border-bottom:1px solid var(--border)">
        <div style="position:relative;width:100%;overflow:hidden">
          <img src="${fp.image_path.replace('/uploads/','/data-uploads/')}"
            style="width:100%;display:block;object-fit:contain;opacity:0.55;pointer-events:none;user-select:none"
            id="fp-bg-img-${fp.id}">
          <div style="position:absolute;top:0;left:0;right:0;bottom:0;
            display:grid;grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr);
            gap:3px;padding:6px">
            ${gridHtml}
          </div>
        </div>
      </div>` : `
      <div style="display:grid;grid-template-columns:repeat(${cols},1fr);gap:4px;padding:14px">
        ${gridHtml}
      </div>`}
      <div class="card-footer" style="font-size:11px;color:var(--text3)">
        Grid: ${rows}×${cols} — ${units.length} units placed — Click any unit to book or view details · Click <b>+</b> to add a unit to that cell
      </div>
    </div>`;
}

// ── UNIT CELL CLICK → Book or View ────────────────────────────
async function onUnitCellClick(projId, unitId) {
  const unit = (window._unitCache||{})[unitId];
  if(!unit) return;
  if(unit.status === 'available') {
    await openBookingModal(projId, unitId);
  } else {
    openUnitDetailModal(projId, unit);
  }
}

function openUnitDetailModal(projId, unit) {
  const us = UNIT_STATUS[unit.status] || UNIT_STATUS.available;
  const isBooked = unit.status === 'booked';
  const isExpired = isBooked && unit.booking_expiry && new Date(unit.booking_expiry) < new Date();
  openModal(`Unit Detail — ${unit.unit_no}`, `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:12px">
      ${[['Unit No', unit.unit_no],['Floor', unit.floor_no||'—'],['Type', unit.unit_type],
         ['Size', unit.size_sqft?unit.size_sqft.toLocaleString()+' sqft':'—'],
         ['Rate / sqft', unit.rate_per_sqft?`BDT ${unit.rate_per_sqft.toLocaleString()}`:'—'],
         ['Total Sale Price', `<span style="color:#15803d;font-weight:700">${fmtMoney(unit.sale_price)}</span>`],
         ['Status', `<span class="badge" style="background:${us.bg};color:${us.color}">${us.label}</span>`],
         ['Buyer', unit.buyer_name||'—'],['Booking Date', unit.booking_date?fmtDate(unit.booking_date):'—'],
         ['Booking Expiry', unit.booking_expiry?fmtDate(unit.booking_expiry):'—'],
      ].map(([k,v])=>`<div><div style="font-size:10px;color:var(--text3);margin-bottom:2px">${k}</div><div style="font-size:13px;font-weight:500">${v}</div></div>`).join('')}
    </div>
    ${isExpired ? `<div style="background:#fef2f2;border:1px solid #fca5a5;border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;color:#dc2626">
      <i class="ti ti-alert-triangle"></i> <b>Booking Expired!</b> Payment was not received within the validity period. Super Admin can unlock this booking.
    </div>` : ''}
    ${isBooked && !isExpired ? `<div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:10px;margin-bottom:10px;font-size:12px;color:#d97706">
      <i class="ti ti-clock"></i> Booking expires: <b>${unit.booking_expiry?fmtDate(unit.booking_expiry):'—'}</b>
    </div>` : ''}
  `, `
    <button class="btn" onclick="closeModal()">Close</button>
    ${unit.status==='available' ? `<button class="btn btn-primary" onclick="closeModal();openBookingModal(${projId},${unit.id})"><i class="ti ti-bookmark"></i> Book This Unit</button>` : ''}
    ${isBooked ? `<button class="btn btn-success" onclick="closeModal();openCollectionModal(${projId},${unit.id})"><i class="ti ti-cash"></i> Collect Payment</button>` : ''}
    <button class="btn btn-sm" onclick="closeModal();openUnitModalById(${projId},${unit.id})"><i class="ti ti-edit"></i> Edit</button>
  `);
}

// ── BOOKING MODAL ──────────────────────────────────────────────
async function openBookingModal(projId, unitId) {
  const unit = (window._unitCache||{})[unitId];
  if(!unit) return;
  // Try to lock the unit first (5-min soft lock)
  try {
    await API.post(`/projects/${projId}/units/${unitId}/lock`);
  } catch(e) {
    if(e.message && e.message.includes('another user')) {
      showToast('⚠ This unit is being selected by another user. Try again in a moment.', 'warning'); return;
    }
  }
  let customers = [];
  try { customers = await API.get('/customers'); } catch(e) {}
  const custOpts = `<option value="">— Select Customer —</option>` +
    customers.filter(c=>c.status==='active').map(c=>
      `<option value="${c.id}">${esc(c.name)} (${esc(c.code)}) ${c.phone?'· '+c.phone:''}</option>`).join('');

  openModal(`Book Unit — ${unit.unit_no}`, `
    <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px;margin-bottom:14px">
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
        <div><div style="font-size:10px;color:var(--text3)">Unit</div><div style="font-weight:600">${esc(unit.unit_no)}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Floor</div><div style="font-weight:600">${esc(unit.floor_no||'—')}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Type</div><div style="font-weight:600">${esc(unit.unit_type)}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Size</div><div style="font-weight:600">${unit.size_sqft?unit.size_sqft.toLocaleString()+' sqft':'—'}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Rate / sqft</div><div style="font-weight:600">${unit.rate_per_sqft?'BDT '+unit.rate_per_sqft.toLocaleString():'—'}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Total Sale Price</div><div style="font-weight:700;color:#15803d;font-size:16px">${fmtMoney(unit.sale_price)}</div></div>
      </div>
    </div>
    <div class="form-grid">
      <div class="form-group" style="grid-column:1/-1">
        <label>Customer *</label>
        <select class="form-control" id="bk-customer">${custOpts}</select>
      </div>
      <div class="form-group">
        <label>Booking Amount (BDT) <span style="font-size:10px;color:var(--text3)">Initial token money</span></label>
        <input class="form-control" id="bk-amount" type="number" min="0" placeholder="e.g. 500000">
      </div>
      <div class="form-group">
        <label>Notes</label>
        <input class="form-control" id="bk-notes" placeholder="Optional notes">
      </div>
    </div>
    <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:10px;font-size:12px;color:#92400e;margin-top:4px">
      <i class="ti ti-clock"></i> <b>Booking Validity:</b> Payment must be deposited within the validity period (configurable in Company Settings). Expired bookings auto-release the unit.
    </div>
  `, `
    <button class="btn" onclick="cancelBookingModal(${projId},${unitId})">Cancel</button>
    <button class="btn btn-primary" onclick="submitBooking(${projId},${unitId})"><i class="ti ti-bookmark-filled"></i> Confirm Booking</button>
  `);
}

async function cancelBookingModal(projId, unitId) {
  // Release soft lock
  try { await API.post(`/projects/${projId}/units/${unitId}/unlock`); } catch(e) {}
  closeModal();
}

async function submitBooking(projId, unitId) {
  const customerId = document.getElementById('bk-customer').value;
  const amount = parseFloat(document.getElementById('bk-amount').value) || 0;
  const notes = document.getElementById('bk-notes').value.trim();
  if(!customerId) return showToast('Please select a customer', 'warning');
  try {
    const r = await API.post(`/projects/${projId}/units/${unitId}/book`, { customer_id:parseInt(customerId), booking_amount:amount, notes });
    showToast(`✅ Unit booked for ${r.customer_name} — expires ${fmtDate(r.expiry_date)}`, 'success');
    closeModal();
    // Refresh the view
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch(e) {
    showToast(e.message, 'danger');
    // Release lock on error
    try { await API.post(`/projects/${projId}/units/${unitId}/unlock`); } catch(_) {}
  }
}

// ── COLLECTION MODAL ───────────────────────────────────────────
async function openCollectionModal(projId, unitId) {
  // Find booking for this unit
  let booking = null;
  try {
    const bookings = await API.get(`/bookings?project_id=${projId}&status=pending`);
    booking = bookings.find(b=>b.unit_id==unitId) ||
              (await API.get(`/bookings?project_id=${projId}&status=confirmed`)).find(b=>b.unit_id==unitId);
  } catch(e) {}
  if(!booking) return showToast('No active booking found for this unit', 'warning');

  let ledgers = [];
  try { ledgers = await API.get('/ledgers'); } catch(e) {}
  const bankLedgers = ledgers.filter(l => l.status==='active' && ['Asset'].includes(l.coa_type||'Asset') &&
    (l.name.toLowerCase().includes('bank') || l.name.toLowerCase().includes('cash')));
  const ledgerOpts = `<option value="">— Select Bank / Cash Ledger —</option>` +
    ledgers.filter(l=>l.status==='active').map(l=>`<option value="${l.id}">${esc(l.code)} — ${esc(l.name)}</option>`).join('');

  const unit = (window._unitCache||{})[unitId];
  openModal(`Collect Payment — Unit ${unit?.unit_no||''}`, `
    <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:8px;padding:12px;margin-bottom:14px">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
        <div><div style="font-size:10px;color:var(--text3)">Customer</div><div style="font-weight:600">${esc(booking.customer_name)}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Unit</div><div style="font-weight:600">${esc(booking.unit_no)}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Sale Price</div><div style="font-weight:700;color:#15803d">${fmtMoney(booking.sale_price)}</div></div>
        <div><div style="font-size:10px;color:var(--text3)">Already Collected</div><div style="font-weight:600;color:#d97706">${fmtMoney(booking.booking_amount)}</div></div>
      </div>
    </div>
    <div class="form-grid">
      <div class="form-group">
        <label>Amount (BDT) *</label>
        <input class="form-control" id="col-amount" type="number" min="1" placeholder="Amount to collect">
      </div>
      <div class="form-group">
        <label>Payment Mode *</label>
        <select class="form-control" id="col-mode">
          <option value="cash">Cash</option>
          <option value="cheque">Cheque</option>
          <option value="bank_transfer">Bank Transfer</option>
          <option value="mobile_banking">Mobile Banking</option>
        </select>
      </div>
      <div class="form-group" style="grid-column:1/-1">
        <label>Bank / Cash Ledger * <span style="font-size:10px;color:var(--text3)">(Debit side of journal entry)</span></label>
        <select class="form-control" id="col-ledger">${ledgerOpts}</select>
      </div>
      <div class="form-group">
        <label>Reference No <span style="font-size:10px;color:var(--text3)">(Cheque no / Transfer ref)</span></label>
        <input class="form-control" id="col-ref" placeholder="Optional">
      </div>
      <div class="form-group">
        <label>Collection Date</label>
        <input class="form-control" id="col-date" type="date" value="${new Date().toISOString().split('T')[0]}">
      </div>
      <div class="form-group" style="grid-column:1/-1">
        <label>Narration <span style="font-size:10px;color:var(--text3)">(auto-filled if blank)</span></label>
        <input class="form-control" id="col-narration" placeholder="Leave blank for auto narration">
      </div>
    </div>
    <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:6px;padding:10px;font-size:12px;color:#1e40af;margin-top:4px">
      <i class="ti ti-info-circle"></i> <b>Auto Journal Entry will be created:</b><br>
      Dr: Selected Bank/Cash Ledger<br>
      Cr: Customer AR Sub-ledger (${esc(booking.customer_name)}) — tagged with Project & Revenue Center<br>
      → Submitted to Approval Queue automatically
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-success" onclick="submitCollection(${booking.id},${projId})"><i class="ti ti-receipt"></i> Create Receipt Voucher</button>
  `);
  window._activeBookingId = booking.id;
}

async function submitCollection(bookingId, projId) {
  const amount = parseFloat(document.getElementById('col-amount').value);
  const payment_mode = document.getElementById('col-mode').value;
  const bank_ledger_id = document.getElementById('col-ledger').value;
  const reference_no = document.getElementById('col-ref').value.trim();
  const collection_date = document.getElementById('col-date').value;
  const narration = document.getElementById('col-narration').value.trim();
  if(!amount || amount <= 0) return showToast('Amount is required', 'warning');
  if(!bank_ledger_id) return showToast('Please select a Bank/Cash ledger', 'warning');
  try {
    const r = await API.post(`/bookings/${bookingId}/collect`, { amount, payment_mode, bank_ledger_id:parseInt(bank_ledger_id), reference_no, collection_date, narration });
    showToast(`✅ Receipt Voucher ${r.voucher_no} created — ${r.voucher_status==='pending'?'Submitted to Approval Queue':'Saved as Draft'}`, 'success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch(e) { showToast(e.message, 'danger'); }
}

// ── ADD UNIT ON GRID CELL ──────────────────────────────────────
async function openAddUnitOnGrid(projId, planId, row, col) {
  const ccs = await API.get('/cost-centers').catch(()=>[]);
  const ccOpts = `<option value="">— No Revenue Center —</option>` +
    ccs.filter(c=>c.status==='active').map(c=>`<option value="${c.id}">${esc(c.code)} — ${esc(c.name)}</option>`).join('');
  const typeOpts = ['apartment','shop','office','parking','penthouse','duplex'].map(t =>
    `<option value="${t}">${t.charAt(0).toUpperCase()+t.slice(1)}</option>`).join('');

  openModal(`Add Unit — Grid (${row},${col})`, `
    <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:12px;color:#0369a1">
      <i class="ti ti-grid-dots"></i> Placing unit at grid position Row ${row}, Column ${col}
    </div>
    <div class="form-grid">
      <div class="form-group"><label>Unit No *</label>
        <input class="form-control" id="gu-no" placeholder="e.g. A-${row}${col}"></div>
      <div class="form-group"><label>Floor Label</label>
        <input class="form-control" id="gu-floor" placeholder="e.g. 5th Floor"></div>
      <div class="form-group"><label>Unit Type</label>
        <select class="form-control" id="gu-type">${typeOpts}</select></div>

      <!-- Pricing -->
      <div style="grid-column:1/-1;background:var(--bg);border-radius:8px;padding:12px;border:1px solid var(--border)">
        <div style="font-size:11px;font-weight:600;color:var(--text3);margin-bottom:10px;text-transform:uppercase;letter-spacing:.5px"><i class="ti ti-calculator"></i> Pricing</div>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;align-items:end">
          <div class="form-group" style="margin:0"><label>Size (sqft)</label>
            <input class="form-control" id="gu-size" type="number" min="0" step="0.01" placeholder="e.g. 1250" oninput="calcGridUnitPrice()"></div>
          <div class="form-group" style="margin:0"><label>Rate per sqft (BDT)</label>
            <input class="form-control" id="gu-rate" type="number" min="0" step="0.01" placeholder="e.g. 8500" oninput="calcGridUnitPrice()"></div>
          <div class="form-group" style="margin:0"><label>Total Sale Price (BDT)</label>
            <input class="form-control" id="gu-price" type="number" min="0" step="0.01" placeholder="Auto-calculated"></div>
        </div>
        <div id="gu-price-preview" style="margin-top:8px;font-size:12px;color:var(--text3)">Enter size and rate to auto-calculate</div>
      </div>

      <div class="form-group" style="grid-column:1/-1"><label>Revenue Center (Cost Center)</label>
        <select class="form-control" id="gu-cc">${ccOpts}</select></div>
    </div>
  `,`
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitGridUnit(${projId},${planId},${row},${col})">
      <i class="ti ti-plus"></i> Add Unit</button>
  `);
}

function calcGridUnitPrice() {
  const size = parseFloat(document.getElementById('gu-size')?.value) || 0;
  const rate = parseFloat(document.getElementById('gu-rate')?.value) || 0;
  const priceEl = document.getElementById('gu-price');
  const previewEl = document.getElementById('gu-price-preview');
  if (size > 0 && rate > 0) {
    const total = size * rate;
    priceEl.value = total.toFixed(2);
    if (previewEl) previewEl.innerHTML = `${size.toLocaleString()} sqft × BDT ${rate.toLocaleString()} = <b style="color:#15803d">BDT ${total.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}</b>`;
  } else {
    if (previewEl) previewEl.textContent = 'Enter size and rate to auto-calculate';
  }
}

async function submitGridUnit(projId, planId, row, col) {
  const payload = {
    unit_no: document.getElementById('gu-no').value.trim(),
    floor_no: document.getElementById('gu-floor').value.trim(),
    unit_type: document.getElementById('gu-type').value,
    size_sqft: parseFloat(document.getElementById('gu-size').value)||0,
    rate_per_sqft: parseFloat(document.getElementById('gu-rate').value)||0,
    sale_price: parseFloat(document.getElementById('gu-price').value)||0,
    cost_center_id: document.getElementById('gu-cc').value ? parseInt(document.getElementById('gu-cc').value) : null,
    grid_row: row, grid_col: col,
  };
  if(!payload.unit_no) return showToast('Unit No is required','warning');
  try {
    await API.post(`/projects/${projId}/floor-plans/${planId}/units`, payload);
    showToast('Unit added to grid','success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch(e) { showToast(e.message,'danger'); }
}

// ── FLOOR PLAN MANAGEMENT MODAL ────────────────────────────────
async function openFloorPlanModal(projId) {
  const plans = await API.get(`/projects/${projId}/floor-plans`).catch(()=>[]);
  const rows = plans.map(fp => `
    <tr>
      <td style="font-weight:600">${esc(fp.floor_label)}</td>
      <td class="num">${fp.grid_rows}×${fp.grid_cols}</td>
      <td class="num">${fp.total_units||0} units</td>
      <td class="num" style="color:#15803d">${fp.available_units||0} available</td>
      <td style="text-align:right">
        <button class="btn btn-sm" onclick="openFloorPlanEditModal(${projId},${fp.id})"><i class="ti ti-edit"></i></button>
        <button class="btn btn-sm btn-danger" onclick="deleteFloorPlan(${projId},${fp.id})"><i class="ti ti-trash"></i></button>
      </td>
    </tr>`).join('');

  openModal('Manage Floor Plans', `
    <div style="margin-bottom:14px">
      <table style="width:100%;border-collapse:collapse">
        <thead><tr style="background:var(--bg)"><th style="padding:8px;text-align:left">Floor/Block</th><th style="padding:8px;text-align:right">Grid</th><th style="padding:8px;text-align:right">Units</th><th style="padding:8px;text-align:right">Available</th><th></th></tr></thead>
        <tbody>${rows||`<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text3)">No floors yet</td></tr>`}</tbody>
      </table>
    </div>
    <div style="border-top:1px solid var(--border);padding-top:14px">
      <div style="font-weight:500;margin-bottom:10px;font-size:13px"><i class="ti ti-plus"></i> Add New Floor / Block</div>
      <div class="form-grid">
        <div class="form-group"><label>Floor Label *</label>
          <input class="form-control" id="nfp-label" placeholder="e.g. Ground Floor, Block A, Floor 5"></div>
        <div class="form-group"><label>Display Order</label>
          <input class="form-control" id="nfp-order" type="number" value="${plans.length}"></div>
        <div class="form-group"><label>Grid Rows</label>
          <input class="form-control" id="nfp-rows" type="number" min="1" max="30" value="8"></div>
        <div class="form-group"><label>Grid Columns</label>
          <input class="form-control" id="nfp-cols" type="number" min="1" max="20" value="10"></div>
        <div class="form-group" style="grid-column:1/-1">
          <label>Floor Plan Image <span style="font-size:10px;color:var(--text3)">(PNG/JPG — uploaded as grid background)</span></label>
          <input class="form-control" id="nfp-img" type="file" accept="image/*">
        </div>
      </div>
    </div>
  `,`
    <button class="btn" onclick="closeModal()">Done</button>
    <button class="btn btn-primary" onclick="submitNewFloorPlan(${projId})"><i class="ti ti-device-floppy"></i> Add Floor</button>
  `);
}

async function submitNewFloorPlan(projId) {
  const label = document.getElementById('nfp-label').value.trim();
  if(!label) return showToast('Floor label is required','warning');
  const imgFile = document.getElementById('nfp-img').files[0];
  let image_data = null;
  if(imgFile) {
    if(imgFile.size > 5*1024*1024) return showToast('Image must be under 5MB','warning');
    image_data = await new Promise(res => {
      const r = new FileReader(); r.onload=()=>res(r.result); r.readAsDataURL(imgFile);
    });
  }
  try {
    await API.post(`/projects/${projId}/floor-plans`, {
      floor_label: label,
      floor_order: parseInt(document.getElementById('nfp-order').value)||0,
      grid_rows: parseInt(document.getElementById('nfp-rows').value)||8,
      grid_cols: parseInt(document.getElementById('nfp-cols').value)||10,
      image_data,
    });
    showToast(`Floor "${label}" added`,'success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch(e) { showToast(e.message,'danger'); }
}

async function openFloorPlanEditModal(projId, planId) {
  const plan = (window._floorPlans||[]).find(f=>f.id==planId);
  if(!plan) return;
  openModal(`Edit Floor — ${plan.floor_label}`, `
    <div class="form-grid">
      <div class="form-group"><label>Floor Label *</label>
        <input class="form-control" id="efp-label" value="${esc(plan.floor_label)}"></div>
      <div class="form-group"><label>Display Order</label>
        <input class="form-control" id="efp-order" type="number" value="${plan.floor_order||0}"></div>
      <div class="form-group"><label>Grid Rows</label>
        <input class="form-control" id="efp-rows" type="number" min="1" max="30" value="${plan.grid_rows||8}"></div>
      <div class="form-group"><label>Grid Cols</label>
        <input class="form-control" id="efp-cols" type="number" min="1" max="20" value="${plan.grid_cols||10}"></div>
      <div class="form-group" style="grid-column:1/-1">
        <label>Replace Floor Plan Image <span style="font-size:10px;color:var(--text3)">(leave blank to keep existing)</span></label>
        ${plan.image_path ? `<img src="${plan.image_path.replace('/uploads/','/data-uploads/')}" style="width:100%;max-height:120px;object-fit:contain;margin-bottom:8px;border:1px solid var(--border);border-radius:6px">` : ''}
        <input class="form-control" id="efp-img" type="file" accept="image/*">
      </div>
    </div>
  `,`
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitEditFloorPlan(${projId},${planId})"><i class="ti ti-device-floppy"></i> Save</button>
  `);
}

async function submitEditFloorPlan(projId, planId) {
  const imgFile = document.getElementById('efp-img').files[0];
  let image_data = null;
  if(imgFile) {
    if(imgFile.size > 5*1024*1024) return showToast('Image must be under 5MB','warning');
    image_data = await new Promise(res => {
      const r = new FileReader(); r.onload=()=>res(r.result); r.readAsDataURL(imgFile);
    });
  }
  try {
    await API.put(`/projects/${projId}/floor-plans/${planId}`, {
      floor_label: document.getElementById('efp-label').value.trim(),
      floor_order: parseInt(document.getElementById('efp-order').value)||0,
      grid_rows: parseInt(document.getElementById('efp-rows').value)||8,
      grid_cols: parseInt(document.getElementById('efp-cols').value)||10,
      image_data,
    });
    showToast('Floor plan updated','success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch(e) { showToast(e.message,'danger'); }
}

async function deleteFloorPlan(projId, planId) {
  if(!confirm('Delete this floor plan? Units placed on it will remain but lose their floor assignment.')) return;
  try {
    await API.delete(`/projects/${projId}/floor-plans/${planId}`);
    showToast('Floor plan deleted','success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch(e) { showToast(e.message,'danger'); }
}

// ── UNITS LIST TABLE (fallback / list view) ────────────────────
function renderUnitsListTable(p, units) {
  const rows = units.map(u => {
    const us = UNIT_STATUS[u.status] || UNIT_STATUS.available;
    const isExpired = u.status==='booked' && u.booking_expiry && new Date(u.booking_expiry)<new Date();
    return `<tr ${isExpired?'style="background:#fff5f5"':''}>
      <td class="mono" style="font-weight:600">${esc(u.unit_no)}</td>
      <td>${esc(u.floor_no||'—')}</td>
      <td><span class="badge" style="font-size:10px;background:#f1f5f9;color:#374151">${esc(u.unit_type)}</span></td>
      <td class="num">${u.size_sqft?u.size_sqft.toLocaleString()+' sqft':'—'}</td>
      <td class="num">${u.rate_per_sqft?'৳'+u.rate_per_sqft.toLocaleString()+'/sqft':'—'}</td>
      <td class="num">${fmtMoney(u.sale_price)}</td>
      <td><span class="badge" style="background:${us.bg};color:${us.color}">${us.label}</span>${isExpired?'<span style="font-size:9px;color:#dc2626;display:block">EXPIRED</span>':''}</td>
      <td>${u.buyer_name?`<span style="font-size:12px">${esc(u.buyer_name)}</span>${u.buyer_phone?`<br><span style="font-size:10px;color:var(--text3)">${esc(u.buyer_phone)}</span>`:''}` :'<span style="color:var(--text3)">—</span>'}</td>
      <td>${u.booking_date?fmtDate(u.booking_date):'—'}</td>
      <td style="text-align:right;white-space:nowrap">
        ${u.status==='available'?`<button class="btn btn-sm btn-success" onclick="openBookingModal(${p.id},${u.id})" title="Book"><i class="ti ti-bookmark"></i></button>`:''}
        ${u.status==='booked'?`<button class="btn btn-sm" onclick="openCollectionModal(${p.id},${u.id})" title="Collect Payment"><i class="ti ti-cash"></i></button>`:''}
        <button class="btn btn-sm" onclick="openUnitModalById(${p.id},${u.id})"><i class="ti ti-edit"></i></button>
        <button class="btn btn-sm btn-danger" onclick="deleteUnit(${p.id},${u.id})"><i class="ti ti-trash"></i></button>
      </td>
    </tr>`;
  }).join('');
  return `<div class="card">
    <div class="table-container"><table>
      <thead><tr><th>Unit No</th><th>Floor</th><th>Type</th><th class="num">Size</th><th class="num">Rate/sqft</th><th class="num">Sale Price</th><th>Status</th><th>Buyer</th><th>Booking Date</th><th></th></tr></thead>
      <tbody>${rows||`<tr><td colspan="9" style="text-align:center;padding:24px;color:var(--text3)">No units yet. Click <b>Add Unit</b> or switch to Grid view to place units on a floor plan.</td></tr>`}</tbody>
    </table></div>
  </div>`;
}

// ── EXPIRED BOOKINGS PANEL (Super Admin) ───────────────────────
async function showExpiredBookings(projId) {
  const bookings = await API.get(`/bookings?project_id=${projId}&status=expired`).catch(()=>[]);
  const rows = bookings.map(b=>`
    <tr>
      <td style="font-weight:600">${esc(b.unit_no)}</td>
      <td>${esc(b.customer_name)}</td>
      <td>${fmtDate(b.expiry_date)}</td>
      <td>${fmtMoney(b.booking_amount)}</td>
      <td style="text-align:right">
        <button class="btn btn-sm btn-primary" onclick="unlockBooking(${b.id},${projId})"><i class="ti ti-lock-open"></i> Unlock</button>
      </td>
    </tr>`).join('');
  openModal('Expired Bookings', `
    <div style="font-size:12px;color:var(--text3);margin-bottom:12px">Super Admin only — unlock to reset validity period</div>
    <table style="width:100%;border-collapse:collapse">
      <thead><tr style="background:var(--bg)"><th style="padding:8px;text-align:left">Unit</th><th style="padding:8px;text-align:left">Customer</th><th style="padding:8px;text-align:left">Expired</th><th style="padding:8px;text-align:right">Amount</th><th></th></tr></thead>
      <tbody>${rows||`<tr><td colspan="5" style="text-align:center;padding:20px;color:var(--text3)">No expired bookings</td></tr>`}</tbody>
    </table>
  `,`<button class="btn" onclick="closeModal()">Close</button>`);
}

async function unlockBooking(bookingId, projId) {
  const notes = prompt('Unlock reason (optional):') || '';
  try {
    await API.post(`/bookings/${bookingId}/unlock`, { notes });
    showToast('Booking unlocked — validity period reset','success');
    closeModal();
    const proj = await API.get(`/projects/${projId}`);
    renderUnitsTab(proj);
  } catch(e) { showToast(e.message,'danger'); }
}

// ── end Phase 3 ────────────────────────────────────────────────

// Alias for app.js routing compatibility
async function renderProjects() { return renderProjectsList(); }
