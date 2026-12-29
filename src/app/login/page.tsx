import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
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
  const sp = await searchParams;
  const rawNext = typeof sp.next === "string" ? sp.next : "";
  // Возврат после входа только на локальный путь (например, /activate/<код>).
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") && !/[\\\r\n]/.test(rawNext) ? rawNext : "";

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true"><Icon name="box" size={26} /></span>
          <div>
            <p className="small muted" style={{ marginBottom: 4 }}>{d.subtitle}</p>
            <h1>складно</h1>
            <p>{d.tagline}</p>
          </div>
          <LanguageSwitch locale={locale} />
        </div>

        <div className="card card-pad">
          <h2 style={{ fontSize: 24, letterSpacing: "-.01em", marginBottom: 6 }}>{d.loginTitle}</h2>
          <p className="muted" style={{ marginBottom: 18, fontSize: 15 }}>
            {d.loginLead}
          </p>
          <Flash sp={searchParams} />
          <form action={loginAction} className="form">
            {next ? <input type="hidden" name="next" value={next} /> : null}
            <div className="field">
              <label htmlFor="phone">{d.phone}</label>
              <input
                id="phone"
                className="input"
                name="phone"
                type="tel"
                inputMode="tel"
                placeholder="+998 90 123 45 67"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
              />
              <div className="field-hint">{d.phoneHint}</div>
            </div>
            <div className="field">
              <label htmlFor="password">{d.password}</label>
              <input
                id="password"
                className="input"
                name="password"
                type="password"
                placeholder={d.passwordPlaceholder}
                autoComplete="current-password"
                required
              />
            </div>
            <button className="btn btn-primary btn-lg" type="submit" style={{ width: "100%", marginTop: 4 }}>
              {d.loginSubmit}
            </button>
          </form>
        </div>

        <div className="auth-foot">
          {d.noAccount} <Link href="/register">{d.createCompany}</Link>
        </div>
      </div>
    </div>
  );
}
