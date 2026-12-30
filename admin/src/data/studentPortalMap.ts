/**
 * Maps DKAI Student Portal surfaces to admin review routes and proofread steps.
 * Keep in sync with Student-portal/frontend/src/pages/StudentPortal/routes.ts & StudentNav.tsx
 */

export type PortalAreaId =
  | 'dashboard'
  | 'assistant'
  | 'community'
  | 'messages'
  | 'analyser'
  | 'cases'
  | 'research'
  | 'study'
  | 'anatomy'
  | 'documents'
  | 'settings';

export type AdminRoute =
  | '/'
  | '/students'
  | '/communities'
  | '/moderation'
  | '/content'
  | '/ai-monitoring'
  | '/announcements'
  | '/analytics'
  | '/audit-log'
  | '/settings';

export type ApprovalQueue = {
  id: string;
  title: string;
  portalArea: PortalAreaId;
  portalLabel: string;
  adminRoute: AdminRoute;
  pending: number;
  urgency: 'urgent' | 'high' | 'normal';
  summary: string;
  /** Checklist items admins should verify before approve / publish / dismiss */
  proofread: string[];
};

/** Student portal paths (reference only — admin UI does not host the portal). */
export const STUDENT_PORTAL_PATHS: Record<PortalAreaId, string> = {
  dashboard: '/student',
  assistant: '/student/voice-assistant',
  community: '/student/community',
  messages: '/student/messages',
  analyser: '/student/analyser',
  cases: '/student/cases',
  research: '/student/research',
  study: '/student/study',
  anatomy: '/student/anatomy',
  documents: '/student/documents',
  settings: '/student/settings',
};

export const approvalQueues: ApprovalQueue[] = [
  {
    id: 'student-verification',
    title: 'New student registrations',
    portalArea: 'settings',
    portalLabel: 'Settings · Sign-up',
    adminRoute: '/students',
    pending: 37,
    urgency: 'high',
    summary: 'Accounts created at /register with college and year details.',
    proofread: [
      'College / institution name matches allowed list or pattern',
      'Course year is plausible for MBBS pathway',
      'Email domain or college ID document (if uploaded) is consistent',
      'No duplicate account for same person or email',
      'Not a faculty or test account mis-tagged as student',
    ],
  },
  {
    id: 'moderation-urgent',
    title: 'Urgent community & chat reports',
    portalArea: 'community',
    portalLabel: 'Communities · Personal Chats',
    adminRoute: '/moderation',
    pending: 2,
    urgency: 'urgent',
    summary: 'PHI, threats, harassment — post hidden until review.',
    proofread: [
      'Report reason matches message / attachment (see moderation detail)',
      'Patient privacy: redact or remove identifiable media',
      'Author violation history and active points considered',
      'Action reason documented before remove / suspend / dismiss',
      'Appeal window noted if student was suspended',
    ],
  },
  {
    id: 'moderation-queue',
    title: 'Open moderation cases',
    portalArea: 'messages',
    portalLabel: 'Personal Chats',
    adminRoute: '/moderation',
    pending: 7,
    urgency: 'normal',
    summary: 'Includes DMs and specialty rooms (spam, abuse, uncomfortable).',
    proofread: [
      'SLA: urgent cases within 2h, high within 24h',
      'Auto-moderation rewrite offered — confirm if student retried safely',
      'Block / mute preferences respected where applicable',
      'Escalate severe cases (≥10 points) to Super Admin',
    ],
  },
  {
    id: 'community-join',
    title: 'Private room join requests',
    portalArea: 'community',
    portalLabel: 'Communities',
    adminRoute: '/communities',
    pending: 14,
    urgency: 'normal',
    summary: 'Cohort and faculty-managed rooms requiring approval.',
    proofread: [
      'Requester is verified student (not pending or suspended)',
      'Room policy: specialty vs slow-mode vs faculty-only',
      'No prior ban from this channel',
    ],
  },
  {
    id: 'content-cases',
    title: 'Clinical cases · faculty review',
    portalArea: 'cases',
    portalLabel: 'Clinical Cases',
    adminRoute: '/content',
    pending: 5,
    urgency: 'high',
    summary: 'Simulated cases before publish to the case library.',
    proofread: [
      'No real patient identifiers in vignette or debrief',
      'Medical accuracy and level (pre-clinical vs clerkship) appropriate',
      'Learning objectives and red flags align with specialty',
      'AI-generated sections flagged for faculty sign-off',
    ],
  },
  {
    id: 'content-errors',
    title: 'Anatomy & content error reports',
    portalArea: 'anatomy',
    portalLabel: 'Anatomy · Study',
    adminRoute: '/content',
    pending: 8,
    urgency: 'normal',
    summary: 'Student-reported mislabels, quiz errors, deck issues.',
    proofread: [
      'Reproduce in 3D viewer or study deck',
      'Confirm fix with content editor before republish',
      'Notify reporter if contact allowed',
    ],
  },
  {
    id: 'ai-flagged',
    title: 'Flagged AI answers',
    portalArea: 'assistant',
    portalLabel: 'Voice · Research · Analyser',
    adminRoute: '/ai-monitoring',
    pending: 7,
    urgency: 'high',
    summary: 'Thumbs-down, citation failures, diagnosis-style prompts.',
    proofread: [
      'Voice Assistant: refused diagnosis / prescribing appropriately',
      'Medical Research: OpenAlex / evidence links retrieved or marked unavailable',
      'Document Analyser: no PHI extracted into model logs',
      'Daily limits and cost spike — abuse vs legitimate use',
      'Update prompt or disable feature switch if systemic failure',
    ],
  },
  {
    id: 'ai-failures',
    title: 'Failed AI requests (today)',
    portalArea: 'analyser',
    portalLabel: 'AI Document Analyser',
    adminRoute: '/ai-monitoring',
    pending: 22,
    urgency: 'normal',
    summary: 'Upload parsing, image Q&A, or upstream key errors.',
    proofread: [
      'OPENAI_API_KEY / platform keys healthy on student portal host',
      'File type and size within policy',
      'Retry succeeded — close or leave for engineering',
    ],
  },
  {
    id: 'research-reports',
    title: 'Research companion reports',
    portalArea: 'research',
    portalLabel: 'AI Medical Research',
    adminRoute: '/content',
    pending: 3,
    urgency: 'normal',
    summary: 'Scheduled specialty briefs awaiting admin approve.',
    proofread: [
      'Citations present and educational disclaimer intact',
      'No treatment directives for real patients',
      'Cadence and voice opt-in match student plan',
    ],
  },
  {
    id: 'announcements-draft',
    title: 'Announcements · ready to publish',
    portalArea: 'dashboard',
    portalLabel: 'Dashboard broadcasts',
    adminRoute: '/announcements',
    pending: 1,
    urgency: 'normal',
    summary: 'Maintenance, exam dates, policy updates.',
    proofread: [
      'Tone appropriate for all verified students',
      'Dates/timezone (IST) and links tested',
      'Super Admin second approval if policy requires',
    ],
  },
];

export const portalAreaLabels: Record<PortalAreaId, string> = {
  dashboard: 'Dashboard',
  assistant: 'AI Voice Assistant',
  community: 'Communities',
  messages: 'Personal Chats',
  analyser: 'AI Document Analyser',
  cases: 'Clinical Cases',
  research: 'AI Medical Research',
  study: 'Study',
  anatomy: 'Anatomy',
  documents: 'Documents',
  settings: 'Settings',
};

export function totalPendingApprovals(): number {
  return approvalQueues.reduce((sum, q) => sum + q.pending, 0);
}

export function urgentApprovalCount(): number {
  return approvalQueues.filter((q) => q.urgency === 'urgent').reduce((sum, q) => sum + q.pending, 0);
}

const PORTAL_ORIGIN = 'https://dkai-student-portal.onrender.com';

export function studentPortalUrl(area: PortalAreaId): string {
  return `${PORTAL_ORIGIN}${STUDENT_PORTAL_PATHS[area]}`;
}

export function getQueueById(id: string): ApprovalQueue | undefined {
  return approvalQueues.find((q) => q.id === id);
}

export function getQueuesForAdminRoute(route: AdminRoute): ApprovalQueue[] {
  return approvalQueues.filter((q) => q.adminRoute === route);
}