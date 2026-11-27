import { redirect } from "next/navigation";
import { LoanSettingsForm, type LoanSettingsValue } from "@/components/loan-views";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function LoanSettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const { data: membership } = await supabase.from("group_members").select("role").eq("group_id", id).eq("user_id", user.id).eq("status", "ACTIVE").maybeSingle();
  if (membership?.role !== "GROUP_LEADER") redirect(`/groups/${id}/loans`);
  const { data: settings } = await supabase.from("loan_settings").select("*").eq("group_id", id).maybeSingle();
  const initial: LoanSettingsValue = {
    interest_rate_percent: String(settings?.interest_rate_percent ?? "2.5"),
    interest_type: settings?.interest_type ?? "FLAT",
    max_loan_multiple: String(settings?.max_loan_multiple ?? "3"),
    max_repayment_months: settings?.max_repayment_months ?? 12,
    late_penalty_percent: String(settings?.late_penalty_percent ?? "0"),
    approvals_required: settings?.approvals_required ?? 1,
    approvals_mode: settings?.approvals_mode ?? "MAJORITY",
    allow_active_loan_repeat: settings?.allow_active_loan_repeat ?? false,
  };
  return <LoanSettingsForm groupId={id} initial={initial} />;
}
