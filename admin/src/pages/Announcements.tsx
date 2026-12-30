import { PageHeader } from '../components/PageHeader';
import { Panel } from '../components/Panel';
import { Badge } from '../components/Badge';
import { Button } from '../components/Button';
import { PortalContextBanner } from '../components/PortalContextBanner';
import { ProofreadPanel } from '../components/ProofreadPanel';
import { ReviewPageLayout } from '../components/ReviewPageLayout';
import './Announcements.css';

const recent = [
  {
    title: 'Scheduled maintenance on Sunday',
    audience: 'All students',
    date: 'Dec 26',
    seen: '—',
    status: 'Scheduled' as const,
  },
  {
    title: 'New anatomy models added',
    audience: '2nd year',
    date: 'Dec 18',
    seen: '68%',
    status: 'Sent' as const,
  },
  {
    title: 'Community guidelines updated',
    audience: 'All students',
    date: 'Dec 10',
    seen: '74%',
    status: 'Sent' as const,
  },
  {
    title: 'Cardiology quiz week',
    audience: '3rd year',
    date: 'Dec 2',
    seen: '61%',
    status: 'Sent' as const,
  },
];

export function Announcements() {
  return (
    <>
      <PageHeader
        title="Announcements"
        subtitle="Banner and notifications on the student dashboard and communities."
      />
      <PortalContextBanner
        area="dashboard"
        detail="Students see scheduled banners on login and in the community pin flow."
      />

      <ReviewPageLayout aside={<ProofreadPanel queueId="announcements-draft" approveLabel="Publish" />}>
        <Panel title="New announcement" className="announce-form-panel">
          <div className="announce-form">
            <div className="filter-field">
              <label htmlFor="ann-title">Title</label>
              <input
                id="ann-title"
                className="text-input"
                defaultValue="Scheduled maintenance on Sunday"
              />
            </div>
            <div className="filter-field">
              <label htmlFor="ann-message">Message</label>
              <textarea
                id="ann-message"
                className="text-area"
                rows={3}
                defaultValue="The portal will be unavailable from 2:00 to 3:00 AM IST."
              />
            </div>
            <div className="announce-form-row">
              <div className="filter-field">
                <label htmlFor="ann-audience">Audience</label>
                <select id="ann-audience" className="select-input" defaultValue="all">
                  <option value="all">All verified students</option>
                </select>
              </div>
              <div className="filter-field">
                <label htmlFor="ann-show">Show as</label>
                <select id="ann-show" className="select-input" defaultValue="both">
                  <option value="both">Banner and notification</option>
                </select>
              </div>
              <div className="filter-field">
                <label htmlFor="ann-send">Send</label>
                <select id="ann-send" className="select-input" defaultValue="schedule">
                  <option value="schedule">Schedule for later</option>
                </select>
              </div>
            </div>
            <div className="actions-row">
              <Button>Schedule</Button>
              <Button variant="secondary">Save draft</Button>
              <Button variant="secondary">Preview</Button>
            </div>
          </div>
        </Panel>

        <Panel title="Recent announcements" className="panel-spaced">
          <table className="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Audience</th>
                <th>Date</th>
                <th>Seen by</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((row) => (
                <tr key={row.title}>
                  <td>{row.title}</td>
                  <td>{row.audience}</td>
                  <td>{row.date}</td>
                  <td>{row.seen}</td>
                  <td>
                    <Badge variant={row.status === 'Scheduled' ? 'warning' : 'success'}>
                      {row.status}
                    </Badge>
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