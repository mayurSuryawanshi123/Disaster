import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "SMS verification",
};

export default function VerifyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
