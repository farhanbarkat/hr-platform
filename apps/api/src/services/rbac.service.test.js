import { jest } from '@jest/globals';

// Jest resolves unstable_mockModule paths relative to tests/setup.js → ../src/...
jest.unstable_mockModule('../src/models/employee.model.js', () => ({
  Employee: {
    aggregate: jest.fn(),
  },
}));

jest.unstable_mockModule('../src/models/accessLog.model.js', () => ({
  AccessLog: {
    logAttempt: jest.fn(),
  },
}));

jest.unstable_mockModule('../src/models/rolePermission.model.js', () => ({
  RolePermission: {
    findOne: jest.fn(() => ({ lean: async () => null })),
  },
}));

const { rbacService } = await import('./rbac.service.js');
const { Employee } = await import('../models/employee.model.js');
const { getDefaultPermissionsForRole } = await import('../config/permissions.js');

describe('RBACService', () => {
  let mockUser;

  beforeEach(() => {
    jest.clearAllMocks();
    rbacService.rolePermissionCache.clear();
    rbacService.userOverrideCache.clear();

    mockUser = {
      _id: '507f1f77bcf86cd799439011',
      companyId: '507f1f77bcf86cd799439012',
      role: 'HR',
      email: 'hr@company.com',
      employeeId: '507f1f77bcf86cd799439013',
    };
  });

  describe('getUserPermissions', () => {
    it('should return default permissions for role when no employee override exists', async () => {
      Employee.aggregate.mockResolvedValue([]);

      const permissions = await rbacService.getUserPermissions(mockUser);

      expect(permissions).toEqual(getDefaultPermissionsForRole('HR'));
      expect(Employee.aggregate).toHaveBeenCalled();
    });

    it('should add custom role permissions on top of the system role', async () => {
      const customPermissions = ['leave.approve_manager'];
      Employee.aggregate.mockResolvedValue([
        {
          customRole: [{ permissions: customPermissions }],
          override: [],
        },
      ]);

      const permissions = await rbacService.getUserPermissions(mockUser);

      expect(permissions).toEqual(expect.arrayContaining([
        ...getDefaultPermissionsForRole('HR'),
        'leave.approve_manager',
      ]));
    });

    it('should apply capability override grants and removals', async () => {
      Employee.aggregate.mockResolvedValue([
        {
          customRole: [{ permissions: ['leave.read', 'leave.approve_manager'] }],
          override: [
            {
              grantedPermissions: ['leave.approve_hr'],
              removedPermissions: ['leave.approve_manager'],
            },
          ],
        },
      ]);

      const permissions = await rbacService.getUserPermissions(mockUser);

      expect(permissions).toEqual(expect.arrayContaining(['leave.read', 'leave.approve_hr']));
      expect(permissions).not.toContain('leave.approve_manager');
    });

    it('should fail closed on DB error so denials cannot be skipped', async () => {
      Employee.aggregate.mockRejectedValue(new Error('DB down'));
      console.error = jest.fn();

      await expect(rbacService.getUserPermissions(mockUser)).rejects.toMatchObject({
        statusCode: 503,
      });
      expect(console.error).toHaveBeenCalled();
    });

    it('should ignore invalid custom-role permissions and wildcard grants', async () => {
      Employee.aggregate.mockResolvedValue([
        {
          customRole: [{ permissions: ['leave.approve_manager', 'not.a.permission', '*'] }],
          override: [{ grantedPermissions: ['*', 'payroll.run'], removedPermissions: [] }],
        },
      ]);

      const permissions = await rbacService.getUserPermissions(mockUser);

      expect(permissions).toContain('leave.approve_manager');
      expect(permissions).toContain('payroll.run');
      expect(permissions).not.toContain('*');
      expect(permissions).not.toContain('not.a.permission');
    });

    it('should return wildcard for COMPANY_ADMIN', async () => {
      const permissions = await rbacService.getUserPermissions({
        ...mockUser,
        role: 'COMPANY_ADMIN',
      });
      expect(permissions).toEqual(['*']);
      expect(Employee.aggregate).not.toHaveBeenCalled();
    });
  });

  describe('hasPermission', () => {
    it('should return true when user has the permission', async () => {
      mockUser.permissions = ['leave.read', 'leave.approve_manager'];
      expect(await rbacService.hasPermission(mockUser, 'leave.read')).toBe(true);
    });

    it('should return false when user lacks the permission', async () => {
      mockUser.permissions = ['leave.read'];
      expect(await rbacService.hasPermission(mockUser, 'leave.approve_manager')).toBe(false);
    });
  });

  describe('hasAllPermissions', () => {
    it('should return true when user has all permissions', async () => {
      mockUser.permissions = ['leave.read', 'leave.approve_manager', 'leave.create'];
      expect(await rbacService.hasAllPermissions(mockUser, ['leave.read', 'leave.create'])).toBe(true);
    });

    it('should return false when user lacks any permission', async () => {
      mockUser.permissions = ['leave.read'];
      expect(
        await rbacService.hasAllPermissions(mockUser, ['leave.read', 'leave.approve_manager'])
      ).toBe(false);
    });
  });

  describe('hasAnyPermission', () => {
    it('should return true when user has at least one permission', async () => {
      mockUser.permissions = ['leave.read'];
      expect(
        await rbacService.hasAnyPermission(mockUser, ['leave.read', 'leave.approve_manager'])
      ).toBe(true);
    });

    it('should return false when user has none of the permissions', async () => {
      mockUser.permissions = ['leave.read'];
      expect(
        await rbacService.hasAnyPermission(mockUser, ['leave.approve_manager', 'leave.approve_hr'])
      ).toBe(false);
    });
  });

  describe('checkSelfApproval', () => {
    it('should allow when actor and target are different', () => {
      const result = rbacService.checkSelfApproval('emp123', 'emp456', 'leave.approve_manager');
      expect(result.allowed).toBe(true);
    });

    it('should deny when actor and target are the same', () => {
      const result = rbacService.checkSelfApproval('emp123', 'emp123', 'leave.approve_manager');
      expect(result.allowed).toBe(false);
      expect(result.reason).toBe('You cannot approve or review your own request. Ask another manager or HR to do it.');
    });

    it('should allow when actorEmployeeId is missing', () => {
      expect(rbacService.checkSelfApproval(null, 'emp123', 'leave.approve_manager').allowed).toBe(true);
    });

    it('should allow when targetEmployeeId is missing', () => {
      expect(rbacService.checkSelfApproval('emp123', null, 'leave.approve_manager').allowed).toBe(true);
    });
  });

  describe('cache invalidation helpers', () => {
    it('invalidateRoleCache removes company+role entry', () => {
      rbacService.rolePermissionCache.set('company123:HR', { permissions: ['leave.read'], cachedAt: Date.now() });
      rbacService.invalidateRoleCache('company123', 'HR');
      expect(rbacService.rolePermissionCache.has('company123:HR')).toBe(false);
    });

    it('invalidateCompanyCache removes all company entries', () => {
      rbacService.rolePermissionCache.set('company123:HR', { permissions: [], cachedAt: Date.now() });
      rbacService.rolePermissionCache.set('company123:MANAGER', { permissions: [], cachedAt: Date.now() });
      rbacService.userOverrideCache.set('company123:user1', { permissions: [], cachedAt: Date.now() });
      rbacService.invalidateCompanyCache('company123');
      expect(rbacService.rolePermissionCache.size).toBe(0);
      expect(rbacService.userOverrideCache.size).toBe(0);
    });
  });
});
