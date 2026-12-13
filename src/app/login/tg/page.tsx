import { tgLoginAction } from "@/app/actions";
import { verifyLoginToken } from "@/lib/login-tokens";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";
import { str } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer" };

export default async function Page({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const token = str(sp.token).trim();
  const valid = token ? await verifyLoginToken(token) : false;

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark"><Icon name="box" size={24} /></span>
          <div>
            <h1>складно</h1>
            <p>Порядок в каждом движении</p>
          </div>
        </div>

        <div className="card">
          <h1 style={{ fontSize: 20, letterSpacing: "-.02em", marginBottom: 4 }}>Вход из Telegram</h1>
          <Flash sp={searchParams} />

          {valid ? (
            <>
              <p className="small muted" style={{ marginBottom: 18 }}>
                Нажмите «Войти», чтобы открыть кабинет. Ссылка одноразовая и действует 5 минут.
              </p>
              <form action={tgLoginAction} className="form">
                <input type="hidden" name="token" value={token} />
                <button className="btn btn-primary btn-lg" style={{ width: "100%" }}>Войти</button>
              </form>
            </>
          ) : (
            <>
              <p className="small muted" style={{ marginBottom: 18 }}>
                Ссылка недействительна или устарела. Откройте бота и отправьте /cabinet ещё раз.
              </p>
              <a className="btn btn-soft" href="/login"><Icon name="user" size={15} /> Войти по паролю</a>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
