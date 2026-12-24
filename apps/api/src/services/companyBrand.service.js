import fs from 'fs';
import path from 'path';

const UPLOADS_ROOT = () => path.resolve(process.cwd(), 'public', 'uploads');

const localUploadPath = (logoUrl) => {
  if (!logoUrl) return null;
  let pathname = String(logoUrl);
  try {
    if (/^https?:\/\//i.test(pathname)) pathname = new URL(pathname).pathname;
  } catch {
    return null;
  }
  if (!pathname.startsWith('/uploads/')) return null;
  const relative = pathname.replace(/^\/uploads\//, '');
  const full = path.resolve(UPLOADS_ROOT(), relative);
  const root = UPLOADS_ROOT();
  if (full !== root && !full.startsWith(`${root}${path.sep}`)) return null;
  return full;
};

const isPdfSafeImage = (buffer) => {
  if (!buffer || buffer.length < 8) return false;
  const png = buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  return png || jpeg;
};

export const companyDisplayName = (company) => String(company?.name || '').trim() || 'Company';

export const companyDisplayAddress = (company) =>
  String(company?.worksiteLocation?.address || company?.address || '').trim();

export async function loadCompanyLogoBuffer(logoUrl) {
  if (!logoUrl) return null;
  try {
    const localPath = localUploadPath(logoUrl);
    if (localPath && fs.existsSync(localPath)) {
      const buffer = fs.readFileSync(localPath);
      return isPdfSafeImage(buffer) ? buffer : null;
    }
    if (/^https?:\/\//i.test(String(logoUrl))) {
      const response = await fetch(logoUrl, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      return isPdfSafeImage(buffer) ? buffer : null;
    }
  } catch {
    return null;
  }
  return null;
}

export async function loadCompanyBrand(company) {
  const name = companyDisplayName(company);
  const address = companyDisplayAddress(company);
  const logoUrl = String(company?.logo || '').trim();
  const logoBuffer = await loadCompanyLogoBuffer(logoUrl);
  return { name, address, logoUrl, logoBuffer, currency: company?.currency || 'PKR' };
}
