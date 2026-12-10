# PNWMS — Admin Registration & Login Report

## Overview

WELLORA’s administrator onboarding and authentication workflow uses a dedicated first-time setup route (`/admin/setup`) and a separate administrator login route (`/admin/login`), completely isolated from normal user registration (`/register`) and normal user sign-in (`/login`).

---

## Architecture & Security Controls

### 1. First-Time Admin Registration (`/admin/setup`)
- **Backend endpoints:**
  - `GET /api/auth/first-admin` — Returns setup availability (`setupConfigured`, `setupCompleted`, `setupInProgress`, `setupAvailable`, `message`).
  - `POST /api/auth/first-admin` — Protected by rate limiting, CSRF verification (`X-CSRF-Token`), strict request schema (`registerSchema` with `.strict()`), and the backend-only setup key (`X-Admin-Setup-Secret` checked against `ADMIN_SETUP_SECRET` using SHA-256 + `timingSafeEqual`).
- **One-time atomic lock:**
  - `setupFirstAdmin` acquires an operation lock (`withAdminMutationLock`) and atomically creates an `AdminSetupState` document (`_id: 'initial-administrator'`, `status: 'in_progress'`) before creating the `admin` user and marking setup `completed`.
  - Concurrent or duplicate setup requests fail with `409 ADMIN_SETUP_ALREADY_COMPLETED` or `409 ADMIN_SETUP_IN_PROGRESS`.
- **Password & role security:**
  - Passwords are validated (`passwordPolicyIssues` + confirmation match) and hashed with bcrypt (`hashPassword`) before storage.
  - Extra fields such as `role` or `isActive` are rejected (`400`) by `.strict()` validation.
- **Additional admins:**
  - Public registration (`POST /api/auth/register`) always assigns `role: 'user'` and rejects `role` in the request body.
  - Additional admins can only be promoted via the CLI (`npm run admin:promote -- <email>`) or by an existing authenticated admin via `PATCH /api/admin/users/:id/role`.

### 2. Separate Admin Login (`/admin/login`) & Role Isolation
- `POST /api/auth/admin-login` authenticates with `loginUser(..., { requiredRole: 'admin' })`. Normal `user` accounts are rejected with `403 ADMIN_ACCESS_REQUIRED`.
- `POST /api/auth/login` authenticates with `loginUser(..., { requiredRole: 'user' })`. `admin` accounts are rejected with `403 USER_ACCESS_REQUIRED`.
- All `/api/admin/*` routes enforce `requireAuth` and `requireAdmin`, which resolves `role`, `isActive`, and `deletionPending` directly from MongoDB rather than trusting client or JWT claims.
- `AdminSetup` redirects upon completion to `/admin/login` (with `administratorSetupCompleted` state), and `AdminLogin` displays a confirmation banner and redirects authenticated admins to `/admin/dashboard`.

---

## Changes Made

- [AdminSetup.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/pages/AdminSetup.tsx):
  - Fixed post-setup redirect from `/login` to `/admin/login` so newly created admins land on the administrator login page.
  - Refreshes setup status automatically if setup was completed concurrently (`ADMIN_SETUP_ALREADY_COMPLETED`).
  - Simplified user-facing setup key label and footer copy.
- [AdminLogin.tsx](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/frontend/src/pages/AdminLogin.tsx):
  - Added confirmation banner when redirected from `/admin/setup` (`administratorSetupCompleted`).
- [authService.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/app/services/authService.ts):
  - Refined first-admin setup error/status messages to be clear and user-friendly without internal server jargon while preserving status codes and error codes.
- [adminIntegration.test.ts](file:///Users/pavans/Projects%20(4th%20sem)/5th-sem/DBMS/PNWMS/backend/tests/adminIntegration.test.ts):
  - Added strict-body validation test verifying `POST /api/auth/first-admin` rejects extra `role` field (`400`) without creating an admin.

---

## Verification Results

All integration tests ran against isolated `*_test` MongoDB databases.

- **Backend typecheck & build (`cd backend && npm run typecheck && npm run build`):** Exited `0`.
- **Backend auth & admin tests (`cd backend && node --import tsx --test tests/authIntegration.test.ts tests/adminIntegration.test.ts tests/config.test.ts tests/authPreparation.test.ts`):**
  - `35` tests run, `34` passed, `1` failed.
  - All `authIntegration.test.ts`, `adminIntegration.test.ts`, and `authPreparation.test.ts` cases passed (first admin setup, unconfigured `503`, invalid setup key `403`, strict field rejection `400`, concurrent/duplicate setup `409`, admin login & logout, normal user rejection on `/api/auth/admin-login`, normal registration `user` role enforcement, `/api/admin/*` `401`/`403` isolation).
  - Preexisting unrelated failure in `tests/config.test.ts:14`: `environment parser supplies documented non-secret defaults` expected `'http://localhost:5173'` and received `'http://localhost:5174'`.
- **Frontend build (`cd frontend && npm run build`):** Exited `0` (`2924 modules transformed`).
- **Frontend lint (`cd frontend && npm run lint`):** `0` errors (`14` preexisting warnings across `94` files).
- **Frontend unit tests (`node --experimental-strip-types --test tests/recognitionDrafts.test.ts tests/nutritionDetails.test.ts`):** `7` run, `7` passed, `0` failed, `0` skipped.

---

## How to Create the First Admin Account and Sign In

1. Generate a random setup key of at least 32 non-whitespace characters (for example: `openssl rand -base64 32`).
2. Add it to `backend/.env` (never in `frontend/.env`):
   ```env
   ADMIN_SETUP_SECRET=your_generated_32_plus_char_secret
   ```
3. Restart the backend server so it loads the updated `.env`.
4. Open `/admin/setup` in your browser, fill in the administrator name, email, password, confirm password, and the `ADMIN_SETUP_SECRET` value, and submit.
5. You will be redirected to `/admin/login`, where you can sign in with your new administrator email and password to access `/admin/dashboard`.
6. *(Alternative for an existing user account)*: Run `cd backend && npm run admin:promote -- user@example.com` and follow the CLI confirmation prompt.
