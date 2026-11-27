import { redirect } from "next/navigation";
import { InviteAcceptance } from "@/components/invite-acceptance";
import { createSupabaseServerClient } from "@/lib/supabase/server";

type InvitationData = {
  group_id: string;
  group_name: string;
  group_description: string;
  expires_at: string;
  invitation_status: string;
  membership_status: string | null;
};

export const instant = false;

export default async function InvitationPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect(`/?invite=${encodeURIComponent(token)}#sign-in`);

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect(`/?invite=${encodeURIComponent(token)}#sign-in`);

  const { data } = await supabase.rpc("get_group_invitation", { p_token: token });
  const invitation = (data as unknown as InvitationData[] | null)?.[0];
  if (!invitation) return <InviteAcceptance token={token} groupName="" groupDescription="" status="UNAVAILABLE" isAlreadyMember={false} />;

  const expired = invitation.invitation_status === "EXPIRED";
  const alreadyMember = invitation.membership_status === "ACTIVE";
  const joinRequestPending = invitation.membership_status === "PENDING";
  const unavailableMembership = invitation.membership_status === "SUSPENDED"
    || (invitation.invitation_status === "ACCEPTED" && invitation.membership_status === "LEFT");
  const status = unavailableMembership ? "UNAVAILABLE" : expired ? "EXPIRED" : invitation.invitation_status === "ACCEPTED" || alreadyMember || joinRequestPending ? "ACCEPTED" : "PENDING";

  return <InviteAcceptance token={token} groupName={invitation.group_name} groupDescription={invitation.group_description} expiresAt={invitation.expires_at} status={status} isAlreadyMember={alreadyMember} />;
}