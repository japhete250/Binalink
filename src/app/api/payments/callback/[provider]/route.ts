import { createClient } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { getProviderCallbackAdapter, type PaymentProvider } from "@/lib/payments/provider-adapter";

const providers = new Set<PaymentProvider>(["MTN_MOMO", "AIRTEL_MONEY", "BANK_OF_KIGALI", "MOCK"]);

export async function POST(request: NextRequest, context: { params: Promise<{ provider: string }> }) {
  const { provider: rawProvider } = await context.params;
  const provider = rawProvider.toUpperCase().replace(/-/g, "_") as PaymentProvider;
  if (!providers.has(provider)) {
    return NextResponse.json({ error: "Unsupported provider" }, { status: 404 });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceRoleKey) {
    return NextResponse.json({ error: "Payment reconciliation is not configured" }, { status: 503 });
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return NextResponse.json({ error: "Invalid callback body" }, { status: 400 });
  }

  const adapter = getProviderCallbackAdapter(provider);
  if (!adapter.verify(rawBody, request.headers)) {
    return NextResponse.json({ error: "Invalid callback signature" }, { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid callback JSON" }, { status: 400 });
  }

  let callback;
  try {
    callback = adapter.normalize(payload);
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Invalid callback payload" },
      { status: 400 },
    );
  }

  const supabase = createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.rpc("reconcile_payment", {
    p_request_ref: callback.requestRef,
    p_callback_ref: callback.callbackRef,
    p_status: callback.status,
    p_provider_payload: callback.payload,
  });

  if (error) {
    console.error("Payment reconciliation failed", error);
    return NextResponse.json({ error: "Payment reconciliation failed" }, { status: 422 });
  }

  return NextResponse.json({ reconciled: true, data });
}
