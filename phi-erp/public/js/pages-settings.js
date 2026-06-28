'use strict';

// ════════════════════════════════════════════════════════════
// COMPANY SETTINGS PAGE
// ════════════════════════════════════════════════════════════
async function renderCompanySettings() {
  const cs = await getCompanySettings(true);
  const canEdit = CURRENT_USER && CURRENT_USER.role_level >= 90; // CFO / Super Admin

  const logoPreview = cs.logo_path
    ? `<img id="logo-preview-img" src="${cs.logo_path}" style="max-width:160px;max-height:100px;object-fit:contain;border:1px solid var(--border);border-radius:8px;padding:8px;background:#fff">`
    : `<div id="logo-preview-img" style="width:160px;height:100px;border:1px dashed var(--border);border-radius:8px;display:flex;align-items:center;justify-content:center;color:var(--text3);font-size:12px">No logo uploaded</div>`;

  document.getElementById('page-content').innerHTML = `
    <div class="card" style="max-width:720px">
      <div class="card-header"><div class="card-title"><i class="ti ti-settings"></i> Company Settings</div></div>
      <div class="card-body">
        ${!canEdit ? `<div class="alert alert-info" style="margin-bottom:14px"><i class="ti ti-info-circle"></i> Only CFO or Super Admin can change company settings. You can view current values below.</div>` : ''}

        <div style="margin-bottom:18px">
          <label style="display:block;font-size:12px;font-weight:500;margin-bottom:8px">Company Logo</label>
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap">
            <div id="logo-preview-wrap">${logoPreview}</div>
            ${canEdit ? `
              <div>
                <input type="file" id="logo-file-input" accept="image/png,image/jpeg,image/svg+xml,image/webp" style="display:none" onchange="onLogoFileSelected(event)">
                <button class="btn btn-sm" onclick="document.getElementById('logo-file-input').click()"><i class="ti ti-upload"></i> Upload Logo</button>
                <div style="font-size:11px;color:var(--text3);margin-top:6px">PNG, JPG, SVG or WEBP — max 2MB. This logo appears on all printed reports and voucher slips.</div>
              </div>` : ''}
          </div>
        </div>

        <div class="form-grid">
          <div class="form-group"><label>Company Name</label><input class="form-control" id="cs-name" value="${esc(cs.company_name||'')}" ${canEdit?'':'disabled'}></div>
          <div class="form-group"><label>Currency Symbol</label><input class="form-control" id="cs-currency" value="${esc(cs.currency_symbol||'BDT')}" ${canEdit?'':'disabled'}></div>
          <div class="form-group" style="grid-column:1 / -1"><label>Address</label><input class="form-control" id="cs-address" value="${esc(cs.address||'')}" ${canEdit?'':'disabled'}></div>
          <div class="form-group"><label>Phone</label><input class="form-control" id="cs-phone" value="${esc(cs.phone||'')}" ${canEdit?'':'disabled'}></div>
          <div class="form-group"><label>Email</label><input class="form-control" id="cs-email" value="${esc(cs.email||'')}" ${canEdit?'':'disabled'}></div>
          <div class="form-group"><label>TIN / Trade License No.</label><input class="form-control" id="cs-tin" value="${esc(cs.tin||'')}" ${canEdit?'':'disabled'}></div>
          <div class="form-group">
            <label>Booking Validity <span style="font-size:10px;color:var(--text3)">(days before unconfirmed booking expires)</span></label>
            <input class="form-control" id="cs-booking-days" type="number" min="1" max="90" value="${cs.booking_validity_days||3}" ${canEdit?'':'disabled'}>
          </div>
        </div>

        <div style="margin-top:14px;font-size:12px;color:var(--text3)">
          <i class="ti ti-info-circle"></i> These details, along with the logo, will appear in the header of every printed report and voucher slip — including company name, document title, the From/To date range, and the print date.
        </div>
      </div>
      ${canEdit ? `
      <div class="card-footer">
        <button class="btn btn-primary" onclick="saveCompanySettings()"><i class="ti ti-device-floppy"></i> Save Settings</button>
      </div>` : ''}
    </div>`;
}

async function onLogoFileSelected(e) {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) { showToast('Logo image must be under 2MB', 'warning'); return; }

  const reader = new FileReader();
  reader.onload = async () => {
    try {
      const r = await API.post('/company-settings/logo', { data_url: reader.result });
      const wrap = document.getElementById('logo-preview-wrap');
      wrap.innerHTML = `<img id="logo-preview-img" src="${r.logo_path}" style="max-width:160px;max-height:100px;object-fit:contain;border:1px solid var(--border);border-radius:8px;padding:8px;background:#fff">`;
      await getCompanySettings(true);
      applyCompanyBranding();
      showToast('Logo updated', 'success');
    } catch (err) { showToast(err.message, 'danger'); }
  };
  reader.readAsDataURL(file);
}

async function saveCompanySettings() {
  const payload = {
    company_name: document.getElementById('cs-name').value.trim(),
    currency_symbol: document.getElementById('cs-currency').value.trim() || 'BDT',
    address: document.getElementById('cs-address').value.trim(),
    phone: document.getElementById('cs-phone').value.trim(),
    email: document.getElementById('cs-email').value.trim(),
    tin: document.getElementById('cs-tin').value.trim(),
    booking_validity_days: parseInt(document.getElementById('cs-booking-days').value) || 3,
  };
  if (!payload.company_name) return showToast('Company name is required', 'warning');
  try {
    await API.put('/company-settings', payload);
    await getCompanySettings(true);
    applyCompanyBranding();
    showToast('Company settings saved', 'success');
  } catch (e) { showToast(e.message, 'danger'); }
}
