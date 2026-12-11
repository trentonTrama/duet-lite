import { clsx, type ClassValue } from 'clsx';

// clsx alone, not shadcn's tailwind-merge: that doesn't know the design system's theme, and would
// read a size such as `text-2xs` as a color and drop `text-muted` beside it.
export const cn = (...inputs: ClassValue[]) => clsx(inputs);
