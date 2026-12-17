using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// The tenant's account, on one screen. Everything that moves through a tenancy —
/// rent, service charge, water, penalties, and deposits held — reconciled against
/// what's been paid. This reads the SAME BillingMath.Allocate the ledger and
/// arrears use, so the numbers here match everywhere else rather than telling a
/// separate story.
///
/// There is already an XLSX export of this (ExportController.Statement); this is
/// the on-screen version, broken down by charge type, that both staff and the
/// tenant portal can render.
/// </summary>
[ApiController]
[Route("api/statement")]
[Tags("Statement")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class StatementController : ControllerBase
{
    private readonly AppDbContext _db;
    public StatementController(AppDbContext db) => _db = db;

    public record ChargeRow(string ChargeType, decimal BilledKes, decimal PaidKes, decimal BalanceKes, string Label);
    public record LedgerRow(DateTime Date, string Kind, string Detail, decimal ChargeKes, decimal PaymentKes, decimal RunningKes);
    public record DepositRow(string DepositType, decimal AmountKes, string Status, string? Note);
    public record TenantStatement(
        Guid TenantId, string TenantName, string? UnitNumber, string? Phone,
        decimal TotalBilledKes, decimal TotalPaidKes, decimal BalanceKes,
        decimal DepositsHeldKes,
        List<ChargeRow> ByCharge, List<LedgerRow> Ledger, List<DepositRow> Deposits);

    [HttpGet("{tenantId:guid}")]
    public async Task<ActionResult<TenantStatement>> Get(Guid tenantId)
    {
        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId);
        if (tenant is null) return NotFound(new { error = "Tenant not found." });

        // Manager scope: a manager only sees tenants in their properties. If this
        // tenant has invoices and NONE are in the manager's scope, hide them.
        var scope = User.ScopedPropertyIds();
        if (scope is not null)
        {
            var anyInScope = await _db.Invoices.AnyAsync(i => i.TenantRecordId == tenantId && scope.Contains(i.PropertyId));
            var anyAtAll = await _db.Invoices.AnyAsync(i => i.TenantRecordId == tenantId);
            if (anyAtAll && !anyInScope) return NotFound(new { error = "Tenant not found." });
        }
        return await Build(_db, tenantId, scope);
    }

    /// <summary>
    /// Build a tenant's full statement. Shared so both the staff view and the
    /// tenant portal produce identical numbers from one code path. Pass a scope
    /// to restrict (managers); pass null for no restriction (tenant self-view).
    /// </summary>
    public static async Task<TenantStatement> Build(AppDbContext _db, Guid tenantId, List<Guid>? scope)
    {
        var tenant = (await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tenantId))!;

        // Allocation is per tenant, so only this tenant's rows are needed. (This used to
        // load the whole company's invoices on every tenant-portal page view.)
        var invoices = await _db.Invoices.Include(i => i.Lines).Where(i => i.TenantRecordId == tenantId).ToListAsync();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed && p.TenantRecordId == tenantId).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));

        var own = invoices.Where(i => i.TenantRecordId == tenantId).ToList();
        // Scope filtering: a manager only sees invoices in their properties.
        if (scope is not null) own = own.Where(i => scope.Contains(i.PropertyId)).ToList();

        var ownPays = payments.Where(p => p.TenantRecordId == tenantId).ToList();

        // ── billed per charge type ──
        var billedByType = new Dictionary<string, decimal>();
        foreach (var line in own.SelectMany(i => i.Lines))
            billedByType[line.ChargeType] = billedByType.GetValueOrDefault(line.ChargeType) + line.Amount;

        // ── paid per charge type (from the same allocator the ledger uses) ──
        var paidByType = new Dictionary<string, decimal>();
        foreach (var i in own)
            foreach (var kv in alloc[i.Id].PaidByType)
                paidByType[kv.Key] = paidByType.GetValueOrDefault(kv.Key) + kv.Value;

        var chargeTypes = billedByType.Keys.Union(paidByType.Keys)
            .OrderBy(ChargeTypes.Rank).ThenBy(t => t)
            .ToList();
        // Human names: custom charges are stored by code ("SMKGARB") — show "Garbage".
        var customNames = await _db.ChargeTypes.ToDictionaryAsync(c => c.Code, c => c.Name);
        string Label(string t) => t switch
        {
            ChargeTypes.Rent => "Rent", ChargeTypes.ServiceCharge => "Service charge", ChargeTypes.Water => "Water",
            ChargeTypes.Penalty => "Late penalty", ChargeTypes.Vat => "VAT",
            _ => customNames.GetValueOrDefault(t) ?? t,
        };
        var byCharge = chargeTypes.Select(t =>
        {
            var billed = billedByType.GetValueOrDefault(t);
            var paid = paidByType.GetValueOrDefault(t);
            return new ChargeRow(t, billed, paid, billed - paid, Label(t));
        }).ToList();

        // ── the running-account ledger: charges (invoices) + credits (payments),
        //    in date order, with a running balance. This is what a statement is. ──
        var events = new List<(DateTime date, string kind, string detail, decimal charge, decimal payment)>();
        foreach (var i in own)
            events.Add((i.IssuedAt, "Invoice", $"{i.Period} · {i.UnitNumber}", BillingMath.Total(i), 0));
        var ownIds = own.Select(i => i.Id).ToHashSet();
        foreach (var c in await _db.CreditNotes.Where(c => ownIds.Contains(c.InvoiceId)).ToListAsync())
            events.Add((c.CreatedAt, "Credit note", c.Reason, 0, c.Amount));
        foreach (var w in await _db.WriteOffs.Where(w => w.Status == "Approved" && ownIds.Contains(w.InvoiceId)).ToListAsync())
            events.Add((w.CreatedAt, "Write-off", w.Reason, 0, w.Amount));
        foreach (var p in ownPays)
            events.Add((p.PaidAt, "Payment", $"{p.Channel}{(string.IsNullOrEmpty(p.Reference) ? "" : $" · {p.Reference}")}", 0, p.Amount));

        decimal running = 0;
        var ledger = events.OrderBy(e => e.date).Select(e =>
        {
            running += e.charge - e.payment;
            return new LedgerRow(e.date, e.kind, e.detail, e.charge, e.payment, running);
        }).ToList();

        // ── deposits held for this tenant (across their leases) ──
        var leaseIds = await _db.Leases.Where(l => l.LeaseTenantId == tenantId).Select(l => l.Id).ToListAsync();
        var deposits = await _db.Deposits.Where(d => leaseIds.Contains(d.LeaseId)).ToListAsync();
        var depositRows = deposits
            .Select(d => new DepositRow(d.DepositType, d.Amount, d.Status, d.Note))
            .ToList();
        var depositsHeld = deposits.Where(d => d.Status == "Held").Sum(d => d.Amount);

        var totalBilled = own.Sum(i => BillingMath.Total(i));
        var totalCredits = own.Sum(i => alloc[i.Id].Credit);
        // Cash actually received. For an unscoped view this includes money no invoice
        // has absorbed yet (advance rent), so the balance can go negative = in credit.
        // A manager's scoped view only counts cash applied to invoices they can see.
        var totalPaid = scope is null ? ownPays.Sum(p => p.Amount) : own.Sum(i => alloc[i.Id].PaidTotal);

        // current unit, if any active lease
        var activeLease = await _db.Leases.Where(l => l.LeaseTenantId == tenantId && l.IsActive)
            .Include(l => l.Unit).FirstOrDefaultAsync();

        return new TenantStatement(
            tenant.Id, tenant.FullName, activeLease?.Unit?.UnitNumber, tenant.Phone,
            totalBilled, totalPaid, totalBilled - totalCredits - totalPaid,
            depositsHeld, byCharge, ledger, depositRows);
    }
}
