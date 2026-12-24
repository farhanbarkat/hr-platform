import { Router } from 'express';
import {
  getPermissionsCatalog,
  createCustomRole,
  getCompanyCustomRoles,
  updateCustomRole,
  assignCustomRole,
  getCustomRoleAssignmentsAudit,
  deleteCustomRole,
} from '../controllers/customRole.controller.js';
import { verifyJWT } from '../middlewares/auth.middleware.js';
import { tenantMiddleware } from '../middlewares/tenant.middleware.js';
import { requirePermission, requireAnyPermission } from '../middlewares/rbac.middleware.js';
import { requireModule } from '../middlewares/entitlement.middleware.js';
import { PERMISSIONS } from '../config/permissions.js';

const router = Router();

router.use(verifyJWT);
router.use(tenantMiddleware);
router.use(requireModule('CORE_HR'));

const manageRoles = requirePermission('company.manage_roles');
// Hire can list active custom-role names. Creating, editing, and assigning stay with role managers.
const listCustomRoles = (req, res, next) => {
  if (String(req.query.scope || 'custom').toLowerCase() === 'templates') {
    return manageRoles(req, res, next);
  }
  return requireAnyPermission(['company.manage_roles', PERMISSIONS.EMPLOYEE.CREATE])(req, res, next);
};

router.get('/permissions-catalog', manageRoles, getPermissionsCatalog);
router.get('/audit-assignments', manageRoles, getCustomRoleAssignmentsAudit);
router.post('/assign', manageRoles, assignCustomRole);

router.route('/')
  .get(listCustomRoles, getCompanyCustomRoles)
  .post(manageRoles, createCustomRole);

router.route('/:id')
  .put(manageRoles, updateCustomRole)
  .delete(manageRoles, deleteCustomRole);

export default router;