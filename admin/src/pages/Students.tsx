import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { PortalContextBanner } from '../components/PortalContextBanner';
import { ProofreadPanel } from '../components/ProofreadPanel';
import { ReviewPageLayout } from '../components/ReviewPageLayout';

const students = [
  {
    name: 'Test Student A',
    email: 'student.a@sample.edu',
    college: 'Sample College, Delhi',
    year: '2nd year',
    status: 'Pending' as const,
    points: 0,
    action: 'Verify',
    registered: 'Dec 23, 2026',
  },
  {
    name: 'Test Student B',
    email: 'student.b@sample.edu',
    college: 'Sample College, Pune',
    year: 'Intern',
    status: 'Verified' as const,
    points: 0,
    action: 'View',
    registered: 'Dec 10, 2026',
  },
  {
    name: 'Test Student C',
    email: 'student.c@sample.edu',
    college: 'Sample College, Jaipur',
    year: '4th year',
    status: 'Suspended' as const,
    points: 11,
    action: 'Review',
    registered: 'Nov 2, 2026',
  },
  {
    name: 'Test Student D',
    email: 'student.d@sample.edu',
    college: 'Sample College, Delhi',
    year: '1st year',
    status: 'Verified' as const,
    points: 3,
    action: 'View',
    registered: 'Dec 1, 2026',
  },
  {
    name: 'QA Account 1',
    email: 'qa@internal.dkai',
    college: 'Internal',
    year: '—',
    status: 'Test account' as const,
    points: 0,
    action: 'View',
    registered: 'Oct 1, 2026',
  },
];

const statusVariant = {
  Pending: 'warning',
  Verified: 'success',
  Suspended: 'danger',
  'Test account': 'info',
} as const;

const pendingStudent = students.find((s) => s.status === 'Pending');

export function Students() {
  return (
    <>
      <PageHeader
        title="Students"
        subtitle="Matches /register fields: full name, email, institution, course year, and interests."
      />
      <PortalContextBanner
        area="settings"
        detail="New accounts land here after sign-up. Students cannot access communities until verified."
      />

      <div className="stats-row">
        <StatCard label="Registered" value="2,310" />
        <StatCard label="Verified" value="2,261" />
        <StatCard label="Pending" value="37" />
        <StatCard label="Suspended" value="12" />
      </div>

      <ReviewPageLayout
        aside={<ProofreadPanel queueId="student-verification" approveLabel="Verify student" />}
      >
        {pendingStudent ? (
          <section className="detail-card">
            <h2 className="detail-card__title">Selected · {pendingStudent.name}</h2>
            <dl>
              <dt>Email</dt>
              <dd>{pendingStudent.email}</dd>
              <dt>Institution</dt>
              <dd>{pendingStudent.college}</dd>
              <dt>Course year</dt>
              <dd>{pendingStudent.year}</dd>
              <dt>Registered</dt>
              <dd>{pendingStudent.registered}</dd>
              <dt>College ID</dt>
              <dd>
                <Button variant="secondary" className="btn--sm">
                  View upload
                </Button>
              </dd>
            </dl>
          </section>
        ) : null}

        <div className="filter-row">
          <div className="filter-field">
            <label htmlFor="college">College</label>
            <select id="college" className="select-input" defaultValue="">
              <option>All colleges</option>
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="course">Course</label>
            <select id="course" className="select-input" defaultValue="mbbs">
              <option value="mbbs">MBBS</option>
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="year">Year</label>
            <select id="year" className="select-input" defaultValue="">
              <option>All years</option>
            </select>
          </div>
          <div className="filter-field">
            <label htmlFor="status">Status</label>
            <select id="status" className="select-input" defaultValue="pending">
              <option value="pending">Pending</option>
              <option>All statuses</option>
            </select>
          </div>
        </div>

        <Panel>
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>College</th>
                <th>Year</th>
                <th>Status</th>
                <th>Violation points</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {students.map((row) => (
                <tr key={row.name}>
                  <td>{row.name}</td>
                  <td>{row.college}</td>
                  <td>{row.year}</td>
                  <td>
                    <Badge variant={statusVariant[row.status]}>{row.status}</Badge>
                  </td>
                  <td>{row.points}</td>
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