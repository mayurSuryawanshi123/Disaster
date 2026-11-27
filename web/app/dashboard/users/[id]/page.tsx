import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getVerifiedUserContext, hasPermission } from "@/lib/auth-server";
import { UserDetailView } from "@/components/user-detail-view";

export const metadata: Metadata = {
  title: "User Profile — DisasterOps",
};

export default async function DashboardUserDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }

  const canRead = hasPermission(ctx, "users.view") || ctx.role === "officer";
  if (!canRead) {
    redirect("/dashboard");
  }

  return <UserDetailView userId={params.id} />;
}
