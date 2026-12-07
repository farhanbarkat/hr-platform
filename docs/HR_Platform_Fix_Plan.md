# HR Platform — Fix Plan (Roman Urdu)

> **Implementation status (11 Nov 2026):** Company defaults/readiness, effective salary
> validation, payroll calculation trace, negative-net review state, payslip explain endpoint,
> finance source counts, secure invite acceptance/resend/copy links, throttled configurable
> email delivery, XLSX/CSV bulk import with payroll salary structures, frontend finance
> loading/error/empty states, and login/invite rate limiting are implemented. Full acceptance
> testing against configured MongoDB/Redis/email credentials remains deployment work.

## Rate limiting · Invite emails · Excel import (100 employees) · Company start values · Payslip zero · Finance zero

**Kyun zaroori hai:** launch aur marketing se pehle ye masle theek hone chahiye. Customer ko demo mein zero payslip ya khali finance dikha to bharosa khatam.
**Dhyan rahe:** main aap ka code nahi dekh sakta. Jahan wajah "ho sakti hai" likhi hai, wahan 2 minute ka check bhi diya hai taake aap confirm kar sakein. Fix ke prompts AI tool ke liye English mein hain.

**Is document ka scope:** ye implementation-ready fix plan hai, code patch nahi. Repository ke actual
model, route aur collection names prompts mein diye gaye examples se alag ho sakte hain; implementation
se pehle unhein codebase ke mutabiq map karo. Har monetary rule (tax, late/early deduction,
proration aur loan cap) ko ek central policy/configuration se define karo aur golden-test fixtures mein
explicitly likho. Warna expected totals ko blindly pass karna ghalat hoga.

---

## 0. Seedhi Baat — 6 Masle, 6 Jawab

| # | Aap ka sawal | Jawab |
|---|---|---|
| 1 | Rate limiting lagani chahiye? | **Haan, lekin sirf IP par nahi.** Ek factory ke 200 log ek hi WiFi/IP se login karte hain; IP-only limit poori factory ko block kar degi. Section 7 |
| 2 | Registration par email + **password** bhejna? | **Ye galat tareeqa hai.** Password email mein kabhi nahi. Bade platforms "password set karne ka **invite link**" bhejte hain (ek dafa chalne wala, expiry ke sath). Section 5 |
| 3 | Har role ke liye professional email + template? | Abhi missing hai. **Template registry** banao: har event ka apna template (naam, role, department, manager, login link, mobile app link). Section 5 |
| 4 | 100 employees Excel se, server slow na ho | **Request mein kaam mat karo.** Upload → validate → **background queue** → emails **slow queue** (throttle) se. Section 6 |
| 5 | Company register par "start values" kyun nahi | Onboarding ke baad defaults (working days, hours, leave types, tax slabs, shift) **seed nahi ho rahe ya save nahi ho rahe**. Isi se payroll zero hota hai. Section 2 |
| 6 | Payslip zero/chhoti aur finance zero kyun | **Kai wajahen** (14 likhi hain). Sab se mumkin: salary structure ki `effectiveFrom` period se baad ki, Decimal128 ka NaN, attendance na hone par poori absent katauti, employee ka status `invited`. Section 3–4 |

**Purane docs ki ek galti:** Architecture/Frontend/Deployment docs mein email provider ke taur par
**SendGrid** likha hai. Provider ki pricing aur limits badal sakti hain, isliye implementation
ke waqt Brevo, Resend ya SMTP provider ko current terms ke mutabiq verify karke configure karo;
provider ko code mein hard-code mat karo.

---

## 1. Kaam Ka Sahi Order

Pehle **data sahi**, phir **communication**, phir **speed/safety**.

| Step | Kaam | Kyun pehle | Wazan |
|---|---|---|---|
| 1 | Company start values + Readiness check (Sec 2) | Is ke baghair payroll ka koi bhi number bharosemand nahi | Darmiyana |
| 2 | Payroll calculation trace + fixes (Sec 3) | Zero/chhoti payslip ki wajah dhoondna | Darmiyana |
| 3 | Finance fixes (Sec 4) | Payroll sahi hone par hi finance sahi ayega | Chhota |
| 4 | Invite link + email system + queue (Sec 5) | Bulk import is par tikta hai | Bara |
| 5 | Excel bulk import (Sec 6) | Steps 1 aur 4 ke baad hi sahi chalega | Darmiyana |
| 6 | Rate limiting (Sec 7) | Alag hai, kisi bhi waqt ho sakta hai (2–3 ghante ka kaam) | Chhota |

---

## 2. Company "Start Values" (Payroll Zero Ki Sab Se Badi Wajah)

### 2.1 Payroll ko number nikalne ke liye ye sab chahiye

| Cheez | Kahan | Na ho to kya hota hai |
|---|---|---|
| Working days per month (jaise 26) aur hours per day (8) | Company settings | Hourly rate = ÷0 → `Infinity`/`NaN` → **0** |
| Grace minutes, overtime multiplier, late rule | Company settings | Late/OT galat ya NaN |
| Currency, timezone | Company | Galat date ranges |
| Leave types + yearly quota | `leaveType` | Balances nahi bante |
| Tax slabs (country preset) | `taxSlab` | Tax 0 ya galat |
| Default shift (hours) | `shiftTemplate` | Hours 0 |
| Employee: `status = active`, `dateOfJoining` set | `employee` | Payroll mein shamil hi nahi hota |
| **Salary structure** (basic, allowances) | `salaryStructure` | **Payslip 0** |
| Salary structure period ke aakhir tak effective ho | `salaryStructure` | **"Koi structure active nahi" → 0** |

### 2.2 Pehle confirm karo (2 minute)
Naye onboard ki hui company ke liye Atlas/Compass mein dekho: (1) `companies.settings` khali hai? (2) us company ke `leaveTypes` hain? (3) `taxSlabs` hain? (4) `shiftTemplates` hain? Agar khali hain to onboarding "Step 3: Initial Configuration" kuch save nahi kar raha — yehi asal wajah hai.

### 2.3 Prompt — defaults seed + Readiness check

```
In apps/api create services/companyBootstrap.service.js exporting
initializeCompanyDefaults(companyId, { country, currency, timezone, session }).
It must be IDEMPOTENT (safe to run twice) and run inside the same MongoDB transaction as company
creation. It sets, only when missing, company.settings = {
  workingDaysPerMonth: 26, workingHoursPerDay: 8, weeklyOff: ["SUN"], graceMinutes: 15,
  overtimeMultiplier: 1.5, lateRule: "fullMinutesAfterGrace", deductAbsentDays: false,
  prorateNewJoiners: true, missingAttendancePolicy: "warn", payrollDayOfMonth: 1,
  deductionDivisor: 26 }
and creates default leaveTypes (Casual 10, Sick 8, Annual 14), a default Morning shift
(09:00-17:00), the tax slab preset for the company's country (constants/taxPresets.js; if no
preset, create none but flag it), default letter templates, and default role permissions.
Call it from the onboarding flow (Tenant Management wizard, step 3) and persist EVERY value the
admin enters in step 3 (verify the wizard actually saves them).

Add GET /api/v1/company/readiness (Company Admin/HR) returning a checklist with status
ok|warning|blocking and a deep link for each item: settings present, working days > 0,
leave types exist, tax slabs exist, default shift exists, every ACTIVE employee has a
salary structure effective no later than the payroll period end, every active employee has
dateOfJoining. If a structure starts after the period start but on or before its end, apply
the configured proration rule and show a warning; do not mark it missing. Show the checklist
as a "Setup incomplete" banner on the Company Admin dashboard.
Payroll "Calculate" must REFUSE to run while any blocking item exists and list exactly which
items/employees are missing. Never produce a silent zero payslip.
```

**Acceptance:** nayi company banate hi readiness mein sab defaults ok · wizard ki values dobara kholne par wahi · payroll ghalat setup par saaf list deta hai.

---

## 3. Payslip Zero Ya Chhoti — 14 Mumkin Wajahen

### 3.1 "Zero" ki wajahen

| # | Wajah | 2-minute check | Fix |
|---|---|---|---|
| Z1 | Employee ka **salary structure hai hi nahi** | `salaryStructures` mein `employeeId` search | Bulk import/Add Employee mein salary structure lazmi banao; payroll "missing" list de |
| Z2 | Structure ki **`effectiveFrom` period se baad** ki (aaj bana, September ka payroll chalaya) | `effectiveFrom` vs run period start | Default `effectiveFrom = joiningDate`; backdating allow; payroll period ke **end** par active structure ya prorate |
| Z3 | **Decimal128 ko number samajh kar jama kiya** → `NaN` → 0 | Code mein `a + b` jahan `a` Decimal128 ho; log mein `NaN` | Ek `utils/money.js` (add/sub/mul/div/round) — sab paisa isi se. Decimal128 → `toString()` → decimal library |
| Z4 | **Field naam ka farq** (`basic` vs `basicPay`, allowances ka shape) | Structure document ke fields vs code jo padh raha | Ek schema, ek mapping, test |
| Z5 | Employee ka **status `invited`/`pending`** (naya invite flow) aur payroll sirf `active` leta hai | `employees.status` | Rule saaf likho: kaun payroll mein aata hai; invited ko bhi salary mil sakti hai? (HR faisla), ya "inactive nahi, toh shamil" |
| Z6 | **`companyId` string vs ObjectId** aggregation `$match` mein | Aggregation mein `$match: { companyId }` | `new ObjectId(companyId)` |
| Z7 | **Working days = 0** (settings khali) → ÷0 | `settings.workingDaysPerMonth` | Section 2 defaults |
| Z8 | **Attendance na hone par poori absent katauti** (naye data mein koi punch nahi) → net 0 | Payslip mein "absent days = 26" | `deductAbsentDays` default OFF; `missingAttendancePolicy: warn` — warning, zero nahi |
| Z9 | **`Math.max(0, net)` se negative net chhup gaya** | Code mein `max(0,` | Clamp mat karo; negative net par `needs_review` + wajah |
| Z10 | Run ka **period/timezone galat** (aaj ke mahine ka data, par period pichla) | `payrollRun.period` vs attendance dates | Company timezone ke month boundaries |

### 3.2 "Chhoti" payslip ki wajahen

| # | Wajah | Check | Fix |
|---|---|---|---|
| S1 | **Mid-month joiner ki proration** (joining aaj, 1 din ki salary) | `dateOfJoining` | Theek ho sakta hai, lekin payslip par saaf likho "Prorated: 3/26 din" |
| S2 | **Tax slab ka rate fraction ki jagah percent** (5 save hua, 0.05 chahiye) → tax 500% | `taxSlabs.rate` | Ek unit (fraction), validation, test |
| S3 | **Tax ko mahine ki income par salana samajh liya** (annualise nahi) | Tax line ka hisaab | Gross × 12 par slab, phir ÷ 12 |
| S4 | **Loan EMI** salary se bhi zyada ya duplicate kati | `loanRepayments` | EMI ≤ cap, ek period mein ek baar (idempotent) |
| S5 | **Late/early minutes ghalat** (grace nahi lagi, ya timezone UTC) | Attendance computed fields | Company timezone, grace config |

### 3.3 Sab ka ek hi ilaaj: "Calculation Trace" (hamesha ke liye)

Jab payslip ka har qadam likha hua ho, to zero ya chhoti raqam ki wajah **ek nazar** mein nazar aati hai (aur HR bhi samajh jati hai).

```
In the payroll code (payrollOrchestration.service.js, salaryCalculation.service.js,
attendanceDeduction.service.js, taxCalculation.service.js) add a CALCULATION TRACE.

1) Create utils/money.js (use decimal.js). Every monetary operation (add, sub, mul, div,
   percent, round2) goes through it. Accept Decimal128/string/number; REJECT NaN/undefined/null by
   throwing a descriptive error (never return 0 silently). Provide toDecimal128() and
   fromDecimal128().
2) While calculating a payslip, push ordered steps into payslip.trace[] like:
   { step: "salaryStructure", found: true, effectiveFrom, basic, allowances }
   { step: "hourlyRate", formula: "basic/(workingDays*hours)", inputs, result }
   { step: "overtime", hours, multiplier, result }
   { step: "latePenalty", minutesBeyondGrace, result }
   { step: "absent", days, policy, result }
   { step: "proration", daysWorked, daysInMonth, factor }
   { step: "tax", annualisedGross, slabUsed, annualTax, monthlyTax }
   { step: "loanEmi", loanId, amount }
   { step: "net", gross, deductions, net, clamped:false }
   Never clamp net to 0: if net < 0 set payslip.status="needs_review" with a reason.
3) If an employee has no active salary structure for the period, DO NOT create a zero payslip;
   add them to the run's "missing" list with the exact reason (no structure / structure starts
   after period / status excluded / missing settings).
4) Add GET /api/v1/payroll/payslips/:id/explain (permission payroll.view_payslips) returning
   the trace, and a "Show calculation" panel on the HR payslip view. Add
   scripts-dev/explain-payslip.js --employee <id> --period 2026-09 that prints the trace.
5) Add unit tests with explicit fixtures (monthly, 26 working days, 8h/day, OT x1.5).
   Define the late/early deduction policy, tax basis, proration rule, and loan cap in each
   fixture before asserting a total. Do not copy unexplained totals into tests. At minimum cover:
   - basic 52000 + allowance 8000, OT 4h, late 30 min, early 60 min, EMI 2000
   - basic 65000 + allowance 13000, 1 unpaid day
   - per-unit 1500 x 40
   - performance 40000 + 2% of 3,000,000
   - tax slabs 0-600k at 0%, 600k-1.2M at 5%, 1.2M-2.2M at 30k + 15%
   - salary structure effectiveFrom after the period: employee appears in "missing", not as 0
   Store expected totals with the fixture's policy inputs and verify the trace against the
   independent hand-calculation. The four previous totals (58,550 / 74,100 / 59,500 / 97,500)
   must not be used until their missing deduction and tax assumptions are documented.
```

**Acceptance:** koi payslip chup chaap 0 nahi · har raqam ke peeche trace · golden tests pass.

### 3.4 Aap ke liye 5-minute diagnosis (abhi, code badalne se pehle)
1. Atlas mein us employee ka `salaryStructures` kholo: hai? `effectiveFrom` kya hai? basic ka type `Decimal128` hai?
2. Us company ki `settings` kholo: `workingDaysPerMonth` > 0?
3. `payrollRuns` ka `period` dekho.
4. `employees.status` aur `dateOfJoining` dekho.
5. API console mein payslip banate waqt `NaN` ya `Infinity` log ho raha hai? Server ka log dekho.

Ye 5 jawab mujhe bhej dein to main bata dunga ke 14 mein se aap ki kaunsi wajah hai.

---

## 4. Finance Zero (Superseded)

**Scope update:** Company-wide income, operating expense, profit, and margin reporting has been removed from the HR platform. The diagnosis and prompt below are historical only; employee expense claims, reimbursements, and payroll-linked loans remain.

**Pehle samjho:** Finance dashboard sirf jodta hai: haath se daali hui **income**, haath se daale hue **operational expenses**, **approved/paid payroll**, aur **approved loans**. Agar payroll zero hai to payroll expense bhi zero. **Pehle Section 3 theek karo.**

| # | Wajah | Fix |
|---|---|---|
| F1 | `companyId` string vs ObjectId (aggregation) | `new ObjectId(companyId)` |
| F2 | Decimal128 JSON mein `{"$numberDecimal":"..."}` ban kar aata hai, frontend `NaN` → 0 | Backend se plain string/number |
| F3 | Sirf approved/paid run count hoti hai; aap draft/calculated dekh rahe hain | Dashboard par "Draft runs ignore hote hain" likho |
| F4 | Income/expense entries nahi daali (dashboard khud income nahi banata) | Empty state: "Income add karo" |
| F5 | Month boundary UTC mein (30 Sept raat Oct mein chali gayi) | Company timezone |
| F6 | Plan mein Finance nahi ya power nahi → 403 → frontend `catch` mein 0 | Error state dikhao, 0 nahi |
| F7 | Frontend `catch { set(0) }` | Teen alag states: **loading / error / data** |

### Prompt

```
Fix the Company Finance dashboard (financeAggregation.service.js, finance.controller.js,
FinanceOperationsDesk.jsx / CompanyFinance.jsx).
1) Every $match must use new mongoose.Types.ObjectId(companyId) and month boundaries in the
   company's timezone.
2) Payroll expense only from payrollRuns with status approved or paid; loans only approved/
   disbursed; income and operational expenses from their collections. Return plain numbers
   (strings), never Decimal128 objects.
3) Add a "dataSources" object to the response: counts of incomeEntries, expenseEntries,
   approvedPayrollRuns, approvedLoans for the period.
4) Frontend: three explicit states - loading, error (with retry and the HTTP status), and data.
   NEVER show 0 on failure. If every dataSources count is 0 show an empty state ("Add income and
   expenses, and approve a payroll run to see your finances") with links to those screens.
   When values exist but a total is 0, show the number 0 normally.
5) Optional onboarding step "Financial setup": opening balance (optional) and an estimated
   monthly revenue (optional); store them and show them as clearly labelled "estimate" on the
   dashboard, never mixed with real income.
6) Unit test: income 1,200,000; rent 150,000; utilities 45,000; loan disbursed 24,000; approved
   payroll gross 579,500 -> expenses 798,500; profit 401,500.
```

---

## 5. Invite Links, Role Emails, Templates, Slow Queue

### 5.1 Ek galti jo aap ki soch mein hai: password email mein bhejna

| Masla | Nateeja |
|---|---|
| Email forward hoti hai, saalon inbox mein rehti hai, galat inbox mein ja sakti hai | Kisi ke bhi hath password lag sakta hai |
| Log wohi password dusri jagah bhi rakhte hain | Ek leak = kai accounts |
| HR/Admin ke accounts mein salary aur CNIC data hai | Legal aur reputation risk |

**Sahi tareeqa (bade platforms yehi karte hain):**
1. User banta hai **bina password** ke, status `invited`.
2. Email mein **ek dafa chalne wala invite link** (token DB mein **hash** ho ke, **72 ghante** expiry).
3. Link par user **khud password set** karta hai (HR/Admin ke liye 2FA setup bhi).
4. Link dobara nahi chalta. Expire ho jaye to HR "**Resend invite**" dabata hai (naya token, purana band).

**Jin employees ke paas email nahi (factory workers):** HR ko "**Invite link copy / WhatsApp par share**" ka button do, ya ek **access slip** (QR + link) print karne ka option. Temporary password sirf aakhri raasta: random, **24 ghante** expiry, pehle login par badalna lazmi, aur wo **sirf HR ki screen par ek dafa** dikhe, email mein nahi.

**Bonus:** invite flow se import ke waqt `bcrypt` ki zaroorat hi nahi, to 100 employees banana tez hai aur server par bojh kam.

### 5.2 Kaun si email kis ko jaye

| Template key | Kis ko | Kya likha ho | Link |
|---|---|---|---|
| `account.invite.companyAdmin` | Naya Company Admin | Company ka naam, plan, aap ka role, getting-started 4 qadam, support contact | Password set + 2FA setup |
| `account.invite.hr` | HR user | Company, title, kya kar sakti hain (payroll, leave, employees), manager | Password set |
| `account.invite.manager` | Manager/HOD | Company, department/floor, team, approvals ka tareeqa | Password set |
| `account.invite.employee` | Employee | Company, naam, designation, department, manager, shift, joining date, attendance/leave/payslips kahan, **mobile app link**, HR ka contact | Password set |
| `account.invite.reminder` | Jis ne invite accept nahi kiya | Din 2 ki yaad dahani | Resend link |
| `auth.password.reset` | Jis ne reset maanga | 30 minute ka link | Reset |
| `auth.password.changed` | Account owner | "Agar aap ne nahi badla to foran rabta karein" | Support |
| `auth.2fa.changed` | Account owner | 2FA on/off hua | Security page |
| `account.deactivated` | Exit hone wala | Last day, letters/documents download ka link | Documents |
| `leave.submitted` | Manager | Kis ne, kab se kab, kitne din | Leave Operations |
| `leave.decision` | Employee | Approved / Rejected / escalated, kis ne | My Leave |
| `payroll.payslip.ready` | Employee | "September ki payslip tayyar" — **raqam email mein nahi** | My Payslips |
| `request.status` | Employee | Loan / expense / promotion / shift swap ka status | Related screen |

**Qaide (har email par):** password, salary ki raqam, CNIC email mein **kabhi nahi** · company ka naam + role · "Ye email aap ko is liye mili…" ka jumla · HR/support ka contact · non-critical emails ke liye notification preference.

### 5.3 Template system ka design
- Har template: HTML + plain-text version + subject, `src/emails/templates/<key>/`. Common layout (logo, company naam, brand colour, footer).
- Har template ki **variables ki list** hoti hai aur ek validator (kami ho to send nahi hota).
- Role ke hisaab se sections conditional (Manager ko approvals wala hissa, Employee ko attendance wala).
- **Preview + test-send** screen (Super-Admin aur Company Admin) sample data ke sath.
- Phase 2: har company sirf **subject aur intro text** badal sake (allowed variables ke sath). Poora HTML nahi — warna link ya spam ka khatra.

### 5.4 Email service (provider limits verify at implementation time)

| Service | Free limit | Dhyan |
|---|---|---|
| **Brevo** | Provider ki current free-tier daily limit verify karo; card/approval aur SMTP activation ki zaroorat ho sakti hai | Budget ko provider limit se neeche rakho |
| **Resend** | Provider ki current monthly/daily limit verify karo; apna **domain** verify karna padta hai | Budget ko provider limit se neeche rakho |
| SendGrid | Current pricing/free-tier ko implementation ke waqt verify karo | Purani "free plan band" assumption par decision na lo |

**Kya matlab hai:** 100 employees ke invites = 100 email. Provider ki current quota aur
transactional/non-transactional policy ko pehle verify karo. Isliye **daily budget guard**
zaroori hai (neeche); `EMAIL_DAILY_LIMIT` ko provider quota se neeche configurable rakho,
hard-code nahi.

**Deliverability (spam mein na jayein):** bina apne domain ke, Gmail address se bheji emails aksar spam mein jati hain. Domain lene ke baad **SPF, DKIM, DMARC** lagao. Tab tak shuru ke chhote testing ke liye hi chalayein.

### 5.5 Prompt — invite flow + email queue

```
IMPLEMENT SECURE INVITES + A THROTTLED EMAIL SYSTEM (apps/api).

A) INVITE FLOW (replace any "email the password" logic):
- user.model: passwordHash nullable, status: invited|active|disabled, add inviteTokenHash,
  inviteExpiresAt, invitedBy, invitedAt, lastInviteSentAt. NEVER store or email a plain password.
- createUserWithInvite(): creates the user WITHOUT a password (no bcrypt), generates a
  crypto.randomBytes(32) token, stores only its SHA-256 hash, expiry 72h, enqueues an invite email.
- POST /auth/invite/accept {token, password}: validate token hash + expiry + single use, enforce
  password policy, set passwordHash, status active, clear token, require 2FA enrolment for HR/
  Admin roles. Generic errors (do not reveal whether a token/email exists). Rate limited.
- POST /employees/:id/invite/resend (permission employee.create): issues a NEW token, revokes
  the old one, enforces a cooldown (e.g. 1 per 10 minutes).
- GET /employees/:id/invite-link (permission employee.create): returns a fresh one-time link
  for HR to copy/share on WhatsApp for staff without email. Audit-log every generation.
- Workforce Directory shows an "Invited / Active / Expired" badge and a Resend button.

B) EMAIL SYSTEM:
- `src/emails/`: provider abstraction (EMAIL_PROVIDER=brevo|resend|smtp, EMAIL_FROM,
  EMAIL_REPLY_TO), a template registry (keys in the table: account.invite.companyAdmin|hr|
  manager|employee|reminder, auth.password.reset|changed, auth.2fa.changed, account.deactivated,
  leave.submitted|decision, payroll.payslip.ready, request.status), each with html + text +
  subject + a validated variables schema, and a shared branded layout (company name, optional
  logo, accent colour). Templates never contain passwords, salary amounts or CNIC.
- BullMQ queue "email": limiter { max: 1, duration: 2000 } (about 30/min); attempts 5 with
  exponential backoff; jobId = `${templateKey}:${userId}:${tokenId}` for idempotency; priority
  1 for security/invite, 5 for notifications, 10 for bulk. A DAILY BUDGET guard in Redis
  (EMAIL_DAILY_LIMIT, configured below the provider's verified quota): when exhausted, delay
  remaining jobs until the next day instead of failing; security emails may use a reserved share.
- emailLog collection (tenant-scoped): to, templateKey, status queued|sent|deferred|failed|
  bounced, providerMessageId, attempts, error, createdAt. Provider webhook marks bounces and shows
  "email bounced" next to the employee. removeOnComplete small to protect the 30 MB Redis.
- Preview + test-send endpoints (Super-Admin / Company Admin) with sample data.
- Replace every old SendGrid reference. Document the DNS records (SPF, DKIM, DMARC) needed once
  you own a domain.
```

**Acceptance:** koi email password nahi rakhti · invite sirf ek dafa chalta hai aur 72h mein expire · 100 invites queue se dheere dheere jate hain, daily budget guard ke sath · bounce nazar aata hai.

---

## 6. Excel Se 100+ Employees (Server Slow Kiye Baghair)

### 6.1 Flow

1. HR **Template download** karti hai (`employees-template.xlsx`: columns, dropdown lists, example row).
2. **Upload** → API foran `202` + `importId` deti hai (kaam background mein).
3. **Validate (dry run):** har row check, preview: ✅ valid / ❌ galat (wajah ke sath).
4. HR **Confirm** dabati hai ("Invite abhi bhejo" ya "baad mein").
5. Worker chhote **batches (25–50 rows)** mein employees, users (bina password), salary structures, leave balances banata hai.
6. Progress bar (`GET /employees/import/:id`): processed / success / failed.
7. **Failed rows ka CSV** download.
8. Invite emails **slow queue** se (Section 5): "100 invites ≈ 4 minute" ya "aaj ki limit ke baad kal".

### 6.2 Hifazati qaide

| Qaida | Wajah |
|---|---|
| Sirf `.xlsx`/`.csv`, ≤ 5 MB, ≤ 1000 row | Memory (Render 512 MB) |
| Ek company par ek waqt mein ek hi import | Server par bojh |
| Plan ki employee limit **pehle** check | Aadha import fail na ho |
| Duplicate CNIC/email/employee code (file ke andar aur DB mein) → skip + wajah | Double entry |
| Dates: Excel serial numbers ko theek date banao; phone `+92` normalise; "52,000" jaisi raqam parse | Excel ki aam galtiyan |
| Cell `=`, `+`, `-`, `@` se shuru ho to sanitise | Formula injection |
| Department/manager naam se dhoondo; na mile to row fail (naya department chup chap nahi) | Data saaf |
| **Har row ke sath salary structure** (`effectiveFrom = joining date`) | Warna payslip zero (Z1/Z2) |
| Audit log + "Undo import" (24 ghante, agar kisi ne login na kiya ho) | Galti sudhaar |
| Sirf `employee.create` power | Security |

### 6.3 Prompt

```
Rework employee bulk import (bulkImport.controller.js, employeeImport.service.js,
employeeImport.queue.js, employeeImport worker) for 100-1000 rows without slowing the API.
- GET /employees/import/template -> generate an .xlsx with exact headers (name, email, phone,
  cnic, employeeCode, designation, department, manager email, shift, joiningDate, salaryType,
  basic, allowances, and salary-type fields), data validation lists, and one example row.
- POST /employees/import (multipart, permission employee.create): accept .xlsx/.csv up to 5 MB
  and 1000 rows, verify the file signature, store the file in the bucket, create an
  employeeImport record (status uploaded), return 202 {importId}. Parse in a worker, not in the
  request. Use a streaming reader (exceljs) to keep memory low.
- Dry-run validation stage -> status validated with per-row results (valid/invalid + reasons).
  Rules: required fields; unique cnic/email/employeeCode in file and DB; plan employee limit;
  departments/managers/shifts must exist; convert Excel serial dates; normalise +92 phones;
  parse numbers with commas; sanitise cells starting with = + - @.
- POST /employees/import/:id/confirm {sendInvites: now|later} -> queue the job (concurrency 1,
  one active import per company). Process in batches of 25-50 rows, each batch in its own
  transaction. For each valid row create: user (invited, NO password), employee, salaryStructure
  (effectiveFrom = joiningDate), leaveBalances. After commit enqueue invite emails to the
  throttled email queue (see invite/email system) if sendInvites=now.
- GET /employees/import/:id -> status, total, processed, created, failed, and a downloadable
  CSV of failed rows with reasons. Idempotent (re-confirm never duplicates). Audit-log it.
- POST /employees/import/:id/undo within 24h removes created records that never logged in and
  never deletes records that were edited or linked to other activity; report skipped records.
- Frontend: Import screen with template download, drag-drop upload, preview table, confirm,
  progress bar (poll every 2s), failed-rows download, and an estimate of invite delivery time.
- Tests: a 100-row file (5 invalid rows) imports 95, reports 5, creates 95 salary structures, and
  the API stays responsive (a health check during import returns < 200 ms).
```

**Acceptance:** 100-row file → 2 minute ke andar tayyar · API us dauran jawab deti rahe · galat rows ki saaf list · har naye employee ki payslip mein salary aaye.

---

## 7. Rate Limiting — Haan, Lekin Sahi Tareeqe Se

### 7.1 Pakistan ke liye sab se bari galti
**Sirf IP par limit mat lagao.** Ek factory/office ke 100–200 log ek hi public IP se aate hain. Shift ke waqt sab login/check-in karenge → "10 per 15 min per IP" poori company ko block kar degi. **Authenticated endpoints par `user id` se limit karo, IP se nahi.**

### 7.2 Limits ki table (shuruaati numbers, baad mein tune karo)

| Endpoint | Key | Limit | Wajah |
|---|---|---|---|
| `POST /auth/login` | **IP + email** | 10 / 15 min; sirf IP par 200 / 15 min | Password guess rokna, factory ko block na karna |
| `POST /auth/refresh` | user/token | 30 / 15 min | Token abuse |
| Forgot password, invite accept, 2FA verify | email aur IP | 5/hour per email, 30/hour per IP; 2FA 10 / 15 min | Spam aur guessing; jawab hamesha ek jaisa |
| Check-in / check-out | **user** | 6 / min | Double-tap |
| Normal authenticated API | **user** | 300 / min (kafi khula) | Bug/loop se bachao |
| Bulk import, payroll calculate | **company** | 1 active, import 5/din | Server ka bojh |
| PDF/report/export | company, user | 10 / min | Memory (512 MB) |
| Upload URL | user | 30 / min | Storage abuse |
| Chat message | user | 20 / 10 sec; socket connections ≤ 5 per user | Spam |
| Public forms (landing page) | IP | 5 / hour | Bots |
| `/health`, static files | — | **limit nahi** | Monitoring |

### 7.3 Prompt

```
Add layered rate limiting to apps/api using express-rate-limit with rate-limit-redis (reuse
the REDIS_URL connection) so limits survive restarts. app.set('trust proxy', 1) must already be
set (Render proxy). Create middlewares/rateLimit.js exporting named limiters per the table:
loginLimiter (keyGenerator = ip + ':' + lowercased email; plus a separate generous IP-only
ceiling of 200/15min), refreshLimiter, sensitiveLimiter (forgot-password, invite accept, 2FA),
punchLimiter and apiLimiter keyed by req.user.id (mount AFTER auth), heavyJobLimiter keyed by
req.companyId, uploadLimiter, chatLimiter, publicFormLimiter keyed by IP. Do NOT key
authenticated routes by IP only. Exclude /health and static assets.
Return HTTP 429 with JSON { code: "RATE_LIMITED", message, retryAfterSeconds } and a
Retry-After header; log 429 events with route and key (hashed). Frontend (web and mobile):
in the Axios response interceptor show a friendly message ("Bohat zyada requests - X second
baad dobara try karein"), never auto-retry in a loop, and disable the button during cooldown.
Add Socket.io protections: per-user connection cap and per-user message rate.
Add tests: 11th login attempt for the same ip+email is throttled while a different email from
the same IP still works; 7 check-ins in a minute by one user are throttled but another user
from the same IP is not; /health is never limited.
```

---

## 8. Final Test (Fix Plan Poora Hone Ke Baad)

| # | Test | Expected |
|---|---|---|
| T1 | Nayi company onboard | Readiness mein defaults ok; wizard ki values save |
| T2 | Employee add (salary ke sath), us ke baad payroll | Payslip non-zero; "Show calculation" mein har qadam |
| T3 | Employee ka salary structure hata kar payroll | "Missing" list, zero payslip nahi |
| T4 | Structure `effectiveFrom` period ke baad | Saaf wajah dikhaye |
| T5 | Golden cases (Sec 3.3) | Har fixture ka documented policy-based total aur matching calculation trace |
| T6 | Finance: kuch data nahi | Empty state (zero nahi) |
| T7 | Finance: income + expense + approved payroll | Numbers sahi, expected 798,500 / 401,500 |
| T8 | Invite email | Password nahi; link ek dafa; 72h expiry; resend purana band kare |
| T9 | HR/Manager/Employee/CompanyAdmin invite | Har ek ka alag, sahi template |
| T10 | 100 row Excel (5 galat) | 95 bane; 5 report; payslip mein salary; API responsive |
| T11 | 120 invites ek din | Configured provider budget par ruk kar baaki agle din; jobs deferred, failed nahi |
| T12 | Same IP se 50 employees login | Koi block nahi |
| T13 | Ek email par 11 ghalat login | Throttle, 429 + Retry-After |
| T14 | Email bounce | Directory mein "email bounced" |

---

## 9. Aap Ki Soch Mein Ye Galtiyan Thin (Summary)

1. **Password email mein bhejna** → invite link.
2. **IP-only rate limit** → user-based, factory-friendly.
3. **Import request ke andar** karna → background queue + dry run.
4. **Emails ek sath bhej dena** → throttled queue + daily budget.
5. **Zero ko "result" maan lena** → zero kabhi chup chaap nahi; missing/review list.
6. **Net ko 0 par clamp karna** → negative net flag karo.
7. **Company defaults ka na hona** → onboarding seed + readiness.
8. **SendGrid** → ab free nahi; Brevo/Resend.
