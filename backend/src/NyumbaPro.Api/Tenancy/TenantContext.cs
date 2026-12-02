namespace NyumbaPro.Api.Tenancy;

/// <summary>
/// Holds the current request's tenant. In this standalone build it's set by a
/// simple middleware from a header (X-Tenant-Id) or falls back to the seeded
/// demo tenant, so Swagger "just works". In your real system this comes from
/// the JWT tenant claim.
/// </summary>
public interface ITenantContext
{
    Guid TenantId { get; }
    void Set(Guid tenantId);
}

public class TenantContext : ITenantContext
{
    public Guid TenantId { get; private set; }
    public void Set(Guid tenantId) => TenantId = tenantId;
}
