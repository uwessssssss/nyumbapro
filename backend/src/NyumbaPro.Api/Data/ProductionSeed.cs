using NyumbaPro.Api.Entities;
using Microsoft.EntityFrameworkCore;

namespace NyumbaPro.Api.Data;

/// <summary>
/// What a REAL deployment needs on first boot — and nothing else.
///
/// DemoSeed creates sample companies and accounts whose password is written in
/// this public repository, including a SuperAdmin. On a real server that would
/// hand anyone the keys to every company. So outside development (unless
/// SEED_DEMO=true is set deliberately, e.g. for a sales demo box) only this runs:
///   • the platform's own company record and the three plans, and
///   • ONE SuperAdmin, taken from PLATFORM_ADMIN_EMAIL / PLATFORM_ADMIN_PASSWORD,
///     created only if no SuperAdmin exists yet.
/// </summary>
public static class ProductionSeed
{
    public static readonly Guid PlatformTenantId = Guid.Parse("00000000-0000-0000-0000-000000000001");

    public static void Seed(AppDbContext db, ILogger log)
    {
        if (!db.SaasTenants.IgnoreQueryFilters().Any(t => t.Id == PlatformTenantId))
            db.SaasTenants.Add(new SaasTenant { Id = PlatformTenantId, CompanyName = "— NyumbaPro Platform —", Plan = "—", UnitQuota = 0 });

        if (!db.Plans.Any())
            db.Plans.AddRange(
                new Plan { Code = "starter", Name = "Starter", PriceKes = 2500, UnitLimit = 20 },
                new Plan { Code = "growth", Name = "Growth", PriceKes = 6500, UnitLimit = 100 },
                new Plan { Code = "agency", Name = "Agency", PriceKes = 15000, UnitLimit = null });

        if (!db.AppUsers.IgnoreQueryFilters().Any(u => u.Role == AppRole.SuperAdmin))
        {
            var email = Environment.GetEnvironmentVariable("PLATFORM_ADMIN_EMAIL")?.Trim().ToLowerInvariant();
            var pass = Environment.GetEnvironmentVariable("PLATFORM_ADMIN_PASSWORD");
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrEmpty(pass))
                log.LogWarning("No SuperAdmin exists. Set PLATFORM_ADMIN_EMAIL and PLATFORM_ADMIN_PASSWORD and restart to create one.");
            else if (pass.Length < 12 || pass == "Password123!")
                throw new InvalidOperationException("PLATFORM_ADMIN_PASSWORD must be at least 12 characters and not the public demo password.");
            else
            {
                db.AppUsers.Add(new AppUser
                {
                    TenantId = PlatformTenantId, FullName = "Platform Admin", Email = email,
                    PasswordHash = BCrypt.Net.BCrypt.HashPassword(pass), Role = AppRole.SuperAdmin, Status = AppUserStatus.Active,
                });
                log.LogInformation("Created the platform SuperAdmin {Email}. Remove PLATFORM_ADMIN_PASSWORD from the environment now.", email);
            }
        }
        db.SaveChanges();
    }
}
