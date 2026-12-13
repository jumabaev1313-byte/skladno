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
          <span className="brand-mark"><Icon name="box" size={24} /></span>
          <div>
            <h1>складно</h1>
            <p>Порядок в каждом движении</p>
          </div>
        </div>

        <div className="card">
          <h1 style={{ fontSize: 20, letterSpacing: "-.02em", marginBottom: 4 }}>Вход в панель</h1>
          <p className="small muted" style={{ marginBottom: 18 }}>Телефон и пароль, которые вы указали при регистрации.</p>
          <Flash sp={searchParams} />
          <form action={loginAction} className="form">
            <div className="field">
              <label>Телефон</label>
              <input className="input" name="phone" placeholder="+998 90 000 00 00" autoComplete="username" required />
            </div>
            <div className="field">
              <label>Пароль</label>
              <input className="input" name="password" type="password" placeholder="••••••••" autoComplete="current-password" required />
            </div>
            <button className="btn btn-primary btn-lg" style={{ width: "100%" }}>Войти</button>
          </form>
        </div>

        <div className="auth-foot">
          Нет аккаунта? <Link href="/register">Создать компанию</Link>
        </div>
      </div>
    </div>
  );
}
