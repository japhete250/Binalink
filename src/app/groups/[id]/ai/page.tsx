import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { AiCommandCenter } from "@/components/ai-command-center";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const instant = false;

async function AiCommandContent({ params }: { params: Promise<{ id: string }> }) {
  await connection();
  const { id } = await params;
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/");
  const [{ data: membership }, { data: group }] = await Promise.all([
    supabase.from("group_members").select("role").eq("group_id", id).eq("user_id", user.id).eq("status", "ACTIVE").maybeSingle(),
    supabase.from("savings_groups").select("name").eq("id", id).maybeSingle(),
  ]);
  if (membership?.role !== "GROUP_LEADER") redirect(`/groups/${id}`);
  if (!group) redirect("/dashboard");
  return <AiCommandCenter groupId={id} groupName={group.name} />;
}

export default function AiCommandPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={
      <main className="dashboard-shell ai-command-shell">
        <section className="dashboard-main ai-command-page" aria-busy="true">
          <div className="group-section ai-chat">Loading Command Center...</div>
        </section>
      </main>
    }>
      <AiCommandContent params={params} />
    </Suspense>
  );
}
