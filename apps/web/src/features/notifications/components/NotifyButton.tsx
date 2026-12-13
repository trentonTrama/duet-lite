import { Bell, BellOff } from 'lucide-react';
import { useState } from 'react';
import { IconButton, Tooltip, useToast } from '../../../components/ui/index.ts';
import { findNotifier, type NotifyChoice } from '../../../platform/index.ts';

// Today's words, and its order: each click moves to the next.
const words: Record<NotifyChoice, string> = {
  all: 'Notify: all replies',
  scheduled: 'Notify: scheduled only',
  off: 'Notify: off',
};
const next: Record<NotifyChoice, NotifyChoice> = { all: 'scheduled', scheduled: 'off', off: 'all' };

/**
 * Today's header button for the browser's notifications. Not in the desktop app, whose menu-bar
 * menu has "Notify me", nor in a browser without notifications.
 */
export function NotifyButton() {
  const toast = useToast();
  // Found once: whether the page can notify doesn't change while it's open.
  const [notifier] = useState(findNotifier);
  const [chosen, setChoice] = useState(() => notifier?.choice() ?? 'off');
  if (!notifier) return null;
  // Blocked in the browser's settings since, nothing shows, whatever was chosen.
  const blocked = notifier.blocked();
  const choice = blocked ? 'off' : chosen;
  const tip = blocked
    ? 'Notifications are blocked for this site in your browser settings'
    : `${words[choice]}. Click to change`;
  return (
    <Tooltip content={tip}>
      <IconButton
        label={words[choice]}
        size="sm"
        onClick={() => {
          void notifier.choose(next[choice]).then((now) => {
            setChoice(now);
            toast(words[now]);
          });
        }}
      >
        {choice === 'off' ? <BellOff /> : <Bell />}
      </IconButton>
    </Tooltip>
  );
}
