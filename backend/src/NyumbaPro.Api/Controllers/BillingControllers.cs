using ClosedXML.Excel;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Integrations.Comms;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Shared billing math: allocate a tenant's payments across their invoices,
/// oldest first, splitting inside each invoice Rent → SC → Water → Penalty.
/// Reports and exports compute this live so they can never drift from reality.
/// </summary>
/// <summary>Business clock. Billing periods are Kenyan calendar months (EAT, UTC+3,
/// no DST) — not UTC, or a run at 01:00 Nairobi on the 1st bills last month.</summary>
internal static class Eat
{
    internal static DateTime Now => DateTime.UtcNow.AddHours(3);
    internal static string Period => Now.ToString("yyyy-MM");
    /// <summary>The 1st of the current Kenyan month at 00:00 EAT, expressed in UTC.</summary>
    internal static DateTime MonthStartUtc => new DateTime(Now.Year, Now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddHours(-3);
}

internal static class BillingMath
{
    internal sealed class Alloc
    {
        /// <summary>Cash applied to this invoice.</summary>
        public decimal PaidTotal;
        /// <summary>Credit notes + APPROVED write-offs against this invoice. Not cash.</summary>
        public decimal Credit;
        public Dictionary<string, decimal> PaidByType { get; } = new();
    }

    /// <summary>
    /// Credit notes and approved write-offs, per invoice. These used to be recorded,
    /// audited and approved — and then subtracted nowhere: statements, arrears,
    /// penalties and debt escalation kept chasing money the company had forgiven.
    /// </summary>
    internal static async Task<Dictionary<Guid, decimal>> CreditsAsync(AppDbContext db)
    {
        var cn = await db.CreditNotes.GroupBy(c => c.InvoiceId).Select(g => new { g.Key, Sum = g.Sum(c => c.Amount) }).ToListAsync();
        var wo = await db.WriteOffs.Where(w => w.Status == "Approved").GroupBy(w => w.InvoiceId).Select(g => new { g.Key, Sum = g.Sum(w => w.Amount) }).ToListAsync();
        var d = new Dictionary<Guid, decimal>();
        foreach (var x in cn.Concat(wo)) d[x.Key] = d.GetValueOrDefault(x.Key) + x.Sum;
        return d;
    }

    /// <summary>
    /// Does this payment count as money received? Only once a human or the matcher has
    /// confirmed it (IsMatched) and it hasn't been reversed. Pending / needs-review money
    /// (an "Unknown sender" bank transfer) used to clear balances, stop penalties and be
    /// paid out to owners before anyone knew whose it was.
    /// </summary>
    internal static bool Counts(Payment p) => p.IsMatched && !p.IsReversed;

    internal static Dictionary<Guid, Alloc> Allocate(List<Invoice> invoices, List<Payment> payments, IReadOnlyDictionary<Guid, decimal>? credits = null)
    {
        var result = invoices.ToDictionary(i => i.Id, i => new Alloc { Credit = credits?.GetValueOrDefault(i.Id) ?? 0 });
        // One pass over payments, grouped by tenant. This used to rescan EVERY payment
        // once per tenant (tenants x payments), which grows quadratically with a company.
        var byTenant = payments.Where(Counts).ToLookup(p => p.TenantRecordId);

        foreach (var group in invoices.GroupBy(i => i.TenantRecordId))
        {
            var pool = byTenant[group.Key].Sum(p => p.Amount);
            foreach (var inv in group.OrderBy(i => i.Period).ThenBy(i => i.IssuedAt))
            {
                if (pool <= 0) break;
                var alloc = result[inv.Id];
                // An invoice can absorb only what is still collectible on it: its
                // total less any credit. Anything beyond flows to the next invoice.
                var room = Math.Max(0, Total(inv) - alloc.Credit);
                foreach (var type in inv.Lines.Select(l => l.ChargeType).Distinct().OrderBy(ChargeTypes.Rank).ThenBy(t => t))
                {
                    var due = inv.Lines.Where(l => l.ChargeType == type).Sum(l => l.Amount);
                    if (due <= 0 || pool <= 0 || room <= 0) continue;
                    var take = Math.Min(Math.Min(due, pool), room);
                    alloc.PaidByType[type] = alloc.PaidByType.GetValueOrDefault(type) + take;
                    alloc.PaidTotal += take;
                    pool -= take; room -= take;
                }
            }
        }
        return result;
    }

    internal static decimal Total(Invoice i) => i.Lines.Sum(l => l.Amount);

    /// <summary>One slice of one payment: which invoice and charge type it settled.
    /// InvoiceId null = unapplied (advance / overpayment), attributed to the payment's unit.</summary>
    internal readonly record struct Slice(Guid PaymentId, Guid? InvoiceId, Guid? UnitId, string Type, decimal Amount);

    /// <summary>
    /// Same rules as <see cref="Allocate"/> (oldest invoice first, rent → service charge
    /// → water → custom → penalty, credits reduce what an invoice can absorb), but
    /// payment by payment in date order — so "rent RECEIVED in December" is exact.
    /// Pass every invoice and payment of the tenants involved (their full history).
    /// </summary>
    internal static List<Slice> SplitPayments(List<Invoice> invoices, List<Payment> payments, IReadOnlyDictionary<Guid, decimal>? credits = null)
    {
        var slices = new List<Slice>();
        foreach (var tenantPays in payments.Where(Counts).GroupBy(p => p.TenantRecordId))
        {
            // Remaining collectible per invoice line-type, oldest invoice first.
            var buckets = new List<(Invoice Inv, string Type, decimal Left)>();
            foreach (var inv in invoices.Where(i => i.TenantRecordId == tenantPays.Key).OrderBy(i => i.Period).ThenBy(i => i.IssuedAt))
            {
                var room = Math.Max(0, Total(inv) - (credits?.GetValueOrDefault(inv.Id) ?? 0));
                foreach (var type in inv.Lines.Select(l => l.ChargeType).Distinct().OrderBy(ChargeTypes.Rank).ThenBy(t => t))
                {
                    var due = Math.Min(inv.Lines.Where(l => l.ChargeType == type).Sum(l => l.Amount), room);
                    if (due <= 0) continue;
                    buckets.Add((inv, type, due)); room -= due;
                }
            }
            var b = 0;
            foreach (var pay in tenantPays.OrderBy(p => p.PaidAt).ThenBy(p => p.Id))
            {
                var left = pay.Amount;
                while (left > 0 && b < buckets.Count)
                {
                    var (inv, type, avail) = buckets[b];
                    var take = Math.Min(left, avail);
                    slices.Add(new Slice(pay.Id, inv.Id, inv.UnitId, type, take));
                    left -= take;
                    if (take == avail) b++; else buckets[b] = (inv, type, avail - take);
                }
                if (left > 0) slices.Add(new Slice(pay.Id, null, pay.UnitId, "Unapplied", left));
            }
        }
        return slices;
    }

    internal sealed record OwnerCollections(decimal Gross, decimal Rent, decimal ServiceCharge, decimal Penalty, decimal PassThrough, decimal Advance)
    {
        /// <summary>Owner's money: everything except pass-through (water, VAT, custom charges).</summary>
        public decimal OwnerShare => Gross - PassThrough;
        /// <summary>What KRA's MRI taxes: rent, including rent received in advance.</summary>
        public decimal RentForTax => Rent + Advance;
    }

    /// <summary>
    /// Cash RECEIVED in [from, to) that belongs to these units, split by what it paid.
    /// Joins on unit ids — unit numbers repeat across buildings.
    /// </summary>
    internal static async Task<OwnerCollections> CollectedAsync(AppDbContext db, ICollection<Guid> unitIds, DateTime from, DateTime to)
    {
        if (unitIds.Count == 0) return new(0, 0, 0, 0, 0, 0);
        var tids = await db.Payments.Where(p => p.UnitId != null && unitIds.Contains(p.UnitId.Value) && p.PaidAt >= from && p.PaidAt < to)
            .Select(p => p.TenantRecordId).Distinct().ToListAsync();
        tids.AddRange(await db.Invoices.Where(i => unitIds.Contains(i.UnitId)).Select(i => i.TenantRecordId).Distinct().ToListAsync());
        tids = tids.Distinct().ToList();
        var invoices = await db.Invoices.Include(i => i.Lines).Where(i => tids.Contains(i.TenantRecordId)).ToListAsync();
        var payments = await db.Payments.Where(p => p.IsMatched && !p.IsReversed && tids.Contains(p.TenantRecordId)).ToListAsync();
        var inWindow = payments.Where(p => p.PaidAt >= from && p.PaidAt < to).Select(p => p.Id).ToHashSet();
        var mine = SplitPayments(invoices, payments, await CreditsAsync(db))
            .Where(x => inWindow.Contains(x.PaymentId) && x.UnitId is Guid u && unitIds.Contains(u)).ToList();
        decimal Sum(Func<Slice, bool> f) => mine.Where(f).Sum(x => x.Amount);
        return new(
            Gross: mine.Sum(x => x.Amount),
            Rent: Sum(x => x.Type == ChargeTypes.Rent),
            ServiceCharge: Sum(x => x.Type == ChargeTypes.ServiceCharge),
            Penalty: Sum(x => x.Type == ChargeTypes.Penalty),
            PassThrough: Sum(x => x.Type is not (ChargeTypes.Rent or ChargeTypes.ServiceCharge or ChargeTypes.Penalty or "Unapplied")),
            Advance: Sum(x => x.Type == "Unapplied"));
    }

    /// <summary>Cash collected on charges that are NOT the owner's: water, VAT and custom
    /// charges (garbage, security…). Excluded from owner payouts like water always was.</summary>
    internal static decimal PassThroughPaid(Alloc a) => a.PaidByType
        .Where(kv => kv.Key is not (ChargeTypes.Rent or ChargeTypes.ServiceCharge or ChargeTypes.Penalty))
        .Sum(kv => kv.Value);

    /// <summary>What is still owed on one invoice: billed − cash applied − credits.</summary>
    internal static decimal Owed(Invoice i, Dictionary<Guid, Alloc> alloc) => Total(i) - alloc[i.Id].PaidTotal - alloc[i.Id].Credit;
}

/// <summary>
/// The automation engine (architecture §5.1). Admin-only; in production these
/// run on a schedule (Hangfire/cron) — here they're buttons so the demo shows
/// the machine working.
/// </summary>
[ApiController]
[Route("api/automation")]
[Tags("Automation")]
[Authorize]   // authenticated only — EVERY action below carries its own explicit
              // role gate, because class+action [Authorize] attributes AND together
              // in ASP.NET Core (a class gate of PropertyOps would silently block
              // Directors from actions like approve-eviction).
public class AutomationController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Messaging _msg;

    public AutomationController(AppDbContext db, Messaging msg)
    {
        _db = db; _msg = msg;
    }

    /// <summary>Generate this month's invoices for every active lease. Skips already-billed.</summary>
    [HttpPost("run-billing")]
    [Authorize(Roles = Rbac.PropertyOps)]   // §7.1: Managers run billing for THEIR properties
    public async Task<ActionResult> RunBilling()
    {
        var period = Eat.Period;
        // Blueprint §2: company config drives the cycle — invoice dated BillingCycleDay,
        // due after GracePeriodDays. Falls back to sane defaults if no settings row.
        var cfg = await _db.CompanySettings.FirstOrDefaultAsync();
        var cycleDay = Math.Clamp(cfg?.BillingCycleDay ?? 1, 1, 28);
        var grace = cfg?.GracePeriodDays ?? 5;
        var monthStart = new DateTime(Eat.Now.Year, Eat.Now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        var due = monthStart.AddDays(cycleDay - 1 + grace);

        var leaseQ = _db.Leases.Where(l => l.IsActive);
        var scope = User.ScopedPropertyIds();
        if (scope is not null) leaseQ = leaseQ.Where(l => scope.Contains(l.Unit!.PropertyId));
        var leases = await leaseQ
            .Select(l => new { l.LeaseTenantId, TenantName = l.Tenant!.FullName, l.RentAmount, l.OccupancyType, UnitId = l.Unit!.Id, l.Unit.UnitNumber, l.Unit.PropertyId, l.Unit.ServiceCharge })
            .ToListAsync();
        var billed = await _db.Invoices.Where(i => i.Period == period).Select(i => i.UnitId).ToListAsync();
        // Custom charges from Settings → Charge types: every recurring one with an
        // amount goes on every invoice (garbage, security, parking…). Before this they
        // could be created but were never billed.
        var extras = (await _db.ChargeTypes.Where(c => c.IsRecurring && c.DefaultAmount > 0).OrderBy(c => c.Name).ToListAsync())
            .Where(c => !ChargeTypes.IsBuiltIn(c.Code, c.Name)).ToList();
        var vatPct = cfg?.VatRatePct ?? 16;
        var readings = await _db.WaterReadings.Where(w => w.Period == period).ToListAsync();

        int created = 0;
        foreach (var l in leases.Where(x => !billed.Contains(x.UnitId)))
        {
            var inv = new Invoice
            {
                UnitId = l.UnitId, UnitNumber = l.UnitNumber, PropertyId = l.PropertyId,
                TenantRecordId = l.LeaseTenantId, TenantName = l.TenantName,
                Period = period, DueDate = due,
            };
            // Blueprint §2/§7.1: OwnerOccupied units pay Service charge + Water only — no rent line.
            if (l.OccupancyType != OccupancyType.OwnerOccupied)
                inv.Lines.Add(new InvoiceLine { InvoiceId = inv.Id, ChargeType = ChargeTypes.Rent, Description = $"Rent · {period}", Amount = l.RentAmount });
            if (l.ServiceCharge > 0)
                inv.Lines.Add(new InvoiceLine { InvoiceId = inv.Id, ChargeType = ChargeTypes.ServiceCharge, Description = $"Service charge · {period}", Amount = l.ServiceCharge });
            var r = readings.FirstOrDefault(w => w.UnitId == l.UnitId);
            if (r is not null && r.CurrentReading > r.PreviousReading)
                inv.Lines.Add(new InvoiceLine { InvoiceId = inv.Id, ChargeType = ChargeTypes.Water, Description = $"Water · {r.CurrentReading - r.PreviousReading} units @ {r.RatePerUnitKes}", Amount = (r.CurrentReading - r.PreviousReading) * r.RatePerUnitKes });
            foreach (var ct in extras)
            {
                inv.Lines.Add(new InvoiceLine { InvoiceId = inv.Id, ChargeType = ct.Code, Description = $"{ct.Name} · {period}", Amount = ct.DefaultAmount });
                if (ct.IsVatApplicable && vatPct > 0)
                    inv.Lines.Add(new InvoiceLine { InvoiceId = inv.Id, ChargeType = ChargeTypes.Vat, Description = $"VAT {vatPct:0.#}% on {ct.Name}", Amount = Math.Round(ct.DefaultAmount * vatPct / 100m, 2) });
            }
            _db.Invoices.Add(inv);
            created++;
        }
        try { await _db.SaveChangesAsync(); }
        catch (DbUpdateException)
        {
            // Unique (UnitId, Period): another billing run got there first.
            return Conflict(new { error = $"Billing for {period} is already running or just finished — refresh to see the invoices." });
        }
        return Ok(new { message = created > 0 ? $"Billing run complete — {created} invoice(s) generated for {period}." : $"Nothing to do — every active lease is already billed for {period}.", created });
    }

    /// <summary>Add a 5% penalty line to overdue invoices that still have a balance.</summary>
    [HttpPost("apply-penalties")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> ApplyPenalties()
    {
        var now = DateTime.UtcNow;
        var cfg = await _db.CompanySettings.FirstOrDefaultAsync();
        var invoices = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));

        // Closed months are signed off: adding a line there also blocked ledger rebuilds.
        var closed = (await _db.AccountingPeriods.Where(x => x.Status == "Closed").Select(x => new { x.Year, x.Month }).ToListAsync())
            .Select(x => $"{x.Year:D4}-{x.Month:D2}").ToHashSet();

        int applied = 0, skippedClosed = 0;
        foreach (var inv in invoices.Where(i => !i.PenaltyApplied && i.DueDate < now))
        {
            var balance = BillingMath.Owed(inv, alloc);
            if (balance <= 0) continue;
            if (closed.Contains(inv.Period)) { skippedClosed++; continue; }
            // A late-payment penalty is on overdue RENT and SERVICE CHARGE — not on water,
            // VAT or pass-through charges collected for someone else.
            var a = alloc[inv.Id];
            var rentScDue = inv.Lines.Where(l => l.ChargeType is ChargeTypes.Rent or ChargeTypes.ServiceCharge).Sum(l => l.Amount)
                            - a.PaidByType.GetValueOrDefault(ChargeTypes.Rent) - a.PaidByType.GetValueOrDefault(ChargeTypes.ServiceCharge);
            var penaltyBase = Math.Min(balance, Math.Max(0, rentScDue));
            if (penaltyBase <= 0) continue;
            var penalty = cfg?.PenaltyType == "Fixed"
                ? Math.Min(cfg.PenaltyValue, penaltyBase)
                : Math.Round(penaltyBase * ((cfg?.PenaltyValue ?? 5) / 100m), 2);
            var label = cfg?.PenaltyType == "Fixed"
                ? $"Late payment penalty (KES {cfg.PenaltyValue:N0} fixed)"
                : $"Late payment penalty ({cfg?.PenaltyValue ?? 5}%)";
            _db.InvoiceLines.Add(new InvoiceLine { InvoiceId = inv.Id, ChargeType = ChargeTypes.Penalty, Description = label, Amount = penalty });
            inv.PenaltyApplied = true;
            applied++;
        }
        await _db.SaveChangesAsync();
        var note = skippedClosed > 0 ? $" {skippedClosed} invoice(s) in closed months were left alone." : "";
        return Ok(new { message = (applied > 0 ? $"Penalties applied to {applied} overdue invoice(s)." : "No overdue rent — nothing to penalise.") + note, applied });
    }

    /// <summary>Blueprint §7.4 — the FIVE-level ladder. L1 (grace+1d) SMS reminder,
    /// L2 (14d) second SMS, L3 (30d) demand letter ready, L4 (60d) legal — the
    /// Director is notified, L5 (90d) eviction — requires Admin/Director approval.</summary>
    [HttpPost("escalate-debt")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> EscalateDebt()
    {
        var now = DateTime.UtcNow;
        var cfgE = await _db.CompanySettings.FirstOrDefaultAsync();
        // Level 1 starts the day after the company's grace period (it was hard-capped at 7).
        var l1After = Math.Max(1, (cfgE?.GracePeriodDays ?? 5) + 1);
        var invoices = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var phones = await _db.Tenants.ToDictionaryAsync(t => t.Id, t => t.Phone);
        // The legal hand-off goes to a Director (else an Admin) by EMAIL — it was sent
        // as an SMS to an email address and failed every time.
        var director = await _db.AppUsers.Where(u => u.Role == AppRole.Director && u.Status == AppUserStatus.Active)
            .Select(u => u.Email).FirstOrDefaultAsync()
            ?? await _db.AppUsers.Where(u => u.Role == AppRole.Admin && u.Status == AppUserStatus.Active).Select(u => u.Email).FirstOrDefaultAsync();

        // Snapshot semantics: each run replaces the open ladder (no duplicate rows).
        _db.DebtEscalations.RemoveRange(_db.DebtEscalations.Where(d => d.Status == "Open"));

        static int LevelFor(int days) => days >= 90 ? 5 : days >= 60 ? 4 : days >= 30 ? 3 : days >= 14 ? 2 : 1;
        int reminders = 0, directorNotes = 0;
        var items = new List<object>();
        var overdue = invoices
            .Select(i => new { inv = i, balance = BillingMath.Owed(i, alloc), days = (int)(now - i.DueDate).TotalDays })
            .Where(x => x.balance > 0 && x.days >= l1After)
            .ToList();

        // One message per TENANT (not per invoice), only when one of their invoices has
        // reached a level not yet notified. Re-running the ladder is now harmless.
        foreach (var t in overdue.GroupBy(x => x.inv.TenantRecordId))
        {
            var worst = t.OrderByDescending(x => x.days).First();
            var level = LevelFor(worst.days);
            var total = t.Sum(x => x.balance);
            var isNew = t.Any(x => LevelFor(x.days) > x.inv.EscalationLevelNotified);
            if (isNew)
            {
                var phone = phones.GetValueOrDefault(t.Key, "");
                if (level is 1 or 2 && phone.Length > 0)
                {
                    _msg.QueueSms(phone, Msg.Escalation(worst.inv.TenantName, worst.inv.UnitNumber, total, level),
                        "Escalation", $"Escalation L{level}", "Tenant", t.Key);
                    reminders++;
                }
                if (level == 4 && !string.IsNullOrWhiteSpace(director))
                {
                    await _msg.EmailAsync(director,
                        $"Legal hand-off: {worst.inv.TenantName} · {worst.inv.UnitNumber}",
                        $"{worst.inv.TenantName} ({worst.inv.UnitNumber}) is {worst.days} days overdue with KES {total:N0} outstanding and has moved to the legal stage.",
                        "Notice", "Tenant", t.Key);
                    directorNotes++;
                }
                foreach (var x in t) x.inv.EscalationLevelNotified = Math.Max(x.inv.EscalationLevelNotified, LevelFor(x.days));
            }
            foreach (var x in t.OrderByDescending(x => x.days))
            {
                var lv = LevelFor(x.days);
                string stage = lv switch { 5 => "Eviction — needs approval", 4 => "Legal", 3 => "Demand letter", 2 => "Second reminder", _ => "Reminder" };
                string action = lv switch
                {
                    5 => "Awaiting Admin/Director approval to begin eviction",
                    4 => "Handed to legal — Director notified",
                    3 => "Demand letter ready to send",
                    _ => x.inv.EscalationLevelNotified >= lv ? "SMS sent" : "SMS pending",
                };
                items.Add(new { level = lv, stage, action, tenantName = x.inv.TenantName, tenantRecordId = x.inv.TenantRecordId, unitNumber = x.inv.UnitNumber, period = x.inv.Period, balanceKes = x.balance, daysOverdue = x.days });
                _db.DebtEscalations.Add(new DebtEscalation { TenantRecordId = x.inv.TenantRecordId, PropertyId = x.inv.PropertyId, Level = lv, Stage = stage, BalanceKes = x.balance, DaysOverdue = x.days });
            }
        }
        await _db.SaveChangesAsync();
        var msg = items.Count == 0 ? "No debts past the reminder threshold."
            : $"{items.Count} debt(s) on the ladder — {reminders} new SMS reminder(s) queued" + (directorNotes > 0 ? $", Director emailed about {directorNotes} legal case(s)." : ".");
        return Ok(new { message = msg, items });
    }

    /// <summary>Snapshot the live allocation into the PaymentAllocation audit table:
    /// per-tenant pool, oldest invoice first — exactly BillingMath's ordering,
    /// but with the per-payment split preserved.</summary>
    [HttpPost("persist-allocations")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> PersistAllocations()
    {
        var invoices = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.Where(pm => pm.IsMatched && !pm.IsReversed).OrderBy(pm => pm.PaidAt).ToListAsync();

        _db.PaymentAllocations.RemoveRange(_db.PaymentAllocations);
        // The SAME split the statements, owner money and MRI use — credit notes and
        // approved write-offs shrink what an invoice can absorb (they were ignored here).
        var rowsToSave = BillingMath.SplitPayments(invoices, payments, await BillingMath.CreditsAsync(_db))
            .Where(x => x.InvoiceId is not null)
            .GroupBy(x => (x.PaymentId, Invoice: x.InvoiceId!.Value))
            .Select(g => new PaymentAllocation { PaymentId = g.Key.PaymentId, InvoiceId = g.Key.Invoice, Amount = g.Sum(x => x.Amount) })
            .ToList();
        _db.PaymentAllocations.AddRange(rowsToSave);
        var rows = rowsToSave.Count;
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{rows} allocation row(s) persisted — the audit table now mirrors the live math.", rows });
    }

    /// <summary>The open escalation ladder — Director's oversight read.</summary>
    [HttpGet("escalations")]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> Escalations()
    {
        var tenants = await _db.Tenants.ToDictionaryAsync(t => t.Id, t => t.FullName);
        var items = await _db.DebtEscalations.Where(d => d.Status == "Open")
            .OrderByDescending(d => d.Level).ThenByDescending(d => d.BalanceKes).ToListAsync();
        return new { items = items.Select(d => new
        {
            d.Id, d.Level, d.Stage, d.BalanceKes, d.DaysOverdue,
            tenantName = tenants.GetValueOrDefault(d.TenantRecordId, "—"), d.TenantRecordId,
        }) };
    }

    public record EvictionApproval(Guid TenantRecordId);

    /// <summary>Level 5: eviction needs a second pair of senior eyes (blueprint §7.4).</summary>
    [HttpPost("approve-eviction")]
    [Authorize(Roles = Rbac.Approvers)]
    public async Task<ActionResult> ApproveEviction(EvictionApproval req)
    {
        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == req.TenantRecordId);
        if (tenant is null) return NotFound(new { error = "Tenant not found." });
        var approver = User.FindFirst("name")?.Value ?? "Management";
        await _msg.SmsAsync(tenant.Phone,
            $"FORMAL NOTICE: eviction proceedings for your tenancy have been approved by {approver}. Contact the office immediately to arrange settlement. — NyumbaPro",
            "Escalation", "Escalation L5 · Eviction approved", "Tenant", tenant.Id);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Eviction approved for {tenant.FullName} by {approver} — formal notice queued." });
    }

    /// <summary>Ensure every payment has a receipt number.</summary>
    [HttpPost("generate-receipts")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> GenerateReceipts()
    {
        var missing = await _db.Payments.Where(p => p.ReceiptNumber == null).ToListAsync();
        int n = await _db.Payments.CountAsync(p => p.ReceiptNumber != null);
        foreach (var p in missing.OrderBy(p => p.PaidAt))
            p.ReceiptNumber = $"RCP-{DateTime.UtcNow:yyyy}-{++n:D5}";
        await _db.SaveChangesAsync();
        return Ok(new { message = missing.Count > 0 ? $"{missing.Count} receipt number(s) generated." : "Every payment already has a receipt number.", generated = missing.Count });
    }
}

/// <summary>Monthly reports (architecture §4): rent, service charge, water, combined — with period/range filters and tenant search.</summary>
[ApiController]
[Route("api/reports/monthly")]
[Tags("Reports")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class ReportsController : ControllerBase
{
    private readonly AppDbContext _db;
    public ReportsController(AppDbContext db) => _db = db;

    [HttpGet("rent")]
    public Task<object> Rent(string? period, string? fromMonth, string? toMonth, string? search, string? fromDate, string? toDate) =>
        SingleCharge(ChargeTypes.Rent, period, fromMonth, toMonth, search, fromDate, toDate);

    [HttpGet("service-charge")]
    public Task<object> ServiceCharge(string? period, string? fromMonth, string? toMonth, string? search, string? fromDate, string? toDate) =>
        SingleCharge(ChargeTypes.ServiceCharge, period, fromMonth, toMonth, search, fromDate, toDate);

    [HttpGet("water")]
    public Task<object> Water(string? period, string? fromMonth, string? toMonth, string? search, string? fromDate, string? toDate) =>
        SingleCharge(ChargeTypes.Water, period, fromMonth, toMonth, search, fromDate, toDate);

    [HttpGet("combined")]
    public async Task<object> Combined(string? period, string? fromMonth, string? toMonth, string? search, string? fromDate, string? toDate)
    {
        var (invoices, alloc, phones) = await Load(period, fromMonth, toMonth, search, User.ScopedPropertyIds(), fromDate, toDate);
        var rows = invoices.Select(i => new
        {
            tenantName = i.TenantName, unitNumber = i.UnitNumber, phone = phones.GetValueOrDefault(i.TenantRecordId, ""), period = i.Period,
            rentBilled = Sum(i, ChargeTypes.Rent), rentPaid = Paid(alloc, i, ChargeTypes.Rent),
            scBilled = Sum(i, ChargeTypes.ServiceCharge), scPaid = Paid(alloc, i, ChargeTypes.ServiceCharge),
            waterBilled = Sum(i, ChargeTypes.Water), waterPaid = Paid(alloc, i, ChargeTypes.Water),
            penaltyKes = Sum(i, ChargeTypes.Penalty),
            balanceKes = BillingMath.Owed(i, alloc),
        }).OrderBy(r => r.unitNumber).ToList();
        return new { rows, totals = new { billed = rows.Sum(r => r.rentBilled + r.scBilled + r.waterBilled + r.penaltyKes), paid = rows.Sum(r => r.rentPaid + r.scPaid + r.waterPaid), balance = rows.Sum(r => r.balanceKes) } };
    }

    private async Task<object> SingleCharge(string type, string? period, string? fromMonth, string? toMonth, string? search, string? fromDate = null, string? toDate = null)
    {
        var (invoices, alloc, phones) = await Load(period, fromMonth, toMonth, search, User.ScopedPropertyIds(), fromDate, toDate);
        var rows = invoices
            .Where(i => i.Lines.Any(l => l.ChargeType == type))
            .Select(i => new
            {
                tenantName = i.TenantName, unitNumber = i.UnitNumber, phone = phones.GetValueOrDefault(i.TenantRecordId, ""), period = i.Period,
                billedKes = Sum(i, type), paidKes = Paid(alloc, i, type),
                balanceKes = Sum(i, type) - Paid(alloc, i, type),
            }).OrderBy(r => r.unitNumber).ToList();
        return new { rows, totals = new { billed = rows.Sum(r => r.billedKes), paid = rows.Sum(r => r.paidKes), balance = rows.Sum(r => r.balanceKes) } };
    }

    private static decimal Sum(Invoice i, string type) => i.Lines.Where(l => l.ChargeType == type).Sum(l => l.Amount);
    private static decimal Paid(Dictionary<Guid, BillingMath.Alloc> a, Invoice i, string type) => a[i.Id].PaidByType.GetValueOrDefault(type);

    internal async Task<(List<Invoice>, Dictionary<Guid, BillingMath.Alloc>, Dictionary<Guid, string>)> Load(string? period, string? fromMonth, string? toMonth, string? search, List<Guid>? scope = null, string? fromDate = null, string? toDate = null)
    {
        // Allocation must see ALL invoices/payments so oldest-first is correct;
        // the period filter narrows what's shown afterwards.
        var all = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.ToListAsync();
        var alloc = BillingMath.Allocate(all, payments, await BillingMath.CreditsAsync(_db));
        var phones = await _db.Tenants.ToDictionaryAsync(t => t.Id, t => t.Phone);

        IEnumerable<Invoice> q = all;
        if (scope is not null) q = q.Where(i => scope.Contains(i.PropertyId));   // §3.7: Manager reports = their properties
        if (!string.IsNullOrWhiteSpace(fromDate) && DateTime.TryParse(fromDate, out var fd)) q = q.Where(i => i.IssuedAt.Date >= fd.Date);
        if (!string.IsNullOrWhiteSpace(toDate) && DateTime.TryParse(toDate, out var td)) q = q.Where(i => i.IssuedAt.Date <= td.Date);
        if (!string.IsNullOrWhiteSpace(period)) q = q.Where(i => i.Period == period);
        else
        {
            if (!string.IsNullOrWhiteSpace(fromMonth)) q = q.Where(i => string.Compare(i.Period, fromMonth, StringComparison.Ordinal) >= 0);
            if (!string.IsNullOrWhiteSpace(toMonth)) q = q.Where(i => string.Compare(i.Period, toMonth, StringComparison.Ordinal) <= 0);
        }
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLowerInvariant();
            q = q.Where(i => i.TenantName.ToLowerInvariant().Contains(s)
                          || i.UnitNumber.ToLowerInvariant().Contains(s)
                          || phones.GetValueOrDefault(i.TenantRecordId, "").Contains(s));
        }
        return (q.ToList(), alloc, phones);
    }
}

/// <summary>Excel export (architecture §5.4): styled .xlsx downloads of the monthly reports.</summary>
[ApiController]
[Route("api/export/monthly")]
[Tags("Export")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class ExportController : ControllerBase
{
    private readonly AppDbContext _db;
    public ExportController(AppDbContext db) => _db = db;

    [HttpGet("{type}")]
    public async Task<IActionResult> Monthly(string type, string? period, string? search)
    {
        var kind = type.ToLowerInvariant();

        // "combined" mirrors the on-screen combined report: rent, service charge
        // and water side by side per tenant. Before this existed the UI silently
        // downloaded the RENT sheet when you were viewing combined — you got the
        // wrong data with no warning.
        if (kind == "combined") return await CombinedWorkbook(period, search);

        var charge = kind switch
        {
            "rent" => ChargeTypes.Rent,
            "service-charge" => ChargeTypes.ServiceCharge,
            "water" => ChargeTypes.Water,
            _ => null,
        };
        if (charge is null) return BadRequest(new { error = "Export type must be rent, service-charge, water, or combined." });

        var reports = new ReportsController(_db);
        var (invoices, alloc, phones) = await reports.Load(period, null, null, search, User.ScopedPropertyIds());

        using var wb = new XLWorkbook();
        var ws = wb.Worksheets.Add($"{charge} {period ?? "all"}");

        string[] headers = { "Tenant", "Phone", "Unit", "Period", "Billed (KES)", "Paid (KES)", "Balance (KES)" };
        for (int c = 0; c < headers.Length; c++) ws.Cell(1, c + 1).Value = headers[c];
        var head = ws.Range(1, 1, 1, headers.Length);
        head.Style.Font.Bold = true;
        head.Style.Font.FontColor = XLColor.White;
        head.Style.Fill.BackgroundColor = XLColor.FromHtml("#0B5C55");

        int row = 2; decimal tBilled = 0, tPaid = 0;
        foreach (var i in invoices.Where(i => i.Lines.Any(l => l.ChargeType == charge)).OrderBy(i => i.UnitNumber))
        {
            var billed = i.Lines.Where(l => l.ChargeType == charge).Sum(l => l.Amount);
            var paid = alloc[i.Id].PaidByType.GetValueOrDefault(charge);
            ws.Cell(row, 1).Value = i.TenantName;
            ws.Cell(row, 2).Value = phones.GetValueOrDefault(i.TenantRecordId, "");
            ws.Cell(row, 3).Value = i.UnitNumber;
            ws.Cell(row, 4).Value = i.Period;
            ws.Cell(row, 5).Value = billed;
            ws.Cell(row, 6).Value = paid;
            ws.Cell(row, 7).Value = billed - paid;
            if (row % 2 == 0) ws.Range(row, 1, row, headers.Length).Style.Fill.BackgroundColor = XLColor.FromHtml("#F0F8F6");
            tBilled += billed; tPaid += paid; row++;
        }
        ws.Cell(row, 1).Value = "TOTAL";
        ws.Cell(row, 5).Value = tBilled;
        ws.Cell(row, 6).Value = tPaid;
        ws.Cell(row, 7).Value = tBilled - tPaid;
        ws.Range(row, 1, row, headers.Length).Style.Font.Bold = true;
        ws.Range(2, 5, row, 7).Style.NumberFormat.Format = "#,##0";
        ws.Columns().AdjustToContents();

        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        var name = $"{type}-{period ?? "all"}.xlsx";
        return File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", name);
    }

    /// <summary>
    /// The combined sheet: every charge stream per tenant in one row — rent,
    /// service charge and water each billed vs paid, plus penalties and the
    /// closing balance. This is the sheet an accountant actually wants at
    /// month-end, and it reconciles with the tenant statement because both read
    /// the same BillingMath allocation.
    /// </summary>
    private async Task<IActionResult> CombinedWorkbook(string? period, string? search)
    {
        var reports = new ReportsController(_db);
        var (invoices, alloc, phones) = await reports.Load(period, null, null, search, User.ScopedPropertyIds());

        using var wb = new XLWorkbook();
        var ws = wb.Worksheets.Add($"Combined {period ?? "all"}");

        string[] headers = {
            "Tenant", "Phone", "Unit", "Period",
            "Rent billed", "Rent paid",
            "Service charge billed", "Service charge paid",
            "Water billed", "Water paid",
            "Penalty", "Balance (KES)",
        };
        for (int c = 0; c < headers.Length; c++) ws.Cell(1, c + 1).Value = headers[c];
        var head = ws.Range(1, 1, 1, headers.Length);
        head.Style.Font.Bold = true;
        head.Style.Font.FontColor = XLColor.White;
        head.Style.Fill.BackgroundColor = XLColor.FromHtml("#0B5C55");

        int row = 2;
        decimal tRentB = 0, tRentP = 0, tScB = 0, tScP = 0, tWatB = 0, tWatP = 0, tPen = 0, tBal = 0;

        foreach (var i in invoices.OrderBy(i => i.UnitNumber))
        {
            decimal Billed(string t) => i.Lines.Where(l => l.ChargeType == t).Sum(l => l.Amount);
            decimal Paid(string t) => alloc[i.Id].PaidByType.GetValueOrDefault(t);

            var rentB = Billed(ChargeTypes.Rent); var rentP = Paid(ChargeTypes.Rent);
            var scB = Billed(ChargeTypes.ServiceCharge); var scP = Paid(ChargeTypes.ServiceCharge);
            var watB = Billed(ChargeTypes.Water); var watP = Paid(ChargeTypes.Water);
            var pen = Billed(ChargeTypes.Penalty);
            var bal = BillingMath.Owed(i, alloc);

            ws.Cell(row, 1).Value = i.TenantName;
            ws.Cell(row, 2).Value = phones.GetValueOrDefault(i.TenantRecordId, "");
            ws.Cell(row, 3).Value = i.UnitNumber;
            ws.Cell(row, 4).Value = i.Period;
            ws.Cell(row, 5).Value = rentB; ws.Cell(row, 6).Value = rentP;
            ws.Cell(row, 7).Value = scB; ws.Cell(row, 8).Value = scP;
            ws.Cell(row, 9).Value = watB; ws.Cell(row, 10).Value = watP;
            ws.Cell(row, 11).Value = pen; ws.Cell(row, 12).Value = bal;
            if (row % 2 == 0) ws.Range(row, 1, row, headers.Length).Style.Fill.BackgroundColor = XLColor.FromHtml("#F0F8F6");

            tRentB += rentB; tRentP += rentP; tScB += scB; tScP += scP;
            tWatB += watB; tWatP += watP; tPen += pen; tBal += bal;
            row++;
        }

        ws.Cell(row, 1).Value = "TOTAL";
        ws.Cell(row, 5).Value = tRentB; ws.Cell(row, 6).Value = tRentP;
        ws.Cell(row, 7).Value = tScB; ws.Cell(row, 8).Value = tScP;
        ws.Cell(row, 9).Value = tWatB; ws.Cell(row, 10).Value = tWatP;
        ws.Cell(row, 11).Value = tPen; ws.Cell(row, 12).Value = tBal;
        ws.Range(row, 1, row, headers.Length).Style.Font.Bold = true;
        ws.Range(2, 5, row, 12).Style.NumberFormat.Format = "#,##0";
        ws.Columns().AdjustToContents();

        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            $"combined-{period ?? "all"}.xlsx");
    }

    /// <summary>Tenant statement (§5.4): their invoices with balances, plus their payment history.</summary>
    [HttpGet("/api/export/statement/{tenantId:guid}")]
    public async Task<IActionResult> Statement(Guid tenantId)
    {
        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
        if (tenant is null) return NotFound(new { error = "Tenant not found." });
        // The on-screen statement was manager-scoped; the download wasn't.
        if (!await User.CanSeeTenantAsync(_db, tenantId)) return NotFound(new { error = "Tenant not found." });

        var invoices = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var own = invoices.Where(i => i.TenantRecordId == tenantId).OrderBy(i => i.Period).ToList();
        var ownPays = payments.Where(p => p.TenantRecordId == tenantId).OrderBy(p => p.PaidAt).ToList();

        using var wb = new XLWorkbook();
        var ws = wb.Worksheets.Add("Statement");
        ws.Cell(1, 1).Value = $"Statement — {tenant.FullName} ({tenant.Phone})";
        ws.Range(1, 1, 1, 5).Merge().Style.Font.SetBold().Font.SetFontSize(13);

        string[] h1 = { "Period", "Unit", "Billed (KES)", "Paid (KES)", "Balance (KES)" };
        for (int c = 0; c < h1.Length; c++) ws.Cell(3, c + 1).Value = h1[c];
        StyleHead(ws.Range(3, 1, 3, h1.Length));
        int row = 4; decimal tB = 0, tP = 0;
        foreach (var i in own)
        {
            var total = BillingMath.Total(i); var paid = alloc[i.Id].PaidTotal + alloc[i.Id].Credit;
            ws.Cell(row, 1).Value = i.Period; ws.Cell(row, 2).Value = i.UnitNumber;
            ws.Cell(row, 3).Value = total; ws.Cell(row, 4).Value = paid; ws.Cell(row, 5).Value = total - paid;
            if (row % 2 == 0) ws.Range(row, 1, row, 5).Style.Fill.BackgroundColor = XLColor.FromHtml("#F0F8F6");
            tB += total; tP += paid; row++;
        }
        ws.Cell(row, 1).Value = "TOTAL"; ws.Cell(row, 3).Value = tB; ws.Cell(row, 4).Value = tP; ws.Cell(row, 5).Value = tB - tP;
        ws.Range(row, 1, row, 5).Style.Font.Bold = true;

        row += 2;
        ws.Cell(row, 1).Value = "Payments";
        ws.Cell(row, 1).Style.Font.Bold = true;
        row++;
        string[] h2 = { "Date", "Channel", "Reference", "Receipt", "Amount (KES)" };
        for (int c = 0; c < h2.Length; c++) ws.Cell(row, c + 1).Value = h2[c];
        StyleHead(ws.Range(row, 1, row, h2.Length));
        row++;
        foreach (var p in ownPays)
        {
            ws.Cell(row, 1).Value = p.PaidAt.ToString("d MMM yyyy");
            ws.Cell(row, 2).Value = p.Channel; ws.Cell(row, 3).Value = p.Reference;
            ws.Cell(row, 4).Value = p.ReceiptNumber ?? "—"; ws.Cell(row, 5).Value = p.Amount;
            row++;
        }
        ws.Columns().AdjustToContents();

        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", $"statement-{tenant.FullName.Replace(' ', '-')}.xlsx");
    }

    private static void StyleHead(IXLRange r)
    {
        r.Style.Font.Bold = true;
        r.Style.Font.FontColor = XLColor.White;
        r.Style.Fill.BackgroundColor = XLColor.FromHtml("#0B5C55");
    }
}


/// <summary>§5.5 Invoice list — read for the write-off / credit-note flows.</summary>
[ApiController]
[Route("api/invoices")]
[Tags("Invoices")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class InvoicesController : ControllerBase
{
    private readonly AppDbContext _db;
    public InvoicesController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List(int take = 100)
    {
        var scope = User.ScopedPropertyIds();
        var q = _db.Invoices.Include(i => i.Lines).AsQueryable();
        if (scope is not null) q = q.Where(i => scope.Contains(i.PropertyId));
        var all = await q.OrderByDescending(i => i.IssuedAt).Take(Math.Clamp(take, 1, 500)).ToListAsync();
        // Allocate across each shown tenant's FULL history, oldest first. Allocating
        // over only the latest N invoices piled every shilling onto recent ones, so an
        // old unpaid month looked paid and a paid recent month looked overpaid.
        var tids = all.Select(i => i.TenantRecordId).Distinct().ToList();
        var history = await _db.Invoices.Include(i => i.Lines).Where(i => tids.Contains(i.TenantRecordId)).ToListAsync();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed && tids.Contains(p.TenantRecordId)).ToListAsync();
        var alloc = BillingMath.Allocate(history, payments, await BillingMath.CreditsAsync(_db));
        var items = all.Select(i => new
        {
            i.Id, i.UnitNumber, i.TenantName, i.Period,
            totalKes = BillingMath.Total(i),
            balanceKes = BillingMath.Owed(i, alloc),
        }).ToList();
        return new { items, total = items.Count, page = 1, take };
    }
}

/// <summary>Water meter readings — the input the billing engine consumes.
/// Record this month's reading per unit; consumption × rate becomes the Water line.</summary>
[ApiController]
[Route("api/water-readings")]
[Tags("Water")]
[Authorize(Roles = Rbac.Staff)]
public class WaterReadingsController : ControllerBase
{
    private readonly AppDbContext _db;
    public WaterReadingsController(AppDbContext db) => _db = db;

    /// <summary>Every unit with its last reading and whether this period is recorded (Manager-scoped).</summary>
    [HttpGet]
    public async Task<object> Board()
    {
        var period = Eat.Period;
        var q = _db.Units.AsQueryable();
        var scope = User.ScopedPropertyIds();
        if (scope is not null) q = q.Where(u => scope.Contains(u.PropertyId));
        var units = await q.OrderBy(u => u.Property!.Name).ThenBy(u => u.UnitNumber)
            .Select(u => new { u.Id, u.UnitNumber, Property = u.Property!.Name,
                Occupied = u.Leases.Any(l => l.IsActive) }).ToListAsync();
        var readings = await _db.WaterReadings.ToListAsync();
        var rate = (await _db.CompanySettings.FirstOrDefaultAsync())?.WaterRatePerUnitKes ?? 150;
        return new
        {
            period, defaultRateKes = rate,
            items = units.Select(u =>
            {
                var latest = readings.Where(r => r.UnitId == u.Id).OrderByDescending(r => r.Period).FirstOrDefault();
                var thisPeriod = readings.FirstOrDefault(r => r.UnitId == u.Id && r.Period == period);
                return new
                {
                    unitId = u.Id, u.UnitNumber, property = u.Property, occupied = u.Occupied,
                    lastReading = latest?.CurrentReading, lastPeriod = latest?.Period,
                    thisPeriodReading = thisPeriod?.CurrentReading,
                    thisPeriodConsumption = thisPeriod is null ? (decimal?)null : thisPeriod.CurrentReading - thisPeriod.PreviousReading,
                    rateKes = thisPeriod?.RatePerUnitKes ?? rate,
                };
            }),
        };
    }

    public record BulkReadings(List<BulkItem> Items);
    public record BulkItem(Guid? UnitId, string? UnitNumber, decimal CurrentReading);

    /// <summary>The monthly meter walk: save every reading in one shot.</summary>
    [HttpPost("bulk")]
    public async Task<ActionResult> RecordBulk(BulkReadings dto)
    {
        var period = Eat.Period;
        var rate = (await _db.CompanySettings.FirstOrDefaultAsync())?.WaterRatePerUnitKes ?? 150;
        int saved = 0; var skipped = new List<string>();
        // A Manager records water only in their own buildings: a reading becomes a charge
        // on that tenant's next invoice.
        var scope = User.ScopedPropertyIds();
        var units = _db.Units.Where(u => scope == null || scope.Contains(u.PropertyId));
        foreach (var item in dto.Items)
        {
            // CSV rows carry unit numbers; the app's grid carries ids — accept either.
            Unit? unit;
            if (item.UnitId is Guid uid) unit = await units.FirstOrDefaultAsync(u => u.Id == uid);
            else
            {
                var num = (item.UnitNumber ?? "").Trim();
                var hits = await units.Where(u => u.UnitNumber == num).Take(2).ToListAsync();
                if (hits.Count > 1) { skipped.Add($"{num} (exists in more than one property — use the readings grid)"); continue; }
                unit = hits.FirstOrDefault();
            }
            if (unit is null) { skipped.Add($"unknown unit {item.UnitNumber ?? item.UnitId?.ToString() ?? ""}"); continue; }
            if (await _db.WaterReadings.AnyAsync(r => r.UnitId == unit.Id && r.Period == period))
                { skipped.Add($"{unit.UnitNumber} (already recorded)"); continue; }
            var last = await _db.WaterReadings.Where(r => r.UnitId == unit.Id)
                .OrderByDescending(r => r.Period).FirstOrDefaultAsync();
            var previous = last?.CurrentReading ?? item.CurrentReading;
            if (item.CurrentReading < previous)
                { skipped.Add($"{unit.UnitNumber} (below last reading)"); continue; }
            _db.WaterReadings.Add(new WaterReading
            {
                UnitId = unit.Id, UnitNumber = unit.UnitNumber, Period = period,
                PreviousReading = previous, CurrentReading = item.CurrentReading, RatePerUnitKes = rate,
            });
            saved++;
        }
        await _db.SaveChangesAsync();
        var late = await AttachLateWaterAsync(period);
        var msg = $"{saved} reading(s) saved." + (late > 0 ? $" Added water to {late} invoice(s) already issued this month." : "");
        if (skipped.Count > 0) msg += $" Skipped: {string.Join(", ", skipped)}.";
        return Ok(new { message = msg, saved, skipped });
    }

    public record RecordReading(Guid UnitId, decimal CurrentReading, decimal? RatePerUnitKes);

    /// <summary>Record this month's reading. Previous = last recorded current; rate defaults from company settings.</summary>
    [HttpPost]
    public async Task<ActionResult> Record(RecordReading dto)
    {
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == dto.UnitId);
        if (unit is null) return NotFound(new { error = "Unit not found." });
        if (!await User.CanSeeEntityAsync(_db, "unit", dto.UnitId)) return NotFound(new { error = "Unit not found." });
        var period = Eat.Period;
        if (await _db.WaterReadings.AnyAsync(r => r.UnitId == dto.UnitId && r.Period == period))
            return Conflict(new { error = $"A reading for {unit.UnitNumber} · {period} already exists." });

        var last = await _db.WaterReadings.Where(r => r.UnitId == dto.UnitId)
            .OrderByDescending(r => r.Period).FirstOrDefaultAsync();
        var previous = last?.CurrentReading ?? dto.CurrentReading;   // first-ever reading = zero consumption
        if (dto.CurrentReading < previous)
            return BadRequest(new { error = $"Reading {dto.CurrentReading} is below the last reading ({previous}) — meters don't run backwards." });

        var rate = dto.RatePerUnitKes
            ?? (await _db.CompanySettings.FirstOrDefaultAsync())?.WaterRatePerUnitKes ?? 150;
        _db.WaterReadings.Add(new WaterReading
        {
            UnitId = unit.Id, UnitNumber = unit.UnitNumber, Period = period,
            PreviousReading = previous, CurrentReading = dto.CurrentReading, RatePerUnitKes = rate,
        });
        await _db.SaveChangesAsync();
        var late = await AttachLateWaterAsync(period);
        var used = dto.CurrentReading - previous;
        return Ok(new { message = late > 0
            ? $"{unit.UnitNumber}: {used} units used → KES {used * rate:N0} added to this month's invoice."
            : $"{unit.UnitNumber}: {used} units used → KES {used * rate:N0} on the next bill." });
    }

    /// <summary>
    /// A reading saved AFTER the month's billing run used to be lost for good: the run
    /// only reads its own period, and next month's run reads next month. Attach it to
    /// the already-issued invoice instead — once (an invoice with a Water line is skipped).
    /// </summary>
    private async Task<int> AttachLateWaterAsync(string period)
    {
        var readings = await _db.WaterReadings.Where(w => w.Period == period && w.CurrentReading > w.PreviousReading).ToListAsync();
        if (readings.Count == 0) return 0;
        var unitIds = readings.Select(r => r.UnitId).ToList();
        var invs = await _db.Invoices.Include(i => i.Lines)
            .Where(i => i.Period == period && unitIds.Contains(i.UnitId)).ToListAsync();
        int n = 0;
        foreach (var inv in invs.Where(i => i.Lines.All(l => l.ChargeType != ChargeTypes.Water)))
        {
            var r = readings.First(x => x.UnitId == inv.UnitId);
            inv.Lines.Add(new InvoiceLine { InvoiceId = inv.Id, ChargeType = ChargeTypes.Water,
                Description = $"Water · {r.CurrentReading - r.PreviousReading} units @ {r.RatePerUnitKes}",
                Amount = (r.CurrentReading - r.PreviousReading) * r.RatePerUnitKes });
            n++;
        }
        if (n > 0) await _db.SaveChangesAsync();
        return n;
    }
}
