/**
 * ChopPay Sierra Leone — Dedicated Web Admin Panel HTML Generator
 * Served directly from Convex HTTP Actions (`GET /admin`).
 *
 * SECURITY:
 * - Embeds ONLY public non-secret values (Google Web Client ID & Convex Cloud URL).
 * - Authenticates via official Google Identity Services (OIDC JWT).
 * - Every data query & mutation executes server-side `requireAdmin(ctx)` on Convex.
 */
export function renderChopPayAdminPortalHtml(params: {
  googleClientId: string;
  convexCloudUrl: string;
}): string {
  const safeClientId = params.googleClientId.replace(/[^a-zA-Z0-9._-]/g, "");
  const safeConvexUrl = params.convexCloudUrl
    .replace(/\/+$/, "")
    .replace(/[^a-zA-Z0-9:/.?&=%_-]/g, "");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>ChopPay Sierra Leone — Administrator Web Panel</title>
  <script src="https://accounts.google.com/gsi/client" async defer></script>
  <style>
    :root {
      --green: #1EB53A;
      --dark-green: #086B32;
      --soft-green: #EAF6ED;
      --bg: #F6FAF7;
      --card: #FFFFFF;
      --border: #E2ECE4;
      --text: #16241B;
      --muted: #5A6B60;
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
      width: 38px; height: 38px; border-radius: 12px;
      background: linear-gradient(135deg, var(--green), var(--dark-green));
      color: #fff; font-weight: 900; font-size: 18px;
      display: grid; place-items: center;
    }
    .brand h1 { margin: 0; font-size: 18px; color: var(--dark-green); }
    .brand span { font-size: 12px; color: var(--muted); display: block; }
    .container { max-width: 1220px; margin: 0 auto; padding: 24px 20px 60px; }
    .login-card {
      max-width: 460px; margin: 64px auto; background: var(--card);
      border: 1px solid var(--border); border-radius: 22px; padding: 32px;
      text-align: center; box-shadow: 0 12px 30px rgba(8, 107, 50, 0.08);
    }
    .login-card h2 { margin: 12px 0 8px; color: var(--dark-green); }
    .login-card p { color: var(--muted); font-size: 14px; line-height: 1.5; margin-bottom: 22px; }
    .gsi-wrap { display: flex; justify-content: center; margin: 18px 0; min-height: 44px; }
    .notice {
      background: var(--soft-green); border: 1px solid var(--border);
      border-radius: 12px; padding: 12px 14px; font-size: 12.5px;
      color: var(--dark-green); text-align: left; line-height: 1.45; margin-top: 16px;
    }
    .error-box {
      background: var(--danger-bg); color: var(--danger);
      border-radius: 12px; padding: 12px 14px; font-size: 13px;
      margin-top: 14px; text-align: left;
    }
    .tabs {
      display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 20px;
    }
    .tab-btn {
      border: 1px solid var(--border); background: var(--card); color: var(--text);
      padding: 10px 16px; border-radius: 12px; font-weight: 600; font-size: 13.5px;
      cursor: pointer; transition: all 0.15s ease;
    }
    .tab-btn.active {
      background: var(--dark-green); color: #fff; border-color: var(--dark-green);
    }
    .grid-kpi {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
      gap: 14px; margin-bottom: 22px;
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
    th, td {
      text-align: left; padding: 11px 10px; border-bottom: 1px solid var(--border);
      vertical-align: middle;
    }
    th { font-size: 12px; text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted); }
    .badge {
      display: inline-block; padding: 4px 10px; border-radius: 999px;
      font-size: 11.5px; font-weight: 700; text-transform: uppercase;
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
    .btn:disabled { opacity: 0.5; cursor: not-allowed; }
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
        <span>Sierra Leone Food Marketplace • Escrow • Payments • Governance</span>
      </div>
    </div>
    <div id="userControls" class="toolbar hidden">
      <span id="adminEmailLabel" class="muted"></span>
      <button class="btn" onclick="refreshCurrentTab()">Refresh</button>
      <button class="btn danger" onclick="signOut()">Sign Out</button>
    </div>
  </header>

  <main class="container">
    <section id="loginView" class="login-card">
      <div class="logo-mark" style="margin:0 auto; width:52px; height:52px; font-size:24px;">C</div>
      <h2>Administrator Sign-In</h2>
      <p>Sign in with your authorized ChopPay Administrator Google account. Every action is cryptographically verified by Convex Cloud.</p>
      <div id="gsiButton" class="gsi-wrap"></div>
      <div id="loginError" class="error-box hidden"></div>
      <div class="notice">
        <strong>One-time setup note:</strong> Ensure <code>https://lovely-hedgehog-598.convex.site</code> is added under <em>Google Cloud Console → Google Auth Platform → Clients → ChopPay Web → Authorized JavaScript origins</em>, and that your profile has <code>accountType: "admin"</code>.
      </div>
    </section>

    <section id="dashboardView" class="hidden">
      <div class="tabs">
        <button class="tab-btn active" data-tab="overview" onclick="switchTab('overview')">Overview</button>
        <button class="tab-btn" data-tab="restaurants" onclick="switchTab('restaurants')">Restaurants &amp; Verification</button>
        <button class="tab-btn" data-tab="escrow" onclick="switchTab('escrow')">Escrow Vault &amp; Disputes</button>
        <button class="tab-btn" data-tab="orders" onclick="switchTab('orders')">Orders</button>
        <button class="tab-btn" data-tab="users" onclick="switchTab('users')">Users</button>
        <button class="tab-btn" data-tab="governance" onclick="switchTab('governance')">Finance, Risk &amp; Outbox</button>
      </div>
      <div id="tabError" class="error-box hidden" style="margin-bottom:16px;"></div>
      <div id="tabContent"></div>
    </section>
  </main>

  <script>
    const GOOGLE_CLIENT_ID = ${JSON.stringify(safeClientId)};
    const CONVEX_URL = ${JSON.stringify(safeConvexUrl)};

    let idToken = sessionStorage.getItem("choppay_admin_jwt") || "";
    let currentTab = "overview";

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

    async function convexCall(kind, path, args = {}) {
      const res = await fetch(CONVEX_URL + "/api/" + kind, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": "Bearer " + idToken,
        },
        body: JSON.stringify({ path, args, format: "json" }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 200 && json.status === "success") return json.value;
      const msg = json.errorMessage || json.errorData || ("HTTP " + res.status);
      if (res.status === 401) {
        signOut("Session expired (401). Please sign in with Google again.");
      }
      throw new Error(msg);
    }

    function showLoginError(msg) {
      const el = document.getElementById("loginError");
      if (!msg) { el.classList.add("hidden"); el.textContent = ""; return; }
      el.textContent = msg;
      el.classList.remove("hidden");
    }

    function showTabError(msg) {
      const el = document.getElementById("tabError");
      if (!msg) { el.classList.add("hidden"); el.textContent = ""; return; }
      el.textContent = msg;
      el.classList.remove("hidden");
    }

    function signOut(reason) {
      idToken = "";
      sessionStorage.removeItem("choppay_admin_jwt");
      document.getElementById("dashboardView").classList.add("hidden");
      document.getElementById("userControls").classList.add("hidden");
      document.getElementById("loginView").classList.remove("hidden");
      showLoginError(reason || "");
    }

    async function bootstrapAdminSession() {
      showLoginError("");
      try {
        const bundle = await convexCall("query", "profiles:getCurrentProfile", {});
        const profile = bundle && bundle.profile;
        if (!profile) {
          await convexCall("mutation", "profiles:syncGoogleProfile", {});
          throw new Error("Profile created, but it does not have administrator privileges yet. Promote this email to accountType: \\"admin\\" in Convex.");
        }
        if (profile.accountType !== "admin") {
          throw new Error("Access denied: " + profile.email + " has role \\"" + profile.accountType + "\\". Only authorized ChopPay Administrators can access this web panel.");
        }
        document.getElementById("adminEmailLabel").textContent = profile.fullName + " (" + profile.email + ")";
        document.getElementById("loginView").classList.add("hidden");
        document.getElementById("dashboardView").classList.remove("hidden");
        document.getElementById("userControls").classList.remove("hidden");
        await switchTab("overview");
      } catch (err) {
        signOut(err.message || String(err));
      }
    }

    async function switchTab(tab) {
      currentTab = tab;
      document.querySelectorAll(".tab-btn").forEach((b) => {
        b.classList.toggle("active", b.dataset.tab === tab);
      });
      await refreshCurrentTab();
    }

    async function refreshCurrentTab() {
      showTabError("");
      const container = document.getElementById("tabContent");
      container.innerHTML = '<div class="panel"><span class="muted">Loading live Convex data...</span></div>';
      try {
        if (currentTab === "overview") await renderOverview(container);
        else if (currentTab === "restaurants") await renderRestaurants(container);
        else if (currentTab === "escrow") await renderEscrow(container);
        else if (currentTab === "orders") await renderOrders(container);
        else if (currentTab === "users") await renderUsers(container);
        else if (currentTab === "governance") await renderGovernance(container);
      } catch (err) {
        showTabError(err.message || String(err));
      }
    }

    async function renderOverview(el) {
      const [ov, vault] = await Promise.all([
        convexCall("query", "admin:getAdminOverview", {}),
        convexCall("query", "escrow:getAdminEscrowVault", {}),
      ]);
      el.innerHTML =
        '<div class="grid-kpi">' +
          '<div class="kpi"><div class="label">Total Users</div><div class="value">' + esc(ov.totalUsers ?? 0) + '</div></div>' +
          '<div class="kpi"><div class="label">Restaurants (Pending)</div><div class="value">' + esc(ov.totalRestaurants ?? 0) + ' (' + esc(ov.pendingRestaurants ?? 0) + ')</div></div>' +
          '<div class="kpi"><div class="label">Total Orders</div><div class="value">' + esc(ov.totalOrders ?? 0) + '</div></div>' +
          '<div class="kpi"><div class="label">Verified Volume</div><div class="value">' + fmtNle(ov.totalRevenueMinor ?? ov.totalPaymentVolumeMinor ?? 0) + '</div></div>' +
          '<div class="kpi"><div class="label">Escrow Currently Held</div><div class="value">' + fmtNle(vault.totalHeldMinor ?? 0) + '</div></div>' +
          '<div class="kpi"><div class="label">Open Escrow Disputes</div><div class="value">' + esc(vault.openDisputesCount ?? 0) + '</div></div>' +
        '</div>' +
        '<div class="panel">' +
          '<h3>Live Platform Controls</h3>' +
          '<p class="muted">Use the tabs above to approve pending restaurants (such as <strong>vektolux</strong>), resolve ChopPay Escrow disputes, audit Monime transactions (Orange Money m17, AfriMoney m18, Q Money m13), and monitor Gmail SMTP deliveries.</p>' +
        '</div>';
    }

    async function renderRestaurants(el) {
      const list = await convexCall("query", "admin:listAllRestaurantsForAdmin", {});
      const rows = (list || []).map((r) =>
        '<tr>' +
          '<td><strong>' + esc(r.name) + '</strong><div class="muted">' + esc(r.cuisineLabel) + ' • ' + esc(r.city) + '</div></td>' +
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
      const notes = prompt("Optional verification note for " + decision.toUpperCase() + ":", decision === "approved" ? "Verified and approved by ChopPay Sierra Leone Admin." : "") || undefined;
      try {
        await convexCall("mutation", "admin:reviewRestaurantVerification", { restaurantId, decision, notes });
        await refreshCurrentTab();
      } catch (err) {
        showTabError(err.message);
      }
    }

    async function renderEscrow(el) {
      const vault = await convexCall("query", "escrow:getAdminEscrowVault", {});
      const holds = vault.holds || [];
      const rows = holds.map((h) => {
        const actionable = ["held", "delivery_proof_submitted", "disputed"].includes(h.status);
        return '<tr>' +
          '<td class="mono">' + esc(h.escrowCode) + '<div class="muted">' + esc(h.restaurantName || "") + '</div></td>' +
          '<td>' + fmtNle(h.amountHeldMinor) + '<div class="muted">Merchant net: ' + fmtNle(h.merchantNetMinor) + '</div></td>' +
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
        '<table><thead><tr><th>Escrow Code</th><th>Amount</th><th>Status</th><th>Dispute Resolution</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="4" class="muted">No escrow holds recorded yet.</td></tr>') +
        '</tbody></table></div>';
    }

    async function resolveEscrow(escrowId, decision, merchantShareMinor) {
      const notes = prompt("Enter admin resolution notes (required):", "Reviewed delivery & dispute evidence.");
      if (!notes || notes.trim().length < 4) return;
      try {
        const args = { escrowId, decision, notes: notes.trim() };
        if (decision === "partial_split" && typeof merchantShareMinor === "number") {
          args.merchantShareMinor = merchantShareMinor;
        }
        await convexCall("mutation", "escrow:resolveEscrowDisputeByAdmin", args);
        await refreshCurrentTab();
      } catch (err) {
        showTabError(err.message);
      }
    }

    async function renderOrders(el) {
      const orders = await convexCall("query", "admin:listAllOrdersForAdmin", {});
      const rows = (orders || []).map((o) =>
        '<tr>' +
          '<td class="mono">' + esc(o.orderReference) + '<div class="muted">' + esc(o.orderType) + '</div></td>' +
          '<td>' + esc(o.restaurantName || o.restaurantId) + '</td>' +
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
      const users = await convexCall("query", "admin:listAllUsersForAdmin", {});
      const rows = (users || []).map((u) =>
        '<tr>' +
          '<td><strong>' + esc(u.fullName) + '</strong><div class="muted">' + esc(u.email) + '</div></td>' +
          '<td>' + badge(u.accountType) + '</td>' +
          '<td>' + esc(u.defaultCity || "") + '<div class="muted">' + esc(u.phoneNumber || "") + '</div></td>' +
          '<td>' + badge(u.status) + '</td>' +
          '<td>' + (u.accountType === "admin"
            ? '<span class="muted">Admin</span>'
            : u.status === "active"
              ? '<button class="btn danger" onclick="setUserStatus(\\'' + esc(u._id) + '\\', \\'suspended\\')">Suspend</button>'
              : '<button class="btn primary" onclick="setUserStatus(\\'' + esc(u._id) + '\\', \\'active\\')">Reactivate</button>') + '</td>' +
        '</tr>'
      ).join("");
      el.innerHTML =
        '<div class="panel"><h3>Registered Google Accounts (' + (users || []).length + ')</h3>' +
        '<table><thead><tr><th>User</th><th>Role</th><th>City / Phone</th><th>Status</th><th>Action</th></tr></thead><tbody>' +
        (rows || '<tr><td colspan="5" class="muted">No users found.</td></tr>') +
        '</tbody></table></div>';
    }

    async function setUserStatus(profileId, status) {
      const reason = prompt("Reason for setting account to " + status + ":", "Administrator review") || undefined;
      try {
        await convexCall("mutation", "admin:updateUserStatusByAdmin", { profileId, status, reason });
        await refreshCurrentTab();
      } catch (err) {
        showTabError(err.message);
      }
    }

    async function renderGovernance(el) {
      const [txns, emails, logs] = await Promise.all([
        convexCall("query", "admin:listAllTransactionsForAdmin", {}),
        convexCall("query", "emailOutbox:listRecentEmailDeliveriesForAdmin", {}),
        convexCall("query", "admin:listAuditLogs", {}),
      ]);
      const emailRows = (emails || []).slice(0, 15).map((e) =>
        '<tr><td>' + esc(e.toEmail) + '</td><td>' + esc(e.subject) + '</td><td>' + badge(e.status) + '</td></tr>'
      ).join("");
      const logRows = (logs || []).slice(0, 15).map((l) =>
        '<tr><td class="mono">' + esc(l.action) + '</td><td>' + esc(l.entityType) + '</td><td class="mono">' + esc(l.entityId) + '</td></tr>'
      ).join("");
      el.innerHTML =
        '<div class="panel"><h3>Recent Transactions (' + (txns || []).length + ')</h3><p class="muted">' +
        ((txns || []).length ? (txns || []).slice(0, 10).map((t) => esc(t.transactionReference) + ' • ' + fmtNle(t.amountMinor) + ' (' + esc(t.status) + ')').join('<br/>') : 'No settled transactions yet.') +
        '</p></div>' +
        '<div class="panel"><h3>SMTP Email Outbox (SL-CHOPPAY)</h3><table><thead><tr><th>Recipient</th><th>Subject</th><th>Status</th></tr></thead><tbody>' +
        (emailRows || '<tr><td colspan="3" class="muted">No emails queued.</td></tr>') +
        '</tbody></table></div>' +
        '<div class="panel"><h3>Security Audit Log</h3><table><thead><tr><th>Action</th><th>Entity</th><th>ID</th></tr></thead><tbody>' +
        (logRows || '<tr><td colspan="3" class="muted">No audit entries.</td></tr>') +
        '</tbody></table></div>';
    }

    window.addEventListener("load", () => {
      if (idToken) {
        bootstrapAdminSession();
      }
      if (window.google && window.google.accounts && GOOGLE_CLIENT_ID) {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: (response) => {
            if (response && response.credential) {
              idToken = response.credential;
              sessionStorage.setItem("choppay_admin_jwt", idToken);
              bootstrapAdminSession();
            }
          },
        });
        window.google.accounts.id.renderButton(document.getElementById("gsiButton"), {
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "signin_with",
          width: 300,
        });
      }
    });
  </script>
</body>
</html>`;
}
