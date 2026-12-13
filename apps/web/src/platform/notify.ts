import { desktop } from './desktop.ts';

/** When to notify, as today: when Claude replies, only for scheduled runs, or never. */
export type NotifyChoice = 'all' | 'scheduled' | 'off';

export interface Notifier {
  /** The choice, which is Never while the browser blocks notifications. */
  choice(): NotifyChoice;
  /** Whether the browser blocks notifications for this page, so only its settings can allow them. */
  blocked(): boolean;
  /** Asks the browser's permission first if it needs to; Never if it's refused. Returns the choice. */
  choose(choice: NotifyChoice): Promise<NotifyChoice>;
  /** Shows one, unless the choice says not to. */
  show(
    note: { title: string; body: string; tag: string; scheduled: boolean },
    open: () => void,
  ): void;
}

// Today's key, so a choice made in the old app's page carries over.
const key = 'duet.notify';
const choices: readonly NotifyChoice[] = ['all', 'scheduled', 'off'];

function saved(): NotifyChoice {
  try {
    return choices.find((choice) => choice === localStorage.getItem(key)) ?? 'off';
  } catch {
    return 'off';
  }
}

/**
 * The browser's notifications, off until you turn them on, as today. None in the desktop app, which
 * shows macOS's itself with the window closed too (apps/desktop/src/notify.ts), nor in a browser
 * without them.
 */
export function findNotifier(): Notifier | null {
  if (desktop() || typeof Notification === 'undefined') return null;
  const blocked = () => Notification.permission === 'denied';
  const choice = () => (blocked() ? 'off' : saved());
  return {
    choice,
    blocked,
    async choose(wanted) {
      let next = wanted;
      if (next !== 'off' && Notification.permission !== 'granted')
        if ((await Notification.requestPermission()) !== 'granted') next = 'off';
      try {
        localStorage.setItem(key, next);
      } catch {
        // Kept for this page only: private browsing can refuse storage.
      }
      return next;
    },
    show({ title, body, tag, scheduled }, open) {
      const now = choice();
      if (now === 'off' || (now === 'scheduled' && !scheduled)) return;
      if (Notification.permission !== 'granted') return;
      let shown: Notification;
      try {
        shown = new Notification(title, { body, tag });
      } catch {
        // Chrome on Android makes them only through a service worker, which this page hasn't.
        return;
      }
      shown.onclick = () => {
        window.focus();
        open();
        shown.close();
      };
    },
  };
}
