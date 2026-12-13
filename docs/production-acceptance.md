# Business 24 Steps production acceptance

Status: NO-GO. Baseline 99bd513d30b061fb71833f4d68fd671fec5b4ed3. Development only; never apply Marketing OS migrations.

## Observed evidence
- Repository read/push/admin permissions reported true; dedicated branch created.
- Recursive main tree contains GBPrimePay membership UI, Supabase browser client, auth callback and protected layout, and Stripe live catalog; no Stripe API routes or SQL migrations found.
- AppContext persists plan, hours and state from browser into members. Existing RLS/column grants and create-charge edge function have not been verified. Do not assume exploitability or authorization.
- Legacy free/monthly/yearly IDs differ from free/growth/advanced; preserve existing paid entitlements until an explicit verified mapping is approved. Do not assume workspace tables exist.
- Tracked .env.production: inspect key names and classifications without logging values; rotate any exposed privileged secret if discovered.
- Vercel commit status successful at baseline, Cloudflare Pages config also present. Confirm authoritative host and exact SHA runtime.

## Release gates (all pending unless explicitly evidenced)
1. Identify isolated Supabase development project and capture schema, grants, RLS, edge functions, backup and verified restore. No production writes.
2. Confirm Stripe test and live catalog separately, tax treatment and currency. Test credentials only in development. Never expose privileged keys.
3. Authenticated Checkout using verified user identity, server-owned pricing and stable idempotency; fail closed for missing configuration; disable live checkout independently of UI.
4. Verify webhook raw body signature, mode, subscription/customer mapping and authoritative price; process event atomically with unique event ID; handle replay, out-of-order events, cancellation, payment failure and expiry. No client entitlement writes.
5. Customer portal restricted to authenticated owner. Verify two-user isolation, direct API privilege escalation denial, expired entitlement and existing paid membership preservation.
6. npm ci, lint, typecheck, build, dependency audit, automated regression and sandbox E2E with Stripe test webhook delivery. Record exact SHA and actual logs.
7. Backup/restore and rollback: retain prior deployment SHA, export affected DB schema/data securely, verify isolated restore, disable new checkout first, preserve payment ledger and reconcile events before rollback. Never blindly revert payment records.
8. Draft PR only; no merge, production deploy or live checkout until all gates pass and owner approves.

## Evidence limitations
No runtime tests, database migration, Stripe charges or backup executed in this change. This document is a release plan, not acceptance certification.
