
# API Specification — Frontend Integration Reference

> **Rule:** All third-party calls happen server-side. Frontend only calls internal `/api/v1/*` endpoints.
> Base URL: `http://localhost:5000/api/v1` (dev), `https://api.yourdomain.com/api/v1` (prod)

---

## Authentication

### POST /auth/login
**Purpose:** Step 1 of login — email/password verification

**Request:**
```json
{
  "email": "user@company.com",
  "password": "secret123"
}
```

**Response — 2FA Required (SUPER_ADMIN, COMPANY_ADMIN, HR, or enrolled users):**
```json
{
  "statusCode": 200,
  "data": {
    "requires2FA": true,
    "isEnrolled": true,
    "challengeToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  },
  "message": "2FA verification required.",
  "success": true
}
```

**Response — No 2FA Required (EMPLOYEE/MANAGER without 2FA):**
```json
{
  "statusCode": 200,
  "data": {
    "user": { "_id", "email", "role", "companyId", "employeeId" },
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  },
  "message": "User logged in successfully.",
  "success": true
}
```
**Cookie:** `refreshToken` (HttpOnly, Secure, SameSite=Strict, 7d)

---

### POST /auth/password/forgot
**Purpose:** Send a one-time password reset link to any active employee, company administrator, HR/manager, or super administrator account.

**Request:**
```json
{ "email": "user@company.com" }
```

**Response:** Always returns a generic success message for a valid email-shaped request to avoid account enumeration.
```json
{
  "statusCode": 200,
  "data": {},
  "message": "If an active account matches that email, a password reset link has been sent.",
  "success": true
}
```

The email link targets `/reset-password?token=<token>` and expires after 30 minutes. Email delivery requires the configured notification queue and provider.

### POST /auth/password/reset
**Purpose:** Consume a reset token and set a new password.

**Request:**
```json
{ "token": "<token from email>", "password": "new-password-at-least-10-characters" }
```

On success, the token is invalidated and existing refresh sessions are revoked.

---

### POST /auth/2fa/verify-login
**Purpose:** Step 2 — verify TOTP or recovery code

**Headers:** `Authorization: Bearer <challengeToken>` (from login response)

**Request (TOTP):**
```json
{ "code": "123456", "challengeToken": "<challenge token from login response>" }
```

**Request (Recovery Code):**
```json
{ "recoveryCode": "a1b2c3d4", "challengeToken": "<challenge token from login response>" }
```

**Response:**
```json
{
  "statusCode": 200,
  "data": {
    "user": { "_id", "email", "role", "companyId", "employeeId" },
    "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
  },
  "message": "2FA verified and login complete.",
  "success": true
}
```
**Cookie:** New `refreshToken` (rotated)

---

### POST /auth/2fa/setup
**Purpose:** Initialize 2FA — generate secret + QR code

**Headers:** `Authorization: Bearer <challengeToken>` (from login) OR `Authorization: Bearer <accessToken>` (if already logged in)

**Response:**
```json
{
  "statusCode": 200,
  "data": {
    "qrCodeUrl": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAA...",
    "secret": "JBSWY3DPEHPK3PXP",
    "recoveryCodes": [
      "a1b2c3d4", "e5f6g7h8", "i9j0k1l2", "m3n4o5p6",
      "q7r8s9t0", "u1v2w3x4", "y5z6a7b8", "c9d0e1f2"
    ]
  },
  "message": "2FA setup initialized.",
  "success": true
}
```
**Frontend:** Show QR code, secret (for manual entry), and recovery codes **once** — user must save them.

---

### POST /auth/2fa/confirm
**Purpose:** Confirm 2FA setup by verifying first TOTP

**Headers:** `Authorization: Bearer <challengeToken>`

**Request:**
```json
{ "code": "123456", "challengeToken": "<challenge token from login response>" }
```

**Response:**
```json
{
  "statusCode": 200,
  "data": {},
  "message": "2FA successfully enabled.",
  "success": true
}
```

---

### POST /auth/refresh
**Purpose:** Rotate access token using refresh token cookie

**Cookie:** `refreshToken` (sent automatically)

**Response:**
```json
{
  "statusCode": 200,
  "data": { "accessToken": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..." },
  "message": "Tokens refreshed.",
  "success": true
}
```
**Cookie:** New `refreshToken` (rotated)

**Frontend:** Intercept 401 → call refresh → retry original request (once).

---

### POST /auth/logout
**Purpose:** Invalidate refresh token

**Cookie:** `refreshToken` (sent automatically)

**Response:**
```json
{
  "statusCode": 200,
  "data": {},
  "message": "Logged out successfully.",
  "success": true
}
```
**Cookie:** `refreshToken` cleared

---

## Company Settings

### GET /company
**Purpose:** Get current company settings

**Headers:** `Authorization: Bearer <accessToken>`

**Response:**
```json
{
  "statusCode": 200,
  "data": {
    "_id": "...",
    "name": "Acme Corp",
    "slug": "acme-corp",
    "currency": "PKR",
    "defaultTimezone": "Asia/Karachi",
    "settings": {
      "workingHours": { "start": "09:00", "end": "18:00" },
      "gracePeriodMinutes": 15,
      "leavePolicyDefaults": {
        "annualQuota": 14,
        "casualQuota": 10,
        "sickQuota": 8
      }
    },
    "worksites": [
      { "_id": "...", "name": "Head Office", "address": "...", "lat": 31.5204, "lng": 74.3587, "radiusMeters": 100 }
    ],
    "createdAt": "...",
    "updatedAt": "..."
  },
  "message": "Company fetched.",
  "success": true
}
```

---

### PUT /company
**Purpose:** Update company settings (COMPANY_ADMIN only)

**Headers:** `Authorization: Bearer <accessToken>`
**Required Permissions:** `company.update` or `company.configure`

**Request (partial allowed):**
```json
{
  "name": "Acme Corp",
  "currency": "PKR",
  "defaultTimezone": "Asia/Karachi",
  "settings": {
    "workingHours": { "start": "08:30", "end": "17:30" },
    "gracePeriodMinutes": 10,
    "leavePolicyDefaults": {
      "annualQuota": 16,
      "casualQuota": 12,
      "sickQuota": 10
    }
  }
}
```

**Response:** Same as GET

---

### Worksites (nested in company settings)

#### POST /company/worksites
**Purpose:** Add a new worksite (geofence location)

**Headers:** `Authorization: Bearer <accessToken>`
**Required Permissions:** `company.manage_worksites`

**Request:**
```json
{
  "name": "Factory Unit 2",
  "address": "123 Industrial Ave",
  "lat": 31.5210,
  "lng": 74.3590,
  "radiusMeters": 150
}
```

**Response:**
```json
{
  "statusCode": 201,
  "data": { "_id": "...", "name": "Factory Unit 2", "address": "...", "lat": 31.5210, "lng": 74.3590, "radiusMeters": 150 },
  "message": "Worksite created.",
  "success": true
}
```

#### PUT /company/worksites/:worksiteId
**Purpose:** Update a worksite

**Headers:** `Authorization: Bearer <accessToken>`
**Required Permissions:** `company.manage_worksites`

**Request:**
```json
{
  "name": "Factory Unit 2 (Updated)",
  "radiusMeters": 200
}
```

#### DELETE /company/worksites/:worksiteId
**Purpose:** Delete a worksite

**Headers:** `Authorization: Bearer <accessToken>`
**Required Permissions:** `company.manage_worksites`

**Response:**
```json
{
  "statusCode": 200,
  "data": {},
  "message": "Worksite deleted.",
  "success": true
}
```

---

## SaaS Subscription & Tenant Entitlements

Canonical plans:

| Plan | Seats | Monthly price (PKR) | Included modules |
|---|---:|---:|---|
| `STARTER` | 25 | 7,000 | `CORE_HR`, `ATTENDANCE`, `LEAVES`, `EVENTS` |
| `BUSINESS_PRO` (Business Pro) | 50 | 15,000 | Starter modules plus `SHIFTS_ROSTER`, `TASKS`, `HELPDESK`, `EXPENSES` |
| `ENTERPRISE` | 200 | 60,000 | Business Pro modules plus `LOANS_ADVANCES`, `PAYROLL`, `REPORTS` |

Starter is discounted by PKR 500 from its PKR 7,500 seat value at PKR 300 per seat.

### GET /company/subscription
**Purpose:** Retrieve the current tenant's live subscription, seat usage, enabled modules, plan presets, and pending request.

**Headers:** `Authorization: Bearer <accessToken>`

**Response data:** `{ company, activeEmployees, maxEmployees, trialDaysRemaining, planPresets, planConfig, moduleKeys, pendingRequest }`

### GET /super-admin/saas-plans
**Purpose:** Retrieve the three canonical SaaS plan defaults (SUPER_ADMIN only).

**Response data:** `{ plans: { STARTER, BUSINESS_PRO, ENTERPRISE } }`; each plan contains `maxEmployees`, `monthlyPricePkr`, and `enabledModules`.

### PATCH /super-admin/saas-plans/:planKey
**Purpose:** Edit a canonical plan's default seats, monthly PKR rate, and module set (SUPER_ADMIN only). `planKey` must be `STARTER`, `BUSINESS_PRO`, or `ENTERPRISE`.

**Request:**
```json
{
  "maxEmployees": 25,
  "monthlyPricePkr": 6000,
  "enabledModules": ["CORE_HR", "ATTENDANCE", "LEAVES", "EVENTS"]
}
```

Edits are stored as the shared plan catalog and are used by Company Admin plan cards, new company registration, and subsequent standard plan assignments. Existing company-specific entitlement values remain tenant-owned; use the tenant entitlement drawer to assign a different seat count, price, or module set, which is recorded as `CUSTOM`.

### POST /company/subscription/request-upgrade
**Purpose:** Submit a plan, seat, or module request for Super Admin review (COMPANY_ADMIN or ADMIN).

**Request:**
```json
{
  "requestedPlan": "BUSINESS_PRO",
  "requestedModules": ["SHIFTS_ROSTER"],
  "requestedSeats": 50,
  "note": "Please enable the Business Pro plan."
}
```

`requestedPlan` accepts `STARTER`, `BUSINESS_PRO`, `ENTERPRISE`, or `CUSTOM_ADDON`. Seats, when provided, must be between 1 and 10,000. A second pending request for the same company and plan returns `409`.

### GET /super-admin/subscription-requests?status=PENDING
**Purpose:** List subscription requests with populated company and requester information (SUPER_ADMIN only).

`status` accepts `PENDING`, `APPROVED`, or `REJECTED` and defaults to `PENDING`.

### PATCH /super-admin/subscription-requests/:id/resolve
**Purpose:** Approve or reject a pending request. Approvals update company entitlements and write an audit log (SUPER_ADMIN only).

**Request:**
```json
{
  "action": "APPROVE",
  "customSeats": 150,
  "customModules": ["PAYROLL"],
  "adminNote": "Approved."
}
```

`action` accepts `APPROVE` or `REJECT`; custom fields are optional.

### PATCH /super-admin/companies/:companyId/entitlements
**Purpose:** Immediately update a tenant's plan, subscription status, seat limit, modules, monthly price, and renewal date (SUPER_ADMIN only). Changes are audited.

**Request:**
```json
{
  "subscriptionPlan": "BUSINESS_PRO",
  "subscriptionStatus": "ACTIVE",
  "maxEmployees": 50,
  "enabledModules": ["CORE_HR", "ATTENDANCE", "LEAVES", "EVENTS", "SHIFTS_ROSTER", "TASKS", "HELPDESK", "EXPENSES"],
  "monthlyPricePkr": 10000,
  "renewsAt": "2026-12-01"
}
```

`subscriptionStatus` accepts `TRIAL`, `ACTIVE`, `PAST_DUE`, or `SUSPENDED`. Seat limits must be between 1 and 10,000. Updating a tenant's plan refreshes its entitlements from the database on subsequent authentication and tenant requests.

Selecting `CUSTOM` allows a tenant-specific seat limit (1–10,000), monthly rate, and module combination without changing the three shared plan defaults.

---

## RBAC & Permissions (Reference)

### Permission Format
All permissions follow the format: `resource.action`

Examples: `leave.approve_manager`, `payroll.run`, `employee.manage`, `company.configure`

### Role Hierarchy
```
SUPER_ADMIN > COMPANY_ADMIN > HR > MANAGER > EMPLOYEE
```

### Default Permissions by Role

| Role | Key Permissions |
|------|-----------------|
| SUPER_ADMIN | All permissions across all companies |
| COMPANY_ADMIN | All permissions within their company |
| HR | Payroll (read, approve, run, export), Leave (full), Employee (manage), Attendance (manage), Finance (approve expenses/advances/loans) |
| MANAGER | Leave (approve_manager), Team attendance, Task management, Team expense approval |
| EMPLOYEE | Own leave, own attendance, own tasks, own expenses, view own payslip |

---

## Response Envelope (All Endpoints)

```typescript
interface ApiResponse<T> {
  statusCode: number;
  data: T;
  message: string;
  success: boolean;
}

interface ApiError {
  statusCode: number;
  message: string;
  errors?: Array<{ field: string; message: string }>;
  success: false;
}
```

---

## Frontend Integration Checklist

| Feature | Endpoint(s) | Token Handling |
|---------|-------------|----------------|
| Login | `/auth/login` → `/auth/2fa/verify-login` | Store `accessToken` in memory (React state/Zustand); `refreshToken` in HttpOnly cookie (auto) |
| Auto-refresh | Interceptor on 401 → `/auth/refresh` | Retry original request once |
| Logout | `/auth/logout` | Clear memory token; cookie cleared by backend |
| 2FA Setup | `/auth/2fa/setup` → `/auth/2fa/confirm` | Requires `challengeToken` from login |
| Company Settings | `GET/PUT /company` | Standard `accessToken` |
| Worksites | `POST/PUT/DELETE /company/worksites/*` | Standard `accessToken` |

---

## Error Codes to Handle

| Code | Meaning | Frontend Action |
|------|---------|-----------------|
| 400 | Validation error | Show field errors from `errors[]` |
| 401 | Unauthorized (token expired/invalid) | Trigger refresh interceptor; if fails → redirect to login |
| 403 | Forbidden (role/permission) | Show "Access denied" toast; disable action |
| 404 | Not found | Show "Not found" state |
| 409 | Conflict (duplicate slug, etc.) | Show specific error message |
| 423 | Locked (account locked) | Show "Account locked, try again in 15 min" |
| 429 | Rate limited | Show "Too many requests" with retry-after |
| 5xx | Server error | Show generic error; log to Sentry |

---

## TypeScript Types (for packages/shared)

```typescript
// packages/shared/src/types/api.ts

export interface User {
  _id: string;
  email: string;
  role: 'SUPER_ADMIN' | 'COMPANY_ADMIN' | 'HR' | 'MANAGER' | 'EMPLOYEE';
  companyId: string;
  employeeId: string | null;
  isTwoFactorEnabled: boolean;
}

export interface LoginResponse {
  requires2FA: boolean;
  isEnrolled: boolean;
  challengeToken?: string;
  user?: User;
  accessToken?: string;
}

export interface CompanySettings {
  workingHours: { start: string; end: string };
  gracePeriodMinutes: number;
  leavePolicyDefaults: { annualQuota: number; casualQuota: number; sickQuota: number };
}

export interface Company {
  _id: string;
  name: string;
  slug: string;
  currency: string;
  defaultTimezone: string;
  settings: CompanySettings;
  worksites: Worksite[];
  createdAt: string;
  updatedAt: string;
}

export interface Worksite {
  _id: string;
  name: string;
  address: string;
  lat: number;
  lng: number;
  radiusMeters: number;
}

export interface ApiResponse<T> {
  statusCode: number;
  data: T;
  message: string;
  success: boolean;
}
```