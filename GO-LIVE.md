# NyumbaPro — go-live checklist

Audit of 2 Dec 2026. Fixed items are in git history; this file is what is left.

## 1 · Must do before the first real customer

- [ ] **Compile and run.** The audit environment had no .NET SDK or npm access, so none of the
      Dec 2026 fixes have been compiled. On Ubuntu:
      ```bash
      cd backend && dotnet build -warnaserror
      cd ../frontend && npm install && npm run build
      cd .. && ./check.sh && ./smoke-test.sh
      ```
- [ ] **Commit a lockfile.** There is no `package-lock.json`, so every build can pull different
      versions. Run `npm install` once and commit the lockfile.
- [ ] **Switch from `EnsureCreated` to EF migrations.** `EnsureCreated` builds the schema once and
      never changes it again. The first new column after launch will break production.
      ```bash
      dotnet tool install --global dotnet-ef
      cd backend/src/NyumbaPro.Api && dotnet ef migrations add Initial
      ```
      Then replace `db.Database.EnsureCreated()` with `db.Database.Migrate()` in Program.cs.
- [ ] **Set the environment** (see `.env.example`): `Jwt__SigningKey` (32+ random bytes),
      `DATABASE_URL`, `PLATFORM_ADMIN_EMAIL` / `PLATFORM_ADMIN_PASSWORD` (12+ chars),
      `Cors__Origins`, `Mpesa__CallbackSecret`, `SEED_DEMO=false`, `NEXT_PUBLIC_DEMO=false`.
- [ ] **HTTPS everywhere.** The login cookie is `Secure` outside Development, so login fails over plain http.
- [ ] **Backups.** Nightly `pg_dump`, plus one test restore.

## 2 · Decide (business, not code)

- [ ] **Trials never expire.** `TrialEndsAt` is stored and shown but nothing enforces it.
      Choose between read-only after expiry and a reminder banner only.
- [ ] **How you collect SaaS fees.** Today only the SuperAdmin can activate a plan (manually, after payment).
- [ ] **Custom charge types** (Settings → Charge types) are stored but never billed. Only Rent,
      Service charge, Water and Penalty go on invoices. Wire them in or hide the screen.

## 3 · Known limits (fine at launch)

- A manager's property access is baked into the login token. It refreshes on the next sign-in, not instantly.
- Rate limits and login lockout are in-memory per server. Move them to Redis if you run more than one API instance.
- Analytics and receivables still load the whole company's invoices per request. This is fine up
  to a few thousand units. Above that, move them to SQL aggregates.
