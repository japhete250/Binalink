import { redirect } from "next/navigation";
import { ProfileForm } from "@/components/profile-form";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

export default async function ProfilePage() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");

  const { data: profile } = await supabase.from("users").select("full_name, email, phone, role, is_active").eq("id", user.id).maybeSingle();

  return <ProfileForm
    userId={user.id}
    fullName={profile?.full_name ?? user.user_metadata.full_name ?? ""}
    email={user.email ?? profile?.email ?? ""}
    phone={profile?.phone ?? user.phone ?? ""}
    role={profile?.role ?? "MEMBER"}
    isActive={profile?.is_active ?? true}
  />;
}