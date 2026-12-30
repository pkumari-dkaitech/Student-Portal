import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { PortalContextBanner } from '../components/PortalContextBanner';
import { ProofreadPanel } from '../components/ProofreadPanel';
import { ReviewPageLayout } from '../components/ReviewPageLayout';
import './Moderation.css';

const reports = [
  {
    priority: 'Urgent' as const,
    reason: 'Patient privacy (PHI)',
    room: 'Clinical Cases',
    reports: 4,
    timeLeft: '1h 40m',
    owner: 'Moderator 1',
  },
  {
    priority: 'High' as const,
    reason: 'Harassment',
    room: 'Student Lounge',
    reports: 3,
    timeLeft: '22h',
    owner: 'Unassigned',
  },
  {
    priority: 'Normal' as const,
    reason: 'Threat or blackmail',
    room: 'Direct message',
    reports: 1,
    timeLeft: '2 days',
    owner: 'Support 1',
  },
  {
    priority: 'Normal' as const,
    reason: 'Spam link',
    room: 'Research',
    reports: 2,
    timeLeft: '3 days',
    owner: 'Moderator 1',
  },
  {
    priority: 'High' as const,
    reason: 'Abusive language',
    room: 'Anatomy',
    reports: 1,
    timeLeft: '6 days',
    owner: 'Unassigned',
  },
];

const reportReasons = [
  'Abusive language',
  'Bullying or harassment',
  'Patient privacy',
  'Threatening behavior',
  'Spam or scams',
];

const priorityVariant = {
  Urgent: 'urgent',
  High: 'high',
  Normal: 'normal',
} as const;

export function Moderation() {
  return (
    <>
      <PageHeader
        title="Moderation"
        subtitle="Same report reasons as the student portal community moderation API."
      />
      <PortalContextBanner
        area="community"
        detail="Posts in Communities and Personal Chats can be hidden automatically until you complete review."
      />

      <div className="stats-row">
        <StatCard label="Open reports" value="9" />
        <StatCard label="Urgent" value="2" />
        <StatCard label="Appeals waiting" value="3" />
        <StatCard label="Average resolution" value="5h 10m" />
      </div>

      <ReviewPageLayout
        aside={
          <>
            <ProofreadPanel queueId="moderation-urgent" approveLabel="Confirm action" />
            <ProofreadPanel queueId="moderation-queue" compact approveLabel="Close case" />
          </>
        }
      >
        <Panel title="Report queue · most urgent first">
          <table className="data-table">
            <thead>
              <tr>
                <th>Priority</th>
                <th>Reason</th>
                <th>Room</th>
                <th>Reports</th>
                <th>Time left</th>
                <th>Owner</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((row) => (
                <tr key={`${row.reason}-${row.room}`}>
                  <td>
                    <Badge variant={priorityVariant[row.priority]}>{row.priority}</Badge>
                  </td>
                  <td>{row.reason}</td>
                  <td>{row.room}</td>
                  <td>{row.reports}</td>
                  <td>{row.timeLeft}</td>
                  <td>{row.owner}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Portal report reasons (reference)" className="panel-spaced">
          <ul className="reason-pills">
            {reportReasons.map((reason) => (
              <li key={reason}>
                <span className="reason-pills__item">{reason}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Selected report · Patient privacy (PHI)" className="moderation-detail panel-spaced">
          <p className="moderation-detail__context">
            Image in Clinical Cases appears to show a patient name label. The post is hidden until
            review.
          </p>
          <p className="moderation-detail__author">
            <strong>Author:</strong> Test Student C · 3 points so far
          </p>
          <div className="filter-field moderation-detail__reason">
            <label htmlFor="action-reason">Reason for action (required)</label>
            <textarea id="action-reason" className="text-area" rows={3} />
          </div>
          <div className="actions-row moderation-detail__actions">
            <Button>Remove post</Button>
            <Button variant="secondary">Warn student</Button>
            <Button variant="secondary">Suspend</Button>
            <Button variant="secondary">Dismiss</Button>
          </div>
        </Panel>
      </ReviewPageLayout>
    </>
  );
}