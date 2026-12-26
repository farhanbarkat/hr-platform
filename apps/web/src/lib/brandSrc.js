import { apiClient } from './apiClient.js';

const apiOrigin = () => (apiClient.defaults.baseURL || '').replace(/\/api\/v1\/?$/, '');

const isPrivateStorageUrl = (url) =>
  /r2\.cloudflarestorage\.com|amazonaws\.com/i.test(String(url || ''));

/** Resolve a company logo for <img>. Private storage URLs are served through the API. */
export const brandSrc = (url, companyId) => {
  if (!url) return '';
  const value = String(url);
  if (value.startsWith('data:')) return value;
  if (isPrivateStorageUrl(value) && companyId) {
    return `${apiOrigin()}/api/v1/branding/${companyId}/logo`;
  }
  if (/^https?:\/\//i.test(value)) return value;
  return `${apiOrigin()}${value.startsWith('/') ? value : `/${value}`}`;
};
