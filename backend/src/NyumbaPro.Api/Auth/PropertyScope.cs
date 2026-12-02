using System.Security.Claims;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;

namespace NyumbaPro.Api.Auth;

/// <summary>
/// Blueprint §1.3/§7: property-scoped access. Managers see ONLY their assigned
/// properties; Admin, Accountant and Director are unscoped (null). A Manager
/// with no assignments gets an empty list — fail-closed, they see nothing.
/// </summary>
public static class PropertyScope
{
    public static List<Guid>? ScopedPropertyIds(this ClaimsPrincipal user)
    {
        if (user.FindFirst(ClaimTypes.Role)?.Value != "Manager") return null;
        var raw = user.FindFirst("property_ids")?.Value;
        if (string.IsNullOrWhiteSpace(raw)) return new List<Guid>();
        return raw.Split(',', StringSplitOptions.RemoveEmptyEntries)
                  .Select(Guid.Parse).ToList();
    }

    /// <summary>
    /// May this caller see records belonging to a given tenant? Unscoped roles
    /// always may; a Manager only if the tenant holds a lease in one of their
    /// properties. Used to guard per-tenant endpoints (KYC, guarantors, consent,
    /// documents) that are keyed by tenant id rather than by property, so they
    /// can't be used as a side door around the scoped tenants list.
    /// </summary>
    public static async Task<bool> CanSeeTenantAsync(this ClaimsPrincipal user, AppDbContext db, Guid tenantRecordId)
    {
        var scope = user.ScopedPropertyIds();
        if (scope is null) return true;
        return await db.Leases.AnyAsync(l => l.LeaseTenantId == tenantRecordId
                                             && scope.Contains(l.Unit!.PropertyId));
    }
}
