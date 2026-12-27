import { ApiError } from './ApiError.js';

export function normalizeWorkEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!email) {
    throw new ApiError(400, 'Email is required.', [{ field: 'email', message: 'Email is required.' }]);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new ApiError(400, 'Enter a valid work email.', [{ field: 'email', message: 'Enter a valid work email.' }]);
  }
  return email;
}
