"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, HandCoins, X } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { formatRwf } from "@/lib/money";

function formatLoanRpcError(error: { code?: string; message: string }) {
  if (error.code === "PGRST202" && error.message.toLowerCase().includes("schema cache")) {
    return "Loan functions are not installed in the database yet. Apply supabase/migrations/202611210007_loans_v2.sql, then reload the Supabase API schema.";
  }
  return error.message;
}

export type LoanSettingsValue = {
  interest_rate_percent: string;
  interest_type: "FLAT" | "REDUCING_BALANCE";
  max_loan_multiple: string;
  max_repayment_months: number;
  late_penalty_percent: string;
  approvals_required: number;
  approvals_mode: "COUNT" | "MAJORITY";
  allow_active_loan_repeat: boolean;
};

export function LoanSettingsForm({ groupId, initial }: { groupId: string; initial: LoanSettingsValue }) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const { error: rpcError } = await createSupabaseBrowserClient().rpc("update_loan_settings", {
      p_group_id: groupId,
      p_interest_rate_percent: settings.interest_rate_percent,
      p_interest_type: settings.interest_type,
      p_max_loan_multiple: settings.max_loan_multiple,
      p_max_repayment_months: settings.max_repayment_months,
      p_late_penalty_percent: settings.late_penalty_percent,
      p_approvals_required: settings.approvals_required,
      p_approvals_mode: settings.approvals_mode,
      p_allow_active_loan_repeat: settings.allow_active_loan_repeat,
    });
    if (rpcError) setError(formatLoanRpcError(rpcError));
    else {
      setNotice("Loan settings saved.");
      router.refresh();
    }
    setBusy(false);
  }

  return (
    <main className="dashboard-shell">
      <section className="dashboard-main loan-page">
        <Link className="form-back" href={`/groups/${groupId}/loans`}><ArrowLeft size={16} />Back to loans</Link>
        <div className="loan-page-heading"><div><div className="section-topline">Loan settings</div><h1>Configure lending</h1></div></div>
        <form className="group-section loan-form" onSubmit={save}>
          <div className="loan-form-grid">
            <label><span>Interest rate (% per month)</span><input className="text-field" type="number" min="0" step="0.0001" value={settings.interest_rate_percent} onChange={(event) => setSettings({ ...settings, interest_rate_percent: event.target.value })} /></label>
            <label><span>Interest type</span><select className="text-field" value={settings.interest_type} onChange={(event) => setSettings({ ...settings, interest_type: event.target.value as "FLAT" | "REDUCING_BALANCE" })}><option value="FLAT">Flat</option><option value="REDUCING_BALANCE">Reducing balance</option></select></label>
            <label><span>Max loan multiplier</span><input className="text-field" type="number" min="0.0001" step="0.0001" value={settings.max_loan_multiple} onChange={(event) => setSettings({ ...settings, max_loan_multiple: event.target.value })} /></label>
            <label><span>Max repayment period (months)</span><input className="text-field" type="number" min="1" max="60" value={settings.max_repayment_months} onChange={(event) => setSettings({ ...settings, max_repayment_months: Number(event.target.value) })} /></label>
            <label><span>Late repayment penalty (%)</span><input className="text-field" type="number" min="0" step="0.0001" value={settings.late_penalty_percent} onChange={(event) => setSettings({ ...settings, late_penalty_percent: event.target.value })} /></label>
            <label><span>Approval mode</span><select className="text-field" value={settings.approvals_mode} onChange={(event) => setSettings({ ...settings, approvals_mode: event.target.value as "COUNT" | "MAJORITY" })}><option value="MAJORITY">Majority of leaders</option><option value="COUNT">Fixed number</option></select></label>
            {settings.approvals_mode === "COUNT" && <label><span>Approvals required</span><input className="text-field" type="number" min="1" value={settings.approvals_required} onChange={(event) => setSettings({ ...settings, approvals_required: Number(event.target.value) })} /></label>}
            <label className="loan-checkbox"><input type="checkbox" checked={settings.allow_active_loan_repeat} onChange={(event) => setSettings({ ...settings, allow_active_loan_repeat: event.target.checked })} />Allow applications while an active loan is unpaid</label>
          </div>
          {error && <p className="form-error">{error}</p>}
          {notice && <p className="form-success">{notice}</p>}
          <button className="button-primary" type="submit" disabled={busy}>{busy ? "Saving..." : "Save loan settings"}</button>
        </form>
      </section>
    </main>
  );
}

export function LoanApplicationForm({ groupId, maxMonths }: { groupId: string; maxMonths: number }) {
  const router = useRouter();
  const [amount, setAmount] = useState("");
  const [months, setMonths] = useState("1");
  const [purpose, setPurpose] = useState("");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<Record<string, string | number> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function showPreview() {
    setError("");
    setPreview(null);
    const numericAmount = Number(amount);
    if (!Number.isInteger(numericAmount) || numericAmount <= 0 || Number(months) < 1) {
      setError("Enter a whole RWF amount and valid repayment period.");
      return;
    }
    const { data, error: rpcError } = await createSupabaseBrowserClient().rpc("preview_loan", {
      p_group_id: groupId,
      p_amount: numericAmount,
      p_repayment_months: Number(months),
    });
    if (rpcError) setError(formatLoanRpcError(rpcError));
    else setPreview(data as Record<string, string | number>);
  }

  async function apply(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    const { error: rpcError } = await createSupabaseBrowserClient().rpc("request_loan_v2", {
      p_group_id: groupId,
      p_principal: Number(amount),
      p_repayment_months: Number(months),
      p_purpose: purpose,
      p_note: note,
    });
    if (rpcError) setError(formatLoanRpcError(rpcError));
    else router.push(`/groups/${groupId}/loans`);
    setBusy(false);
  }

  return (
    <main className="dashboard-shell">
      <section className="dashboard-main loan-page">
        <Link className="form-back" href={`/groups/${groupId}/loans`}><ArrowLeft size={16} />Back to loans</Link>
        <div className="loan-page-heading"><div><div className="section-topline">Loan application</div><h1>Request a loan</h1></div></div>
        <form className="group-section loan-form" onSubmit={apply}>
          <div className="loan-form-grid">
            <label><span>Amount (RWF)</span><input className="text-field" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ""))} required /></label>
            <label><span>Repayment period</span><input className="text-field" type="number" min="1" max={maxMonths} value={months} onChange={(event) => setMonths(event.target.value)} required /></label>
            <label className="loan-form-full"><span>Purpose</span><input className="text-field" value={purpose} onChange={(event) => setPurpose(event.target.value)} maxLength={500} required /></label>
            <label className="loan-form-full"><span>Optional note</span><textarea className="text-field loan-textarea" value={note} onChange={(event) => setNote(event.target.value)} maxLength={1000} /></label>
          </div>
          <button className="button-outline" type="button" onClick={showPreview}><HandCoins size={16} />Preview</button>
          {preview && <div className="loan-preview">
            <div><span>Interest</span><strong>{formatRwf(String(preview.interest))}</strong></div>
            <div><span>Total to repay</span><strong>{formatRwf(String(preview.total))}</strong></div>
            <div><span>Monthly installment</span><strong>{formatRwf(String(preview.monthly_installment))}</strong></div>
            <div><span>Available cash</span><strong>{formatRwf(String(preview.group_cash))}</strong></div>
          </div>}
          {error && <p className="form-error">{error}</p>}
          <button className="button-primary" type="submit" disabled={busy || !preview}>{busy ? "Submitting..." : "Submit application"}</button>
        </form>
      </section>
    </main>
  );
}

export function LoanActions({ loanId, status, isLeader, isBorrower }: {
  loanId: string; status: string; isLeader: boolean; isBorrower: boolean;
}) {
  const router = useRouter();
  const [comment, setComment] = useState("");
  const [amount, setAmount] = useState("");
  const [paymentRef, setPaymentRef] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function review(decision: "APPROVED" | "REJECTED") {
    setBusy(true);
    setError("");
    const { error: rpcError } = await createSupabaseBrowserClient().rpc("review_loan_v2", {
      p_loan_id: loanId, p_decision: decision, p_reason: comment,
    });
    if (rpcError) setError(formatLoanRpcError(rpcError));
    else router.refresh();
    setBusy(false);
  }

  async function disburse() {
    setBusy(true);
    setError("");
    const { error: rpcError } = await createSupabaseBrowserClient().rpc("disburse_loan_v2", { p_loan_id: loanId });
    if (rpcError) setError(formatLoanRpcError(rpcError));
    else router.refresh();
    setBusy(false);
  }

  async function repayment(mode: "submit" | "record") {
    setBusy(true);
    setError("");
    const rpcName = mode === "submit" ? "request_loan_repayment" : "record_loan_repayment_leader";
    const { error: rpcError } = await createSupabaseBrowserClient().rpc(rpcName, {
      p_loan_id: loanId,
      p_amount: Number(amount),
      p_payment_ref: paymentRef,
    });
    if (rpcError) setError(formatLoanRpcError(rpcError));
    else { setAmount(""); setPaymentRef(""); router.refresh(); }
    setBusy(false);
  }

  return (
    <div>
      {error && <p className="form-error">{error}</p>}
      {isLeader && status === "PENDING" && <section className="group-section">
        <div className="group-section-heading"><h2>Leader decision</h2></div>
        <label><span>Optional comment</span><textarea className="text-field loan-textarea" value={comment} onChange={(event) => setComment(event.target.value)} /></label>
        <div className="loan-actions">
          <button className="button-outline" type="button" disabled={busy} onClick={() => review("REJECTED")}><X size={16} />Reject</button>
          <button className="button-primary" type="button" disabled={busy} onClick={() => review("APPROVED")}><Check size={16} />Approve</button>
        </div>
      </section>}
      {isLeader && status === "APPROVED" && <button className="button-primary" type="button" disabled={busy} onClick={disburse}>Disburse loan</button>}
      {(isBorrower || isLeader) && (status === "DISBURSED" || status === "REPAYING") && <section className="group-section">
        <div className="group-section-heading"><h2>{isLeader ? "Record repayment" : "Submit repayment"}</h2></div>
        <div className="loan-form-grid">
          <label><span>Amount (RWF)</span><input className="text-field" inputMode="numeric" value={amount} onChange={(event) => setAmount(event.target.value.replace(/\D/g, ""))} /></label>
          <label><span>Payment reference</span><input className="text-field" value={paymentRef} onChange={(event) => setPaymentRef(event.target.value)} /></label>
        </div>
        <button className="button-primary" type="button" disabled={busy || !amount} onClick={() => repayment(isLeader ? "record" : "submit")}>{isLeader ? "Record confirmed repayment" : "Submit for confirmation"}</button>
      </section>}
    </div>
  );
}
