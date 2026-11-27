import assert from "node:assert/strict";
import test from "node:test";
import { calculateUnpaidLoanBalance, fallbackTool } from "./ai-command-engine.ts";

test("unpaid loan balance subtracts partial payments once from their matching loans", () => {
  const balance = calculateUnpaidLoanBalance(
    [
      { id: "loan-a", repaymentAmount: 12000n },
      { id: "loan-b", repaymentAmount: 7000n },
    ],
    [
      { loanId: "loan-a", paidAmount: 2000n },
      { loanId: "loan-a", paidAmount: 1000n },
      { loanId: "loan-b", paidAmount: 7000n },
    ],
  );

  assert.equal(balance, 9000n);
});

test("unpaid loan balance never goes below zero", () => {
  assert.equal(
    calculateUnpaidLoanBalance(
      [{ id: "loan-a", repaymentAmount: 5000n }],
      [{ loanId: "loan-a", paidAmount: 6000n }],
    ),
    0n,
  );
});

test("summary phrasing from the command center examples maps to the financial report", () => {
  assert.equal(fallbackTool("Summarize group savings, loans, and cash").name, "group_summary");
});

test("savings questions in natural phrasing use the deterministic member report", () => {
  assert.equal(fallbackTool("how many amount of saving for each member").name, "total_savings_per_member");
  assert.equal(fallbackTool("How much did each member save?").name, "total_savings_per_member");
});
