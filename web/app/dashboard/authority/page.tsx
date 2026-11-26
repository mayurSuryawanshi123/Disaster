import type { Metadata } from "next";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { RoleBadge } from "@/components/shared/badges";
import { UserRole } from "@/lib/rbac";

export const metadata: Metadata = {
  title: "Authority Command",
};

export default async function AuthorityPage() {
  const supabase = createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  let role: UserRole = "authority";
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", user.id)
      .single();
    if (profile) {
      role = profile.role as UserRole;
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Authority Command"
        description="Government and emergency management command center"
        actions={<RoleBadge role={role} />}
      />

      <Card>
        <CardHeader>
          <CardTitle>Authority Command Center</CardTitle>
          <CardDescription>Restricted access: authority and admin</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-zinc-600">
            Welcome to the Authority Command console. Your verified role is{" "}
            <strong className="text-zinc-900 font-medium">{role}</strong>. Incident
            management controls and alert broadcasts will be managed here.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
