import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { NotificationsCenter } from "@/components/notifications-center";

export const metadata: Metadata = {
  title: "Notifications",
};

export default async function NotificationsPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  return <NotificationsCenter userId={user?.id || ""} />;
}
