# NyumbaPro — Multi-Tenant Property Management for Kenya

One platform, **four different products behind one login**: staff operations,
an accountant's workspace, a resident portal, and a diaspora landlord's
statement. Built for how Kenyan rent is actually paid — cash at the office,
Till, agent and Paybill — on top of a real double-entry ledger with month-end
close. Real JWT auth with role protection on both sides, KRA eTIMS to-contract
with a simulator, and cross-role workflows (maintenance, notices, tenant
payment reports) that connect them.

## Run it

```bash
docker compose up --build
```

- App:     **http://localhost:3000** (redirects to /login)
- Swagger: **http://localhost:8080/swagger**

First boot compiles both containers — give it a few minutes. If anything
errors, the first lines of console output identify the exact problem.

> **Upgrading an existing Postgres database?** The schema is created with
> `EnsureCreated()`, which builds a database once and never alters it. This
> release adds a table (`PaymentClaims`) and two columns on `CompanySettings`
> (`MpesaTill`, `CashOfficeNote`). On a dev database, drop and recreate it:
> `docker compose down -v && docker compose up --build`. For a database with
> real data, add EF migrations first (`dotnet ef migrations add Initial`) and
> switch `EnsureCreated()` to `Migrate()` in `Program.cs`.

## How money comes in

| Way the tenant pays | Where it's recorded | Who confirms |
|---|---|---|
| Cash at the office | **Cash desk** (`/collect`) — search the tenant, see the balance, record with a receipt no. | Admin / Accountant |
| Till, agent, Send Money, bank | Tenant taps **"I've paid"** in the portal and enters the code → **Accounting → tenant payments to confirm** | Admin / Accountant, one click |
| Same, keyed by staff | Cash desk, or **Record payment** on the tenant's page | Admin / Accountant |
| Paybill with C2B callback | Auto-matched by account reference; unmatched lands in the M-Pesa queue | Automatic / Accountant |

Every manual path runs the same two guards: a transaction code already on the
books is refused (with whose it is), and nothing can be dated into a closed
month. The balance on the tenant list, the tenant's page, the portal's
"You owe" and the statement all come from one allocation engine.

## Log in

Five seeded users, all password **`Password123!`** — or just tap the role
chips on the login screen:

| Chip | Email | Lands on |
|------|-------|----------|
| Admin | admin@acacia.co.ke | Operations command center (everything) |
| Accountant | accountant@acacia.co.ke | Operations + Accounting workspace |
| Manager · Kileleshwa | manager@acacia.co.ke | Operations — sees ONLY Kileleshwa Heights |
| Manager · Westlands | james@acacia.co.ke | Operations — sees ONLY Westlands Court |
| Tenant | mary@example.co.ke | Resident portal (her home only) |
| Owner | susan@example.com | Landlord statement (her units only) |

## The 5-minute demo script

1. **Login screen** — point out the role chips: one platform, four front doors.
2. **Admin** → the ops command center: unit board (every door live — green
   let, red vacant), KPIs, and the "Needs attention" rail. Post a notice
   ("Water off Saturday") from the Noticeboard.
3. **Accounting** tab → the books: net-collected hero with the reconciliation
   meter, unmatched M-Pesa money in amber. **Match** a payment, issue an
   **eTIMS** invoice (control code returned), check the Arrears tab.
4. **Sign out → Tenant chip (Mary)** — a completely different product: warm,
   mobile-first. Her balance, the notice you just posted 📌, **Pay rent**
   (fires a real Daraja STK push with sandbox keys), and **Report an issue**
   ("Kitchen tap leaking").
5. **Sign out → Admin** — Mary's report is on the attention rail. Assign
   **John Otieno (Plumbing)** from the Maintenance panel, mark done.
6. **Sign out → Owner chip (Susan)** — the diaspora landlord's statement:
   "Lands in your account: KES 28,800 ≈ £175", the payout waterfall
   (gross → 10% fee → net), her occupancy, the vacancy-loss nudge.

## The scoping demo (blueprint v3's headline)

Log in as **manager@acacia.co.ke** — the unit board shows only Kileleshwa
Heights. Sign out, log in as **james@acacia.co.ke** — only Westlands Court.
Same role, different worlds: the JWT carries each manager's assigned property
ids, and every query on the server filters by them (fail-closed — a manager
with no assignments sees nothing). Admin assigns managers per property on the
Properties page; reassignment takes effect at the manager's next login.

## Separation is enforced at three layers

- **Backend:** every controller is `[Authorize(Roles="…")]` — a Tenant calling
  a staff API gets 403 regardless of what the UI shows.
- **Middleware:** the frontend reads the JWT cookie and redirects away from
  pages a role can't see (fail-closed on bad tokens).
- **Data:** portal queries are scoped by the `record_id` claim — Mary and
  Susan can only ever query their own rows.

## Two more machines worth showing

- **Company settings (Admin → Settings):** billing cycle day, grace period, and
  the penalty rule (percent or fixed) are configuration, not code. Change the
  penalty to Fixed 500, run billing + penalties, and the invoice lines obey.
- **C2B auto-matching (Collect → Incoming Paybill):** simulate a tenant paying
  the Paybill on their own. Account ref "B-205" auto-matches by unit; a known
  phone with a wrong ref matches by payer; garbage refs park in the
  **M-Pesa queue** in Accounting → Reconciliation, where one dropdown resolves
  them to a tenant.

## The leasing & lifecycle features

- **Leasing pipeline (Leasing tab):** vacant units → add a lead (optionally via a
  broker) → **Convert** in one tap, which creates the tenant, an active lease, a
  held security deposit, and the broker's commission all at once.
- **Move-out (Tenants → Move out):** previews deposits held minus outstanding
  arrears, then settles — refunding the balance or applying deposits to the debt,
  and queuing a WhatsApp confirmation.
- **5-level debt ladder (Reports → Escalate debt):** L1/L2 queue WhatsApp
  reminders, L3 readies a demand letter, L4 notifies the Director, L5 needs
  explicit Admin/Director **eviction approval**.
- **Multi-company login:** susan@example.com belongs to two companies (Owner at
  Acacia, Director at Baobab) — logging in shows a company picker.
- **KYC** badges per tenant, **blocks** shown on the unit board, and every
  WhatsApp the system would send is logged under **Settings → Outbound messages**.

## Frontend — every feature, role-separated

New staff pages, each gated in middleware AND in the nav (a "More ▾" menu holds
the secondary tools, showing only what your role may use):

| Page | Roles | What |
|------|-------|------|
| /property-ops | Admin, Manager | Inspections + key register (property-scoped) |
| /finance | Admin, Accountant, Director | Write-offs, credit notes, owner payouts — approve buttons render only for approver roles |
| /compliance | Admin, Accountant | Blacklist (Admin add/remove), notice templates, insurance & budgets |
| /audit | Admin, Accountant, Director | The audit trail |

Separation is enforced twice: middleware redirects on the route, and the nav
only renders links a role may follow. Approve/reject actions inside /finance are
additionally hidden unless you're Admin or Director.

## Smoke test (run it after every change)

With the stack running, `./smoke-test.sh` drives every role through the key
workflows — login, billing run, C2B matching, Manager scoping (including
leak checks), the one-Accountant rule, portals, the multi-company picker,
and tax summaries — and prints a green/red scorecard. It's your regression
net: if it's all green, the machine works.

## Platform modules (ported from the companion build)

- **Self-serve signup** (`/signup`, public): company + admin + 14-day trial in
  one shot, with a plan picker (Starter 2,500 / Growth 6,500 / Agency 15,000
  KES/mo). **Token invites**: Admin creates them under Settings → Team invites;
  the invitee opens `/accept-invite?token=…` and sets a password.
- **Subscriptions & quotas**: the plan's unit limit is enforced where units are
  born — hit it and unit creation returns 402 with an upgrade prompt. Settings
  shows the quota bar and one-click plan switching.
- **Kenya rental tax** (Finance → Owner tax): MRI at 7.5% with the
  288k–15M annual regime band, resident (10%, credit) vs non-resident (30%,
  final) withholding, the 20th-of-following-month due date, and draft MRI
  returns per owner. Indicative only — a registered tax agent confirms.
- **Kenya DPA 2019 consent** (tenant detail): records the exact scope wording
  shown, the method, and the date — the thing that makes consent defensible.

## Role-based navigation & separation

Every screen is gated at three layers that agree with each other: the NavBar
only shows links a role may use, the middleware blocks direct URL access, and
each backend endpoint enforces `[Authorize(Roles=...)]`. The matrix:

| Screen | Admin | Manager | Accountant | Director |
|---|---|---|---|---|
| Operations dashboard | ✓ | ✓ | ✓ | → Analytics |
| Accounting | ✓ | | ✓ | |
| Properties / Tenants / Leasing | ✓ | ✓ | ✓ | |
| Reports / Analytics | ✓ | ✓ | ✓ | ✓ |
| Payments / Collect | ✓ | ✓ | ✓ | |
| Inspections & keys | ✓ | ✓ | | |
| Write-offs & payouts | ✓ | | ✓ | ✓ |
| Blacklist & templates | ✓ | | ✓ | |
| Audit trail | ✓ | | ✓ | ✓ |
| Settings | ✓ | | | |

Owner → `/owner` only. Tenant → `/portal` only. Managers are further scoped to
their assigned properties within every screen they can see.

## Blueprint schema — complete

All 39 blueprint entities now exist (§4): identity, property hierarchy with
Blocks, the full billing chain (ChargeType, UnitCharge, Invoice, InvoiceLine,
PaymentAllocation, Deposit, WaterReading), leasing (Vacancy, Broker, Lead,
Commission, VacancyBrokerAssignment), property ops (Inspection, KeyRegister,
MaintenancePhoto), comms (Notice, NoticeTemplate, OutboundMessage), and the
financial-integrity layer with **create→approve separation of duties**:
WriteOff, CreditNote, OwnerPayout, plus a real **AuditLog** that records every
reversal, write-off and approval. See `/audit` (Admin/Accountant/Director).

Honest note: a few entities are modelled pragmatically for the demo — the
allocation engine still computes live in addition to the PaymentAllocation
table, and file-upload entities (Document, TenantKyc, MaintenancePhoto) store
metadata/URLs rather than real blob uploads. Every table, controller and CRUD
route from the blueprint exists; the InMemory database means it all runs with
`docker compose up` and no external services.

## Real integrations

- **M-Pesa Daraja:** OAuth + STK push against Safaricom's real sandbox
  contract. Add free sandbox keys (developer.safaricom.co.ke) to
  `backend/src/NyumbaPro.Api/appsettings.json` under `Daraja` for real phone
  prompts; without keys it runs in clearly-labelled simulation.
- **KRA eTIMS:** request/response built to contract with a local simulator
  (KRA has no public sandbox). Every issued invoice is logged with control
  code + VAT split. Flip `Kra:UseRealEndpoint` when onboarded.

## Stack

C# .NET 8 + EF Core (InMemory for the demo — swap `UseInMemoryDatabase` for
`UseNpgsql` in Program.cs for PostgreSQL) · Next.js 14 + TypeScript ·
docker-compose wiring via a runtime proxy (`/api/*` → backend, no CORS pain).
