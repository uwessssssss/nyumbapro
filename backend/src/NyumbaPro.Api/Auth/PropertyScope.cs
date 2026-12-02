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

    /// <summary>
    /// One answer to "may this user see records attached to that thing?", for every
    /// endpoint keyed by (kind, id): files, documents, consent. Non-managers see
    /// their whole company (the tenant filter still applies). A scoped Manager sees
    /// a record only if it belongs to one of their properties; anything that isn't
    /// tied to a property — or an unknown kind — is refused. Fail closed.
    /// </summary>
    public static async Task<bool> CanSeeEntityAsync(this ClaimsPrincipal user, AppDbContext db, string kind, Guid id)
    {
        var scope = user.ScopedPropertyIds();
        if (scope is null) return true;
        switch ((kind ?? "").ToLowerInvariant())
        {
            case "tenant": return await user.CanSeeTenantAsync(db, id);
            case "property": return scope.Contains(id);
            case "unit": return await db.Units.AnyAsync(u => u.Id == id && scope.Contains(u.PropertyId));
            case "lease": return await db.Leases.AnyAsync(l => l.Id == id && scope.Contains(l.Unit!.PropertyId));
            case "owner": return await db.Units.AnyAsync(u => u.OwnerId == id && scope.Contains(u.PropertyId));
            case "inspection": return await db.Inspections.AnyAsync(i => i.Id == id && scope.Contains(i.PropertyId));
            case "expense": return await db.Expenses.AnyAsync(e => e.Id == id && e.PropertyId != null && scope.Contains(e.PropertyId.Value));
            case "maintenance":
                // Requests carry a unit number, not an id — match it within the manager's buildings.
                var num = await db.MaintenanceRequests.Where(m => m.Id == id).Select(m => m.UnitNumber).FirstOrDefaultAsync();
                return num != null && await db.Units.AnyAsync(u => u.UnitNumber == num && scope.Contains(u.PropertyId));
            case "kyc":
                var kt = await db.KycDocuments.Where(k => k.Id == id).Select(k => (Guid?)k.TenantRecordId).FirstOrDefaultAsync();
                return kt is Guid ktid && await user.CanSeeTenantAsync(db, ktid);
            case "guarantor":
                var gt = await db.Guarantors.Where(g => g.Id == id).Select(g => (Guid?)g.TenantRecordId).FirstOrDefaultAsync();
                return gt is Guid gtid && await user.CanSeeTenantAsync(db, gtid);
            case "lead": return await db.Leads.AnyAsync(l => l.Id == id && db.Units.Any(u => u.Id == l.UnitId && scope.Contains(u.PropertyId)));
            case "vacancy": return await db.Vacancies.AnyAsync(v => v.Id == id && scope.Contains(v.PropertyId));
            case "key": return await db.KeyRegisters.AnyAsync(k => k.Id == id && db.Units.Any(u => u.Id == k.UnitId && scope.Contains(u.PropertyId)));
            case "renewal": return await db.LeaseRenewalRequests.AnyAsync(r => r.Id == id && db.Leases.Any(l => l.Id == r.LeaseId && scope.Contains(l.Unit!.PropertyId)));
            case "tenantmessage":
                var mt = await db.TenantMessages.Where(m => m.Id == id).Select(m => (Guid?)m.TenantRecordId).FirstOrDefaultAsync();
                return mt is Guid mtid && await user.CanSeeTenantAsync(db, mtid);
            default: return false;
        }
    }
}
