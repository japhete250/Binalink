import type { Metadata } from "next";
import { ContributionsView } from "@/components/contributions-view";

export const metadata: Metadata = {
  title: "Contributions | BinaLink",
  description: "Record and track your savings group contributions.",
};

export default function ContributionsPage() {
  return <ContributionsView />;
}
