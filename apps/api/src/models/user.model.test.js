import mongoose from 'mongoose';
import { User } from './user.model.js';

describe('User name fields', () => {
  it('retains first and last names during company admin provisioning', () => {
    const user = new User({
      firstName: 'Amina',
      lastName: 'Khan',
      email: 'amina@example.com',
      companyId: new mongoose.Types.ObjectId(),
    });

    expect(user.firstName).toBe('Amina');
    expect(user.lastName).toBe('Khan');
  });
});
