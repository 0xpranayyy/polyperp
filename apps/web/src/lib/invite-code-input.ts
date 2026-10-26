/** Accept either a code or one of PerpsX's copied /invite?code= links. */
export function inviteCodeFromInput(value: string): string {
  const input = value.trim();
  if (!input) return '';

  try {
    const url = new URL(input, 'https://www.perpsxdex.xyz');
    if (url.pathname.replace(/\/+$/, '') === '/invite') {
      const code = url.searchParams.get('code');
      if (code?.trim()) return code.trim();
    }
  } catch {
    // A plain invite code is expected not to parse as a URL.
  }

  return input;
}
