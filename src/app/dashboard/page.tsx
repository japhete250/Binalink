import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { DashboardView, type DashboardContribution, type DashboardGroup, type DashboardLoanRequest } from "@/components/dashboard-view";
import { ledgerBalance } from "@/lib/money";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { translate } from "@/i18n/translations";

type MembershipRecord = {
  role: string;
  savings_groups: { id: string; name: string; description: string; contribution_amount: string; currency: string; group_type: string; contribution_frequency: string } | null;
};
type ContributionRecord = { amount: string; status: string; due_date: string };
type LedgerRecord = { debit: string; credit: string };
type InvitationRecord = { id: string; token: string; created_at: string };
type LoanRequestRecord = { id: string; group_id: string; principal: string };

export const instant = false;

export default async function DashboardPage() {
  await connection();
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    const t = translate("rw");
    return <main className="setup-notice"><div><Link className="brand" href="/"><span className="brand-mark light">b</span><span>{t.brand}</span></Link><h1>{t.noSupabase}</h1><p>{t.noSupabaseText}</p><Link className="button-primary" href="/">{t.returnHome}</Link></div></main>;
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");

  const currentTime = new Date().toISOString();
  const [profileResult, groupsResult, upcomingResult, recentResult, loansResult, ledgerResult] = await Promise.all([
    supabase.from("users").select("full_name, phone").eq("id", user.id).maybeSingle(),
    supabase.from("group_members").select("role, savings_groups(id, name, description, contribution_amount, currency, group_type, contribution_frequency)").eq("user_id", user.id).eq("status", "ACTIVE"),
    supabase.from("contributions").select("amount, status, due_date").eq("user_id", user.id).eq("status", "PENDING").order("due_date", { ascending: true }).limit(3),
    supabase.from("contributions").select("amount, status, due_date").eq("user_id", user.id).eq("status", "CONFIRMED").order("paid_at", { ascending: false }).limit(3),
    supabase.from("loans").select("id", { count: "exact", head: true }).eq("borrower_id", user.id).eq("status", "DISBURSED"),
    supabase.from("ledger_entries").select("debit, credit").eq("account_code", `MEMBER_SAVINGS:${user.id}`),
  ]);

  const invitationQueries = [
    ...(user.phone ? [supabase.from("group_invitations").select("id, token, created_at").eq("invitee_phone", user.phone)] : []),
    ...(user.email ? [supabase.from("group_invitations").select("id, token, created_at").eq("invitee_email", user.email.toLowerCase())] : []),
  ].map((query) => query.eq("status", "PENDING").gt("expires_at", currentTime).order("created_at", { ascending: false }).limit(10));
  const invitationResults = await Promise.all(invitationQueries);
  const invitationError = invitationResults.find((result) => result.error)?.error;
  if (invitationError) {
    console.error("Dashboard invitation lookup failed", invitationError);
    throw invitationError;
  }
  const invitations = Array.from(
    new Map(
      invitationResults
        .flatMap((result) => (result.data ?? []) as InvitationRecord[])
        .map((invitation) => [invitation.id, invitation]),
    ).values(),
  ).sort((left, right) => right.created_at.localeCompare(left.created_at)).slice(0, 10);

  const memberships = (groupsResult.data ?? []) as unknown as MembershipRecord[];
  const groups: DashboardGroup[] = memberships.flatMap((membership) => membership.savings_groups ? [{
    id: membership.savings_groups.id, name: membership.savings_groups.name, description: membership.savings_groups.description,
    contributionAmount: membership.savings_groups.contribution_amount, currency: membership.savings_groups.currency,
    groupType: membership.savings_groups.group_type, contributionFrequency: membership.savings_groups.contribution_frequency, role: membership.role,
  }] : []);
  const leaderGroups = groups.filter((group) => group.role === "GROUP_LEADER");
  let loanRequests: DashboardLoanRequest[] = [];
  if (leaderGroups.length) {
    const loanRequestsResult = await supabase
      .from("loans")
      .select("id, group_id, principal")
      .in("group_id", leaderGroups.map((group) => group.id))
      .eq("status", "PENDING")
      .order("requested_at", { ascending: false })
      .limit(10);
    if (loanRequestsResult.error) {
      console.error("Dashboard loan request lookup failed", loanRequestsResult.error);
      throw loanRequestsResult.error;
    }
    const groupNames = new Map(leaderGroups.map((group) => [group.id, group.name]));
    loanRequests = ((loanRequestsResult.data ?? []) as LoanRequestRecord[]).map((loan) => ({
      id: loan.id,
      groupId: loan.group_id,
      groupName: groupNames.get(loan.group_id) ?? "",
      amount: loan.principal,
    }));
  }
  const contributions = [
    ...((upcomingResult.data ?? []) as unknown as ContributionRecord[]),
    ...((recentResult.data ?? []) as unknown as ContributionRecord[]),
  ];
  const contributionView: DashboardContribution[] = contributions.map((item) => ({ amount: item.amount, status: item.status, dueDate: item.due_date }));
  const ledgerEntries = (ledgerResult.data ?? []) as unknown as LedgerRecord[];

  let nextPayout: { groupName: string; amount: string; scheduledAt: string } | null = null;
  if (groups.length) {
    const payoutResult = await supabase.from("payouts").select("amount, scheduled_at, savings_groups(name)").in("group_id", groups.map((group) => group.id)).in("status", ["SCHEDULED", "PENDING"]).gte("scheduled_at", currentTime).order("scheduled_at").limit(1).maybeSingle();
    const payout = payoutResult.data as unknown as { amount: string; scheduled_at: string; savings_groups: { name: string } | null } | null;
    if (payout) nextPayout = { amount: payout.amount, scheduledAt: payout.scheduled_at, groupName: payout.savings_groups?.name ?? "" };
  }

  return <DashboardView
    fullName={profileResult.data?.full_name ?? user.user_metadata.full_name ?? translate("rw").defaultMember}
    phone={profileResult.data?.phone ?? user.phone ?? ""}
    groups={groups}
    totalSaved={ledgerBalance(ledgerEntries)}
    activeLoanCount={loansResult.count ?? 0}
    contributions={contributionView}
    nextPayout={nextPayout}
    invitations={invitations}
    loanRequests={loanRequests}
    currentTime={currentTime}
  />;
}