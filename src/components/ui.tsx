import { dict, type Locale } from "@/lib/i18n";
import { Icon, type IconName } from "./icon";

export function PageHead({
  title,
  subtitle,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {children ? <div className="head-actions">{children}</div> : null}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone,
  icon,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "warn" | "ok";
  icon?: IconName;
}) {
  return (
    <div className={`card stat-card${tone ? " " + tone : ""}`}>
      <div className="top">
        <span>{label}</span>
        {icon ? <Icon name={icon} size={18} className="ico" /> : null}
      </div>
      <div className="value">{value}</div>
      {hint ? <div className="hint">{hint}</div> : null}
    </div>
  );
}

export function Empty({
  title,
  text,
  icon = "box",
  action,
}: {
  title: string;
  text?: string;
  icon?: IconName;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty" role="status">
      <Icon name={icon} size={28} className="ico" />
      <b>{title}</b>
      {text ? <p>{text}</p> : null}
      {action ? <div style={{ marginTop: 14 }}>{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title,
  text,
  action,
  locale = "ru",
}: {
  title?: string;
  text?: string;
  action?: React.ReactNode;
  locale?: Locale;
}) {
  return (
    <div className="state-block error" role="alert">
      <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
        <Icon name="alert" size={20} />
        <div>
          <b style={{ display: "block", marginBottom: 4 }}>{title ?? dict[locale].common.loadError}</b>
          {text ? <div style={{ fontSize: 14 }}>{text}</div> : null}
          {action ? <div style={{ marginTop: 12 }}>{action}</div> : null}
        </div>
      </div>
    </div>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "success" | "warn" | "danger" | "info" | "neutral";
  children: React.ReactNode;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

export function StatusBadge({
  tone,
  label,
  icon,
}: {
  tone: "success" | "warn" | "danger" | "info" | "neutral";
  label: string;
  icon?: IconName;
}) {
  const fallback: Record<"success" | "warn" | "danger" | "info" | "neutral", IconName> = {
    success: "check",
    warn: "alert",
    danger: "x",
    info: "clock",
    neutral: "tag",
  };
  const name = icon ?? fallback[tone];
  return (
    <span className={`badge ${tone}`}>
      <Icon name={name} size={13} />
      <span>{label}</span>
    </span>
  );
}

export function Notice({
  children,
  tone,
  icon = "alert",
}: {
  children: React.ReactNode;
  tone?: "warn";
  icon?: IconName;
}) {
  return (
    <div className={`notice${tone ? " " + tone : ""}`} role={tone === "warn" ? "note" : undefined}>
      <Icon name={icon} size={18} className="ico" />
      <div>{children}</div>
    </div>
  );
}
