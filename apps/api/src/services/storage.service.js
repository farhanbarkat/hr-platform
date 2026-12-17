import fs from 'fs';
import path from 'path';
import { deleteS3Object, hasS3Credentials, putObjectBuffer } from '../utils/s3.js';

/**
 * Uploads a file buffer to S3/R2 or local disk fallback
 *
 * @param {Buffer} buffer - File buffer
 * @param {String} key - Path / Key (e.g. `tax-certificates/company-123/cert-2026.pdf`)
 * @param {String} contentType - MIME Type
 * @returns {Promise<{ s3Key: String, s3Url: String }>}
 */
export const uploadCertificateFile = async (buffer, key, contentType = 'application/pdf') => {
  const hasBucket = Boolean(
    (process.env.AWS_S3_BUCKET_NAME || process.env.AWS_S3_BUCKET || '').trim()
  );

  if (hasS3Credentials && hasBucket) {
    try {
      return await putObjectBuffer(key, buffer, contentType);
    } catch (s3Error) {
      console.warn(
        '[storage] R2/S3 upload failed — saving under API public/uploads (not visible in R2 console):',
        s3Error.message
      );
    }
  } else {
    console.warn(
      '[storage] AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_S3_BUCKET_NAME missing — using local public/uploads'
    );
  }

  // Local storage in public/uploads (API container disk — logos often land here when R2 is misconfigured)
  const publicDir = path.resolve(process.cwd(), 'public/uploads', path.dirname(key));
  fs.mkdirSync(publicDir, { recursive: true });

  const localFilePath = path.resolve(process.cwd(), 'public/uploads', key);
  fs.writeFileSync(localFilePath, buffer);

  const localUrl = `/uploads/${key.replace(/\\/g, '/')}`;
  return { s3Key: key, s3Url: localUrl };
};

export const deleteUploadedFile = async ({ s3Key, s3Url }) => {
  if (!s3Key || !s3Url) {
    throw new Error('An uploaded file key and URL are required for cleanup.');
  }

  if (!s3Url.startsWith('/uploads/')) {
    await deleteS3Object(s3Key);
    return;
  }

  const uploadsRoot = path.resolve(process.cwd(), 'public/uploads');
  const filePath = path.resolve(uploadsRoot, s3Key);
  const relativePath = path.relative(uploadsRoot, filePath);
  if (relativePath.startsWith('..') || path.isAbsolute(relativePath)) {
    throw new Error('Uploaded file path is outside the public uploads directory.');
  }

  await fs.promises.unlink(filePath);
};
