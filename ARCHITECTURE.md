# NyumbaPro — Architecture

> Generated alongside the code. The permission matrix below is extracted from
> the `[Authorize]` attributes themselves, so it cannot drift from reality.

## 1. Shape of the system

Pragmatic modular monolith — one API, one database, clear seams:

```
frontend (Next.js 14)
  NavBar role flags → middleware route gates → fetch /api/*   (layer 1 & 2)
backend (ASP.NET Core 8)
  Controllers  — thin HTTP: validate, authorize, orchestrate  (layer 3: [Authorize])
  Auth/        — JWT mint, Rbac policy constants, PropertyScope (Manager scoping)
  Tenancy/     — TenantContext + resolution middleware (row-level multi-tenancy)
  Data/        — AppDbContext: global query filters, relationship contract, seed
  Entities/    — the blueprint §4 schema (39 entities + platform modules)
  Integrations/— Daraja (M-Pesa), KRA eTIMS, WhatsApp — all simulate-and-log
```

**Three enforcement layers must always agree** (and are audited to): the NavBar
only *shows* what a role may use; the Next middleware *blocks* direct URLs; the
backend `[Authorize]` is the *actual* gate. UI and middleware are convenience —
the backend is the law.

## 2. Multi-tenancy

Row-level isolation: every tenant-owned entity implements `ITenantOwned`; a
global EF query filter (`TenantId == CurrentTenantId`) makes cross-company
reads impossible by construction, and `SaveChanges` auto-stamps new rows.
`Person`, `UserCompanyRole`, `Plan`, `Subscription` are deliberately global —
identity and billing plans live above companies.

## 3. RBAC — single source of truth

All role combinations live in `Auth/Rbac.cs` as named policies (`Staff`,
`Finance`, `PropertyOps`, `FinanceOversight`, `Approvers`, …). No controller
carries a magic role string. Managers are additionally **property-scoped**: the
JWT carries `property_ids`, and `PropertyScope.ScopedPropertyIds()` filters
every query — fail-closed (a Manager with no assignments sees nothing).

### Permission matrix (generated from code)

| Route | Class policy | Action overrides | Public actions |
|---|---|---|---|
| `/api/tenant-scoring` | StaffAndDirector | StaffAndDirector | — |
| `/api/analytics` | StaffAndDirector | — | — |
| `/api/reports/monthly` | StaffAndDirector | StaffAndDirector | — |
| `/api/export/monthly` | StaffAndDirector | StaffAndDirector | — |
| `/api/invoices` | StaffAndDirector | Staff | — |
| `/api/water-readings` | Staff | — | — |
| `/api/write-offs` | FinanceOversight | Approvers, Finance | — |
| `/api/credit-notes` | Finance | FinanceOversight | — |
| `/api/owner-payouts` | FinanceOversight | Approvers, Finance, FinanceOversight | — |
| `/api/audit-logs` | FinanceOversight | — | — |
| `/api/mpesa` | public+per-action | Staff | yes |
| `/api/kra` | public+per-action | Finance | — |
| `/api/leasing` | Staff | Staff | — |
| `/api/kyc` | Staff | AdminOnly | — |
| `/api/messages` | AdminOnly | — | — |
| `/api/manager-assignments` | AdminOnly | — | — |
| `/api/leases` | Staff | Finance, Staff | — |
| `/api/users` | public+per-action | Staff | — |
| `/api/dashboard` | Staff | Staff, TenantOnly | — |
| `/api/portal` | TenantOnly | Finance | — |
| `/api/accounting` | Finance | OwnerOnly | — |
| `/api/owner-portal` | OwnerOnly | Staff | — |
| `/api/maintenance` | Staff | Staff | — |
| `/api/notices` | Staff | — | — |
| `/api/tenants` | public+per-action | Staff | — |
| `/api/owners` | public+per-action | Staff | — |
| `/api/vendors` | public+per-action | Staff | — |
| `/api/expenses` | NONE | — | — |
| `/api/signup` | public+per-action | — | yes |
| `/api/invites` | public+per-action | AdminOnly | yes |
| `/api/subscription` | AdminOnly | FinanceOversight | — |
| `/api/tax` | FinanceOversight | Staff | — |
| `/api/consent` | Staff | — | — |
| `/api/properties` | public+per-action | AdminOnly, Staff | — |
| `/api/units` | NONE | — | — |
| `/api/charge-types` | Finance | Staff | — |
| `/api/tenants/{tenantRecordId:guid}/guarantors` | Staff | PropertyOps | — |
| `/api/inspections` | PropertyOps | PropertyOps | — |
| `/api/key-register` | PropertyOps | FinanceOversight | — |
| `/api/property-finance` | FinanceOversight | Staff | — |
| `/api/blacklist` | Staff | AdminOnly | — |
| `/api/settings` | AdminOnly | — | — |
| `/api/vacancies` | PropertyOps | Staff | — |
| `/api/documents` | Staff | PropertyOps | — |
| `/api/maintenance/{requestId:guid}/photos` | PropertyOps | PropertyOps | — |
| `/api/notice-templates` | PropertyOps | — | — |


## 4. Business invariants — and where each is enforced

| Invariant | Enforced at |
|---|---|
| One active Manager per property | code (assign deactivates previous) |
| Exactly one Accountant per company | code (invite + role-change + staff-invite guards) |
| Last Admin cannot be demoted | code (role-change guard) |
| Payment reversal needs a reason; Admin/Accountant only | code + Rbac + audit log |
| Write-off: requester ≠ approver roles | Rbac (`Finance` requests, `Approvers` approve) |
| Eviction (L5) needs Admin/Director approval | Rbac (`Approvers`) |
| One water reading per unit per month; meters don't run backwards | DB unique index + code |
| One subscription per company; plan unit-quota | DB unique index + code (402 at unit create) |
| Charge codes unique per company | DB unique index |
| One MRI return per owner per month | DB unique index + code |
| Financial rows cannot be cascade-deleted | `DeleteBehavior.Restrict` on the billing chain |

## 4b. The hierarchy, explicitly

```
NyumbaPro Platform (SuperAdmin — provisions & suspends companies)
 └─ SaasTenant  ("the management company" — platform identity, subscription, quota)
     ├─ CompanySettings (1:1 — billing config, water rate, penalties, channels)
     ├─ AppUsers        (Admin · Managers · one Accountant · Director · Broker logins)
     └─ Properties      (a company manages MANY properties)
         └─ Blocks → Units (owner-linked)
             └─ Leases → Invoices → Payments → Allocations
```

`SaasTenant` is the company's *platform identity* (who pays us, what plan);
`CompanySettings` is its *operating profile* (how it bills). They are 1:1 and
joined by TenantId. Everything under a company carries that TenantId and is
sealed off by the global query filter; only the SuperAdmin's platform
endpoints cross companies, explicitly, via IgnoreQueryFilters.

## 5. Relationship contract

All 48 FK relationships are declared in `OnModelCreating` with explicit delete
behaviour: **Restrict** anywhere money is involved (invoices, payments,
deposits, commissions, payouts, returns), **Cascade** only for true child data
(photos of a request, lines of an invoice, KYC of a tenant), **SetNull** for
optional links (unit→owner, lead→broker). InMemory ignores most of this; it is
the contract `dotnet ef migrations add` will turn into real Postgres FKs and
indexes when you swap to Neon.

## 6. Where this should evolve next (in order)

1. **Compile & run** — `docker compose up --build`; nothing below matters before this.
2. **Extract the billing engine** into `Services/BillingService` (run-billing,
   penalties, allocation) — the one place controllers still hold real domain
   logic. Same for the C2B matcher.
3. **Persist PaymentAllocation** during allocation runs (table exists; engine
   still computes live).
4. **Postgres swap**: `UseNpgsql`, generate migrations — the relationship
   contract above becomes real constraints. Kenya DPA: keep data in-region or
   documented.
5. **Real blob storage** for KYC/documents/photos (metadata-only today).
6. **Integration tests** on the invariants table — each row above becomes a test.
