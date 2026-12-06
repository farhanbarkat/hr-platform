// Helpers shared by the profile form and the pages that host it.

export const emptyProfile = {
  firstName: '',
  lastName: '',
  phone: '',
  cnic: '',
  dateOfBirth: '',
  address: { street: '', city: '', state: '', country: '', postalCode: '' },
  emergencyContact: { name: '', relationship: '', phone: '' },
  bankDetails: { bankName: '', accountTitle: '', accountNumber: '', iban: '' },
};

export const mergeProfile = (value) => ({
  ...emptyProfile,
  ...(value || {}),
  address: { ...emptyProfile.address, ...(value?.address || {}) },
  emergencyContact: { ...emptyProfile.emergencyContact, ...(value?.emergencyContact || {}) },
  bankDetails: { ...emptyProfile.bankDetails, ...(value?.bankDetails || {}) },
});

/** Turn the API's [{ field, message }] list into { field: message }. */
export const fieldErrorsFrom = (error) => {
  const list = error?.response?.data?.errors;
  if (!Array.isArray(list)) return {};
  return Object.fromEntries(list.filter((e) => e?.field).map((e) => [e.field, e.message]));
};

/** Latest allowed date of birth (16 years ago), as YYYY-MM-DD. */
export const maxDateOfBirth = () =>
  new Date(Date.now() - 16 * 365.25 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
