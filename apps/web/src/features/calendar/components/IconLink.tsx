import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import type { CalendarSearch } from '../useCalendar.ts';

/** A link to another view of the calendar that shows as an icon, such as the next week. */
export function IconLink({
  search,
  label,
  children,
}: {
  search: CalendarSearch;
  label: string;
  children: ReactNode;
}) {
  return (
    <Link
      to="/c"
      search={search}
      aria-label={label}
      className="inline-flex size-8 items-center justify-center rounded-md text-body outline-none hover:bg-sunk hover:text-strong focus-visible:ring-3 focus-visible:ring-focus"
    >
      {children}
    </Link>
  );
}
