import { PageHeader } from '../components/PageHeader';
import { StatCard } from '../components/StatCard';
import { Panel } from '../components/Panel';
import './Analytics.css';

const features = [
  { name: 'Voice Assistant', pct: 66 },
  { name: 'Document Analyser', pct: 57 },
  { name: 'Clinical Cases', pct: 48 },
  { name: '3D Anatomy', pct: 42 },
  { name: 'Study decks', pct: 39 },
  { name: 'Medical Research', pct: 31 },
];

const specialties = [
  { name: 'Cardiology', pct: 34 },
  { name: 'Neurology', pct: 47 },
  { name: 'Respiratory', pct: 52 },
  { name: 'Renal', pct: 44 },
  { name: 'Digestive', pct: 38 },
];

const colleges = [
  {
    college: 'Sample College, Delhi',
    students: '640',
    active: '72%',
    cases: '41%',
    quiz: '68%',
  },
  {
    college: 'Sample College, Pune',
    students: '510',
    active: '69%',
    cases: '39%',
    quiz: '65%',
  },
  {
    college: 'Sample College, Jaipur',
    students: '452',
    active: '66%',
    cases: '37%',
    quiz: '62%',
  },
];

function HorizontalBars({ items }: { items: { name: string; pct: number }[] }) {
  return (
    <ul className="h-bars">
      {items.map((item) => (
        <li key={item.name} className="h-bars__row">
          <span className="h-bars__label">{item.name}</span>
          <div className="h-bars__bar-wrap">
            <div className="h-bars__track">
              <div className="h-bars__fill" style={{ width: `${item.pct}%` }} />
            </div>
          </div>
          <span className="h-bars__pct">{item.pct}%</span>
        </li>
      ))}
    </ul>
  );
}

export function Analytics() {
  return (
    <>
      <PageHeader title="Analytics" />

      <div className="filter-row analytics-period">
        <div className="filter-field">
          <label htmlFor="period">Period</label>
          <select id="period" className="select-input" defaultValue="30">
            <option value="30">Last 30 days</option>
          </select>
        </div>
      </div>

      <div className="stats-row">
        <StatCard label="Monthly active students" value="1,602" />
        <StatCard label="Average session" value="18 min" />
        <StatCard label="Return after 7 days" value="54%" />
        <StatCard label="Cases completed" value="41%" />
      </div>

      <div className="analytics-charts">
        <Panel title="Share of active students using each feature">
          <HorizontalBars items={features} />
        </Panel>
        <Panel title="Cases completed by specialty">
          <HorizontalBars items={specialties} />
        </Panel>
      </div>

      <Panel title="By college" className="panel-spaced">
        <table className="data-table">
          <thead>
            <tr>
              <th>College</th>
              <th>Students</th>
              <th>Active (%)</th>
              <th>Cases completed (%)</th>
              <th>Quiz average (%)</th>
            </tr>
          </thead>
          <tbody>
            {colleges.map((row) => (
              <tr key={row.college}>
                <td>{row.college}</td>
                <td>{row.students}</td>
                <td>{row.active}</td>
                <td>{row.cases}</td>
                <td>{row.quiz}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Panel>
    </>
  );
}