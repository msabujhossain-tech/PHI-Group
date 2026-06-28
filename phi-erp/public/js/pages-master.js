'use strict';

// Module-level caches so onclick handlers can look up records by id
let _coaCache = [];
let _costCenterCache = [];

// ════════════════════════════════════════════════════════════
// CHART OF ACCOUNTS — 5-Level Hierarchy
// ════════════════════════════════════════════════════════════
// Level 1: Major Head    (e.g. 1000 Assets)
// Level 2: Sub Head      (e.g. 1100 Current Assets)
// Level 3: Group         (e.g. 1110 Cash & Bank)
// Level 4: Sub Group     (e.g. 1111 Cash in Hand)
// Level 5: Detail        (e.g. 1111-01 Petty Cash — HO) ← journal entries only

const COA_LEVEL_LABELS = ['', 'Major Head', 'Sub Head', 'Group', 'Sub Group', 'Detail Account'];
const COA_LEVEL_COLORS = ['','#1e40af','#0369a1','#0f766e','#6d28d9','#64748b'];
const COA_LEVEL_INDENT = [0, 0, 20, 38, 54, 70]; // px indent per level
const COA_TYPE_COLORS  = {
  Asset:     '#2563eb', Liability: '#dc2626',
  Equity:    '#7c3aed', Income:    '#15803d', Expense: '#d97706'
};

// Compute level of a node (1-5) by walking up the tree
function getCoaLevel(node, byId) {
  let level = 1, cur = node;
  while (cur.parent_id && byId[cur.parent_id]) {
    level++;
    cur = byId[cur.parent_id];
    if (level >= 5) break;
  }
  return Math.min(level, 5);
}

async function renderCOA() {
  const coa = await API.get('/coa');
  _coaCache = coa;
  const isSuperAdmin = CURRENT_USER.role_level >= 100;

  const byParent = {};
  const byId = {};
  coa.forEach(a => {
    byId[a.id] = a;
    const key = a.parent_id || 'root';
    (byParent[key] = byParent[key] || []).push(a);
  });

  // Compute level for each node
  coa.forEach(a => { a._level = getCoaLevel(a, byId); });

  function renderNode(node, depth) {
    const children = (byParent[node.id] || []).sort((a,b)=>a.code.localeCompare(b.code));
    const level = node._level;
    const isDetail = level === 5 || (!children.length && !node.is_group);
    const hasChildren = children.length > 0;
    const levelColor = COA_LEVEL_COLORS[level] || '#64748b';
    const typeColor  = COA_TYPE_COLORS[node.type] || '#64748b';
    const indentPx   = COA_LEVEL_INDENT[level] || (depth * 18);

    const levelBadge = `<span style="font-size:9px;padding:1px 6px;border-radius:10px;
      background:${levelColor}18;color:${levelColor};font-weight:600;white-space:nowrap">
      L${level} ${COA_LEVEL_LABELS[level]}</span>`;
    const typeBadge = `<span style="font-size:9px;padding:1px 6px;border-radius:10px;
      background:${typeColor}15;color:${typeColor};font-weight:500">${node.type}</span>`;
    const statusBadge = node.status !== 'active'
      ? `<span style="font-size:9px;padding:1px 6px;border-radius:10px;background:#fef2f2;color:#dc2626">${node.status}</span>` : '';

    const addChildBtn = isSuperAdmin && level < 5
      ? `<button class="btn btn-icon btn-sm" title="Add child account under this"
          onclick="event.stopPropagation();openNewCoaModal(${node.id})"
          style="opacity:0.5" onmouseenter="this.style.opacity=1" onmouseleave="this.style.opacity=.5">
          <i class="ti ti-plus" style="font-size:11px;color:${levelColor}"></i></button>` : '';
    const editBtn = isSuperAdmin
      ? `<button class="btn btn-icon btn-sm" title="Edit"
          onclick="event.stopPropagation();openEditCoaModal(${node.id})">
          <i class="ti ti-edit" style="font-size:11px;color:var(--text3)"></i></button>` : '';

    const rowBg = level === 1 ? 'background:var(--bg2)' :
                  level === 2 ? 'background:var(--bg)' : '';
    const fontWeight = level <= 2 ? '700' : level === 3 ? '600' : level === 4 ? '500' : '400';
    const fontSize   = level === 1 ? '13px' : level === 2 ? '12.5px' : '12px';
    const borderLeft = level >= 2 ? `border-left:2px solid ${levelColor}30` : '';

    let html = `
      <div class="coa-row" style="padding-left:${indentPx}px;display:flex;align-items:center;gap:6px;
        padding-top:5px;padding-bottom:5px;padding-right:8px;${rowBg};${borderLeft}">
        ${hasChildren
          ? `<i class="ti ti-chevron-right" style="font-size:10px;color:${levelColor};min-width:12px"></i>`
          : `<span style="min-width:12px;display:inline-block"></span>`}
        <span style="font-family:monospace;font-size:11px;color:${levelColor};min-width:70px;font-weight:600">${esc(node.code)}</span>
        <span style="flex:1;font-weight:${fontWeight};font-size:${fontSize};color:var(--text)">${esc(node.name)}</span>
        ${statusBadge}
        ${typeBadge}
        ${levelBadge}
        ${isDetail ? '<span style="font-size:9px;color:#94a3b8;padding:1px 5px;border-radius:8px;background:#f1f5f9">Journal ✓</span>' : ''}
        <div style="display:flex;gap:2px;opacity:0"
          class="coa-actions"
          onmouseenter="this.style.opacity=1" onmouseleave="this.style.opacity=0">
          ${addChildBtn}${editBtn}
        </div>
      </div>`;

    if (hasChildren) {
      html += `<div style="border-left:1px dashed ${levelColor}30;margin-left:${indentPx+6}px">
        ${children.map(c => renderNode(c, depth+1)).join('')}
      </div>`;
    }
    return html;
  }

  const roots = (byParent['root'] || []).sort((a,b)=>a.code.localeCompare(b.code));

  const levelLegend = [1,2,3,4,5].map(l =>
    `<span style="display:inline-flex;align-items:center;gap:4px;font-size:11px">
      <span style="width:10px;height:10px;border-radius:2px;background:${COA_LEVEL_COLORS[l]};display:inline-block"></span>
      L${l} ${COA_LEVEL_LABELS[l]}
    </span>`).join(' &nbsp;');

  document.getElementById('page-content').innerHTML = `
    <div style="background:#eff6ff;border:1px solid #bfdbfe;border-radius:8px;padding:10px 14px;margin-bottom:12px;font-size:12px;color:#1e40af;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
      <span><i class="ti ti-info-circle"></i> <b>5-Level COA Hierarchy</b> — Click <i class="ti ti-plus"></i> on any account to add a child level.</span>
      <span style="display:flex;gap:8px;flex-wrap:wrap">${levelLegend}</span>
    </div>
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-sitemap"></i> Chart of Accounts</div>
        <div style="display:flex;gap:6px">
          ${isSuperAdmin ? `<button class="btn btn-sm btn-primary" onclick="openNewCoaModal(null)"><i class="ti ti-plus"></i> New Account</button>` : ''}
        </div>
      </div>
      <div style="padding:0 0 8px 0">
        <div style="display:grid;grid-template-columns:70px 1fr auto auto auto auto auto;gap:0;padding:6px 8px 6px 12px;background:var(--bg2);font-size:10px;font-weight:600;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;border-bottom:1px solid var(--border)">
          <span>Code</span><span>Account Name</span><span>Type</span><span>Level</span><span></span><span></span><span></span>
        </div>
        ${roots.map(r => renderNode(r, 0)).join('') || '<div style="padding:24px;text-align:center;color:var(--text3)">No accounts yet.</div>'}
      </div>
    </div>`;

  // Add hover show for action buttons
  document.querySelectorAll('.coa-row').forEach(row => {
    row.addEventListener('mouseenter', () => {
      const actions = row.querySelector('.coa-actions');
      if (actions) actions.style.opacity = '1';
    });
    row.addEventListener('mouseleave', () => {
      const actions = row.querySelector('.coa-actions');
      if (actions) actions.style.opacity = '0';
    });
  });
}

function openEditCoaModal(id) {
  if (CURRENT_USER.role_level < 100) { showToast('Only Super Admin can edit COA accounts', 'danger'); return; }
  const node = _coaCache.find(c => c.id === id);
  if (!node) return showToast('Account not found — refresh', 'warning');
  const byId = {};
  _coaCache.forEach(c => { byId[c.id] = c; });
  const currentLevel = getCoaLevel(node, byId);

  // Parent dropdown — show ALL accounts except self and descendants
  const selfAndDesc = new Set();
  function markDesc(nid) {
    selfAndDesc.add(nid);
    _coaCache.filter(c => c.parent_id == nid).forEach(c => markDesc(c.id));
  }
  markDesc(node.id);

  const parentOpts = `<option value="">— None (Level 1 Major Head) —</option>` +
    _coaCache
      .filter(c => !selfAndDesc.has(c.id) && c.status === 'active')
      .sort((a,b) => a.code.localeCompare(b.code))
      .map(c => {
        const lvl = getCoaLevel(c, byId);
        return `<option value="${c.id}" ${c.id === node.parent_id ? 'selected' : ''}>
          L${lvl} · ${esc(c.code)} — ${esc(c.name)}</option>`;
      }).join('');

  openModal(`Edit COA — ${node.code} · L${currentLevel} ${COA_LEVEL_LABELS[currentLevel]}`, `
    <div style="background:#fffbeb;border:1px solid #f59e0b;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:12px;color:#92400e">
      <i class="ti ti-shield"></i> <b>Super Admin only.</b> Changing type affects existing journal entries.
    </div>
    <div class="form-grid">
      <div class="form-group"><label>Account Code *</label>
        <input class="form-control" id="ecoa-code" value="${esc(node.code)}"></div>
      <div class="form-group"><label>Account Name *</label>
        <input class="form-control" id="ecoa-name" value="${esc(node.name)}"></div>
      <div class="form-group"><label>Account Type</label>
        <select class="form-control" id="ecoa-type">
          ${['Asset','Liability','Equity','Income','Expense'].map(t=>`<option ${node.type===t?'selected':''}>${t}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Account Nature</label>
        <select class="form-control" id="ecoa-isgroup">
          <option value="0" ${!node.is_group?'selected':''}>Detail / Posting Account (L4–L5 — used in journal entries)</option>
          <option value="1" ${node.is_group?'selected':''}>Group / Heading (L1–L4 — parent only, no direct posting)</option>
        </select></div>
      <div class="form-group" style="grid-column:1/-1">
        <label>Parent Account
          <span style="font-size:10px;color:var(--text3)">— determines level automatically</span>
        </label>
        <select class="form-control" id="ecoa-parent">${parentOpts}</select></div>
      <div class="form-group" style="grid-column:1/-1"><label>Status</label>
        <select class="form-control" id="ecoa-status">
          <option value="active"   ${node.status==='active'  ?'selected':''}>Active</option>
          <option value="pending"  ${node.status==='pending' ?'selected':''}>Pending Approval</option>
          <option value="rejected" ${node.status==='rejected'?'selected':''}>Rejected</option>
        </select></div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitEditCoa(${node.id})"><i class="ti ti-check"></i> Save</button>
  `);
}

async function submitEditCoa(id) {
  const code      = document.getElementById('ecoa-code').value.trim();
  const name      = document.getElementById('ecoa-name').value.trim();
  const type      = document.getElementById('ecoa-type').value;
  const is_group  = document.getElementById('ecoa-isgroup').value === '1';
  const parent_id = document.getElementById('ecoa-parent').value || null;
  const status    = document.getElementById('ecoa-status').value;
  if (!code) return showToast('Account code is required', 'warning');
  if (!name) return showToast('Account name is required', 'warning');
  try {
    await API.put(`/coa/${id}`, { code, name, type, is_group, parent_id, status });
    closeModal();
    showToast(`Account ${code} updated`, 'success');
    renderCOA();
  } catch(e) { showToast(e.message, 'danger'); }
}

function openNewCoaModal(presetParentId) {
  if (CURRENT_USER.role_level < 100) { showToast('Only Super Admin can create COA accounts', 'danger'); return; }
  const byId = {};
  _coaCache.forEach(c => { byId[c.id] = c; });

  const parentOpts = `<option value="">— None (Level 1 Major Head) —</option>` +
    _coaCache
      .filter(c => c.status === 'active')
      .sort((a,b) => a.code.localeCompare(b.code))
      .map(c => {
        const lvl = getCoaLevel(c, byId);
        return `<option value="${c.id}" ${c.id == presetParentId ? 'selected' : ''}>
          L${lvl} · ${esc(c.code)} — ${esc(c.name)}</option>`;
      }).join('');

  // Determine suggested level from preset parent
  let suggestedLevel = 1;
  if (presetParentId && byId[presetParentId]) {
    suggestedLevel = Math.min(getCoaLevel(byId[presetParentId], byId) + 1, 5);
  }
  const isDetailSuggested = suggestedLevel >= 4;

  openModal('New COA Account', `
    <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:6px;padding:8px 12px;margin-bottom:12px;font-size:12px;color:#166534">
      <i class="ti ti-info-circle"></i>
      <b>5-Level Hierarchy:</b> L1 Major Head → L2 Sub Head → L3 Group → L4 Sub Group → L5 Detail Account<br>
      ${presetParentId && byId[presetParentId]
        ? `Adding child under: <b>${byId[presetParentId].code} — ${byId[presetParentId].name}</b> → will be <b>Level ${suggestedLevel}</b>`
        : 'Select a parent to place this account in the hierarchy.'}
    </div>
    <div class="form-grid">
      <div class="form-group"><label>Account Code *</label>
        <input class="form-control" id="coa-code" placeholder="${suggestedLevel===1?'e.g. 1000':suggestedLevel===2?'e.g. 1100':suggestedLevel===3?'e.g. 1110':suggestedLevel===4?'e.g. 1111':'e.g. 1111-01'}">
        <div style="font-size:10px;color:var(--text3);margin-top:2px">1xxx=Asset · 2xxx=Liability · 3xxx=Equity · 4xxx=Income · 5xxx=Expense</div>
      </div>
      <div class="form-group"><label>Account Name *</label>
        <input class="form-control" id="coa-name" placeholder="e.g. Petty Cash — Head Office"></div>
      <div class="form-group"><label>Account Type *</label>
        <select class="form-control" id="coa-type">
          ${['Asset','Liability','Equity','Income','Expense'].map(t=>`<option>${t}</option>`).join('')}
        </select></div>
      <div class="form-group"><label>Account Nature</label>
        <select class="form-control" id="coa-isgroup">
          <option value="0" ${isDetailSuggested?'selected':''}>Detail / Posting Account (L4–L5)</option>
          <option value="1" ${!isDetailSuggested?'selected':''}>Group / Heading (L1–L4)</option>
        </select></div>
      <div class="form-group" style="grid-column:1/-1">
        <label>Parent Account
          <span style="font-size:10px;color:var(--text3)">— level is auto-determined from parent</span>
        </label>
        <select class="form-control" id="coa-parent" onchange="updateCoaLevelHint(this)">${parentOpts}</select>
        <div id="coa-level-hint" style="font-size:11px;color:#0369a1;margin-top:4px;padding:4px 8px;background:#f0f9ff;border-radius:4px;display:${presetParentId?'block':'none'}">
          ${presetParentId ? `This account will be <b>Level ${suggestedLevel} — ${COA_LEVEL_LABELS[suggestedLevel]}</b>` : ''}
        </div>
      </div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitNewCoa()"><i class="ti ti-plus"></i> Create Account</button>
  `);
}

function updateCoaLevelHint(sel) {
  const byId = {};
  _coaCache.forEach(c => { byId[c.id] = c; });
  const hint = document.getElementById('coa-level-hint');
  if (!hint) return;
  if (!sel.value) { hint.style.display = 'none'; return; }
  const parent = byId[parseInt(sel.value)];
  if (!parent) return;
  const parentLevel = getCoaLevel(parent, byId);
  const newLevel = Math.min(parentLevel + 1, 5);
  hint.style.display = 'block';
  hint.innerHTML = `This account will be <b>Level ${newLevel} — ${COA_LEVEL_LABELS[newLevel]}</b>
    <span style="color:#64748b"> (parent is L${parentLevel} ${COA_LEVEL_LABELS[parentLevel]})</span>`;
  // Auto-suggest nature
  const groupSel = document.getElementById('coa-isgroup');
  if (groupSel) groupSel.value = newLevel >= 4 ? '0' : '1';
}

async function submitNewCoa() {
  const code      = document.getElementById('coa-code').value.trim();
  const name      = document.getElementById('coa-name').value.trim();
  const type      = document.getElementById('coa-type').value;
  const is_group  = document.getElementById('coa-isgroup').value === '1';
  const parent_id = document.getElementById('coa-parent')?.value || null;
  if (!code) return showToast('Account code is required', 'warning');
  if (!name) return showToast('Account name is required', 'warning');
  // Validate max 5 levels
  if (parent_id) {
    const byId = {};
    _coaCache.forEach(c => { byId[c.id] = c; });
    const parent = byId[parseInt(parent_id)];
    if (parent && getCoaLevel(parent, byId) >= 5)
      return showToast('Maximum 5 levels allowed — cannot add child under a Level 5 account', 'warning');
  }
  try {
    await API.post('/coa', { code, name, type, is_group, parent_id });
    closeModal();
    showToast(`Account ${code} created successfully`, 'success');
    renderCOA();
  } catch(e) { showToast(e.message, 'danger'); }
}

// ════════════════════════════════════════════════════════════
// COST CENTERS
// ════════════════════════════════════════════════════════════
// ── LEVEL COLORS & INDENT ──
const CC_LEVEL_COLORS = ['#2563eb','#7c3aed','#0891b2'];

function buildCcTree(ccs) {
  // Build a sorted tree: level 1 first, then children under parents
  const byId = {};
  ccs.forEach(c => { byId[c.id] = { ...c, children: [] }; });
  const roots = [];
  ccs.forEach(c => {
    if (c.parent_id && byId[c.parent_id]) byId[c.parent_id].children.push(byId[c.id]);
    else roots.push(byId[c.id]);
  });
  // Flatten in tree order
  const result = [];
  function walk(node, depth) {
    result.push({ ...node, depth });
    node.children.sort((a,b) => a.code.localeCompare(b.code)).forEach(ch => walk(ch, depth+1));
  }
  roots.sort((a,b) => a.code.localeCompare(b.code)).forEach(r => walk(r, 0));
  return result;
}

async function renderCostCenters() {
  const ccs = await API.get('/cost-centers');
  _costCenterCache = ccs;
  const canEdit = CURRENT_USER.role_level >= 90;
  const tree = buildCcTree(ccs);

  const rows = tree.map(c => {
    const color = CC_LEVEL_COLORS[Math.min(c.depth, 2)];
    const indent = c.depth * 22;
    const levelLabel = ['Division','Project','Phase'][Math.min(c.depth,2)];
    const hasChildren = ccs.some(x => x.parent_id === c.id);
    const connectorHtml = c.depth > 0
      ? `<span style="color:#cbd5e1;margin-right:2px">${'│  '.repeat(c.depth-1)}└─ </span>`
      : '';
    return `<tr style="background:${c.depth===0?'var(--bg)':'var(--card)'}">
      <td>
        <div style="display:flex;align-items:center;padding-left:${indent}px">
          ${connectorHtml}
          <span style="display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:4px;background:${color}18;color:${color};font-size:10px;margin-right:6px;font-weight:700">${c.depth+1}</span>
          <span class="mono" style="font-weight:${c.depth===0?700:500};color:${color}">${esc(c.code)}</span>
        </div>
      </td>
      <td>
        <span style="font-weight:${c.depth===0?600:400}">${esc(c.name)}</span>
        ${hasChildren ? `<span style="font-size:10px;color:var(--text3);margin-left:6px">(${ccs.filter(x=>x.parent_id===c.id).length} sub)</span>` : ''}
      </td>
      <td><span class="badge" style="background:${color}12;color:${color};font-size:10px">${levelLabel}</span>
        ${c.parent_name ? `<span style="font-size:10px;color:var(--text3);margin-left:4px">↑ ${esc(c.parent_code)}</span>` : ''}</td>
      <td class="num mono">${fmtMoney(c.budget)}</td>
      <td>${masterStatusBadge(c.status)}</td>
      <td style="text-align:right">
        ${canEdit ? `
          <button class="btn btn-sm" onclick="openEditCostCenterModal(${c.id})" title="Edit"><i class="ti ti-edit"></i></button>
          <button class="btn btn-sm" onclick="openNewCostCenterModal(${c.id})" title="Add Child CC"><i class="ti ti-sitemap"></i></button>
        ` : ''}
      </td>
    </tr>`;
  }).join('');

  document.getElementById('page-content').innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-sitemap"></i> Cost Centers <span style="font-size:12px;color:var(--text3);font-weight:400">(3-Level Hierarchy)</span></div>
        <button class="btn btn-sm btn-primary" onclick="openNewCostCenterModal()"><i class="ti ti-plus"></i> New Cost Center</button>
      </div>
      <div style="padding:8px 16px;background:#fffbeb;border-bottom:1px solid var(--border);font-size:12px;color:#92400e">
        <i class="ti ti-sitemap"></i>
        <b>Level 1</b> Division &nbsp;→&nbsp; <b>Level 2</b> Project &nbsp;→&nbsp; <b>Level 3</b> Phase.
        Report-এ Parent CC সিলেক্ট করলে সব Child CC-এর consolidated data দেখাবে।
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Code</th><th>Name</th><th>Level / Parent</th><th class="num">Budget (BDT)</th><th>Status</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--text3)">No cost centers</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

function openEditCostCenterModal(id) {
  const d = _costCenterCache.find(c => c.id === id);
  if (!d) { showToast('Cost center not found — please refresh', 'warning'); return; }
  // Parent options (exclude self and descendants)
  const parentOpts = `<option value="">— No Parent (Level 1 Division) —</option>` +
    _costCenterCache.filter(c => c.id !== id && c.parent_id !== id)
      .map(c => `<option value="${c.id}" ${d.parent_id==c.id?'selected':''}>${'— '.repeat(c.level-1)}${esc(c.code)} — ${esc(c.name)}</option>`).join('');

  openModal(`Edit Cost Center — ${d.code}`, `
    <div class="form-grid">
      <div class="form-group"><label>Code</label><input class="form-control" value="${esc(d.code)}" disabled></div>
      <div class="form-group"><label>Name</label><input class="form-control" id="ecc-name" value="${esc(d.name)}"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Parent Cost Center (Level)</label>
        <select class="form-control" id="ecc-parent">${parentOpts}</select></div>
      <div class="form-group"><label>Budget (BDT)</label><input class="form-control" id="ecc-budget" type="number" value="${d.budget}"></div>
      <div class="form-group"><label>Status</label>
        <select class="form-control" id="ecc-status">
          <option value="active" ${d.status==='active'?'selected':''}>Active</option>
          <option value="inactive" ${d.status==='inactive'?'selected':''}>Inactive</option>
          <option value="pending" ${d.status==='pending'?'selected':''}>Pending</option>
        </select>
      </div>
    </div>
  `, `<button class="btn" onclick="closeModal()">Cancel</button>
      <button class="btn btn-primary" onclick="submitEditCostCenter(${d.id})"><i class="ti ti-device-floppy"></i> Save</button>`);
}

async function submitEditCostCenter(id) {
  const parentVal = document.getElementById('ecc-parent').value;
  try {
    await API.put(`/cost-centers/${id}`, {
      name: document.getElementById('ecc-name').value.trim(),
      budget: Number(document.getElementById('ecc-budget').value) || 0,
      status: document.getElementById('ecc-status').value,
      parent_id: parentVal ? Number(parentVal) : null,
    });
    closeModal(); showToast('Cost center updated', 'success'); renderCostCenters();
  } catch (e) { showToast(e.message, 'danger'); }
}

function openNewCostCenterModal(parentId) {
  const parentOpts = `<option value="">— No Parent (Level 1 Division) —</option>` +
    _costCenterCache.map(c => `<option value="${c.id}" ${parentId==c.id?'selected':''}>${'— '.repeat((c.level||1)-1)}${esc(c.code)} — ${esc(c.name)}</option>`).join('');

  openModal('New Cost Center', `
    <div class="form-grid">
      <div class="form-group"><label>Code *</label><input class="form-control" id="cc-code" placeholder="e.g. CC-008"></div>
      <div class="form-group"><label>Name *</label><input class="form-control" id="cc-name" placeholder="Cost center name"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Parent Cost Center <span style="font-size:11px;color:var(--text3)">(Level 1=Division, Level 2=Project, Level 3=Phase)</span></label>
        <select class="form-control" id="cc-parent">${parentOpts}</select></div>
      <div class="form-group" style="grid-column:1/-1"><label>Budget (BDT)</label><input class="form-control" id="cc-budget" type="number" value="0"></div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitNewCostCenter()"><i class="ti ti-check"></i> Save</button>
  `);
}

async function submitNewCostCenter() {
  const code = document.getElementById('cc-code').value.trim();
  const name = document.getElementById('cc-name').value.trim();
  const budget = Number(document.getElementById('cc-budget').value) || 0;
  const parent_id = document.getElementById('cc-parent').value ? Number(document.getElementById('cc-parent').value) : null;
  if (!code || !name) return showToast('Code and name are required', 'warning');
  try {
    await API.post('/cost-centers', { code, name, budget, parent_id });
    closeModal();
    showToast('Cost center created', 'success');
    renderCostCenters();
  } catch (e) { showToast(e.message, 'danger'); }
}

// ════════════════════════════════════════════════════════════
// LEDGERS
// ════════════════════════════════════════════════════════════
let _ledgerCache = [];

async function renderLedgers() {
  const ledgers = await API.get('/ledgers');
  _ledgerCache = ledgers;
  const canEdit = CURRENT_USER.role_level >= 90;
  const rows = ledgers.map(l => {
    let partyHtml = '—';
    if (l.party_type === 'customer') partyHtml = `<span class="badge" style="background:#eff6ff;color:#1e40af">Customer</span> ${esc(l.party_name || '')}`;
    else if (l.party_type === 'supplier') partyHtml = `<span class="badge" style="background:#faf5ff;color:#7c3aed">Supplier</span> ${esc(l.party_name || '')}`;
    const active = l.status === 'active';
    return `
    <tr style="opacity:${active?1:0.55}">
      <td class="mono" style="font-weight:600">${esc(l.code)}</td>
      <td>${esc(l.name)}${!active?` <span class="badge" style="background:#fef2f2;color:#dc2626;font-size:10px">Inactive</span>`:''}</td>
      <td class="mono" style="color:var(--text3);font-size:11px">${esc(l.coa_code || '')} ${esc(l.coa_name || '')}</td>
      <td>${partyHtml}</td>
      <td class="num mono">${fmtMoney(l.opening_balance)}</td>
      <td><span class="badge" style="background:${l.balance_type==='Dr'?'#eff6ff':'#fef3f2'};color:${l.balance_type==='Dr'?'#1e40af':'#b91c1c'}">${esc(l.balance_type)}</span></td>
      <td style="text-align:right">
        ${canEdit ? `<button class="btn btn-sm" onclick="openEditLedgerModal(${l.id})"><i class="ti ti-edit"></i> Edit</button>` : ''}
      </td>
    </tr>`;
  }).join('');

  document.getElementById('page-content').innerHTML = `
    <div class="alert alert-info" style="margin-bottom:14px">
      <i class="ti ti-info-circle"></i>
      <div>Sub-ledgers for customers (AR) and suppliers (AP) are created automatically. You can edit ledger name, COA link, opening balance, and status here.</div>
    </div>
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-address-book"></i> Ledgers</div>
        <button class="btn btn-sm btn-primary" onclick="openNewLedgerModal()"><i class="ti ti-plus"></i> New Ledger</button>
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Code</th><th>Name</th><th>Linked COA</th><th>Sub-ledger / Party</th><th class="num">Opening Balance</th><th>Type</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="7" style="text-align:center;color:var(--text3)">No ledgers</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

async function openEditLedgerModal(id) {
  const l = _ledgerCache.find(x => x.id === id);
  if (!l) return showToast('Ledger not found — please refresh', 'warning');
  const coa = await API.get('/coa');
  const coaOptions = `<option value="">— none —</option>` +
    coa.filter(c => !c.is_group).map(c =>
      `<option value="${c.id}" ${l.coa_id==c.id?'selected':''}>${esc(c.code)} — ${esc(c.name)}</option>`
    ).join('');

  openModal(`Edit Ledger — ${l.code}`, `
    <div class="form-grid">
      <div class="form-group"><label>Code</label>
        <input class="form-control" value="${esc(l.code)}" disabled title="Code cannot be changed to preserve audit trail"></div>
      <div class="form-group"><label>Status</label>
        <select class="form-control" id="el-status">
          <option value="active" ${l.status==='active'?'selected':''}>Active</option>
          <option value="inactive" ${l.status==='inactive'?'selected':''}>Inactive</option>
        </select>
      </div>
      <div class="form-group" style="grid-column:1/-1"><label>Ledger Name *</label>
        <input class="form-control" id="el-name" value="${esc(l.name)}"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Linked Account (COA)</label>
        <select class="form-control" id="el-coa">${coaOptions}</select></div>
      <div class="form-group"><label>Opening Balance (BDT)</label>
        <input class="form-control" id="el-opening" type="number" value="${l.opening_balance}">
        ${l.status==='active'?'<div style="font-size:10px;color:var(--text3);margin-top:3px">⚠ Changing opening balance on an active ledger with existing transactions will affect reports.</div>':''}</div>
      <div class="form-group"><label>Balance Type</label>
        <select class="form-control" id="el-baltype">
          <option value="Dr" ${l.balance_type==='Dr'?'selected':''}>Dr (Debit)</option>
          <option value="Cr" ${l.balance_type==='Cr'?'selected':''}>Cr (Credit)</option>
        </select>
      </div>
      ${l.party_type && l.party_type !== 'none' ? `
      <div class="form-group" style="grid-column:1/-1">
        <label>Sub-ledger Party</label>
        <div class="form-control" style="background:var(--bg);color:var(--text3)">
          <span class="badge" style="background:#eff6ff;color:#1e40af">${l.party_type}</span>
          ${esc(l.party_name||'')} — <i>Party cannot be changed after creation</i>
        </div>
      </div>` : ''}
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitEditLedger(${id})"><i class="ti ti-device-floppy"></i> Save Changes</button>
  `);
}

async function submitEditLedger(id) {
  const name = document.getElementById('el-name').value.trim();
  if (!name) return showToast('Ledger name is required', 'warning');
  const payload = {
    name,
    coa_id: document.getElementById('el-coa').value ? Number(document.getElementById('el-coa').value) : null,
    opening_balance: Number(document.getElementById('el-opening').value) || 0,
    balance_type: document.getElementById('el-baltype').value,
    status: document.getElementById('el-status').value,
  };
  try {
    await API.put(`/ledgers/${id}`, payload);
    showToast('Ledger updated successfully', 'success');
    closeModal();
    renderLedgers();
  } catch (e) { showToast(e.message, 'danger'); }
}

async function openNewLedgerModal() {
  const [coa, customers, suppliers] = await Promise.all([API.get('/coa'), API.get('/customers'), API.get('/suppliers')]);
  const coaOptions = coa.filter(c => !c.is_group).map(c => `<option value="${c.id}">${esc(c.code)} — ${esc(c.name)}</option>`).join('');
  const custOptions = customers.map(c => `<option value="${c.id}">${esc(c.code)} — ${esc(c.name)}</option>`).join('');
  const suppOptions = suppliers.map(s => `<option value="${s.id}">${esc(s.code)} — ${esc(s.name)}</option>`).join('');

  openModal('New Ledger', `
    <div class="form-grid">
      <div class="form-group"><label>Code</label><input class="form-control" id="lg-code" placeholder="e.g. LG-5006"></div>
      <div class="form-group"><label>Name</label><input class="form-control" id="lg-name" placeholder="Ledger name"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Linked Account (COA)</label>
        <select class="form-control" id="lg-coa"><option value="">— none —</option>${coaOptions}</select>
      </div>
      <div class="form-group"><label>Opening Balance</label><input class="form-control" id="lg-opening" type="number" value="0"></div>
      <div class="form-group"><label>Balance Type</label>
        <select class="form-control" id="lg-baltype"><option>Dr</option><option>Cr</option></select>
      </div>
      <div class="form-group" style="grid-column:1/-1"><label>Sub-ledger for (optional)</label>
        <select class="form-control" id="lg-partytype" onchange="onLedgerPartyTypeChange()">
          <option value="none">— General ledger (no party) —</option>
          <option value="customer">A Customer (Accounts Receivable)</option>
          <option value="supplier">A Supplier (Accounts Payable)</option>
        </select>
      </div>
      <div class="form-group hidden" id="lg-party-customer-wrap" style="grid-column:1/-1"><label>Customer</label>
        <select class="form-control" id="lg-party-customer"><option value="">— select customer —</option>${custOptions}</select>
      </div>
      <div class="form-group hidden" id="lg-party-supplier-wrap" style="grid-column:1/-1"><label>Supplier</label>
        <select class="form-control" id="lg-party-supplier"><option value="">— select supplier —</option>${suppOptions}</select>
      </div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitNewLedger()"><i class="ti ti-check"></i> Save</button>
  `);
}

function onLedgerPartyTypeChange() {
  const val = document.getElementById('lg-partytype').value;
  document.getElementById('lg-party-customer-wrap').classList.toggle('hidden', val !== 'customer');
  document.getElementById('lg-party-supplier-wrap').classList.toggle('hidden', val !== 'supplier');
}

async function submitNewLedger() {
  const code = document.getElementById('lg-code').value.trim();
  const name = document.getElementById('lg-name').value.trim();
  const coa_id = document.getElementById('lg-coa').value || null;
  const opening_balance = Number(document.getElementById('lg-opening').value) || 0;
  const balance_type = document.getElementById('lg-baltype').value;
  const party_type = document.getElementById('lg-partytype').value;
  let party_id = null;
  if (party_type === 'customer') party_id = document.getElementById('lg-party-customer').value || null;
  if (party_type === 'supplier') party_id = document.getElementById('lg-party-supplier').value || null;
  if (!code || !name) return showToast('Code and name are required', 'warning');
  if (party_type !== 'none' && !party_id) return showToast('Select the customer/supplier for this sub-ledger', 'warning');
  try {
    await API.post('/ledgers', { code, name, coa_id, opening_balance, balance_type, party_type, party_id });
    closeModal();
    showToast('Ledger created', 'success');
    renderLedgers();
  } catch (e) { showToast(e.message, 'danger'); }
}

function masterStatusBadge(status) {
  const map = {
    active:   { bg: '#f0fdf4', color: '#15803d', label: 'Active' },
    pending:  { bg: '#fffbeb', color: '#92400e', label: 'Pending Approval' },
    rejected: { bg: '#fef2f2', color: '#991b1b', label: 'Rejected' },
  };
  const m = map[status] || map.active;
  return `<span class="badge" style="background:${m.bg};color:${m.color}">${m.label}</span>`;
}

// ════════════════════════════════════════════════════════════
// CUSTOMERS
// ════════════════════════════════════════════════════════════
async function renderCustomers() {
  const customers = await API.get('/customers');
  const rows = customers.map(c => `
    <tr>
      <td class="mono">${esc(c.code)}</td>
      <td>${esc(c.name)}</td>
      <td>${esc(c.phone || '—')}</td>
      <td>${esc(c.email || '—')}</td>
      <td class="mono" style="text-align:right">${fmtMoney(c.credit_limit)}</td>
      <td>${masterStatusBadge(c.status)}</td>
    </tr>`).join('');

  const pendingCount = customers.filter(c => c.status === 'pending').length;
  document.getElementById('page-content').innerHTML = `
    ${pendingCount ? `<div class="alert alert-warning"><i class="ti ti-clock"></i> <b>${pendingCount}</b> customer(s) are pending approval — they cannot be used in vouchers yet. Go to <a href="#" onclick="navigate('approvals');return false">Approval Queue</a> to approve.</div>` : ''}
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-users"></i> Customers</div>
        <button class="btn btn-sm btn-primary" onclick="openNewCustomerModal()"><i class="ti ti-plus"></i> New Customer</button>
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Code</th><th>Name</th><th>Phone</th><th>Email</th><th style="text-align:right">Credit Limit</th><th>Status</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" style="text-align:center;color:var(--text3)">No customers</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

function openNewCustomerModal() {
  openModal('New Customer', `
    <div class="form-grid">
      <div class="form-group"><label>Code</label><input class="form-control" id="cu-code" placeholder="e.g. CUST-0004"></div>
      <div class="form-group"><label>Name</label><input class="form-control" id="cu-name"></div>
      <div class="form-group"><label>Phone</label><input class="form-control" id="cu-phone"></div>
      <div class="form-group"><label>Email</label><input class="form-control" id="cu-email" type="email"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Address</label><input class="form-control" id="cu-address"></div>
      <div class="form-group"><label>Credit Limit</label><input class="form-control" id="cu-credit" type="number" value="0"></div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitNewCustomer()"><i class="ti ti-check"></i> Save</button>
  `);
}

async function submitNewCustomer() {
  const code = document.getElementById('cu-code').value.trim();
  const name = document.getElementById('cu-name').value.trim();
  if (!code || !name) return showToast('Code and name are required', 'warning');
  try {
    await API.post('/customers', {
      code, name,
      phone: document.getElementById('cu-phone').value.trim(),
      email: document.getElementById('cu-email').value.trim(),
      address: document.getElementById('cu-address').value.trim(),
      credit_limit: Number(document.getElementById('cu-credit').value) || 0,
    });
    closeModal();
    showToast('Customer created', 'success');
    renderCustomers();
  } catch (e) { showToast(e.message, 'danger'); }
}

// ════════════════════════════════════════════════════════════
// SUPPLIERS
// ════════════════════════════════════════════════════════════
async function renderSuppliers() {
  const suppliers = await API.get('/suppliers');
  const rows = suppliers.map(s => `
    <tr>
      <td class="mono">${esc(s.code)}</td>
      <td>${esc(s.name)}</td>
      <td>${esc(s.phone || '—')}</td>
      <td class="mono">${esc(s.tin || '—')}</td>
      <td>${masterStatusBadge(s.status)}</td>
    </tr>`).join('');

  const pendingCount = suppliers.filter(s => s.status === 'pending').length;
  document.getElementById('page-content').innerHTML = `
    ${pendingCount ? `<div class="alert alert-warning"><i class="ti ti-clock"></i> <b>${pendingCount}</b> supplier(s) pending approval — go to <a href="#" onclick="navigate('approvals');return false">Approval Queue</a> to approve.</div>` : ''}
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-truck"></i> Suppliers</div>
        <button class="btn btn-sm btn-primary" onclick="openNewSupplierModal()"><i class="ti ti-plus"></i> New Supplier</button>
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Code</th><th>Name</th><th>Phone</th><th>TIN</th><th>Status</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" style="text-align:center;color:var(--text3)">No suppliers</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

function openNewSupplierModal() {
  openModal('New Supplier', `
    <div class="form-grid">
      <div class="form-group"><label>Code</label><input class="form-control" id="sp-code" placeholder="e.g. SUPP-0004"></div>
      <div class="form-group"><label>Name</label><input class="form-control" id="sp-name"></div>
      <div class="form-group"><label>Phone</label><input class="form-control" id="sp-phone"></div>
      <div class="form-group"><label>TIN</label><input class="form-control" id="sp-tin"></div>
      <div class="form-group" style="grid-column:1/-1"><label>Address</label><input class="form-control" id="sp-address"></div>
    </div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitNewSupplier()"><i class="ti ti-check"></i> Save</button>
  `);
}

async function submitNewSupplier() {
  const code = document.getElementById('sp-code').value.trim();
  const name = document.getElementById('sp-name').value.trim();
  if (!code || !name) return showToast('Code and name are required', 'warning');
  try {
    await API.post('/suppliers', {
      code, name,
      phone: document.getElementById('sp-phone').value.trim(),
      tin: document.getElementById('sp-tin').value.trim(),
      address: document.getElementById('sp-address').value.trim(),
    });
    closeModal();
    showToast('Supplier created', 'success');
    renderSuppliers();
  } catch (e) { showToast(e.message, 'danger'); }
}

// Projects handled in pages-projects.js
async function renderProjects() {
  if (typeof renderProjectsList === 'function') return renderProjectsList();
}

// ════════════════════════════════════════════════════════════
// PROJECTS_STUB_END
// ════════════════════════════════════════════════════════════
async function renderProjects_OLD() {
  const projects = await API.get('/projects');
  const statusColors = { ongoing: 'var(--accent)', construction: 'var(--warning)', design: 'var(--purple)', handover: 'var(--success)' };

  const cards = projects.map(p => `
    <div class="project-card">
      <div style="padding:14px 16px;border-bottom:1px solid var(--border)">
        <div style="font-weight:500;font-size:13px">${esc(p.name)}</div>
        <div style="font-size:11px;color:var(--text3);margin-top:2px">${esc(p.code)} · ${esc(p.location || '')}</div>
      </div>
      <div style="padding:14px 16px">
        <div class="project-stat-grid">
          <div class="project-stat"><div class="project-stat-val">${fmtMoney(p.budget)}</div><div class="project-stat-lbl">Budget (BDT)</div></div>
          <div class="project-stat"><div class="project-stat-val">${p.total_units}</div><div class="project-stat-lbl">Total Units</div></div>
        </div>
        <span class="badge" style="background:${(statusColors[p.status]||'var(--text3)')}15;color:${statusColors[p.status]||'var(--text3)'}">${esc(p.status)}</span>
      </div>
    </div>`).join('');

  document.getElementById('page-content').innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px">
      ${cards || '<div style="color:var(--text3)">No projects yet.</div>'}
    </div>`;
}

// ════════════════════════════════════════════════════════════
// AUDIT LOG
// ════════════════════════════════════════════════════════════
async function renderAuditLog() {
  const logs = await API.get('/audit');
  const actionColors = {
    create: 'var(--accent)', update: 'var(--purple)', submit: 'var(--warning)',
    approve: 'var(--success)', reject: 'var(--danger)', return: 'var(--purple)',
    post: 'var(--success)', login: 'var(--text3)',
  };
  const rows = logs.map(l => `
    <tr>
      <td class="mono" style="font-size:11px;color:var(--text3);white-space:nowrap">${esc(l.created_at)}</td>
      <td>${esc(l.module)}</td>
      <td><span class="badge" style="background:${(actionColors[l.action]||'var(--text3)')}15;color:${actionColors[l.action]||'var(--text3)'}">${esc(l.action)}</span></td>
      <td class="mono">${esc(l.record_id || '')}</td>
      <td>${esc(l.user_name || 'System')}</td>
      <td style="max-width:420px">${esc(l.details || '')}</td>
    </tr>`).join('');

  document.getElementById('page-content').innerHTML = `
    <div class="card">
      <div class="card-header"><div class="card-title"><i class="ti ti-activity"></i> Audit Log</div></div>
      <div class="table-container"><table>
        <thead><tr><th>Timestamp</th><th>Module</th><th>Action</th><th>Record</th><th>User</th><th>Details</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="6" style="text-align:center;color:var(--text3)">No activity yet</td></tr>'}</tbody>
      </table></div>
    </div>`;
}
