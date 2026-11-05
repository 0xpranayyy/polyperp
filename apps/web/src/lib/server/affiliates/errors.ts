/** Kept dependency-free so accounting and migration tools can run outside Next. */
export class AffiliateError extends Error {
  constructor(
    public code: string,
    public status: number,
  ) {
    super(code);
  }
}
export { AffiliateError as RewardsError };
