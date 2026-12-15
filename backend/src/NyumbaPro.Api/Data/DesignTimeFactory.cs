using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;
using NyumbaPro.Api.Tenancy;

namespace NyumbaPro.Api.Data;

/// <summary>
/// Used ONLY by `dotnet ef` (migrations add / has-pending-model-changes). Without it the
/// tool boots Program.cs, which may pick the in-memory provider — and in-memory has no
/// migrations. Generating a migration never connects to the database.
/// </summary>
public class DesignTimeFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
    {
        var cs = Environment.GetEnvironmentVariable("DATABASE_URL");
        if (string.IsNullOrWhiteSpace(cs) || cs.StartsWith("postgres", StringComparison.OrdinalIgnoreCase))
            cs = "Host=localhost;Port=5432;Database=nyumbapro;Username=postgres;Password=postgres";
        var options = new DbContextOptionsBuilder<AppDbContext>().UseNpgsql(cs).Options;
        return new AppDbContext(options, new TenantContext());
    }
}
