import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import {
  approvalQueues,
  portalAreaLabels,
  totalPendingApprovals,
  urgentApprovalCount,
  type ApprovalQueue,
} from '../data/studentPortalMap';
import {
  platformUpdates,
  updateKindLabels,
  type PlatformUpdate,
  type UpdateKind,
} from '../data/platformUpdates';

const urgencyVariant = {
  urgent: 'urgent',
  high: 'high',
  normal: 'normal',
} as const;

const statusVariant = {
  needs_review: 'warning',
  in_progress: 'info',
  completed: 'success',
  info: 'neutral',
} as const;

const statusLabel = {
  needs_review: 'Needs review',
  in_progress: 'In progress',
  completed: 'Done',
  info: 'Info',
} as const;

function ApprovalRow({ queue }: { queue: ApprovalQueue }) {
  const [open, setOpen] = useState(false);

  return (
    <li className="approval-row">
      <div className="approval-row__head">
        <button
          type="button"
          className="approval-row__toggle"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={`proofread-${queue.id}`}
          id={`queue-${queue.id}`}
        >
          <span className="approval-row__chevron" data-open={open} aria-hidden>
            ▶
          </span>
          <span className="approval-row__title">{queue.title}</span>
        </button>
        <div className="approval-row__meta">
          <Badge variant={urgencyVariant[queue.urgency]}>{queue.urgency}</Badge>
          <Badge variant="warning">{queue.pending}</Badge>
          <Link to={queue.adminRoute} className="approval-row__review">
            Review
          </Link>
        </div>
      </div>
      <p className="approval-row__portal">
        Student portal · {portalAreaLabels[queue.portalArea]}
        <span className="approval-row__portal-sub"> ({queue.portalLabel})</span>
      </p>
      {open ? (
        <div className="approval-proofread" id={`proofread-${queue.id}`} role="region" aria-labelledby={`queue-${queue.id}`}>
          <p className="approval-proofread__lead">{queue.summary}</p>
          <p className="approval-proofread__label">Proofread before approve</p>
          <ul>
            {queue.proofread.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <Link to={queue.adminRoute} className="approval-proofread__link">
            Open {queue.adminRoute === '/' ? 'dashboard section' : queue.adminRoute.slice(1)}
          </Link>
        </div>
      ) : null}
    </li>
  );
}

export function Dashboard() {
  const [filter, setFilter] = useState<UpdateKind | 'all'>('all');

  const sortedQueues = useMemo(
    () =>
      [...approvalQueues].sort((a, b) => {
        const order = { urgent: 0, high: 1, normal: 2 };
        return order[a.urgency] - order[b.urgency] || b.pending - a.pending;
      }),
    [],
  );

  const filteredUpdates = useMemo(() => {
    if (filter === 'all') return platformUpdates;
    return platformUpdates.filter((u) => u.kind === filter);
  }, [filter]);

  const needsReviewCount = platformUpdates.filter((u) => u.status === 'needs_review').length;

  return (
    <>
      <PageHeader title="Dashboard" />
      <p className="dashboard-intro">
        Centralized view of everything flowing from the{' '}
        <a
          href="https://dkai-student-portal.onrender.com/student"
          target="_blank"
          rel="noreferrer"
          className="dashboard-intro__link"
        >
          DKAI Student Portal
        </a>
        . Expand each queue for the proofread checklist before you approve, publish, or dismiss.
      </p>

      <div className="stats-row">
        <StatCard label="Items awaiting review" value={String(totalPendingApprovals())} />
        <StatCard label="Urgent queue items" value={String(urgentApprovalCount())} />
        <StatCard label="Updates needing review" value={String(needsReviewCount)} />
        <StatCard label="Monthly active students" value="1,602" />
      </div>

      <div className="dashboard-grid dashboard-grid--wide">
        <Panel title="Approval queues · mapped to student portal">
          <ul className="approval-list">
            {sortedQueues.map((queue) => (
              <ApprovalRow key={queue.id} queue={queue} />
            ))}
          </ul>
        </Panel>

        <Panel title="Portal areas → admin">
          <ul className="portal-map">
            {(
              Object.entries(portalAreaLabels) as Array<[keyof typeof portalAreaLabels, string]>
            ).map(([id, label]) => {
              const queues = approvalQueues.filter((q) => q.portalArea === id);
              const pending = queues.reduce((s, q) => s + q.pending, 0);
              const route = queues[0]?.adminRoute ?? '/';
              return (
                <li key={id}>
                  <Link to={route} className="portal-map__item">
                    <span>{label}</span>
                    {pending > 0 ? <Badge variant="warning">{pending}</Badge> : null}
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="portal-map__note">
            Feature switches (voice, analyser, research, chats) live under Settings and mirror
            student-facing toggles.
          </p>
        </Panel>
      </div>

      <div className="dashboard-grid">
        <Panel title="Platform health">
          <div className="health-list">
            <input
              type="range"
              value={72}
              max={100}
              readOnly
              className="bar-chart"
              aria-label="Active students"
            />
            <p className="health-list__caption">72% of verified students active this week</p>
            <div className="health-rows">
              <div className="health-row">
                <span>Voice Assistant</span>
                <Badge variant="success">Healthy</Badge>
              </div>
              <div className="health-row">
                <span>Document Analyser</span>
                <Badge variant="warning">22 failures</Badge>
              </div>
              <div className="health-row">
                <span>Communities</span>
                <Badge variant="success">7 open rooms</Badge>
              </div>
            </div>
          </div>
        </Panel>

        <Panel title="Quick actions">
          <ul className="link-list">
            <li>
              <Link to="/approvals" className="link-list__item">
                <span>Open approvals workspace</span>
                <Badge variant="warning">{totalPendingApprovals()}</Badge>
              </Link>
            </li>
            <li>
              <Link to="/students" className="link-list__item">
                <span>Verify pending students</span>
                <Badge variant="warning">37</Badge>
              </Link>
            </li>
            <li>
              <Link to="/moderation" className="link-list__item">
                <span>Review urgent reports</span>
                <Badge variant="urgent">2</Badge>
              </Link>
            </li>
            <li>
              <Link to="/content" className="link-list__item">
                <span>Cases awaiting faculty review</span>
                <Badge variant="warning">5</Badge>
              </Link>
            </li>
            <li>
              <Link to="/ai-monitoring" className="link-list__item">
                <span>Flagged AI answers</span>
                <Badge variant="warning">7</Badge>
              </Link>
            </li>
          </ul>
        </Panel>
      </div>

      <Panel title="All updates" className="dashboard-activity">
        <div className="updates-toolbar">
          <span className="updates-toolbar__label">Filter</span>
          <UpdateFilters filter={filter} onFilter={setFilter} />
        </div>
        <table className="data-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Area</th>
              <th>Update</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filteredUpdates.map((row: PlatformUpdate) => (
              <tr key={row.id}>
                <td>{row.at}</td>
                <td>
                  <span className="updates-area">
                    {updateKindLabels[row.kind]}
                    <span className="updates-area__sub">
                      {portalAreaLabels[row.portalArea]}
                    </span>
                  </span>
                </td>
                <td>
                  <strong>{row.headline}</strong>
                  <p className="updates-detail">{row.detail}</p>
                </td>
                <td>
                  <Badge variant={statusVariant[row.status]}>{statusLabel[row.status]}</Badge>
                </td>
                <td>
                  <Link to={row.adminRoute} className="table-link">
                    Open
                  </Link>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </>
  );
}

function UpdateFilters({
  filter,
  onFilter,
}: {
  filter: UpdateKind | 'all';
  onFilter: (f: UpdateKind | 'all') => void;
}) {
  const kinds: Array<UpdateKind | 'all'> = [
    'all',
    'registration',
    'moderation',
    'content',
    'ai',
    'community',
    'announcement',
    'system',
  ];

  return (
    <div className="updates-filters">
      {kinds.map((k) => (
        <button
          key={k}
          type="button"
          className={`updates-filter${filter === k ? ' updates-filter--active' : ''}`}
          onClick={() => onFilter(k)}
        >
          {k === 'all' ? 'All' : updateKindLabels[k]}
        </button>
      ))}
    </div>
  );
}