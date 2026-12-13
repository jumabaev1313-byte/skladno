import { redirect } from "next/navigation";
import AppLayout from "@/app/(app)/layout";
import DashboardPage from "@/app/(app)/dashboard/page";
import { me } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function RootPage() {
  const user = await me();
  if (!user) redirect("/login");

  return (
    <AppLayout>
      <DashboardPage />
    </AppLayout>
  );
}
