import type { ReactNode } from 'react';
import './ReviewPageLayout.css';

type ReviewPageLayoutProps = {
  children: ReactNode;
  aside: ReactNode;
};

export function ReviewPageLayout({ children, aside }: ReviewPageLayoutProps) {
  return (
    <div className="review-layout">
      <div className="review-layout__main">{children}</div>
      <div className="review-layout__aside">{aside}</div>
    </div>
  );
}