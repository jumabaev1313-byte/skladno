import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { me } from "@/lib/session";
import { getLocale } from "@/lib/locale";
import { getClientIp } from "@/lib/request-ip";
import { getActivatablePlanLink } from "@/lib/plan-links";
import { planLabel } from "@/lib/billing";
import { fmtDate, fmtMoney } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { LanguageSwitch } from "@/components/language-switch";
import { ActivateButton } from "@/components/activate-button";

export const dynamic = "force-dynamic";

export default async function ActivatePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: SP;
}) {
  const { code } = await params;
  const u = await me();
  if (!u) {
    redirect(`/login?next=${encodeURIComponent(`/activate/${encodeURIComponent(code)}`)}`);
  }

  const locale = await getLocale();
  const d = dict[locale].activate;
  const sp = await searchParams;
  const ip = await getClientIp();
  const hasFlashError = Boolean(
    (typeof sp.e === "string" && sp.e) || (typeof sp.dup === "string" && sp.dup),
  );

  async function shell(children: React.ReactNode) {
    return (
      <div className="auth-wrap">
        <div className="auth-card">
          <div className="auth-brand">
            <span className="brand-mark" aria-hidden="true"><Icon name="box" size={26} /></span>
            <div>
              <h1>складно</h1>
            </div>
            <LanguageSwitch locale={locale} />
          </div>
          <div className="card card-pad">
            <h2 style={{ fontSize: 24, letterSpacing: "-.01em", marginBottom: 6 }}>{d.title}</h2>
            <Flash sp={Promise.resolve(sp)} locale={locale} />
            {children}
          </div>
        </div>
      </div>
    );
  }

  // Роль проверяется до поиска ссылки: сообщение не зависит от существования кода.
  if (u.role !== "owner") {
    return shell(
      <>
        <div className="flash err" role="alert" style={{ marginTop: 8 }}><span>{d.notOwner}</span></div>
        <p style={{ marginTop: 16 }}><Link href="/dashboard">{d.backToTariff}</Link></p>
      </>,
    );
  }

  const link = await getActivatablePlanLink(code, { userId: u.id, ip, companyId: u.companyId });
  if (!link) {
    return shell(
      <>
        {!hasFlashError ? <div className="flash err" role="alert" style={{ marginTop: 8 }}><span>{d.invalid}</span></div> : null}
        <p style={{ marginTop: 16 }}><Link href="/dashboard">{d.backToTariff}</Link></p>
      </>,
    );
  }

  const boundCompany = link.companyId
    ? await prisma.company.findUnique({ where: { id: link.companyId }, select: { name: true } })
    : null;

  return shell(
    <>
      <p className="muted" style={{ fontSize: 15, marginBottom: 16 }}>{d.lead}</p>
      <dl className="kv">
        <dt>{d.planLabel}</dt>
        <dd>{planLabel(link.plan, locale)}</dd>
        <dt>{d.monthsLabel}</dt>
        <dd>{link.months}</dd>
        <dt>{d.amountLabel}</dt>
        <dd>{fmtMoney(link.amount, locale)}</dd>
        <dt>{d.companyLabel}</dt>
        <dd>{boundCompany?.name ?? d.anyCompany}</dd>
        {link.note ? (<><dt>{d.noteLabel}</dt><dd>{link.note}</dd></>) : null}
      </dl>
      <p className="small muted" style={{ marginTop: 12 }}>
        {dict[locale].billing.linksColExpires}: {fmtDate(link.expiresAt, locale)}
      </p>
      <div style={{ marginTop: 18 }}>
        <ActivateButton
          code={code}
          confirmTitle={d.confirmTitle}
          confirmDescription={d.confirmDescription}
          confirmLabel={d.confirmButton}
          pendingLabel={d.confirmPending}
          cancelLabel={d.cancel}
        />
      </div>
      <p style={{ marginTop: 16 }}><Link href="/tariff">{d.backToTariff}</Link></p>
    </>,
  );
}
