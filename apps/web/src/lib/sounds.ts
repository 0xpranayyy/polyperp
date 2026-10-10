'use client';

import { loadSettings } from '@/lib/settings-store';
import { useStore } from '@/lib/store';

/**
 * Short UI sounds synthesised with Web Audio (no audio files). Honour the
 * Settings → Alerts "Sounds" toggle. Browsers only allow audio after a user
 * gesture; before that, play() is a silent no-op.
 */
let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(c: AudioContext, freq: number, start: number, dur: number, gain = 0.06, type: OscillatorType = 'sine') {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, c.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, c.currentTime + start + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + start + dur);
  o.connect(g).connect(c.destination);
  o.start(c.currentTime + start);
  o.stop(c.currentTime + start + dur + 0.02);
}

export type SoundKind = 'fill' | 'alert' | 'warning';

export function playSound(kind: SoundKind) {
  try {
    if (!loadSettings(useStore.getState().token).notifications.sounds) return;
  } catch { /* settings unavailable: stay quiet */ return; }
  const c = audio();
  if (!c) return;
  if (kind === 'fill') { tone(c, 880, 0, 0.12); tone(c, 1320, 0.09, 0.16); }
  else if (kind === 'alert') { tone(c, 660, 0, 0.14); tone(c, 990, 0.12, 0.14); tone(c, 1320, 0.24, 0.2); }
  else { tone(c, 220, 0, 0.28, 0.08, 'triangle'); tone(c, 196, 0.26, 0.32, 0.08, 'triangle'); }
}

/** Unlock audio on the first user gesture so later sounds can play. */
export function primeAudioOnGesture() {
  if (typeof window === 'undefined') return;
  const unlock = () => { audio(); window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
}
