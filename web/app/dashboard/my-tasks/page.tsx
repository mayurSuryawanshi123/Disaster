import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getVerifiedUserContext } from "@/lib/auth-server";
import { MyTasksView } from "@/components/my-tasks-view";

export const metadata: Metadata = {
  title: "My Tasks — DisasterOps",
};

export default async function MyTasksPage() {
  const ctx = await getVerifiedUserContext();
  if (!ctx) {
    redirect("/login");
  }
  if (ctx.role === "citizen") {
    redirect("/dashboard");
  }

  return <MyTasksView />;
}
