import { createRoute, type AnyRoute } from '@tanstack/react-router';
import { Page } from '../../app/Page.tsx';
import { CalendarPage } from './components/CalendarPage.tsx';
import { calendarSearch } from './useCalendar.ts';

/**
 * The calendar's pages, at today's addresses: `#/c` and `#/c/7`. Both keep the week or filter
 * in the address, so the sidebar's list stays where it was while a meeting is open.
 */
export const calendarRoutes = <Parent extends AnyRoute>(parent: Parent) =>
  [
    createRoute({
      getParentRoute: () => parent,
      path: '/c',
      validateSearch: calendarSearch,
      component: CalendarPage,
    }),
    createRoute({
      getParentRoute: () => parent,
      path: '/c/$meetingId',
      validateSearch: calendarSearch,
      component: () => <Page title="Meeting" />,
    }),
  ] as const;
