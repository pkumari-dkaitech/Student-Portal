import { PageHeader } from '../components/PageHeader';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import './Settings.css';

const admins = [
  { name: 'Super Admin', role: 'Super Admin', twoStep: true },
  { name: 'Moderator 1', role: 'Moderator', twoStep: true },
  { name: 'Editor 1', role: 'Content Editor', twoStep: false },
  { name: 'Support 1', role: 'Support', twoStep: true },
];

const violations = [
  { level: 'Mild', points: 1, action: 'Warning or rewrite' },
  { level: 'Moderate', points: 3, action: 'Post removed' },
  { level: 'Serious', points: 5, action: 'Temporary mute' },
  { level: 'Severe', points: 10, action: 'Suspension and review' },
];

const features = [
  { id: 'voice', label: 'AI Voice Assistant', checked: true },
  { id: 'doc', label: 'Document Analyser', checked: true },
  { id: 'research', label: 'Medical Research', checked: true },
  { id: 'chats', label: 'Personal Chats', checked: true },
  { id: 'groups', label: 'Student-created study groups', checked: false },
];

export function Settings() {
  return (
    <>
      <PageHeader title="Settings" />

      <div className="settings-grid">
        <Panel title="Admin team">
          <table className="data-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Two-step login</th>
              </tr>
            </thead>
            <tbody>
              {admins.map((row) => (
                <tr key={row.name}>
                  <td>{row.name}</td>
                  <td>{row.role}</td>
                  <td>
                    <Badge variant={row.twoStep ? 'success' : 'warning'}>
                      {row.twoStep ? 'On' : 'Off'}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Feature switches">
          <ul className="checkbox-list">
            {features.map((f) => (
              <li key={f.id}>
                <label className="checkbox-list__label">
                  <input type="checkbox" defaultChecked={f.checked} />
                  <span>{f.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Violation points">
          <table className="data-table">
            <thead>
              <tr>
                <th>Level</th>
                <th>Points</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {violations.map((row) => (
                <tr key={row.level}>
                  <td>{row.level}</td>
                  <td>{row.points}</td>
                  <td>{row.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>

        <Panel title="Sign-up and data">
          <div className="settings-form">
            <div className="filter-field">
              <label htmlFor="verification">Student verification</label>
              <select id="verification" className="select-input" defaultValue="id">
                <option value="id">College ID and admin approval</option>
              </select>
            </div>
            <div className="filter-field">
              <label htmlFor="delete-docs">Delete uploaded documents after</label>
              <select id="delete-docs" className="select-input" defaultValue="12">
                <option value="12">12 months</option>
              </select>
            </div>
            <div className="filter-field">
              <label htmlFor="grievance">Grievance officer email</label>
              <input
                id="grievance"
                type="email"
                className="text-input"
                defaultValue="grievance@example.com"
              />
            </div>
          </div>
        </Panel>
      </div>

      <div className="actions-row settings-actions">
        <Button>Save changes</Button>
        <Button variant="secondary">Cancel</Button>
      </div>
    </>
  );
}