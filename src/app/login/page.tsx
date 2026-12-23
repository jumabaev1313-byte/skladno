import Link from "next/link";
import { redirect } from "next/navigation";
import { loginAction } from "@/app/actions";
import { me } from "@/lib/session";
import { Flash, type SP } from "@/components/flash";
import { Icon } from "@/components/icon";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: SP }) {
  const u = await me();
  if (u) redirect("/dashboard");

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true"><Icon name="box" size={26} /></span>
          <div>
            <p className="small muted" style={{ marginBottom: 4 }}>Учёт склада / Ombor hisobi</p>
            <h1>складно</h1>
            <p>Порядок в каждом движении</p>
          </div>
        </div>

        <div className="card card-pad">
          <h2 style={{ fontSize: 24, letterSpacing: "-.01em", marginBottom: 6 }}>Вход в систему</h2>
          <p className="muted" style={{ marginBottom: 18, fontSize: 15 }}>
            Введите телефон и пароль. Телефон можно в любом удобном формате.
          </p>
          <Flash sp={searchParams} />
          <form action={loginAction} className="form">
            <div className="field">
              <label htmlFor="phone">Телефон</label>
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
              <div className="field-hint">Например: +998 90 123 45 67</div>
            </div>
            <div className="field">
              <label htmlFor="password">Пароль</label>
              <input
                id="password"
                className="input"
                name="password"
                type="password"
                placeholder="Введите пароль"
                autoComplete="current-password"
                required
              />
            </div>
            <button className="btn btn-primary btn-lg" type="submit" style={{ width: "100%", marginTop: 4 }}>
              Войти
            </button>
          </form>
        </div>

        <div className="auth-foot">
          Нет аккаунта? <Link href="/register">Создать компанию</Link>
        </div>
      </div>
    </div>
  );
}
