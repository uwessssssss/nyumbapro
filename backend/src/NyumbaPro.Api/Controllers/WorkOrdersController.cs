using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Maintenance as a real work-order workflow, not a to-do list. A request moves
/// Open -> Assigned -> InProgress -> Resolved -> Closed, each priority carries an
/// SLA clock, a vendor is a linked record (so they get their own queue), and
/// closing a job with a cost raises an expense against the property automatically.
///
/// The tenant reports; a manager triages, prices and schedules; the vendor works
/// and resolves; finance closes and pays. Everyone sees only their slice.
/// </summary>
[ApiController]
[Route("api/workorders")]
[Tags("WorkOrders")]
[Authorize]
public class WorkOrdersController : ControllerBase
{
    private readonly AppDbContext _db;
    public WorkOrdersController(AppDbContext db) => _db = db;

    // Hours-to-resolve by priority. The SLA clock starts when the job is triaged.
    private static int SlaHours(string priority) => priority switch
    {
        "Emergency" => 4,
        "Urgent" => 24,
        "Low" => 168,      // a week
        _ => 72,           // Normal: three days
    };

    private static object View(MaintenanceRequest m, DateTime now) => new
    {
        m.Id, m.TenantName, m.UnitNumber, m.Category, m.Title, m.Description,
        m.Status, m.Priority, m.VendorName, m.VendorId,
        m.CreatedAt, m.SlaDueAt, m.ScheduledAt, m.ResolvedAt, m.ClosedAt,
        m.QuotedCostKes, m.ActualCostKes, m.ResolutionNote, m.InternalNote,
        // Is the SLA clock red? Only meaningful while the job is still live.
        overdue = m.SlaDueAt is DateTime due && m.Status is not ("Resolved" or "Closed" or "Cancelled") && due < now,
        hoursLeft = m.SlaDueAt is DateTime d && m.Status is not ("Resolved" or "Closed" or "Cancelled")
            ? (int)Math.Round((d - now).TotalHours) : (int?)null,
    };

    /// <summary>The board. Managers see their properties; finance/admin see all.</summary>
    [HttpGet]
    [Authorize(Roles = Rbac.StaffAndDirector)]
    public async Task<object> Board([FromQuery] string? status, [FromQuery] string? priority)
    {
        var now = DateTime.UtcNow;
        var scope = User.ScopedPropertyIds();
        var q = _db.MaintenanceRequests.AsQueryable();

        if (scope != null)
        {
            var unitIds = await _db.Units.Where(u => scope.Contains(u.PropertyId)).Select(u => u.Id).ToListAsync();
            q = q.Where(m => m.UnitId != null && unitIds.Contains(m.UnitId.Value));
        }
        if (!string.IsNullOrWhiteSpace(status) && status != "all") q = q.Where(m => m.Status == status);
        if (!string.IsNullOrWhiteSpace(priority) && priority != "all") q = q.Where(m => m.Priority == priority);

        var list = await q.OrderByDescending(m => m.CreatedAt).Take(200).ToListAsync();
        var all = await _db.MaintenanceRequests.ToListAsync();

        return new
        {
            items = list.Select(m => View(m, now)),
            summary = new
            {
                open = all.Count(m => m.Status is "Open" or "Assigned" or "InProgress"),
                unassigned = all.Count(m => m.Status == "Open"),
                overdue = all.Count(m => m.SlaDueAt is DateTime d && m.Status is not ("Resolved" or "Closed" or "Cancelled") && d < now),
                awaitingClose = all.Count(m => m.Status == "Resolved"),
                emergencies = all.Count(m => m.Priority == "Emergency" && m.Status is not ("Resolved" or "Closed" or "Cancelled")),
            },
        };
    }

    public record TriageDto(string Priority, Guid? VendorId, decimal? QuotedCostKes, DateTime? ScheduledAt, string? InternalNote);

    /// <summary>
    /// Triage: set priority (which starts the SLA clock), optionally assign a
    /// vendor, quote a cost and schedule a visit. This is the manager's move.
    /// </summary>
    [HttpPost("{id:guid}/triage")]
    [Authorize(Roles = Rbac.PropertyOps)]
    public async Task<ActionResult> Triage(Guid id, TriageDto dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "maintenance", id)) return NotFound(new { error = "Not found." });
        var m = await _db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Request not found." });
        if (m.Status is "Closed" or "Cancelled") return BadRequest(new { error = "That job is already closed." });

        var priority = string.IsNullOrWhiteSpace(dto.Priority) ? "Normal" : dto.Priority.Trim();
        m.Priority = priority;
        // The clock runs from now, the moment a human sized the job.
        m.SlaDueAt = DateTime.UtcNow.AddHours(SlaHours(priority));
        m.QuotedCostKes = dto.QuotedCostKes;
        m.ScheduledAt = dto.ScheduledAt;
        if (!string.IsNullOrWhiteSpace(dto.InternalNote)) m.InternalNote = dto.InternalNote.Trim();

        if (dto.VendorId is Guid vid)
        {
            var v = await _db.Vendors.FirstOrDefaultAsync(x => x.Id == vid && x.IsActive);
            if (v is null) return NotFound(new { error = "That vendor isn't on the active list." });
            m.VendorId = v.Id; m.VendorName = v.Name;
            m.Status = "Assigned";
        }
        else if (m.Status == "Open") { /* stays Open until a vendor is picked */ }

        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "WorkOrder.Triage", "MaintenanceRequest", id, $"{priority}, SLA {m.SlaDueAt:d MMM HH:mm}{(m.VendorName != null ? $", {m.VendorName}" : "")}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Triaged as {priority} — due {m.SlaDueAt:ddd d MMM, HH:mm}." });
    }

    /// <summary>Vendor (or staff) marks work started.</summary>
    [HttpPost("{id:guid}/start")]
    public async Task<ActionResult> Start(Guid id)
    {
        var m = await _db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Request not found." });
        if (!await CanVendorTouch(m)) return Forbid();
        m.Status = "InProgress";
        await _db.SaveChangesAsync();
        return Ok(new { message = "Marked in progress." });
    }

    public record ResolveDto(string ResolutionNote, decimal? ActualCostKes);

    /// <summary>Vendor resolves: what was done, and what it cost. Not closed yet — finance closes.</summary>
    [HttpPost("{id:guid}/resolve")]
    public async Task<ActionResult> Resolve(Guid id, ResolveDto dto)
    {
        var m = await _db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Request not found." });
        if (!await CanVendorTouch(m)) return Forbid();
        if (string.IsNullOrWhiteSpace(dto.ResolutionNote)) return BadRequest(new { error = "Say what was done." });

        m.Status = "Resolved";
        m.ResolvedAt = DateTime.UtcNow;
        m.ResolutionNote = dto.ResolutionNote.Trim();
        if (dto.ActualCostKes is decimal c) m.ActualCostKes = c;

        Audit.Log(_db, new ClaimsActor(m.VendorName ?? User.FindFirst("name")?.Value ?? "Vendor"),
            "WorkOrder.Resolve", "MaintenanceRequest", id, dto.ResolutionNote!.Trim());
        await _db.SaveChangesAsync();
        return Ok(new { message = "Resolved — awaiting sign-off from the office." });
    }

    public record CloseDto(decimal? ActualCostKes, int? Rating, bool RaiseExpense = true);

    /// <summary>
    /// Finance closes the job. If there's a cost and RaiseExpense is on, an
    /// expense is created against the property so it lands in the P&amp;L — no
    /// double entry, no forgotten bill. Optionally rate the vendor.
    /// </summary>
    [HttpPost("{id:guid}/close")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Close(Guid id, CloseDto dto)
    {
        var m = await _db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Request not found." });
        if (m.Status == "Closed") return BadRequest(new { error = "Already closed." });

        if (dto.ActualCostKes is decimal c) m.ActualCostKes = c;
        m.Status = "Closed";
        m.ClosedAt = DateTime.UtcNow;

        // Raise the expense once, against the unit's property.
        if (dto.RaiseExpense && m.ActualCostKes is decimal cost && cost > 0 && m.ExpenseId is null)
        {
            var unit = m.UnitId is Guid muid ? await _db.Units.FirstOrDefaultAsync(u => u.Id == muid) : null;
            var exp = new Expense
            {
                Category = m.Category is "Plumbing" or "Electrical" ? "Repairs" : "Maintenance",
                Description = $"Work order: {m.Title} ({m.UnitNumber})" + (m.VendorName != null ? $" — {m.VendorName}" : ""),
                Amount = cost,
                PropertyId = unit?.PropertyId,   // nullable — never invent an empty FK
                IncurredAt = DateTime.UtcNow,
                Status = "Approved",
            };
            _db.Expenses.Add(exp);
            m.ExpenseId = exp.Id;
        }

        // Roll up vendor stats.
        if (m.VendorId is Guid vid)
        {
            var v = await _db.Vendors.FirstOrDefaultAsync(x => x.Id == vid);
            if (v != null)
            {
                v.JobsCompleted += 1;
                if (m.ActualCostKes is decimal ac) v.TotalBilledKes += ac;
                if (dto.Rating is int r && r is >= 1 and <= 5) { v.RatingSum += r; v.RatingCount += 1; }
            }
        }

        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "WorkOrder.Close", "MaintenanceRequest", id,
            $"Closed{(m.ActualCostKes is decimal ac2 ? $" at KES {ac2:N0}" : "")}{(m.ExpenseId != null ? " — expense raised" : "")}");
        await _db.SaveChangesAsync();
        return Ok(new
        {
            message = m.ExpenseId != null
                ? $"Closed — KES {m.ActualCostKes:N0} posted to expenses."
                : "Closed.",
        });
    }

    [HttpPost("{id:guid}/cancel")]
    [Authorize(Roles = Rbac.PropertyOps)]
    public async Task<ActionResult> Cancel(Guid id, [FromBody] CancelDto dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "maintenance", id)) return NotFound(new { error = "Not found." });
        var m = await _db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Request not found." });
        m.Status = "Cancelled";
        m.InternalNote = dto.Reason?.Trim() ?? m.InternalNote;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Cancelled." });
    }
    public record CancelDto(string? Reason);

    // ── the vendor's own queue ────────────────────────────────────────────

    /// <summary>
    /// A vendor signs in and sees only the jobs assigned to them, newest first.
    /// (Vendor accounts reuse the AppUser table with a VendorId claim; for now
    /// this is scoped by the vendorId query param a portal link carries.)
    /// </summary>
    [HttpGet("vendor/{vendorId:guid}")]
    [Authorize(Roles = Rbac.StaffAndDirector)]
    public async Task<object> VendorQueue(Guid vendorId)
    {
        var now = DateTime.UtcNow;
        var scopedUnits = await User.ScopedUnitIdsAsync(_db);
        var jobs = await _db.MaintenanceRequests
            .Where(m => m.VendorId == vendorId && m.Status != "Closed" && m.Status != "Cancelled")
            .Where(m => scopedUnits == null || (m.UnitId != null && scopedUnits.Contains(m.UnitId.Value)))
            .OrderByDescending(m => m.Priority == "Emergency").ThenBy(m => m.SlaDueAt)
            .ToListAsync();
        return new { items = jobs.Select(m => View(m, now)) };
    }

    private async Task<bool> CanVendorTouch(MaintenanceRequest m)
    {
        // Staff can always act. A vendor could act on their own jobs once vendor
        // auth lands; today only staff roles reach these endpoints.
        // A Manager only on jobs in their own buildings: the cost entered at resolve
        // becomes an expense charged against that building's owner.
        var role = User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value ?? "";
        if (role is "Admin" or "Accountant") return true;
        if (role is "Manager") return await User.CanSeeEntityAsync(_db, "maintenance", m.Id);
        return false;
    }
}
