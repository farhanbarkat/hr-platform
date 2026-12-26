import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiClient } from '../../lib/apiClient.js';

/**
 * "Next steps" panel for the overview dashboard. Instead of blank widgets on
 * a brand-new workspace, it points the admin/HR at whatever is still missing
 * (team, salaries, joining dates, shifts, tax slabs, pending profiles).
 * Renders nothing once everything is in place.
 */
export default function SetupChecklistBanner({ canManage = true }) {
  const navigate = useNavigate();
  const [items, setItems] = useState(null);
  const [dismissed, setDismissed] = useState(() => sessionStorage.getItem('opsdeck_next_steps_dismissed') === '1');

  useEffect(() => {
    if (!canManage || dismissed) return;
    let active = true;
    (async () => {
      const [readinessRes, teamRes, pendingRes] = await Promise.allSettled([
        apiClient.get('/company/readiness'),
        apiClient.get('/employees', { params: { limit: 1 } }),
        apiClient.get('/employees', { params: { limit: 1, profileStatus: 'incomplete' } }),
      ]);
      if (!active) return;

      const next = [];
      const teamTotal = teamRes.status === 'fulfilled' ? Number(teamRes.value.data?.data?.total || 0) : null;
      if (teamTotal === 0) {
        next.push({
          key: 'team',
          title: 'Add your first team members',
          detail: 'Nobody is in your Employee Directory yet, so attendance, leave and payroll have nothing to show.',
          cta: 'Invite people',
          to: '/company-admin/employees',
          tone: 'blocking',
        });
      }

      const pending = pendingRes.status === 'fulfilled' ? Number(pendingRes.value.data?.data?.total || 0) : 0;
      if (pending > 0) {
        next.push({
          key: 'profiles',
          title: `${pending} ${pending === 1 ? 'person has' : 'people have'} not finished their profile`,
          detail: 'They still need to accept their invite and add CNIC, bank and emergency details.',
          cta: 'View directory',
          to: '/company-admin/employees',
          tone: 'warning',
        });
      }

      if (readinessRes.status === 'fulfilled') {
        const readiness = readinessRes.value.data?.data;
        const byKey = Object.fromEntries((readiness?.items || []).map((item) => [item.key, item]));
        const missingSalaries = byKey.salaryStructures?.missing?.length || 0;
        if (missingSalaries > 0) {
          next.push({
            key: 'salary',
            title: `Set salaries for ${missingSalaries} ${missingSalaries === 1 ? 'employee' : 'employees'}`,
            detail: 'Payroll cannot run for people without a salary. Add salary structures, or set a company default basic salary in setup (Salary step).',
            cta: 'Open salary structures',
            to: '/company-admin/salary-structures',
            tone: 'blocking',
          });
        }
        if (byKey.dateOfJoining?.status === 'blocking') {
          next.push({
            key: 'joining',
            title: 'Some employees are missing a joining date',
            detail: 'Payroll uses joining dates to prorate the first month.',
            cta: 'Fix in directory',
            to: '/company-admin/employees',
            tone: 'blocking',
          });
        }
        if (byKey.defaultShift?.status === 'blocking') {
          next.push({
            key: 'shift',
            title: 'Create a default shift',
            detail: 'Attendance and late marking need at least one shift.',
            cta: 'Set up shifts',
            to: '/company-admin/departments',
            tone: 'blocking',
          });
        }
        if (byKey.taxSlabs?.status === 'warning') {
          next.push({
            key: 'tax',
            title: 'Load income-tax slabs',
            detail: 'Without tax slabs, payroll will not deduct income tax.',
            cta: 'Open tax settings',
            to: '/company-admin/tax',
            tone: 'warning',
          });
        }
        if (byKey.leaveTypes?.status === 'warning') {
          next.push({
            key: 'leave',
            title: 'Add leave types',
            detail: 'Employees cannot apply for leave until at least one leave type exists.',
            cta: 'Open leave settings',
            to: '/company-admin/leaves',
            tone: 'warning',
          });
        }
        if (byKey.officeLocation?.status === 'warning') {
          next.push({
            key: 'office',
            title: 'Pin the main office on the map',
            detail: 'GPS attendance stays blocked until the office latitude and longitude are saved.',
            cta: 'Open location settings',
            to: '/company-admin/settings',
            tone: 'blocking',
          });
        }
      }
      setItems(next);
    })();
    return () => {
      active = false;
    };
  }, [canManage, dismissed]);

  if (!canManage || dismissed || !items || items.length === 0) return null;

  const dismiss = () => {
    sessionStorage.setItem('opsdeck_next_steps_dismissed', '1');
    setDismissed(true);
  };

  return (
    <section className="rounded-lg border border-[#EFF4FF] bg-[#F0F7FF] p-4" aria-label="Next steps">
      <div className="flex items-start justify-between gap-3">
        <div>
          <span className="text-[10px] font-mono font-bold uppercase text-[#1570EF]">Next steps</span>
          <h3 className="text-sm font-bold text-[#101828]">
            {items.length} thing{items.length === 1 ? '' : 's'} to finish before your workspace is fully running
          </h3>
        </div>
        <button type="button" onClick={dismiss} className="text-xs text-[#475467] underline">Hide for now</button>
      </div>
      <ul className="mt-3 grid gap-2 md:grid-cols-2">
        {items.map((item) => (
          <li key={item.key} className="flex items-start justify-between gap-3 rounded border border-[#E4E7EC] bg-white p-3">
            <div>
              <p className="text-sm font-semibold text-[#101828]">
                <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${item.tone === 'blocking' ? 'bg-red-500' : 'bg-amber-500'}`} />
                {item.title}
              </p>
              <p className="mt-0.5 text-xs text-[#475467]">{item.detail}</p>
            </div>
            <button
              type="button"
              onClick={() => navigate(item.to)}
              className="shrink-0 rounded bg-[#101828] px-2.5 py-1.5 text-[11px] font-semibold text-white"
            >
              {item.cta} →
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
