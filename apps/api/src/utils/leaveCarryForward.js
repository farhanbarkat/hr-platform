/** Unused days that may move into the next year, capped by the leave type. */
export function carryForwardDays(previousRemaining, carryForwardMax) {
  const max = Math.max(0, Number(carryForwardMax) || 0);
  const remaining = Math.max(0, Number(previousRemaining) || 0);
  return Math.min(remaining, max);
}
