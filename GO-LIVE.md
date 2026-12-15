# NyumbaPro — go-live checklist

Audit of 2 Dec 2026. Fixed items are in git history; this file is what is left.

## 1 · Must do before the first real customer

- [x] **Compiles and runs on PostgreSQL.** CI (`.github/workflows/ci.yml`) on every push: backend + frontend
      build, API on Postgres 16, `smoke-test.sh` (205 checks, every role), live subscription-lock test,
      upgrade of a pre-migration database, and a browser audit of 114 page views (9 roles × desktop/phone:
      crashes, console errors, failed calls, login bounces, phone overflow). Results: `ci-results` branch.
- [x] **Lockfile committed** (`frontend/package-lock.json`, Next 14.2.35).
- [x] **EF migrations.** `Data/Migrations/*_Initial`. Startup runs `DatabaseBootstrap.Migrate`, which also
      adopts databases made by the old `EnsureCreated()` (tested in CI). Next schema change:
      `cd backend/src/NyumbaPro.Api && dotnet ef migrations add <Name> -o Data/Migrations` and commit.
- [ ] **Look at it as a human once.** The robot checks that pages work, not that they make sense to a
      landlord. Screenshots of every page are on the `ci-results` branch under `screens/`.
- [ ] **Set the environment** (see `.env.example`): `Jwt__SigningKey` (32+ random bytes),
      `DATABASE_URL`, `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD` (12+ chars),
      `Cors__Origins`, `Mpesa__CallbackSecret`, `SEED_DEMO=false`, `NEXT_PUBLIC_DEMO=false`.
- [ ] **HTTPS everywhere.** The login cookie is `Secure` outside Development, so login fails over plain http.
- [ ] **Backups.** Nightly `pg_dump`, plus one test restore.

## 2 · How subscriptions work (decided 3 Dec 2026)

- **Trial ends → read-only.** Staff can still log in, view everything and export. Tenant and owner
  portals and M-Pesa rent callbacks keep working. Only staff edits return 402 until payment.
- **Paid plans get 7 days' grace** after the period end, then go read-only the same way.
- **Payment = Paybill + manual confirm.** The company pays your `PLATFORM_PAYBILL` and types the
  M-Pesa code on Settings → Subscription. You check your statement, then Platform → Companies →
  company → **Confirm** (+1 month, counted from the old end date if they paid early).
- **Custom charge types are billed.** Every recurring type with an amount goes on every invoice.
  VAT-able ones get a separate VAT line (posted to VAT payable, not income). Water, VAT and custom
  charges are excluded from owner payouts.

## 3 · Known limits (fine at launch)

- Advance rent shows as a NEGATIVE Accounts receivable (1100) on the ledger instead of a
  "Tenant prepayments" liability. Totals are right; the balance-sheet presentation is not.

- A manager's property access is baked into the login token. It refreshes on the next sign-in, not instantly.
- Rate limits and login lockout are in-memory per server. Move them to Redis if you run more than one API instance.
- Analytics and receivables still load the whole company's invoices per request. This is fine up
  to a few thousand units. Above that, move them to SQL aggregates.
