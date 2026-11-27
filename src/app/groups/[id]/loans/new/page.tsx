import { redirect } from "next/navigation";
import { LoanApplicationForm } from "@/components/loan-views";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function NewLoanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const { data: membership } = await supabase.from("group_members").select("role").eq("group_id", id).eq("user_id", user.id).eq("status", "ACTIVE").maybeSingle();
  if (!membership) redirect("/dashboard");
  const { data: settings } = await supabase.from("loan_settings").select("max_repayment_months").eq("group_id", id).maybeSingle();
  return <LoanApplicationForm groupId={id} maxMonths={settings?.max_repayment_months ?? 12} />;
}
