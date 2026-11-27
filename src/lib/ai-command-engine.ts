import { calculateShareOut } from "./loan-engine.ts";

export type CommandMember = {
  userId: string;
  name: string;
  savings: bigint;
  unpaidLoan: bigint;
  overdueLoan: bigint;
  interestPaid: bigint;
  penalties: bigint;
};

export type CommandSnapshot = {
  groupId: string;
  calculatedAt: string;
  members: CommandMember[];
  totalSavings: bigint;
  outstandingLoanPrincipal: bigint;
  interestEarned: bigint;
  penalties: bigint;
  cashAvailable: bigint;
  distributableProfit: bigint;
};

export function calculateUnpaidLoanBalance(
  loans: readonly { id: string; repaymentAmount: bigint }[],
  schedules: readonly { loanId: string; paidAmount: bigint }[],
): bigint {
  const paidByLoan = new Map<string, bigint>();
  for (const schedule of schedules) {
    paidByLoan.set(schedule.loanId, (paidByLoan.get(schedule.loanId) ?? 0n) + schedule.paidAmount);
  }

  return loans.reduce((total, loan) => {
    const remaining = loan.repaymentAmount - (paidByLoan.get(loan.id) ?? 0n);
    return total + (remaining > 0n ? remaining : 0n);
  }, 0n);
}

export function fallbackTool(
  prompt: string,
  memberNames: readonly string[] = [],
): { name: string; args: Record<string, unknown> } {
  const text = prompt.toLowerCase();
  if (/\boverdue|past due|late repayment\b/.test(text)) return { name: "overdue_loans", args: {} };
  if (/share.?out|payout|distribution/.test(text)) return { name: "share_out", args: {} };
  if (/how many members|member count|number of members/.test(text)) return { name: "group_member_count", args: {} };
  if (/list members|who are the members|member roster/.test(text)) return { name: "group_member_list", args: {} };
  if (/total savings per member|member savings|each member.{0,40}\b(save|saved|saving|savings)\b|\bsavings?\b.{0,40}\b(for|each|every|per)\s+member\b/.test(text)) {
    return { name: "total_savings_per_member", args: {} };
  }
  if (/interest.*(scenario|if|raise|change)|what if/.test(text)) {
    const match = text.match(/(\d+(?:\.\d+)?)\s*%/);
    return { name: "interest_scenario", args: { interestRatePercent: match ? Number(match[1]) : 3 } };
  }
  const mentionedMember = memberNames.find((name) => text.includes(name.toLowerCase()));
  if (mentionedMember && /report|savings|saved|loan|owe|balance|contribution/.test(text)) {
    return { name: "member_report", args: { member: mentionedMember } };
  }
  if (/group summary|summari[sz](e|ing)|financial summary|overall totals|cash available|group.{0,30}(savings|loans?|cash)/.test(text)) {
    return { name: "group_summary", args: {} };
  }
  return { name: "group_question", args: {} };
}

function exact(value: bigint): number | string {
  return value.toString();
}

export function executeCommandTool(
  snapshot: CommandSnapshot,
  name: string,
  args: Record<string, unknown>,
) {
  if (name === "group_member_count") {
    return { activeMemberCount: snapshot.members.length };
  }
  if (name === "group_member_list") {
    return { members: snapshot.members.map((member) => ({ name: member.name })) };
  }
  if (name === "total_savings_per_member") {
    return {
      calculatedAt: snapshot.calculatedAt,
      members: snapshot.members.map((member) => ({
        name: member.name,
        totalSaved: exact(member.savings),
      })),
      totalSavings: exact(snapshot.totalSavings),
    };
  }
  if (name === "group_summary") {
    return {
      calculatedAt: snapshot.calculatedAt,
      totalSavings: exact(snapshot.totalSavings),
      outstandingLoanPrincipal: exact(snapshot.outstandingLoanPrincipal),
      interestEarned: exact(snapshot.interestEarned),
      penalties: exact(snapshot.penalties),
      cashAvailable: exact(snapshot.cashAvailable),
      totalToShare: exact(snapshot.distributableProfit),
    };
  }
  if (name === "share_out") {
    const allocations = calculateShareOut(
      snapshot.members.map((member) => ({
        userId: member.userId,
        name: member.name,
        savings: member.savings,
        unpaidLoan: member.unpaidLoan,
      })),
      snapshot.distributableProfit,
    ).map((member) => ({
      name: member.name,
      savings: exact(member.savings),
      unpaidLoan: exact(member.unpaidLoan),
      proportionalProfit: exact(member.proportionalProfit),
      finalPayout: exact(member.finalPayout),
    }));
    return {
      calculatedAt: snapshot.calculatedAt,
      formula: "final payout = savings + ((member savings / total savings) x distributable profit) - unpaid loan balance",
      distributableProfit: exact(snapshot.distributableProfit),
      members: allocations,
    };
  }
  if (name === "overdue_loans") {
    return {
      calculatedAt: snapshot.calculatedAt,
      members: snapshot.members
        .filter((member) => member.overdueLoan > 0n)
        .map((member) => ({ name: member.name, amountOwed: exact(member.overdueLoan), penalties: exact(member.penalties) })),
    };
  }
  if (name === "member_report") {
    const requested = String(args.member ?? "").toLowerCase();
    const member = snapshot.members.find((candidate) => candidate.name.toLowerCase().includes(requested));
    if (!member) return { question: "Could not identify that member. Please provide a full or exact member name." };
    return {
      calculatedAt: snapshot.calculatedAt,
      name: member.name,
      totalSaved: exact(member.savings),
      activeLoan: exact(member.unpaidLoan),
      interestPaid: exact(member.interestPaid),
      penalties: exact(member.penalties),
    };
  }
  if (name === "interest_scenario") {
    const rateText = String(args.interestRatePercent ?? "");
    if (!/^\d+(?:\.\d{1,4})?$/.test(rateText)) return { question: "Please provide a valid non-negative interest rate." };
    const [whole, fraction = ""] = rateText.split(".");
    const rateBasisPoints = BigInt(whole) * 10000n + BigInt(fraction.padEnd(4, "0"));
    const rate = Number(rateText);
    const impact = snapshot.outstandingLoanPrincipal * rateBasisPoints / 1000000n;
    return {
      calculatedAt: snapshot.calculatedAt,
      interestRatePercent: rate,
      outstandingLoanPrincipal: exact(snapshot.outstandingLoanPrincipal),
      estimatedMonthlyInterest: exact(impact),
    };
  }
  return { question: "Please clarify whether you want savings, loans, overdue loans, share-out, or a member report." };
}
