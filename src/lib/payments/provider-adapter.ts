import { createHmac, timingSafeEqual } from "node:crypto";

export type PaymentProvider = "MTN_MOMO" | "AIRTEL_MONEY" | "BANK_OF_KIGALI" | "MOCK";
export type NormalizedPaymentStatus =
  | "PENDING"
  | "PROCESSING"
  | "COMPLETED"
  | "FAILED"
  | "REVERSED";

export type PaymentCallback = {
  requestRef: string;
  callbackRef: string | null;
  status: NormalizedPaymentStatus;
  payload: Record<string, unknown>;
};

export type ProviderCallbackAdapter = {
  verify(rawBody: string, headers: Headers): boolean;
  normalize(payload: Record<string, unknown>): PaymentCallback;
};

function hmacSecretMatches(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader) return false;
  const normalized = signatureHeader.replace(/^sha256=/i, "").trim();
  if (!/^[a-f0-9]{64}$/i.test(normalized)) return false;

  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const receivedBuffer = Buffer.from(normalized, "hex");
  const expectedBuffer = Buffer.from(expected, "hex");
  return receivedBuffer.length === expectedBuffer.length && timingSafeEqual(receivedBuffer, expectedBuffer);
}

function callbackSecret(provider: PaymentProvider): string | null {
  const names: Record<PaymentProvider, string | undefined> = {
    MTN_MOMO: process.env.MTN_MOMO_CALLBACK_SECRET,
    AIRTEL_MONEY: process.env.AIRTEL_MONEY_CALLBACK_SECRET,
    BANK_OF_KIGALI: process.env.BANK_OF_KIGALI_CALLBACK_SECRET,
    MOCK: process.env.MOCK_PAYMENT_CALLBACK_SECRET,
  };
  return names[provider] ?? null;
}

function readString(payload: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function readNestedObject(payload: Record<string, unknown>, keys: string[]): Record<string, unknown> | null {
  for (const key of keys) {
    const value = payload[key];
    if (value && typeof value === "object" && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
  }
  return null;
}

function normalizeStatus(value: unknown): NormalizedPaymentStatus {
  const status = typeof value === "string" ? value.trim().toUpperCase().replace(/[\s-]+/g, "_") : "";
  if (["SUCCESS", "SUCCESSFUL", "PAID", "COMPLETED"].includes(status)) return "COMPLETED";
  if (["FAILED", "FAILURE", "DECLINED", "CANCELLED", "CANCELED"].includes(status)) return "FAILED";
  if (["REVERSED", "REFUND", "REFUNDED"].includes(status)) return "REVERSED";
  if (["PROCESSING", "IN_PROGRESS", "INITIATED", "PENDING"].includes(status)) return "PROCESSING";
  return "PENDING";
}

export function getProviderCallbackAdapter(provider: PaymentProvider): ProviderCallbackAdapter {
  return {
    verify(rawBody, headers) {
      const secret = callbackSecret(provider);
      if (!secret) return false;
      return hmacSecretMatches(rawBody, headers.get("x-signature"), secret);
    },
    normalize(payload) {
      const data = readNestedObject(payload, ["data", "payment", "transaction"]) ?? payload;
      const requestRef =
        readString(payload, ["requestRef", "request_ref", "externalReference", "external_reference"])
        ?? readString(data, ["requestRef", "request_ref", "externalReference", "external_reference"]);
      const callbackRef =
        readString(payload, ["callbackRef", "callback_ref", "providerTransactionId", "provider_transaction_id", "reference", "transactionId"])
        ?? readString(data, ["callbackRef", "callback_ref", "providerTransactionId", "provider_transaction_id", "reference", "transactionId"]);
      const rawStatus =
        readString(payload, ["status", "paymentStatus", "payment_status", "result"])
        ?? readString(data, ["status", "paymentStatus", "payment_status", "result"]);

      if (!requestRef) {
        throw new Error("Provider callback did not include a payment request reference");
      }
      return {
        requestRef,
        callbackRef,
        status: normalizeStatus(rawStatus),
        payload,
      };
    },
  };
}
