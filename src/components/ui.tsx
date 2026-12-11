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
        {icon ? <Icon name={icon} size={17} className="ico" /> : null}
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
    <div className="empty">
      <Icon name={icon} size={26} className="ico" />
      <b>{title}</b>
      {text ? <span>{text}</span> : null}
      {action ? <div style={{ marginTop: 14 }}>{action}</div> : null}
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
    <div className={`notice${tone ? " " + tone : ""}`}>
      <Icon name={icon} size={16} className="ico" />
      <div>{children}</div>
    </div>
  );
}
