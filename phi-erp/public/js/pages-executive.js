'use strict';
// ════════════════════════════════════════════════════════════
// EXECUTIVE DASHBOARD — PHI Group ERP
// FCA/FCMA/CIMA Standard Management Reporting
// ════════════════════════════════════════════════════════════

let _execCharts = [];

function execDestroyCharts() {
  _execCharts.forEach(c => { try { c.destroy(); } catch(e){} });
  _execCharts = [];
}

function execFmtCr(n) {
  n = Number(n) || 0;
  const abs = Math.abs(n);
  if (abs >= 10000000) return (n/10000000).toFixed(2) + ' Cr';
  if (abs >= 100000)   return (n/100000).toFixed(2) + ' L';
  if (abs >= 1000)     return (n/1000).toFixed(1) + 'K';
  return n.toFixed(2);
}
// fmtMoney is defined in api.js — reuse it here
function execPct(v, total) {
  if (!total) return '0%';
  return ((v/total)*100).toFixed(1) + '%';
}
function execTrendIcon(v) {
  if (v > 0) return `<span style="color:#16a34a;font-size:11px">▲ ${Math.abs(v).toFixed(1)}%</span>`;
  if (v < 0) return `<span style="color:#dc2626;font-size:11px">▼ ${Math.abs(v).toFixed(1)}%</span>`;
  return `<span style="color:#6b7280;font-size:11px">— 0%</span>`;
}

// Chart colour palette
const PALETTE = {
  blue:   '#2563eb', lightBlue: 'rgba(37,99,235,0.15)',
  green:  '#16a34a', lightGreen:'rgba(22,163,74,0.15)',
  red:    '#dc2626', lightRed:  'rgba(220,38,38,0.12)',
  amber:  '#d97706', lightAmber:'rgba(217,119,6,0.15)',
  purple: '#7c3aed', teal: '#0d9488', pink: '#db2777',
  slate:  '#475569', indigo: '#4f46e5', orange: '#ea580c',
};
const PIE_COLORS = [PALETTE.blue, PALETTE.green, PALETTE.amber, PALETTE.purple, PALETTE.teal, PALETTE.pink, PALETTE.orange, PALETTE.indigo];

function execMakeChart(id, config) {
  const canvas = document.getElementById(id);
  if (!canvas) return;
  const chart = new Chart(canvas, config);
  _execCharts.push(chart);
  return chart;
}

async function renderExecutiveDashboard() {
  execDestroyCharts();
  const content = document.getElementById('page-content');

  // Entity filter
  let entities = [];
  try { entities = await API.get('/entities'); } catch(e) {}
  const entityOptions = `<option value="">All Entities</option>` +
    entities.map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('');

  content.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:20px;flex-wrap:wrap;gap:10px">
      <div>
        <h2 style="margin:0;font-size:20px;font-weight:700;color:var(--text1)">
          <i class="ti ti-chart-treemap" style="color:var(--accent)"></i> Executive Dashboard
        </h2>
        <div style="font-size:12px;color:var(--text3);margin-top:2px">
          Management Accounting & Performance Analytics — IAS/IFRS Compliant
        </div>
      </div>
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
        <select id="exec-entity" class="form-control" style="width:200px;font-size:13px" onchange="reloadExecDashboard()">
          ${entityOptions}
        </select>
        <button class="btn btn-sm btn-primary" onclick="reloadExecDashboard()">
          <i class="ti ti-refresh"></i> Refresh
        </button>
        <button class="btn btn-sm" onclick="window.print()">
          <i class="ti ti-printer"></i> Print
        </button>
      </div>
    </div>
    <div id="exec-body">
      <div style="text-align:center;padding:60px;color:var(--text3)">
        <i class="ti ti-loader-2" style="font-size:28px"></i>
        <div style="margin-top:8px">Loading Executive Dashboard…</div>
      </div>
    </div>`;

  await loadExecData();
}

window.reloadExecDashboard = async function() {
  const body = document.getElementById('exec-body');
  if (!body) return;
  body.innerHTML = `<div style="text-align:center;padding:40px;color:var(--text3)"><i class="ti ti-loader-2" style="font-size:24px"></i></div>`;
  await loadExecData();
};

async function loadExecData() {
  execDestroyCharts();
  const entityId = document.getElementById('exec-entity')?.value || '';
  const body = document.getElementById('exec-body');
  if (!body) return;

  let d;
  try {
    d = await API.get('/executive-dashboard' + (entityId ? `?entity_id=${entityId}` : ''));
  } catch(e) {
    body.innerHTML = `<div class="alert" style="background:#fef2f2;border:1px solid #fca5a5;color:#dc2626;padding:12px;border-radius:8px">
      <i class="ti ti-alert-circle"></i> Failed to load: ${esc(e.message)}</div>`;
    return;
  }

  const kpi = d.kpi || {};
  const months = (d.monthlyData||[]).map(r => r.month);
  const revenues = (d.monthlyData||[]).map(r => r.revenue);
  const expenses = (d.monthlyData||[]).map(r => r.expense);
  const profits  = revenues.map((r,i) => r - expenses[i]);

  // ── Quick Ratio health ──
  const qr = kpi.quickRatio;
  const qrColor = !qr ? '#6b7280' : qr >= 1.5 ? '#16a34a' : qr >= 1 ? '#d97706' : '#dc2626';
  const qrLabel = !qr ? 'N/A' : qr >= 1.5 ? 'Healthy' : qr >= 1 ? 'Adequate' : 'Caution';

  body.innerHTML = `
<!-- ════ KPI CARDS ════ -->
<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:14px;margin-bottom:24px">
  ${execKpiCard('💵','Cash in Hand', kpi.totalCash, PALETTE.green, 'Total physical cash')}
  ${execKpiCard('🏦','Bank Balance', kpi.totalBank, PALETTE.blue, 'All bank accounts combined')}
  ${execKpiCard('📥','Total Receivable', kpi.totalAR, PALETTE.amber, 'Customer AR outstanding')}
  ${execKpiCard('📤','Total Payable', kpi.totalAP, PALETTE.red, 'Supplier AP outstanding')}
  ${execKpiCard('💼','Net Working Capital', kpi.netWorkingCapital, kpi.netWorkingCapital>=0?PALETTE.teal:PALETTE.red, 'Cash+Bank+AR − AP')}
  <div style="background:var(--card);border:1px solid var(--border);border-radius:10px;padding:16px;text-align:center">
    <div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">Quick Ratio</div>
    <div style="font-size:28px;font-weight:800;color:${qrColor}">${qr ? qr.toFixed(2) : 'N/A'}</div>
    <div style="font-size:11px;color:${qrColor};font-weight:600">${qrLabel}</div>
    <div style="font-size:10px;color:var(--text3);margin-top:4px">(AR+Cash+Bank) / AP</div>
  </div>
</div>

<!-- ════ ROW 1: Revenue/Expense Bar + Net P&L Line ════ -->
<div style="display:grid;grid-template-columns:1.6fr 1fr;gap:16px;margin-bottom:16px">
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-chart-bar" style="color:${PALETTE.blue}"></i> Monthly Revenue vs Expense (Last 6 Months)</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:10px">IAS 1 — Statement of Comprehensive Income trend</div>
    <canvas id="ch-monthly" height="110"></canvas>
    <div style="display:flex;gap:20px;margin-top:10px;font-size:11px;color:var(--text3)">
      <span><span style="display:inline-block;width:10px;height:10px;background:${PALETTE.blue};border-radius:2px;margin-right:4px"></span>Revenue</span>
      <span><span style="display:inline-block;width:10px;height:10px;background:${PALETTE.red};border-radius:2px;margin-right:4px"></span>Expense</span>
      <span><span style="display:inline-block;width:10px;height:10px;background:${PALETTE.green};border-radius:2px;margin-right:4px"></span>Net Profit</span>
    </div>
  </div>
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-chart-donut" style="color:${PALETTE.amber}"></i> Cost Breakdown</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:10px">Expense category distribution (posted)</div>
    <canvas id="ch-cost-pie" height="140"></canvas>
  </div>
</div>

<!-- ════ ROW 2: Project P&L Matrix + Unit Sales ════ -->
<div style="display:grid;grid-template-columns:1.4fr 1fr;gap:16px;margin-bottom:16px">
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-building-skyscraper" style="color:${PALETTE.purple}"></i> Project Profitability Matrix</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:10px">Revenue, Cost, Gross Margin per project (IFRS 15)</div>
    <canvas id="ch-project-bar" height="130"></canvas>
    <div style="margin-top:12px;overflow-x:auto">
      <table style="width:100%;font-size:11px;border-collapse:collapse">
        <thead><tr style="background:var(--bg2)">
          <th style="padding:5px 8px;text-align:left;color:var(--text2)">Project</th>
          <th style="padding:5px 8px;text-align:right;color:var(--text2)">Revenue</th>
          <th style="padding:5px 8px;text-align:right;color:var(--text2)">Cost</th>
          <th style="padding:5px 8px;text-align:right;color:var(--text2)">Net P&L</th>
          <th style="padding:5px 8px;text-align:right;color:var(--text2)">Margin%</th>
        </tr></thead>
        <tbody>
        ${(d.projectPL||[]).map((p,i) => `
          <tr style="border-top:1px solid var(--border);background:${i%2?'var(--bg2)':''}">
            <td style="padding:5px 8px;font-weight:600;color:var(--text1)">${esc(p.name)}</td>
            <td style="padding:5px 8px;text-align:right;color:${PALETTE.blue}">${execFmtCr(p.revenue)}</td>
            <td style="padding:5px 8px;text-align:right;color:${PALETTE.red}">${execFmtCr(p.expense)}</td>
            <td style="padding:5px 8px;text-align:right;font-weight:700;color:${p.profit>=0?PALETTE.green:PALETTE.red}">${execFmtCr(p.profit)}</td>
            <td style="padding:5px 8px;text-align:right">
              <span style="background:${p.margin>=0?'#dcfce7':'#fee2e2'};color:${p.margin>=0?'#15803d':'#b91c1c'};padding:1px 6px;border-radius:10px;font-weight:600">
                ${p.margin.toFixed(1)}%
              </span>
            </td>
          </tr>`).join('') || '<tr><td colspan="5" style="padding:10px;text-align:center;color:var(--text3)">No project data yet</td></tr>'}
        </tbody>
      </table>
    </div>
  </div>
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-home-check" style="color:${PALETTE.teal}"></i> Sales Velocity — Unit Status</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:10px">Real estate inventory conversion rate</div>
    <canvas id="ch-units-doughnut" height="140"></canvas>
    ${execUnitStatsTable(d.unitStats)}
  </div>
</div>

<!-- ════ ROW 3: Budget vs Actual + AR Ageing ════ -->
<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-scale" style="color:${PALETTE.indigo}"></i> Budget vs Actual Cost — Project Wise</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:10px">Variance analysis for cost control (Management Accounting)</div>
    <canvas id="ch-budget-bar" height="150"></canvas>
  </div>
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-clock-exclamation" style="color:${PALETTE.orange}"></i> AR Ageing Analysis (IAS 37)</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:10px">Receivable ageing by customer — top 10</div>
    <canvas id="ch-ageing-bar" height="150"></canvas>
  </div>
</div>

<!-- ════ ROW 4: Collection Efficiency + Summary ════ -->
<div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;margin-bottom:16px">
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-target" style="color:${PALETTE.green}"></i> Collection Efficiency</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:16px">Posted Receipt Vouchers vs total RV (all time)</div>
    ${execCollectionGauge(d.collectionEfficiency)}
  </div>
  <div class="exec-card">
    <div class="exec-card-title"><i class="ti ti-report-analytics" style="color:${PALETTE.blue}"></i> P&L Summary (Last 6 Months)</div>
    <div style="font-size:11px;color:var(--text3);margin-bottom:12px">Cumulative performance — IAS 1 compliant</div>
    ${execPlSummaryTable(d.totals, kpi)}
  </div>
</div>

<!-- ════ FOOTER ════ -->
<div style="text-align:center;padding:12px;font-size:11px;color:var(--text3);border-top:1px solid var(--border);margin-top:8px">
  <i class="ti ti-shield-check" style="color:var(--accent)"></i>
  PHI Group ERP — Executive Dashboard | IAS 1 · IAS 7 · IAS 37 · IFRS 15 Compliant |
  Generated: ${new Date().toLocaleString('en-BD')}
</div>`;

  // ── Render all charts ──
  setTimeout(() => {
    execRenderMonthlyChart(months, revenues, expenses, profits);
    execRenderCostPie(d.costBreakdown||[]);
    execRenderProjectBar(d.projectPL||[]);
    execRenderUnitsDoughnut(d.unitStats||{});
    execRenderBudgetBar(d.budgetVsActual||[]);
    execRenderAgeingBar(d.arAgeing||[]);
  }, 50);
}

// ── KPI Card ──
function execKpiCard(icon, label, value, color, hint) {
  const positive = value >= 0;
  return `
  <div style="background:var(--card);border:1px solid var(--border);border-top:3px solid ${color};border-radius:10px;padding:14px 16px">
    <div style="font-size:11px;color:var(--text3);text-transform:uppercase;letter-spacing:.5px;margin-bottom:6px">${icon} ${label}</div>
    <div style="font-size:22px;font-weight:800;color:${value<0?'#dc2626':color};line-height:1">${execFmtCr(value)}</div>
    <div style="font-size:10px;color:var(--text3);margin-top:5px">${hint}</div>
    <div style="font-size:10px;color:var(--text3);margin-top:2px">BDT ${fmtMoney(value)}</div>
  </div>`;
}

// ── Collection Gauge ──
function execCollectionGauge(coll) {
  if (!coll) return '<div style="color:var(--text3);text-align:center;padding:20px">No data</div>';
  const pctVal = coll.total_invoiced > 0 ? Math.min((coll.collected/coll.total_invoiced)*100, 100) : 0;
  const color = pctVal >= 80 ? '#16a34a' : pctVal >= 50 ? '#d97706' : '#dc2626';
  const label = pctVal >= 80 ? 'Excellent' : pctVal >= 50 ? 'Moderate' : 'Low';
  return `
  <div style="text-align:center">
    <div style="font-size:42px;font-weight:900;color:${color}">${pctVal.toFixed(1)}%</div>
    <div style="font-size:13px;font-weight:700;color:${color};margin-bottom:12px">${label} Collection Rate</div>
    <div style="background:var(--bg2);border-radius:20px;height:14px;overflow:hidden;margin:0 20px">
      <div style="height:100%;width:${pctVal}%;background:linear-gradient(90deg,${color}99,${color});border-radius:20px;transition:width 1s ease"></div>
    </div>
    <div style="display:flex;justify-content:space-between;margin:10px 0 0;font-size:11px;color:var(--text3)">
      <span>Collected: <b style="color:var(--text1)">BDT ${execFmtCr(coll.collected)}</b></span>
      <span>Total RV: <b style="color:var(--text1)">BDT ${execFmtCr(coll.total_invoiced)}</b></span>
    </div>
    <div style="margin-top:14px;padding:10px;background:var(--bg2);border-radius:8px;font-size:11px;color:var(--text3);text-align:left">
      <i class="ti ti-bulb" style="color:${PALETTE.amber}"></i>
      <b>Management Insight:</b> ${pctVal>=80?'Collection is on track. Focus on remaining 20% overdue accounts.':pctVal>=50?'Collection needs attention. Review AR Ageing for overdue accounts.':'Critical: Immediate follow-up required on outstanding receivables.'}
    </div>
  </div>`;
}

// ── P&L Summary Table ──
function execPlSummaryTable(totals, kpi) {
  if (!totals) return '';
  const rows = [
    ['Total Revenue (6M)', totals.revenue, PALETTE.blue, true],
    ['Total Expense (6M)', totals.expense, PALETTE.red, true],
    ['Net Profit / (Loss)', totals.netProfit, totals.netProfit>=0?PALETTE.green:PALETTE.red, true],
    ['Gross Margin %', totals.revenue>0?(totals.netProfit/totals.revenue*100):0, null, false],
    ['Cash in Hand', kpi.totalCash, PALETTE.green, true],
    ['Bank Balance', kpi.totalBank, PALETTE.blue, true],
    ['Net Working Capital', kpi.netWorkingCapital, kpi.netWorkingCapital>=0?PALETTE.teal:PALETTE.red, true],
  ];
  return `<table style="width:100%;font-size:12px;border-collapse:collapse">` +
    rows.map((r,i) => `
      <tr style="border-top:1px solid var(--border);background:${i%2?'var(--bg2)':''}">
        <td style="padding:7px 8px;color:var(--text2)">${r[0]}</td>
        <td style="padding:7px 8px;text-align:right;font-weight:700;color:${r[2]||'var(--text1)'}">
          ${r[3] ? 'BDT ' + fmtMoney(r[1]) : r[1].toFixed(2)+'%'}
        </td>
      </tr>`).join('') + '</table>';
}

// ── Unit Stats Table ──
function execUnitStatsTable(s) {
  if (!s) return '';
  const total = s.total||0;
  const rows = [
    ['Available', s.available, '#16a34a'],
    ['Booked', s.booked, '#d97706'],
    ['Sold', s.sold, '#2563eb'],
    ['Reserved', s.reserved, '#7c3aed'],
  ];
  return `<div style="margin-top:10px">` +
    rows.map(r => `
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
        <span style="font-size:11px;color:var(--text2);width:60px">${r[0]}</span>
        <div style="flex:1;background:var(--bg2);border-radius:6px;height:8px;overflow:hidden">
          <div style="height:100%;width:${total?((r[1]||0)/total*100):0}%;background:${r[2]};border-radius:6px"></div>
        </div>
        <span style="font-size:11px;font-weight:700;color:${r[2]};width:30px;text-align:right">${r[1]||0}</span>
      </div>`).join('') +
    `<div style="text-align:center;margin-top:8px;font-size:11px;color:var(--text3)">Total: <b>${total}</b> units</div></div>`;
}

// ════ CHART RENDERERS ════

function execRenderMonthlyChart(months, revenues, expenses, profits) {
  execMakeChart('ch-monthly', {
    type: 'bar',
    data: {
      labels: months.length ? months : ['No data'],
      datasets: [
        { label: 'Revenue', data: revenues, backgroundColor: PALETTE.lightBlue, borderColor: PALETTE.blue, borderWidth: 2, borderRadius: 4 },
        { label: 'Expense', data: expenses, backgroundColor: 'rgba(220,38,38,0.12)', borderColor: PALETTE.red, borderWidth: 2, borderRadius: 4 },
        { label: 'Net Profit', data: profits, type: 'line', borderColor: PALETTE.green, backgroundColor: 'rgba(22,163,74,0.1)', borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: PALETTE.green, tension: 0.3, fill: true, yAxisID: 'y' },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: true,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: BDT ${fmtMoney(ctx.raw)}` } } },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10 } } },
        y: { grid: { color: 'rgba(0,0,0,0.04)' }, ticks: { font: { size: 10 }, callback: v => execFmtCr(v) } }
      }
    }
  });
}

function execRenderCostPie(breakdown) {
  if (!breakdown.length) {
    const ctx = document.getElementById('ch-cost-pie');
    if (ctx) ctx.parentElement.innerHTML += '<div style="text-align:center;padding:20px;font-size:12px;color:var(--text3)">No expense data posted yet</div>';
    return;
  }
  execMakeChart('ch-cost-pie', {
    type: 'doughnut',
    data: {
      labels: breakdown.map(r => r.category),
      datasets: [{ data: breakdown.map(r => r.total), backgroundColor: PIE_COLORS, borderWidth: 2, borderColor: 'var(--card)' }]
    },
    options: {
      responsive: true, maintainAspectRatio: true, cutout: '60%',
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 10 }, boxWidth: 10, padding: 8 } },
        tooltip: { callbacks: { label: ctx => ` ${ctx.label}: BDT ${execFmtCr(ctx.raw)} (${pct(ctx.raw, breakdown.reduce((a,r)=>a+r.total,0))})` } }
      }
    }
  });
}

function execRenderProjectBar(projects) {
  if (!projects.length) return;
  const top6 = projects.slice(0, 6);
  execMakeChart('ch-project-bar', {
    type: 'bar',
    data: {
      labels: top6.map(p => p.name.length > 15 ? p.name.substring(0,15)+'…' : p.name),
      datasets: [
        { label: 'Revenue', data: top6.map(p => p.revenue), backgroundColor: PALETTE.lightBlue, borderColor: PALETTE.blue, borderWidth: 2, borderRadius: 4 },
        { label: 'Expense', data: top6.map(p => p.expense), backgroundColor: 'rgba(220,38,38,0.12)', borderColor: PALETTE.red, borderWidth: 2, borderRadius: 4 },
        { label: 'Net P&L', data: top6.map(p => p.profit), backgroundColor: top6.map(p => p.profit>=0?'rgba(22,163,74,0.2)':'rgba(220,38,38,0.2)'), borderColor: top6.map(p => p.profit>=0?PALETTE.green:PALETTE.red), borderWidth: 2, borderRadius: 4 },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: true,
      plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: BDT ${execFmtCr(ctx.raw)}` } } },
      scales: {
        x: { grid: { display: false }, ticks: { font: { size: 10 } } },
        y: { grid: { color: 'rgba(0,0,0,0.04)' }, ticks: { font: { size: 10 }, callback: v => execFmtCr(v) } }
      }
    }
  });
}

function execRenderUnitsDoughnut(s) {
  const data = [s.available||0, s.booked||0, s.sold||0, s.reserved||0];
  if (!data.some(v=>v>0)) {
    const el = document.getElementById('ch-units-doughnut');
    if (el) el.parentElement.innerHTML = '<div style="text-align:center;padding:30px;font-size:12px;color:var(--text3)">No units added yet</div>';
    return;
  }
  execMakeChart('ch-units-doughnut', {
    type: 'doughnut',
    data: {
      labels: ['Available', 'Booked', 'Sold', 'Reserved'],
      datasets: [{ data, backgroundColor: ['#16a34a','#d97706','#2563eb','#7c3aed'], borderWidth: 2, borderColor: 'var(--card)' }]
    },
    options: {
      responsive: true, maintainAspectRatio: true, cutout: '65%',
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 10 }, boxWidth: 10, padding: 8 } },
        tooltip: { callbacks: { label: ctx => ` ${ctx.label}: ${ctx.raw} units (${pct(ctx.raw, s.total)})` } }
      }
    }
  });
}

function execRenderBudgetBar(projects) {
  if (!projects.length) {
    const el = document.getElementById('ch-budget-bar');
    if (el) el.parentElement.innerHTML += '<div style="text-align:center;padding:20px;font-size:12px;color:var(--text3)">No budget data available</div>';
    return;
  }
  execMakeChart('ch-budget-bar', {
    type: 'bar',
    data: {
      labels: projects.map(p => p.name.length > 12 ? p.name.substring(0,12)+'…' : p.name),
      datasets: [
        { label: 'Budget', data: projects.map(p => p.budget), backgroundColor: 'rgba(79,70,229,0.15)', borderColor: PALETTE.indigo, borderWidth: 2, borderRadius: 4 },
        { label: 'Actual Cost', data: projects.map(p => p.expense), backgroundColor: projects.map(p => p.expense>p.budget?'rgba(220,38,38,0.2)':'rgba(22,163,74,0.2)'), borderColor: projects.map(p => p.expense>p.budget?PALETTE.red:PALETTE.green), borderWidth: 2, borderRadius: 4 },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: true, indexAxis: 'y',
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 10 }, boxWidth: 10 } },
        tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: BDT ${execFmtCr(ctx.raw)}` } }
      },
      scales: {
        x: { grid: { color: 'rgba(0,0,0,0.04)' }, ticks: { font: { size: 10 }, callback: v => execFmtCr(v) } },
        y: { grid: { display: false }, ticks: { font: { size: 10 } } }
      }
    }
  });
}

function execRenderAgeingBar(ageing) {
  if (!ageing.length) {
    const el = document.getElementById('ch-ageing-bar');
    if (el) el.parentElement.innerHTML += '<div style="text-align:center;padding:20px;font-size:12px;color:var(--text3)">No AR ageing data available</div>';
    return;
  }
  execMakeChart('ch-ageing-bar', {
    type: 'bar',
    data: {
      labels: ageing.map(r => r.customer.length > 12 ? r.customer.substring(0,12)+'…' : r.customer),
      datasets: [
        { label: '0–30 days', data: ageing.map(r=>r.d0_30), backgroundColor: 'rgba(22,163,74,0.7)', borderRadius: 3 },
        { label: '31–60 days', data: ageing.map(r=>r.d31_60), backgroundColor: 'rgba(234,179,8,0.7)', borderRadius: 3 },
        { label: '61–90 days', data: ageing.map(r=>r.d61_90), backgroundColor: 'rgba(234,88,12,0.7)', borderRadius: 3 },
        { label: '90+ days', data: ageing.map(r=>r.d90plus), backgroundColor: 'rgba(220,38,38,0.85)', borderRadius: 3 },
      ]
    },
    options: {
      responsive: true, maintainAspectRatio: true, indexAxis: 'y',
      plugins: {
        legend: { position: 'bottom', labels: { font: { size: 10 }, boxWidth: 10, padding: 6 } },
        tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: BDT ${execFmtCr(ctx.raw)}` } }
      },
      scales: {
        x: { stacked: true, grid: { color: 'rgba(0,0,0,0.04)' }, ticks: { font: { size: 10 }, callback: v => execFmtCr(v) } },
        y: { stacked: true, grid: { display: false }, ticks: { font: { size: 10 } } }
      }
    }
  });
}
