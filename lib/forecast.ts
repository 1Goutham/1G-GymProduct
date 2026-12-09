/**
 * Expected share of capacity on the floor at a local fractional hour — the same curve the
 * API uses for its forecast line. Weekdays have the classic double hump; weekends one
 * long late-morning wave.
 */
export function crowdCurve(h: number, dow: number, open = 5, close = 23) {
  if (h < open || h >= close) return 0;
  const g = (mu: number, sigma: number, amp: number) => amp * Math.exp(-((h - mu) ** 2) / (2 * sigma ** 2));
  const weekend = dow === 0 || dow === 6;
  const v = weekend
    ? 0.12 + g(9, 1.8, 0.55) + g(17.5, 1.6, 0.4)
    : 0.12 + g(6.9, 1.35, 0.56) + g(12.6, 1.4, 0.12) + g(19.1, 1.35, 0.76);
  const fri = dow === 5 ? 0.86 : 1;
  const sun = dow === 0 ? 0.72 : 1;
  return Math.min(0.98, v * fri * sun);
}
