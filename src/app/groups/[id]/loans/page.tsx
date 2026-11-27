import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, HandCoins, Settings } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { formatRwf } from "@/lib/money";

export const instant = false;

export default async function LoansPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");

  const { data: membership } = await supabase
    .from("group_members")
    .select("role")
    .eq("group_id", id)
    .eq("user_id", user.id)
    .eq("status", "ACTIVE")
    .maybeSingle();
  if (!membership) redirect("/dashboard");

  const isLeader = membership.role === "GROUP_LEADER";
  let loanQuery = supabase
    .from("loans")
    .select("id, borrower_id, principal, repayment_amount, status, purpose, due_date, requested_at")
    .eq("group_id", id)
    .order("requested_at", { ascending: false });
  if (!isLeader) loanQuery = loanQuery.eq("borrower_id", user.id);
  const [{ data: loans }, { data: settings }, { data: group }] = await Promise.all([
    loanQuery,
    supabase.from("loan_settings").select("max_repayment_months").eq("group_id", id).maybeSingle(),
    supabase.from("savings_groups").select("name").eq("id", id).maybeSingle(),
  ]);

  return (
    <main className="dashboard-shell">
      <section className="dashboard-main loan-page">
        <Link className="form-back" href={`/groups/${id}`}><ArrowLeft size={16} />Back to group</Link>
        <div className="loan-page-heading">
          <div><div className="section-topline">{group?.name ?? "Group"}</div><h1>{isLeader ? "Loan requests" : "My loans"}</h1></div>
          <div className="loan-page-actions">
            {isLeader && <Link className="button-outline" href={`/groups/${id}/loans/settings`}><Settings size={16} />Settings</Link>}
            <Link className="button-primary" href={`/groups/${id}/loans/new`}><HandCoins size={16} />Apply for loan</Link>
          </div>
        </div>
        <section className="group-section">
          {loans?.length ? <div className="loan-list">
            {loans.map((loan) => (
              <Link className="loan-row" href={`/groups/${id}/loans/${loan.id}`} key={loan.id}>
                <span className="loan-icon"><HandCoins size={18} /></span>
                <span className="loan-row-copy"><strong>{loan.purpose}</strong><small>Due {new Date(`${loan.due_date}T12:00:00`).toLocaleDateString("en-RW")}</small></span>
                <span className="loan-row-amount"><strong>{formatRwf(loan.principal)}</strong><small>Repay {formatRwf(loan.repayment_amount)}</small></span>
                <span className={`status-badge ${String(loan.status).toLowerCase()}`}>{loan.status}</span>
              </Link>
            ))}
          </div> : <div className="empty-state"><HandCoins size={24} /><strong>No loans yet</strong><p>Loan applications and repayments will appear here.</p></div>}
        </section>
        {settings?.max_repayment_months && <p className="form-hint">Maximum repayment period: {settings.max_repayment_months} months</p>}
      </section>
    </main>
  );
}
