# BinaLink

**Save Together. Grow Together.** A mobile-first ikimina platform for Rwandan savings groups.

This delivery covers Phase 1 (Supabase schema, RLS, and local seed data), Phase 2 (phone OTP authentication, profiles, and the member dashboard), Phase 3 (group creation, invitations, membership requests, and leader review), and Phase 4 (cycles, contribution reporting/confirmation, and double-entry ledger postings). Lending workflows, payouts, payment integrations, notifications, reports, and admin tools remain for the later review phases.

## Local setup

Requirements: Node.js 20.9 or newer, npm, Docker, and the Supabase CLI.

1. Install the JavaScript dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from your Supabase project.
3. Run `npx supabase start` and `npx supabase db reset` to apply migrations and load local-only sample data.
4. Configure Supabase Auth phone sign-in with an SMS provider or local test OTP.
5. Start the app with `npm run dev` and open `http://localhost:3000`.

## Search engine indexing

- Set `NEXT_PUBLIC_SITE_URL` to the canonical HTTPS origin of the deployed site (currently, `https://binalink-qt33.vercel.app`).
- The app publishes `/sitemap.xml` with its public homepage and `/robots.txt` to guide crawlers away from authenticated pages.
- After deployment, add and verify the site in [Google Search Console](https://search.google.com/search-console), then submit `https://binalink-qt33.vercel.app/sitemap.xml`. Indexing is controlled by Google and is not guaranteed.

The seed creates fictional users Aline Mukamana, Jean Claude Niyonsaba, Chantal Uwase, Emmanuel Habimana, and Diane Ingabire, along with `Twiteze Imbere` and `Abahuzabikorwa`. These accounts are local fixtures for OTP testing; the seed must not be used against production data.

Group invitation links are generated for sharing after selecting a phone number or email address. This phase does not send outbound SMS or email; that transport belongs to the later payment/notification provider work. Phone invitation links are bearer links, so share them only with the intended invitee. Email invitations can only be viewed and accepted by a Supabase account with that email verified. Accepting an invitation creates a join request that a group leader must approve.

To apply invitation changes to the hosted Supabase database, link the project with `npx supabase link --project-ref <project-ref>` and run `npx supabase db push`. Do not run `db reset` against production.

## Security and money

- Authentication uses Supabase phone OTP only; the app has no password storage.
- Only the public Supabase URL and anon key belong in `.env.local`. Service-role keys and payment credentials must remain server-side.
- User profiles are scoped to their owner. Group and financial records are protected by RLS and active group membership.
- A new account starts as `MEMBER`. Platform roles and group membership roles are separate; privileged role changes require trusted server operations.
- Money is stored as `NUMERIC(18,2)`. The UI keeps amounts as decimal strings and uses integer minor-unit arithmetic for totals.
- Completed ledger transactions require balanced, non-zero debit and credit entries at transaction commit. Confirmed financial records and audit logs are immutable.

## Loans

- Run migrations `202611210007_loans_v2.sql` and `202611210008_ai_command_center.sql` before using the loan or AI features.
- Leaders configure interest type, monthly interest, loan multiplier, repayment period, penalty, approvals, and repeat-loan rules under each group's **Loan settings** screen.
- Members apply at `/groups/{group-id}/loans/new`. The server validates membership, savings, available cash, repayment period, overdue loans, and repeat-loan settings.
- Flat interest is `principal × monthly rate × months / 100`. A reducing-balance estimate uses `principal × monthly rate × (months + 1) / 200`.
- For the hosted app, link the Supabase project and run `npx supabase db push` so the loan RPCs and the schema-cache refresh migration are installed.
- Monthly repayment installments are distributed with exact RWF integer rounding; the final installment absorbs the remainder.
- A leader decision is a separate immutable approval record. Approval becomes final only after the configured threshold. The applicant cannot approve or reject their own loan.
- Members can submit repayments for leader confirmation; leaders can also record confirmed repayments directly.

## AI Command Center

- Only active `GROUP_LEADER` members can open `/groups/{group-id}/ai`.
- Deterministic reports (member savings, overdue repayments, group summaries, share-outs, and interest scenarios) run from the group's records without an AI provider. Set `GEMINI_API_KEY` to enable free-form group questions. Set `GEMINI_MODEL` optionally; the default and automatic fallback are `gemini-3.5-flash-lite`.
- Group leaders can ask free-form questions about their group's members, contributions, cycles, loans, repayments, payouts, and settings. The server verifies leader access, builds a context from only that group, and asks Gemini to answer from those records rather than a fixed list of commands.
- Common financial reports are computed by the deterministic server engine using exact integer-RWF arithmetic. The AI should state when the provided records do not answer a question rather than inventing facts or financial values.
- Share-out formula: `member payout = member savings + (member savings / total member savings × distributable profit) - unpaid loan balance`.
- Distributable profit includes interest from fully paid loan installments only. Partially paid installments do not separate principal from interest in stored repayment records, so the dashboard reports that limitation and excludes their interest from profit. Remaining RWF units use deterministic largest-remainder allocation, so payouts and profit allocation reconcile exactly.
- CSV export downloads the current result table. PDF export uses the browser print dialog.
- Commands and engine results are logged through `log_ai_command` for audit purposes.

## Loan and AI assumptions

- Rwanda francs are whole-number values; decimals are not used in loan and command-center calculations.
- Flat loans charge interest once across the configured months. Reducing-balance is an estimate based on average outstanding principal and can be replaced by an amortization schedule later.
- Loan approval "majority" means more than half of active leaders; fixed-count mode requires the configured leader count.
- A member with any overdue schedule cannot apply again, regardless of the repeat-loan setting.
- Share-out is an on-demand calculation and does not execute a payout until a separate confirmed money-movement workflow is added.
- AI providers receive the selected group's relevant records and member names to answer questions. Phone numbers, email addresses, internal IDs, and data from unrelated groups are not sent.