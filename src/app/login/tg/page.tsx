import { tgLoginAction } from "@/app/actions";
import { verifyLoginToken } from "@/lib/login-tokens";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { LanguageSwitch } from "@/components/language-switch";
import { str } from "@/lib/format";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer" };

export default async function Page({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const locale = await getLocale();
  const d = dict[locale].loginTg;
  const token = str(sp.token).trim();
  const valid = token ? await verifyLoginToken(token) : false;

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark"><Icon name="box" size={24} /></span>
          <div>
            <h1>складно</h1>
            <p>{d.brandTag}</p>
          </div>
          <LanguageSwitch locale={locale} />
        </div>

        <div className="card">
          <h1 style={{ fontSize: 20, letterSpacing: "-.02em", marginBottom: 4 }}>{d.title}</h1>
          <Flash sp={searchParams} locale={locale} />

          {valid ? (
            <>
              <p className="small muted" style={{ marginBottom: 18 }}>{d.leadValid}</p>
              <form action={tgLoginAction} className="form">
                <input type="hidden" name="token" value={token} />
                <button className="btn btn-primary btn-lg" style={{ width: "100%" }}>{d.submit}</button>
              </form>
            </>
          ) : (
            <>
              <p className="small muted" style={{ marginBottom: 18 }}>{d.leadInvalid}</p>
              <a className="btn btn-soft" href="/login"><Icon name="user" size={15} /> {d.passwordLogin}</a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
