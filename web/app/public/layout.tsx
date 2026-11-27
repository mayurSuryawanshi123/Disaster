import type { Metadata } from "next";

export const metadata: Metadata = {
  title: {
    default: "Public Portal — DisasterOps Pune Division",
    template: "%s — DisasterOps Public Portal",
  },
  description:
    "Public no-login hazard overview, risk map, open shelters, active alerts, and emergency SOS intake for Pune Division, Maharashtra.",
};

export default function PublicLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-zinc-50 text-zinc-900">
      {children}
    </div>
  );
}
