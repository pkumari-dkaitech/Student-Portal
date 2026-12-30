import { PageHeader } from '../components/PageHeader';
import { Panel } from '../components/Panel';
import { Button } from '../components/Button';

const entries = [
  {
    time: 'Dec 23, 11:42',
    admin: 'Moderator 1',
    role: 'Moderator',
    action: 'Removed post',
    target: 'Clinical Cases',
    reason: 'Patient identifier visible',
  },
  {
    time: 'Dec 23, 10:15',
    admin: 'Support 1',
    role: 'Support',
    action: 'Verified student',
    target: 'Test Student B',
    reason: 'College ID checked',
  },
  {
    time: 'Dec 22, 16:08',
    admin: 'Super Admin',
    role: 'Super Admin',
    action: 'Changed AI limit',
    target: 'Document Analyser',
    reason: 'Cost control',
  },
  {
    time: 'Dec 22, 14:22',
    admin: 'Moderator 1',
    role: 'Moderator',
    action: 'Suspended student',
    target: 'Test Student C',
    reason: 'Repeated harassment',
  },
  {
    time: 'Dec 21, 09:30',
    admin: 'Editor 1',
    role: 'Content Editor',
    action: 'Published case',
    target: 'Sudden limb weakness',
    reason: 'Faculty approved',
  },
  {
    time: 'Dec 20, 18:45',
    admin: 'Support 1',
    role: 'Support',
    action: 'Viewed reported chat',
    target: 'Report 118',
    reason: 'Threat report',
  },
  {
    time: 'Dec 19, 11:00',
    admin: 'Super Admin',
    role: 'Super Admin',
    action: 'Added admin',
    target: 'Support 1',
    reason: 'New team member',
  },
];

export function AuditLog() {
  return (
    <>
      <PageHeader title="Audit Log" />

      <div className="filter-row audit-filters">
        <div className="filter-field">
          <label htmlFor="admin-filter">Admin</label>
          <select id="admin-filter" className="select-input" defaultValue="">
            <option>All admins</option>
          </select>
        </div>
        <div className="filter-field">
          <label htmlFor="action-filter">Action type</label>
          <select id="action-filter" className="select-input" defaultValue="">
            <option>All actions</option>
          </select>
        </div>
        <div className="filter-field">
          <label htmlFor="date-filter">Date</label>
          <select id="date-filter" className="select-input" defaultValue="7">
            <option value="7">Last 7 days</option>
          </select>
        </div>
        <div className="filter-field audit-filters__export">
          <label className="audit-filters__spacer" aria-hidden>
            &nbsp;
          </label>
          <Button>Export CSV</Button>
        </div>
      </div>

      <Panel title="Activity (read only)">
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Admin</th>
                <th>Role</th>
                <th>Action</th>
                <th>Target</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((row) => (
                <tr key={`${row.time}-${row.action}`}>
                  <td>{row.time}</td>
                  <td>{row.admin}</td>
                  <td>{row.role}</td>
                  <td>{row.action}</td>
                  <td>{row.target}</td>
                  <td>{row.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}