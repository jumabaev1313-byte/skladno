import { requirePlatformAdmin } from "@/lib/admin-guard";
import { dict } from "@/lib/i18n";
import { getLocale } from "@/lib/locale";
import { AdminNav } from "@/components/admin-nav";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();
  const locale = await getLocale();
  return (
    <>
      <AdminNav labels={dict[locale].admin} />
      {children}
    </>
  );
}
