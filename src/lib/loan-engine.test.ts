import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateAvailableCash,
  calculateMemberSavings,
  calculateShareOut,
  flatLoanPreview,
  reducingBalancePreview,
  rwf,
} from "./loan-engine.ts";

test("flat loan preview calculates exact RWF totals", () => {
  const preview = flatLoanPreview("100000", "2.5", 4);
  assert.equal(preview.interest, 10000n);
  assert.equal(preview.total, 110000n);
  assert.deepEqual(preview.monthlyInstallment, [27500n, 27500n, 27500n, 27500n]);
});

test("flat loan preview distributes rounding remainder exactly", () => {
  const preview = flatLoanPreview("10001", "1", 3);
  assert.equal(preview.monthlyInstallment.reduce((sum, value) => sum + value, 0n), preview.total);
});

test("reducing balance preview stays exact for RWF", () => {
  const preview = reducingBalancePreview("100000", "2.5", 4);
  assert.equal(preview.interest, 6250n);
  assert.equal(preview.total, 106250n);
});

test("ledger balances use integer arithmetic", () => {
  assert.equal(calculateMemberSavings([
    { debit: "0", credit: "50000" },
    { debit: "5000", credit: "0" },
  ]), 45000n);
  assert.equal(calculateAvailableCash([
    { debit: "70000", credit: "20000" },
  ]), 50000n);
});

test("share-out allocates profit and every RWF remainder exactly", () => {
  const result = calculateShareOut([
    { userId: "a", name: "A", savings: rwf("60000"), unpaidLoan: rwf("10000") },
    { userId: "b", name: "B", savings: rwf("40000"), unpaidLoan: rwf("0") },
  ], "10001");
  assert.equal(result.reduce((sum, member) => sum + member.proportionalProfit, 0n), 10001n);
  assert.equal(result.find((member) => member.userId === "a")?.finalPayout, 56001n);
  assert.equal(result.find((member) => member.userId === "b")?.finalPayout, 44000n);
});

test("share-out handles zero savings and debt exceeding savings", () => {
  const result = calculateShareOut([
    { userId: "a", name: "A", savings: rwf("10000"), unpaidLoan: rwf("20000") },
  ], "500");
  assert.equal(result[0].finalPayout, -9500n);
  assert.equal(result[0].proportionalProfit, 500n);
});
