import { Link } from 'react-router-dom';
import SeoHead from '../components/seo/SeoHead.jsx';

export default function PrivacyPolicyPage() {
  return (
    <main className="mx-auto min-h-screen max-w-3xl bg-[#F6F5F1] px-5 py-10 text-[#0E1826]">
      <SeoHead path="/privacy" />
      <p className="text-sm font-semibold tracking-[0.14em] text-[#5B6573]">OPSDECK</p>
      <h1 className="mt-3 text-3xl font-bold tracking-tight">Privacy Policy</h1>
      <p className="mt-3 text-sm text-[#5B6573]">Last updated: 6 April 2026</p>

      <div className="mt-8 space-y-5 text-[15px] leading-7 text-[#2A3340]">
        <p>
          OpsDeck (“we”, “us”) provides workforce attendance, leave, payroll, and related HR tools.
          This policy explains what the OpsDeck mobile and web apps collect and how that data is used.
        </p>
        <h2 className="text-xl font-semibold text-[#0E1826]">What we collect</h2>
        <ul className="list-disc space-y-2 pl-5">
          <li>Account details such as name, work email, role, and company workspace membership.</li>
          <li>Employee profile fields your employer stores (for example phone, address, emergency contact).</li>
          <li>Attendance punches, leave requests, payslip summaries, and related HR records.</li>
          <li>
            Approximate device location only when you submit an attendance punch (when-in-use), if your
            company requires geo-verified punches.
          </li>
          <li>Device/session tokens needed to keep you signed in securely.</li>
        </ul>
        <h2 className="text-xl font-semibold text-[#0E1826]">How we use data</h2>
        <p>
          Data is used to operate your employer’s OpsDeck workspace: authentication, attendance,
          leave, payroll visibility, security (including optional two-factor authentication), and
          support. We do not sell personal data.
        </p>
        <h2 className="text-xl font-semibold text-[#0E1826]">Retention & employer control</h2>
        <p>
          Your employer is the primary controller of workforce records. OpsDeck retains account and
          operational data while the company subscription is active and as needed for legal, payroll,
          or security obligations.
        </p>
        <h2 className="text-xl font-semibold text-[#0E1826]">Account deletion</h2>
        <p>
          You can request deletion from the mobile Profile screen or the public{' '}
          <Link className="font-semibold text-[#2F6FED] underline" to="/delete-account">
            Delete account
          </Link>{' '}
          page. Deletion disables login immediately. Employers may keep legally required employment
          and payroll records.
        </p>
        <h2 className="text-xl font-semibold text-[#0E1826]">Contact</h2>
        <p>
          Questions: WhatsApp 0341 556 3050 or your company administrator.
        </p>
      </div>

      <div className="mt-10 flex flex-wrap gap-4 text-sm font-semibold">
        <Link className="text-[#2F6FED]" to="/">Home</Link>
        <Link className="text-[#2F6FED]" to="/delete-account">Delete account</Link>
        <Link className="text-[#2F6FED]" to="/login">Sign in</Link>
      </div>
    </main>
  );
}
