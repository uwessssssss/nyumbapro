using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Tenant payment scoring (architecture §5.2).
/// Score = invoices paid on time ÷ total invoices × 100. "On time" means the
/// tenant's payments dated on or before the due date covered everything billed
/// up to and including that invoice (oldest-first, like the ledger).
/// Risk: Low ≥90, Medium 70–89, High 50–69, Critical &lt;50.
/// </summary>
[ApiController]
[Route("api/tenant-scoring")]
[Tags("Scoring")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class ScoringController : ControllerBase
{
    private readonly AppDbContext _db;
    public ScoringController(AppDbContext db) => _db = db;


    private async Task<(List<Invoice> invoices, List<Guid>? unitNos)> ScopedInvoices()
    {
        var scope = User.ScopedPropertyIds();
        var q = _db.Invoices.Include(i => i.Lines).AsQueryable();
        List<Guid>? unitIds = null;
        if (scope is not null)
        {
            q = q.Where(i => scope.Contains(i.PropertyId));
            unitIds = await _db.Units.Where(u => scope.Contains(u.PropertyId)).Select(u => u.Id).ToListAsync();
        }
        return (await q.ToListAsync(), unitIds);
    }

    [HttpGet]
    public async Task<object> Get(string? search)
    {
        var (invoices, unitNos) = await ScopedInvoices();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var now = DateTime.UtcNow;

        var rows = new List<object>();
        foreach (var g in invoices.GroupBy(i => i.TenantRecordId))
        {
            var ordered = g.OrderBy(i => i.Period).ThenBy(i => i.IssuedAt).ToList();
            var tenantPays = payments.Where(p => p.TenantRecordId == g.Key).ToList();

            decimal cumBilled = 0; int onTime = 0, overdue = 0; decimal outstanding = 0;
            foreach (var inv in ordered)
            {
                var total = BillingMath.Total(inv);
                cumBilled += total;
                var paidByDue = tenantPays.Where(p => p.PaidAt <= inv.DueDate).Sum(p => p.Amount);
                if (paidByDue >= cumBilled) onTime++;
                var balance = BillingMath.Owed(inv, alloc);
                if (balance > 0 && inv.DueDate < now) overdue++;
                outstanding += Math.Max(0, balance);
            }

            var totalInv = ordered.Count;
            var rate = totalInv > 0 ? Math.Round(onTime * 100.0 / totalInv) : 0;
            rows.Add(new
            {
                tenantName = ordered[0].TenantName,
                unitNumber = ordered[^1].UnitNumber,
                totalInvoices = totalInv,
                onTimeCount = onTime,
                overdueCount = overdue,
                outstandingKes = outstanding,
                paymentRatePct = rate,
                risk = rate >= 90 ? "Low" : rate >= 70 ? "Medium" : rate >= 50 ? "High" : "Critical",
            });
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            // Two tenants can share a name ("Grace Wanjiku"): a dictionary keyed on the
            // name threw on the duplicate and the search returned a 500. Keep every phone.
            var phones = (await _db.Tenants.Select(t => new { t.FullName, t.Phone }).ToListAsync())
                .GroupBy(t => t.FullName).ToDictionary(g => g.Key, g => string.Join(" ", g.Select(t => t.Phone)));
            var s = search.Trim().ToLowerInvariant();
            rows = rows.Where(r =>
            {
                dynamic d = r;
                string name = d.tenantName, unit = d.unitNumber;
                return name.ToLowerInvariant().Contains(s) || unit.ToLowerInvariant().Contains(s)
                    || phones.GetValueOrDefault(name, "").Contains(s);
            }).ToList();
        }
        return new { rows = rows.OrderBy(r => ((dynamic)r).paymentRatePct).ToList() };
    }
}

/// <summary>Analytics dashboard data (architecture §5.3) — the four charts.</summary>
[ApiController]
[Route("api/analytics")]
[Tags("Analytics")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class AnalyticsController : ControllerBase
{
    private readonly AppDbContext _db;
    public AnalyticsController(AppDbContext db) => _db = db;

    private async Task<(List<Invoice> invoices, List<Guid>? unitNos)> ScopedInvoices()
    {
        var scope = User.ScopedPropertyIds();
        var q = _db.Invoices.Include(i => i.Lines).AsQueryable();
        List<Guid>? unitIds = null;
        if (scope is not null)
        {
            q = q.Where(i => scope.Contains(i.PropertyId));
            unitIds = await _db.Units.Where(u => scope.Contains(u.PropertyId)).Select(u => u.Id).ToListAsync();
        }
        return (await q.ToListAsync(), unitIds);
    }

    /// <summary>12 months: billed split Rent/SC/Water + collected — feeds the stacked chart AND billed-vs-collected.</summary>
    [HttpGet("revenue-trend")]
    public async Task<object> RevenueTrend()
    {
        var now = DateTime.UtcNow;
        var start = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(-11);
        var (invoices, unitNos) = await ScopedInvoices();
        var payQ = _db.Payments.Where(p => p.IsMatched && !p.IsReversed && p.PaidAt >= start);
        if (unitNos is not null) payQ = payQ.Where(p => p.UnitId != null && unitNos.Contains(p.UnitId.Value));
        var payments = await payQ.ToListAsync();

        var months = Enumerable.Range(0, 12).Select(k =>
        {
            var m = start.AddMonths(k);
            var period = m.ToString("yyyy-MM");
            var lines = invoices.Where(i => i.Period == period).SelectMany(i => i.Lines).ToList();
            return new
            {
                label = m.ToString("MMM"),
                rentKes = lines.Where(l => l.ChargeType == ChargeTypes.Rent).Sum(l => l.Amount),
                scKes = lines.Where(l => l.ChargeType == ChargeTypes.ServiceCharge).Sum(l => l.Amount),
                waterKes = lines.Where(l => l.ChargeType == ChargeTypes.Water).Sum(l => l.Amount),
                collectedKes = payments.Where(p => p.PaidAt.Year == m.Year && p.PaidAt.Month == m.Month).Sum(p => p.Amount),
            };
        }).ToList();
        return new { months };
    }

    /// <summary>Occupancy % over the last 12 months, from lease date ranges.</summary>
    [HttpGet("occupancy-trend")]
    public async Task<object> OccupancyTrend()
    {
        var now = DateTime.UtcNow;
        var start = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(-11);
        var scope = User.ScopedPropertyIds();
        var unitQ = _db.Units.AsQueryable();
        if (scope is not null) unitQ = unitQ.Where(u => scope.Contains(u.PropertyId));
        var totalUnits = await unitQ.CountAsync();
        var leaseQ = _db.Leases.AsQueryable();
        if (scope is not null) leaseQ = leaseQ.Where(l => scope.Contains(l.Unit!.PropertyId));
        var leases = await leaseQ.Select(l => new { l.UnitId, l.StartDate, l.EndDate }).ToListAsync();

        var months = Enumerable.Range(0, 12).Select(k =>
        {
            var mStart = start.AddMonths(k);
            var mEnd = mStart.AddMonths(1).AddDays(-1);
            var occupied = leases.Where(l => l.StartDate <= mEnd && l.EndDate >= mStart).Select(l => l.UnitId).Distinct().Count();
            return new { label = mStart.ToString("MMM"), pct = totalUnits > 0 ? Math.Round(occupied * 100.0 / totalUnits) : 0 };
        }).ToList();
        return new { months };
    }

    /// <summary>Ranked arrears: who owes most, and how long overdue.</summary>
    [HttpGet("top-defaulters")]
    public async Task<object> TopDefaulters()
    {
        var (invoices, _) = await ScopedInvoices();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var now = DateTime.UtcNow;

        var rows = invoices
            .GroupBy(i => i.TenantRecordId)
            .Select(g => new
            {
                tenantName = g.First().TenantName,
                unitNumber = g.OrderBy(i => i.Period).Last().UnitNumber,
                arrearsKes = g.Sum(i => Math.Max(0, BillingMath.Owed(i, alloc))),
                daysOverdue = g.Where(i => BillingMath.Owed(i, alloc) > 0 && i.DueDate < now)
                               .Select(i => (int)(now - i.DueDate).TotalDays).DefaultIfEmpty(0).Max(),
            })
            .Where(r => r.arrearsKes > 0)
            .OrderByDescending(r => r.arrearsKes).Take(10).ToList();
        return new { rows };
    }

    /// <summary>Payment channel split for the pie chart.</summary>
    [HttpGet("payment-methods")]
    public async Task<object> PaymentMethods()
    {
        var scope = User.ScopedPropertyIds();
        var payQ = _db.Payments.Where(p => p.IsMatched && !p.IsReversed);
        if (scope is not null)
        {
            var unitNos = await _db.Units.Where(u => scope.Contains(u.PropertyId)).Select(u => u.Id).ToListAsync();
            payQ = payQ.Where(p => p.UnitId != null && unitNos.Contains(p.UnitId.Value));
        }
        var rows = await payQ
            .GroupBy(p => p.Channel)
            .Select(g => new { channel = g.Key, totalKes = g.Sum(p => p.Amount), count = g.Count() })
            .ToListAsync();
        return new { rows = rows.OrderByDescending(r => r.totalKes) };
    }
}
