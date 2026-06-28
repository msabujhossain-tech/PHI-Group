'use strict';

// ════════════════════════════════════════════════════════════
// USER MANAGEMENT (Super Admin only)
// ════════════════════════════════════════════════════════════
let userMgmtRoles = [];

const USER_STATUS_META = {
  active:   { label: 'Active',   color: '#15803d', bg: '#f0fdf4' },
  inactive: { label: 'Inactive', color: '#991b1b', bg: '#fef2f2' },
};

async function renderUserManagement() {
  if (!CURRENT_USER || CURRENT_USER.role_level < 100) {
    document.getElementById('page-content').innerHTML = `<div class="alert alert-warning"><i class="ti ti-lock"></i> Only Super Admin can access User Management.</div>`;
    return;
  }

  const [users, roles] = await Promise.all([API.get('/users'), API.get('/roles')]);
  userMgmtRoles = roles;

  const rows = users.map(u => {
    const sm = USER_STATUS_META[u.status] || USER_STATUS_META.active;
    const isSelf = u.id === CURRENT_USER.id;
    return `
    <tr>
      <td class="mono">${esc(u.username)}</td>
      <td>${esc(u.full_name)}${isSelf ? ' <span style="color:var(--text3);font-size:11px">(you)</span>' : ''}</td>
      <td><span class="badge" style="background:#eff6ff;color:#1e40af">${esc(u.role_name)}</span></td>
      <td><span class="badge" style="background:${sm.bg};color:${sm.color}">${sm.label}</span></td>
      <td style="text-align:right">
        <button class="btn btn-sm" onclick="openEditUserModal(${u.id})"><i class="ti ti-edit"></i> Edit</button>
        <button class="btn btn-sm" onclick="openResetPasswordModal(${u.id},'${esc(u.username)}')"><i class="ti ti-key"></i> Reset Password</button>
        ${u.status === 'active'
          ? `<button class="btn btn-sm btn-danger" ${isSelf ? 'disabled title="You cannot deactivate your own account"' : ''} onclick="toggleUserStatus(${u.id},'inactive')"><i class="ti ti-user-off"></i> Deactivate</button>`
          : `<button class="btn btn-sm btn-success" onclick="toggleUserStatus(${u.id},'active')"><i class="ti ti-user-check"></i> Activate</button>`}
      </td>
    </tr>`;
  }).join('');

  document.getElementById('page-content').innerHTML = `
    <div class="card">
      <div class="card-header">
        <div class="card-title"><i class="ti ti-users-group"></i> User Management</div>
        <button class="btn btn-sm btn-primary" onclick="openNewUserModal()"><i class="ti ti-user-plus"></i> New User</button>
      </div>
      <div class="table-container"><table>
        <thead><tr><th>Username</th><th>Full Name</th><th>Role</th><th>Status</th><th style="text-align:right">Actions</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="5" style="text-align:center;color:var(--text3);padding:24px">No users found</td></tr>'}</tbody>
      </table></div>
    </div>`;
}

function roleOptions(selectedId) {
  return userMgmtRoles.map(r => `<option value="${r.id}" ${r.id===selectedId?'selected':''}>${esc(r.name)} (level ${r.level})</option>`).join('');
}

// ── New User ──
function openNewUserModal() {
  openModal('Create New User', `
    <div class="form-group"><label>Username</label><input class="form-control" id="nu-username" placeholder="e.g. jhasan" autocomplete="off"></div>
    <div class="form-group"><label>Full Name</label><input class="form-control" id="nu-fullname" placeholder="e.g. Jamal Hasan"></div>
    <div class="form-group"><label>Role</label><select class="form-control" id="nu-role">${roleOptions()}</select></div>
    <div class="form-group"><label>Initial Password</label><input class="form-control" id="nu-password" type="password" placeholder="Min 6 characters" autocomplete="new-password"></div>
    <div style="font-size:11px;color:var(--text3);margin-top:4px"><i class="ti ti-info-circle"></i> The user can change this password later from "Change Password".</div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="createNewUser()"><i class="ti ti-user-plus"></i> Create User</button>
  `);
}

async function createNewUser() {
  const username = document.getElementById('nu-username').value.trim();
  const full_name = document.getElementById('nu-fullname').value.trim();
  const role_id = Number(document.getElementById('nu-role').value);
  const password = document.getElementById('nu-password').value;

  if (!username || !full_name) return showToast('Username and full name are required', 'warning');
  if (!/^[a-zA-Z0-9._-]+$/.test(username)) return showToast('Username can only contain letters, numbers, dots, hyphens and underscores', 'warning');
  if (!password || password.length < 6) return showToast('Password must be at least 6 characters', 'warning');

  try {
    await API.post('/users', { username, full_name, password, role_id, status: 'active' });
    showToast(`User "${username}" created`, 'success');
    closeModal();
    renderUserManagement();
  } catch (e) { showToast(e.message, 'danger'); }
}

// ── Edit User (name / role) ──
async function openEditUserModal(id) {
  const users = await API.get('/users');
  const u = users.find(x => x.id === id);
  if (!u) return;
  openModal(`Edit User — ${u.username}`, `
    <div class="form-group"><label>Username</label><input class="form-control" value="${esc(u.username)}" disabled></div>
    <div class="form-group"><label>Full Name</label><input class="form-control" id="eu-fullname" value="${esc(u.full_name)}"></div>
    <div class="form-group"><label>Role</label><select class="form-control" id="eu-role">${roleOptions(u.role_id)}</select></div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="saveEditUser(${id})"><i class="ti ti-device-floppy"></i> Save</button>
  `);
}

async function saveEditUser(id) {
  const full_name = document.getElementById('eu-fullname').value.trim();
  const role_id = Number(document.getElementById('eu-role').value);
  if (!full_name) return showToast('Full name is required', 'warning');
  try {
    await API.put(`/users/${id}`, { full_name, role_id });
    showToast('User updated', 'success');
    closeModal();
    renderUserManagement();
  } catch (e) { showToast(e.message, 'danger'); }
}

// ── Reset Password (by Super Admin) ──
function openResetPasswordModal(id, username) {
  openModal(`Reset Password — ${username}`, `
    <div class="form-group"><label>New Password</label><input class="form-control" id="rp-password" type="password" placeholder="Min 6 characters" autocomplete="new-password"></div>
    <div class="form-group"><label>Confirm New Password</label><input class="form-control" id="rp-password2" type="password" placeholder="Re-enter password" autocomplete="new-password"></div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="resetUserPassword(${id})"><i class="ti ti-key"></i> Reset Password</button>
  `);
}

async function resetUserPassword(id) {
  const pw1 = document.getElementById('rp-password').value;
  const pw2 = document.getElementById('rp-password2').value;
  if (!pw1 || pw1.length < 6) return showToast('Password must be at least 6 characters', 'warning');
  if (pw1 !== pw2) return showToast('Passwords do not match', 'warning');
  try {
    await API.put(`/users/${id}`, { password: pw1 });
    showToast('Password reset successfully', 'success');
    closeModal();
  } catch (e) { showToast(e.message, 'danger'); }
}

// ── Activate / Deactivate ──
async function toggleUserStatus(id, status) {
  const verb = status === 'active' ? 'activate' : 'deactivate';
  if (!confirm(`Are you sure you want to ${verb} this user?`)) return;
  try {
    await API.put(`/users/${id}`, { status });
    showToast(`User ${status === 'active' ? 'activated' : 'deactivated'}`, 'success');
    renderUserManagement();
  } catch (e) { showToast(e.message, 'danger'); }
}

// ════════════════════════════════════════════════════════════
// SELF-SERVICE: CHANGE OWN PASSWORD
// ════════════════════════════════════════════════════════════
function openChangePasswordModal() {
  openModal('Change Password', `
    <div class="form-group"><label>Current Password</label><input class="form-control" id="cp-current" type="password" autocomplete="current-password"></div>
    <div class="form-group"><label>New Password</label><input class="form-control" id="cp-new" type="password" placeholder="Min 6 characters" autocomplete="new-password"></div>
    <div class="form-group"><label>Confirm New Password</label><input class="form-control" id="cp-confirm" type="password" autocomplete="new-password"></div>
  `, `
    <button class="btn" onclick="closeModal()">Cancel</button>
    <button class="btn btn-primary" onclick="submitChangePassword()"><i class="ti ti-key"></i> Change Password</button>
  `);
}

async function submitChangePassword() {
  const current_password = document.getElementById('cp-current').value;
  const new_password = document.getElementById('cp-new').value;
  const confirm_password = document.getElementById('cp-confirm').value;

  if (!current_password) return showToast('Enter your current password', 'warning');
  if (!new_password || new_password.length < 6) return showToast('New password must be at least 6 characters', 'warning');
  if (new_password !== confirm_password) return showToast('New passwords do not match', 'warning');

  try {
    await API.post('/change-password', { current_password, new_password });
    showToast('Password changed successfully', 'success');
    closeModal();
  } catch (e) { showToast(e.message, 'danger'); }
}
