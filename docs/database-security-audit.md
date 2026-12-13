# Database security audit — 2026-12-13

Read-only inspection. Project Business Intelligent (vilpnuccpcxhathttzuh), matched to tracked environment URL. PostgreSQL 17, healthy. No development branches returned. No production writes.

Public members and billings exist; workspace_plan and workspace_members not found in inspected public schema. Policies allow own member select/insert/update and own billing select/insert; admin member update policy uses is_admin(). Effective authenticated INSERT and UPDATE column privileges are true for members.plan, hours, state, plan_expires_at and billings.status, paid_at, amount. Column grants alone do not bypass RLS; no exploit was attempted. P0: review payment integrity and eliminate browser authority over entitlement, including nested state. Preserve existing paid rights and reconcile ledger before migration.

Stripe connector exposes live account only; sandbox E2E blocked. Do not make live charges. No new DB branch without cost approval. Do not copy Marketing OS migrations. No actual backup/restore or negative runtime tests yet.

Remediation acceptance: verify actual constraints/defaults/triggers and legacy payment edge function, reproduce schema in isolated DB, revoke client billing writes and protected member column writes while retaining legitimate profile/progress operations, reconcile trusted historical rights, use server-owned entitlement and atomic webhook event ledger, test anonymous and two authenticated users, test expiry/replay/out-of-order events. Rollback must preserve ledger and existing paid membership. NO-GO until evidence complete.
