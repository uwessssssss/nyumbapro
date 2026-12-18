using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;
using NyumbaPro.Api.Integrations.Comms;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// The two reports a landlord or auditor asks for by name:
///   • Aged receivables — who owes, bucketed 0-30 / 31-60 / 61-90 / 90+.
///   • Rent roll — every unit, its rent, who's in it, and what they owe.
///
/// Both reuse the SAME BillingMath.Allocate the rest of the system uses, so the
/// totals here reconcile with the ledger and the arrears tab rather than telling
/// a fourth version of the story. Manager scope applies: a manager sees only the
/// properties assigned to them.
/// </summary>
[ApiController]
[Route("api/receivables")]
[Tags("Receivables")]
[Authorize(Roles = Rbac.FinanceOversight)]
public class ReceivablesController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Messaging _msg;
    public ReceivablesController(AppDbContext db, Messaging msg) { _db = db; _msg = msg; }

    private static string BucketOf(int daysOverdue) => daysOverdue switch
    {
        <= 0  => "current",
        <= 30 => "d0_30",
        <= 60 => "d31_60",
        <= 90 => "d61_90",
        _     => "d90_plus",
    };

    /// <summary>Aged receivables, one row per tenant, oldest unpaid invoice drives the age.</summary>
    [HttpGet("aged")]
    public async Task<object> Aged([FromQuery] Guid? propertyId, [FromQuery] string? asOf)
    {
        var at = DateTime.TryParse(asOf, out var d) ? d : DateTime.UtcNow;
        var scope = User.ScopedPropertyIds();   // null = all properties

        var invoices = await _db.Invoices.Include(i => i.Lines)
            .Where(i => scope == null || scope.Contains(i.PropertyId))
            .Where(i => propertyId == null || i.PropertyId == propertyId)
            .Where(i => i.IssuedAt <= at)
            .ToListAsync();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed && p.PaidAt <= at).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));

        // Group each tenant's UNPAID invoices, bucketing every balance by that
        // invoice's own age. A tenant can have money in several buckets at once.
        var byTenant = invoices
            .Select(i => new { inv = i, bal = Math.Max(0, BillingMath.Owed(i, alloc)) })
            .Where(x => x.bal > 0.005m)
            .GroupBy(x => new { x.inv.TenantRecordId, x.inv.TenantName, x.inv.UnitNumber })
            .Select(g =>
            {
                decimal cur = 0, b30 = 0, b60 = 0, b90 = 0, b90p = 0;
                foreach (var x in g)
                {
                    var age = (int)(at.Date - x.inv.DueDate.Date).TotalDays;
                    switch (BucketOf(age))
                    {
                        case "current": cur += x.bal; break;
                        case "d0_30": b30 += x.bal; break;
                        case "d31_60": b60 += x.bal; break;
                        case "d61_90": b90 += x.bal; break;
                        default: b90p += x.bal; break;
                    }
                }
                var oldest = g.Max(x => (int)(at.Date - x.inv.DueDate.Date).TotalDays);
                return new
                {
                    tenantId = g.Key.TenantRecordId, tenant = g.Key.TenantName, unit = g.Key.UnitNumber,
                    current = cur, d0_30 = b30, d31_60 = b60, d61_90 = b90, d90_plus = b90p,
                    totalKes = cur + b30 + b60 + b90 + b90p,
                    oldestDays = Math.Max(0, oldest),
                };
            })
            .OrderByDescending(r => r.d90_plus).ThenByDescending(r => r.totalKes)
            .ToList();

        return new
        {
            asOf = at,
            rows = byTenant,
            totals = new
            {
                current = byTenant.Sum(r => r.current),
                d0_30 = byTenant.Sum(r => r.d0_30),
                d31_60 = byTenant.Sum(r => r.d31_60),
                d61_90 = byTenant.Sum(r => r.d61_90),
                d90_plus = byTenant.Sum(r => r.d90_plus),
                totalKes = byTenant.Sum(r => r.totalKes),
                tenantsOwing = byTenant.Count,
            },
        };
    }

    /// <summary>
    /// Rent roll — every unit with its status, occupant, contracted rent, and
    /// current balance. The one-page answer to "what does this portfolio hold
    /// and what's it producing?"
    /// </summary>
    [HttpGet("rent-roll")]
    public async Task<object> RentRoll([FromQuery] Guid? propertyId)
    {
        var scope = User.ScopedPropertyIds();

        var units = await _db.Units
            .Where(u => scope == null || scope.Contains(u.PropertyId))
            .Where(u => propertyId == null || u.PropertyId == propertyId)
            .ToListAsync();
        var props = await _db.Properties.ToDictionaryAsync(p => p.Id, p => p.Name);
        var leases = await _db.Leases.Where(l => l.IsActive).Include(l => l.Tenant).ToListAsync();
        var leaseByUnit = leases.GroupBy(l => l.UnitId).ToDictionary(g => g.Key, g => g.First());

        var invoices = await _db.Invoices.Include(i => i.Lines)
            .Where(i => scope == null || scope.Contains(i.PropertyId)).ToListAsync();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var balByUnit = invoices
            .GroupBy(i => i.UnitNumber)
            .ToDictionary(g => g.Key, g => g.Sum(i => Math.Max(0, BillingMath.Owed(i, alloc))));

        var rows = units.OrderBy(u => props.GetValueOrDefault(u.PropertyId)).ThenBy(u => u.UnitNumber)
            .Select(u =>
            {
                var lease = leaseByUnit.GetValueOrDefault(u.Id);
                var occupied = lease is not null;
                return new
                {
                    property = props.GetValueOrDefault(u.PropertyId) ?? "—",
                    unit = u.UnitNumber, bedrooms = u.Bedrooms,
                    status = occupied ? "Occupied" : "Vacant",
                    tenant = lease?.Tenant?.FullName,
                    contractedRentKes = occupied ? lease!.RentAmount : u.RentAmount,
                    serviceChargeKes = u.ServiceCharge,
                    balanceKes = balByUnit.GetValueOrDefault(u.UnitNumber, 0),
                    leaseEnds = lease?.EndDate,
                };
            }).ToList();

        var occupiedRows = rows.Where(r => r.status == "Occupied").ToList();
        return new
        {
            rows,
            summary = new
            {
                units = rows.Count,
                occupied = occupiedRows.Count,
                vacant = rows.Count - occupiedRows.Count,
                occupancyPct = rows.Count == 0 ? 0 : Math.Round((double)occupiedRows.Count / rows.Count * 100, 1),
                // What the portfolio bills each month when full vs right now.
                potentialRentKes = rows.Sum(r => r.contractedRentKes),
                contractedRentKes = occupiedRows.Sum(r => r.contractedRentKes),
                outstandingKes = rows.Sum(r => r.balanceKes),
            },
        };
    }

    // ── Chase ─────────────────────────────────────────────────────────────

    public record RemindDto(List<Guid> TenantIds, string? Message);

    /// <summary>
    /// Send arrears reminders by SMS. Seeing who owes is only half the job — this
    /// is the other half, and it's the task that fills a property manager's
    /// morning. Balances come from the same BillingMath allocation the statement
    /// and ledger use, so the figure a tenant is quoted matches their statement
    /// exactly. Every message lands in the outbox, so there's a record of who was
    /// chased and when.
    ///
    /// Directors can read the arrears list but not send on it — sending is an
    /// operating action (the class grants oversight; this re-authorizes narrower).
    /// </summary>
    [Authorize(Roles = Rbac.Finance)]
    [HttpPost("remind")]
    public async Task<ActionResult> Remind(RemindDto dto)
    {
        if (dto.TenantIds is null || dto.TenantIds.Count == 0)
            return BadRequest(new { error = "Choose at least one tenant to remind." });
        if (dto.TenantIds.Count > 200)
            return BadRequest(new { error = "That's more than 200 at once — narrow the selection first." });

        var scope = User.ScopedPropertyIds();
        var settings = await _db.CompanySettings.FirstOrDefaultAsync();
        var company = string.IsNullOrWhiteSpace(settings?.CompanyName) ? "your property manager" : settings!.CompanyName;

        var invoices = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));

        var tenants = await _db.Tenants.Where(t => dto.TenantIds.Contains(t.Id)).ToListAsync();

        int sent = 0, skippedNoPhone = 0, skippedNoBalance = 0, skippedOutOfScope = 0;
        var failures = new List<string>();

        foreach (var t in tenants)
        {
            var own = invoices.Where(i => i.TenantRecordId == t.Id).ToList();
            // Property scope: never message a tenant outside the caller's buildings.
            if (scope is not null)
            {
                if (own.Count == 0 || !own.Any(i => scope.Contains(i.PropertyId))) { skippedOutOfScope++; continue; }
                own = own.Where(i => scope.Contains(i.PropertyId)).ToList();
            }

            var balance = own.Sum(i => Math.Max(0, BillingMath.Owed(i, alloc)));
            if (balance <= 0) { skippedNoBalance++; continue; }
            if (string.IsNullOrWhiteSpace(t.Phone)) { skippedNoPhone++; continue; }

            var unit = own.OrderByDescending(i => i.IssuedAt).Select(i => i.UnitNumber).FirstOrDefault() ?? "your unit";
            var body = string.IsNullOrWhiteSpace(dto.Message)
                ? $"Hi {t.FullName.Split(' ')[0]}, your account for {unit} has an outstanding balance of KES {balance:N0}. Kindly settle at your earliest convenience. Thank you — {company}."
                : dto.Message!.Replace("{name}", t.FullName.Split(' ')[0])
                              .Replace("{unit}", unit)
                              .Replace("{balance}", $"KES {balance:N0}")
                              .Replace("{company}", company);

            var m = _msg.QueueSms(t.Phone, body, "ArrearsReminder",
                context: $"{unit} · KES {balance:N0}", relatedKind: "Tenant", relatedId: t.Id);
            if (m.Status is "Queued") sent++;
            else failures.Add(t.FullName);
        }

        await _db.SaveChangesAsync();

        var parts = new List<string> { $"{sent} reminder(s) queued to send" };
        if (skippedNoBalance > 0) parts.Add($"{skippedNoBalance} already clear");
        if (skippedNoPhone > 0) parts.Add($"{skippedNoPhone} with no phone on file");
        if (skippedOutOfScope > 0) parts.Add($"{skippedOutOfScope} outside your properties");
        if (failures.Count > 0) parts.Add($"{failures.Count} failed");

        return Ok(new
        {
            sent, skippedNoBalance, skippedNoPhone, skippedOutOfScope,
            failed = failures.Count, failedNames = failures.Take(5),
            message = string.Join(" · ", parts) + ". Check the outbox for delivery status.",
        });
    }
}
