import type { PortalAreaId } from './studentPortalMap';

export type UpdateKind =
  | 'registration'
  | 'moderation'
  | 'content'
  | 'ai'
  | 'community'
  | 'announcement'
  | 'system';

export type PlatformUpdate = {
  id: string;
  at: string;
  kind: UpdateKind;
  portalArea: PortalAreaId;
  headline: string;
  detail: string;
  adminRoute: string;
  status: 'needs_review' | 'in_progress' | 'completed' | 'info';
};

/** Centralized activity — sample data; replace with API polling / websocket. */
export const platformUpdates: PlatformUpdate[] = [
  {
    id: 'u1',
    at: 'Dec 23, 11:42',
    kind: 'moderation',
    portalArea: 'community',
    headline: 'Post hidden · Patient privacy (PHI)',
    detail: 'Clinical Cases room — image with name label. Awaiting Moderator 1.',
    adminRoute: '/moderation',
    status: 'needs_review',
  },
  {
    id: 'u2',
    at: 'Dec 23, 10:15',
    kind: 'registration',
    portalArea: 'settings',
    headline: 'Student verified',
    detail: 'Test Student B — Sample College, Pune · Intern year.',
    adminRoute: '/students',
    status: 'completed',
  },
  {
    id: 'u3',
    at: 'Dec 23, 09:50',
    kind: 'ai',
    portalArea: 'research',
    headline: 'Flagged answer · citation missing',
    detail: 'Medical Research query on ACE inhibitors — student thumbs down.',
    adminRoute: '/ai-monitoring',
    status: 'needs_review',
  },
  {
    id: 'u4',
    at: 'Dec 22, 16:08',
    kind: 'content',
    portalArea: 'cases',
    headline: 'Case published',
    detail: 'Sudden limb weakness — Neurology · Pre-clinical.',
    adminRoute: '/content',
    status: 'completed',
  },
  {
    id: 'u5',
    at: 'Dec 22, 14:22',
    kind: 'announcement',
    portalArea: 'dashboard',
    headline: 'Scheduled announcement',
    detail: 'Scheduled maintenance on Sunday — sends to all verified students.',
    adminRoute: '/announcements',
    status: 'in_progress',
  },
  {
    id: 'u6',
    at: 'Dec 22, 11:03',
    kind: 'community',
    portalArea: 'community',
    headline: 'Join request · Pharmacology cohort',
    detail: '4 pending approvals for faculty-managed room.',
    adminRoute: '/communities',
    status: 'needs_review',
  },
  {
    id: 'u7',
    at: 'Dec 22, 08:30',
    kind: 'ai',
    portalArea: 'analyser',
    headline: 'Document Analyser failures',
    detail: '22 failed uploads today — check API keys and size limits.',
    adminRoute: '/ai-monitoring',
    status: 'needs_review',
  },
  {
    id: 'u8',
    at: 'Dec 21, 18:45',
    kind: 'content',
    portalArea: 'anatomy',
    headline: 'Anatomy error report',
    detail: 'Left ventricle labels — student report #4412.',
    adminRoute: '/content',
    status: 'in_progress',
  },
  {
    id: 'u9',
    at: 'Dec 21, 15:00',
    kind: 'system',
    portalArea: 'dashboard',
    headline: 'Portal health check OK',
    detail: 'student_api: local · accounts: postgres · upstream healthy.',
    adminRoute: '/',
    status: 'info',
  },
  {
    id: 'u10',
    at: 'Dec 21, 12:10',
    kind: 'moderation',
    portalArea: 'messages',
    headline: 'Appeal submitted',
    detail: 'Test Student C — 3 violation points · mute in Anatomy room.',
    adminRoute: '/moderation',
    status: 'needs_review',
  },
];

export const updateKindLabels: Record<UpdateKind, string> = {
  registration: 'Students',
  moderation: 'Moderation',
  content: 'Content',
  ai: 'AI',
  community: 'Communities',
  announcement: 'Announcements',
  system: 'System',
};