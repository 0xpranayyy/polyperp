import { describe, expect, it } from 'vitest';
import { isSameOriginRequest } from './origin';

describe('funding same-origin guard', () => {
  it('accepts the exact request host, case-insensitively', () => {
    expect(isSameOriginRequest('https://PerpsX.example', 'perpsx.example')).toBe(true);
  });

  it('rejects absent, malformed, cross-origin, and sibling-subdomain origins', () => {
    expect(isSameOriginRequest(null, 'perpsx.example')).toBe(false);
    expect(isSameOriginRequest('not a URL', 'perpsx.example')).toBe(false);
    expect(isSameOriginRequest('https://evil.example', 'perpsx.example')).toBe(false);
    expect(isSameOriginRequest('https://evil.perpsx.example', 'perpsx.example')).toBe(false);
  });
});
