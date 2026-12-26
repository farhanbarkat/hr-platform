import fs from 'fs';
import path from 'path';
import { BUCKET_NAME, getObjectBuffer, hasS3Credentials } from '../utils/s3.js';

const UPLOADS_ROOT = () => path.resolve(process.cwd(), 'public', 'uploads');

export const apiPublicOrigin = (req) => {
  const configured = String(process.env.API_PUBLIC_URL || process.env.PUBLIC_API_URL || '').trim().replace(/\/$/, '');
  if (configured) return configured;
  if (!req) return '';
  const proto = String(req.get?.('x-forwarded-proto') || req.protocol || 'http').split(',')[0].trim();
  const host = String(req.get?.('x-forwarded-host') || req.get?.('host') || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : '';
};

/** Browser-readable logo URL. The stored value stays the private storage location. */
export const displayLogoUrl = (company, req) => {
  if (!company?.logo || !company?._id) return '';
  const version = company.updatedAt ? new Date(company.updatedAt).getTime() : Date.now();
  const pathName = `/api/v1/branding/${company._id}/logo?v=${version}`;
  const origin = apiPublicOrigin(req);
  return origin ? `${origin}${pathName}` : pathName;
};

export const resolveLogoStorage = (logoUrl) => {
  if (!logoUrl) return null;
  let pathname = String(logoUrl).trim();
  try {
    if (/^https?:\/\//i.test(pathname)) pathname = new URL(pathname).pathname;
  } catch {
    return null;
  }

  if (pathname.startsWith('/uploads/')) {
    return { kind: 'local', key: pathname.replace(/^\/uploads\//, '') };
  }

  const parts = pathname.replace(/^\//, '').split('/').filter(Boolean);
  if (!parts.length) return null;
  const key = parts[0] === BUCKET_NAME ? parts.slice(1).join('/') : parts.join('/');
  if (!key || key.includes('..')) return null;
  return { kind: 's3', key };
};

const localUploadPath = (logoUrl) => {
  const ref = resolveLogoStorage(logoUrl);
  if (!ref || ref.kind !== 'local') return null;
  const full = path.resolve(UPLOADS_ROOT(), ref.key);
  const root = UPLOADS_ROOT();
  if (full !== root && !full.startsWith(`${root}${path.sep}`)) return null;
  return full;
};

const contentTypeForKey = (key) => {
  const ext = path.extname(String(key || '')).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
};

const isPdfSafeImage = (buffer) => {
  if (!buffer || buffer.length < 8) return false;
  const png = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  return png || jpeg;
};

export const companyDisplayName = (company) => String(company?.name || '').trim() || 'Company';

export const companyDisplayAddress = (company) =>
  String(company?.officialAddress || company?.worksiteLocation?.address || company?.address || '').trim();

export async function readCompanyLogo(logoUrl) {
  if (!logoUrl) return null;
  const localPath = localUploadPath(logoUrl);
  if (localPath && fs.existsSync(localPath)) {
    return { buffer: fs.readFileSync(localPath), contentType: contentTypeForKey(localPath) };
  }

  const ref = resolveLogoStorage(logoUrl);
  if (ref?.kind === 's3' && hasS3Credentials) {
    try {
      const object = await getObjectBuffer(ref.key);
      return { buffer: object.buffer, contentType: object.contentType || contentTypeForKey(ref.key) };
    } catch (error) {
      console.warn(`[brand] Could not read logo object ${ref.key}:`, error.message);
    }
  }

  if (/^https?:\/\//i.test(String(logoUrl)) && !/r2\.cloudflarestorage\.com|amazonaws\.com/i.test(String(logoUrl))) {
    try {
      const response = await fetch(logoUrl, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      return { buffer, contentType: response.headers.get('content-type') || 'application/octet-stream' };
    } catch {
      return null;
    }
  }
  return null;
}

export async function loadCompanyLogoBuffer(logoUrl) {
  const logo = await readCompanyLogo(logoUrl);
  return logo && isPdfSafeImage(logo.buffer) ? logo.buffer : null;
}

export async function loadCompanyBrand(company, req) {
  const name = companyDisplayName(company);
  const address = companyDisplayAddress(company);
  const storedLogo = String(company?.logo || '').trim();
  const logoUrl = storedLogo ? displayLogoUrl(company, req) : '';
  const logoBuffer = await loadCompanyLogoBuffer(storedLogo);
  return { name, address, logoUrl, logoBuffer, currency: company?.currency || 'PKR' };
}
