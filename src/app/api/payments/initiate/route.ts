import { createSupabaseServerClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return NextResponse.json({ error: "Supabase is not configured" }, { status: 503 });
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: { contributionId?: string; provider?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.contributionId || !body.provider) {
    return NextResponse.json({ error: "Contribution and provider are required" }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("initiate_contribution_payment", {
    p_contribution_id: body.contributionId,
    p_provider: body.provider,
  });

  if (error) {
    return NextResponse.json({ error: "Unable to initiate payment" }, { status: 422 });
  }

  return NextResponse.json({ payment: Array.isArray(data) ? data[0] : null });
}
