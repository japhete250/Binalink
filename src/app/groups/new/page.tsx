import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { CreateGroupForm } from "@/components/create-group-form";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

async function CreateGroupContent() {
  await connection();
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  return <CreateGroupForm />;
}

export default function CreateGroupPage() {
  return (
    <Suspense fallback={<main className="profile-page" aria-busy="true"><section className="wizard-main"><div className="skeleton skeleton-title" /><div className="skeleton skeleton-panel" /></section></main>}>
      <CreateGroupContent />
    </Suspense>
  );
}