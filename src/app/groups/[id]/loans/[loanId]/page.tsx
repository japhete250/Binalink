import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Check, Clock3 } from "lucide-react";
import { LoanActions } from "@/components/loan-views";
import { formatRwf } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function LoanDetailPage({ params }: { params: Promise<{ id: string; loanId: string }> }) {
  const { id, loanId } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const [{ data: membership }, { data: loan }] = await Promise.all([
    supabase.from("group_members").select("role").eq("group_id", id).eq("user_id", user.id).eq("status", "ACTIVE").maybeSingle(),
    supabase.from("loans").select("id, borrower_id, principal, interest_rate, repayment_amount, repayment_months, status, purpose, note, due_date, requested_at, approved_at, disbursed_at").eq("id", loanId).eq("group_id", id).maybeSingle(),
  ]);
  if (!membership || !loan) redirect(`/groups/${id}/loans`);
  if (membership.role !== "GROUP_LEADER" && loan.borrower_id !== user.id) redirect(`/groups/${id}/loans`);

  const [{ data: approvals }, { data: schedule }, { data: repayments }] = await Promise.all([
    supabase.from("loan_approvals").select("decision, reason, decided_at, reviewer_id").eq("loan_id", loanId).order("decided_at", { ascending: true }),
    supabase.from("loan_repayment_schedules").select("installment_number, due_date, principal_amount, interest_amount, penalty_amount, paid_amount, status").eq("loan_id", loanId).order("installment_number"),
    supabase.from("loan_repayments").select("amount, status, paid_at, requested_at, payment_ref").eq("loan_id", loanId).order("created_at", { ascending: false }),
  ]);

  const isLeader = membership.role === "GROUP_LEADER";
  const isBorrower = loan.borrower_id === user.id;
  const paid = (repayments ?? []).filter((item) => item.status === "CONFIRMED").reduce((sum, item) => sum + BigInt(String(item.amount).split(".")[0] || "0"), 0n);
  const balance = BigInt(String(loan.repayment_amount).split(".")[0] || "0") - paid;

  return (
    <main className="dashboard-shell">
      <section className="dashboard-main loan-page">
        <Link className="form-back" href={`/groups/${id}/loans`}><ArrowLeft size={16} />Back to loans</Link>
        <div className="loan-page-heading">
          <div><div className="section-topline">Loan detail</div><h1>{loan.purpose}</h1></div>
          <span className={`status-badge ${String(loan.status).toLowerCase()}`}>{loan.status}</span>
        </div>
        <div className="loan-summary-grid">
          <article><span>Principal</span><strong>{formatRwf(loan.principal)}</strong></article>
          <article><span>Total to repay</span><strong>{formatRwf(loan.repayment_amount)}</strong></article>
          <article><span>Outstanding</span><strong>{formatRwf(balance.toString())}</strong></article>
          <article><span>Interest rate</span><strong>{loan.interest_rate}% / month</strong></article>
        </div>
        {loan.note && <section className="group-section"><h2>Applicant note</h2><p>{loan.note}</p></section>}

        <LoanActions loanId={loanId} status={loan.status} isLeader={isLeader} isBorrower={isBorrower} />

        <section className="group-section">
          <div className="group-section-heading"><div><h2>Repayment schedule</h2><p>{loan.repayment_months ?? "-"} monthly installments</p></div></div>
          {schedule?.length ? <div className="loan-table-wrap"><table className="loan-table"><thead><tr><th>#</th><th>Due date</th><th>Principal</th><th>Interest</th><th>Penalty</th><th>Paid</th><th>Status</th></tr></thead><tbody>{schedule.map((row) => <tr key={row.installment_number}><td>{row.installment_number}</td><td>{new Date(`${row.due_date}T12:00:00`).toLocaleDateString("en-RW")}</td><td>{formatRwf(row.principal_amount)}</td><td>{formatRwf(row.interest_amount)}</td><td>{formatRwf(row.penalty_amount)}</td><td>{formatRwf(row.paid_amount)}</td><td>{row.status}</td></tr>)}</tbody></table></div> : <p className="group-empty-inline">Schedule will be created when the loan is disbursed.</p>}
        </section>

        <section className="group-section">
          <div className="group-section-heading"><div><h2>Approval timeline</h2><p>Immutable loan decisions</p></div></div>
          <div className="loan-timeline">
            {loan.requested_at && <div><Clock3 size={16} /><span><strong>Requested</strong><small>{new Date(loan.requested_at).toLocaleString("en-RW")}</small></span></div>}
            {loan.approved_at && <div><Check size={16} /><span><strong>Approved</strong><small>{new Date(loan.approved_at).toLocaleString("en-RW")}</small></span></div>}
            {loan.disbursed_at && <div><Check size={16} /><span><strong>Disbursed</strong><small>{new Date(loan.disbursed_at).toLocaleString("en-RW")}</small></span></div>}
            {approvals?.map((approval, index) => <div key={`${approval.reviewer_id}-${index}`}><Check size={16} /><span><strong>{approval.decision}</strong><small>{approval.reason || "No comment"} · {new Date(approval.decided_at).toLocaleString("en-RW")}</small></span></div>)}
          </div>
        </section>

        {repayments?.length ? <section className="group-section"><div className="group-section-heading"><h2>Repayment records</h2></div><div className="loan-table-wrap"><table className="loan-table"><thead><tr><th>Amount</th><th>Status</th><th>Date</th><th>Reference</th></tr></thead><tbody>{repayments.map((row, index) => <tr key={index}><td>{formatRwf(row.amount)}</td><td>{row.status}</td><td>{new Date(row.paid_at ?? row.requested_at).toLocaleString("en-RW")}</td><td>{row.payment_ref ?? "-"}</td></tr>)}</tbody></table></div></section> : null}
      </section>
    </main>
  );
}
