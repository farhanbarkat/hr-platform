/** New promotion pay starts the calendar day after the employee accepts. */
export function salaryEffectiveFromAcceptance(acceptedAt = new Date()) {
  const accepted = new Date(acceptedAt);
  if (Number.isNaN(accepted.getTime())) {
    throw new Error('Promotion acceptance date is invalid.');
  }
  return new Date(Date.UTC(
    accepted.getUTCFullYear(),
    accepted.getUTCMonth(),
    accepted.getUTCDate() + 1
  ));
}
