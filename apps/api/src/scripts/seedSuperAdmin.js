import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { configureDnsResolvers } from '../config/dns.js';
import { User } from '../models/user.model.js';
import { Company } from '../models/company.model.js';

dotenv.config({ path: '../../.env' });
configureDnsResolvers();

const requiredEnv = (name) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set before seeding a Super Admin.`);
  }
  return value;
};

const seedSuperAdmin = async () => {
  try {
    if (process.env.CONFIRM_SUPERADMIN_SEED !== 'true') {
      throw new Error(
        'Set CONFIRM_SUPERADMIN_SEED=true only after verifying MONGODB_URI points to the intended database.'
      );
    }

    const mongoUri = requiredEnv('MONGODB_URI');
    const superAdminEmail = requiredEnv('SUPERADMIN_EMAIL').trim().toLowerCase();
    const plainPassword = requiredEnv('SUPERADMIN_PASSWORD');
    const expectedDatabase = requiredEnv('SUPERADMIN_DATABASE_NAME');

    await mongoose.connect(mongoUri);

    if (mongoose.connection.name !== expectedDatabase) {
      throw new Error('Connected database does not match SUPERADMIN_DATABASE_NAME.');
    }

    const existingSuperAdmin = await User.findOne({ role: 'SUPER_ADMIN' }).select('_id email');
    if (existingSuperAdmin) {
      throw new Error(
        'A Super Admin already exists; seeding only creates accounts and never changes credentials. Use the guarded reset:superadmin-password command to reset its password.'
      );
    }

    const existingUser = await User.findOne({ email: superAdminEmail }).select('_id role');
    if (existingUser) {
      throw new Error(
        `The configured email already belongs to a ${existingUser.role} account; refusing to promote it.`
      );
    }

    let systemCompany = await Company.findOne({ slug: 'system-root' });
    if (!systemCompany) {
      systemCompany = await Company.create({
        name: 'System Root',
        slug: 'system-root',
        currency: 'USD',
        timezone: 'UTC',
        isActive: true,
      });
    }

    await User.create({
      email: superAdminEmail,
      password: plainPassword,
      role: 'SUPER_ADMIN',
      companyId: systemCompany._id,
      status: 'active',
    });

    console.log('Super Admin bootstrap account created for the configured database.');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const safeMessage = message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[redacted MongoDB URI]');
    console.error('Super Admin seed failed:', safeMessage);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  }
};

seedSuperAdmin();
