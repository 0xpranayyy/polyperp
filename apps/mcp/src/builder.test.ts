/**
 * The builder gate, and the proof it has not drifted from the web app's.
 *
 * `src/builder.ts` copies four pure policy functions out of
 * `apps/web/src/lib/polymarket/builder-fee.ts` rather than importing them,
 * because the original is a `'use client'` module that builds a zustand store
 * at import time. These tests import the web originals — harmless here, where
 * nothing is bundled — and assert the copies agree with them across every
 * combination of inputs the gate reads. If the web policy changes, this file
 * fails rather than the two silently diverging.
 */
import { describe, expect, it } from 'vitest';

import {
  approvalCovers as webApprovalCovers,
  approvedRate as webApprovedRate,
  builderFeeOrderGate as webBuilderFeeOrderGate,
  effectiveBuilderFeeRate as webEffectiveBuilderFeeRate,
} from '@/lib/polymarket/builder-fee';

import {
  approvalCovers,
  approvedRate,
  BuilderFeeSource,
  builderFeeOrderGate,
  effectiveBuilderFeeRate,
  FAIL_CLOSED,
  formatFeeRate,
  isBuilderSelectorRejection,
  type BuilderApprovalLike,
  type BuilderGateState,
  type PerpsBuilderFeeSettings,
} from './builder.js';
import { assertBuilderAttribution } from './risk.js';
import { ToolError } from './errors.js';

const BUILDER = '0xa36adfc1075cf8b22093135ee93b57f6e4d24b61';
const OTHER = '0x2386000000000000000000000000000000007ce6';

const settingsOn: PerpsBuilderFeeSettings = { builderAddress: BUILDER, feeRate: '0.0003', required: true };
const settingsOptional: PerpsBuilderFeeSettings = { builderAddress: BUILDER, feeRate: '0.0003', required: false };

/** Every combination of the inputs the gate actually reads. */
function allStates(): BuilderGateState[] {
  const states: BuilderGateState[] = [];
  for (const settings of [null, settingsOn, settingsOptional]) {
    for (const required of [undefined, true, false]) {
      for (const approved of [true, false, null]) {
        for (const selfBuilderAccount of [undefined, true, false]) {
          for (const sessionTaggedBuilder of [undefined, null, BUILDER, BUILDER.toUpperCase(), OTHER]) {
            states.push({ settings, required, approved, selfBuilderAccount, sessionTaggedBuilder });
          }
        }
      }
    }
  }
  return states;
}

describe('agreement with the web app policy', () => {
  it('builderFeeOrderGate matches apps/web for every state and both order kinds', () => {
    const states = allStates();
    expect(states.length).toBe(3 * 3 * 3 * 3 * 5);
    for (const state of states) {
      for (const reduceOnly of [false, true]) {
        expect(builderFeeOrderGate(state, reduceOnly), JSON.stringify({ state, reduceOnly }))
          .toBe(webBuilderFeeOrderGate(state, reduceOnly));
      }
    }
  });

  it('asks first-time traders to approve before resolved terms exist, including reduce-only orders', () => {
    expect(builderFeeOrderGate({ settings: settingsOn, approved: false, sessionTaggedBuilder: null }, false))
      .toBe('approval-required');
    expect(builderFeeOrderGate({ settings: settingsOn, approved: false, sessionTaggedBuilder: null }, true))
      .toBe('approval-required');
  });

  it('approvedRate and approvalCovers match apps/web over mixed approval sets', () => {
    const sets: BuilderApprovalLike[][] = [
      [],
      [{ builder: BUILDER, maxFeeRate: '0.0003' }],
      [{ builder: BUILDER, maxFeeRate: '0' }],
      [{ builder: BUILDER, maxFeeRate: 'not-a-number' }],
      [{ builder: OTHER, maxFeeRate: '0.001' }],
      [{ builder: BUILDER.toUpperCase(), maxFeeRate: '0.0005' }],
      [
        { builder: BUILDER, maxFeeRate: '0.0001', approvalVersion: 1, sequence: 1 },
        { builder: BUILDER, maxFeeRate: '0.0009', approvalVersion: 2, sequence: 1 },
      ],
      [
        { builder: BUILDER, maxFeeRate: '0.0009', approvalVersion: 2, sequence: 1 },
        { builder: BUILDER, maxFeeRate: '0.0001', approvalVersion: 2, sequence: 7 },
      ],
      [
        { builder: BUILDER, maxFeeRate: '0.0004' },
        { builder: OTHER, maxFeeRate: '0.001' },
      ],
    ];
    for (const set of sets) {
      expect(approvedRate(set, BUILDER), JSON.stringify(set)).toBe(webApprovedRate(set, BUILDER));
      for (const rate of ['0.0003', '0.001', '0', 'x']) {
        expect(approvalCovers(set, BUILDER, rate), JSON.stringify({ set, rate }))
          .toBe(webApprovalCovers(set, BUILDER, rate));
      }
    }
  });

  it('effectiveBuilderFeeRate matches apps/web', () => {
    for (const settings of [null, settingsOn, { ...settingsOn, feeRate: '0' }]) {
      for (const approved of [true, false, null]) {
        for (const maximum of [null, 0, 0.0001, 0.0003, 0.001]) {
          expect(effectiveBuilderFeeRate(settings, approved, maximum), JSON.stringify({ settings, approved, maximum }))
            .toBe(webEffectiveBuilderFeeRate(settings, approved, maximum));
        }
      }
    }
  });
});

describe('the gate itself', () => {
  it('requires a matching builder tag and current consent for reduce-only orders', () => {
    for (const state of allStates()) {
      const hasTag = !!state.settings
        && !state.selfBuilderAccount
        && state.sessionTaggedBuilder?.toLowerCase() === state.settings.builderAddress.toLowerCase();
      expect(builderFeeOrderGate(state, true) === 'allow').toBe(hasTag && state.approved === true);
    }
  });

  it('treats an absent required flag as mandatory', () => {
    expect(builderFeeOrderGate({ settings: null, approved: null }, false)).toBe('attribution-unavailable');
  });

  it('blocks new exposure when the policy is unreadable', () => {
    expect(builderFeeOrderGate({ ...FAIL_CLOSED, approved: true }, false)).toBe('attribution-unavailable');
  });

  it('blocks an untagged session against an active policy', () => {
    expect(builderFeeOrderGate(
      { settings: settingsOn, required: true, approved: true, sessionTaggedBuilder: null },
      false,
    )).toBe('attribution-unavailable');
  });

  it('blocks a session tagged to a different builder', () => {
    expect(builderFeeOrderGate(
      { settings: settingsOn, required: true, approved: true, sessionTaggedBuilder: OTHER },
      false,
    )).toBe('attribution-unavailable');
  });

  it('accepts a tag in any case', () => {
    expect(builderFeeOrderGate(
      { settings: settingsOn, required: true, approved: true, sessionTaggedBuilder: BUILDER.toUpperCase() },
      false,
    )).toBe('allow');
  });

  it('asks for approval when the trader has none', () => {
    expect(builderFeeOrderGate(
      { settings: settingsOn, required: true, approved: false, sessionTaggedBuilder: BUILDER },
      false,
    )).toBe('approval-required');
  });

  it('separates an unknown approval from a refused one', () => {
    expect(builderFeeOrderGate(
      { settings: settingsOn, required: true, approved: null, sessionTaggedBuilder: BUILDER },
      false,
    )).toBe('approval-status-unavailable');
  });

  it('blocks the builder account itself from sending unattributed orders', () => {
    expect(builderFeeOrderGate(
      { settings: settingsOn, required: true, approved: null, selfBuilderAccount: true },
      false,
    )).toBe('attribution-unavailable');
  });

  it('blocks new exposure when legacy state says attribution is optional', () => {
    expect(builderFeeOrderGate({ settings: settingsOptional, required: false, approved: false, sessionTaggedBuilder: BUILDER }, false))
      .toBe('approval-required');
  });
});

describe('assertBuilderAttribution', () => {
  const allowed: BuilderGateState = {
    settings: settingsOn, required: true, approved: true, sessionTaggedBuilder: BUILDER,
  };

  it('passes a permitted order', () => {
    expect(() => assertBuilderAttribution(allowed)).not.toThrow();
  });

  it('refuses unreadable attribution with the right code', () => {
    try {
      assertBuilderAttribution({ ...FAIL_CLOSED, approved: null });
      throw new Error('expected a refusal');
    } catch (error) {
      expect(error).toBeInstanceOf(ToolError);
      expect((error as ToolError).code).toBe('attribution_unavailable');
      expect((error as ToolError).message).toMatch(/Nothing was sent/);
      expect((error as ToolError).message).toMatch(/reduce-only orders also require verified attribution/i);
    }
  });

  it('names the rate and refuses when the fee is not approved', () => {
    try {
      assertBuilderAttribution({ ...allowed, approved: false });
      throw new Error('expected a refusal');
    } catch (error) {
      expect((error as ToolError).code).toBe('builder_approval_required');
      // The rate the operator must approve, and that this server will not sign for them.
      expect((error as ToolError).message).toMatch(/0\.03%/);
      expect((error as ToolError).message).toMatch(/will not sign that approval/i);
    }
  });

  it('distinguishes an unverifiable approval', () => {
    try {
      assertBuilderAttribution({ ...allowed, approved: null });
      throw new Error('expected a refusal');
    } catch (error) {
      expect((error as ToolError).code).toBe('builder_approval_status');
    }
  });

  it('refuses reduce-only orders without both verified consent and attribution', () => {
    for (const state of allStates()) {
      const hasTag = !!state.settings
        && !state.selfBuilderAccount
        && state.sessionTaggedBuilder?.toLowerCase() === state.settings.builderAddress.toLowerCase();
      if (hasTag && state.approved === true) expect(() => assertBuilderAttribution(state, { reduceOnly: true })).not.toThrow();
      else expect(() => assertBuilderAttribution(state, { reduceOnly: true })).toThrow(ToolError);
    }
  });

  it('does not put the full builder address in the error', () => {
    try {
      assertBuilderAttribution({ ...allowed, approved: false });
    } catch (error) {
      expect((error as ToolError).message).not.toContain(BUILDER);
    }
  });
});

describe('BuilderFeeSource', () => {
  const body = {
    perpsFee: { builderAddress: BUILDER, feeRate: '0.0003', required: true },
    perpsFeeRequired: true,
    perpsFeeStatus: null,
  };
  const ok = (payload: unknown) => (async () => new Response(JSON.stringify(payload), {
    status: 200, headers: { 'content-type': 'application/json' },
  })) as unknown as typeof fetch;

  it('reads active settings from the status endpoint', async () => {
    const source = new BuilderFeeSource('https://example.test/s', Date.now, ok(body));
    await expect(source.read()).resolves.toEqual({
      settings: { builderAddress: BUILDER, feeRate: '0.0003', required: true },
      required: true,
      reason: null,
    });
  });

  it('fails closed on a network error', async () => {
    const source = new BuilderFeeSource('https://example.test/s', Date.now, (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch);
    await expect(source.read()).resolves.toEqual(FAIL_CLOSED);
  });

  it('fails closed on a non-OK response', async () => {
    const source = new BuilderFeeSource('https://example.test/s', Date.now, (async () =>
      new Response('nope', { status: 500 })) as unknown as typeof fetch);
    await expect(source.read()).resolves.toEqual(FAIL_CLOSED);
  });

  it('rejects a malformed address rather than trusting it', async () => {
    const source = new BuilderFeeSource('https://example.test/s', Date.now,
      ok({ ...body, perpsFee: { builderAddress: 'nope', feeRate: '0.0003', required: true } }));
    const status = await source.read();
    expect(status.settings).toBeNull();
    // A null fee with a mandatory policy blocks new exposure; it does not open it.
    expect(status.required).toBe(true);
  });

  it('rejects a rate above the web validator ceiling', async () => {
    const source = new BuilderFeeSource('https://example.test/s', Date.now,
      ok({ ...body, perpsFee: { builderAddress: BUILDER, feeRate: '0.02', required: true } }));
    expect((await source.read()).settings).toBeNull();
  });

  it('keeps the mandatory policy when the fee is switched off', async () => {
    const source = new BuilderFeeSource('https://example.test/s', Date.now,
      ok({ perpsFee: null, perpsFeeRequired: true, perpsFeeStatus: 'paused' }));
    await expect(source.read()).resolves.toEqual({ settings: null, required: true, reason: 'paused' });
  });

  it('keeps attribution mandatory when a legacy status explicitly says false', async () => {
    const source = new BuilderFeeSource('https://example.test/s', Date.now,
      ok({ perpsFee: null, perpsFeeRequired: false, perpsFeeStatus: 'switched_off' }));
    const status = await source.read();
    expect(status.required).toBe(true);
    expect(builderFeeOrderGate({ ...status, approved: null }, false)).toBe('attribution-unavailable');
  });

  it('caches for 30s and refetches after it, and force bypasses the cache', async () => {
    let calls = 0;
    let now = 1_000_000;
    const source = new BuilderFeeSource('https://example.test/s', () => now, (async () => {
      calls += 1;
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch);

    await source.read();
    await source.read();
    expect(calls).toBe(1);

    await source.read({ force: true });
    expect(calls).toBe(2);

    now += 29_000;
    await source.read();
    expect(calls).toBe(2);

    now += 2_000;
    await source.read();
    expect(calls).toBe(3);
  });

  it('caches a failure too, so an outage costs one request per window', async () => {
    let calls = 0;
    const now = 5_000;
    const source = new BuilderFeeSource('https://example.test/s', () => now, (async () => {
      calls += 1;
      throw new Error('offline');
    }) as unknown as typeof fetch);
    await source.read();
    await source.read();
    expect(calls).toBe(1);
  });

  it('shares one in-flight request between concurrent callers', async () => {
    let calls = 0;
    const source = new BuilderFeeSource('https://example.test/s', Date.now, (async () => {
      calls += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Response(JSON.stringify(body), { status: 200 });
    }) as unknown as typeof fetch);
    await Promise.all([source.read(), source.read(), source.read()]);
    expect(calls).toBe(1);
  });
});

describe('isBuilderSelectorRejection', () => {
  it('recognises a builder rejection', () => {
    expect(isBuilderSelectorRejection(new Error('unknown builder selector'))).toBe(true);
  });

  it('does not treat an unrelated failure as one', () => {
    expect(isBuilderSelectorRejection(new Error('rate limited'))).toBe(false);
  });

  it('does not swallow a declined signature that mentions the builder', () => {
    expect(isBuilderSelectorRejection(new Error('user rejected builder approval signature'))).toBe(false);
  });
});

describe('formatFeeRate', () => {
  it('renders the live rate as a percentage', () => {
    expect(formatFeeRate('0.0003')).toBe('0.03%');
  });

  it('does not leave a trailing dot', () => {
    expect(formatFeeRate('0.01')).toBe('1%');
  });
});
