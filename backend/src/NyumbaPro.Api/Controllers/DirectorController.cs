using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// The Director's portfolio. Director ↔ Property is many-to-many: this
/// controller answers "which properties do I direct, who directs them with me,
/// and how are they doing" — plus Admin endpoints to manage the assignments.
/// </summary>
[ApiController]
[Route("api/director")]
[Tags("Director")]
[Authorize]   // per-action gates below (see AutomationController for why)
public class DirectorController : ControllerBase
{
    private readonly AppDbContext _db;
    public DirectorController(AppDbContext db) => _db = db;

    /// <summary>My properties, my co-directors, and each property's pulse.
    /// Admins see all properties (they direct everything by definition).</summary>
    [HttpGet("portfolio")]
    [Authorize(Roles = Rbac.Approvers)]   // Admin, Director
    public async Task<object> Portfolio()
    {
        var role = User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value;
        // "sub" may be remapped to NameIdentifier by the JWT handler — accept either.
        var subValue = User.FindFirst("sub")?.Value
            ?? User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        var userId = Guid.TryParse(subValue, out var g) ? g : Guid.Empty;

        var assignments = await _db.DirectorPropertyAssignments.Where(a => a.IsActive).ToListAsync();
        var directors = await _db.AppUsers.Where(u => u.Role == AppRole.Director)
            .ToDictionaryAsync(u => u.Id, u => u.FullName);

        var propQ = _db.Properties.AsQueryable();
        if (role == "Director")
        {
            var mine = assignments.Where(a => a.DirectorUserId == userId).Select(a => a.PropertyId).ToHashSet();
            propQ = propQ.Where(p => mine.Contains(p.Id));
        }
        var props = await propQ.OrderBy(p => p.Name).ToListAsync();
        var units = await _db.Units.ToListAsync();
        var leases = await _db.Leases.Where(l => l.IsActive).ToListAsync();
        var fixes = await _db.MaintenanceRequests.Where(m => m.Status != "Done").ToListAsync();

        return new
        {
            items = props.Select(p =>
            {
                var pu = units.Where(u => u.PropertyId == p.Id).ToList();
                var unitIds = pu.Select(u => u.Id).ToHashSet();
                var occ = leases.Count(l => unitIds.Contains(l.UnitId));
                var rentRoll = leases.Where(l => unitIds.Contains(l.UnitId)).Sum(l => l.RentAmount);
                return new
                {
                    id = p.Id, name = p.Name, address = p.Address,
                    units = pu.Count, occupied = occ,
                    occupancyPct = pu.Count == 0 ? 0 : (int)Math.Round(occ * 100.0 / pu.Count),
                    rentRollKes = rentRoll,
                    // MaintenanceRequest links via the reporting tenant → their active lease → unit.
                    openMaintenance = fixes.Count(f => leases.Any(l => l.LeaseTenantId == f.TenantRecordId && unitIds.Contains(l.UnitId))),
                    directors = assignments.Where(a => a.PropertyId == p.Id)
                        .Select(a => directors.GetValueOrDefault(a.DirectorUserId, "—"))
                        .Where(n => n != "—").OrderBy(n => n).ToList(),
                };
            }),
        };
    }

    /// <summary>All assignments + available directors — the Admin's management view.</summary>
    [HttpGet("assignments")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<object> Assignments()
    {
        var directors = await _db.AppUsers.Where(u => u.Role == AppRole.Director && u.Status == AppUserStatus.Active)
            .Select(u => new { u.Id, u.FullName }).ToListAsync();
        var props = await _db.Properties.Select(p => new { p.Id, p.Name }).ToListAsync();
        var links = await _db.DirectorPropertyAssignments.Where(a => a.IsActive).ToListAsync();
        return new
        {
            directors, properties = props,
            items = links.Select(a => new
            {
                a.Id, a.DirectorUserId, a.PropertyId,
                director = directors.FirstOrDefault(d => d.Id == a.DirectorUserId)?.FullName ?? "—",
                property = props.FirstOrDefault(p => p.Id == a.PropertyId)?.Name ?? "—",
            }),
        };
    }

    public record Assign(Guid DirectorUserId, Guid PropertyId);

    [HttpPost("assignments")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> Create(Assign dto)
    {
        var director = await _db.AppUsers.FirstOrDefaultAsync(u => u.Id == dto.DirectorUserId && u.Role == AppRole.Director);
        if (director is null) return NotFound(new { error = "That user isn't a Director." });
        var prop = await _db.Properties.FirstOrDefaultAsync(p => p.Id == dto.PropertyId);
        if (prop is null) return NotFound(new { error = "Property not found." });
        if (await _db.DirectorPropertyAssignments.AnyAsync(a => a.DirectorUserId == dto.DirectorUserId && a.PropertyId == dto.PropertyId && a.IsActive))
            return Conflict(new { error = $"{director.FullName} already directs {prop.Name}." });

        _db.DirectorPropertyAssignments.Add(new DirectorPropertyAssignment { DirectorUserId = dto.DirectorUserId, PropertyId = dto.PropertyId });
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Director.Assign", "Property", dto.PropertyId, $"{director.FullName} → {prop.Name}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{director.FullName} now directs {prop.Name}." });
    }

    [HttpPost("assignments/{id:guid}/remove")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> Remove(Guid id)
    {
        var a = await _db.DirectorPropertyAssignments.FirstOrDefaultAsync(x => x.Id == id);
        if (a is null) return NotFound(new { error = "Assignment not found." });
        a.IsActive = false;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Directorship removed." });
    }
}
