import { redirect } from "next/navigation";
import { connection } from "next/server";
import { GroupManagement, type ContributionBoardEntry, type GroupCycle, type GroupDetails, type GroupDirectoryMember, type GroupInvitation } from "@/components/group-management";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function GroupPage({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");

  const { data: membership } = await supabase.from("group_members").select("role").eq("group_id", id).eq("user_id", user.id).eq("status", "ACTIVE").maybeSingle();
  if (!membership) redirect("/dashboard");

  const { data: group } = await supabase.from("savings_groups").select("id, name, description, group_type, contribution_amount, contribution_frequency, currency, start_date, end_date, status").eq("id", id).maybeSingle();
  if (!group) redirect("/dashboard");

  const isLeader = membership.role === "GROUP_LEADER";
  const currentTime = new Date().toISOString();
  const [directoryResult, invitationsResult, cyclesResult] = await Promise.all([
    supabase.rpc("get_group_member_directory", { p_group_id: id }),
    isLeader ? supabase.from("group_invitations").select("id, invitee_phone, invitee_email, expires_at, status").eq("group_id", id).eq("status", "PENDING").gt("expires_at", currentTime).order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
    supabase.from("savings_cycles").select("id, name, start_date, end_date, status").eq("group_id", id).in("status", ["ACTIVE", "UPCOMING"]).order("start_date", { ascending: true }).limit(5),
  ]);
  const cycleRows = (cyclesResult.data ?? []) as GroupCycle[];
  const cycle = cycleRows.find((candidate) => candidate.status === "ACTIVE") ?? cycleRows[0] ?? null;
  const contributionBoardResult = cycle ? await supabase.rpc("get_cycle_contribution_board", { p_cycle_id: cycle.id }) : { data: [] };

  return <GroupManagement
    group={group as GroupDetails}
    role={membership.role}
    members={(directoryResult.data ?? []) as unknown as GroupDirectoryMember[]}
    invitations={(invitationsResult.data ?? []) as unknown as GroupInvitation[]}
    cycle={cycle}
    contributionBoard={(contributionBoardResult.data ?? []) as unknown as ContributionBoardEntry[]}
  />;
}