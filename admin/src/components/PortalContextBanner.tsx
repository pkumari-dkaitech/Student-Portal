import type { PortalAreaId } from '../data/studentPortalMap';
import { portalAreaLabels, studentPortalUrl } from '../data/studentPortalMap';
import './PortalContextBanner.css';

type PortalContextBannerProps = {
  area: PortalAreaId;
  detail?: string;
};

export function PortalContextBanner({ area, detail }: PortalContextBannerProps) {
  const url = studentPortalUrl(area);
  const label = portalAreaLabels[area];

  return (
    <div className="portal-banner">
      <div className="portal-banner__copy">
        <span className="portal-banner__eyebrow">Student portal surface</span>
        <p className="portal-banner__title">{label}</p>
        {detail ? <p className="portal-banner__detail">{detail}</p> : null}
      </div>
      <a href={url} target="_blank" rel="noreferrer" className="portal-banner__link">
        Open in portal
      </a>
    </div>
  );
}