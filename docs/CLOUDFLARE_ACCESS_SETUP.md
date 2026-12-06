# Cloudflare Zero Trust Access Setup Guide — NexusTwin AI

This guide documents how to configure **Cloudflare Zero Trust Access (Email One-Time PIN)** for NexusTwin AI (`https://nexasttwinai.vercel.app`).

---

## Step 1: Create Zero Trust Organization
1. Sign in to the [Cloudflare Dashboard](https://dash.cloudflare.com/).
2. Open **Zero Trust** from the left navigation.
3. If prompted, choose a team name (for example, `your-team-name`) — your team domain will be `your-team-name.cloudflareaccess.com`.
4. Complete the Zero Trust plan selection (the Free tier includes up to 50 users).

## Step 2: Configure Email One-Time PIN (OTP)
1. In **Zero Trust**, go to **Settings → Authentication**.
2. Under **Login methods**, click **Add new** and select **One-time PIN**.
3. Save the identity provider. (Email OTP requires no external IdP or passwords.)

## Step 3: Create Access Application
1. Go to **Access → Applications** and click **Add an application**.
2. Choose **Self-hosted**.
3. Configure:
   - **Application name:** `NexusTwin AI`
   - **Session Duration:** `8 hours` (recommended)
   - **Application domain:** `nexasttwinai.vercel.app` (path `/` or leave blank for the whole app)
4. Ensure **One-time PIN** is selected under **Identity providers** (disable "Accept all available identity providers" if other unused IdPs exist).

## Step 4: Configure Access Policies
1. Add an **Allow** policy (e.g. `Authorized Engineers & Operators`):
   - **Action:** `Allow`
   - **Include rules:** Add specific **Emails** or **Emails ending in** (`@yourcompany.com`) — never use "Everyone" in production.
2. Optionally add a **Deny** policy above/alongside for blocked accounts or regions.
3. Click **Next** and save the application.

> **Important:** Cloudflare Access authenticates *identity* only. NexusTwin AI still enforces its own RBAC (`Viewer`, `Operator`, `Maintenance Engineer`, `Reliability Engineer`, `Admin`, `Super Admin`) on the backend. By default (`ALLOW_AUTO_PROVISION_VIEWER=false`), unknown emails are rejected with `403` unless pre-registered by an Admin or auto-provisioning of restricted `Viewer` accounts is explicitly enabled.

## Step 5: Obtain Application Audience (`AUD`) Tag
1. Open the **NexusTwin AI** application in **Zero Trust → Access → Applications**.
2. Copy the **Application Audience (AUD) Tag** from the **Overview** tab.
3. Note your **Team Domain** (`https://<your-team-name>.cloudflareaccess.com`).

## Step 6: Configure Vercel Environment Variables
In your **Vercel Project → Settings → Environment Variables**, configure:

### Backend Service (`backend`) — Private
```env
NODE_ENV=production
CF_ACCESS_TEAM_DOMAIN=https://<your-team-name>.cloudflareaccess.com
CF_ACCESS_AUD=<your-application-audience-aud-tag>
APP_SESSION_SECRET=<64-char-random-hex-secret>
APP_BASE_URL=https://nexasttwinai.vercel.app
ALLOW_AUTO_PROVISION_VIEWER=false
MONGODB_URI=<your-mongodb-atlas-connection-string>
FRONTEND_ORIGINS=https://nexasttwinai.vercel.app
```

### Frontend Service (`frontend`) — Public
```env
VITE_CLOUDFLARE_ACCESS_URL=https://<your-team-name>.cloudflareaccess.com/cdn-cgi/access/login/nexasttwinai.vercel.app
```

> Never put `APP_SESSION_SECRET`, `CF_ACCESS_AUD`, or `MONGODB_URI` into any `VITE_*` variable.

## Step 7: Deploy & Verify Checklist
1. Redeploy both `backend` and `frontend` services on Vercel after saving environment variables.
2. Verify `GET https://nexasttwinai.vercel.app/api/health` returns `200 OK`.
3. Verify `GET https://nexasttwinai.vercel.app/api/auth/config` returns `configured: true` and your `cloudflareAccessUrl`.
4. Open `https://nexasttwinai.vercel.app` in an incognito browser and click **Continue with Secure Login**.
5. Enter an authorized email, enter the Cloudflare Email OTP, and confirm redirect back to NexusTwin AI loads the dashboard.
6. Verify `POST /api/auth/session` sets an `HttpOnly` `nexustwin_sid` cookie and `GET /api/auth/me` returns your application user & role.
7. Verify unauthenticated `GET /api/machines` returns `401` and unauthorized emails receive `403`.

---

## Optional: Restricted Demo Account Login Setup

For evaluator access without Cloudflare Email OTP, you can enable the restricted Demo Login (`POST /api/auth/demo-login`).

### 1. Generate Secure bcrypt Password Hashes
Run this command locally (never commit plaintext passwords or hashes to Git):

```bash
node -e "const b = require('bcryptjs'); console.log(b.hashSync('YourStrongDemoPassword!', 12));"
```

### 2. Configure Vercel Backend Environment Variables
```env
DEMO_LOGIN_ENABLED=true
DEMO_ACCOUNTS_EXPIRES_AT=2026-12-31T23:59:59Z
DEMO_ADMIN_EMAIL=demo.admin@nexustwin.ai
DEMO_ADMIN_PASSWORD_HASH=<bcrypt-hash>
DEMO_ENGINEER_EMAIL=demo.engineer@nexustwin.ai
DEMO_ENGINEER_PASSWORD_HASH=<bcrypt-hash>
DEMO_OPERATOR_EMAIL=demo.operator@nexustwin.ai
DEMO_OPERATOR_PASSWORD_HASH=<bcrypt-hash>
```

### 3. Initialize Demo Accounts in MongoDB
Run the idempotent seed script once against your production `MONGODB_URI`:

```bash
cd backend
node seedDemoAccounts.js
```

> Demo accounts are marked `isDemo: true`, `provider: 'demo'`, cannot be `Super Admin`, and are blocked by `requireNonDemo` from modifying production machines, devices, security settings, user roles, or `LIVE` hardware mode.
