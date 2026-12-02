using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

// Blueprint §3.7 approval workflows + §4.7 financial-integrity entities.

/// <summary>Shared audit helper — every sensitive action lands here.</summary>
internal static class Audit
{
    public static void Log(AppDbContext db, ClaimsActor actor, string action, string entityType, Guid? entityId, string? detail = null)
    {
        db.AuditLogs.Add(new AuditLog { Actor = actor.Name, Action = action, EntityType = entityType, EntityId = entityId, Detail = detail });
    }
}

/// <summary>Small record so controllers can pass "who did it" without pulling claims each call.</summary>
public record ClaimsActor(string Name);

/// <summary>§4.7 / §5.5 Write-offs — Accountant requests, Admin/Director approves.</summary>
[ApiController]
[Route("api/write-offs")]
[Tags("Write-offs")]
[Authorize(Roles = Rbac.FinanceOversight)]
public class WriteOffsController : ControllerBase
{
    private readonly AppDbContext _db;
    public WriteOffsController(AppDbContext db) => _db = db;
    private ClaimsActor Actor => new(User.FindFirst("name")?.Value ?? "Unknown");

    [HttpGet]
    public async Task<object> List()
    {
        var invoices = await _db.Invoices.ToDictionaryAsync(i => i.Id, i => new { i.UnitNumber, i.TenantName });
        var items = await _db.WriteOffs.OrderByDescending(w => w.CreatedAt).Take(50).ToListAsync();
        return new { items = items.Select(w => new
        {
            w.Id, w.InvoiceId, unit = invoices.GetValueOrDefault(w.InvoiceId)?.UnitNumber ?? "—",
            tenant = invoices.GetValueOrDefault(w.InvoiceId)?.TenantName ?? "—",
            w.Amount, w.Reason, w.Status, w.CreatedAt,
        }) };
    }

    public record WriteOffRequest(Guid InvoiceId, decimal Amount, string Reason);

    /// <summary>Accountant (or Admin) requests a write-off — starts Pending.
    /// (Named RequestWriteOff, not Request: ControllerBase already has a
    /// Request property, and hiding it breaks HttpContext access — CS0108.)</summary>
    [HttpPost]
    public async Task<ActionResult> RequestWriteOff(WriteOffRequest dto)
    {
        if (!await _db.Invoices.AnyAsync(i => i.Id == dto.InvoiceId)) return NotFound(new { error = "Invoice not found." });
        if (dto.Amount <= 0) return BadRequest(new { error = "Amount must be positive." });
        if (string.IsNullOrWhiteSpace(dto.Reason)) return BadRequest(new { error = "A reason is required." });
        var room = await InvoiceRoom.OwedAsync(_db, dto.InvoiceId);
        if (dto.Amount > room) return BadRequest(new { error = $"Only KES {Math.Max(0, room):N0} is still owed on this invoice (after payments, credits and pending write-offs)." });
        var w = new WriteOff { InvoiceId = dto.InvoiceId, Amount = dto.Amount, Reason = dto.Reason.Trim(), RequestedBy = GuidOfActor() };
        _db.WriteOffs.Add(w);
        Audit.Log(_db, Actor, "WriteOff.Request", "Invoice", dto.InvoiceId, $"KES {dto.Amount:N0}: {dto.Reason}");
        await _db.SaveChangesAsync();
        return Ok(new { id = w.Id, message = "Write-off requested — awaiting Admin/Director approval." });
    }

    /// <summary>Only Admin/Director can approve (separation of duties).</summary>
    [HttpPost("{id:guid}/approve")]
    [Authorize(Roles = Rbac.Approvers)]
    public async Task<ActionResult> Approve(Guid id)
    {
        var w = await _db.WriteOffs.FirstOrDefaultAsync(x => x.Id == id);
        if (w is null) return NotFound(new { error = "Not found." });
        if (w.Status != "Pending") return Conflict(new { error = "Already resolved." });
        if (w.RequestedBy is not null && w.RequestedBy == GuidOfActor())
            return BadRequest(new { error = "You requested this write-off — someone else must approve it." });
        w.Status = "Approved"; w.ApprovedBy = GuidOfActor();
        Audit.Log(_db, Actor, "WriteOff.Approve", "WriteOff", id, $"KES {w.Amount:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { message = "Write-off approved." });
    }

    [HttpPost("{id:guid}/reject")]
    [Authorize(Roles = Rbac.Approvers)]
    public async Task<ActionResult> Reject(Guid id)
    {
        var w = await _db.WriteOffs.FirstOrDefaultAsync(x => x.Id == id);
        if (w is null) return NotFound(new { error = "Not found." });
        if (w.Status != "Pending") return Conflict(new { error = "Already resolved." });
        w.Status = "Rejected"; w.ApprovedBy = GuidOfActor();
        Audit.Log(_db, Actor, "WriteOff.Reject", "WriteOff", id, null);
        await _db.SaveChangesAsync();
        return Ok(new { message = "Write-off rejected." });
    }

    private Guid? GuidOfActor() => Guid.TryParse(User.FindFirst("sub")?.Value, out var g) ? g : null;
}

/// <summary>§4.7 Credit notes against invoices.</summary>
[ApiController]
[Route("api/credit-notes")]
[Tags("Credit notes")]
[Authorize(Roles = Rbac.FinanceOversight)]   // Director can READ; writes tightened per-action
public class CreditNotesController : ControllerBase
{
    private readonly AppDbContext _db;
    public CreditNotesController(AppDbContext db) => _db = db;
    private ClaimsActor Actor => new(User.FindFirst("name")?.Value ?? "Unknown");

    [HttpGet]
    public async Task<object> List()
    {
        var invoices = await _db.Invoices.ToDictionaryAsync(i => i.Id, i => i.UnitNumber);
        var items = await _db.CreditNotes.OrderByDescending(c => c.CreatedAt).Take(50).ToListAsync();
        return new { items = items.Select(c => new { c.Id, unit = invoices.GetValueOrDefault(c.InvoiceId, "—"), c.Amount, c.Reason, c.CreatedAt }) };
    }

    public record CreditNoteUpsert(Guid InvoiceId, decimal Amount, string Reason);

    [HttpPost]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Create(CreditNoteUpsert dto)
    {
        if (!await _db.Invoices.AnyAsync(i => i.Id == dto.InvoiceId)) return NotFound(new { error = "Invoice not found." });
        if (dto.Amount <= 0) return BadRequest(new { error = "Amount must be positive." });
        if (string.IsNullOrWhiteSpace(dto.Reason)) return BadRequest(new { error = "A reason is required." });
        var room = await InvoiceRoom.OwedAsync(_db, dto.InvoiceId);
        if (dto.Amount > room) return BadRequest(new { error = $"Only KES {Math.Max(0, room):N0} is still owed on this invoice." });
        var c = new CreditNote { InvoiceId = dto.InvoiceId, Amount = dto.Amount, Reason = dto.Reason.Trim(), IssuedBy = GuidOfActor() };
        _db.CreditNotes.Add(c);
        Audit.Log(_db, Actor, "CreditNote.Create", "Invoice", dto.InvoiceId, $"KES {dto.Amount:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { id = c.Id, message = "Credit note issued." });
    }

    private Guid? GuidOfActor() => Guid.TryParse(User.FindFirst("sub")?.Value, out var g) ? g : null;
}

/// <summary>§4.7 / §5.4 Owner payouts with an approval lifecycle.</summary>
[ApiController]
[Route("api/owner-payouts")]
[Tags("Owner payouts")]
[Authorize(Roles = Rbac.FinanceOversight)]
public class OwnerPayoutsController : ControllerBase
{
    private readonly AppDbContext _db;
    public OwnerPayoutsController(AppDbContext db) => _db = db;
    private ClaimsActor Actor => new(User.FindFirst("name")?.Value ?? "Unknown");

    [HttpGet]
    public async Task<object> List()
    {
        var owners = await _db.Owners.ToDictionaryAsync(o => o.Id, o => o.FullName);
        var items = await _db.OwnerPayouts.OrderByDescending(p => p.CreatedAt).Take(50).ToListAsync();
        return new { items = items.Select(p => new { p.Id, owner = owners.GetValueOrDefault(p.OwnerId, "—"), p.Period, p.GrossKes, p.FeeKes, p.NetKes, p.Status }) };
    }

    /// <summary>Compute a draft payout for an owner for a period (gross − service charge retained).</summary>
    [HttpPost("compute")]
    public async Task<ActionResult> Compute(ComputePayout dto)
    {
        var owner = await _db.Owners.FirstOrDefaultAsync(o => o.Id == dto.OwnerId);
        if (owner is null) return NotFound(new { error = "Owner not found." });
        var units = await _db.Units.Where(u => u.OwnerId == dto.OwnerId).ToListAsync();
        var unitNos = units.Select(u => u.UnitNumber).ToList();

        // Resolve the period ("2026-07" or "July 2026") to a month window so we
        // sum only THAT period's collections — not all-time.
        var (periodStart, periodEnd) = ResolvePeriod(dto.Period);

        var gross = await _db.Payments
            .Where(p => !p.IsReversed && unitNos.Contains(p.UnitNumber)
                        && p.PaidAt >= periodStart && p.PaidAt < periodEnd)
            .SumAsync(p => (decimal?)p.Amount) ?? 0;

        // Water is a pass-through — exclude it, exactly as the owner portal does,
        // so the SAVED payout matches what the owner sees on their dashboard.
        var ownerInvoices = await _db.Invoices.Include(i => i.Lines)
            .Where(i => unitNos.Contains(i.UnitNumber)).ToListAsync();
        var allNonReversed = await _db.Payments.Where(p => !p.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(ownerInvoices, allNonReversed, await BillingMath.CreditsAsync(_db));
        var water = ownerInvoices
            .Where(i => i.IssuedAt >= periodStart && i.IssuedAt < periodEnd)
            .Sum(i => alloc[i.Id].PaidByType.GetValueOrDefault(ChargeTypes.Water));

        var fee = units.Where(u => u.Leases.Any(l => l.IsActive)).Sum(u => u.ServiceCharge);
        var ownerGross = gross - water;
        var net = Math.Max(0, ownerGross - fee);
        var payout = new OwnerPayout { OwnerId = dto.OwnerId, Period = dto.Period, GrossKes = ownerGross, FeeKes = fee, NetKes = net };
        _db.OwnerPayouts.Add(payout);
        Audit.Log(_db, Actor, "OwnerPayout.Compute", "Owner", dto.OwnerId, $"{dto.Period}: net KES {net:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { id = payout.Id, grossKes = ownerGross, waterPassThroughKes = water, feeKes = fee, netKes = net, message = $"Draft payout KES {net:N0} for {owner.FullName}." });
    }

    public record ComputePayout(Guid OwnerId, string Period);

    /// <summary>Parse a period label ("2026-07" or "July 2026") into a half-open
    /// month window [start .. end] in UTC. Falls back to the current month if unparseable.</summary>
    private static (DateTime start, DateTime end) ResolvePeriod(string period)
    {
        DateTime start;
        if (DateTime.TryParse(period + "-01", System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var p1))
            start = new DateTime(p1.Year, p1.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        else if (DateTime.TryParse(period, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var p2))
            start = new DateTime(p2.Year, p2.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        else
        {
            var now = DateTime.UtcNow;
            start = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        }
        return (start, start.AddMonths(1));
    }

    [HttpPost("{id:guid}/approve")]
    [Authorize(Roles = Rbac.Approvers)]
    public async Task<ActionResult> Approve(Guid id)
    {
        var p = await _db.OwnerPayouts.FirstOrDefaultAsync(x => x.Id == id);
        if (p is null) return NotFound(new { error = "Not found." });
        if (p.Status != "Draft") return Conflict(new { error = "Already processed." });
        p.Status = "Approved";
        Audit.Log(_db, Actor, "OwnerPayout.Approve", "OwnerPayout", id, $"KES {p.NetKes:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { message = "Payout approved." });
    }

    [HttpPost("{id:guid}/mark-paid")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> MarkPaid(Guid id)
    {
        var p = await _db.OwnerPayouts.FirstOrDefaultAsync(x => x.Id == id);
        if (p is null) return NotFound(new { error = "Not found." });
        if (p.Status != "Approved") return Conflict(new { error = "Approve it first." });
        p.Status = "Paid";
        Audit.Log(_db, Actor, "OwnerPayout.Paid", "OwnerPayout", id, null);
        await _db.SaveChangesAsync();
        return Ok(new { message = "Payout marked paid." });
    }
}

/// <summary>§4.7 / §5.6 The audit trail — read-only, senior roles.</summary>
[ApiController]
[Route("api/audit-logs")]
[Tags("Audit")]
[Authorize(Roles = Rbac.FinanceOversight)]
public class AuditLogsController : ControllerBase
{
    private readonly AppDbContext _db;
    public AuditLogsController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List(string? search)
    {
        var q = _db.AuditLogs.AsQueryable();
        if (!string.IsNullOrWhiteSpace(search))
        {
            var s = search.Trim().ToLowerInvariant();
            q = q.Where(a => a.Actor.ToLower().Contains(s) || a.Action.ToLower().Contains(s) || a.EntityType.ToLower().Contains(s));
        }
        var items = await q.OrderByDescending(a => a.CreatedAt).Take(100)
            .Select(a => new { a.Id, a.Actor, a.Action, a.EntityType, a.EntityId, a.Detail, a.CreatedAt }).ToListAsync();
        return new { items };
    }
}

internal static class InvoiceRoom
{
    /// <summary>What is still collectible on one invoice: billed − cash applied −
    /// credit notes − approved write-offs. Pending write-offs count too, so two
    /// requests can't jointly forgive more than is owed.</summary>
    internal static async Task<decimal> OwedAsync(AppDbContext db, Guid invoiceId)
    {
        var inv = await db.Invoices.Include(i => i.Lines).FirstAsync(i => i.Id == invoiceId);
        var invoices = await db.Invoices.Include(i => i.Lines).Where(i => i.TenantRecordId == inv.TenantRecordId).ToListAsync();
        var payments = await db.Payments.Where(p => p.TenantRecordId == inv.TenantRecordId && !p.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(db));
        var pending = await db.WriteOffs.Where(w => w.InvoiceId == invoiceId && w.Status == "Pending").SumAsync(w => (decimal?)w.Amount) ?? 0;
        return BillingMath.Owed(inv, alloc) - pending;
    }
}
