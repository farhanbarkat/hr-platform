import { ApiError } from './ApiError.js';

const COMPANY_LOGO_EXTENSIONS = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

/** Validates an uploaded company logo (type, size, magic bytes) and returns its file extension. */
export const getCompanyLogoExtension = (file) => {
  if (!file) return null;
  const extension = COMPANY_LOGO_EXTENSIONS[file.mimetype];
  if (!extension || !file.buffer || file.size > 2 * 1024 * 1024) {
    throw new ApiError(400, 'Company logo must be a PNG, JPEG, or WebP image up to 2 MB.');
  }

  const signatureMatches = file.mimetype === 'image/png'
    ? file.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : file.mimetype === 'image/jpeg'
      ? file.buffer[0] === 0xff && file.buffer[1] === 0xd8 && file.buffer[2] === 0xff
      : file.buffer.toString('ascii', 0, 4) === 'RIFF' && file.buffer.toString('ascii', 8, 12) === 'WEBP';

  if (!signatureMatches) {
    throw new ApiError(400, 'The uploaded company logo is not a valid image file.');
  }
  return extension;
};
