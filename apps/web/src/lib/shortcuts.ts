/**
 * Single source of truth for keyboard shortcuts.
 *
 * The handler in use-trade-hotkeys.ts, the overlay, and the Settings listing all
 * read from here. Previously the only documentation was a toast string that
 * auto-dismissed and was never checked against the handler, so the two could
 * drift silently.
 */

export interface Shortcut {
  /** Keys as the user should read them. Multiple = alternatives. */
  keys: string[];
  description: string;
}

export interface ShortcutGroup {
  title: string;
  /** Where the shortcut applies, shown as a hint under the group title. */
  scope?: string;
  shortcuts: Shortcut[];
}

export const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: 'Global',
    shortcuts: [
      { keys: ['⌘ K', 'Ctrl K'], description: 'Open the market search' },
      { keys: ['?'], description: 'Show this shortcuts list' },
      { keys: ['Esc'], description: 'Close the open dialog or menu' },
    ],
  },
  {
    title: 'Order entry',
    scope: 'Terminal',
    shortcuts: [
      { keys: ['B'], description: 'Switch to buy / long' },
      { keys: ['S'], description: 'Switch to sell / short' },
      { keys: ['M'], description: 'Market order' },
      { keys: ['L'], description: 'Limit order' },
      { keys: ['1', '2', '3', '4'], description: 'Set size to 25 / 50 / 75 / 100% of available margin' },
      { keys: ['Enter'], description: 'Submit the order (when no button or link is focused)' },
      { keys: ['⌘ Enter', 'Ctrl Enter'], description: 'Submit while typing in a field, or confirm the dialog' },
      { keys: ['Esc'], description: 'Cancel the confirmation' },
    ],
  },
  {
    title: 'Panels',
    scope: 'Terminal',
    shortcuts: [
      { keys: ['O'], description: 'Show open orders' },
      { keys: ['P'], description: 'Show positions' },
      { keys: ['F'], description: 'Show fills' },
    ],
  },
];

/** Flat list, for a compact inline hint. */
export const ALL_SHORTCUTS: Shortcut[] = SHORTCUT_GROUPS.flatMap((g) => g.shortcuts);
