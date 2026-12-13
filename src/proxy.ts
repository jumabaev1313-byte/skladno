import { NextResponse, type NextRequest } from "next/server";
import { verifySessionToken } from "@/lib/token";

// Если задан NEXT_PUBLIC_LANDING_URL, неавторизованные посетители корня
// уходят на рекламный сайт (307). Авторизованные видят панель.
// Если переменная не задана, поведение не меняется: корень ведёт на /login.
export async function proxy(request: NextRequest) {
  const landingUrl = (process.env["NEXT_PUBLIC_LANDING_URL"] || "").trim();
  if (!landingUrl) {
    return NextResponse.next();
  }

  let user = null;
  try {
    user = await verifySessionToken(request.cookies.get("s")?.value);
  } catch {
    // Битая сессия или отсутствующий SESSION_SECRET — считаем гостём.
  }
  if (user) {
    return NextResponse.next();
  }

  try {
    return NextResponse.redirect(new URL(landingUrl), 307);
  } catch {
    // Некорректный адрес в env не должен ронять приложение.
    return NextResponse.next();
  }
}

export const config = {
  matcher: ["/"],
};
