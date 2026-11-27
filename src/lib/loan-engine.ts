export type LoanPreview = {
  principal: bigint;
  interest: bigint;
  total: bigint;
  monthlyInstallment: bigint[];
};

export type ShareMember = {
  userId: string;
  name: string;
  savings: bigint;
  unpaidLoan: bigint;
};

export type MemberShare = ShareMember & {
  proportionalProfit: bigint;
  finalPayout: bigint;
};

function parseInteger(value: string | number | bigint): bigint {
  if (typeof value === "bigint") return value;
  const text = String(value).trim();
  if (!/^-?\d+$/.test(text)) throw new Error("RWF amounts must be whole integer values");
  return BigInt(text);
}

export function rwf(value: string | number | bigint): bigint {
  return parseInteger(value);
}

export function formatRwfInteger(value: string | number | bigint): string {
  const amount = parseInteger(value);
  const sign = amount < 0n ? "-" : "";
  return `${sign}RWF ${amount < 0n ? -amount : amount}`.replace(/(?<=\d)(?=(\d{3})+(?!\d))/g, ",");
}

export function flatLoanPreview(
  principalValue: string | number | bigint,
  monthlyRatePercentValue: string | number,
  monthsValue: number,
): LoanPreview {
  const principal = parseInteger(principalValue);
  const months = Number.isInteger(monthsValue) ? monthsValue : 0;
  if (principal <= 0n) throw new Error("Principal must be greater than zero");
  if (months <= 0) throw new Error("Months must be greater than zero");

  const rateText = String(monthlyRatePercentValue).trim();
  if (!/^\d+(?:\.\d{1,4})?$/.test(rateText)) throw new Error("Invalid interest rate");
  const [whole, fraction = ""] = rateText.split(".");
  const rateBasisPoints = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, "0"));
  const interest = (principal * rateBasisPoints * BigInt(months)) / 1000000n;
  const total = principal + interest;
  const baseInstallment = total / BigInt(months);
  const remainder = total % BigInt(months);
  const monthlyInstallment = Array.from({ length: months }, (_, index) =>
    baseInstallment + (BigInt(index) < remainder ? 1n : 0n),
  );

  return { principal, interest, total, monthlyInstallment };
}

export function reducingBalancePreview(
  principalValue: string | number | bigint,
  monthlyRatePercentValue: string | number,
  monthsValue: number,
): LoanPreview {
  const principal = parseInteger(principalValue);
  const months = Number.isInteger(monthsValue) ? monthsValue : 0;
  if (principal <= 0n) throw new Error("Principal must be greater than zero");
  if (months <= 0) throw new Error("Months must be greater than zero");

  const rateText = String(monthlyRatePercentValue).trim();
  if (!/^\d+(?:\.\d{1,4})?$/.test(rateText)) throw new Error("Invalid interest rate");
  const [whole, fraction = ""] = rateText.split(".");
  const rateBasisPoints = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, "0"));
  const averageBalanceFactor = BigInt(months + 1);
  const interest = (principal * rateBasisPoints * averageBalanceFactor) / 2000000n;
  const total = principal + interest;
  const baseInstallment = total / BigInt(months);
  const remainder = total % BigInt(months);

  return {
    principal,
    interest,
    total,
    monthlyInstallment: Array.from({ length: months }, (_, index) =>
      baseInstallment + (BigInt(index) < remainder ? 1n : 0n),
    ),
  };
}

export function calculateAvailableCash(
  ledgerEntries: Array<{ debit: string | number | bigint; credit: string | number | bigint }>,
): bigint {
  return ledgerEntries.reduce(
    (cash, entry) => cash + parseInteger(entry.debit) - parseInteger(entry.credit),
    0n,
  );
}

export function calculateMemberSavings(
  ledgerEntries: Array<{ debit: string | number | bigint; credit: string | number | bigint }>,
): bigint {
  return ledgerEntries.reduce(
    (savings, entry) => savings + parseInteger(entry.credit) - parseInteger(entry.debit),
    0n,
  );
}

export function calculateShareOut(
  members: ShareMember[],
  distributableProfitValue: string | number | bigint,
): MemberShare[] {
  const distributableProfit = parseInteger(distributableProfitValue);
  if (distributableProfit < 0n) throw new Error("Distributable profit cannot be negative");

  const totalSavings = members.reduce((sum, member) => sum + member.savings, 0n);
  if (totalSavings === 0n) {
    return members.map((member) => ({
      ...member,
      proportionalProfit: 0n,
      finalPayout: member.savings - member.unpaidLoan,
    }));
  }

  const allocations = members.map((member) => {
    const exactNumerator = member.savings * distributableProfit;
    const whole = exactNumerator / totalSavings;
    const remainder = exactNumerator % totalSavings;
    return { member, whole, remainder };
  });

  const allocated = allocations.reduce((sum, allocation) => sum + allocation.whole, 0n);
  let remaining = distributableProfit - allocated;
  const ranked = [...allocations].sort((left, right) =>
    left.remainder === right.remainder
      ? left.member.userId.localeCompare(right.member.userId)
      : left.remainder > right.remainder ? -1 : 1,
  );
  const extras = new Map<string, bigint>();
  let index = 0;
  while (remaining > 0n) {
    const allocation = ranked[index % ranked.length];
    extras.set(allocation.member.userId, (extras.get(allocation.member.userId) ?? 0n) + 1n);
    remaining -= 1n;
    index += 1;
  }

  return allocations.map(({ member, whole }) => {
    const proportionalProfit = whole + (extras.get(member.userId) ?? 0n);
    return {
      ...member,
      proportionalProfit,
      finalPayout: member.savings + proportionalProfit - member.unpaidLoan,
    };
  });
}
