"use client";

import { ArrowLeft, ArrowRight, Check, Copy, Globe2, HandCoins, LogOut, Settings, Sparkles, UserPlus, UserRound, Users, X } from "lucide-react";
import { type FormEvent, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type Language, translate } from "@/i18n/translations";
import { inferInvitationChannel } from "@/lib/invitation";
import { normalizeRwandanPhone } from "@/lib/phone";
import { formatRwf } from "@/lib/money";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type GroupDetails = {
  id: string;
  name: string;
  description: string;
  group_type: string;
  contribution_amount: string;
  contribution_frequency: string;
  currency: string;
  start_date: string;
  end_date: string | null;
  status: string;
};

export type GroupDirectoryMember = {
  membership_id: string;
  user_id: string;
  full_name: string;
  role: string;
  status: string;
  joined_at: string | null;
};

export type GroupInvitation = {
  id: string;
  invitee_phone: string | null;
  invitee_email: string | null;
  expires_at: string;
  status: string;
};

export type GroupCycle = { id: string; name: string; start_date: string; end_date: string; status: string };
export type ContributionBoardEntry = {
  contribution_id: string;
  member_name: string;
  membership_role: string;
  is_self: boolean;
  amount: string;
  currency: string;
  contribution_status: string;
  submitted_at: string | null;
  due_date: string;
  paid_at: string | null;
};

function dateInputValue(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function GroupManagement({ group, role, members, invitations, cycle, contributionBoard }: {
  group: GroupDetails;
  role: string;
  members: GroupDirectoryMember[];
  invitations: GroupInvitation[];
  cycle: GroupCycle | null;
  contributionBoard: ContributionBoardEntry[];
}) {
  const [language, setLanguage] = useState<Language>("rw");
  const [channel, setChannel] = useState<"phone" | "email">("phone");
  const [target, setTarget] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteNotice, setInviteNotice] = useState("");
  const [reviewError, setReviewError] = useState("");
  const [busyMembershipId, setBusyMembershipId] = useState("");
  const [busyInvitationId, setBusyInvitationId] = useState("");
  const [isInviting, setIsInviting] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [cycleName, setCycleName] = useState("");
  const [cycleStartDate, setCycleStartDate] = useState(() => dateInputValue(new Date()));
  const [cycleEndDate, setCycleEndDate] = useState(() => dateInputValue(new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0)));
  const [cycleDueDate, setCycleDueDate] = useState(() => dateInputValue(new Date()));
  const [cycleError, setCycleError] = useState("");
  const [cycleNotice, setCycleNotice] = useState("");
  const [cycleBusy, setCycleBusy] = useState(false);
  const [accountError, setAccountError] = useState("");
  const [isSigningOut, setIsSigningOut] = useState(false);
  const [contributionReference, setContributionReference] = useState("");
  const [contributionError, setContributionError] = useState("");
  const [contributionNotice, setContributionNotice] = useState("");
  const [busyContributionId, setBusyContributionId] = useState("");
  const router = useRouter();
  const t = translate(language);
  const isLeader = role === "GROUP_LEADER";
  const pendingMembers = members.filter((member) => member.status === "PENDING");
  const activeMembers = members.filter((member) => member.status === "ACTIVE");
  const dateLocale = language === "rw" ? "rw-RW" : language === "fr" ? "fr-RW" : "en-RW";
  const today = dateInputValue(new Date());

  function changeLanguage(nextLanguage: Language) {
    setLanguage(nextLanguage);
    document.documentElement.lang = nextLanguage;
  }

  async function signOut() {
    setAccountError("");
    setIsSigningOut(true);
    try {
      const { error } = await createSupabaseBrowserClient().auth.signOut();
      if (error) throw error;
      router.replace("/");
      router.refresh();
    } catch (caughtError) {
      console.error("Supabase sign-out failed", caughtError);
      setAccountError(t.signOutFailed);
    } finally {
      setIsSigningOut(false);
    }
  }

  function groupTypeLabel() {
    if (group.group_type === "ROTATING") return t.rotating;
    if (group.group_type === "SAVINGS_LOANS") return t.savingsLoans;
    return t.both;
  }

  function frequencyLabel() {
    if (group.contribution_frequency === "WEEKLY") return t.weekly;
    if (group.contribution_frequency === "BIWEEKLY") return t.biweekly;
    return t.monthly;
  }

  function memberStatusLabel(status: string) {
    if (status === "ACTIVE") return t.active;
    if (status === "SUSPENDED") return t.suspended;
    if (status === "LEFT") return t.left;
    return t.pending;
  }

  function cycleStatusLabel(status: string) {
    if (status === "ACTIVE") return t.activeCycle;
    if (status === "COMPLETED") return t.completedCycle;
    return t.upcomingCycle;
  }

  function contributionStatus(entry: ContributionBoardEntry) {
    if (entry.contribution_status === "CONFIRMED") return { label: t.confirmed, className: "confirmed" };
    if (entry.contribution_status === "FAILED") return { label: t.failed, className: "late" };
    if (entry.contribution_status === "REVERSED") return { label: t.reversed, className: "late" };
    if (entry.submitted_at) return { label: t.paymentSubmitted, className: "pending" };
    if (entry.due_date < today) return { label: t.late, className: "late" };
    return { label: t.notSubmitted, className: "pending" };
  }

  async function createCycle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCycleError("");
    setCycleNotice("");
    if (cycleName.trim().length < 3 || cycleStartDate < today || cycleEndDate < cycleStartDate || cycleDueDate < cycleStartDate || cycleDueDate > cycleEndDate) {
      setCycleError(t.cycleCreateFailed);
      return;
    }

    setCycleBusy(true);
    try {
      const { error } = await createSupabaseBrowserClient().rpc("create_savings_cycle", {
        p_group_id: group.id,
        p_name: cycleName.trim(),
        p_start_date: cycleStartDate,
        p_end_date: cycleEndDate,
        p_contribution_due_date: cycleDueDate,
      });
      if (error) throw error;
      setCycleNotice(t.cycleCreated);
      setCycleName("");
      router.refresh();
    } catch {
      setCycleError(t.cycleCreateFailed);
    } finally {
      setCycleBusy(false);
    }
  }

  async function updateCycle(action: "activate" | "close") {
    if (!cycle) return;
    setCycleError("");
    setCycleNotice("");
    setCycleBusy(true);
    try {
      const rpcName = action === "activate" ? "activate_savings_cycle" : "close_savings_cycle";
      const { error } = await createSupabaseBrowserClient().rpc(rpcName, { p_cycle_id: cycle.id });
      if (error) throw error;
      setCycleNotice(action === "activate" ? t.cycleCreated : t.cycleClosed);
      router.refresh();
    } catch {
      setCycleError(action === "activate" ? t.activateCycleFailed : t.cycleCloseFailed);
    } finally {
      setCycleBusy(false);
    }
  }

  async function reportPayment(contributionId: string) {
    setContributionError("");
    setContributionNotice("");
    setBusyContributionId(contributionId);
    try {
      const { error } = await createSupabaseBrowserClient().rpc("record_contribution_payment", {
        p_contribution_id: contributionId,
        p_payment_ref: contributionReference.trim() || null,
      });
      if (error) throw error;
      setContributionReference("");
      setContributionNotice(t.paymentReported);
      router.refresh();
    } catch {
      setContributionError(t.contributionReportFailed);
    } finally {
      setBusyContributionId("");
    }
  }

  async function confirmPayment(contributionId: string) {
    setContributionError("");
    setContributionNotice("");
    setBusyContributionId(contributionId);
    try {
      const { error } = await createSupabaseBrowserClient().rpc("confirm_contribution", { p_contribution_id: contributionId });
      if (error) throw error;
      setContributionNotice(t.confirmed);
      router.refresh();
    } catch {
      setContributionError(t.contributionConfirmFailed);
    } finally {
      setBusyContributionId("");
    }
  }

  async function createInvitation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setInviteError("");
    setInviteNotice("");
    setInviteUrl("");

    const trimmedTarget = target.trim();
    const normalizedPhone = normalizeRwandanPhone(trimmedTarget);
    const resolvedChannel = inferInvitationChannel(trimmedTarget, channel);
    if (resolvedChannel !== channel) setChannel(resolvedChannel);

    const invitePhone = resolvedChannel === "phone" ? normalizedPhone : null;
    const inviteEmail = resolvedChannel === "email" ? trimmedTarget.toLowerCase() : null;
    if (resolvedChannel === "phone" && !invitePhone) {
      setInviteError(t.validPhone);
      return;
    }
    if (resolvedChannel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail ?? "")) {
      setInviteError(t.validEmail);
      return;
    }

    setIsInviting(true);
    try {
      const { data, error } = await createSupabaseBrowserClient().rpc("create_group_invitation", {
        p_group_id: group.id,
        p_invitee_phone: invitePhone,
        p_invitee_email: inviteEmail,
        p_expiry_days: 7,
      });
      const created = (data as unknown as { invitation_id: string; invitation_token: string; invitation_expires_at: string }[] | null)?.[0];
      if (error || !created) throw error ?? new Error("Invitation was not created");
      setInviteUrl(`${window.location.origin}/invite/${encodeURIComponent(created.invitation_token)}`);
      setInviteNotice(t.invitationReady);
      setTarget("");
      router.refresh();
    } catch (caughtError) {
      console.error("Group invitation creation failed", caughtError);
      setInviteError(t.invitationFailed);
    } finally {
      setIsInviting(false);
    }
  }

  async function copyInvitation() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setIsCopied(true);
      window.setTimeout(() => setIsCopied(false), 1800);
    } catch {
      setInviteError(t.invitationFailed);
    }
  }

  async function reviewRequest(membershipId: string, decision: "APPROVE" | "REJECT") {
    setReviewError("");
    setBusyMembershipId(membershipId);
    try {
      const { error } = await createSupabaseBrowserClient().rpc("review_group_join_request", {
        p_membership_id: membershipId,
        p_decision: decision,
        p_reason: "",
      });
      if (error) throw error;
      router.refresh();
    } catch {
      setReviewError(t.reviewFailed);
    } finally {
      setBusyMembershipId("");
    }
  }

  async function revokeInvitation(invitationId: string) {
    setInviteError("");
    setBusyInvitationId(invitationId);
    try {
      const { error } = await createSupabaseBrowserClient().rpc("revoke_group_invitation", { p_invitation_id: invitationId });
      if (error) throw error;
      router.refresh();
    } catch {
      setInviteError(t.invitationFailed);
    } finally {
      setBusyInvitationId("");
    }
  }

  return (
    <main className="profile-page group-page">
      <header className="profile-header">
        <a className="brand" href="/dashboard"><span className="brand-mark light">b</span><span>{t.brand}</span></a>
        <div className="nav-right">
          <label className="language-control"><span className="sr-only">{t.language}</span><Globe2 size={15} aria-hidden="true" /><select className="language-select" aria-label={t.language} value={language} onChange={(event) => changeLanguage(event.target.value as Language)}><option value="rw">Kinyarwanda</option><option value="en">English</option><option value="fr">Français</option></select></label>
          <a className="button-outline" href="/dashboard"><ArrowLeft size={16} aria-hidden="true" />{t.dashboard}</a>
          <Link className="button-outline" href="/profile"><UserRound size={16} aria-hidden="true" />{t.profile}</Link>
          <button className="button-outline" type="button" onClick={signOut} disabled={isSigningOut} aria-busy={isSigningOut}><LogOut size={16} aria-hidden="true" />{t.signOut}</button>
        </div>
      </header>
      {accountError && <p className="form-error" role="alert">{accountError}</p>}

      <section className="group-main">
        <div className="group-title-row">
          <div><div className="section-topline">{t.groupOverview}</div><h1>{group.name}</h1><p>{group.description}</p></div>
          <div className="group-title-actions">
            <Link className="button-outline" href={`/groups/${group.id}/loans`}><HandCoins size={17} aria-hidden="true" />Loans</Link>
            {isLeader && <Link className="button-outline" href={`/groups/${group.id}/ai`}><Sparkles size={17} aria-hidden="true" />AI Center</Link>}
            {isLeader && <Link className="button-primary" href={`/groups/${group.id}/loans/settings`}><Settings size={17} aria-hidden="true" />Loan settings</Link>}
          </div>
        </div>

        <div className="group-facts">
          <div><span>{t.groupType}</span><strong>{groupTypeLabel()}</strong></div>
          <div><span>{t.contributionAmount}</span><strong>{formatRwf(group.contribution_amount)} <small>{frequencyLabel()}</small></strong></div>
          <div><span>{t.startDate}</span><strong>{new Date(`${group.start_date}T12:00:00`).toLocaleDateString(dateLocale)}</strong></div>
          <div><span>{t.memberCount}</span><strong>{activeMembers.length}</strong></div>
        </div>

        <section className="group-section cycle-section">
          <div className="group-section-heading"><div><h2>{t.cycle}</h2><p>{cycle ? cycle.name : t.noCycle}</p></div>{cycle && <span className={`status-badge ${cycle.status.toLowerCase()}`}>{cycleStatusLabel(cycle.status)}</span>}</div>
          {cycle && <div className="cycle-facts"><span>{t.cycleStartDate}: {new Date(`${cycle.start_date}T12:00:00`).toLocaleDateString(dateLocale)}</span><span>{t.cycleEndDate}: {new Date(`${cycle.end_date}T12:00:00`).toLocaleDateString(dateLocale)}</span></div>}
          {isLeader && <div className="cycle-controls">
            {cycle?.status === "UPCOMING" && <button className="button-outline" type="button" disabled={cycleBusy} onClick={() => updateCycle("activate")}>{cycleBusy ? t.creatingCycle : t.activateCycle}</button>}
            {cycle?.status === "ACTIVE" && <button className="button-outline" type="button" disabled={cycleBusy} onClick={() => updateCycle("close")}>{cycleBusy ? t.closingCycle : t.closeCycle}</button>}
            <form className="cycle-create-form" onSubmit={createCycle}>
              <h3>{t.createCycle}</h3>
              <label className="profile-field"><span>{t.cycleName}</span><input className="text-field" maxLength={80} value={cycleName} onChange={(event) => setCycleName(event.target.value)} placeholder={t.cycle} required /></label>
              <div className="wizard-two-fields"><label className="profile-field"><span>{t.cycleStartDate}</span><input className="text-field" type="date" min={today} value={cycleStartDate} onChange={(event) => setCycleStartDate(event.target.value)} required /></label><label className="profile-field"><span>{t.cycleEndDate}</span><input className="text-field" type="date" min={cycleStartDate} value={cycleEndDate} onChange={(event) => setCycleEndDate(event.target.value)} required /></label></div>
              <label className="profile-field"><span>{t.contributionDueDate}</span><input className="text-field" type="date" min={cycleStartDate} max={cycleEndDate} value={cycleDueDate} onChange={(event) => setCycleDueDate(event.target.value)} required /></label>
              <button className="button-primary" type="submit" disabled={cycleBusy}>{cycleBusy ? t.creatingCycle : t.createCycle}<ArrowRight size={16} aria-hidden="true" /></button>
            </form>
          </div>}
          {cycleError && <p className="form-error" role="alert">{cycleError}</p>}
          {cycleNotice && <p className="form-success" role="status">{cycleNotice}</p>}
        </section>

        {cycle && <section className="group-section contribution-section">
          <div className="group-section-heading"><div><h2>{t.cycleBoard}</h2><p>{cycle.name}</p></div><Users size={20} aria-hidden="true" /></div>
          {contributionError && <p className="form-error" role="alert">{contributionError}</p>}
          {contributionNotice && <p className="form-success" role="status">{contributionNotice}</p>}
          {contributionBoard.length ? <div className="contribution-board">
            <div className="contribution-board-head"><span>{t.groupMembers}</span><span>{t.memberContribution}</span><span>{t.dueDate}</span><span>{t.pending}</span><span /></div>
            {contributionBoard.map((entry) => {
              const status = contributionStatus(entry);
              const isBusy = busyContributionId === entry.contribution_id;
              return <div className="contribution-board-row" key={entry.contribution_id}>
                <span className="contribution-member"><strong>{entry.member_name}</strong><small>{entry.membership_role === "GROUP_LEADER" ? t.leaderRole : t.memberRole}</small></span>
                <strong className="contribution-amount">{formatRwf(entry.amount)}</strong>
                <span className="contribution-date">{new Date(`${entry.due_date}T12:00:00`).toLocaleDateString(dateLocale)}</span>
                <span className={`status-badge ${status.className}`}>{status.label}</span>
                <span className="contribution-action">
                  {entry.is_self && entry.contribution_status === "PENDING" && !entry.submitted_at && <span className="payment-report-control"><label className="sr-only" htmlFor={`payment-reference-${entry.contribution_id}`}>{t.paymentReference}</label><input id={`payment-reference-${entry.contribution_id}`} className="text-field" value={contributionReference} onChange={(event) => setContributionReference(event.target.value)} maxLength={128} placeholder={`${t.paymentReference} (${t.paymentReferenceOptional})`} /><button className="button-outline" type="button" disabled={isBusy} onClick={() => reportPayment(entry.contribution_id)}>{isBusy ? t.reportingPayment : t.reportPayment}</button></span>}
                  {isLeader && entry.contribution_status === "PENDING" && entry.submitted_at && <button className="button-primary" type="button" disabled={isBusy || cycle.status !== "ACTIVE"} onClick={() => confirmPayment(entry.contribution_id)}>{isBusy ? t.confirmingPayment : t.confirmPayment}<Check size={15} aria-hidden="true" /></button>}
                </span>
              </div>;
            })}
          </div> : <div className="empty-state"><Users size={24} aria-hidden="true" /><strong>{t.noMembers}</strong></div>}
        </section>}

        {isLeader && <section className="group-section">
          <div className="group-section-heading"><div><h2>{t.inviteMember}</h2><p>{t.inviteTargetHint}</p></div><UserPlus size={20} aria-hidden="true" /></div>
          <form className="invite-form" onSubmit={createInvitation}>
            <div className="auth-tabs" role="group" aria-label={t.inviteMember}>
              <button type="button" aria-pressed={channel === "phone"} onClick={() => { setChannel("phone"); setInviteError(""); }}>{t.inviteByPhone}</button>
              <button type="button" aria-pressed={channel === "email"} onClick={() => { setChannel("email"); setInviteError(""); }}>{t.inviteByEmail}</button>
            </div>
            <div className="invite-input-row">
              <label className="sr-only" htmlFor="invite-target">{t.inviteTarget}</label>
              <input className="text-field" id="invite-target" autoComplete={channel === "phone" ? "tel" : "email"} inputMode={channel === "phone" ? "tel" : "email"} type="text" value={target} onChange={(event) => { setTarget(event.target.value); setInviteError(""); }} placeholder={channel === "phone" ? "+250 788 123 456" : "name@example.com"} required />
              <button className="button-primary" type="submit" disabled={isInviting}>{isInviting ? t.creatingInvitation : t.sendInvitation}<ArrowRight size={16} aria-hidden="true" /></button>
            </div>
          </form>
          {inviteError && <p className="form-error" role="alert">{inviteError}</p>}
          {inviteNotice && inviteUrl && <div className="invite-result"><div><strong>{inviteNotice}</strong><a href={inviteUrl}>{inviteUrl}</a></div><button className="icon-button" type="button" onClick={copyInvitation} title={isCopied ? t.copied : t.copyLink} aria-label={isCopied ? t.copied : t.copyLink}><Copy size={17} aria-hidden="true" /></button></div>}
          {invitations.length > 0 && <div className="invitation-list" aria-label={t.pendingInvitations}>{invitations.map((invitation) => <div className="invitation-row" key={invitation.id}><span>{invitation.invitee_phone ?? invitation.invitee_email}</span><small>{t.invitationExpires} {new Date(invitation.expires_at).toLocaleDateString(dateLocale)}</small><span className="status-badge">{t.pending}</span><button className="icon-button reject-button" type="button" title={t.revokeInvitation} aria-label={`${t.revokeInvitation}: ${invitation.invitee_phone ?? invitation.invitee_email}`} disabled={busyInvitationId === invitation.id} onClick={() => revokeInvitation(invitation.id)}><X size={16} aria-hidden="true" /></button></div>)}</div>}
          {!invitations.length && <p className="group-empty-inline">{t.noInvitations}</p>}
        </section>}

        <section className="group-section">
          <div className="group-section-heading"><div><h2>{t.groupMembers}</h2><p>{activeMembers.length} {t.memberCount.toLowerCase()}</p></div><Users size={20} aria-hidden="true" /></div>
          {activeMembers.length ? <div className="member-list">{activeMembers.map((member) => <div className="member-row" key={member.membership_id}>
            <span className="avatar">{member.full_name.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase()}</span>
            <span className="member-name"><strong>{member.full_name}</strong><small>{member.role === "GROUP_LEADER" ? t.leaderRole : t.memberRole}</small></span>
            <span className={`status-badge ${member.status.toLowerCase()}`}>{memberStatusLabel(member.status)}</span>
          </div>)}</div> : <div className="empty-state"><Users size={24} aria-hidden="true" /><strong>{t.noMembers}</strong></div>}
          {reviewError && <p className="form-error" role="alert">{reviewError}</p>}
        </section>

        {isLeader && <section className="group-section pending-section"><div className="group-section-heading"><div><h2>{t.pendingRequests}</h2><p>{pendingMembers.length}</p></div></div>{pendingMembers.length ? pendingMembers.map((member) => <div className="request-row" key={member.membership_id}><span>{member.full_name}</span><span className="member-actions"><button className="button-outline" type="button" disabled={busyMembershipId === member.membership_id} onClick={() => reviewRequest(member.membership_id, "REJECT")}>{t.reject}</button><button className="button-primary" type="button" disabled={busyMembershipId === member.membership_id} onClick={() => reviewRequest(member.membership_id, "APPROVE")}><Check size={15} aria-hidden="true" />{t.approve}</button></span></div>) : <p className="group-empty-inline">{t.noRequests}</p>}</section>}
      </section>
    </main>
  );
}