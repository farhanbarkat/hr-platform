export default function HireStepReview({
  value,
  departments = [],
  shifts = [],
  salaryTypes = [],
  managers = [],
  hireNotes,
}) {
  const dept = departments.find((d) => (d._id || d.id) === value.departmentId);
  const shift = shifts.find((s) => (s._id || s.id) === value.shiftId);
  const salaryType = salaryTypes.find((t) => t._id === value.salaryTypeId);
  const manager = managers.find((m) => m._id === value.managerId);

  const doj = value.dateOfJoining ? new Date(value.dateOfJoining) : null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const backdated = doj && !Number.isNaN(doj.getTime()) && doj < today;

  const rows = [
    ['Name', `${value.firstName || ''} ${value.lastName || ''}`.trim()],
    ['Work email', value.email],
    ['CNIC', value.cnic],
    ['Phone', value.phone || '—'],
    ['Employee code', value.employeeId],
    ['Joining date', value.dateOfJoining],
    ['Department', dept?.name || '—'],
    ['Designation', value.designation],
    ['Manager', manager ? `${manager.firstName} ${manager.lastName}` : 'None'],
    ['System role', value.role],
    ['Shift', shift?.name || 'Assign later'],
    ['Work mode', value.workMode || 'ON_SITE'],
    ['Remote punch', value.allowRemoteAttendance ? 'Allowed' : 'Office geofence'],
    ['Basic salary', value.basicSalary ? `PKR ${Number(value.basicSalary).toLocaleString()}` : '—'],
    ['Allowances', (value.allowances || []).filter((item) => item.name && Number(item.amount) > 0).map((item) => `${item.name}: ${item.amount}`).join(', ') || 'None'],
    ['Salary type', salaryType?.name || 'Company default'],
    ['Payroll', value.excludeFromPayroll ? 'Excluded' : 'Included'],
  ];

  return (
    <div className="space-y-3.5 text-xs font-sans">
      <p className="text-[11px] text-[#4D4D4D]">
        Confirm the hire details. An invite email will be sent after the account is created so they can set a password and punch.
      </p>

      <div className="overflow-hidden rounded border border-[#EBEBEB]">
        <dl className="divide-y divide-[#F5F5F5]">
          {rows.map(([label, val]) => (
            <div key={label} className="grid grid-cols-[140px_1fr] gap-3 px-3 py-2">
              <dt className="font-mono text-[10px] font-bold uppercase text-[#4D4D4D]">{label}</dt>
              <dd className="font-medium text-[#171717]">{val || '—'}</dd>
            </div>
          ))}
        </dl>
      </div>

      {backdated || hireNotes?.backdatedJoining ? (
        <div className="rounded border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-900">
          <p className="font-mono text-[10px] font-bold uppercase">Back-dated joining date</p>
          <p className="mt-1">
            {hireNotes?.message
              || 'Leave balances start from the hire year; payroll will prorate from this joining date in the next run. Past attendance is not backfilled.'}
          </p>
        </div>
      ) : (
        <div className="rounded border border-[#D3E5FF] bg-[#F5F9FF] p-3 text-[11px] text-[#0070F3]">
          Leave balances and salary structure will be ready for punch, leave, and the next payroll run.
        </div>
      )}
    </div>
  );
}
