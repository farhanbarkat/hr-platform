import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';

/**
 * Mock paths are relative to tests/setup.js (Jest ESM quirk in this repo).
 */
process.env.JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || 'your_super_secret_access_key_123!@#';

const usersById = new Map();

jest.unstable_mockModule('../src/models/user.model.js', () => ({
  User: {
    findById: jest.fn((id) => ({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(usersById.get(String(id)) || null),
      }),
    })),
  },
}));

jest.unstable_mockModule('../src/models/employee.model.js', () => ({
  Employee: {
    findById: jest.fn(() => ({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    })),
    findOne: jest.fn(() => ({
      select: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(null),
      }),
    })),
  },
}));

jest.unstable_mockModule('../src/services/rbac.service.js', () => ({
  rbacService: {
    getEffectivePermissions: jest.fn(async (user) => {
      const role = String(user?.role || '').toUpperCase();
      if (role === 'COMPANY_ADMIN' || role === 'SUPER_ADMIN') return ['*'];
      if (role === 'HR') return ['employee.read', 'employee.update', 'leave.approve_hr'];
      if (role === 'MANAGER') return ['employee.read', 'leave.approve_manager', 'employee.view_team'];
      return ['employee.view_own', 'attendance.check_in'];
    }),
    invalidateUserCache: jest.fn(),
  },
}));

const { verifyJWT, invalidateLiveUserCache } = await import('../../src/middlewares/auth.middleware.js');
const { rbacService } = await import('../../src/services/rbac.service.js');
const { User } = await import('../../src/models/user.model.js');

const makeToken = (payload) =>
  jwt.sign(
    { ...payload, tokenType: 'access' },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: '15m' }
  );

const buildApp = () => {
  const app = express();
  app.get('/me', verifyJWT, (req, res) => {
    res.status(200).json({
      role: req.user.role,
      permissions: req.user.permissions,
      companyId: req.companyId,
    });
  });
  return app;
};

describe('verifyJWT live role resolution (post Edit-person)', () => {
  const companyId = '507f1f77bcf86cd799439011';
  const app = buildApp();

  beforeEach(() => {
    jest.clearAllMocks();
    usersById.clear();
    ['507f1f77bcf86cd7994390a1', '507f1f77bcf86cd7994390a2', '507f1f77bcf86cd7994390a3', '507f1f77bcf86cd7994390a4', '507f1f77bcf86cd799439099']
      .forEach((id) => invalidateLiveUserCache(id));
  });

  const cases = [
    { role: 'COMPANY_ADMIN', expectPerm: '*', userId: '507f1f77bcf86cd7994390a1' },
    { role: 'HR', expectPerm: 'employee.update', userId: '507f1f77bcf86cd7994390a2' },
    { role: 'MANAGER', expectPerm: 'leave.approve_manager', userId: '507f1f77bcf86cd7994390a3' },
    { role: 'EMPLOYEE', expectPerm: 'employee.view_own', userId: '507f1f77bcf86cd7994390a4' },
  ];

  test.each(cases)(
    '$role token + basic API call uses live DB role/permissions',
    async ({ role, expectPerm, userId }) => {
      const staleRole = role === 'EMPLOYEE' ? 'MANAGER' : 'EMPLOYEE';
      usersById.set(userId, { role, status: 'active' });

      const token = makeToken({
        _id: userId,
        email: `${role.toLowerCase()}@example.com`,
        companyId,
        role: staleRole,
      });

      const res = await request(app)
        .get('/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.role).toBe(role);
      expect(res.body.companyId).toBe(companyId);
      if (expectPerm === '*') {
        expect(res.body.permissions).toContain('*');
      } else {
        expect(res.body.permissions).toContain(expectPerm);
      }
      expect(User.findById).toHaveBeenCalled();
      expect(rbacService.getEffectivePermissions).toHaveBeenCalledWith(
        expect.objectContaining({ role }),
        companyId
      );
    }
  );

  test('inactive account is rejected even with a valid token', async () => {
    const userId = '507f1f77bcf86cd799439099';
    usersById.set(userId, { role: 'HR', status: 'disabled' });
    const token = makeToken({
      _id: userId,
      email: 'disabled@example.com',
      companyId,
      role: 'HR',
    });

    const res = await request(app)
      .get('/me')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(401);
  });

  test('role lookup is cached briefly (second request skips DB)', async () => {
    const userId = '507f1f77bcf86cd7994390a2';
    usersById.set(userId, { role: 'HR', status: 'active' });
    const token = makeToken({
      _id: userId,
      email: 'hr@cache.com',
      companyId,
      role: 'EMPLOYEE',
    });

    await request(app).get('/me').set('Authorization', `Bearer ${token}`);
    await request(app).get('/me').set('Authorization', `Bearer ${token}`);

    expect(User.findById).toHaveBeenCalledTimes(1);
  });
});
