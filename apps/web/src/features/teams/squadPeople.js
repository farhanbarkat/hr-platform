const EXITED_STATUSES = new Set(['TERMINATED', 'RESIGNED']);

export const isActiveSquadPerson = (employee) => (
  Boolean(employee?._id)
  && !EXITED_STATUSES.has(String(employee.employmentStatus || '').toUpperCase())
  && String(employee.userId?.status || employee.loginStatus || '').toLowerCase() !== 'disabled'
);

export const departmentIdOf = (employee) => String(
  employee?.departmentId?._id
  || employee?.department?._id
  || employee?.departmentId
  || ''
);

export const departmentNameOf = (employee) => (
  employee?.departmentId?.name
  || employee?.department?.name
  || (typeof employee?.department === 'string' ? employee.department : '')
  || ''
);

export const belongsToDepartment = (employee, departmentId) => {
  if (!departmentId) return true;
  return departmentIdOf(employee) === String(departmentId);
};

export async function fetchSquadDirectory(apiClient) {
  const collected = [];
  let page = 1;
  let total = Infinity;
  while (collected.length < total && page <= 20) {
    const response = await apiClient.get('/employees', { params: { limit: 100, page, directory: 'squad' } });
    const raw = response.data?.data || {};
    const list = raw.employees || (Array.isArray(raw) ? raw : []);
    collected.push(...list);
    total = Number(raw.total || collected.length);
    if (!list.length) break;
    page += 1;
  }
  return collected.filter(isActiveSquadPerson);
}
