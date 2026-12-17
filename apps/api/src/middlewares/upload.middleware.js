import multer from 'multer';
import { ApiError } from '../utils/ApiError.js';

// Memory storage for fast streaming parsing
const storage = multer.memoryStorage();

const employeeImportFileFilter = (req, file, cb) => {
  if (
    file.mimetype === 'text/csv' ||
    file.mimetype === 'application/vnd.ms-excel' ||
    file.originalname.toLowerCase().endsWith('.csv') ||
    file.originalname.toLowerCase().endsWith('.xlsx') ||
    file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    cb(null, true);
  } else {
    cb(new ApiError(400, 'Invalid file type. Only CSV and XLSX files are allowed.'), false);
  }
};

export const uploadCsv = multer({
  storage,
  fileFilter: employeeImportFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

const companyLogoFileFilter = (req, file, cb) => {
  if (['image/png', 'image/jpeg', 'image/webp'].includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new ApiError(400, 'Company logos must be PNG, JPEG, or WebP images.'), false);
  }
};

export const uploadCompanyLogo = multer({
  storage,
  fileFilter: companyLogoFileFilter,
  limits: {
    fileSize: 2 * 1024 * 1024,
    fieldSize: 16 * 1024,
    fields: 10,
    files: 1,
  },
});

/** Employee documents / receipts — uploaded via API (avoids browser→R2 CORS). */
export const uploadEmployeeDocument = multer({
  storage,
  limits: {
    fileSize: 15 * 1024 * 1024,
    fieldSize: 32 * 1024,
    fields: 20,
    files: 1,
  },
});