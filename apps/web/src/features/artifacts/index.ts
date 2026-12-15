// What other features and pages may use: a TODO, meeting or conversation drops `Artifacts` in.
export { Artifacts } from './Artifacts.tsx';
export { Links } from './links/Links.tsx';
export { Approvals } from './approvals/Approvals.tsx';
/** For a conversation's thread (#160): each approval where it was asked, and the list of them. */
export { ThreadApproval } from './approvals/ThreadApproval.tsx';
export { useApprovals } from './approvals/useApprovals.ts';
/** For a conversation's thread (#160): the documents each reply's run wrote, as chips. */
export { ArtifactChips, useWrittenByRun, type Written } from './chips/ArtifactChips.tsx';
/** For the action plan and a meeting's action items: a TODO's documents, as chips. */
export { TaskDocumentChips } from './chips/TaskDocumentChips.tsx';
