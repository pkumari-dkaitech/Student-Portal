import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { PortalContextBanner } from '../components/PortalContextBanner';
import { ProofreadPanel } from '../components/ProofreadPanel';
import { ReviewPageLayout } from '../components/ReviewPageLayout';

const items = [
  {
    title: 'Chest pain in the emergency room',
    type: 'Clinical case',
    specialty: 'Cardiology',
    level: 'Clerkship',
    status: 'In review' as const,
    action: 'Review',
  },
  {
    title: 'Sudden limb weakness',
    type: 'Clinical case',
    specialty: 'Neurology',
    level: 'Pre-clinical',
    status: 'Published' as const,
    action: 'Edit',
  },
  {
    title: 'The human heart',
    type: 'Flashcards',
    specialty: 'Anatomy',
    level: '1st year',
    status: 'Published' as const,
    action: 'Edit',
  },
  {
    title: 'Cardiac cycle vignettes',
    type: 'Quiz',
    specialty: 'Physiology',
    level: '1st year',
    status: 'Draft' as const,
    action: 'Edit',
  },
  {
    title: 'Left ventricle labels',
    type: 'Anatomy model',
    specialty: 'Cardiovascular',
    level: 'All',
    status: 'Error reported' as const,
    action: 'Fix',
  },
];

const statusVariant = {
  Published: 'success',
  'In review': 'warning',
  Draft: 'purple',
  'Error reported': 'danger',
} as const;

export function Content() {
  return (
    <>
      <PageHeader
        title="Content"
        subtitle="Clinical Cases, Study decks, Anatomy models, and Research companion outputs."
      />
      <PortalContextBanner
        area="cases"
        detail="Students practice cases and report anatomy label errors from the portal — faculty review happens here."
      />

      <div className="stats-row">
        <StatCard label="Published cases" value="64" />
        <StatCard label="Awaiting faculty review" value="5" />
        <StatCard label="Official decks" value="120" />
        <StatCard label="Error reports" value="8" />
      </div>

      <ReviewPageLayout
        aside={
          <>
            <ProofreadPanel queueId="content-cases" approveLabel="Publish case" />
            <ProofreadPanel queueId="content-errors" compact approveLabel="Mark fixed" />
            <ProofreadPanel queueId="research-reports" compact approveLabel="Approve report" />
          </>
        }
      >
        <div className="actions-row">
          <Button>New case</Button>
          <Button variant="secondary">New deck</Button>
        </div>

        <Panel title="Content library">
          <table className="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Type</th>
                <th>Specialty</th>
                <th>Level</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => (
                <tr key={row.title}>
                  <td>{row.title}</td>
                  <td>{row.type}</td>
                  <td>{row.specialty}</td>
                  <td>{row.level}</td>
                  <td>
                    <Badge variant={statusVariant[row.status]}>{row.status}</Badge>
                  </td>
                  <td>
                    <Button className="btn--sm">{row.action}</Button>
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