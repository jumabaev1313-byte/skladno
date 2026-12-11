import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Складно — складской учёт",
    short_name: "Складно",
    description: "Учёт склада, движение товаров и заказы с Telegram-ботом",
    start_url: "/",
    display: "standalone",
    background_color: "#f1f2ef",
    theme_color: "#186048",
    lang: "ru",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
