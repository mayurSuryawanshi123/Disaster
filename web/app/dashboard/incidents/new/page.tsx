import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { IncidentReportForm } from "@/components/incident-report-form";
import { PageHeader } from "@/components/shared/page-header";

export const metadata: Metadata = {
  title: "Report Incident",
};

export default async function NewIncidentPage() {
  const supabase = createServerSupabaseClient();

  const { data: districts } = await supabase
    .from("districts")
    .select("id, name")
    .order("name", { ascending: true });

  const { data: talukas } = await supabase
    .from("talukas")
    .select("id, name, district_id, is_ghat")
    .order("name", { ascending: true });

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          href="/dashboard/incidents"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 rounded-[4px]"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} />
          <span>Back to incidents</span>
        </Link>
        <PageHeader
          title="Report Incident"
          description="Submit a disaster or emergency report within Pune Division (Pune, Satara, Sangli, Solapur, Kolhapur)"
        />
      </div>

      <IncidentReportForm
        districts={districts || []}
        talukas={talukas || []}
      />
    </div>
  );
}
