"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download, Send, Sparkles } from "lucide-react";

type CommandResponse = {
  answer: string;
  result: Record<string, unknown>;
  calculatedAt: string;
  toolName: string;
  dataLimitations?: string[];
  warning?: string;
};

const examplePrompts = [
  "Show each member's total savings",
  "Who has overdue repayments?",
  "Summarize group savings, loans, and cash",
  "Calculate a share-out using current profit",
];

const resultLabels: Record<string, string> = {
  totalSavings: "Total group savings",
  outstandingLoanPrincipal: "Outstanding loan principal",
  interestEarned: "Interest earned",
  penalties: "Penalties",
  cashAvailable: "Cash available",
  totalToShare: "Total to share",
  distributableProfit: "Distributable profit",
  estimatedMonthlyInterest: "Estimated monthly interest",
  interestRatePercent: "Monthly interest rate",
  name: "Member",
  totalSaved: "Total saved",
  activeLoan: "Active loan balance",
  interestPaid: "Interest paid",
  amountOwed: "Amount owed",
  savings: "Savings",
  unpaidLoan: "Unpaid loan balance",
  proportionalProfit: "Share of profit",
  finalPayout: "Final payout",
  activeMemberCount: "Active members",
};

const moneyFields = new Set([
  "totalSavings",
  "outstandingLoanPrincipal",
  "interestEarned",
  "penalties",
  "cashAvailable",
  "totalToShare",
  "distributableProfit",
  "estimatedMonthlyInterest",
  "totalSaved",
  "activeLoan",
  "interestPaid",
  "amountOwed",
  "savings",
  "unpaidLoan",
  "proportionalProfit",
  "finalPayout",
]);

function isStructuredAnswer(answer: string): boolean {
  try {
    const parsed: unknown = JSON.parse(answer);
    return typeof parsed === "object" && parsed !== null;
  } catch {
    return false;
  }
}

function displayResultValue(key: string, value: string | number): string {
  if (key === "interestRatePercent") return `${value}%`;
  if (!moneyFields.has(key)) return String(value);

  const text = String(value);
  if (!/^-?\d+$/.test(text)) return `${text} RWF`;
  return `${BigInt(text).toLocaleString("en-RW")} RWF`;
}

export function AiCommandCenter({ groupId, groupName }: { groupId: string; groupName: string }) {
  const [prompt, setPrompt] = useState("");
  const [lastCommand, setLastCommand] = useState("");
  const [response, setResponse] = useState<CommandResponse | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const resultDetails = response
    ? Object.entries(response.result).filter((entry): entry is [string, string | number] => {
        const [key, value] = entry;
        return key !== "members" && key !== "formula" && key !== "calculatedAt" && key !== "question" &&
          (typeof value === "string" || typeof value === "number");
      })
    : [];

  async function submit(event: FormEvent) {
    event.preventDefault();
    const command = prompt.trim();
    if (busy || command.length < 3) return;

    setBusy(true);
    setError("");
    setResponse(null);
    setLastCommand(command);
    try {
      const httpResponse = await fetch(`/api/groups/${groupId}/ai-command`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: command }),
      });
      const data = await httpResponse.json();
      if (!httpResponse.ok) throw new Error(data.error || "Command failed.");
      setResponse(data);
      setPrompt("");
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : "Command failed.");
    } finally {
      setBusy(false);
    }
  }

  function exportCsv() {
    if (!response) return;
    const members = response.result.members as Array<Record<string, unknown>> | undefined;
    if (!members?.length) return;
    const headers = Object.keys(members[0] ?? {});
    const lines = [
      headers.join(","),
      ...members.map((member) => headers.map((header) => `"${String(member[header] ?? "").replace(/"/g, '""')}"`).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${groupName.replace(/\W+/g, "-").toLowerCase()}-report.csv`;
    anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <main className="dashboard-shell ai-command-shell">
      <section className="dashboard-main loan-page ai-command-page">
        <Link className="form-back" href={`/groups/${groupId}`}><ArrowLeft size={16} />Back to group</Link>
        <div className="loan-page-heading">
          <div>
            <div className="section-topline">Leader Command Center</div>
            <h1>AI Command Center</h1>
            <p className="ai-page-subtitle">Ask anything about {groupName}: members, contributions, cycles, loans, repayments, payouts, or group rules.</p>
          </div>
          {response && Array.isArray(response.result.members) && response.result.members.length > 0 &&
            <button className="button-outline" type="button" onClick={exportCsv}><Download size={16} />Export CSV</button>}
        </div>
        <section className="group-section ai-chat" aria-label="AI command center">
          <div className="ai-guidance">
            <Sparkles size={20} aria-hidden="true" />
            <div>
              <strong>Ask a question about this group</strong>
              <p>Ask in your own words about this group. Answers use its records, and unsupported details are called out instead of guessed.</p>
            </div>
          </div>
          <div className="ai-examples" aria-label="Example questions">
            <span>Try asking</span>
            <div>
              {examplePrompts.map((example) =>
                <button key={example} type="button" disabled={busy} onClick={() => setPrompt(example)}>{example}</button>,
              )}
            </div>
          </div>
          {lastCommand && <div className="ai-conversation" aria-live="polite">
            <div className="ai-user-message">
              <span>You asked</span>
              <p>{lastCommand}</p>
            </div>
          </div>}
          {response && <div className="ai-result">
            {response.answer && !isStructuredAnswer(response.answer) && <div className="ai-answer">
              <div className="ai-answer-title"><Sparkles size={17} aria-hidden="true" /><strong>Summary</strong></div>
              <p>{response.answer}</p>
            </div>}
            {resultDetails.length > 0 && <dl className="ai-result-summary">
                {resultDetails.map(([key, value]) => <div key={key}>
                    <dt>{resultLabels[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase())}</dt>
                    <dd>{displayResultValue(key, value)}</dd>
                  </div>)}
              </dl>}
            {typeof response.result.question === "string" && <p className="ai-result-question">{response.result.question}</p>}
            {response.dataLimitations?.map((limitation) => <p className="ai-result-question" key={limitation}>{limitation}</p>)}
            {response.warning && <p className="ai-result-warning" role="status">{response.warning}</p>}
            {Array.isArray(response.result.members) && response.result.members.length > 0 && <div className="loan-table-wrap"><table className="loan-table">
              <thead><tr>{Object.keys((response.result.members as Array<Record<string, unknown>>)[0] ?? {}).map((header) => <th key={header}>{resultLabels[header] ?? header}</th>)}</tr></thead>
              <tbody>{(response.result.members as Array<Record<string, unknown>>).map((member, index) => <tr key={index}>{Object.keys(member).map((header) => <td key={header}>{typeof member[header] === "string" || typeof member[header] === "number" ? displayResultValue(header, member[header]) : "-"}</td>)}</tr>)}</tbody>
            </table></div>}
            {Array.isArray(response.result.members) && response.result.members.length === 0 && response.toolName === "overdue_loans" &&
              !response.dataLimitations?.length &&
              <p className="ai-result-question">No overdue repayments found.</p>}
            <p className="ai-calculated">Calculated at {new Date(response.calculatedAt).toLocaleString("en-RW")}</p>
            {typeof response.result.formula === "string" && <p className="ai-formula">{response.result.formula}</p>}
          </div>}
          {error && <p className="form-error" role="alert">{error}</p>}
          <form className="ai-input" onSubmit={submit}>
            <label className="ai-prompt-label" htmlFor="ai-command">Your question</label>
            <textarea
              id="ai-command"
              className="text-field ai-prompt"
              value={prompt}
              onChange={(event) => setPrompt(event.target.value)}
              disabled={busy}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  if (!busy && prompt.trim().length >= 3) event.currentTarget.form?.requestSubmit();
                }
              }}
              placeholder="For example: Show the total savings for each member"
              aria-describedby="ai-command-hint"
              maxLength={2000}
              rows={3}
            />
            <div className="ai-input-footer">
              <span id="ai-command-hint">Press Enter to send · Shift + Enter for a new line</span>
              <button className="button-primary" type="submit" disabled={busy || prompt.trim().length < 3}>
                <Send size={16} />{busy ? "Working..." : "Send command"}
              </button>
            </div>
          </form>
        </section>
        {response && <button className="button-outline ai-print" type="button" onClick={() => window.print()}>Export to PDF</button>}
      </section>
    </main>
  );
}
