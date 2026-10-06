'use client';

import { useStore } from '@/lib/store';
import { SHORTCUT_GROUPS } from '@/lib/shortcuts';
import { Dialog } from '@/components/ui';

function Keys({ keys }: { keys: string[] }) {
  return (
    <span className="flex items-center gap-1 shrink-0">
      {keys.map((k, i) => (
        <span key={k} className="flex items-center gap-1">
          {i > 0 && <span className="text-text-ghost text-micro">or</span>}
          <kbd className="px-1.5 py-0.5 rounded-md bg-surface-2 border border-border text-label text-text-muted font-medium">
            {k}
          </kbd>
        </span>
      ))}
    </span>
  );
}

/**
 * Keyboard shortcuts reference, opened with `?`.
 *
 * Replaces a toast that listed the shortcuts in a single run-on string and then
 * dismissed itself after a few seconds — unreadable, and invisible to screen
 * readers since the toast container had no live region.
 */
export function ShortcutsOverlay() {
  const shortcutsOpen = useStore((s) => s.shortcutsOpen);
  const setShortcutsOpen = useStore((s) => s.setShortcutsOpen);

  if (!shortcutsOpen) return null;

  return (
    <Dialog open onClose={() => setShortcutsOpen(false)} title="Keyboard shortcuts">
      <div className="space-y-5">
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title}>
            <div className="flex items-baseline gap-2 mb-2">
              <h3 className="text-xs font-medium text-white">{group.title}</h3>
              {group.scope && (
                <span className="text-micro uppercase tracking-eyebrow text-text-dim">
                  {group.scope}
                </span>
              )}
            </div>
            <ul className="space-y-1.5">
              {group.shortcuts.map((s) => (
                <li
                  key={`${group.title}-${s.description}`}
                  className="flex items-start justify-between gap-4 text-sm"
                >
                  <span className="text-text-muted leading-snug">{s.description}</span>
                  <Keys keys={s.keys} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <p className="mt-5 pt-4 border-t border-border text-xs text-text-dim">
        Order-entry shortcuts are ignored while you are typing in a field, so you can
        still type a size without switching sides by accident.
      </p>
    </Dialog>
  );
}
