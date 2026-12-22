import crypto from 'crypto';

const keyBytes = () => {
  const secret = process.env.ATTENDANCE_TEMPLATE_KEY || process.env.JWT_ACCESS_SECRET || process.env.ACCESS_TOKEN_SECRET;
  if (!secret) {
    throw new Error('Fingerprint templates cannot be stored until ATTENDANCE_TEMPLATE_KEY or JWT_ACCESS_SECRET is set.');
  }
  return crypto.createHash('sha256').update(String(secret)).digest();
};

export function encryptTemplate(plain) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return {
    templateCipher: encrypted.toString('base64'),
    templateIv: iv.toString('base64'),
    templateTag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptTemplate(record) {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    keyBytes(),
    Buffer.from(record.templateIv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(record.templateTag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(record.templateCipher, 'base64')),
    decipher.final(),
  ]).toString('utf8');
}
