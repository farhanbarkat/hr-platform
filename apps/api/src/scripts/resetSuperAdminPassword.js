import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { configureDnsResolvers } from '../config/dns.js';
import { User } from '../models/user.model.js';

dotenv.config({ path: '../../.env' });
configureDnsResolvers();

const requiredEnv = (name) => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} must be set before resetting the Super Admin password.`);
  }
  return value;
};

const resetSuperAdminPassword = async () => {
  try {
    if (process.env.CONFIRM_SUPERADMIN_PASSWORD_RESET !== 'true') {
      throw new Error('Set CONFIRM_SUPERADMIN_PASSWORD_RESET=true to authorize this password reset.');
    }

    const mongoUri = requiredEnv('MONGODB_URI');
    const superAdminEmail = requiredEnv('SUPERADMIN_EMAIL').trim().toLowerCase();
    const plainPassword = requiredEnv('SUPERADMIN_PASSWORD');
    const expectedDatabase = requiredEnv('SUPERADMIN_DATABASE_NAME');

    await mongoose.connect(mongoUri);

    if (mongoose.connection.name !== expectedDatabase) {
      throw new Error('Connected database does not match SUPERADMIN_DATABASE_NAME.');
    }

    const superAdmin = await User.findOne({
      email: superAdminEmail,
      role: 'SUPER_ADMIN',
    });

    if (!superAdmin) {
      throw new Error('No matching Super Admin exists; no account was changed.');
    }

    superAdmin.password = plainPassword;
    await superAdmin.save();

    const savedSuperAdmin = await User.findById(superAdmin._id).select('+password');
    const passwordVerified = savedSuperAdmin
      ? await savedSuperAdmin.isPasswordCorrect(plainPassword)
      : false;
    if (!passwordVerified) {
      throw new Error('The saved password hash did not verify.');
    }

    console.log(
      `Super Admin password hash verified in database "${mongoose.connection.name}"; account status is "${savedSuperAdmin.status}" and 2FA settings were preserved.`
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const safeMessage = message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[redacted MongoDB URI]');
    console.error('Super Admin password reset failed:', safeMessage);
    process.exitCode = 1;
  } finally {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
  }
};

resetSuperAdminPassword();
