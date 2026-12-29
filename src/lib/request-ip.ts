import { headers } from "next/headers";

/** IP клиента для ограничения неудачных попыток (без логирования каких-либо кодов). */
export async function getClientIp(): Promise<string> {
  try {
    const h = await headers();
    const forwarded = h.get("x-forwarded-for") ?? "";
    const first = forwarded.split(",")[0]?.trim();
    const real = h.get("x-real-ip")?.trim();
    return first || real || "unknown";
  } catch {
    // Вне HTTP-запроса (например, в unit-тестах) заголовков нет.
    return "unknown";
  }
}
