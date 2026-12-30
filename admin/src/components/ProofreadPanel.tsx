import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getQueueById, type ApprovalQueue } from '../data/studentPortalMap';
import { Button } from './Button';
import { Badge } from './Badge';
import './ProofreadPanel.css';

type ProofreadPanelProps = {
  queueId: string;
  compact?: boolean;
  approveLabel?: string;
};

export function ProofreadPanel({ queueId, compact = false, approveLabel = 'Approve' }: ProofreadPanelProps) {
  const queue = getQueueById(queueId);
  if (!queue) return null;

  return (
    <ProofreadPanelInner
      queue={queue}
      compact={compact}
      approveLabel={approveLabel}
    />
  );
}

function ProofreadPanelInner({
  queue,
  compact,
  approveLabel,
}: {
  queue: ApprovalQueue;
  compact: boolean;
  approveLabel: string;
}) {
  const [checked, setChecked] = useState<Record<number, boolean>>({});

  const allChecked = useMemo(
    () => queue.proofread.length > 0 && queue.proofread.every((_, i) => checked[i]),
    [queue.proofread, checked],
  );

  const toggle = (index: number) => {
    setChecked((prev) => ({ ...prev, [index]: !prev[index] }));
  };

  return (
    <aside className={`proofread-panel${compact ? ' proofread-panel--compact' : ''}`}>
      <div className="proofread-panel__head">
        <h3 className="proofread-panel__title">{queue.title}</h3>
        <Badge variant="warning">{queue.pending} pending</Badge>
      </div>
      {!compact && <p className="proofread-panel__summary">{queue.summary}</p>}
      <p className="proofread-panel__label">Proofread before approve</p>
      <ul className="proofread-panel__list">
        {queue.proofread.map((item, index) => (
          <li key={item}>
            <label className="proofread-panel__check">
              <input
                type="checkbox"
                checked={Boolean(checked[index])}
                onChange={() => toggle(index)}
              />
              <span>{item}</span>
            </label>
          </li>
        ))}
      </ul>
      <div className="proofread-panel__actions">
        <Button type="button" disabled={!allChecked} title={allChecked ? undefined : 'Complete the checklist first'}>
          {approveLabel}
        </Button>
        <Link to={queue.adminRoute} className="proofread-panel__secondary">
          View queue
        </Link>
      </div>
    </aside>
  );
}