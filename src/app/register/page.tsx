import Link from "next/link";
import { redirect } from "next/navigation";
import { registerAction } from "@/app/actions";
import { me } from "@/lib/session";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { LanguageSwitch } from "@/components/language-switch";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await me();
  if (u) redirect("/dashboard");
  const locale = await getLocale();
  const d = dict[locale].auth;

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark"><Icon name="box" size={24} /></span>
          <div>
            <p className="small muted" style={{ marginBottom: 4 }}>{d.subtitle}</p>
            <h1>складно</h1>
            <p>{d.tagline}</p>
          </div>
          <LanguageSwitch locale={locale} />
        </div>

        <div className="card">
          <h1 style={{ fontSize: 20, letterSpacing: "-.02em", marginBottom: 4 }}>{d.registerTitle}</h1>
          <p className="small muted" style={{ marginBottom: 18 }}>{d.registerLead}</p>
          <Flash sp={searchParams} />
          <form action={registerAction} className="form">
            <div className="field">
              <label>{d.company}</label>
              <input className="input" name="company" placeholder={d.companyPlaceholder} required />
            </div>
            <div className="field">
              <label>{d.name}</label>
              <input className="input" name="name" placeholder={d.namePlaceholder} required />
            </div>
            <div className="field">
              <label>{d.phone}</label>
              <input className="input" name="phone" placeholder="+998 90 000 00 00" autoComplete="username" required />
            </div>
            <div className="field">
              <label>{d.password}</label>
              <input className="input" name="password" type="password" placeholder={d.passwordPlaceholderNew} autoComplete="new-password" required />
            </div>
            <button className="btn btn-primary btn-lg" style={{ width: "100%" }}>{d.registerSubmit}</button>
          </form>
        </div>

        <div className="auth-foot">
          {d.hasAccount} <Link href="/login">{d.login}</Link>
        </div>
      </div>
    </div>
  );
}
