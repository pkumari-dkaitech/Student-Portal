import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { PortalContextBanner } from '../components/PortalContextBanner';
import { ProofreadPanel } from '../components/ProofreadPanel';
import { ReviewPageLayout } from '../components/ReviewPageLayout';

const usage = [
  {
    feature: 'Voice Assistant',
    portalPath: '/student/voice-assistant',
    requests: '1,120',
    cost: '₹820',
    limit: '50 requests',
    atLimit: 'Warn',
    status: 'Healthy' as const,
  },
  {
    feature: 'Document Analyser',
    portalPath: '/student/analyser',
    requests: '640',
    cost: '₹610',
    limit: '20 uploads',
    atLimit: 'Block',
    status: '22 failures' as const,
  },
  {
    feature: 'Medical Research',
    portalPath: '/student/research',
    requests: '410',
    cost: '₹290',
    limit: '30 searches',
    atLimit: 'Warn',
    status: 'Healthy' as const,
  },
  {
    feature: 'Clinical Cases',
    portalPath: '/student/cases',
    requests: '180',
    cost: '₹140',
    limit: '10 cases',
    atLimit: 'Block',
    status: 'Healthy' as const,
  },
];

const flagged = [
  {
    feature: 'Medical Research',
    why: 'Citation could not be retrieved',
    rating: 'Thumbs down',
  },
  {
    feature: 'Voice Assistant',
    why: 'Asked for a diagnosis',
    rating: '—',
  },
  {
    feature: 'Anatomy Tutor',
    why: 'Reported as incorrect',
    rating: 'Thumbs down',
  },
];

export function AiMonitoring() {
  return (
    <>
      <PageHeader
        title="AI Monitoring"
        subtitle="Voice Assistant, Document Analyser, Medical Research, and case AI — aligned to portal routes."
      />
      <PortalContextBanner
        area="assistant"
        detail="Review flagged answers and daily failures before re-enabling limits or feature switches."
      />

      <div className="stats-row">
        <StatCard label="Cost today" value="₹1,860" />
        <StatCard label="Cost this month" value="₹38,400" />
        <StatCard label="Failed requests" value="43" />
        <StatCard label="Flagged answers" value="7" />
      </div>

      <ReviewPageLayout
        aside={
          <>
            <ProofreadPanel queueId="ai-flagged" approveLabel="Clear flag" />
            <ProofreadPanel queueId="ai-failures" compact approveLabel="Acknowledge failures" />
          </>
        }
      >
        <Panel title="Usage and limits by feature">
          <table className="data-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Portal path</th>
                <th>Requests today</th>
                <th>Cost today</th>
                <th>Daily limit</th>
                <th>At limit</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {usage.map((row) => (
                <tr key={row.feature}>
                  <td>{row.feature}</td>
                  <td>
                    <code className="path-code">{row.portalPath}</code>
                  </td>
                  <td>{row.requests}</td>
                  <td>{row.cost}</td>
                  <td>{row.limit}</td>
                  <td>{row.atLimit}</td>
                  <td>
                    <Badge variant={row.status === 'Healthy' ? 'success' : 'warning'}>
                      {row.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Flagged answers to review" className="panel-spaced">
          <table className="data-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th>Why flagged</th>
                <th>Student rating</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {flagged.map((row) => (
                <tr key={`${row.feature}-${row.why}`}>
                  <td>{row.feature}</td>
                  <td>{row.why}</td>
                  <td>{row.rating}</td>
                  <td>
                    <Button className="btn--sm">Review</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </ReviewPageLayout>
    </>
  );
}