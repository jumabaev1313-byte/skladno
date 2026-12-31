import type { MetadataRoute } from "next";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";

export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const locale = await getLocale();
  const m = dict[locale].meta;
  return {
    name: m.titleDefault,
    short_name: m.applicationName,
    description: m.manifestDescription,
    start_url: "/",
    display: "standalone",
    background_color: "#f1f2ef",
    theme_color: "#186048",
    lang: locale,
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
