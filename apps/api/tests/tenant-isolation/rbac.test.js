import { jest } from '@jest/globals';
import request from 'supertest';
import express from 'express';
import jwt from 'jsonwebtoken';
import cookieParser from 'cookie-parser';

// Jest resolves unstable_mockModule paths relative to tests/setup.js → ../src/...
const { getDefaultPermissionsForRole } = await import('../../src/config/permissions.js');

jest.unstable_mockModule('../src/services/rbac.service.js', () => ({
  rbacService: {
    hasPermission: jest.fn(),
    getUserPermissions: jest.fn(),
    checkSelfApproval: jest.fn((actorEmpId, targetEmpId, permission) => {
      if (actorEmpId && targetEmpId && String(actorEmpId) === String(targetEmpId)) {
        return { allowed: false, reason: `Self-approval not allowed for ${permission}` };
      }
      return { allowed: true };
    }),
    logAccessAttempt: jest.fn(),
    permissionCache: { clear: jest.fn() },
  },
}));

jest.unstable_mockModule('../src/middlewares/auth.middleware.js', () => ({
  verifyJWT: (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    const token = authHeader.split(' ')[1];
    if (token === 'invalid-token') {
      return res.status(401).json({ message: 'Invalid token' });
    }
    try {
      const decoded = jwt.verify(
        token,
        process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-testing-only'
      );
      // Tenant context must match the authenticated user's company — never trust
      // a mismatched x-company-id header alone for privileged actions.
      if (
        req.headers['x-company-id']
        && String(req.headers['x-company-id']) !== String(decoded.companyId)
        && decoded.role !== 'SUPER_ADMIN'
      ) {
        return res.status(403).json({ message: 'Cross-tenant access denied.' });
      }
      req.user = {
        ...decoded,
        permissions: Array.isArray(decoded.permissions)
          ? decoded.permissions
          : getDefaultPermissionsForRole(decoded.role),
      };
      next();
    } catch {
      return res.status(401).json({ message: 'Unauthorized' });
    }
  },
}));

const { verifyJWT } = await import('../../src/middlewares/auth.middleware.js');
const { requirePermission } = await import('../../src/middlewares/rbac.middleware.js');
const { rbacService } = await import('../../src/services/rbac.service.js');

const mockRbacService = rbacService;

const createTestApp = () => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use((req, res, next) => {
    if (req.headers['x-company-id']) {
      req.companyId = req.headers['x-company-id'];
    } else if (req.user?.companyId) {
      req.companyId = req.user.companyId;
    }
    next();
  });
  app.post(
    '/test',
    verifyJWT,
    (req, res, next) => {
      if (!req.companyId && req.user?.companyId) {
        req.companyId = req.user.companyId;
      }
      next();
    },
    requirePermission('leave.approve_manager', {
      resourceType: 'leave',
      getTargetEmployeeId: (req) => req.body.employeeId,
    }),
    (req, res) => {
      res.json({ success: true, companyId: req.companyId });
    }
  );
  return app;
};

const generateAccessToken = (user) => {
  return jwt.sign(
    {
      _id: user._id,
      email: user.email,
      companyId: user.companyId,
      role: user.role,
      employeeId: user.employeeId,
      permissions: user.permissions,
      tokenType: 'access',
    },
    process.env.JWT_ACCESS_SECRET || 'test-access-secret-key-for-testing-only',
    { expiresIn: '15m' }
  );
};

describe('RBAC Cross-Tenant Isolation Tests', () => {
  let companyA_HR_User, companyB_HR_User;
  let companyA_Token, companyB_Token;

  beforeEach(() => {
    jest.clearAllMocks();

    companyA_HR_User = {
      _id: 'hr-a-123',
      email: 'hr@companyA.com',
      companyId: 'company-A',
      role: 'HR',
      employeeId: 'emp-hr-a',
      // Custom grant for Company A only
      permissions: [
        'leave.read',
        'leave.approve_manager',
        'leave.approve_hr',
        'leave.approve_final',
      ],
    };
    companyB_HR_User = {
      _id: 'hr-b-456',
      email: 'hr@companyB.com',
      companyId: 'company-B',
      role: 'HR',
      employeeId: 'emp-hr-b',
      // Company B HR deliberately lacks leave.approve_manager
      permissions: getDefaultPermissionsForRole('HR').filter(
        (p) => p !== 'leave.approve_manager'
      ),
    };

    companyA_Token = generateAccessToken(companyA_HR_User);
    companyB_Token = generateAccessToken(companyB_HR_User);
  });

  it('should isolate permissions - Company A HR has custom permission, Company B HR does not', async () => {
    const app = createTestApp();

    const resA = await request(app)
      .post('/test')
      .set('Authorization', `Bearer ${companyA_Token}`)
      .set('x-company-id', 'company-A')
      .send({ employeeId: 'emp-target' });

    expect(resA.status).toBe(200);

    const resB = await request(app)
      .post('/test')
      .set('Authorization', `Bearer ${companyB_Token}`)
      .set('x-company-id', 'company-B')
      .send({ employeeId: 'emp-target' });

    expect(resB.status).toBe(403);
  });

  it('should isolate permissions - Employee in Company A cannot access Company B data', async () => {
    const companyA_Employee = {
      _id: 'emp-a-123',
      email: 'employee@companyA.com',
      companyId: 'company-A',
      role: 'EMPLOYEE',
      employeeId: 'emp-emp-a',
      permissions: getDefaultPermissionsForRole('EMPLOYEE'),
    };
    const companyA_EmployeeToken = generateAccessToken(companyA_Employee);

    const app = createTestApp();

    const res = await request(app)
      .post('/test')
      .set('Authorization', `Bearer ${companyA_EmployeeToken}`)
      .set('x-company-id', 'company-B')
      .send({ employeeId: 'emp-target' });

    // Cross-tenant header mismatch OR missing leave.approve_manager → denied
    expect(res.status).toBe(403);
  });

  it('should not leak permission data between companies in logs', async () => {
    const app = createTestApp();

    await request(app)
      .post('/test')
      .set('Authorization', `Bearer ${companyA_Token}`)
      .set('x-company-id', 'company-A')
      .send({ employeeId: 'emp-target' });

    await request(app)
      .post('/test')
      .set('Authorization', `Bearer ${companyB_Token}`)
      .set('x-company-id', 'company-B')
      .send({ employeeId: 'emp-target' });

    const loggedCompanies = mockRbacService.logAccessAttempt.mock.calls.map(
      (call) => call[0]?.companyId
    );
    expect(loggedCompanies).toContain('company-A');
    expect(loggedCompanies).toContain('company-B');
  });

  it('should enforce self-approval check per company independently', async () => {
    const app = createTestApp();

    const res = await request(app)
      .post('/test')
      .set('Authorization', `Bearer ${companyA_Token}`)
      .set('x-company-id', 'company-A')
      .send({ employeeId: 'emp-hr-a' });

    expect(res.status).toBe(403);
  });
});
