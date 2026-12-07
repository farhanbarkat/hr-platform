// Branded OpsDeck transactional email templates.
// Every builder returns { subject, html, text } ready to pass to sendEmail().

export const frontendUrl = (pathname = '') =>
  `${(process.env.FRONTEND_URL || 'http://localhost:5173').replace(/\/+$/, '')}${pathname}`;

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const formatDate = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const formatPeriod = (period = {}) =>
  period.month && period.year ? `${MONTHS[Number(period.month) - 1] || period.month} ${period.year}` : '';

const BRAND = {
  ink: '#0E1826',
  accent: '#2F6FED',
  paper: '#F6F5F1',
  muted: '#5B6573',
  line: '#E4E2DC',
};

/**
 * Shared responsive layout. `rows` is a list of [label, value] pairs shown as a
 * details table; all dynamic values are HTML-escaped here.
 */
const layout = ({ preheader = '', heading, intro = [], rows = [], ctaText, ctaUrl, footnote = '' }) => {
  const paragraphs = (Array.isArray(intro) ? intro : [intro]).filter(Boolean);
  const detailRows = rows.filter(([, value]) => value !== undefined && value !== null && value !== '');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(heading)}</title>
<style>
  @media only screen and (max-width: 620px) {
    .container { width: 100% !important; }
    .content { padding: 24px 20px !important; }
    .cta a { display: block !important; }
  }
</style>
</head>
<body style="margin:0;padding:0;background:${BRAND.paper};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${BRAND.ink};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BRAND.paper};">
  <tr><td align="center" style="padding:32px 12px;">
    <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" style="width:600px;max-width:600px;background:#ffffff;border:1px solid ${BRAND.line};border-radius:12px;overflow:hidden;">
      <tr><td style="background:${BRAND.ink};padding:20px 32px;">
        <span style="color:#ffffff;font-size:20px;font-weight:700;letter-spacing:0.3px;">OpsDeck</span>
      </td></tr>
      <tr><td class="content" style="padding:32px;">
        <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${BRAND.ink};">${escapeHtml(heading)}</h1>
        ${paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${BRAND.ink};">${escapeHtml(p)}</p>`).join('\n        ')}
        ${detailRows.length ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 20px;border:1px solid ${BRAND.line};border-radius:8px;">
          ${detailRows.map(([label, value], i) => `<tr>
            <td style="padding:10px 14px;font-size:13px;color:${BRAND.muted};width:40%;${i ? `border-top:1px solid ${BRAND.line};` : ''}">${escapeHtml(label)}</td>
            <td style="padding:10px 14px;font-size:14px;font-weight:600;color:${BRAND.ink};word-break:break-all;${i ? `border-top:1px solid ${BRAND.line};` : ''}">${escapeHtml(value)}</td>
          </tr>`).join('')}
        </table>` : ''}
        ${ctaUrl ? `<table role="presentation" cellpadding="0" cellspacing="0" class="cta" style="margin:8px 0 20px;">
          <tr><td style="border-radius:8px;background:${BRAND.accent};">
            <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;padding:12px 24px;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${escapeHtml(ctaText)}</a>
          </td></tr>
        </table>
        <p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:${BRAND.muted};">If the button doesn't work, copy this link into your browser:<br><a href="${escapeHtml(ctaUrl)}" style="color:${BRAND.accent};word-break:break-all;">${escapeHtml(ctaUrl)}</a></p>` : ''}
        ${footnote ? `<p style="margin:0;font-size:13px;line-height:1.5;color:${BRAND.muted};">${escapeHtml(footnote)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:16px 32px;border-top:1px solid ${BRAND.line};font-size:12px;color:${BRAND.muted};">
        This is an automated message from OpsDeck. Please don't reply to this email.
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  const text = [
    heading,
    '',
    ...paragraphs.flatMap((p) => [p, '']),
    ...detailRows.map(([label, value]) => `${label}: ${value}`),
    detailRows.length ? '' : null,
    ctaUrl ? `${ctaText}: ${ctaUrl}` : null,
    footnote ? `\n${footnote}` : null,
    '',
    '— OpsDeck',
  ].filter((line) => line !== null).join('\n');

  return { html, text };
};

const build = (subject, content) => ({ subject, ...layout(content) });

// ---------------------------------------------------------------------------
// Onboarding & accounts
// ---------------------------------------------------------------------------

export const companyAdminWelcomeEmail = ({ firstName, companyName, email, tempPassword }) =>
  build(`Welcome to OpsDeck — your ${companyName} workspace is ready`, {
    preheader: `Your OpsDeck workspace for ${companyName} has been created.`,
    heading: `Welcome to OpsDeck, ${firstName || 'there'}!`,
    intro: [
      `A workspace for ${companyName} has been set up for you, and you're its Company Admin.`,
      'Sign in with the details below. For your security, please change this temporary password after your first sign-in.',
    ],
    rows: [
      ['Workspace', companyName],
      ['Login URL', frontendUrl('/login')],
      ['Email', email],
      ['Temporary password', tempPassword],
    ],
    ctaText: 'Sign in to OpsDeck',
    ctaUrl: frontendUrl('/login'),
    footnote: "If you weren't expecting this email, you can ignore it.",
  });

export const workspaceCreatedEmail = ({ firstName, companyName, email }) =>
  build(`Your OpsDeck workspace for ${companyName} is live`, {
    preheader: 'Your workspace is ready to use.',
    heading: `You're all set, ${firstName || 'there'}!`,
    intro: [
      `Your OpsDeck workspace for ${companyName} has been created and you're signed in as its Company Admin.`,
      'Next, add your departments and invite your team.',
    ],
    rows: [
      ['Workspace', companyName],
      ['Account email', email],
    ],
    ctaText: 'Open your workspace',
    ctaUrl: frontendUrl('/login'),
  });

export const employeeInviteEmail = ({ firstName, companyName, email, inviteLink, expiresAt }) =>
  build(`You've been invited to ${companyName || 'OpsDeck'} on OpsDeck`, {
    preheader: 'Set your password to activate your OpsDeck account.',
    heading: `Hi ${firstName || 'there'}, you've been invited to OpsDeck`,
    intro: [
      `${companyName || 'Your company'} has created an OpsDeck account for you.`,
      'Set your password using the button below to activate your account. This link can only be used once.',
    ],
    rows: [
      ['Company', companyName],
      ['Login email', email],
      ['Link expires', expiresAt ? `${formatDate(expiresAt)} (72 hours)` : '72 hours'],
    ],
    ctaText: 'Set up your account',
    ctaUrl: inviteLink,
    footnote: `After setup, sign in at ${frontendUrl('/login')}.`,
  });

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const passwordResetEmail = ({ firstName, resetLink }) =>
  build('Reset your OpsDeck password', {
    preheader: 'Use this link to reset your password. It expires in 30 minutes.',
    heading: 'Reset your password',
    intro: [
      `Hi ${firstName || 'there'}, we received a request to reset your OpsDeck password.`,
      'Use the button below to choose a new password. This one-time link expires in 30 minutes.',
    ],
    ctaText: 'Reset password',
    ctaUrl: resetLink,
    footnote: "If you didn't request a password reset, you can ignore this email. Your password won't change.",
  });

export const passwordChangedEmail = ({ firstName, email, changedAt = new Date() }) =>
  build('Your OpsDeck password was changed', {
    preheader: 'Your password was just changed.',
    heading: 'Your password was changed',
    intro: [
      `Hi ${firstName || 'there'}, the password for your OpsDeck account was just changed, and you've been signed out of other devices.`,
    ],
    rows: [
      ['Account', email],
      ['Changed at', `${new Date(changedAt).toUTCString()}`],
    ],
    ctaText: 'Sign in',
    ctaUrl: frontendUrl('/login'),
    footnote: "If you didn't make this change, reset your password right away and contact your company admin.",
  });

// ---------------------------------------------------------------------------
// Leave
// ---------------------------------------------------------------------------

const leaveRows = ({ leaveType, startDate, endDate, totalDays }) => [
  ['Leave type', leaveType],
  ['From', formatDate(startDate)],
  ['To', formatDate(endDate)],
  ['Days', totalDays],
];

export const leaveSubmittedEmail = ({ approverName, employeeName, leaveType, startDate, endDate, totalDays, reason, stage }) =>
  build(`Leave request from ${employeeName} needs your review`, {
    preheader: `${employeeName} has requested leave.`,
    heading: 'New leave request to review',
    intro: [
      `Hi ${approverName || 'there'}, ${employeeName} has submitted a leave request that is waiting for your ${stage === 'HR' ? 'HR ' : ''}approval.`,
    ],
    rows: [['Employee', employeeName], ...leaveRows({ leaveType, startDate, endDate, totalDays }), ['Reason', reason]],
    ctaText: 'Review request',
    ctaUrl: frontendUrl('/company-admin/leaves'),
  });

export const leaveDecisionEmail = ({ firstName, status, leaveType, startDate, endDate, totalDays, note }) => {
  const approved = status === 'APPROVED';
  return build(`Your leave request was ${approved ? 'approved' : 'rejected'}`, {
    preheader: `Your leave request was ${approved ? 'approved' : 'rejected'}.`,
    heading: approved ? 'Your leave is approved' : 'Your leave request was rejected',
    intro: [
      `Hi ${firstName || 'there'}, your leave request has been ${approved ? 'approved' : 'rejected'}.`,
    ],
    rows: [
      ...leaveRows({ leaveType, startDate, endDate, totalDays }),
      ['Status', approved ? 'Approved' : 'Rejected'],
      [approved ? 'Note' : 'Reason', note],
    ],
    ctaText: 'View my leave',
    ctaUrl: frontendUrl('/employee/dashboard'),
  });
};

// ---------------------------------------------------------------------------
// Payroll
// ---------------------------------------------------------------------------

export const payslipReadyEmail = ({ firstName, companyName, period, netPay, currency }) => {
  const label = formatPeriod(period);
  return build(`Your payslip for ${label} is ready`, {
    preheader: `Your ${label} payslip is now available.`,
    heading: `Your ${label} payslip is ready`,
    intro: [
      `Hi ${firstName || 'there'}, ${companyName || 'your company'} has finalized payroll for ${label}. Your payslip is now available to view and download.`,
    ],
    rows: [
      ['Pay period', label],
      ['Net pay', netPay !== undefined && netPay !== null ? `${currency ? `${currency} ` : ''}${Number(netPay).toLocaleString('en-US', { maximumFractionDigits: 2 })}` : ''],
    ],
    ctaText: 'View payslip',
    ctaUrl: frontendUrl('/employee/dashboard'),
  });
};

/** Sent only after Mark as Paid — not on Approve & Lock. */
export const salaryCreditedEmail = ({
  firstName, companyName, period, netPay, currency, paidDate, bankReference,
}) => {
  const label = formatPeriod(period);
  const money =
    netPay !== undefined && netPay !== null
      ? `${currency ? `${currency} ` : ''}${Number(netPay).toLocaleString('en-US', { maximumFractionDigits: 2 })}`
      : '';
  const rows = [
    ['Pay period', label],
    ['Amount credited', money],
    ['Paid date', formatDate(paidDate)],
  ];
  if (bankReference) rows.push(['Bank reference', String(bankReference)]);
  return build(`Salary credited for ${label}`, {
    preheader: `Your ${label} salary of ${money} has been marked as paid.`,
    heading: 'Salary credited',
    intro: [
      `Hi ${firstName || 'there'}, ${companyName || 'your company'} has marked your ${label} salary as paid.`,
    ],
    rows,
    ctaText: 'View payslip',
    ctaUrl: frontendUrl('/employee/dashboard'),
  });
};

/** Full & Final settlement payslip for a leaving employee. */
export const finalSettlementEmail = ({
  firstName, companyName, currency, lastWorkingDate, payableDays, totalBasisDays,
  grossPay, totalDeductions, netPay, loanStillOutstanding,
}) => {
  const money = (value) => `${currency ? `${currency} ` : ''}${Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  const lwd = lastWorkingDate
    ? new Date(lastWorkingDate).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })
    : '';
  const rows = [
    ['Last working day', lwd],
    ['Days paid', totalBasisDays ? `${payableDays} of ${totalBasisDays}` : String(payableDays ?? '')],
    ['Gross earnings', money(grossPay)],
    ['Total deductions', money(totalDeductions)],
    ['Net settlement', money(netPay)],
  ];
  if (Number(loanStillOutstanding) > 0) rows.push(['Loan balance still owed', money(loanStillOutstanding)]);
  return build(`Your final settlement from ${companyName || 'your company'}`, {
    preheader: `Your Full & Final settlement of ${money(netPay)} has been processed.`,
    heading: 'Your Full & Final settlement',
    intro: [
      `Hi ${firstName || 'there'}, ${companyName || 'your company'} has processed your Full & Final settlement, covering your pay from the start of the month up to your last working day.`,
      'This is your final payslip. You will not receive a separate payslip for this month in the regular payroll.',
    ],
    rows,
  });
};

// ---------------------------------------------------------------------------
// Subscription
// ---------------------------------------------------------------------------

export const subscriptionDecisionEmail = ({ firstName, companyName, approved, requestedPlan, planLabel, maxEmployees, adminNote }) =>
  build(`Your OpsDeck subscription request was ${approved ? 'approved' : 'declined'}`, {
    preheader: `Subscription request ${approved ? 'approved' : 'declined'} for ${companyName}.`,
    heading: approved ? 'Your subscription request is approved' : 'Your subscription request was declined',
    intro: [
      `Hi ${firstName || 'there'}, the OpsDeck team has ${approved ? 'approved' : 'declined'} the subscription request for ${companyName}.`,
      approved ? 'Your new plan and features are active now.' : 'Your current plan stays as it is.',
    ],
    rows: [
      ['Requested', requestedPlan === 'CUSTOM_ADDON' ? 'Custom add-on modules' : requestedPlan],
      ['Current plan', approved ? planLabel : ''],
      ['Employee seats', approved ? maxEmployees : ''],
      ['Note from OpsDeck', adminNote],
    ],
    ctaText: 'View subscription',
    ctaUrl: frontendUrl('/company-admin/subscription'),
  });

export const subscriptionUpdatedEmail = ({ firstName, companyName, planLabel, subscriptionStatus, maxEmployees, renewsAt }) =>
  build(`Your OpsDeck subscription for ${companyName} was updated`, {
    preheader: 'Your subscription details have changed.',
    heading: 'Your subscription was updated',
    intro: [
      `Hi ${firstName || 'there'}, the OpsDeck team has updated the subscription for ${companyName}. Here are your current details.`,
    ],
    rows: [
      ['Plan', planLabel],
      ['Status', subscriptionStatus],
      ['Employee seats', maxEmployees],
      ['Renews on', formatDate(renewsAt)],
    ],
    ctaText: 'View subscription',
    ctaUrl: frontendUrl('/company-admin/subscription'),
  });
