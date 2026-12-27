import mongoose from 'mongoose';
import { ApiError } from '../utils/ApiError.js';

const friendlyUnknownError = (err) => {
  if (err instanceof mongoose.Error.CastError) {
    return new ApiError(400, 'That record could not be found because the id is not valid. Refresh the page and try again.');
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const first = Object.values(err.errors || {})[0];
    const detail = first?.message ? ` ${first.message}` : '';
    return new ApiError(400, `Some details are missing or not valid.${detail} Check the form and try again.`);
  }
  if (err?.code === 11000) {
    return new ApiError(409, 'This value is already used by another record in your company. Change it and try again.');
  }
  if (err?.name === 'MulterError') {
    return new ApiError(400, err.code === 'LIMIT_FILE_SIZE'
      ? 'This file is too large. Choose a smaller file and upload again.'
      : 'The file could not be uploaded. Check the file type and size, then try again.');
  }
  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    return new ApiError(500, 'Something went wrong on the server. Try again. If it keeps happening, tell HR or support.');
  }
  return new ApiError(statusCode, err.message || 'This action could not be completed. Check the details and try again.', err?.errors || [], err.stack);
};

export const errorHandler = (err, req, res, next) => {
  console.error(`[${req.method} ${req.originalUrl}]`, err?.stack || err);
  let error = err;

  if (!(error instanceof ApiError)) {
    error = friendlyUnknownError(error);
  }

  const response = {
    statusCode: error.statusCode,
    message: error.message,
    errors: error.errors || [],
    success: false,
    ...(process.env.NODE_ENV === 'development' ? { stack: error.stack } : {}),
  };

  return res.status(error.statusCode).json(response);
};
