import { jest } from '@jest/globals';
import mongoose from 'mongoose';

/**
 * Jest resolves unstable_mockModule paths relative to tests/setup.js.
 */
const companyId = new mongoose.Types.ObjectId();
const userId = new mongoose.Types.ObjectId();

jest.unstable_mockModule('../src/models/user.model.js', () => ({
  User: {
    findOne: jest.fn(),
    updateOne: jest.fn(),
  },
}));

const invalidateLiveUserCache = jest.fn();
jest.unstable_mockModule('../src/middlewares/auth.middleware.js', () => ({
  invalidateLiveUserCache,
  verifyJWT: jest.fn(),
}));

const { User } = await import('../../src/models/user.model.js');
const { syncLoginAccessForEmployee } = await import('../../src/services/teamMember.service.js');

describe('syncLoginAccessForEmployee cache invalidation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('terminate/deactivate disables login and invalidates live user cache', async () => {
    User.findOne.mockReturnValue({
      select: jest.fn().mockReturnValue({
        session: jest.fn().mockResolvedValue({
          _id: userId,
          companyId,
          role: 'EMPLOYEE',
          status: 'active',
          password: 'hash',
        }),
      }),
    });
    User.updateOne.mockResolvedValue({ acknowledged: true });

    await syncLoginAccessForEmployee({
      userId,
      companyId,
      employmentStatus: 'TERMINATED',
    });

    expect(User.updateOne).toHaveBeenCalledWith(
      { _id: userId },
      { $set: { status: 'disabled', refreshTokens: [] } },
      expect.anything()
    );
    expect(invalidateLiveUserCache).toHaveBeenCalledWith(userId);
  });
});
