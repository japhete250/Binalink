import { normalizeRwandanPhone } from "./phone.ts";

export type InvitationChannel = "phone" | "email";

export function inferInvitationChannel(target: string, selectedChannel: InvitationChannel): InvitationChannel {
  const trimmedTarget = target.trim();
  if (trimmedTarget.includes("@")) return "email";
  if (normalizeRwandanPhone(trimmedTarget)) return "phone";
  return selectedChannel;
}
