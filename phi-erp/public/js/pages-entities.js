'use strict';
// ════════════════════════════════════════════════════════════
// ENTITY MANAGEMENT (Multi-Company / Legal Entities)
// ════════════════════════════════════════════════════════════

const ENTITY_TYPE = {
  subsidiary:  { label: 'Subsidiary',  color: '#2563eb', bg: '#eff6ff' },
  division:    { label: 'Division',    color: '#7c3aed', bg: '#f5f3ff' },
  branch:      { label: 'Branch',      color: '#0891b2', bg: '#ecfeff' },
  associate:   { label: 'Associate',   color: '#d97706', bg: '#fffbeb' },
};

async function renderEntityManagement() {
  const canEdit = CURRENT_USER && CURRENT_USER.role_level >= 90;
  const entities = await API.get('/entities');

  const rows = entities.map(e => {
    const t = ENTITY_TYPE[e.type] || ENTITY_TYPE.subsidiary;
    const active = e.status === 'active';
    return `<tr>
      <td class="mono" style="font-weight:600">${esc(e.code)}</td>
      <td style="font-weight:500">${esc(e.name)}</td>
      <td><span class="badge" style="background:${t.bg};color:${t.color}">${t.label}</span></td>
      <td>${esc(e.address || '—')}</td>
      <td>${esc(e.tin || '—')}</td>
      <td><span class="badge" style="background:${active?'#f0fdf4':'#fef2f2'};color:${active?'#15803d':'#dc2626'}">${active?'Active':'Inactive'}</span></td>
      <td style="text-align:right">
        ${canEdit ? `
          <button class="btn btn-sm" onclick="openEntityModal(${e.id})"><i class="ti ti-edit"></i> Edit</button>
          <button class="btn btn-sm ${active?'btn-danger':'btn-success'}" onclick="toggleEntityStatus(${e.id},'${active?'inactive':'active'}')">
            <i class="ti ti-${active?'ban':'check'}"></i> ${active?'Deactivate':'Activate'}</button>
        ` : ''}
      </td>
    </tr>`;
  }).join('');

  document.getElementById('page-content').innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-building-skyscraper"></i> Entity / Company Management</div>
        ${canEdit ? `<button class="btn btn-primary btn-sm" onclick="openEntityModal()"><i class="ti ti-plus"></i> New Entity</button>` : ''}
      </div>
      <div style="padding:12px 16px;background:#fffbeb;border-bottom:1px solid var(--border);font-size:12px;color:#92400e">
        <i class="ti ti-info-circle"></i> <b>Multi-Entity Accounting:</b> প্রতিটি ভাউচারে Entity নির্বাচন করুন।
        রিপোর্টে <b>Entity filter</b> ব্যবহার করে Company-wise বা Consolidated (All Entities) রিপোর্ট দেখুন।
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Code</th><th>Entity Name</th><th>Type</th><th>Address</th><th>TIN</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows || `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--text3)">No entities found.</td></tr>`}</tbody>
      </table></div>
    </div>`;
}

async function openEntityModal(id) {
  let e = null;
  if (id) {
    try { e = await API.get(`/entities/${id}`); } catch {}
  }
  const isEdit = !!e;
  const typeOpts = Object.entries(ENTITY_TYPE).map(([k, v]) =>
    `<option value="${k}" ${e?.type === k ? 'selected' : ''}>${v.label}</option>`).join('');

  openModal(isEdit ? `Edit Entity — ${e.code}` : 'New Entity / Company', `
    <div class="form-grid">
      <div class="form-group"><label>Entity Code *</label>
        <input class="form-control" id="en-code" value="${esc(e?.code||'')}" placeholder="e.g. ENT-002" ${isEdit?'disabled':''}></div>
      <div class="form-group"><label>Entity Type</label>
        <select class="form-control" id="en-type">${typeOpts}</select></div>
      <div class="form-group" style="grid-column:1/-1"><label>Entity / Company Name *</label>
        <input class="form-control" id="en-name" value="${esc(e?.name||'')}" placeholder="e.g. PHI Real Estate Ltd"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Address</label>
        <input class="form-control" id="en-address" value="${esc(e?.address||'')}" placeholder="Registered address"></div>
      <div class="form-group"><label>TIN No.</label>
        <input class="form-control" id="en-tin" value="${esc(e?.tin||'')}" placeholder="Tax Identification No."></div>
      <div class="form-group"><label>Trade License No.</label>
        <input class="form-control" id="en-trade" value="${esc(e?.trade_license||'')}" placeholder="Trade License No."></div>
    </div>
    <div style="font-size:11px;color:var(--text3);margin-top:8px">
      <i class="ti ti-info-circle"></i> IFRS/IAS Standard অনুযায়ী প্রতিটি Legal Entity-র আলাদা Financial Statement তৈরি হবে।
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="${isEdit ? `saveEntity(${id})` : 'createEntity()'}">
      <i class="ti ti-device-floppy"></i> ${isEdit ? 'Save Changes' : 'Create Entity'}</button>
  `);
}

async function createEntity() {
  const code = document.getElementById('en-code').value.trim();
  const name = document.getElementById('en-name').value.trim();
  const type = document.getElementById('en-type').value;
  const address = document.getElementById('en-address').value.trim();
  const tin = document.getElementById('en-tin').value.trim();
  const trade_license = document.getElementById('en-trade').value.trim();
  if (!code || !name) return showToast('Code and name are required', 'warning');
  try {
    await API.post('/entities', { code, name, type, address, tin, trade_license });
    showToast(`Entity "${name}" created`, 'success');
    closeModal();
    renderEntityManagement();
  } catch (e) { showToast(e.message, 'danger'); }
}

async function saveEntity(id) {
  const name = document.getElementById('en-name').value.trim();
  const type = document.getElementById('en-type').value;
  const address = document.getElementById('en-address').value.trim();
  const tin = document.getElementById('en-tin').value.trim();
  const trade_license = document.getElementById('en-trade').value.trim();
  if (!name) return showToast('Name is required', 'warning');
  try {
    await API.put(`/entities/${id}`, { name, type, address, tin, trade_license });
    // Update cache for voucher form
    window._entityCache = null;
    showToast('Entity updated', 'success');
    closeModal();
    renderEntityManagement();
  } catch (e) { showToast(e.message, 'danger'); }
}

async function toggleEntityStatus(id, status) {
  if (!confirm(`${status === 'inactive' ? 'Deactivate' : 'Activate'} this entity?`)) return;
  try {
    await API.put(`/entities/${id}`, { status });
    showToast(`Entity ${status === 'active' ? 'activated' : 'deactivated'}`, 'success');
    renderEntityManagement();
  } catch (e) { showToast(e.message, 'danger'); }
}
