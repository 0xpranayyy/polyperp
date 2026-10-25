/** Start account-data refreshes without making wallet sign-in wait for them. */
export function refreshWalletAccountDataInBackground(
  refreshers: readonly (() => Promise<unknown>)[],
): void {
  void Promise.allSettled(refreshers.map((refresh) => Promise.resolve().then(refresh)));
}
