export function readApiError(err, fallback) {
  const apiMessage = err?.response?.data?.message || err?.response?.data?.error;
  if (apiMessage) return apiMessage;

  if (!err?.response) {
    return 'Cannot reach OpsDeck. Check your internet connection and try again.';
  }

  if (err.response.status === 401) {
    return 'Your session expired. Sign in again to continue.';
  }
  if (err.response.status === 403) {
    return 'You cannot do this with your current access. Ask HR or the Company Admin if you need this duty.';
  }
  if (err.response.status === 404) {
    return 'This record could not be found. Refresh the page and try again.';
  }

  return fallback || 'This action could not be completed. Check the details and try again.';
}
