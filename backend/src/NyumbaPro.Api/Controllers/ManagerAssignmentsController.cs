using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Blueprint §4.3.3 — Admin assigns Managers to properties. Exactly one active
/// Manager per property (assigning replaces the previous one); a Manager can
/// hold any number of properties. The Manager's scope lands in their JWT at
/// next login.
/// </summary>
[ApiController]
[Route("api/manager-assignments")]
[Tags("Manager assignments")]
[Authorize(Roles = Rbac.AdminOnly)]
public class ManagerAssignmentsController : ControllerBase
{
    private readonly AppDbContext _db;
    public ManagerAssignmentsController(AppDbContext db) => _db = db;

    /// <summary>Current property→manager map.</summary>
    [HttpGet]
    public async Task<object> List()
    {
        var users = await _db.AppUsers.ToDictionaryAsync(u => u.Id, u => u.FullName);
        var rows = await _db.Properties
            .Select(p => new { p.Id, p.Name })
            .ToListAsync();
        var active = await _db.ManagerAssignments.Where(a => a.IsActive).ToListAsync();
        return new
        {
            items = rows.Select(p =>
            {
                var a = active.FirstOrDefault(x => x.PropertyId == p.Id);
                return new
                {
                    propertyId = p.Id, propertyName = p.Name,
                    managerUserId = a?.ManagerUserId,
                    managerName = a is null ? null : users.GetValueOrDefault(a.ManagerUserId),
                };
            }),
        };
    }

    /// <summary>All active users with the Manager role — the assignment dropdown.</summary>
    [HttpGet("managers")]
    public async Task<object> Managers()
    {
        var items = await _db.AppUsers
            .Where(u => u.Role == AppRole.Manager && u.Status == AppUserStatus.Active)
            .Select(u => new { id = u.Id, name = u.FullName, email = u.Email })
            .ToListAsync();
        return new { items };
    }

    public record AssignRequest(Guid PropertyId, Guid ManagerUserId);

    /// <summary>Assign (or reassign) a property's Manager. Replaces any existing active assignment.</summary>
    [HttpPost]
    public async Task<ActionResult> Assign(AssignRequest req)
    {
        var prop = await _db.Properties.FirstOrDefaultAsync(p => p.Id == req.PropertyId);
        if (prop is null) return NotFound(new { error = "Property not found." });

        var user = await _db.AppUsers.FirstOrDefaultAsync(u => u.Id == req.ManagerUserId);
        if (user is null || user.Role != AppRole.Manager || user.Status != AppUserStatus.Active)
            return BadRequest(new { error = "Pick an active user with the Manager role." });

        // One active Manager per property — deactivate whoever held it.
        var existing = await _db.ManagerAssignments
            .Where(a => a.PropertyId == req.PropertyId && a.IsActive).ToListAsync();
        foreach (var a in existing) a.IsActive = false;

        _db.ManagerAssignments.Add(new ManagerPropertyAssignment
        {
            ManagerUserId = req.ManagerUserId, PropertyId = req.PropertyId,
        });
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{user.FullName} now manages {prop.Name}. Their scope updates at next login." });
    }
}
