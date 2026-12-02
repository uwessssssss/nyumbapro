# Making NyumbaPro permanent — PostgreSQL

Until now the app ran on an **in-memory database**: fast, zero-setup, and wiped
on every restart. This is the switch to real, persistent Postgres. Your data now
survives restarts, deploys, and crashes.

## How it decides

The backend checks for a connection string at startup:

- **Found** → uses PostgreSQL, creates the schema on first run, seeds the demo
  company once (the double-seed guard skips it thereafter).
- **Not found** → falls back to the in-memory DB, exactly as before.

So nothing breaks for someone who just wants a quick look — but the moment you
set a connection string, it's a real database.

It accepts **either** form:
- a `postgres://user:pass@host:5432/dbname` URL (what Neon, Render, Supabase and
  Heroku give you), or
- a native Npgsql `Host=...;Port=...;Database=...;Username=...;Password=...` string.

## Option A — hosted Postgres (recommended, ~2 minutes)

1. Create a free database. **Neon** (neon.tech) is the easiest — sign up, create
   a project, copy the connection string.
2. Give it to the backend as an environment variable:
   ```bash
   # Windows (PowerShell)
   $env:DATABASE_URL = "postgres://user:pass@ep-xxx.neon.tech/nyumbapro"

   # macOS / Linux
   export DATABASE_URL="postgres://user:pass@ep-xxx.neon.tech/nyumbapro"
   ```
   (Or paste it into `ConnectionStrings:Default` in `appsettings.json`.)
3. Run the backend:
   ```bash
   cd backend/src/NyumbaPro.Api
   dotnet run
   ```
   On first boot it builds every table and seeds the demo company. Watch for it
   coming up on the same port your frontend proxies to.

## Option B — local Postgres via Docker (one command)

```bash
docker compose up -d          # starts Postgres on localhost:5432
export DATABASE_URL="postgres://nyumba:nyumba@localhost:5432/nyumbapro"
cd backend/src/NyumbaPro.Api && dotnet run
```

The data lives in a named Docker volume and survives `docker compose down`.
Wipe it with `docker compose down -v`.

## Verifying it's persistent

1. Start the backend, sign in, add a property.
2. Stop the backend (Ctrl-C) and start it again.
3. The property is still there. On the in-memory DB it would have vanished.

## The frontend

No change. It talks to the backend over HTTP and never knew which database was
behind it. Run it the same way as always (`npm run dev`).

## When you change the data model later

Right now schema creation uses `EnsureCreated()` — it builds the tables from the
model on first run and does nothing thereafter. It does **not** alter an existing
schema. Once you're past the prototype and need to evolve tables without dropping
data, add EF Core **migrations**:

```bash
dotnet tool install --global dotnet-ef
dotnet ef migrations add InitialCreate
dotnet ef database update
```

Then swap `db.Database.EnsureCreated()` for `db.Database.Migrate()` in
`Program.cs`. Until then, `EnsureCreated` is the right, simplest tool.

## What did NOT need to change

Because this is EF Core, the swap was almost entirely one registration line:

- All **57 tenant-isolation query filters** work identically on Postgres — every
  one is a simple `x => x.TenantId == CurrentTenantId` with no navigation
  references (the pattern that would have broken).
- Every entity, every controller, every query is unchanged.
- File/photo `byte[]` columns map to Postgres `bytea`; list endpoints already
  project those bytes away, so browsing files never loads them.
- Every timestamp already used `DateTime.UtcNow` — no `Kind=Local` errors, which
  are the classic first thing to break on Npgsql.
