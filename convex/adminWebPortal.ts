/**
 * ChopPay Sierra Leone — Dedicated Web Admin Panel
 * Served directly from Convex Cloud (`GET /admin`) and mirrored to Netlify (`admin-web/index.html`).
 *
 * SECURITY:
 * - Mandatory 2FA Email OTP on every Admin Sign-In (PBKDF2-SHA256 password + CSPRNG 6-digit single-use OTP).
 * - HttpOnly; Secure; SameSite=Strict session cookies (8h TTL) issued ONLY after OTP verification.
 * - Brute-force password lockout (5 attempts / 15 min) + OTP lockout (5 attempts / single-use burn).
 * - Role-Based Access Control (super_admin, support_admin, finance_admin) + zero secrets in HTML/JS.
 *
 * UX & SCALABILITY:
 * - Mobile-first responsive shell (sticky top bar + slide-over drawer + quick pill rail + structured mobile cards).
 * - Desktop fixed sidebar + spacious tables + live search, status filters, and incremental pagination.
 */
export function renderChopPayAdminPortalHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#086B32" />
  <title>ChopPay Sierra Leone — Admin Console</title>
  <link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 64 64'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%231EB53A'/%3E%3Cstop offset='1' stop-color='%23086B32'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width='64' height='64' rx='16' fill='url(%23g)'/%3E%3Ctext x='32' y='44' text-anchor='middle' font-family='system-ui,sans-serif' font-weight='900' font-size='36' fill='%23fff'%3EC%3C/text%3E%3C/svg%3E" />
  <style>
    :root {
      --green: #1EB53A;
      --green-deep: #086B32;
      --green-soft: #EAF6ED;
      --green-line: #CBE8D2;
      --bg: #F3F8F4;
      --card: #FFFFFF;
      --border: #DFECE2;
      --text: #132218;
      --muted: #566A5D;
      --danger: #C62828;
      --danger-bg: #FDECEC;
      --warn: #A85E00;
      --warn-bg: #FFF5E0;
      --shadow-sm: 0 2px 8px rgba(8, 107, 50, 0.05);
      --shadow-md: 0 12px 32px rgba(8, 107, 50, 0.09);
      --sidebar-w: 256px;
      --radius: 16px;
    }
    * { box-sizing: border-box; -webkit-tap-highlight-color: transparent; }
    html, body {
      margin: 0;
      padding: 0;
      min-height: 100%;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background: var(--bg);
      color: var(--text);
      -webkit-font-smoothing: antialiased;
    }
    .hidden { display: none !important; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; }
    .muted { color: var(--muted); font-size: 13px; }

    /* ================= BRAND LOGO MARK ================= */
    .logo-mark {
      width: 38px; height: 38px; border-radius: 11px; flex-shrink: 0;
      background: linear-gradient(135deg, var(--green), var(--green-deep));
      color: #fff; font-weight: 900; font-size: 19px;
      display: grid; place-items: center;
      box-shadow: 0 4px 12px rgba(8, 107, 50, 0.22);
    }

    /* ================= AUTH / 2FA OTP SCREEN ================= */
    .auth-shell {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px 16px calc(24px + env(safe-area-inset-bottom));
      background: radial-gradient(circle at top right, #E2F5E7 0%, var(--bg) 52%);
    }
    .login-card {
      width: 100%;
      max-width: 430px;
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 24px;
      padding: 28px 22px;
      box-shadow: var(--shadow-md);
    }
    @media (min-width: 520px) {
      .login-card { padding: 34px 30px; }
    }
    .login-header { text-align: center; margin-bottom: 22px; }
    .login-header .logo-mark { width: 54px; height: 54px; font-size: 26px; border-radius: 16px; margin: 0 auto; }
    .login-header h2 { margin: 14px 0 6px; color: var(--green-deep); font-size: 22px; letter-spacing: -0.02em; }
    .login-header p { margin: 0; color: var(--muted); font-size: 13.5px; line-height: 1.5; }
    .security-pill {
      display: inline-flex; align-items: center; gap: 6px;
      background: var(--green-soft); color: var(--green-deep);
      border: 1px solid var(--green-line);
      border-radius: 999px; padding: 5px 12px;
      font-size: 11.5px; font-weight: 700; margin-top: 10px;
    }
    .field { margin-bottom: 14px; }
    .field label { display: block; font-size: 13px; font-weight: 600; margin-bottom: 6px; color: var(--text); }
    .field input, .field select {
      width: 100%;
      padding: 13px 14px;
      border: 1.5px solid var(--border);
      border-radius: 12px;
      font-size: 16px; /* Prevents iOS Safari zoom on input focus */
      outline: none;
      background: #FBFEFC;
      color: var(--text);
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .field input:focus, .field select:focus {
      border-color: var(--green);
      box-shadow: 0 0 0 3px rgba(30, 181, 58, 0.15);
      background: #fff;
    }
    .otp-input {
      text-align: center !important;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace !important;
      font-size: 28px !important;
      font-weight: 800 !important;
      letter-spacing: 10px !important;
      padding: 16px 12px !important;
      color: var(--green-deep) !important;
    }
    .otp-banner {
      background: var(--green-soft);
      border: 1px solid var(--green-line);
      border-radius: 14px;
      padding: 13px 14px;
      font-size: 13px;
      line-height: 1.5;
      color: var(--green-deep);
      margin-bottom: 16px;
    }
    .submit-btn {
      width: 100%; min-height: 48px; padding: 13px 16px; border: none; border-radius: 13px;
      background: linear-gradient(135deg, var(--green), var(--green-deep));
      color: #fff; font-size: 15.5px; font-weight: 700; cursor: pointer;
      margin-top: 4px;
      box-shadow: 0 6px 16px rgba(8, 107, 50, 0.22);
    }
    .submit-btn:disabled { opacity: 0.6; cursor: not-allowed; box-shadow: none; }
    .otp-actions {
      display: flex; align-items: center; justify-content: space-between;
      gap: 10px; margin-top: 14px; flex-wrap: wrap;
    }
    .link-btn {
      background: none; border: none; color: var(--green-deep);
      font-size: 13.5px; font-weight: 700; cursor: pointer; padding: 6px 2px;
    }
    .link-btn:disabled { color: var(--muted); opacity: 0.65; cursor: not-allowed; }
    .error-box {
      background: var(--danger-bg); color: var(--danger);
      border: 1px solid #f7c7c7;
      border-radius: 12px; padding: 11px 14px; font-size: 13px; line-height: 1.45;
      margin-top: 14px;
    }
    .ok-box {
      background: var(--green-soft); color: var(--green-deep);
      border: 1px solid var(--green-line); border-radius: 12px;
      padding: 11px 14px; font-size: 13px; line-height: 1.45; margin-bottom: 14px;
    }

    /* ================= RESPONSIVE APP SHELL ================= */
    .app-shell {
      display: flex;
      min-height: 100vh;
      width: 100%;
    }

    /* Desktop Left Sidebar */
    .sidebar {
      width: var(--sidebar-w);
      background: var(--card);
      border-right: 1px solid var(--border);
      display: none;
      flex-direction: column;
      position: fixed;
      inset: 0 auto 0 0;
      z-index: 40;
    }
    @media (min-width: 960px) {
      .sidebar { display: flex; }
      .main-column { margin-left: var(--sidebar-w); }
      .mobile-only { display: none !important; }
    }
    .sidebar-brand {
      display: flex; align-items: center; gap: 11px;
      padding: 18px 18px 16px;
      border-bottom: 1px solid var(--border);
    }
    .sidebar-brand h1 { margin: 0; font-size: 16.5px; color: var(--green-deep); line-height: 1.2; }
    .sidebar-brand span { font-size: 11.5px; color: var(--muted); display: block; margin-top: 2px; }
    .nav-scroll {
      flex: 1;
      overflow-y: auto;
      padding: 14px 12px;
    }
    .nav-group-label {
      font-size: 10.5px; font-weight: 800; letter-spacing: 0.08em;
      text-transform: uppercase; color: var(--muted);
      padding: 10px 10px 6px;
    }
    .nav-item {
      width: 100%;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      border: none; background: transparent; color: var(--text);
      padding: 11px 12px; border-radius: 11px;
      font-size: 14px; font-weight: 600; cursor: pointer; text-align: left;
      margin-bottom: 3px;
      transition: background 0.14s, color 0.14s;
    }
    .nav-item:hover { background: var(--bg); }
    .nav-item.active {
      background: var(--green-soft);
      color: var(--green-deep);
      font-weight: 700;
    }
    .nav-pill-count {
      font-size: 11px; font-weight: 800; padding: 2px 7px; border-radius: 999px;
      background: var(--warn-bg); color: var(--warn);
    }
    .sidebar-footer {
      border-top: 1px solid var(--border);
      padding: 14px;
      background: #FAFDFA;
    }
    .admin-profile-box {
      font-size: 12.5px; line-height: 1.4; margin-bottom: 10px;
      overflow: hidden;
    }
    .admin-profile-box strong { display: block; font-size: 13.5px; color: var(--text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .admin-profile-box span { display: block; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    /* Mobile Drawer Backdrop & Panel */
    .drawer-backdrop {
      position: fixed; inset: 0; background: rgba(15, 29, 20, 0.48);
      z-index: 60; backdrop-filter: blur(2px);
    }
    .mobile-drawer {
      position: fixed; top: 0; bottom: 0; left: 0; width: min(82vw, 300px);
      background: var(--card); z-index: 70;
      display: flex; flex-direction: column;
      box-shadow: 8px 0 32px rgba(0, 0, 0, 0.18);
      padding-bottom: env(safe-area-inset-bottom);
    }

    /* Main Column & Sticky Top Bar */
    .main-column {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      min-height: 100vh;
    }
    .topbar {
      position: sticky; top: 0; z-index: 30;
      background: rgba(255, 255, 255, 0.94);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
      padding: 10px 14px;
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      min-height: 58px;
    }
    @media (min-width: 960px) {
      .topbar { padding: 14px 28px; min-height: 66px; }
    }
    .topbar-left { display: flex; align-items: center; gap: 10px; min-width: 0; }
    .topbar-title { min-width: 0; }
    .topbar-title h2 {
      margin: 0; font-size: 17px; font-weight: 800; color: var(--green-deep);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .topbar-title span { display: none; font-size: 12px; color: var(--muted); }
    @media (min-width: 640px) {
      .topbar-title h2 { font-size: 19px; }
      .topbar-title span { display: block; }
    }
    .icon-btn {
      width: 40px; height: 40px; border-radius: 11px; flex-shrink: 0;
      border: 1px solid var(--border); background: var(--card); color: var(--text);
      display: grid; place-items: center; font-size: 18px; cursor: pointer;
    }
    .icon-btn:active { background: var(--bg); }

    /* Mobile Single-Row Scrollable Quick Tabs */
    .quick-rail {
      display: flex;
      gap: 7px;
      overflow-x: auto;
      padding: 10px 14px;
      background: var(--card);
      border-bottom: 1px solid var(--border);
      -webkit-overflow-scrolling: touch;
      scrollbar-width: none;
    }
    .quick-rail::-webkit-scrollbar { display: none; }
    .rail-pill {
      flex: 0 0 auto;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
      padding: 8px 13px;
      border-radius: 999px;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      white-space: nowrap;
    }
    .rail-pill.active {
      background: var(--green-deep);
      border-color: var(--green-deep);
      color: #fff;
    }

    /* Main Content Container */
    .content-wrap {
      width: 100%;
      max-width: 1260px;
      margin: 0 auto;
      padding: 16px 14px calc(48px + env(safe-area-inset-bottom));
    }
    @media (min-width: 960px) {
      .content-wrap { padding: 24px 28px 56px; }
    }

    /* ================= KPI STAT CARDS (2-COL MOBILE) ================= */
    .grid-kpi {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 16px;
    }
    @media (min-width: 700px) {
      .grid-kpi { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px; }
    }
    @media (min-width: 1180px) {
      .grid-kpi.kpi-6 { grid-template-columns: repeat(6, minmax(0, 1fr)); }
      .grid-kpi.kpi-4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    }
    .kpi {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 15px;
      padding: 14px;
      box-shadow: var(--shadow-sm);
      min-width: 0;
    }
    .kpi .label { font-size: 11.5px; color: var(--muted); font-weight: 700; text-transform: uppercase; letter-spacing: 0.03em; }
    .kpi .value {
      font-size: clamp(18px, 4.4vw, 24px);
      font-weight: 800;
      color: var(--green-deep);
      margin-top: 6px;
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .kpi .sub { font-size: 11.5px; color: var(--muted); margin-top: 3px; }

    /* ================= PANELS, FILTERS & SEARCH ================= */
    .panel {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px;
      box-shadow: var(--shadow-sm);
      margin-bottom: 16px;
    }
    @media (min-width: 700px) {
      .panel { padding: 20px; }
    }
    .panel-head {
      display: flex; align-items: center; justify-content: space-between;
      flex-wrap: wrap; gap: 10px; margin-bottom: 14px;
    }
    .panel-head h3 { margin: 0; font-size: 16px; font-weight: 800; color: var(--green-deep); }
    .filter-bar {
      display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px;
    }
    @media (min-width: 720px) {
      .filter-bar { flex-direction: row; align-items: center; justify-content: space-between; }
    }
    .search-input {
      width: 100%; max-width: 340px;
      padding: 10px 13px; border: 1.5px solid var(--border);
      border-radius: 11px; font-size: 16px; background: #FBFEFC; outline: none;
    }
    .search-input:focus { border-color: var(--green); background: #fff; }
    .chip-row {
      display: flex; gap: 6px; overflow-x: auto; padding-bottom: 2px;
      scrollbar-width: none; -webkit-overflow-scrolling: touch;
    }
    .chip-row::-webkit-scrollbar { display: none; }
    .chip {
      flex: 0 0 auto;
      border: 1px solid var(--border); background: var(--bg); color: var(--text);
      padding: 7px 12px; border-radius: 999px; font-size: 12.5px; font-weight: 600;
      cursor: pointer; white-space: nowrap;
    }
    .chip.active { background: var(--green-deep); border-color: var(--green-deep); color: #fff; }

    /* ================= BADGES & BUTTONS ================= */
    .badge {
      display: inline-flex; align-items: center;
      padding: 4px 9px; border-radius: 999px;
      font-size: 10.5px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.03em;
      white-space: nowrap;
    }
    .badge.ok { background: var(--green-soft); color: var(--green-deep); }
    .badge.warn { background: var(--warn-bg); color: var(--warn); }
    .badge.err { background: var(--danger-bg); color: var(--danger); }

    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 6px;
      min-height: 38px; padding: 8px 13px;
      border: 1px solid var(--border); background: var(--card); color: var(--text);
      border-radius: 10px; font-size: 13px; font-weight: 700; cursor: pointer;
    }
    .btn.primary { background: var(--green); border-color: var(--green); color: #fff; }
    .btn.danger { background: var(--danger-bg); border-color: #f4c4c4; color: var(--danger); }
    .btn.full { width: 100%; }
    .btn-row { display: flex; flex-wrap: wrap; gap: 8px; }

    /* ================= RESPONSIVE DATA VIEW: CARDS ON MOBILE, TABLE ON DESKTOP ================= */
    .mobile-cards { display: flex; flex-direction: column; gap: 10px; }
    .desktop-table-wrap { display: none; overflow-x: auto; }
    @media (min-width: 860px) {
      .mobile-cards { display: none; }
      .desktop-table-wrap { display: block; }
    }
    .m-card {
      border: 1px solid var(--border);
      background: #FCFDFC;
      border-radius: 14px;
      padding: 14px;
    }
    .m-card-top {
      display: flex; align-items: flex-start; justify-content: space-between;
      gap: 10px; margin-bottom: 10px;
    }
    .m-card-title { font-size: 15px; font-weight: 800; color: var(--text); line-height: 1.3; word-break: break-word; }
    .m-card-sub { font-size: 12.5px; color: var(--muted); margin-top: 2px; word-break: break-word; }
    .m-meta {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px 12px; padding: 10px 0;
      border-top: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
      margin-bottom: 10px;
    }
    .m-meta-item { min-width: 0; }
    .m-meta-k { font-size: 10.5px; font-weight: 700; text-transform: uppercase; color: var(--muted); }
    .m-meta-v { font-size: 13px; font-weight: 600; color: var(--text); margin-top: 2px; word-break: break-word; }
    .m-card-actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .m-card-actions .btn { flex: 1 1 auto; min-height: 40px; }

    table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
    th, td { text-align: left; padding: 12px 10px; border-bottom: 1px solid var(--border); vertical-align: middle; }
    th { font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: #FAFDFB; }
    tr:last-child td { border-bottom: none; }

    .load-more-wrap { text-align: center; margin-top: 14px; }
    .empty-state {
      text-align: center; padding: 28px 14px; color: var(--muted); font-size: 14px;
      border: 1px dashed var(--border); border-radius: 14px; background: #FAFDFB;
    }
    .split-grid {
      display: grid; grid-template-columns: 1fr; gap: 16px;
    }
    @media (min-width: 960px) {
      .split-grid { grid-template-columns: 1fr 1fr; }
    }
  </style>
</head>
<body>
  <!-- ================= AUTHENTICATION + MANDATORY 6-DIGIT EMAIL OTP ================= -->
  <section id="loginView" class="auth-shell">
    <div class="login-card">
      <div class="login-header">
        <div class="logo-mark">C</div>
        <h2>ChopPay Admin Console</h2>
        <p>Sierra Leone Marketplace, Escrow Vault &amp; Monime Operations</p>
        <div class="security-pill">2FA Email OTP Protected</div>
      </div>

      <!-- Step 1: Email + Password -->
      <form id="loginForm" onsubmit="handleLoginStep1(event)">
        <div class="field">
          <label for="usernameInput">Admin Email</label>
          <input id="usernameInput" type="email" autocomplete="username" placeholder="Enter your admin email" required />
        </div>
        <div class="field">
          <label for="passwordInput">Password</label>
          <input id="passwordInput" type="password" autocomplete="current-password" placeholder="Enter your admin password" required />
        </div>
        <button id="loginBtn" type="submit" class="submit-btn">Continue &amp; Send OTP</button>
      </form>

      <!-- Step 2: 6-Digit Email OTP -->
      <form id="otpForm" class="hidden" onsubmit="handleVerifyOtp(event)">
        <div id="otpDestinationBanner" class="otp-banner"></div>
        <div class="field">
          <label for="otpInput">6-Digit Verification Code</label>
          <input
            id="otpInput"
            class="otp-input"
            type="text"
            inputmode="numeric"
            autocomplete="one-time-code"
            pattern="[0-9]{6}"
            maxlength="6"
            placeholder="000000"
            oninput="this.value=this.value.replace(/\\D/g,'').slice(0,6)"
            required
          />
        </div>
        <button id="verifyOtpBtn" type="submit" class="submit-btn">Verify OTP &amp; Sign In</button>
        <div class="otp-actions">
          <button id="resendOtpBtn" type="button" class="link-btn" onclick="handleResendOtp()">Resend Code</button>
          <button type="button" class="link-btn" style="color:var(--muted);" onclick="resetToPasswordStep()">&larr; Back to Login</button>
        </div>
      </form>

      <div id="loginInfo" class="ok-box hidden" style="margin-top:14px;margin-bottom:0;"></div>
      <div id="loginError" class="error-box hidden"></div>
    </div>
  </section>

  <!-- ================= AUTHENTICATED RESPONSIVE DASHBOARD ================= -->
  <section id="dashboardView" class="app-shell hidden">
    <!-- Desktop Fixed Sidebar -->
    <aside class="sidebar">
      <div class="sidebar-brand">
        <div class="logo-mark">C</div>
        <div>
          <h1>ChopPay Admin</h1>
          <span>Sierra Leone Platform</span>
        </div>
      </div>
      <nav id="desktopNav" class="nav-scroll"></nav>
      <div class="sidebar-footer">
        <div class="admin-profile-box">
          <strong id="sidebarAdminName">Administrator</strong>
          <span id="sidebarAdminEmail"></span>
          <span id="sidebarAdminRole" class="badge ok" style="margin-top:6px;">SUPER ADMIN</span>
        </div>
        <button class="btn danger full" onclick="signOut()">Sign Out</button>
      </div>
    </aside>

    <!-- Mobile Slide-Over Drawer -->
    <div id="drawerBackdrop" class="drawer-backdrop hidden" onclick="closeDrawer()"></div>
    <aside id="mobileDrawer" class="mobile-drawer hidden">
      <div class="sidebar-brand" style="justify-content:space-between;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="logo-mark">C</div>
          <div>
            <h1>ChopPay Admin</h1>
            <span>Sierra Leone Platform</span>
          </div>
        </div>
        <button class="icon-btn" aria-label="Close menu" onclick="closeDrawer()">&times;</button>
      </div>
      <nav id="mobileNav" class="nav-scroll"></nav>
      <div class="sidebar-footer">
        <div class="admin-profile-box">
          <strong id="drawerAdminName">Administrator</strong>
          <span id="drawerAdminEmail"></span>
          <span id="drawerAdminRole" class="badge ok" style="margin-top:6px;">SUPER ADMIN</span>
        </div>
        <button class="btn danger full" onclick="signOut()">Sign Out</button>
      </div>
    </aside>

    <!-- Main Workspace Column -->
    <div class="main-column">
      <header class="topbar">
        <div class="topbar-left">
          <button class="icon-btn mobile-only" aria-label="Open menu" onclick="openDrawer()">&#9776;</button>
          <div class="topbar-title">
            <h2 id="pageTitle">Overview</h2>
            <span id="pageSubtitle">Live Sierra Leone operations, escrow &amp; compliance</span>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button class="btn" onclick="refreshCurrentTab()">&#8635; Refresh</button>
        </div>
      </header>

      <!-- Mobile Touch-Scrollable Quick Rail -->
      <div id="quickRail" class="quick-rail mobile-only"></div>

      <main class="content-wrap">
        <div id="tabSuccess" class="ok-box hidden"></div>
        <div id="tabError" class="error-box hidden" style="margin-top:0;margin-bottom:14px;"></div>
        <div id="tabContent"></div>
      </main>
    </div>
  </section>

  <script>
    let currentTab = "overview";
    let currentAdmin = null;
    let pendingChallengeToken = null;
    let pendingMaskedEmail = "";
    let resendCooldownTimer = null;
    let resendSecondsLeft = 0;

    // Client-side scalability state (search, status filter, pagination per tab)
    const tabCache = {};
    const tabFilter = {
      restaurants: { q: "", status: "all", limit: 20 },
      escrow: { q: "", status: "all", limit: 20 },
      orders: { q: "", status: "all", limit: 20 },
      users: { q: "", status: "all", limit: 20 },
    };
    let pendingRestaurantsCount = 0;

    const NAV_META = [
      { id: "overview", group: "Operations", label: "Overview", short: "Overview", subtitle: "Real-time KPIs, Monime volume & quick actions" },
      { id: "restaurants", group: "Operations", label: "Restaurants", short: "Restaurants", subtitle: "Merchant onboarding & verification queue" },
      { id: "orders", group: "Operations", label: "Orders", short: "Orders", subtitle: "Delivery, pre-order & table order activity" },
      { id: "escrow", group: "Finance & Safety", label: "Escrow Vault", short: "Escrow", subtitle: "Held funds, delivery codes & dispute settlement" },
      { id: "governance", group: "Finance & Safety", label: "Finance & Logs", short: "Finance", subtitle: "Settled transactions, SMTP outbox & audit trail" },
      { id: "users", group: "Access & Team", label: "Mobile Users", short: "Users", subtitle: "Customers & restaurant owner accounts" },
      { id: "staff", group: "Access & Team", label: "Admin Team", short: "Team", subtitle: "Role-based staff logins & instant revocation", superOnly: true },
      { id: "security", group: "Access & Team", label: "Security & 2FA", short: "Security", subtitle: "Admin credentials & mandatory Email OTP settings" },
    ];

    const fmtNle = (minor) => "NLe " + ((Number(minor || 0)) / 100).toFixed(2);
    const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[c]));
    const badge = (status) => {
      const s = String(status || "").toLowerCase();
      const cls = ["approved","active","succeeded","paid","released","sent","completed","resolved_merchant"].includes(s)
        ? "ok"
        : ["rejected","suspended","failed","disputed","cancelled","refunded","inactive"].includes(s)
          ? "err"
          : "warn";
      return '<span class="badge ' + cls + '">' + esc(String(status || "").replace(/_/g, " ")) + '</span>';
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
        if (
          res.status === 401 &&
          path !== "/login" &&
          path !== "/login/verify-otp" &&
          path !== "/login/resend-otp" &&
          path !== "/me"
        ) {
          showLoginScreen(data.error || "Session expired. Please sign in again.");
        }
        const err = new Error(data.error || ("Request failed (HTTP " + res.status + ")"));
        err.data = data;
        err.status = res.status;
        throw err;
      }
      return data;
    }

    /* ================= LOGIN & 2FA OTP FLOW ================= */
    function showLoginError(msg) {
      const el = document.getElementById("loginError");
      if (!msg) { el.classList.add("hidden"); el.textContent = ""; return; }
      el.textContent = msg;
      el.classList.remove("hidden");
    }

    function showLoginInfo(msg) {
      const el = document.getElementById("loginInfo");
      if (!msg) { el.classList.add("hidden"); el.textContent = ""; return; }
      el.textContent = msg;
      el.classList.remove("hidden");
    }

    function startResendCooldown(seconds) {
      if (resendCooldownTimer) clearInterval(resendCooldownTimer);
      resendSecondsLeft = Math.max(0, Number(seconds || 30));
      const btn = document.getElementById("resendOtpBtn");
      const update = () => {
        if (resendSecondsLeft > 0) {
          btn.disabled = true;
          btn.textContent = "Resend Code (" + resendSecondsLeft + "s)";
        } else {
          btn.disabled = false;
          btn.textContent = "Resend Code";
          if (resendCooldownTimer) { clearInterval(resendCooldownTimer); resendCooldownTimer = null; }
        }
      };
      update();
      resendCooldownTimer = setInterval(() => {
        resendSecondsLeft--;
        update();
      }, 1000);
    }

    function resetToPasswordStep() {
      pendingChallengeToken = null;
      pendingMaskedEmail = "";
      if (resendCooldownTimer) { clearInterval(resendCooldownTimer); resendCooldownTimer = null; }
      document.getElementById("otpForm").classList.add("hidden");
      document.getElementById("loginForm").classList.remove("hidden");
      document.getElementById("otpInput").value = "";
      showLoginError("");
      showLoginInfo("");
    }

    function showOtpStep(challengeToken, maskedEmail, cooldownSeconds) {
      pendingChallengeToken = challengeToken;
      pendingMaskedEmail = maskedEmail;
      document.getElementById("loginForm").classList.add("hidden");
      document.getElementById("otpForm").classList.remove("hidden");
      document.getElementById("otpDestinationBanner").innerHTML =
        '<strong>Check your email</strong><br />We sent a 6-digit verification code to <strong>' +
        esc(maskedEmail) +
        '</strong>. It expires in 10 minutes.';
      const otpInput = document.getElementById("otpInput");
      otpInput.value = "";
      otpInput.focus();
      startResendCooldown(cooldownSeconds || 30);
    }

    async function handleLoginStep1(ev) {
      ev.preventDefault();
      const btn = document.getElementById("loginBtn");
      const username = document.getElementById("usernameInput").value.trim();
      const password = document.getElementById("passwordInput").value;
      btn.disabled = true;
      btn.textContent = "Sending Verification OTP...";
      showLoginError("");
      showLoginInfo("");
      try {
        const res = await api("/login", "POST", { username, password });
        document.getElementById("passwordInput").value = "";
        if (res.requiresOtp && res.challengeToken) {
          showOtpStep(res.challengeToken, res.maskedEmail, res.resendCooldownSeconds);
        } else if (res.admin) {
          showDashboard(res.admin);
        }
      } catch (err) {
        showLoginError(err.message);
      } finally {
        btn.disabled = false;
        btn.textContent = "Continue & Send OTP";
      }
    }

    async function handleVerifyOtp(ev) {
      ev.preventDefault();
      const btn = document.getElementById("verifyOtpBtn");
      const otpCode = document.getElementById("otpInput").value.replace(/\\D/g, "");
      if (otpCode.length !== 6) {
        showLoginError("Please enter the 6-digit OTP code from your email.");
        return;
      }
      btn.disabled = true;
      btn.textContent = "Verifying OTP...";
      showLoginError("");
      showLoginInfo("");
      try {
        const res = await api("/login/verify-otp", "POST", {
          challengeToken: pendingChallengeToken,
          otpCode,
        });
        resetToPasswordStep();
        showDashboard(res.admin);
      } catch (err) {
        showLoginError(err.message);
        if (err.data && err.data.burned) {
          setTimeout(() => resetToPasswordStep(), 1800);
        }
      } finally {
        btn.disabled = false;
        btn.textContent = "Verify OTP & Sign In";
      }
    }

    async function handleResendOtp() {
      if (!pendingChallengeToken || resendSecondsLeft > 0) return;
      const btn = document.getElementById("resendOtpBtn");
      btn.disabled = true;
      btn.textContent = "Sending...";
      showLoginError("");
      showLoginInfo("");
      try {
        const res = await api("/login/resend-otp", "POST", {
          challengeToken: pendingChallengeToken,
        });
        showLoginInfo("A fresh 6-digit code was sent to " + (res.maskedEmail || pendingMaskedEmail) + ".");
        startResendCooldown(res.resendCooldownSeconds || 30);
      } catch (err) {
        showLoginError(err.message);
        btn.disabled = false;
        btn.textContent = "Resend Code";
      }
    }

    /* ================= SHELL & NAVIGATION ================= */
    function openDrawer() {
      document.getElementById("drawerBackdrop").classList.remove("hidden");
      document.getElementById("mobileDrawer").classList.remove("hidden");
    }

    function closeDrawer() {
      document.getElementById("drawerBackdrop").classList.add("hidden");
      document.getElementById("mobileDrawer").classList.add("hidden");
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
      closeDrawer();
      document.getElementById("dashboardView").classList.add("hidden");
      document.getElementById("loginView").classList.remove("hidden");
      resetToPasswordStep();
      showLoginError(reason || "");
    }

    function renderNavigation() {
      const items = NAV_META.filter((m) => !m.superOnly || (currentAdmin && currentAdmin.role === "super_admin"));
      const groups = ["Operations", "Finance & Safety", "Access & Team"];
      let sidebarHtml = "";
      for (const grp of groups) {
        const grpItems = items.filter((i) => i.group === grp);
        if (!grpItems.length) continue;
        sidebarHtml += '<div class="nav-group-label">' + esc(grp) + '</div>';
        for (const item of grpItems) {
          const activeCls = item.id === currentTab ? " active" : "";
          const countPill =
            item.id === "restaurants" && pendingRestaurantsCount > 0
              ? '<span class="nav-pill-count">' + pendingRestaurantsCount + '</span>'
              : "";
          sidebarHtml +=
            '<button class="nav-item' + activeCls + '" onclick="switchTab(\\'' + item.id + '\\')">' +
              '<span>' + esc(item.label) + '</span>' + countPill +
            '</button>';
        }
      }
      document.getElementById("desktopNav").innerHTML = sidebarHtml;
      document.getElementById("mobileNav").innerHTML = sidebarHtml;

      document.getElementById("quickRail").innerHTML = items.map((item) => {
        const activeCls = item.id === currentTab ? " active" : "";
        const suffix = item.id === "restaurants" && pendingRestaurantsCount > 0 ? " (" + pendingRestaurantsCount + ")" : "";
        return '<button class="rail-pill' + activeCls + '" onclick="switchTab(\\'' + item.id + '\\')">' + esc(item.short + suffix) + '</button>';
      }).join("");

      const activeMeta = NAV_META.find((m) => m.id === currentTab) || NAV_META[0];
      document.getElementById("pageTitle").textContent = activeMeta.label;
      document.getElementById("pageSubtitle").textContent = activeMeta.subtitle;
    }

    function showDashboard(admin) {
      currentAdmin = admin;
      const roleLabel = (admin.role || "super_admin").replace(/_/g, " ").toUpperCase();
      for (const prefix of ["sidebar", "drawer"]) {
        document.getElementById(prefix + "AdminName").textContent = admin.displayName;
        document.getElementById(prefix + "AdminEmail").textContent = admin.username;
        document.getElementById(prefix + "AdminRole").textContent = roleLabel;
      }
      document.getElementById("loginView").classList.add("hidden");
      document.getElementById("dashboardView").classList.remove("hidden");
      showLoginError("");
      switchTab("overview");
    }

    async function signOut() {
      try { await api("/logout", "POST", {}); } catch (_) {}
      showLoginScreen("");
    }

    async function switchTab(tab) {
      currentTab = tab;
      closeDrawer();
      renderNavigation();
      await refreshCurrentTab();
    }

    async function refreshCurrentTab(okBanner) {
      showBanner("", okBanner || "");
      const el = document.getElementById("tabContent");
      el.innerHTML = '<div class="panel"><span class="muted">Loading live ChopPay Cloud data...</span></div>';
      try {
        if (currentTab === "overview") await renderOverview(el);
        else if (currentTab === "restaurants") await loadAndRenderRestaurants(el);
        else if (currentTab === "escrow") await loadAndRenderEscrow(el);
        else if (currentTab === "orders") await loadAndRenderOrders(el);
        else if (currentTab === "users") await loadAndRenderUsers(el);
        else if (currentTab === "governance") await renderGovernance(el);
        else if (currentTab === "staff") await renderAdminStaff(el);
        else if (currentTab === "security") renderSecurity(el);
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    function setFilter(section, key, val) {
      tabFilter[section][key] = val;
      if (key !== "limit") tabFilter[section].limit = 20;
      const el = document.getElementById("tabContent");
      if (section === "restaurants") paintRestaurants(el);
      else if (section === "escrow") paintEscrow(el);
      else if (section === "orders") paintOrders(el);
      else if (section === "users") paintUsers(el);
    }

    function loadMore(section) {
      tabFilter[section].limit += 20;
      const el = document.getElementById("tabContent");
      if (section === "restaurants") paintRestaurants(el);
      else if (section === "escrow") paintEscrow(el);
      else if (section === "orders") paintOrders(el);
      else if (section === "users") paintUsers(el);
    }

    /* ================= OVERVIEW ================= */
    async function renderOverview(el) {
      const ov = await api("/overview");
      pendingRestaurantsCount = Number(ov.pendingRestaurants || 0);
      renderNavigation();
      el.innerHTML =
        '<div class="grid-kpi kpi-6">' +
          '<div class="kpi"><div class="label">Real Users</div><div class="value">' + esc(ov.totalUsers) + '</div><div class="sub">Active mobile accounts</div></div>' +
          '<div class="kpi"><div class="label">Restaurants</div><div class="value">' + esc(ov.totalRestaurants) + '</div><div class="sub">' + esc(ov.pendingRestaurants) + ' pending review</div></div>' +
          '<div class="kpi"><div class="label">Total Orders</div><div class="value">' + esc(ov.totalOrders) + '</div><div class="sub">All order channels</div></div>' +
          '<div class="kpi"><div class="label">Verified Volume</div><div class="value">' + fmtNle(ov.totalRevenueMinor) + '</div><div class="sub">Monime settled</div></div>' +
          '<div class="kpi"><div class="label">Escrow Held</div><div class="value">' + fmtNle(ov.totalHeldMinor) + '</div><div class="sub">Locked until delivery</div></div>' +
          '<div class="kpi"><div class="label">Open Disputes</div><div class="value">' + esc(ov.openDisputesCount) + '</div><div class="sub">Requires review</div></div>' +
        '</div>' +
        '<div class="split-grid">' +
          '<div class="panel">' +
            '<div class="panel-head"><h3>Quick Operations</h3><span class="badge ok">1.5% Platform Fee</span></div>' +
            '<p class="muted" style="margin-top:0;line-height:1.55;">Review new Sierra Leone merchant onboarding requests, monitor Escrow Vault releases, or clean up sample development seed restaurants.</p>' +
            '<div class="btn-row">' +
              '<button class="btn primary" onclick="switchTab(\\'restaurants\\')">Review Restaurants (' + esc(ov.pendingRestaurants) + ' Pending)</button>' +
              '<button class="btn" onclick="switchTab(\\'escrow\\')">Open Escrow Vault</button>' +
              (ov.demoRestaurantsCount > 0 && currentAdmin && currentAdmin.role === "super_admin"
                ? '<button class="btn danger" onclick="clearDemoFood()">Clear ' + esc(ov.demoRestaurantsCount) + ' [Demo] Venues</button>'
                : (ov.demoRestaurantsCount === 0 ? '<span class="badge ok">Demo Food Cleared</span>' : '')) +
            '</div>' +
          '</div>' +
          '<div class="panel">' +
            '<div class="panel-head"><h3>Sierra Leone Payment &amp; Security Posture</h3><span class="badge ok">Live</span></div>' +
            '<div class="m-meta" style="border-top:none;padding-top:0;margin-bottom:0;border-bottom:none;">' +
              '<div class="m-meta-item"><div class="m-meta-k">MoMo Channels</div><div class="m-meta-v">Orange (m17), AfriMoney (m18), Q Money (m13)</div></div>' +
              '<div class="m-meta-item"><div class="m-meta-k">Admin Auth</div><div class="m-meta-v">PBKDF2-SHA256 + Mandatory Email OTP</div></div>' +
              '<div class="m-meta-item"><div class="m-meta-k">Escrow Released</div><div class="m-meta-v">' + fmtNle(ov.totalReleasedMinor) + '</div></div>' +
              '<div class="m-meta-item"><div class="m-meta-k">Customer Refunds</div><div class="m-meta-v">' + fmtNle(ov.totalRefundedMinor) + '</div></div>' +
            '</div>' +
          '</div>' +
        '</div>';
    }

    async function clearDemoFood() {
      if (!confirm("Remove all sample [Demo] restaurants and demo food items? Real users and real restaurants will NOT be touched.")) return;
      try {
        const res = await api("/demo/clear", "POST", {});
        await refreshCurrentTab("Removed " + res.deletedRestaurants + " demo restaurants and " + res.deletedMeals + " demo meals.");
      } catch (err) {
        showBanner(err.message, "");
      }
    }

    /* ================= RESTAURANTS ================= */
    async function loadAndRenderRestaurants(el) {
      tabCache.restaurants = (await api("/restaurants")) || [];
      pendingRestaurantsCount = tabCache.restaurants.filter((r) => r.verificationStatus === "pending").length;
      renderNavigation();
      paintRestaurants(el);
    }

    function paintRestaurants(el) {
      const all = tabCache.restaurants || [];
      const f = tabFilter.restaurants;
      const q = f.q.toLowerCase();
      const filtered = all.filter((r) => {
        if (f.status !== "all" && r.verificationStatus !== f.status) return false;
        if (!q) return true;
        return [r.name, r.email, r.phone, r.city, r.cuisineLabel].join(" ").toLowerCase().includes(q);
      });
      const shown = filtered.slice(0, f.limit);
      const counts = {
        all: all.length,
        pending: all.filter((r) => r.verificationStatus === "pending").length,
        approved: all.filter((r) => r.verificationStatus === "approved").length,
        suspended: all.filter((r) => r.verificationStatus === "suspended").length,
      };

      const actionButtons = (r) =>
        (r.verificationStatus !== "approved"
          ? '<button class="btn primary" onclick="reviewRestaurant(\\'' + esc(r._id) + '\\', \\'approved\\')">Approve</button>'
          : '') +
        (r.verificationStatus !== "rejected"
          ? '<button class="btn danger" onclick="reviewRestaurant(\\'' + esc(r._id) + '\\', \\'rejected\\')">Reject</button>'
          : '') +
        (r.verificationStatus !== "suspended"
          ? '<button class="btn" onclick="reviewRestaurant(\\'' + esc(r._id) + '\\', \\'suspended\\')">Suspend</button>'
          : '');

      const cards = shown.map((r) =>
        '<div class="m-card">' +
          '<div class="m-card-top">' +
            '<div><div class="m-card-title">' + esc(r.name) + (r.isDemoSeed ? ' <span class="badge warn">DEMO</span>' : '') + '</div>' +
            '<div class="m-card-sub">' + esc(r.cuisineLabel) + ' &bull; ' + esc(r.city) + '</div></div>' +
            badge(r.verificationStatus) +
          '</div>' +
          '<div class="m-meta">' +
            '<div class="m-meta-item"><div class="m-meta-k">Email</div><div class="m-meta-v">' + esc(r.email || "—") + '</div></div>' +
            '<div class="m-meta-item"><div class="m-meta-k">Phone</div><div class="m-meta-v">' + esc(r.phone || "—") + '</div></div>' +
          '</div>' +
          '<div class="m-card-actions">' + actionButtons(r) + '</div>' +
        '</div>'
      ).join("");

      const rows = shown.map((r) =>
        '<tr>' +
          '<td><strong>' + esc(r.name) + '</strong> ' + (r.isDemoSeed ? '<span class="badge warn">DEMO</span>' : '') +
          '<div class="muted">' + esc(r.cuisineLabel) + ' &bull; ' + esc(r.city) + '</div></td>' +
          '<td>' + esc(r.email || "—") + '<div class="muted">' + esc(r.phone || "—") + '</div></td>' +
          '<td>' + badge(r.verificationStatus) + '</td>' +
          '<td><div class="btn-row">' + actionButtons(r) + '</div></td>' +
        '</tr>'
      ).join("");

      el.innerHTML =
        '<div class="panel">' +
          '<div class="panel-head"><h3>Restaurants &amp; Verification (' + filtered.length + ')</h3></div>' +
          '<div class="filter-bar">' +
            '<input class="search-input" type="search" placeholder="Search name, city, email..." value="' + esc(f.q) + '" oninput="setFilter(\\'restaurants\\',\\'q\\',this.value)" />' +
            '<div class="chip-row">' +
              ['all','pending','approved','suspended'].map((st) =>
                '<button class="chip' + (f.status === st ? ' active' : '') + '" onclick="setFilter(\\'restaurants\\',\\'status\\',\\'' + st + '\\')">' +
                st[0].toUpperCase() + st.slice(1) + ' (' + counts[st] + ')</button>'
              ).join("") +
            '</div>' +
          '</div>' +
          (shown.length
            ? '<div class="mobile-cards">' + cards + '</div>' +
              '<div class="desktop-table-wrap"><table><thead><tr><th>Restaurant</th><th>Contact</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
            : '<div class="empty-state">No matching restaurants found.</div>') +
          (filtered.length > shown.length
            ? '<div class="load-more-wrap"><button class="btn" onclick="loadMore(\\'restaurants\\')">Load More (' + shown.length + ' of ' + filtered.length + ')</button></div>'
            : '') +
        '</div>';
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

    /* ================= ESCROW VAULT ================= */
    async function loadAndRenderEscrow(el) {
      tabCache.escrow = (await api("/escrow")) || { holds: [] };
      paintEscrow(el);
    }

    function paintEscrow(el) {
      const vault = tabCache.escrow || { holds: [] };
      const all = vault.holds || [];
      const f = tabFilter.escrow;
      const q = f.q.toLowerCase();
      const filtered = all.filter((h) => {
        if (f.status === "active" && !["held", "delivery_proof_submitted", "disputed"].includes(h.status)) return false;
        if (f.status !== "all" && f.status !== "active" && h.status !== f.status) return false;
        if (!q) return true;
        return [h.escrowCode, h.restaurantName, h.status, h.disputeReason].join(" ").toLowerCase().includes(q);
      });
      const shown = filtered.slice(0, f.limit);

      const escrowBtns = (h) => ["held", "delivery_proof_submitted", "disputed"].includes(h.status)
        ? '<button class="btn primary" onclick="resolveEscrow(\\'' + esc(h._id) + '\\', \\'release_to_merchant\\')">Release 100%</button>' +
          '<button class="btn" onclick="resolveEscrow(\\'' + esc(h._id) + '\\', \\'partial_split\\', ' + Math.round((h.merchantNetMinor || 0) * 0.8) + ')">80/20 Split</button>' +
          '<button class="btn danger" onclick="resolveEscrow(\\'' + esc(h._id) + '\\', \\'refund_customer\\')">Refund</button>'
        : '<span class="muted">Finalized</span>';

      const cards = shown.map((h) =>
        '<div class="m-card">' +
          '<div class="m-card-top">' +
            '<div><div class="m-card-title mono">' + esc(h.escrowCode) + '</div><div class="m-card-sub">' + esc(h.restaurantName || "Restaurant") + '</div></div>' +
            badge(h.status) +
          '</div>' +
          '<div class="m-meta">' +
            '<div class="m-meta-item"><div class="m-meta-k">Gross Locked</div><div class="m-meta-v">' + fmtNle(h.grossAmountMinor) + '</div></div>' +
            '<div class="m-meta-item"><div class="m-meta-k">Merchant Net</div><div class="m-meta-v">' + fmtNle(h.merchantNetMinor) + '</div></div>' +
          '</div>' +
          (h.disputeReason ? '<div class="muted" style="margin-bottom:10px;">Dispute: ' + esc(h.disputeReason) + '</div>' : '') +
          '<div class="m-card-actions">' + escrowBtns(h) + '</div>' +
        '</div>'
      ).join("");

      const rows = shown.map((h) =>
        '<tr>' +
          '<td class="mono">' + esc(h.escrowCode) + '<div class="muted">' + esc(h.restaurantName || "") + '</div></td>' +
          '<td>' + fmtNle(h.grossAmountMinor) + '<div class="muted">Net: ' + fmtNle(h.merchantNetMinor) + '</div></td>' +
          '<td>' + badge(h.status) + (h.disputeReason ? '<div class="muted">' + esc(h.disputeReason) + '</div>' : '') + '</td>' +
          '<td><div class="btn-row">' + escrowBtns(h) + '</div></td>' +
        '</tr>'
      ).join("");

      el.innerHTML =
        '<div class="grid-kpi kpi-4">' +
          '<div class="kpi"><div class="label">Held in Escrow</div><div class="value">' + fmtNle(vault.totalHeldMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Released</div><div class="value">' + fmtNle(vault.totalReleasedMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Refunded</div><div class="value">' + fmtNle(vault.totalRefundedMinor) + '</div></div>' +
          '<div class="kpi"><div class="label">Open Disputes</div><div class="value">' + esc(vault.openDisputesCount) + '</div></div>' +
        '</div>' +
        '<div class="panel">' +
          '<div class="panel-head"><h3>ChopPay Escrow Holds (' + filtered.length + ')</h3></div>' +
          '<div class="filter-bar">' +
            '<input class="search-input" type="search" placeholder="Search escrow code or restaurant..." value="' + esc(f.q) + '" oninput="setFilter(\\'escrow\\',\\'q\\',this.value)" />' +
            '<div class="chip-row">' +
              [['all','All'],['active','Actionable'],['disputed','Disputed'],['released','Released'],['refunded','Refunded']].map(([k,lbl]) =>
                '<button class="chip' + (f.status === k ? ' active' : '') + '" onclick="setFilter(\\'escrow\\',\\'status\\',\\'' + k + '\\')">' + lbl + '</button>'
              ).join("") +
            '</div>' +
          '</div>' +
          (shown.length
            ? '<div class="mobile-cards">' + cards + '</div>' +
              '<div class="desktop-table-wrap"><table><thead><tr><th>Escrow Code</th><th>Amount</th><th>Status</th><th>Resolution</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
            : '<div class="empty-state">No escrow holds match this filter.</div>') +
          (filtered.length > shown.length
            ? '<div class="load-more-wrap"><button class="btn" onclick="loadMore(\\'escrow\\')">Load More (' + shown.length + ' of ' + filtered.length + ')</button></div>'
            : '') +
        '</div>';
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

    /* ================= ORDERS ================= */
    async function loadAndRenderOrders(el) {
      tabCache.orders = (await api("/orders")) || [];
      paintOrders(el);
    }

    function paintOrders(el) {
      const all = tabCache.orders || [];
      const f = tabFilter.orders;
      const q = f.q.toLowerCase();
      const filtered = all.filter((o) => {
        if (f.status === "paid" && o.paymentStatus !== "paid") return false;
        if (f.status === "unpaid" && o.paymentStatus === "paid") return false;
        if (!q) return true;
        return [o.orderReference, o.restaurantName, o.orderType, o.status, o.paymentStatus].join(" ").toLowerCase().includes(q);
      });
      const shown = filtered.slice(0, f.limit);

      const cards = shown.map((o) =>
        '<div class="m-card">' +
          '<div class="m-card-top">' +
            '<div><div class="m-card-title mono">' + esc(o.orderReference) + '</div><div class="m-card-sub">' + esc(o.restaurantName) + '</div></div>' +
            badge(o.paymentStatus) +
          '</div>' +
          '<div class="m-meta" style="border-bottom:none;margin-bottom:0;padding-bottom:0;">' +
            '<div class="m-meta-item"><div class="m-meta-k">Total</div><div class="m-meta-v">' + fmtNle(o.totalAmountMinor) + '</div></div>' +
            '<div class="m-meta-item"><div class="m-meta-k">Type &amp; Status</div><div class="m-meta-v">' + esc(o.orderType) + ' &bull; ' + badge(o.status) + '</div></div>' +
          '</div>' +
        '</div>'
      ).join("");

      const rows = shown.map((o) =>
        '<tr>' +
          '<td class="mono">' + esc(o.orderReference) + '<div class="muted">' + esc(o.orderType) + '</div></td>' +
          '<td>' + esc(o.restaurantName) + '</td>' +
          '<td><strong>' + fmtNle(o.totalAmountMinor) + '</strong></td>' +
          '<td>' + badge(o.paymentStatus) + ' ' + badge(o.status) + '</td>' +
        '</tr>'
      ).join("");

      el.innerHTML =
        '<div class="panel">' +
          '<div class="panel-head"><h3>Platform Orders (' + filtered.length + ')</h3></div>' +
          '<div class="filter-bar">' +
            '<input class="search-input" type="search" placeholder="Search order ref or restaurant..." value="' + esc(f.q) + '" oninput="setFilter(\\'orders\\',\\'q\\',this.value)" />' +
            '<div class="chip-row">' +
              [['all','All'],['paid','Paid'],['unpaid','Unpaid']].map(([k,lbl]) =>
                '<button class="chip' + (f.status === k ? ' active' : '') + '" onclick="setFilter(\\'orders\\',\\'status\\',\\'' + k + '\\')">' + lbl + '</button>'
              ).join("") +
            '</div>' +
          '</div>' +
          (shown.length
            ? '<div class="mobile-cards">' + cards + '</div>' +
              '<div class="desktop-table-wrap"><table><thead><tr><th>Reference</th><th>Restaurant</th><th>Total</th><th>Status</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
            : '<div class="empty-state">No matching orders found.</div>') +
          (filtered.length > shown.length
            ? '<div class="load-more-wrap"><button class="btn" onclick="loadMore(\\'orders\\')">Load More (' + shown.length + ' of ' + filtered.length + ')</button></div>'
            : '') +
        '</div>';
    }

    /* ================= MOBILE USERS ================= */
    async function loadAndRenderUsers(el) {
      tabCache.users = (await api("/users")) || [];
      paintUsers(el);
    }

    function paintUsers(el) {
      const all = tabCache.users || [];
      const f = tabFilter.users;
      const q = f.q.toLowerCase();
      const filtered = all.filter((u) => {
        if (f.status !== "all" && u.accountType !== f.status) return false;
        if (!q) return true;
        return [u.fullName, u.email, u.phoneNumber, u.defaultCity, u.accountType].join(" ").toLowerCase().includes(q);
      });
      const shown = filtered.slice(0, f.limit);

      const userBtn = (u) => u.status === "active"
        ? '<button class="btn danger" onclick="setUserStatus(\\'' + esc(u._id) + '\\', \\'suspended\\')">Suspend Account</button>'
        : '<button class="btn primary" onclick="setUserStatus(\\'' + esc(u._id) + '\\', \\'active\\')">Reactivate Account</button>';

      const cards = shown.map((u) =>
        '<div class="m-card">' +
          '<div class="m-card-top">' +
            '<div><div class="m-card-title">' + esc(u.fullName) + '</div><div class="m-card-sub">' + esc(u.email) + '</div></div>' +
            badge(u.status) +
          '</div>' +
          '<div class="m-meta">' +
            '<div class="m-meta-item"><div class="m-meta-k">Account Role</div><div class="m-meta-v">' + badge(u.accountType) + '</div></div>' +
            '<div class="m-meta-item"><div class="m-meta-k">City / Phone</div><div class="m-meta-v">' + esc(u.defaultCity || "—") + (u.phoneNumber ? '<br/>' + esc(u.phoneNumber) : '') + '</div></div>' +
          '</div>' +
          '<div class="m-card-actions">' + userBtn(u) + '</div>' +
        '</div>'
      ).join("");

      const rows = shown.map((u) =>
        '<tr>' +
          '<td><strong>' + esc(u.fullName) + '</strong><div class="muted">' + esc(u.email) + '</div></td>' +
          '<td>' + badge(u.accountType) + '</td>' +
          '<td>' + esc(u.defaultCity || "—") + '<div class="muted">' + esc(u.phoneNumber || "—") + '</div></td>' +
          '<td>' + badge(u.status) + '</td>' +
          '<td>' + userBtn(u) + '</td>' +
        '</tr>'
      ).join("");

      el.innerHTML =
        '<div class="panel">' +
          '<div class="panel-head"><h3>Registered Mobile Accounts (' + filtered.length + ')</h3></div>' +
          '<div class="filter-bar">' +
            '<input class="search-input" type="search" placeholder="Search name, email, city, phone..." value="' + esc(f.q) + '" oninput="setFilter(\\'users\\',\\'q\\',this.value)" />' +
            '<div class="chip-row">' +
              [['all','All'],['customer','Customers'],['restaurant_owner','Restaurants']].map(([k,lbl]) =>
                '<button class="chip' + (f.status === k ? ' active' : '') + '" onclick="setFilter(\\'users\\',\\'status\\',\\'' + k + '\\')">' + lbl + '</button>'
              ).join("") +
            '</div>' +
          '</div>' +
          (shown.length
            ? '<div class="mobile-cards">' + cards + '</div>' +
              '<div class="desktop-table-wrap"><table><thead><tr><th>User</th><th>Role</th><th>City / Phone</th><th>Status</th><th>Action</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
            : '<div class="empty-state">No matching users found.</div>') +
          (filtered.length > shown.length
            ? '<div class="load-more-wrap"><button class="btn" onclick="loadMore(\\'users\\')">Load More (' + shown.length + ' of ' + filtered.length + ')</button></div>'
            : '') +
        '</div>';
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

    /* ================= FINANCE, OUTBOX & AUDIT ================= */
    async function renderGovernance(el) {
      const g = await api("/governance");
      const txns = g.txns || [];
      const emails = (g.emails || []).slice(0, 20);
      const logs = (g.logs || []).slice(0, 20);

      const emailCards = emails.map((e) =>
        '<div class="m-card">' +
          '<div class="m-card-top"><div><div class="m-card-title">' + esc(e.subject) + '</div><div class="m-card-sub">' + esc(e.toEmail) + '</div></div>' + badge(e.status) + '</div>' +
        '</div>'
      ).join("");
      const emailRows = emails.map((e) =>
        '<tr><td>' + esc(e.toEmail) + '</td><td>' + esc(e.subject) + '</td><td>' + badge(e.status) + '</td></tr>'
      ).join("");

      const logCards = logs.map((l) =>
        '<div class="m-card">' +
          '<div class="m-card-top"><div><div class="m-card-title mono">' + esc(l.action) + '</div><div class="m-card-sub">' + esc(l.entityType) + ' &bull; ' + esc(l.entityId) + '</div></div></div>' +
        '</div>'
      ).join("");
      const logRows = logs.map((l) =>
        '<tr><td class="mono">' + esc(l.action) + '</td><td>' + esc(l.entityType) + '</td><td class="mono">' + esc(l.entityId) + '</td></tr>'
      ).join("");

      el.innerHTML =
        '<div class="panel"><div class="panel-head"><h3>Recent Settled Transactions (' + txns.length + ')</h3></div>' +
          (txns.length
            ? '<div class="mobile-cards">' + txns.slice(0, 10).map((t) =>
                '<div class="m-card"><div class="m-card-top"><div><div class="m-card-title mono">' + esc(t.transactionReference) + '</div><div class="m-card-sub">' + fmtNle(t.amountMinor) + '</div></div>' + badge(t.status) + '</div></div>'
              ).join("") + '</div>' +
              '<div class="desktop-table-wrap"><table><thead><tr><th>Reference</th><th>Amount</th><th>Status</th></tr></thead><tbody>' +
                txns.slice(0, 15).map((t) => '<tr><td class="mono">' + esc(t.transactionReference) + '</td><td><strong>' + fmtNle(t.amountMinor) + '</strong></td><td>' + badge(t.status) + '</td></tr>').join("") +
              '</tbody></table></div>'
            : '<div class="empty-state">No settled transactions yet.</div>') +
        '</div>' +
        '<div class="panel"><div class="panel-head"><h3>SMTP Outbox &amp; 2FA Delivery Log (' + emails.length + ')</h3></div>' +
          (emails.length
            ? '<div class="mobile-cards">' + emailCards + '</div>' +
              '<div class="desktop-table-wrap"><table><thead><tr><th>Recipient</th><th>Subject</th><th>Status</th></tr></thead><tbody>' + emailRows + '</tbody></table></div>'
            : '<div class="empty-state">No emails recorded yet.</div>') +
        '</div>' +
        '<div class="panel"><div class="panel-head"><h3>Security Audit Log (' + logs.length + ')</h3></div>' +
          (logs.length
            ? '<div class="mobile-cards">' + logCards + '</div>' +
              '<div class="desktop-table-wrap"><table><thead><tr><th>Action</th><th>Entity</th><th>ID</th></tr></thead><tbody>' + logRows + '</tbody></table></div>'
            : '<div class="empty-state">No audit entries yet.</div>') +
        '</div>';
    }

    /* ================= ADMIN TEAM ================= */
    async function renderAdminStaff(el) {
      const list = (await api("/staff")) || [];
      const staffAction = (a) => {
        const isSelf = currentAdmin && a.username === currentAdmin.username;
        if (isSelf) return '<span class="muted">Current Super Admin</span>';
        return a.isActive
          ? '<button class="btn danger" onclick="toggleAdminStaff(\\'' + esc(a._id) + '\\', false)">Deactivate</button>'
          : '<button class="btn primary" onclick="toggleAdminStaff(\\'' + esc(a._id) + '\\', true)">Reactivate</button>';
      };

      const cards = list.map((a) =>
        '<div class="m-card">' +
          '<div class="m-card-top">' +
            '<div><div class="m-card-title">' + esc(a.displayName) + '</div><div class="m-card-sub">' + esc(a.username) + '</div></div>' +
            badge(a.isActive ? "active" : "inactive") +
          '</div>' +
          '<div class="m-meta"><div class="m-meta-item"><div class="m-meta-k">Role</div><div class="m-meta-v">' + badge(a.role || "super_admin") + '</div></div>' +
          '<div class="m-meta-item"><div class="m-meta-k">2FA OTP</div><div class="m-meta-v">Enforced via Email</div></div></div>' +
          '<div class="m-card-actions">' + staffAction(a) + '</div>' +
        '</div>'
      ).join("");

      const rows = list.map((a) =>
        '<tr>' +
          '<td><strong>' + esc(a.displayName) + '</strong><div class="muted">' + esc(a.username) + '</div></td>' +
          '<td>' + badge(a.role || "super_admin") + '</td>' +
          '<td>' + badge(a.isActive ? "active" : "inactive") + '</td>' +
          '<td>' + staffAction(a) + '</td>' +
        '</tr>'
      ).join("");

      el.innerHTML =
        '<div class="split-grid">' +
          '<div class="panel">' +
            '<div class="panel-head"><h3>Add Admin Staff Login</h3></div>' +
            '<p class="muted" style="margin-top:0;line-height:1.5;">Every staff login automatically requires a 6-digit email OTP on every sign-in. Deactivating revokes all active sessions immediately.</p>' +
            '<form onsubmit="handleCreateAdminStaff(event)">' +
              '<div class="field"><label>Staff Full Name *</label><input id="staffName" type="text" placeholder="e.g. Aminata Koroma" required /></div>' +
              '<div class="field"><label>Staff Email (receives Login OTP) *</label><input id="staffUser" type="email" placeholder="e.g. support@choppay.sl" required /></div>' +
              '<div class="field"><label>Role *</label>' +
                '<select id="staffRole">' +
                  '<option value="support_admin">Support &amp; Dispute Admin</option>' +
                  '<option value="finance_admin">Finance &amp; Audit Admin</option>' +
                  '<option value="super_admin">Super Admin (Full Control)</option>' +
                '</select>' +
              '</div>' +
              '<div class="field"><label>Initial Password (min 8 chars) *</label><input id="staffPw" type="password" minlength="8" required /></div>' +
              '<button class="submit-btn" type="submit">Create Admin Staff Login</button>' +
            '</form>' +
          '</div>' +
          '<div class="panel">' +
            '<div class="panel-head"><h3>Admin Team Directory (' + list.length + ')</h3></div>' +
            (list.length
              ? '<div class="mobile-cards">' + cards + '</div>' +
                '<div class="desktop-table-wrap"><table><thead><tr><th>Administrator</th><th>Role</th><th>Status</th><th>Action</th></tr></thead><tbody>' + rows + '</tbody></table></div>'
              : '<div class="empty-state">No admin staff accounts found.</div>') +
          '</div>' +
        '</div>';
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

    /* ================= SECURITY & CREDENTIALS ================= */
    function renderSecurity(el) {
      el.innerHTML =
        '<div class="split-grid">' +
          '<div class="panel">' +
            '<div class="panel-head"><h3>Update Admin Email &amp; Password</h3></div>' +
            '<p class="muted" style="margin-top:0;line-height:1.5;">Passwords are stored as 100,000-iteration PBKDF2-SHA256 salted hashes. Your admin email receives a single-use 6-digit OTP on every login.</p>' +
            '<form onsubmit="handleChangePassword(event)">' +
              '<div class="field"><label>Current Password *</label><input id="curPw" type="password" required /></div>' +
              '<div class="field"><label>Admin Email (OTP Destination) *</label><input id="newUser" type="email" value="' + esc(currentAdmin ? currentAdmin.username : "") + '" required /></div>' +
              '<div class="field"><label>New Password (min 8 chars) *</label><input id="newPw" type="password" minlength="8" required /></div>' +
              '<button class="submit-btn" type="submit">Save New Credentials</button>' +
            '</form>' +
          '</div>' +
          '<div class="panel">' +
            '<div class="panel-head"><h3>Active 2FA Protections</h3><span class="badge ok">Enforced</span></div>' +
            '<div class="m-meta" style="border-top:none;border-bottom:none;padding-top:0;margin-bottom:0;">' +
              '<div class="m-meta-item"><div class="m-meta-k">OTP Method</div><div class="m-meta-v">6-Digit CSPRNG Email OTP</div></div>' +
              '<div class="m-meta-item"><div class="m-meta-k">OTP Expiration</div><div class="m-meta-v">10 minutes (Single-Use)</div></div>' +
              '<div class="m-meta-item"><div class="m-meta-k">Attempt Guard</div><div class="m-meta-v">5 attempts max before burn</div></div>' +
              '<div class="m-meta-item"><div class="m-meta-k">Session Cookie</div><div class="m-meta-v">HttpOnly • Secure • SameSite=Strict</div></div>' +
            '</div>' +
          '</div>' +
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
        for (const prefix of ["sidebar", "drawer"]) {
          document.getElementById(prefix + "AdminEmail").textContent = res.username;
        }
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
