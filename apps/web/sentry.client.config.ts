// The browser SDK is set up in src/instrumentation-client.ts, which waits for the
// user's error-reporting consent and scrubs wallet addresses and secrets before
// sending. The Sentry build plugin still injects this file into the client bundle,
// so it must not call Sentry.init: a second init here would replace that
// configuration with one that ignores consent.
export {};
