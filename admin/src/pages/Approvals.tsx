import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader } from '../components/PageHeader';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import { ProofreadPanel } from '../components/ProofreadPanel';
import { PortalContextBanner } from '../components/PortalContextBanner';
import {
  approvalQueues,
  portalAreaLabels,
  totalPendingApprovals,
  urgentApprovalCount,
  type ApprovalQueue,
} from '../data/studentPortalMap';
import { StatCard } from '../components/StatCard';
import './Approvals.css';

const urgencyVariant = {
  urgent: 'urgent',
  high: 'high',
  normal: 'normal',
} as const;

export function Approvals() {
  const [selectedId, setSelectedId] = useState(approvalQueues[0]?.id ?? '');

  const sorted = useMemo(
    () =>
      [...approvalQueues].sort((a, b) => {
        const order = { urgent: 0, high: 1, normal: 2 };
        return order[a.urgency] - order[b.urgency] || b.pending - a.pending;
      }),
    [],
  );

  const selected = sorted.find((q) => q.id === selectedId) ?? sorted[0];

  return (
    <>
      <PageHeader
        title="Approvals"
        subtitle="Work through each queue with the same proofread steps shown on the student portal."
      />
      <PortalContextBanner
        area="dashboard"
        detail="Every item below corresponds to student activity in the live portal — verify there before you approve here."
      />

      <div className="stats-row">
        <StatCard label="Total pending" value={String(totalPendingApprovals())} />
        <StatCard label="Urgent" value={String(urgentApprovalCount())} />
        <StatCard label="Queues" value={String(approvalQueues.length)} />
        <StatCard label="Portal areas covered" value={String(new Set(approvalQueues.map((q) => q.portalArea)).size)} />
      </div>

      <div className="approvals-workspace">
        <Panel title="Queues" className="approvals-queue-panel">
          <ul className="approvals-queue-list">
            {sorted.map((queue) => (
              <QueueListItem
                key={queue.id}
                queue={queue}
                active={selected?.id === queue.id}
                onSelect={() => setSelectedId(queue.id)}
              />
            ))}
          </ul>
        </Panel>

        <div className="approvals-detail">
          {selected ? (
            <>
              <Panel title={selected.title}>
                <div className="approvals-detail__meta">
                  <Badge variant={urgencyVariant[selected.urgency]}>{selected.urgency}</Badge>
                  <span className="approvals-detail__portal">
                    {portalAreaLabels[selected.portalArea]} · {selected.portalLabel}
                  </span>
                  <Link to={selected.adminRoute} className="approvals-detail__route">
                    Go to {selected.adminRoute === '/' ? 'dashboard' : selected.adminRoute.slice(1)} →
                  </Link>
                </div>
                <p className="approvals-detail__summary">{selected.summary}</p>
              </Panel>
              <ProofreadPanel queueId={selected.id} approveLabel="Mark queue reviewed" />
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

function QueueListItem({
  queue,
  active,
  onSelect,
}: {
  queue: ApprovalQueue;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        className={`approvals-queue-item${active ? ' approvals-queue-item--active' : ''}`}
        onClick={onSelect}
      >
        <span className="approvals-queue-item__title">{queue.title}</span>
        <span className="approvals-queue-item__badges">
          <Badge variant={urgencyVariant[queue.urgency]}>{queue.urgency}</Badge>
          <Badge variant="warning">{queue.pending}</Badge>
        </span>
      </button>
    </li>
  );
}