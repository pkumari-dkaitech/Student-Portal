import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { Approvals } from './pages/Approvals';
import { Students } from './pages/Students';
import { Communities } from './pages/Communities';
import { Moderation } from './pages/Moderation';
import { Content } from './pages/Content';
import { AiMonitoring } from './pages/AiMonitoring';
import { Announcements } from './pages/Announcements';
import { Analytics } from './pages/Analytics';
import { AuditLog } from './pages/AuditLog';
import { Settings } from './pages/Settings';
import './pages/Dashboard.css';
import './pages/Approvals.css';
import './components/ProofreadPanel.css';
import './components/PortalContextBanner.css';
import './components/ReviewPageLayout.css';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="students" element={<Students />} />
          <Route path="communities" element={<Communities />} />
          <Route path="moderation" element={<Moderation />} />
          <Route path="content" element={<Content />} />
          <Route path="ai-monitoring" element={<AiMonitoring />} />
          <Route path="announcements" element={<Announcements />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="audit-log" element={<AuditLog />} />
          <Route path="settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;