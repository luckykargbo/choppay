/**
 * ChopPay Sierra Leone — Dedicated Web Admin Panel (Username & Password Auth)
 * Served directly from Convex Cloud (`GET /admin`).
 *
 * SECURITY:
 * - Zero Google OAuth dependency on Web Admin (eliminates origin_mismatch blocks).
 * - Authenticates via PBKDF2-SHA256 salted credentials + HttpOnly; Secure; SameSite=Strict cookies.
 * - Brute-force lockout (5 attempts / 15 min) + instant Change Password inside the panel.
 * - Zero secrets embedded in HTML or client JavaScript.
 */
export function renderChopPayAdminPortalHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ChopPay Sierra Leone — Administrator Web Panel</title>
  <style>
    :root {
      --green: #1EB53A;
      --dark-green: #086B32;
      --soft-green: #EAF6ED;
      --bg: #F5FAF6;
      --card: #FFFFFF;
      --border: #E0ECE2;
      --text: #15241A;
      --muted: #586B5E;
      --danger: #C62828;
      --danger-bg: #FDECEC;
      --warn: #B26A00;
      --warn-bg: #FFF5E0;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
    }
    header {
      background: var(--card);
      border-bottom: 1px solid var(--border);
      padding: 14px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      position: sticky;
      top: 0;
      z-index: 20;
    }
    .brand { display: flex; align-items: center; gap: 12px; }
    .logo-mark {
      width: 40px; height: 40px; border-radius: 12px;
      background: linear-gradient(135deg, var(--green), var(--dark-green));
      color: #fff; font-weight: 900; font-size: 20px;
      display: grid; place-items: center;
    }
    .brand h1 { margin: 0; font-size: 18px; color: var(--dark-green); }
    .brand span { font-size: 12px; color: var(--muted); display: block; }
    .container { max-width: 1240px; margin: 0 auto; padding: 24px 20px 64px; }
    .login-card {
      max-width: 430px; margin: 56px auto; background: var(--card);
      border: 1px solid var(--border); border-radius: 22px; padding: 32px;
      box-shadow: 0 14px 36px rgba(8, 107, 50, 0.08);
    }
    .login-header { text-align: center; margin-bottom: 24px; }
    .login-header h2 { margin: 14px 0 6px; color: var(--dark-green); font-size: 22px; }
    .login-header p { margin: 0; color: var(--muted); font-size: 13.5px; line-height: 1.5; }
    .field { margin-bottom: 14px; }
    .field label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; color: var(--text); }
    .field input {
      width: 100%; padding: 12px 14px; border: 1px solid var(--border);
      border-radius: 12px; font-size: 14.5px; outline: none; background: #FBFEFC;
    }
    .field input:focus { border-color: var(--green); box-shadow: 0 0 0 3px rgba(30,181,58,0.14); }
    .submit-btn {
      width: 100%; padding: 13px 16px; border: none; border-radius: 12px;
      background: linear-gradient(135deg, var(--green), var(--dark-green));
      color: #fff; font-size: 15px; font-weight: 700; cursor: pointer;
      margin-top: 6px;
    }
    .submit-btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .error-box {
      background: var(--danger-bg); color: var(--danger);
      border-radius: 12px; padding: 11px 14px; font-size: 13px;
      margin-top: 14px;
    }
    .ok-box {
      background: var(--soft-green); color: var(--dark-green);
      border: 1px solid var(--border); border-radius: 12px;
      padding: 11px 14px; font-size: 13px; margin-bottom: 14px;
    }
    .tabs { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px; }
    .tab-btn {
      border: 1px solid var(--border); background: var(--card); color: var(--text);
      padding: 10px 15px; border-radius: 12px; font-weight: 600; font-size: 13.5px;
      cursor: pointer;
    }
    .tab-btn.active { background: var(--dark-green); color: #fff; border-color: var(--dark-green); }
    .grid-kpi {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 14px; margin-bottom: 20px;
    }
    .kpi {
      background: var(--card); border: 1px solid var(--border);
      border-radius: 16px; padding: 16px 18px;
    }
    .kpi .label { font-size: 12px; color: var(--muted); font-weight: 600; }
    .kpi .value { font-size: 24px; font-weight: 800; color: var(--dark-green); margin-top: 6px; }
    .panel {
      background: var(--card); border: 1px solid var(--border);
      border-radius: 18px; padding: 18px; overflow-x: auto; margin-bottom: 18px;
    }
    .panel h3 { margin: 0 0 14px; font-size: 16px; color: var(--dark-green); }
    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    th, td { text-align: left; padding: 11px 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    th { font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted); }
    .badge {
      display: inline-block; padding: 4px 10px; border-radius: 999px;
      font-size: 11px; font-weight: 700; text-transform: uppercase;
    }
    .badge.ok { background: var(--soft-green); color: var(--dark-green); }
    .badge.warn { background: var(--warn-bg); color: var(--warn); }
    .badge.err { background: var(--danger-bg); color: var(--danger); }
    .btn {
      border: 1px solid var(--border); background: var(--card); color: var(--text);
      padding: 6px 12px; border-radius: 9px; font-size: 12.5px; font-weight: 600;
      cursor: pointer; margin-right: 6px; margin-bottom: 4px;
    }
    .btn.primary { background: var(--green); border-color: var(--green); color: #fff; }
    .btn.danger { background: var(--danger-bg); border-color: #f3c4c4; color: var(--danger); }
    .toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    .hidden { display: none !important; }
    .muted { color: var(--muted); font-size: 12.5px; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <div class="logo-mark">C</div>
      <div>
        <h1>ChopPay Admin Web Panel</h1>
        <span>Sierra Leone Marketplace • Escrow • Monime • Verification</span>
      </div>
    </div>
    <div id="userControls" class="toolbar hidden">
      <span id="adminUserLabel" class="muted"></span>
      <button class="btn" onclick="refreshCurrentTab()">Refresh</button>
      <button class="btn danger" onclick="signOut()">Sign Out</button>
    </div>
  </header>

  <main class="container">
    <section id="loginView" class="login-card">
      <div class="login-header">
        <div class="logo-mark" style="margin:0 auto; width:54px; height:54px; font-size:26px;">C</div>
        <h2>Administrator Sign-In</h2>
        <p>Sign in with your ChopPay Administrator username and password. Protected by PBKDF2-SHA256 &amp; HttpOnly secure cookies.</p>
      </div>
      <form id="loginForm" onsubmit="handleLogin(event)">
        <div class="field">
          <label for="usernameInput">Admin Email / Username</label>
          <input id="usernameInput" type="text" autocomplete="username" placeholder="Enter your admin email or username" required />
        </div>
        <div class="field">
          <label for="passwordInput">Password</label>
          <input id="passwordInput" type="password" autocomplete="current-password" placeholder="Enter your admin password" required />
        </div>
        <button id="loginBtn" type="submit" class="submit-btn">Sign In to Admin Panel</button>
      </form>
      <div id="loginError" class="error-box hidden"></div>
    </section>

    <section id="dashboardView" class="hidden">
      <div class="tabs">
        <button class="tab-btn active" data-tab="overview" onclick="switchTab('overview')">Overview</button>
        <button class="tab-btn" data-tab="restaurants" onclick="switchTab('restaurants')">Restaurants &amp; Verification</button>
        <button class="tab-btn" data-tab="escrow" onclick="switchTab('escrow')">Escrow Vault &amp; Disputes</button>
        <button class="tab-btn" data-tab="orders" onclick="switchTab('orders')">Orders</button>
        <button class="tab-btn" data-tab="users" onclick="switchTab('users')">Users</button>
        <button class="tab-btn" data-tab="governance" onclick="switchTab('governance')">Finance, Outbox &amp; Security</button>
        <button id="staffTabBtn" class="tab-btn" data-tab="staff" onclick="switchTab('staff')">Admin Team</button>
        <button class="tab-btn" data-tab="security" onclick="switchTab('security')">Admin Credentials</button>
      </div>
      <div id="tabSuccess" class="ok-box hidden"></div>
      <div id="tabError" class="error-box hidden" style="margin-bottom:16px;"></div>
      <div id="tabContent"></div>
    </section>
  </main>

  <script>
    let currentTab = "overview";
    let currentAdmin = null;

    const fmtNle = (minor) => "NLe " + ((Number(minor || 0)) / 100).toFixed(2);
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    const badge = (status) => {
      const s = String(status || "").toLowerCase();
      const cls = ["approved","active","succeeded","paid","released","sent","completed","resolved_merchant"].includes(s)
        ? "ok"
        : ["rejected","suspended","failed","disputed","cancelled","refunded"].includes(s)
          ? "err"
          : "warn";
      return '<span class="badge ' + cls + '">' + esc(status) + '</span>';
    };

    async function api(path, method = "GET", body = null) {
      const opts = { method, credentials: "same-origin", headers: {} };
      if (body !== null) {
        opts.headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(body);
      }
      const res = await fetch("/admin/api" + path, opts);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 401 && path !== "/login" && path !== "/me") {
          showLoginScreen(data.error || "Session expired. Please sign in again.");
        }
        throw new Error(data.error || ("Request failed (HTTP " + res.status + ")"));
      }
      return data;
    }

    function showLoginError(msg) {
      const el = document.getElementById("loginError");
      if (!msg) { el.classList.add("hidden"); el.textContent = ""; return; }
      el.textContent = msg;
      el.classList.remove("hidden");
    }

    function showBanner(errMsg, okMsg) {
      const errEl = document.getElementById("tabError");
      const okEl = document.getElementById("tabSuccess");
      if (errMsg) { errEl.textContent = errMsg; errEl.classList.remove("hidden"); }
      else { errEl.classList.add("hidden"); errEl.textContent = ""; }
      if (okMsg) { okEl.textContent = okMsg; okEl.classList.remove("hidden"); }
      else { okEl.classList.add("hidden"); okEl.textContent = ""; }
    }

    function showLoginScreen(reason) {
      currentAdmin = null;
      document.getElementById("dashboardView").classList.add("hidden");
      document.getElementById("userControls").classList.add("hidden");
      document.getElementById("loginView").classList.remove("hidden");
      showLoginError(reason || "");
    }

    function showDashboard(admin) {
      currentAdmin = admin;
      const roleLabel = (admin.role || "super_admin").replace("_", " ").toUpperCase();
      document.getElementById("adminUserLabel").textContent = admin.displayName + " (" + admin.username + " • " + roleLabel + ")";
      document.getElementById("staffTabBtn").classList.toggle("hidden", admin.role !== "super_admin");
      document.getElementById("loginView").classList.add("hidden");
      document.getElementById("dashboardView").classList.remove("hidden");
      document.getElementById("userControls").classList.remove("hidden");
      showLoginError("");
      switchTab("overview");
    }

    async function handleLogin(ev) {
      ev.preventDefault();
      const btn = document.getElementById("loginBtn");
      const username = document.getElementById("usernameInput").value.trim();
      const password = document.getElementById("passwordInput").value;
      btn.disabled = true;
      btn.textContent = "Verifying...";
      showLoginError("");
      try {
        const res = await api("/login", "POST", { username, password });
        document.getElementById("passwordInput").value = "";
        showDashboard(res.admin);
      } catch (err) {
        showLoginError(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Sign In to Admin Panel";
      }
    }

    async function signOut() {
      try { await api("/logout", "POST", {}); } catch (_) {}
      showLoginScreen("");
    }

    async function switchTab(tab) {
      currentTab = tab;
      document.querySelectorAll(".tab-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.tab === tab);
      });
      await refreshCurrentTab();
    }

    async function refreshCurrentTab(okBanner) {
      showBanner("", okBanner || "");
      const el = document.getElementById("tabContent");
      el.innerHTML = '<div class="panel"><span class="muted">Loading live Convex Cloud data...</span></div>';
      try {
        if (currentTab === "overview") await renderOverview(el);
        else if (currentTab === "restaurants") await renderRestaurants(el);
        else if (currentTab === "escrow") await renderEscrow(el);
        else if (currentTab === "orders") await renderOrders(el);
        else if (currentTab === "users") await renderUsers(el);
        else if (currentTab === "governance") await renderGovernance(el);
        else if (currentTab === "staff") await renderAdminStaff(el);
        else if (currentTab === "security") renderSecurity(el);
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    async function renderOverview(el) {
      const ov = await api("/overview");
      el.innerHTML =
        '<div class="grid-kpi">' +
          '<div class="kpi"><div class="label">Real Registered Users</div><div class="value">' + esc(ov.totalUsers) + '</div></div>' +
          '<div class="kpi"><div class="label">Restaurants (Pending)</div><div class="value">' + esc(ov.totalRestaurants) + ' (' + esc(ov.pendingRestaurants) + ')</div></div>' +
          '<div class="kpi"><div class="label">Total Orders</div><div class="value">' + esc(ov.totalOrders) + '</div></div>' +
          '<div class="kpi"><div class="label">Verified Volume</div><div class="value">' + fmtNle(ov.totalRevenueMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Escrow Currently Held</div><div class="value">' + fmtNle(ov.totalHeldMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Open Escrow Disputes</div><div class="value">' + esc(ov.openDisputesCount) + '</div></div>' +
        '</div>' +
        '<div class="panel">' +
          '<h3>Quick Platform Actions</h3>' +
          '<p class="muted" style="margin-top:0;">Manage live Sierra Leone restaurants, remove sample development seed data, and monitor Orange Money (m17), AfriMoney (m18), and Q Money (m13) escrow settlements.</p>' +
          '<div class="toolbar">' +
            '<button class="btn primary" onclick="switchTab(\\'restaurants\\')">Review Pending Restaurants (' + esc(ov.pendingRestaurants) + ')</button>' +
            (ov.demoRestaurantsCount > 0
              ? '<button class="btn danger" onclick="clearDemoFood()">Clear ' + esc(ov.demoRestaurantsCount) + ' Sample [Demo] Restaurants &amp; Foods</button>'
              : '<span class="badge ok">All Demo Food Cleared</span>') +
          '</div>' +
        '</div>';
    }

    async function clearDemoFood() {
      if (!confirm("Remove all sample [Demo] restaurants and demo food items? Real users and real restaurants (like vektolux) will NOT be touched.")) return;
      try {
        const res = await api("/demo/clear", "POST", {});
        await refreshCurrentTab("Removed " + res.deletedRestaurants + " demo restaurants and " + res.deletedMeals + " demo meals.");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    async function renderRestaurants(el) {
      const list = await api("/restaurants");
      const rows = (list || []).map((r) =>
        '<tr>' +
          '<td><strong>' + esc(r.name) + '</strong> ' + (r.isDemoSeed ? '<span class="badge warn">DEMO</span>' : '') +
          '<div class="muted">' + esc(r.cuisineLabel) + ' • ' + esc(r.city) + '</div></td>' +
          '<td>' + esc(r.email || "") + '<div class="muted">' + esc(r.phone || "") + '</div></td>' +
          '<td>' + badge(r.verificationStatus) + '</td>' +
          '<td>' +
            (r.verificationStatus !== "approved"
              ? '<button class="btn primary" onclick="reviewRestaurant(\\'' + esc(r._id) + '\\', \\'approved\\')">Approve</button>'
              : '') +
            (r.verificationStatus !== "rejected"
              ? '<button class="btn danger" onclick="reviewRestaurant(\\'' + esc(r._id) + '\\', \\'rejected\\')">Reject</button>'
              : '') +
            (r.verificationStatus !== "suspended"
              ? '<button class="btn" onclick="reviewRestaurant(\\'' + esc(r._id) + '\\', \\'suspended\\')">Suspend</button>'
              : '') +
          '</td>' +
        '</tr>'
      ).join("");
      el.innerHTML =
        '<div class="panel"><h3>Restaurant &amp; Business Verification Queue (' + (list || []).length + ')</h3>' +
        '<table><thead><tr><th>Restaurant</th><th>Contact</th><th>Status</th><th>Actions</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="4" class="muted">No restaurants registered yet.</td></tr>') +
        '</tbody></table></div>';
    }

    async function reviewRestaurant(restaurantId, decision) {
      const notes = prompt("Verification note for " + decision.toUpperCase() + ":", decision === "approved" ? "Verified and approved by ChopPay Sierra Leone Admin." : "") || undefined;
      try {
        await api("/restaurants/review", "POST", { restaurantId, decision, notes });
        await refreshCurrentTab("Restaurant updated to " + decision.toUpperCase() + " and owner notified by email.");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    async function renderEscrow(el) {
      const vault = await api("/escrow");
      const holds = vault.holds || [];
      const rows = holds.map((h) => {
        const actionable = ["held", "delivery_proof_submitted", "disputed"].includes(h.status);
        return '<tr>' +
          '<td class="mono">' + esc(h.escrowCode) + '<div class="muted">' + esc(h.restaurantName || "") + '</div></td>' +
          '<td>' + fmtNle(h.grossAmountMinor) + '<div class="muted">Merchant net: ' + fmtNle(h.merchantNetMinor) + '</div></td>' +
          '<td>' + badge(h.status) + (h.disputeReason ? '<div class="muted">' + esc(h.disputeReason) + '</div>' : '') + '</td>' +
          '<td>' + (actionable
            ? '<button class="btn primary" onclick="resolveEscrow(\\'' + esc(h._id) + '\\', \\'release_to_merchant\\')">Release 100%</button>' +
              '<button class="btn" onclick="resolveEscrow(\\'' + esc(h._id) + '\\', \\'partial_split\\', ' + Math.round((h.merchantNetMinor || 0) * 0.8) + ')">80/20 Split</button>' +
              '<button class="btn danger" onclick="resolveEscrow(\\'' + esc(h._id) + '\\', \\'refund_customer\\')">Refund 100%</button>'
            : '<span class="muted">Finalized</span>') + '</td>' +
        '</tr>';
      }).join("");
      el.innerHTML =
        '<div class="grid-kpi">' +
          '<div class="kpi"><div class="label">Held in Escrow</div><div class="value">' + fmtNle(vault.totalHeldMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Released to Vendors</div><div class="value">' + fmtNle(vault.totalReleasedMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Refunded to Customers</div><div class="value">' + fmtNle(vault.totalRefundedMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Open Disputes</div><div class="value">' + esc(vault.openDisputesCount) + '</div></div>' +
        '</div>' +
        '<div class="panel"><h3>ChopPay Escrow Vault (' + holds.length + ')</h3>' +
        '<table><thead><tr><th>Escrow Code</th><th>Amount</th><th>Status</th><th>Resolution</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="4" class="muted">No escrow holds recorded yet.</td></tr>') +
        '</tbody></table></div>';
    }

    async function resolveEscrow(escrowId, decision, merchantShareMinor) {
      const notes = prompt("Enter resolution notes (min 4 characters):", "Reviewed delivery evidence.");
      if (!notes || notes.trim().length < 4) return;
      try {
        await api("/escrow/resolve", "POST", { escrowId, decision, merchantShareMinor, notes: notes.trim() });
        await refreshCurrentTab("Escrow dispute resolved (" + decision + ").");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    async function renderOrders(el) {
      const orders = await api("/orders");
      const rows = (orders || []).map((o) =>
        '<tr>' +
          '<td class="mono">' + esc(o.orderReference) + '<div class="muted">' + esc(o.orderType) + '</div></td>' +
          '<td>' + esc(o.restaurantName) + '</td>' +
          '<td>' + fmtNle(o.totalAmountMinor) + '</td>' +
          '<td>' + badge(o.paymentStatus) + ' ' + badge(o.status) + '</td>' +
        '</tr>'
      ).join("");
      el.innerHTML =
        '<div class="panel"><h3>Platform Orders (' + (orders || []).length + ')</h3>' +
        '<table><thead><tr><th>Reference</th><th>Restaurant</th><th>Total</th><th>Status</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="4" class="muted">No orders yet.</td></tr>') +
        '</tbody></table></div>';
    }

    async function renderUsers(el) {
      const users = await api("/users");
      const rows = (users || []).map((u) =>
        '<tr>' +
          '<td><strong>' + esc(u.fullName) + '</strong><div class="muted">' + esc(u.email) + '</div></td>' +
          '<td>' + badge(u.accountType) + '</td>' +
          '<td>' + esc(u.defaultCity || "") + '<div class="muted">' + esc(u.phoneNumber || "") + '</div></td>' +
          '<td>' + badge(u.status) + '</td>' +
          '<td>' + (u.status === "active"
            ? '<button class="btn danger" onclick="setUserStatus(\\'' + esc(u._id) + '\\', \\'suspended\\')">Suspend</button>'
            : '<button class="btn primary" onclick="setUserStatus(\\'' + esc(u._id) + '\\', \\'active\\')">Reactivate</button>') + '</td>' +
        '</tr>'
      ).join("");
      el.innerHTML =
        '<div class="panel"><h3>Registered Mobile Accounts (' + (users || []).length + ')</h3>' +
        '<table><thead><tr><th>User</th><th>Role</th><th>City / Phone</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="5" class="muted">No users found.</td></tr>') +
        '</tbody></table></div>';
    }

    async function setUserStatus(profileId, status) {
      const reason = prompt("Reason for setting user to " + status + ":", "Administrator review") || undefined;
      try {
        await api("/users/status", "POST", { profileId, status, reason });
        await refreshCurrentTab("User account updated to " + status.toUpperCase() + ".");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    async function renderGovernance(el) {
      const g = await api("/governance");
      const emailRows = (g.emails || []).slice(0, 15).map((e) =>
        '<tr><td>' + esc(e.toEmail) + '</td><td>' + esc(e.subject) + '</td><td>' + badge(e.status) + '</td></tr>'
      ).join("");
      const logRows = (g.logs || []).slice(0, 15).map((l) =>
        '<tr><td class="mono">' + esc(l.action) + '</td><td>' + esc(l.entityType) + '</td><td class="mono">' + esc(l.entityId) + '</td></tr>'
      ).join("");
      el.innerHTML =
        '<div class="panel"><h3>Recent Settled Transactions (' + (g.txns || []).length + ')</h3><p class="muted">' +
        ((g.txns || []).length ? (g.txns || []).slice(0, 10).map((t) => esc(t.transactionReference) + ' • ' + fmtNle(t.amountMinor) + ' (' + esc(t.status) + ')').join('<br/>') : 'No settled transactions yet.') +
        '</p></div>' +
        '<div class="panel"><h3>Branded SMTP Outbox (SL-CHOPPAY)</h3><table><thead><tr><th>Recipient</th><th>Subject</th><th>Status</th></tr></thead><tbody>' +
        (emailRows || '<tr><td colspan="3" class="muted">No emails sent yet.</td></tr>') +
        '</tbody></table></div>' +
        '<div class="panel"><h3>Security Audit Log</h3><table><thead><tr><th>Action</th><th>Entity</th><th>ID</th></tr></thead><tbody>' +
        (logRows || '<tr><td colspan="3" class="muted">No audit entries.</td></tr>') +
        '</tbody></table></div>';
    }

    async function renderAdminStaff(el) {
      const list = await api("/staff");
      const rows = (list || []).map((a) => {
        const isSelf = currentAdmin && a.username === currentAdmin.username;
        return '<tr>' +
          '<td><strong>' + esc(a.displayName) + '</strong><div class="muted">' + esc(a.username) + '</div></td>' +
          '<td>' + badge((a.role || "super_admin").replace("_", " ")) + '</td>' +
          '<td>' + badge(a.isActive ? "active" : "inactive") + '</td>' +
          '<td>' + (isSelf
            ? '<span class="muted">Current Super Admin</span>'
            : a.isActive
              ? '<button class="btn danger" onclick="toggleAdminStaff(\\'' + esc(a._id) + '\\', false)">Deactivate</button>'
              : '<button class="btn primary" onclick="toggleAdminStaff(\\'' + esc(a._id) + '\\', true)">Reactivate</button>') +
          '</td>' +
        '</tr>';
      }).join("");
      el.innerHTML =
        '<div class="panel" style="max-width:560px;">' +
          '<h3>Add Admin Staff Login (Scale Team)</h3>' +
          '<p class="muted" style="margin-top:0;">Create separate, individually audited web logins for future support or finance staff. Deactivating a staff member immediately revokes their active sessions.</p>' +
          '<form onsubmit="handleCreateAdminStaff(event)">' +
            '<div class="field"><label>Staff Display Name *</label><input id="staffName" type="text" placeholder="e.g. Aminata Koroma" required /></div>' +
            '<div class="field"><label>Staff Email / Username *</label><input id="staffUser" type="text" placeholder="e.g. support@choppay.sl" required /></div>' +
            '<div class="field"><label>Role *</label>' +
              '<select id="staffRole" style="width:100%;padding:12px 14px;border:1px solid var(--border);border-radius:12px;font-size:14.5px;background:#FBFEFC;">' +
                '<option value="support_admin">Support &amp; Dispute Admin (Venues, Escrow, Orders, Users)</option>' +
                '<option value="finance_admin">Finance &amp; Audit Admin (Escrow, Transactions, Outbox)</option>' +
                '<option value="super_admin">Super Admin (Full Control &amp; Staff Management)</option>' +
              '</select>' +
            '</div>' +
            '<div class="field"><label>Initial Password (min 8 characters) *</label><input id="staffPw" type="password" minlength="8" required /></div>' +
            '<button class="submit-btn" type="submit">Create Admin Staff Login</button>' +
          '</form>' +
        '</div>' +
        '<div class="panel"><h3>Admin Team Directory (' + (list || []).length + ')</h3>' +
        '<table><thead><tr><th>Administrator</th><th>Role</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="4" class="muted">No admin staff accounts found.</td></tr>') +
        '</tbody></table></div>';
    }

    async function handleCreateAdminStaff(ev) {
      ev.preventDefault();
      try {
        const res = await api("/staff/create", "POST", {
          displayName: document.getElementById("staffName").value.trim(),
          username: document.getElementById("staffUser").value.trim(),
          role: document.getElementById("staffRole").value,
          password: document.getElementById("staffPw").value,
        });
        await refreshCurrentTab("Created admin staff login for " + res.account.username + " (" + res.account.role + ").");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    async function toggleAdminStaff(accountId, isActive) {
      try {
        await api("/staff/toggle", "POST", { accountId, isActive });
        await refreshCurrentTab(isActive ? "Admin staff account reactivated." : "Admin staff account deactivated and sessions revoked.");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    function renderSecurity(el) {
      el.innerHTML =
        '<div class="panel" style="max-width:520px;">' +
          '<h3>Update Admin Username &amp; Password</h3>' +
          '<p class="muted">Change your administrator username or password at any time. Passwords are stored exclusively as 100,000-iteration PBKDF2-SHA256 salted hashes.</p>' +
          '<form onsubmit="handleChangePassword(event)">' +
            '<div class="field"><label>Current Password *</label><input id="curPw" type="password" required /></div>' +
            '<div class="field"><label>Admin Username</label><input id="newUser" type="text" value="' + esc(currentAdmin ? currentAdmin.username : "") + '" required /></div>' +
            '<div class="field"><label>New Password (min 8 characters) *</label><input id="newPw" type="password" minlength="8" required /></div>' +
            '<button class="submit-btn" type="submit">Save New Credentials</button>' +
          '</form>' +
        '</div>';
    }

    async function handleChangePassword(ev) {
      ev.preventDefault();
      try {
        const res = await api("/change-password", "POST", {
          currentPassword: document.getElementById("curPw").value,
          newUsername: document.getElementById("newUser").value.trim(),
          newPassword: document.getElementById("newPw").value,
        });
        currentAdmin.username = res.username;
        document.getElementById("adminUserLabel").textContent = res.displayName + " (@" + res.username + ")";
        await refreshCurrentTab("Admin credentials updated securely!");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    window.addEventListener("load", async () => {
      try {
        const me = await api("/me");
        if (me && me.admin) showDashboard(me.admin);
      } catch (_) {
        showLoginScreen("");
      }
    });
  </script>
</body>
</html>`;
}
