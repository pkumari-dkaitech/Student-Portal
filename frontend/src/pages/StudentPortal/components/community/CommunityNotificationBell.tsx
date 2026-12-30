import { Bell } from "lucide-react";
import { Link } from "react-router-dom";
import { STUDENT_PATHS } from "../../routes";

const badgeClass =
  "absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--sp-action)] px-1 text-[10px] font-bold leading-none text-[var(--sp-action-ink)]";

type Props = {
  count: number;
  variant: "header" | "toolbar";
  onClick?: () => void;
};

export function CommunityNotificationBell({ count, variant, onClick }: Props) {
  const label =
    count > 0
      ? `${count} community notification${count === 1 ? "" : "s"}`
      : "Community notifications";

  const shell =
    variant === "header"
      ? "relative inline-flex shrink-0 items-center justify-center rounded-full bg-white/10 p-2 text-[var(--sp-navy-ink)] transition-colors hover:bg-white/20"
      : "relative inline-flex shrink-0 items-center justify-center rounded-full border border-[var(--sp-line)] bg-[var(--sp-bg)] p-2 text-[var(--sp-ink)] transition-colors hover:bg-[var(--sp-action-soft)]";

  const icon = (
    <>
      <Bell size={variant === "header" ? 15 : 16} aria-hidden="true" />
      {count > 0 && (
        <span className={badgeClass} aria-hidden="true">
          {count > 99 ? "99+" : count}
        </span>
      )}
    </>
  );

  if (onClick) {
    return (
      <button type="button" className={shell} aria-label={label} title={label} onClick={onClick}>
        {icon}
      </button>
    );
  }

  const to = `${STUDENT_PATHS.community}/general?view=notifications`;
  return (
    <Link to={to} className={shell} aria-label={label} title={label}>
      {icon}
    </Link>
  );
}