using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// One search box for the whole app. Respects everything the rest of the system
/// enforces: the tenant filter is automatic, Managers only ever match units and
/// people inside their assigned properties, and money results are Finance-only.
/// </summary>
[ApiController]
[Route("api/search")]
[Tags("Search")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class SearchController : ControllerBase
{
    private readonly AppDbContext _db;
    public SearchController(AppDbContext db) => _db = db;

    public record Hit(string Kind, string Title, string Subtitle, string Href);

    [HttpGet]
    public async Task<object> Search([FromQuery] string q)
    {
        q = (q ?? "").Trim();
        if (q.Length < 2) return new { items = Array.Empty<Hit>() };

        var role = User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value ?? "";
        var isFinance = role is "Admin" or "Accountant";
        var scoped = PropertyScope.ScopedPropertyIds(User);   // null = every property

        var props = await _db.Properties
            .Where(p => scoped == null || scoped.Contains(p.Id))
            .Where(p => EF.Functions.Like(p.Name, $"%{q}%") || EF.Functions.Like(p.Address ?? "", $"%{q}%"))
            .OrderBy(p => p.Name).Take(4)
            .Select(p => new Hit("Property", p.Name, p.Address ?? "—", "/properties"))
            .ToListAsync();

        var units = await _db.Units
            .Where(u => scoped == null || scoped.Contains(u.PropertyId))
            .Where(u => EF.Functions.Like(u.UnitNumber, $"%{q}%"))
            .OrderBy(u => u.UnitNumber).Take(6)
            .Select(u => new Hit("Unit", u.UnitNumber, $"{u.Bedrooms}-bed · KES {u.RentAmount:N0}/mo", "/units"))
            .ToListAsync();

        // A tenant is reachable through their active lease's unit — that's how
        // Manager scoping applies to people, not just doors.
        var tenantQ = from t in _db.Tenants
                      where EF.Functions.Like(t.FullName, $"%{q}%")
                         || EF.Functions.Like(t.Phone, $"%{q}%")
                         || EF.Functions.Like(t.Email ?? "", $"%{q}%")
                      select t;
        var tenants = await tenantQ.OrderBy(t => t.FullName).Take(20).ToListAsync();
        if (scoped != null)
        {
            var okUnitIds = await _db.Units.Where(u => scoped.Contains(u.PropertyId)).Select(u => u.Id).ToListAsync();
            var okTenantIds = await _db.Leases.Where(l => l.IsActive && okUnitIds.Contains(l.UnitId))
                .Select(l => l.LeaseTenantId).ToListAsync();
            tenants = tenants.Where(t => okTenantIds.Contains(t.Id)).ToList();
        }
        var tenantHits = tenants.Take(6)
            .Select(t => new Hit("Tenant", t.FullName, string.IsNullOrWhiteSpace(t.Phone) ? (t.Email ?? "—") : t.Phone, "/tenants")).ToList();

        var hits = new List<Hit>();
        hits.AddRange(tenantHits);
        hits.AddRange(units);
        hits.AddRange(props);

        if (isFinance)
        {
            var owners = await _db.Owners
                .Where(o => EF.Functions.Like(o.FullName, $"%{q}%") || EF.Functions.Like(o.Phone, $"%{q}%"))
                .OrderBy(o => o.FullName).Take(3)
                .Select(o => new Hit("Owner", o.FullName, o.Phone, "/finance"))
                .ToListAsync();
            hits.AddRange(owners);

            var pays = await _db.Payments
                .Where(p => EF.Functions.Like(p.Reference, $"%{q}%") || EF.Functions.Like(p.TenantName, $"%{q}%"))
                .OrderByDescending(p => p.PaidAt).Take(4)
                .Select(p => new Hit("Payment", p.Reference, $"{p.TenantName} · KES {p.Amount:N0} · {p.Channel}", "/payments"))
                .ToListAsync();
            hits.AddRange(pays);
        }

        return new { items = hits.Take(14) };
    }
}
