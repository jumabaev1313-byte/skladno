import { requirePlatformAdmin } from "@/lib/admin-guard";
import { AdminNav } from "@/components/admin-nav";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();
  return (
    <>
      <AdminNav />
      {children}
    </>
  );
}
