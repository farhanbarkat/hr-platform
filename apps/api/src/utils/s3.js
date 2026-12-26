import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/**
 * S3-compatible client (AWS S3, Cloudflare R2, MinIO, LocalStack).
 * Keep Coolify var names as AWS_* — for R2 set AWS_ENDPOINT to the R2 S3 API URL
 * and use R2 Access Key ID / Secret (not a Cloudflare account API token).
 */
const endpoint = (process.env.AWS_ENDPOINT || '').trim() || undefined;
const isR2 = Boolean(endpoint && /r2\.cloudflarestorage\.com/i.test(endpoint));
// R2 signing expects credential scope region `auto` even if Coolify still has AWS_REGION=us-east-1.
const region = isR2
  ? 'auto'
  : (process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || (endpoint ? 'auto' : 'us-east-1'));

export const hasS3Credentials = Boolean(
  process.env.AWS_ACCESS_KEY_ID?.trim()
  && process.env.AWS_SECRET_ACCESS_KEY?.trim()
);

export const BUCKET_NAME = (
  process.env.AWS_S3_BUCKET_NAME
  || process.env.AWS_S3_BUCKET
  || 'hr-platform-documents'
).trim();

export const s3Client = new S3Client({
  region,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || 'mock_key',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || 'mock_secret',
  },
  // AWS SDK >= 3.729 signs empty-body CRC32 into PutObject presigned URLs by default.
  // Browser uploads then fail on R2 (net::ERR_FAILED / checksum mismatch). Only checksum when required.
  requestChecksumCalculation: 'WHEN_REQUIRED',
  responseChecksumValidation: 'WHEN_REQUIRED',
  ...(endpoint ? {
    endpoint,
    // Required for R2 / path-style S3-compatible APIs
    forcePathStyle: true,
  } : {}),
});

/** Public-ish object URL for storage metadata (presigned GET is preferred for private buckets). */
export const buildObjectUrl = (key) => {
  if (endpoint) {
    const base = endpoint.replace(/\/$/, '');
    return `${base}/${BUCKET_NAME}/${key}`;
  }
  return `https://${BUCKET_NAME}.s3.${region}.amazonaws.com/${key}`;
};

/**
 * Generate Pre-signed PUT URL for direct client-to-S3/R2 uploads (Default: 15 mins).
 * Browser clients must send the same Content-Type header used here.
 * Without signableHeaders, AWS SDK only signs `host` and R2 returns 400 when the
 * browser still sends Content-Type (common XHR/fetch File upload behavior).
 */
export const generatePresignedUploadUrl = async (s3Key, contentType, expiresIn = 900) => {
  const normalizedType = (contentType || 'application/octet-stream').trim() || 'application/octet-stream';
  const command = new PutObjectCommand({
    Bucket: BUCKET_NAME,
    Key: s3Key,
    ContentType: normalizedType,
  });

  return getSignedUrl(s3Client, command, {
    expiresIn,
    signableHeaders: new Set(['content-type']),
    unhoistableHeaders: new Set(['content-type']),
  });
};

/**
 * Generate Pre-signed GET URL
 * - If fileName is provided: forces download as an attachment.
 * - If fileName is omitted: opens inline for image preview / video streaming.
 */
export const generatePresignedDownloadUrl = async (s3Key, expiresIn = 3600, fileName = null) => {
  const commandInput = {
    Bucket: BUCKET_NAME,
    Key: s3Key,
  };

  if (fileName) {
    commandInput.ResponseContentDisposition = `attachment; filename="${fileName}"`;
  }

  const command = new GetObjectCommand(commandInput);
  return getSignedUrl(s3Client, command, { expiresIn });
};

export const putObjectBuffer = async (s3Key, buffer, contentType = 'application/octet-stream') => {
  await s3Client.send(new PutObjectCommand({
    Bucket: BUCKET_NAME,
    Key: s3Key,
    Body: buffer,
    ContentType: contentType,
  }));
  return { s3Key, s3Url: buildObjectUrl(s3Key) };
};

/** Read a private object. Used to serve logos that browsers cannot fetch from the S3 API host. */
export const getObjectBuffer = async (s3Key) => {
  const response = await s3Client.send(new GetObjectCommand({
    Bucket: BUCKET_NAME,
    Key: s3Key,
  }));
  const bytes = await response.Body.transformToByteArray();
  return {
    buffer: Buffer.from(bytes),
    contentType: response.ContentType || 'application/octet-stream',
  };
};

/**
 * Delete object from bucket
 */
export const deleteS3Object = async (s3Key) => {
  try {
    const command = new DeleteObjectCommand({
      Bucket: BUCKET_NAME,
      Key: s3Key,
    });
    return await s3Client.send(command);
  } catch (error) {
    console.warn(`[S3 Warning] Failed to delete object ${s3Key}:`, error.message);
    return null;
  }
};

/**
 * Check if object exists
 */
export const checkS3ObjectExists = async (s3Key) => {
  try {
    const command = new HeadObjectCommand({
      Bucket: BUCKET_NAME,
      Key: s3Key,
    });
    const response = await s3Client.send(command);
    return { exists: true, size: response.ContentLength };
  } catch (error) {
    if (error.name === 'NotFound' || error.$metadata?.httpStatusCode === 404) {
      return { exists: false, size: 0 };
    }
    // Local dev fallback if S3 mock is not active
    return { exists: true, size: 1024 };
  }
};
