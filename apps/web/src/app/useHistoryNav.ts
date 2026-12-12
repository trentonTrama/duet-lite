import { useRouter } from '@tanstack/react-router';
import { useEffect, useState } from 'react';

// The browser won't tell a page whether there's anywhere to go forward, so, as today, the furthest
// entry this tab has reached is kept, and a new page cuts off what was ahead of it.
const furthest = 'duet.navMax';

const position = (index: number) => ({
  back: index > 0,
  forward: index < Number(sessionStorage.getItem(furthest) ?? 0),
});

/** Whether Back and Forward have somewhere to go, for the header's buttons. */
export function useHistoryNav() {
  const { history } = useRouter();
  const [can, setCan] = useState(() => position(history.location.state.__TSR_index));
  useEffect(
    () =>
      history.subscribe(({ action }) => {
        if (action.type === 'PUSH')
          sessionStorage.setItem(furthest, String(history.location.state.__TSR_index));
        setCan(position(history.location.state.__TSR_index));
      }),
    [history],
  );
  return can;
}
