import { createServerSupabaseClient } from "@/lib/supabase-server";
import { DashboardNav } from "@/components/dashboard-nav";
import { UserRole } from "@/lib/rbac";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let userRole: UserRole = "admin";
  let fullName = "Administrator";

  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, full_name")
      .eq("id", user.id)
      .single();

    if (profile) {
      userRole = (profile.role as UserRole) || "admin";
      fullName = profile.full_name || fullName;
    }
  }

  return (
    <DashboardNav
      userId={user?.id || ""}
      userRole={userRole}
      userEmail={user?.email || ""}
      userName={fullName}
    >
      {children}
    </DashboardNav>
  );
}
