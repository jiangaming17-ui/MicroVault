/* ==========================================================================
   OMNIVAULT PAWN & MICRO-LENDING SYSTEM - APPLICATION LOGIC
   ========================================================================== */

const STORAGE_KEY = 'omnivault_state_v2';
const PUBLIC_VIEWS = ['auction', 'track'];

/* ---------- Date helpers (all UTC so dates never shift by timezone) ---------- */
const todayStr = () => new Date().toISOString().split('T')[0];
const parseDate = (s) => new Date(s + 'T00:00:00Z');
function addDays(dateStr, n) {
  const d = parseDate(dateStr);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().split('T')[0];
}

/* ---------- Initial data ---------- */
function createInitialState() {
  return {
    systemDate: todayStr(),
    currentBranch: 'MAIN_VAULT',
    currentRole: 'TELLER',
    branches: [
      { id: 'MAIN_VAULT', name: 'Main Vault - Downtown (HQ)' },
      { id: 'NORTH_BRANCH', name: 'Northside Vault & Micro-Loans' },
      { id: 'WEST_BRANCH', name: 'West End Financial Center' }
    ],
    tickets: [
      {
        id: 'PWN-2026-X892',
        customerName: 'Marcus Vance',
        govtId: 'ID-88492019',
        contact: '+1 (555) 234-5678',
        category: 'Jewelry',
        itemTitle: '18K Yellow Gold Cuban Link Chain (45g)',
        condition: 9,
        specs: '45.2g, 18K Stamped Gold, 22 inches',
        appraisalValue: 3200,
        principalCap: 2240,
        principal: 2000,
        issueDate: '2026-01-10',
        maturityDate: '2026-02-09',
        graceExpiryDate: '2026-04-10',
        status: 'ACTIVE',
        branchId: 'MAIN_VAULT',
        vault: { vaultId: 'VLT-01', shelf: 'SH-03', bin: 'BIN-14' },
        paymentHistory: [{ date: '2026-01-10', type: 'INTAKE', amount: 2000, note: 'Loan Disbursement' }]
      },
      {
        id: 'PWN-2026-A104',
        customerName: 'Elena Rostova',
        govtId: 'ID-33920188',
        contact: '+1 (555) 876-5432',
        category: 'Luxury Goods',
        itemTitle: 'Rolex Submariner Date (Ref 126610LN)',
        condition: 9.5,
        specs: 'Oystersteel, Black Cerachrom Bezel, Full Box & 2024 Papers',
        appraisalValue: 12500,
        principalCap: 7500,
        principal: 7000,
        issueDate: '2025-11-15',
        maturityDate: '2025-12-15',
        graceExpiryDate: '2026-02-13',
        status: 'FORECLOSED',
        branchId: 'MAIN_VAULT',
        vault: { vaultId: 'VLT-02', shelf: 'SH-01', bin: 'BIN-08' },
        paymentHistory: [{ date: '2025-11-15', type: 'INTAKE', amount: 7000, note: 'Loan Disbursement' }]
      }
    ],
    auctionListings: [
      {
        id: 'AUC-8801',
        ticketId: 'PWN-2026-A104',
        itemTitle: 'Rolex Submariner Date (Ref 126610LN)',
        category: 'Luxury Goods',
        specs: 'Oystersteel, Black Cerachrom Bezel, Full Box & 2024 Papers',
        askingPrice: 8750,
        condition: 9.5,
        appraisalDate: '2025-11-15',
        status: 'AVAILABLE'
      }
    ],
    auditLogs: [
      { timestamp: new Date().toLocaleString(), user: 'Appraiser TELLER_1', action: 'SYSTEM_INITIALIZED', details: 'Database initialized with sample data' }
    ]
  };
}

/* ---------- State manager ---------- */
class StateManager {
  constructor() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); } catch (e) { saved = null; }
    this.state = saved || createInitialState();
    this.save();
  }
  save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state)); } catch (e) { /* storage unavailable */ }
  }
  getState() { return this.state; }
  update(fn) { fn(this.state); this.save(); }
  logAudit(action, details) {
    this.state.auditLogs.unshift({
      timestamp: new Date().toLocaleString(),
      user: `${this.state.currentRole} (${this.state.currentBranch})`,
      action,
      details
    });
    this.save();
  }
}

const store = new StateManager();

/* ---------- Finance engine ---------- */
const FinanceEngine = {
  CAP_PERCENTAGES: {
    Jewelry: 0.70,
    'Consumer Electronics': 0.50,
    'Vehicle/Land Title': 0.65,
    'Luxury Goods': 0.60
  },
  calculateCap(cat, val, mgr = false) {
    const p = this.CAP_PERCENTAGES[cat] || 0.5;
    return Math.round(val * (mgr ? Math.min(p + 0.15, 0.9) : p));
  },
  calculateBreakdown(t, dateStr) {
    const d = parseDate(dateStr || store.getState().systemDate);
    const m = parseDate(t.maturityDate);
    const p = t.principal;
    const monthlyInterest = p * 0.035;
    const serviceFee = Math.max(p * 0.01, 5);
    let lateDays = 0, latePenalties = 0;
    if (d > m && t.status !== 'REDEEMED' && t.status !== 'FORECLOSED') {
      lateDays = Math.floor((d - m) / 86400000);
      latePenalties = p * 0.005 * lateDays;
    }
    const totalInterestAndFees = monthlyInterest + serviceFee + latePenalties;
    return {
      principal: p,
      monthlyInterest,
      serviceFee,
      lateDays,
      latePenalties,
      totalInterestAndFees,
      totalRedemption: p + totalInterestAndFees
    };
  },
  calculateLiquidationPrice(t) {
    const b = this.calculateBreakdown(t, t.graceExpiryDate);
    return Math.round(b.principal + b.monthlyInterest + b.principal * 0.15);
  }
};

/* ---------- Utilities ---------- */
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatCurrency(a) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(a || 0);
}

function formatDate(d) {
  return d ? parseDate(d).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }) : 'N/A';
}

function generateTicketCode() {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const existing = store.getState().tickets.map((t) => t.id);
  let id;
  do {
    let r = '';
    for (let i = 0; i < 4; i++) r += c[Math.floor(Math.random() * c.length)];
    id = `PWN-2026-${r}`;
  } while (existing.includes(id));
  return id;
}

function showToast(m, t = 'info') {
  let e = document.getElementById('toast-container');
  if (!e) {
    e = document.createElement('div');
    e.id = 'toast-container';
    e.className = 'toast-container';
    document.body.appendChild(e);
  }
  const x = document.createElement('div');
  x.className = `toast ${t}`;
  x.innerHTML = `<span>${t === 'success' ? '✅' : t === 'danger' ? '⚠️' : 'ℹ️'}</span><div>${esc(m)}</div>`;
  e.appendChild(x);
  setTimeout(() => {
    x.style.opacity = '0';
    setTimeout(() => x.remove(), 300);
  }, 4000);
}

function getBadge(s) {
  const cls = { ACTIVE: 'badge-active', MATURED: 'badge-matured', FORECLOSED: 'badge-foreclosed', REDEEMED: 'badge-redeemed' };
  const label = { ACTIVE: 'ACTIVE', MATURED: 'MATURED / GRACE', FORECLOSED: 'FORECLOSED', REDEEMED: 'REDEEMED' };
  return `<span class="badge ${cls[s] || 'badge-active'}"><span class="badge-dot"></span>${label[s] || esc(s)}</span>`;
}

function branchTickets() {
  const s = store.getState();
  return s.tickets.filter((t) => t.branchId === s.currentBranch);
}

/* ---------- Status automation ---------- */
function runSystemStateAudit() {
  const s = store.getState();
  const d = parseDate(s.systemDate);
  let changed = false;
  s.tickets.forEach((t) => {
    if (['REDEEMED', 'FORECLOSED'].includes(t.status)) return;
    if (d > parseDate(t.graceExpiryDate)) {
      t.status = 'FORECLOSED';
      changed = true;
      if (!s.auctionListings.find((a) => a.ticketId === t.id)) {
        s.auctionListings.push({
          id: `AUC-${Math.floor(1000 + Math.random() * 9000)}`,
          ticketId: t.id,
          itemTitle: t.itemTitle,
          category: t.category,
          specs: t.specs,
          askingPrice: FinanceEngine.calculateLiquidationPrice(t),
          condition: t.condition,
          appraisalDate: t.issueDate,
          status: 'AVAILABLE'
        });
      }
      store.logAudit('AUTO_FORECLOSURE', `Ticket ${t.id} foreclosed`);
    } else if (d > parseDate(t.maturityDate) && t.status === 'ACTIVE') {
      t.status = 'MATURED';
      changed = true;
      store.logAudit('STATUS_UPDATE', `Ticket ${t.id} matured`);
    }
  });
  if (changed) store.save();
}

function updateBadges() {
  const s = store.getState();
  const atRisk = document.getElementById('badge-at-risk');
  const auction = document.getElementById('badge-auction');
  if (atRisk) atRisk.textContent = branchTickets().filter((t) => t.status === 'MATURED').length || '';
  if (auction) auction.textContent = s.auctionListings.filter((a) => a.status === 'AVAILABLE').length || '';
}

/* ---------- Views ---------- */
function renderDashboard() {
  const s = store.getState();
  const active = branchTickets().filter((t) => t.status === 'ACTIVE' || t.status === 'MATURED');
  const totalPrincipal = active.reduce((acc, t) => acc + t.principal, 0);
  const totalFees = active.reduce((acc, t) => acc + FinanceEngine.calculateBreakdown(t).totalInterestAndFees, 0);
  const totalAppraised = active.reduce((acc, t) => acc + t.appraisalValue, 0);
  const atRisk = active.filter((t) => t.status === 'MATURED');
  const foreclosed = branchTickets().filter((t) => t.status === 'FORECLOSED');
  const redeemed = branchTickets().filter((t) => t.status === 'REDEEMED');
  const today = new Date(s.systemDate + 'T00:00:00Z');

  const catMap = {};
  active.forEach((t) => {
    if (!catMap[t.category]) catMap[t.category] = { count: 0, principal: 0 };
    catMap[t.category].count += 1;
    catMap[t.category].principal += t.principal;
  });
  const maturingSoon = active.filter((t) => {
    const m = new Date(t.maturityDate + 'T00:00:00Z');
    const diff = Math.ceil((m - today) / 86400000);
    return diff <= 30 && diff > 0 && t.status === 'ACTIVE';
  }).slice(0, 5);
  const recentLogs = s.auditLogs.slice(0, 6);
  const branchName = s.branches.find((b) => b.id === s.currentBranch)?.name;

  document.getElementById('main-view').innerHTML = `
    <section class="dash-hero">
      <div class="dash-hero-band">
        <div>
          <h2 class="dash-hero-title">📊 Executive Operations Center</h2>
          <p class="dash-hero-sub">Live financial pulse of ${esc(branchName)}</p>
        </div>
        <div class="dash-hero-meta">
          <div class="meta-value">${formatCurrency(totalPrincipal)}</div>
          <div class="meta-label">Active Capital</div>
        </div>
        <div class="dash-hero-meta">
          <div class="meta-value">${formatCurrency(totalFees)}</div>
          <div class="meta-label">Fees & Interest Owed</div>
        </div>
        <div class="dash-hero-actions">
          <button class="btn btn-primary" onclick="switchView('intake')">+ New Intake</button>
          <button class="btn btn-secondary" onclick="switchView('payments')">Payments</button>
        </div>
      </div>
    </section>

    <div class="dash-status-wrap">
      <div class="dash-status-title">Portfolio Status Breakdown</div>
      <div class="dash-status-row">
        <div class="dash-status-item active">
          <div class="stat-name">Active</div>
          <div class="stat-value">${active.filter((t)=>t.status==='ACTIVE').length}</div>
          <div class="stat-sub">Current loans</div>
        </div>
        <div class="dash-status-item matured">
          <div class="stat-name">Matured</div>
          <div class="stat-value">${atRisk.length}</div>
          <div class="stat-sub">Past maturity, grace period</div>
        </div>
        <div class="dash-status-item foreclosed">
          <div class="stat-name">Foreclosed</div>
          <div class="stat-value">${foreclosed.length}</div>
          <div class="stat-sub">Queued for liquidation</div>
        </div>
        <div class="dash-status-item redeemed">
          <div class="stat-name">Redeemed</div>
          <div class="stat-value">${redeemed.length}</div>
          <div class="stat-sub">Repaid & released</div>
        </div>
      </div>
    </div>

    <div class="dash-kpi-grid">
      <div class="dash-kpi clickable" onclick="switchView('payments')">
        <div class="dash-kpi-band success"></div>
        <div class="dash-kpi-body">
          <div class="dash-kpi-left">
            <div class="kpi-label">Active Loan Capital</div>
            <div class="kpi-value">${formatCurrency(totalPrincipal)}</div>
            <div class="kpi-sub">${active.length} loans outstanding</div>
          </div>
          <div class="dash-kpi-right"><div class="kpi-icon">💵</div></div>
        </div>
      </div>
      <div class="dash-kpi clickable" onclick="switchView('payments')">
        <div class="dash-kpi-band info"></div>
        <div class="dash-kpi-body">
          <div class="dash-kpi-left">
            <div class="kpi-label">Accrued Fees Owed</div>
            <div class="kpi-value">${formatCurrency(totalFees)}</div>
            <div class="kpi-sub">Due from borrowers today</div>
          </div>
          <div class="dash-kpi-right"><div class="kpi-icon">📈</div></div>
        </div>
      </div>
      <div class="dash-kpi clickable" onclick="switchView('foreclosure')">
        <div class="dash-kpi-band warning"></div>
        <div class="dash-kpi-body">
          <div class="dash-kpi-left">
            <div class="kpi-label">At-Risk / Past Maturity</div>
            <div class="kpi-value">${atRisk.length + foreclosed.length}</div>
            <div class="kpi-sub">${atRisk.length} matured · ${foreclosed.length} foreclosed</div>
          </div>
          <div class="dash-kpi-right"><div class="kpi-icon">⚠️</div></div>
        </div>
      </div>
      <div class="dash-kpi clickable" onclick="switchView('vault')">
        <div class="dash-kpi-band indigo"></div>
        <div class="dash-kpi-body">
          <div class="dash-kpi-left">
            <div class="kpi-label">Vault Inventory Value</div>
            <div class="kpi-value">${formatCurrency(totalAppraised)}</div>
            <div class="kpi-sub">${active.length} items in custody</div>
          </div>
          <div class="dash-kpi-right"><div class="kpi-icon">🔒</div></div>
        </div>
      </div>
    </div>

    <div class="dash-sections">
      <div class="dash-section">
        <div class="dash-section-header">
          <div class="dash-section-title">📊 Portfolio by Category</div>
        </div>
        <div class="dash-section-body">
          <div class="dash-donut-wrap">
            ${Object.keys(catMap).length > 0 ? `
            <svg class="dash-donut-svg" viewBox="0 0 100 100">
              <circle class="dash-donut-bg" cx="50" cy="50" r="43"></circle>
            </svg>
            <div class="dash-donut-center">
              <div class="dash-donut-total">${formatCurrency(totalPrincipal)}</div>
              <div class="dash-donut-label">Total Exposure</div>
            </div>
            <div class="dash-donut-legend">
              ${Object.entries(catMap).map(([cat,d])=>{
                const pct = totalPrincipal ? Math.round((d.principal/totalPrincipal)*100) : 0;
                return `<div class="dash-donut-leg"><div class="dash-donut-leg-dot" style="background:#6366f1"></div><span>${esc(cat)}</span> <span style="color:var(--text-dim)">${pct}%</span></div>`;
              }).join('')}
            </div>` : `<div class="dash-donut-empty">No loan data</div>`}
          </div>
        </div>
      </div>

      <div class="dash-section">
        <div class="dash-section-header">
          <div class="dash-section-title">⚠️ Attention Needed</div>
        </div>
        <div class="dash-section-body">
          <table class="dash-mini-table">
            <thead>
              <tr>
                <th style="width:40%">Ticket</th>
                <th style="width:28%">Customer</th>
                <th style="width:14%">Left</th>
                <th style="width:18%">Due</th>
              </tr>
            </thead>
            <tbody>
              ${maturingSoon.map((t)=>{
                const m=new Date(t.maturityDate+'T00:00:00Z');
                const diff=Math.ceil((m-today)/86400000);
                const b=FinanceEngine.calculateBreakdown(t);
                return `<tr>
                  <td><div class="dash-ticket-code">${esc(t.id)}</div></td>
                  <td style="font-size:0.78rem">${esc(t.customerName)}</td>
                  <td><div class="dash-time-left">${diff} day${diff!==1?'s':''}</div></td>
                  <td><div class="dash-due">${formatCurrency(b.totalRedemption)}</div></td>
                </tr>`;
              }).join('') || `<tr><td colspan="4" class="dash-empty">No tickets maturing soon</td></tr>`}
            </tbody>
          </table>
          <div style="margin-top:0.75rem;padding-top:0.75rem;border-top:1px solid rgba(255,255,255,0.06)">
            <button class="dash-btn-small" onclick="switchView('payments')">View All Payments</button>
          </div>
        </div>
      </div>
    </div>

    <div class="dash-sections">
      <div class="dash-section">
        <div class="dash-section-header">
          <div class="dash-section-title">📋 Active Ticket Register</div>
        </div>
        <div class="dash-section-body" style="padding:0">
          <table class="dash-mini-table">
            <thead>
              <tr>
                <th style="width:22%">Ticket</th>
                <th style="width:24%">Customer</th>
                <th style="width:22%">Principal</th>
                <th style="width:22%">Owed Today</th>
                <th style="width:10%">Status</th>
              </tr>
            </thead>
            <tbody>
              ${active.slice(0,8).map((t)=>{
                const b=FinanceEngine.calculateBreakdown(t);
                return `<tr>
                  <td><div class="dash-ticket-code">${esc(t.id)}</div></td>
                  <td style="font-size:0.78rem">${esc(t.customerName)}</td>
                  <td style="font-family:var(--font-mono);font-size:0.78rem">${formatCurrency(t.principal)}</td>
                  <td style="font-family:var(--font-mono);font-size:0.78rem;font-weight:700">${formatCurrency(b.totalRedemption)}</td>
                  <td>${getBadge(t.status)}</td>
                </tr>`;
              }).join('') || `<tr><td colspan="5" class="dash-empty">No active loans</td></tr>`}
            </tbody>
          </table>
          ${active.length>8?`<div style="padding:0.5rem 1rem;color:var(--text-dim);font-size:0.75rem">Showing 8 of ${active.length} tickets</div>`:''}
        </div>
      </div>

      <div class="dash-section">
        <div class="dash-section-header">
          <div class="dash-section-title">📜 Recent Activity</div>
        </div>
        <div class="dash-section-body">
          <table class="dash-mini-table">
            <thead>
              <tr>
                <th style="width:26%">When</th>
                <th style="width:30%">User</th>
                <th style="width:22%">Action</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              ${recentLogs.map((x)=>`<tr>
                <td style="font-family:var(--font-mono);font-size:0.7rem;color:var(--text-dim)">${x.timestamp}</td>
                <td style="font-size:0.78rem">${esc(x.user)}</td>
                <td style="font-weight:600;color:var(--accent-indigo);font-size:0.78rem">${esc(x.action)}</td>
                <td style="font-size:0.78rem">${esc(x.details)}</td>
              </tr>`).join('') || `<tr><td colspan="4" class="dash-empty">No activity yet</td></tr>`}
            </tbody>
          </table>
          <div style="margin-top:0.75rem;padding-top:0.75rem;border-top:1px solid rgba(255,255,255,0.06);text-align:center">
            <button class="dash-btn-small" onclick="switchView('audit')">Full Audit Log</button>
          </div>
        </div>
      </div>
    </div>

    <section class="dash-section" style="background:transparent;border:none;box-shadow:none;">
      <div class="dash-section-header">
        <div class="dash-section-title">🚀 Quick Actions</div>
      </div>
      <div class="dash-section-body">
        <div class="dash-quick-grid">
          <button class="dash-quick-btn" onclick="switchView('intake')"><div class="dash-q-icon">📥</div>New Intake</button>
          <button class="dash-quick-btn" onclick="switchView('payments')"><div class="dash-q-icon">💳</div>Payments</button>
          <button class="dash-quick-btn" onclick="switchView('vault')"><div class="dash-q-icon">🔒</div>Vault</button>
          <button class="dash-quick-btn" onclick="switchView('foreclosure')"><div class="dash-q-icon">📉</div>Foreclosure</button>
          <button class="dash-quick-btn" onclick="switchView('auction')"><div class="dash-q-icon">🏛️</div>Auction</button>
          <button class="dash-quick-btn" onclick="switchView('track')"><div class="dash-q-icon">🔍</div>Track Ticket</button>
          <button class="dash-quick-btn" onclick="switchView('audit')"><div class="dash-q-icon">📜</div>Audit Log</button>
        </div>
      </div>
    </section>

  `;
}

function renderIntake() {
  document.getElementById('main-view').innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h1>New Asset Intake & Appraisal</h1>
        <p>Complete physical inspection and staging to generate pawn ticket</p>
      </div>
    </div>

    <div class="card-panel">
      <div class="panel-title">👤 Customer Information</div>
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Full Name</label>
          <input type="text" id="in-name" class="form-control" placeholder="John Doe">
        </div>
        <div class="form-group">
          <label class="form-label">Govt ID Number</label>
          <input type="text" id="in-id" class="form-control" placeholder="DL / Passport #">
        </div>
        <div class="form-group">
          <label class="form-label">Contact Number</label>
          <input type="text" id="in-contact" class="form-control" placeholder="+1 (555) 000-0000">
        </div>
      </div>
    </div>

    <div class="card-panel">
      <div class="panel-title">📦 Collateral Details & Valuation</div>
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Item Category</label>
          <select id="in-category" class="form-control" onchange="calcCap()">
            <option value="Jewelry">Jewelry (70% Cap)</option>
            <option value="Consumer Electronics">Consumer Electronics (50% Cap)</option>
            <option value="Vehicle/Land Title">Vehicle/Land Title (65% Cap)</option>
            <option value="Luxury Goods">Luxury Goods (60% Cap)</option>
          </select>
        </div>
        <div class="form-group full-width">
          <label class="form-label">Item Title / Description</label>
          <input type="text" id="in-title" class="form-control" placeholder="e.g. 2024 iPhone 15 Pro Max 256GB">
        </div>
        <div class="form-group">
          <label class="form-label">Physical Condition (1-10)</label>
          <input type="number" id="in-condition" class="form-control" value="10" min="1" max="10" step="0.5">
        </div>
        <div class="form-group">
          <label class="form-label">Appraisal Market Value ($)</label>
          <input type="number" id="in-value" class="form-control" value="0" min="0" oninput="calcCap()">
        </div>
        <div class="form-group">
          <label class="form-label">Loan Amount Requested ($)</label>
          <input type="number" id="in-loan" class="form-control" value="0" min="0" oninput="updateInterestPreview()">
        </div>
      </div>
      <div class="valuation-summary-box">
        <div class="val-row"><span class="val-label">Calculated Loan Cap:</span><span class="val-value highlight" id="disp-cap">$0.00</span></div>
        <div class="val-row"><span class="val-label">Estimated Monthly Interest:</span><span class="val-value" id="disp-int">$0.00</span></div>
      </div>
    </div>

    <div class="card-panel">
      <div class="panel-title">🔒 Physical Vault Staging</div>
      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Vault ID</label>
          <input type="text" id="in-vault" class="form-control" value="VLT-01">
        </div>
        <div class="form-group">
          <label class="form-label">Shelf Code</label>
          <input type="text" id="in-shelf" class="form-control" value="SH-01">
        </div>
        <div class="form-group">
          <label class="form-label">Bin Number</label>
          <input type="text" id="in-bin" class="form-control" value="BIN-01">
        </div>
      </div>
    </div>

    <div style="display:flex;justify-content:flex-end;gap:1rem;margin-top:1rem">
      <button class="btn btn-secondary" onclick="switchView('dashboard')">Cancel</button>
      <button class="btn btn-primary" onclick="submitIntake()">Generate Ticket & Finalize Intake</button>
    </div>
  `;
  calcCap();
}

function currentCap() {
  const c = document.getElementById('in-category').value;
  const v = parseFloat(document.getElementById('in-value').value) || 0;
  return FinanceEngine.calculateCap(c, v, store.getState().currentRole === 'MANAGER');
}

function updateInterestPreview() {
  const loan = parseFloat(document.getElementById('in-loan').value) || 0;
  document.getElementById('disp-int').textContent = formatCurrency(loan * 0.035);
}

function calcCap() {
  const cap = currentCap();
  document.getElementById('disp-cap').textContent = formatCurrency(cap);
  document.getElementById('in-loan').value = cap;
  updateInterestPreview();
}

function submitIntake() {
  const name = document.getElementById('in-name').value.trim();
  const title = document.getElementById('in-title').value.trim();
  const val = parseFloat(document.getElementById('in-value').value);
  const loan = parseFloat(document.getElementById('in-loan').value);

  if (!name || !title || isNaN(val) || val <= 0 || isNaN(loan) || loan <= 0) {
    showToast('Please fill in name, item title, value and loan amount', 'danger');
    return;
  }
  const cap = currentCap();
  if (loan > cap) {
    showToast(`Loan exceeds the allowed cap of ${formatCurrency(cap)}`, 'danger');
    return;
  }

  const s = store.getState();
  const id = generateTicketCode();
  const iss = s.systemDate;
  const category = document.getElementById('in-category').value;

  store.update((st) => st.tickets.unshift({
    id,
    customerName: name,
    govtId: document.getElementById('in-id').value.trim(),
    contact: document.getElementById('in-contact').value.trim(),
    category,
    itemTitle: title,
    condition: parseFloat(document.getElementById('in-condition').value) || 0,
    specs: 'Physical Appraisal Conducted',
    appraisalValue: val,
    principalCap: FinanceEngine.calculateCap(category, val),
    principal: loan,
    issueDate: iss,
    maturityDate: addDays(iss, 30),
    graceExpiryDate: addDays(iss, 90),
    status: 'ACTIVE',
    branchId: s.currentBranch,
    vault: {
      vaultId: document.getElementById('in-vault').value.trim(),
      shelf: document.getElementById('in-shelf').value.trim(),
      bin: document.getElementById('in-bin').value.trim()
    },
    paymentHistory: [{ date: iss, type: 'INTAKE', amount: loan, note: 'Loan Disbursement' }]
  }));

  store.logAudit('TICKET_CREATED', `Ticket ${id} issued to ${name} for ${formatCurrency(loan)}`);
  showToast(`Ticket ${id} created successfully`, 'success');
  switchView('dashboard');
}

function renderPayments() {
  const active = branchTickets().filter((x) => x.status === 'ACTIVE' || x.status === 'MATURED');

  document.getElementById('main-view').innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h1>Payment & Renewal Center</h1>
        <p>Process interest renewals and loan redemptions</p>
      </div>
    </div>

    <div class="card-panel">
      <div class="table-responsive">
        <table class="data-table">
          <thead>
            <tr><th>Ticket Code</th><th>Customer</th><th>Item</th><th>Maturity</th><th>Due Today</th><th>Action</th></tr>
          </thead>
          <tbody>
            ${active.map((x) => {
              const b = FinanceEngine.calculateBreakdown(x);
              return `
                <tr>
                  <td><code style="font-family:var(--font-mono);color:#818cf8">${esc(x.id)}</code></td>
                  <td>${esc(x.customerName)}</td>
                  <td>${esc(x.itemTitle)}</td>
                  <td>${formatDate(x.maturityDate)}</td>
                  <td style="font-weight:700">${formatCurrency(b.totalRedemption)}</td>
                  <td><button class="btn btn-primary btn-sm" onclick="openPaymentModal('${esc(x.id)}')">Process Payment</button></td>
                </tr>`;
            }).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--text-dim);padding:2rem">No loans awaiting payment</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function openPaymentModal(ticketId) {
  const t = store.getState().tickets.find((x) => x.id === ticketId);
  if (!t) return;
  const b = FinanceEngine.calculateBreakdown(t);

  document.getElementById('modal-title').textContent = `Process Payment: ${t.id}`;
  document.getElementById('modal-body').innerHTML = `
    <div style="margin-bottom:1.5rem;padding:1rem;background:rgba(255,255,255,0.03);border-radius:8px">
      <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:0.5rem">CUSTOMER: <strong>${esc(t.customerName)}</strong></div>
      <div style="font-size:1.1rem;font-weight:700">${esc(t.itemTitle)}</div>
      ${b.lateDays ? `<div style="font-size:0.8rem;color:var(--status-matured-fg);margin-top:0.5rem">${b.lateDays} day(s) past maturity - late penalty ${formatCurrency(b.latePenalties)} included</div>` : ''}
    </div>

    <div class="form-grid">
      <div class="form-group">
        <label class="form-label">Principal Balance</label>
        <input type="text" class="form-control" readonly value="${formatCurrency(b.principal)}">
      </div>
      <div class="form-group">
        <label class="form-label">Accrued Interest & Fees</label>
        <input type="text" class="form-control" readonly value="${formatCurrency(b.totalInterestAndFees)}">
      </div>
      <div class="form-group full-width" style="margin-top:0.5rem">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:1rem;background:var(--bg-primary);border:1px solid var(--accent-indigo);border-radius:8px">
          <span style="font-weight:600">TOTAL REDEMPTION DUE</span>
          <span style="font-size:1.5rem;font-weight:800;color:#38bdf8">${formatCurrency(b.totalRedemption)}</span>
        </div>
      </div>
    </div>

    <div style="margin-top:1.5rem">
      <label class="form-label">Payment Action</label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0.75rem;margin-top:0.5rem">
        <button class="btn btn-secondary" onclick="selectPaymentType('RENEWAL',${b.totalInterestAndFees})">Interest Renewal Only<br><small>(${formatCurrency(b.totalInterestAndFees)})</small></button>
        <button class="btn btn-primary" onclick="selectPaymentType('REDEMPTION',${b.totalRedemption})">Full Redemption<br><small>(${formatCurrency(b.totalRedemption)})</small></button>
      </div>
    </div>

    <div id="payment-confirm-area" style="display:none;margin-top:1.5rem;padding-top:1.5rem;border-top:1px solid var(--border-color)">
      <div class="form-group">
        <label class="form-label">Amount Collected ($)</label>
        <input type="number" id="pay-amount" class="form-control" style="font-size:1.25rem;font-weight:700" step="0.01">
      </div>
      <input type="hidden" id="pay-type">
      <input type="hidden" id="pay-required">
    </div>
  `;

  document.getElementById('modal-footer').innerHTML = `
    <button class="btn btn-secondary" onclick="closeModal()">Cancel</button>
    <button class="btn btn-success" id="btn-submit-payment" style="display:none" onclick="processPayment('${esc(t.id)}')">Confirm & Print Receipt</button>
  `;
  document.getElementById('modal-overlay').classList.add('active');
}

function selectPaymentType(type, amt) {
  const rounded = Math.round(amt * 100) / 100;
  document.getElementById('pay-type').value = type;
  document.getElementById('pay-required').value = rounded;
  document.getElementById('pay-amount').value = rounded;
  document.getElementById('payment-confirm-area').style.display = 'block';
  document.getElementById('btn-submit-payment').style.display = 'inline-flex';
}

function processPayment(ticketId) {
  const type = document.getElementById('pay-type').value;
  const amt = parseFloat(document.getElementById('pay-amount').value);
  const required = parseFloat(document.getElementById('pay-required').value);
  const s = store.getState();
  const idx = s.tickets.findIndex((x) => x.id === ticketId);
  if (idx === -1 || !type) return;

  if (isNaN(amt) || amt + 0.001 < required) {
    showToast(`Amount collected must be at least ${formatCurrency(required)}`, 'danger');
    return;
  }

  store.update((st) => {
    const t = st.tickets[idx];
    t.paymentHistory.push({
      date: st.systemDate,
      type,
      amount: amt,
      note: type === 'RENEWAL' ? 'Monthly Interest Extension' : 'Full Loan Redemption'
    });

    if (type === 'REDEMPTION') {
      t.status = 'REDEEMED';
      t.vault.status = 'RELEASED_TO_OWNER';
    } else {
      // Extend 30 days from whichever is later: current maturity or today
      const base = parseDate(st.systemDate) > parseDate(t.maturityDate) ? st.systemDate : t.maturityDate;
      t.maturityDate = addDays(base, 30);
      t.graceExpiryDate = addDays(t.maturityDate, 60);
      t.status = 'ACTIVE';
    }
  });

  store.logAudit('PAYMENT_PROCESSED', `${type} for ${ticketId} - ${formatCurrency(amt)}`);
  showToast(`Payment of ${formatCurrency(amt)} processed successfully`, 'success');
  showReceipt(ticketId, type, amt);
  renderApp();
}

function showReceipt(ticketId, type, amt) {
  const t = store.getState().tickets.find((x) => x.id === ticketId);
  document.getElementById('modal-title').textContent = 'Payment Receipt';
  document.getElementById('modal-body').innerHTML = `
    <div class="receipt-card">
      <div class="receipt-header">
        <div class="receipt-title">OmniVault Micro-Lend</div>
        <div class="receipt-ticket-code">${esc(t.id)}</div>
        <div>${formatDate(store.getState().systemDate)}</div>
      </div>
      <div class="receipt-row"><span>Customer</span><span>${esc(t.customerName)}</span></div>
      <div class="receipt-row"><span>Item</span><span>${esc(t.itemTitle)}</span></div>
      <div class="receipt-row"><span>Transaction</span><span>${type === 'RENEWAL' ? 'Interest Renewal' : 'Full Redemption'}</span></div>
      <div class="receipt-row"><span>New Maturity</span><span>${type === 'RENEWAL' ? formatDate(t.maturityDate) : 'N/A - Closed'}</span></div>
      <div class="receipt-row bold"><span>Amount Paid</span><span>${formatCurrency(amt)}</span></div>
    </div>
  `;
  document.getElementById('modal-footer').innerHTML = `<button class="btn btn-primary" onclick="closeModal()">Done</button>`;
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('active');
}

function renderVault() {
  const tickets = branchTickets().filter((x) => x.status !== 'REDEEMED');

  document.getElementById('main-view').innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h1>Physical Vault Inventory</h1>
        <p>Current high-security storage occupancy and asset locations</p>
      </div>
    </div>

    <div class="table-responsive">
      <table class="data-table">
        <thead>
          <tr><th>Location Code</th><th>Item</th><th>Ticket</th><th>Maturity</th><th>Status</th></tr>
        </thead>
        <tbody>
          ${tickets.map((x) => `
            <tr>
              <td><code style="background:var(--bg-primary);padding:0.2rem 0.5rem;border-radius:4px;color:#10b981">${esc(x.vault.vaultId)} / ${esc(x.vault.shelf)} / ${esc(x.vault.bin)}</code></td>
              <td>${esc(x.itemTitle)}</td>
              <td><code style="font-family:var(--font-mono);color:var(--text-muted)">${esc(x.id)}</code></td>
              <td>${formatDate(x.maturityDate)}</td>
              <td>${getBadge(x.status)}</td>
            </tr>
          `).join('') || '<tr><td colspan="5" style="text-align:center;color:var(--text-dim);padding:2rem">Vault is empty</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderForeclosure() {
  const s = store.getState();
  const foreclosed = branchTickets().filter((x) => x.status === 'FORECLOSED');

  document.getElementById('main-view').innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h1>Defaults & Foreclosure Queue</h1>
        <p>Items passed grace period and transferred to liquidation</p>
      </div>
    </div>

    <div class="table-responsive">
      <table class="data-table">
        <thead>
          <tr><th>Ticket</th><th>Customer</th><th>Item</th><th>Principal</th><th>Foreclosure Date</th><th>Liquidation Price</th></tr>
        </thead>
        <tbody>
          ${foreclosed.map((x) => {
            const auc = s.auctionListings.find((a) => a.ticketId === x.id);
            return `
              <tr>
                <td><code style="font-family:var(--font-mono)">${esc(x.id)}</code></td>
                <td>${esc(x.customerName)}</td>
                <td>${esc(x.itemTitle)}</td>
                <td>${formatCurrency(x.principal)}</td>
                <td>${formatDate(x.graceExpiryDate)}</td>
                <td style="font-weight:700;color:#38bdf8">${auc ? formatCurrency(auc.askingPrice) : 'PENDING'}</td>
              </tr>`;
          }).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--text-dim);padding:2rem">No defaulted loans in queue</td></tr>'}
        </tbody>
      </table>
    </div>
  `;
}

function renderAuction() {
  const available = store.getState().auctionListings.filter((x) => x.status === 'AVAILABLE');

  document.getElementById('main-view').innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h1>Public Liquidation Auction</h1>
        <p>Direct secondary market for unredeemed collateral assets</p>
      </div>
    </div>

    <div class="auction-grid">
      ${available.map((x) => `
        <div class="auction-card">
          <div class="auction-img-placeholder"><span>📦</span><div class="auction-badge-cat">${esc(x.category)}</div></div>
          <div class="auction-content">
            <h3 class="auction-item-title">${esc(x.itemTitle)}</h3>
            <p class="auction-specs">${esc(x.specs)}</p>
            <div class="auction-price-tag">
              <div style="font-size:0.75rem;color:var(--text-dim);text-transform:uppercase;font-weight:700">Asking Price</div>
              <div class="auction-price-val">${formatCurrency(x.askingPrice)}</div>
            </div>
            <button class="btn btn-primary btn-sm" style="margin-top:1.25rem;width:100%" onclick="showToast('Inquiry sent to branch manager','info')">Inquire / Reserve</button>
          </div>
        </div>
      `).join('') || '<div style="padding:3rem;text-align:center;color:var(--text-dim);grid-column:1/-1">No items currently available for auction</div>'}
    </div>
  `;
}

function renderTrack() {
  document.getElementById('main-view').innerHTML = `
    <div class="track-hero">
      <h1 style="font-size:2rem;font-weight:800;margin-bottom:0.5rem">Ticket Status Verification</h1>
      <p style="color:var(--text-muted)">Securely check your loan balance and maturity status</p>
      <div class="track-search-box">
        <input type="text" id="track-code" class="form-control track-search-input" placeholder="ENTER TICKET CODE (E.G. PWN-2026-X892)" onkeydown="if(event.key==='Enter')lookupTicket()">
        <button class="btn btn-primary" onclick="lookupTicket()">Search Ledger</button>
      </div>
    </div>
    <div id="track-results"></div>
  `;
}

function lookupTicket() {
  const code = document.getElementById('track-code').value.trim().toUpperCase();
  const s = store.getState();
  const t = s.tickets.find((x) => x.id === code);
  const r = document.getElementById('track-results');

  if (!t) {
    r.innerHTML = `<div style="text-align:center;color:#ef4444;padding:2rem">No ticket found matching "${esc(code)}". Please verify the code on your receipt.</div>`;
    return;
  }

  const b = FinanceEngine.calculateBreakdown(t);
  const isOverdue = parseDate(s.systemDate) > parseDate(t.maturityDate);

  r.innerHTML = `
    <div class="card-panel">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:1.5rem">
        <div>
          <h2 style="font-size:1.5rem;font-weight:800">${esc(t.id)}</h2>
          <div style="color:var(--text-dim);font-size:0.85rem">Issued on ${formatDate(t.issueDate)}</div>
        </div>
        ${getBadge(t.status)}
      </div>

      <div class="form-grid">
        <div class="form-group">
          <label class="form-label">Principal Amount</label>
          <div style="font-size:1.25rem;font-weight:700">${formatCurrency(b.principal)}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Accumulated Fees</label>
          <div style="font-size:1.25rem;font-weight:700;color:#f59e0b">${formatCurrency(b.totalInterestAndFees)}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Current Redemption Total</label>
          <div style="font-size:1.5rem;font-weight:800;color:#38bdf8">${formatCurrency(b.totalRedemption)}</div>
        </div>
      </div>

      <div style="margin-top:2rem;padding:1.5rem;background:rgba(15,23,42,0.6);border-radius:12px;border:1px solid var(--border-color)">
        <h4 style="margin-bottom:1rem;text-transform:uppercase;font-size:0.8rem;letter-spacing:0.05em">Timeline & Deadlines</h4>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:2rem">
          <div>
            <div style="font-size:0.75rem;color:var(--text-dim)">MATURITY DATE</div>
            <div style="font-weight:700;color:${isOverdue ? '#ef4444' : 'inherit'}">${formatDate(t.maturityDate)}</div>
          </div>
          <div>
            <div style="font-size:0.75rem;color:var(--text-dim)">GRACE PERIOD EXPIRES</div>
            <div style="font-weight:700">${formatDate(t.graceExpiryDate)}</div>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderAudit() {
  const logs = store.getState().auditLogs;

  document.getElementById('main-view').innerHTML = `
    <div class="view-header">
      <div class="view-title-group">
        <h1>System Audit Trail</h1>
        <p>Immutable log of all financial transactions and status changes</p>
      </div>
    </div>

    <div class="card-panel">
      <div class="table-responsive">
        <table class="data-table">
          <thead><tr><th>Timestamp</th><th>User / Entity</th><th>Action</th><th>Details</th></tr></thead>
          <tbody>
            ${logs.map((x) => `
              <tr>
                <td style="color:var(--text-dim);white-space:nowrap">${esc(x.timestamp)}</td>
                <td><span class="badge" style="background:rgba(255,255,255,0.05)">${esc(x.user)}</span></td>
                <td><strong style="color:#38bdf8">${esc(x.action)}</strong></td>
                <td>${esc(x.details)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

/* ---------- Navigation & app shell ---------- */
function setActiveNav(view) {
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === view));
}

function switchView(view) {
  setActiveNav(view);
  renderApp();
}

function applyRoleToNav(role) {
  document.querySelectorAll('.nav-item').forEach((b) => {
    b.style.display = role === 'PUBLIC' && !PUBLIC_VIEWS.includes(b.dataset.view) ? 'none' : '';
  });
}

function renderApp() {
  runSystemStateAudit();
  const s = store.getState();

  const simInput = document.getElementById('sim-date-input');
  const branchSel = document.getElementById('branch-selector');
  const roleSel = document.getElementById('role-selector');
  if (simInput) simInput.value = s.systemDate;
  if (branchSel) branchSel.value = s.currentBranch;
  if (roleSel) roleSel.value = s.currentRole;

  applyRoleToNav(s.currentRole);

  let view = document.querySelector('.nav-item.active')?.dataset.view || 'dashboard';
  if (s.currentRole === 'PUBLIC' && !PUBLIC_VIEWS.includes(view)) {
    view = 'track';
    setActiveNav(view);
  }

  switch (view) {
    case 'dashboard': renderDashboard(); break;
    case 'intake': renderIntake(); break;
    case 'vault': renderVault(); break;
    case 'payments': renderPayments(); break;
    case 'foreclosure': renderForeclosure(); break;
    case 'auction': renderAuction(); break;
    case 'track': renderTrack(); break;
    case 'audit': renderAudit(); break;
  }
  updateBadges();
}

function init() {
  const simInput = document.getElementById('sim-date-input');
  const branchSel = document.getElementById('branch-selector');
  const roleSel = document.getElementById('role-selector');
  const advanceBtn = document.getElementById('advance-date');
  const resetBtn = document.getElementById('reset-date');

  const setDate = (d) => {
    store.update((st) => { st.systemDate = d; });
    renderApp();
  };

  simInput.addEventListener('change', (e) => { if (e.target.value) setDate(e.target.value); });

  advanceBtn.addEventListener('click', () => {
    const next = addDays(store.getState().systemDate, 30);
    setDate(next);
    showToast(`Date advanced to ${next}`);
  });

  resetBtn.addEventListener('click', () => {
    setDate(todayStr());
    showToast('Date reset to today');
  });

  branchSel.addEventListener('change', (e) => {
    store.update((st) => { st.currentBranch = e.target.value; });
    renderApp();
  });

  roleSel.addEventListener('change', (e) => {
    store.update((st) => { st.currentRole = e.target.value; });
    renderApp();
  });

  document.querySelectorAll('.nav-item').forEach((b) => {
    b.addEventListener('click', () => switchView(b.dataset.view));
  });

  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });

  renderApp();
}

document.addEventListener('DOMContentLoaded', init);
