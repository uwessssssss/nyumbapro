using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// The staff side of two tenant-portal conversations: lease renewal requests and
/// general messages. These are where "I'd like to stay another year" and "quick
/// question about my water bill" land, instead of a lost phone call. Manager-
/// scoped so a manager sees only requests from tenants in their properties.
/// </summary>
[ApiController]
[Route("api/tenant-requests")]
[Tags("Tenant requests")]
[Authorize(Roles = Rbac.Staff)]
public class TenantRequestsController : ControllerBase
{
    private readonly AppDbContext _db;
    public TenantRequestsController(AppDbContext db) => _db = db;

    private ClaimsActor Actor => new(User.FindFirst("name")?.Value ?? "Unknown");

    // Resolve which tenant-record ids are in this staff member's property scope.
    // Renewals/messages carry a unit number, so we map scope → unit numbers.
    private async Task<HashSet<string>?> ScopedUnitNumbersAsync()
    {
        var scope = User.ScopedPropertyIds();
        if (scope is null) return null; // full access
        var nums = await _db.Units.Where(u => scope.Contains(u.PropertyId))
            .Select(u => u.UnitNumber).ToListAsync();
        return nums.ToHashSet();
    }

    // ── Renewals ──────────────────────────────────────────────────────────

    /// <summary>The renewals worklist — pending first, so nothing lapses silently.</summary>
    [HttpGet("renewals")]
    public async Task<object> Renewals([FromQuery] string? status)
    {
        var scopedUnits = await ScopedUnitNumbersAsync();
        var q = _db.LeaseRenewalRequests.AsQueryable();
        if (!string.IsNullOrWhiteSpace(status) && status != "all")
            q = q.Where(r => r.Status == status);

        var all = await q.OrderByDescending(r => r.CreatedAt).ToListAsync();
        if (scopedUnits is not null) all = all.Where(r => scopedUnits.Contains(r.UnitNumber)).ToList();

        // Pending to the top regardless of date.
        var rows = all
            .OrderBy(r => r.Status == "Pending" ? 0 : 1)
            .ThenByDescending(r => r.CreatedAt)
            .Select(r => new
            {
                r.Id, r.TenantName, r.UnitNumber, r.RequestedMonths, r.Status,
                r.TenantNote, r.StaffNote, r.CreatedAt, r.CurrentEndDate, r.LeaseId,
                proposedEndDate = r.CurrentEndDate.AddMonths(r.RequestedMonths),
            });
        return new
        {
            items = rows,
            pending = all.Count(r => r.Status == "Pending"),
        };
    }

    public record RenewalDecision(string? StaffNote);

    /// <summary>Approve a renewal — records the decision. Staff then action the new
    /// term via a rent review or a fresh lease (kept explicit, not auto-magic).</summary>
    [HttpPost("renewals/{id:guid}/approve")]
    public async Task<ActionResult> ApproveRenewal(Guid id, RenewalDecision dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "renewal", id)) return NotFound(new { error = "Not found." });
        var r = await _db.LeaseRenewalRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (r is null) return NotFound(new { error = "Renewal request not found." });
        if (r.Status != "Pending") return BadRequest(new { error = $"This request is already {r.Status.ToLower()}." });

        r.Status = "Approved";
        r.StaffNote = string.IsNullOrWhiteSpace(dto.StaffNote) ? null : dto.StaffNote.Trim();
        r.ResolvedAt = DateTime.UtcNow;
        Audit.Log(_db, Actor, "Renewal.Approve", "LeaseRenewalRequest", id,
            $"{r.TenantName} · {r.UnitNumber} · +{r.RequestedMonths}mo");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Renewal approved for {r.TenantName}. Action the new term with a rent review on their lease." });
    }

    /// <summary>Decline a renewal, with a reason the tenant will see.</summary>
    [HttpPost("renewals/{id:guid}/decline")]
    public async Task<ActionResult> DeclineRenewal(Guid id, RenewalDecision dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "renewal", id)) return NotFound(new { error = "Not found." });
        var r = await _db.LeaseRenewalRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (r is null) return NotFound(new { error = "Renewal request not found." });
        if (r.Status != "Pending") return BadRequest(new { error = $"This request is already {r.Status.ToLower()}." });

        r.Status = "Declined";
        r.StaffNote = string.IsNullOrWhiteSpace(dto.StaffNote) ? null : dto.StaffNote.Trim();
        r.ResolvedAt = DateTime.UtcNow;
        Audit.Log(_db, Actor, "Renewal.Decline", "LeaseRenewalRequest", id, $"{r.TenantName} · {r.UnitNumber}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Renewal declined for {r.TenantName}." });
    }

    // ── Messages ──────────────────────────────────────────────────────────

    /// <summary>Tenant message threads — open (unanswered) first.</summary>
    [HttpGet("messages")]
    public async Task<object> Messages([FromQuery] string? status)
    {
        var scopedUnits = await ScopedUnitNumbersAsync();
        var q = _db.TenantMessages.AsQueryable();
        if (!string.IsNullOrWhiteSpace(status) && status != "all")
            q = q.Where(m => m.Status == status);

        var all = await q.OrderByDescending(m => m.CreatedAt).ToListAsync();
        if (scopedUnits is not null) all = all.Where(m => scopedUnits.Contains(m.UnitNumber)).ToList();

        var rows = all
            .OrderBy(m => m.Status == "Open" ? 0 : 1)
            .ThenByDescending(m => m.CreatedAt)
            .Select(m => new
            {
                m.Id, m.TenantName, m.UnitNumber, m.Subject, m.Body, m.Status,
                m.StaffReply, m.RepliedBy, m.RepliedAt, m.CreatedAt,
            });
        return new { items = rows, open = all.Count(m => m.Status == "Open") };
    }

    public record ReplyDto(string Reply);

    /// <summary>Reply to a tenant message — marks it answered and records who replied.</summary>
    [HttpPost("messages/{id:guid}/reply")]
    public async Task<ActionResult> Reply(Guid id, ReplyDto dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "tenantmessage", id)) return NotFound(new { error = "Not found." });
        if (string.IsNullOrWhiteSpace(dto.Reply)) return BadRequest(new { error = "Write a reply first." });
        var m = await _db.TenantMessages.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Message not found." });

        m.StaffReply = dto.Reply.Trim();
        m.RepliedBy = Actor.Name;
        m.RepliedAt = DateTime.UtcNow;
        m.Status = "Answered";
        Audit.Log(_db, Actor, "TenantMessage.Reply", "TenantMessage", id, $"{m.TenantName} · {m.UnitNumber}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Replied to {m.TenantName}." });
    }

    /// <summary>Close a message thread.</summary>
    [HttpPost("messages/{id:guid}/close")]
    public async Task<ActionResult> Close(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "tenantmessage", id)) return NotFound(new { error = "Not found." });
        var m = await _db.TenantMessages.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Message not found." });
        m.Status = "Closed";
        await _db.SaveChangesAsync();
        return Ok(new { message = "Thread closed." });
    }
}
