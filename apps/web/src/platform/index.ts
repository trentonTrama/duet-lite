// Everything that differs between the desktop app and a browser goes through here (#14): the rest
// of the app never asks which it's in.
export { findDictation } from './dictation.ts';
export { findNotifier, type NotifyChoice } from './notify.ts';
export { showUnread } from './unread.ts';
