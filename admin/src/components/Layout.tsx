import { NavLink, Outlet } from 'react-router-dom';
import { totalPendingApprovals } from '../data/studentPortalMap';
import './Layout.css';

const pendingTotal = totalPendingApprovals();

type NavItem = {
  to: string;
  label: string;
  end?: boolean;
  badge?: number;
};

const navItems: NavItem[] = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/approvals', label: 'Approvals', badge: pendingTotal },
  { to: '/students', label: 'Students' },
  { to: '/communities', label: 'Communities' },
  { to: '/moderation', label: 'Moderation' },
  { to: '/content', label: 'Content' },
  { to: '/ai-monitoring', label: 'AI Monitoring' },
  { to: '/announcements', label: 'Announcements' },
  { to: '/analytics', label: 'Analytics' },
  { to: '/audit-log', label: 'Audit Log' },
  { to: '/settings', label: 'Settings' },
];

export function Layout() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar__brand">DKAI Student Admin</div>
        <nav className="sidebar__nav">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `sidebar__link${isActive ? ' sidebar__link--active' : ''}`
              }
            >
              <span>{item.label}</span>
              {item.badge ? (
                <span className="sidebar__badge">{item.badge > 99 ? '99+' : item.badge}</span>
              ) : null}
            </NavLink>
          ))}
        </nav>
      </aside>
      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
}