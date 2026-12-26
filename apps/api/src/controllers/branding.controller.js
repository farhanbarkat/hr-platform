import mongoose from 'mongoose';
import { Company } from '../models/company.model.js';
import { readCompanyLogo } from '../services/companyBrand.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

/** Public company logo. Storage stays private; this route streams the image. */
export const getCompanyLogo = asyncHandler(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.companyId)) {
    throw new ApiError(404, 'Company logo not found.');
  }
  const company = await Company.findById(req.params.companyId).select('logo').lean();
  if (!company?.logo) throw new ApiError(404, 'Company logo not found.');

  const logo = await readCompanyLogo(company.logo);
  if (!logo?.buffer?.length) throw new ApiError(404, 'Company logo not found.');

  res.setHeader('Content-Type', logo.contentType || 'image/png');
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  return res.status(200).send(logo.buffer);
});
