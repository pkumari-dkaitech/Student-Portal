import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Panel } from '../components/Panel';
import { Button } from '../components/Button';
import { PortalContextBanner } from '../components/PortalContextBanner';
import { ProofreadPanel } from '../components/ProofreadPanel';
import { ReviewPageLayout } from '../components/ReviewPageLayout';

const rooms = [
  {
    name: 'Student Lounge',
    type: 'General',
    members: '2,261',
    messagesToday: 184,
    whoCanPost: 'All verified',
  },
  {
    name: 'Anatomy',
    type: 'Specialty',
    members: '1,104',
    messagesToday: 62,
    whoCanPost: 'All verified',
  },
  {
    name: 'Pathology',
    type: 'Specialty',
    members: '872',
    messagesToday: 41,
    whoCanPost: 'All verified',
  },
  {
    name: 'Pharmacology',
    type: 'Specialty',
    members: '790',
    messagesToday: 35,
    whoCanPost: 'All verified',
  },
  {
    name: 'Clinical Cases',
    type: 'Specialty',
    members: '933',
    messagesToday: 28,
    whoCanPost: 'Slow mode',
  },
];

const joinRequests = [
  {
    student: 'Test Student A',
    room: 'Pharmacology cohort',
    year: '3rd year',
    requested: 'Dec 23, 09:12',
  },
  {
    student: 'Test Student D',
    room: 'Pharmacology cohort',
    year: '1st year',
    requested: 'Dec 22, 18:40',
  },
  {
    student: 'Test Student C',
    room: 'Faculty cardiology room',
    year: '4th year',
    requested: 'Dec 22, 11:05',
  },
];

export function Communities() {
  return (
    <>
      <PageHeader
        title="Communities"
        subtitle="Rooms, study groups, and join requests from /student/community."
      />
      <PortalContextBanner
        area="community"
        detail="General lounge is open; faculty and cohort rooms require approval before students can post."
      />

      <div className="stats-row">
        <StatCard label="Open rooms" value="7" />
        <StatCard label="Study groups" value="46" />
        <StatCard label="Join requests" value="14" />
        <StatCard label="Locked rooms" value="2" />
      </div>

      <ReviewPageLayout aside={<ProofreadPanel queueId="community-join" approveLabel="Approve join" />}>
        <Panel title="Join requests · pending">
          <table className="data-table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Room</th>
                <th>Year</th>
                <th>Requested</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {joinRequests.map((row) => (
                <tr key={`${row.student}-${row.room}`}>
                  <td>{row.student}</td>
                  <td>{row.room}</td>
                  <td>{row.year}</td>
                  <td>{row.requested}</td>
                  <td>
                    <div className="table-actions">
                      <Button className="btn--sm">Approve</Button>
                      <Button variant="secondary" className="btn--sm">
                        Reject
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <div className="actions-row panel-spaced">
          <Button>New room</Button>
          <Button variant="secondary">Pin announcement</Button>
        </div>

        <Panel title="Rooms">
          <table className="data-table">
            <thead>
              <tr>
                <th>Room</th>
                <th>Type</th>
                <th>Members</th>
                <th>Messages today</th>
                <th>Who can post</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {rooms.map((room) => (
                <tr key={room.name}>
                  <td>{room.name}</td>
                  <td>{room.type}</td>
                  <td>{room.members}</td>
                  <td>{room.messagesToday}</td>
                  <td>{room.whoCanPost}</td>
                  <td>
                    <div className="table-actions">
                      <Button className="btn--sm">Edit</Button>
                      <Button variant="secondary" className="btn--sm">
                        Archive
                      </Button>
                    </div>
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