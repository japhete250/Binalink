function toMinorUnits(value: string): bigint {
  const [whole = "0", fraction = ""] = value.split(".");
  const sign = whole.startsWith("-") ? -1n : 1n;
  const absoluteWhole = whole.replace(/^-/, "");
  const minor = BigInt(absoluteWhole || "0") * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  return minor * sign;
}

export function sumMoney(values: string[]): string {
  const total = values.reduce((sum, value) => sum + toMinorUnits(value), 0n);
  const sign = total < 0n ? "-" : "";
  const absolute = total < 0n ? -total : total;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return fraction === "00" ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}

export function formatRwf(value: string | number | null | undefined): string {
  const [whole = "0", fraction = ""] = String(value ?? "0").split(".");
  const negative = whole.startsWith("-");
  const grouped = BigInt(whole.replace(/^-/, "") || "0").toLocaleString("en-US");
  const decimals = fraction.padEnd(2, "0").slice(0, 2);
  return `RWF ${negative ? "-" : ""}${grouped}${decimals === "00" ? "" : `.${decimals}`}`;
}

export function ledgerBalance(entries: { debit: string; credit: string }[]): string {
  const balance = entries.reduce((sum, entry) => sum + toMinorUnits(entry.credit) - toMinorUnits(entry.debit), 0n);
  const sign = balance < 0n ? "-" : "";
  const absolute = balance < 0n ? -balance : balance;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return fraction === "00" ? `${sign}${whole}` : `${sign}${whole}.${fraction}`;
}