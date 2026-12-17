using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// THE PLATFORM LEVEL — the system administrator who runs NyumbaPro itself.
/// Sits ABOVE companies: provisions management companies, sees the whole
/// hierarchy (company → properties → units), suspends/activates, and reads
/// platform metrics. Every cross-company read uses IgnoreQueryFilters
/// deliberately and is gated to SuperAdmin only.
/// </summary>
[ApiController]
[Route("api/platform")]
[Tags("Platform")]
[Authorize(Roles = Rbac.Platform)]
public class PlatformController : ControllerBase
{
    /// <summary>The platform's own tenant row — excluded from company lists.</summary>
    public static readonly Guid PlatformTenantId = Guid.Parse("00000000-0000-0000-0000-000000000001");

    private readonly AppDbContext _db;
    public PlatformController(AppDbContext db) => _db = db;

    /// <summary>A shown-once temporary password: 20 random characters (about 120 bits).
    /// It used to be 8 hex characters, and with no way to change a password it stayed for good.</summary>
    private static string TempPassword()
    {
        const string alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
        var chars = System.Security.Cryptography.RandomNumberGenerator.GetItems<char>(alphabet, 20);
        return $"Np-{new string(chars)}!";
    }

    /// <summary>Every management company with its subscription and portfolio size —
    /// the company → properties → units hierarchy made visible.</summary>
    [HttpGet("companies")]
    public async Task<object> Companies()
    {
        var tenants = await _db.SaasTenants.Where(t => t.Id != PlatformTenantId)
            .OrderBy(t => t.CompanyName).ToListAsync();
        var subs = await _db.Subscriptions.ToListAsync();
        var plans = await _db.Plans.ToDictionaryAsync(p => p.Id);
        var props = await _db.Properties.IgnoreQueryFilters()
            .GroupBy(p => p.TenantId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
        var units = await _db.Units.IgnoreQueryFilters()
            .GroupBy(u => u.TenantId).Select(g => new { g.Key, N = g.Count() }).ToDictionaryAsync(x => x.Key, x => x.N);
        var admins = await _db.AppUsers.IgnoreQueryFilters()
            .Where(u => u.Role == AppRole.Admin)
            .GroupBy(u => u.TenantId).Select(g => new { g.Key, Email = g.First().Email }).ToDictionaryAsync(x => x.Key, x => x.Email);

        return new
        {
            items = tenants.Select(t =>
            {
                var sub = subs.FirstOrDefault(s => s.SaasTenantId == t.Id);
                var plan = sub != null && plans.TryGetValue(sub.PlanId, out var pl) ? pl : null;
                return new
                {
                    id = t.Id, name = t.CompanyName, isActive = t.IsActive, createdAt = t.CreatedAt,
                    plan = plan?.Name ?? t.Plan, priceKes = plan?.PriceKes ?? 0,
                    subscriptionStatus = sub?.Status ?? "None", pendingPayment = sub?.PaymentReference,
                    properties = props.GetValueOrDefault(t.Id), units = units.GetValueOrDefault(t.Id),
                    adminEmail = admins.GetValueOrDefault(t.Id),
                };
            }),
        };
    }

    public record ProvisionCompany(string CompanyName, string AdminName, string AdminEmail, string PlanCode);

    /// <summary>Provision a management company: tenant + settings + subscription +
    /// its Admin (with a temporary password returned once).</summary>
    [HttpPost("companies")]
    public async Task<ActionResult> Provision(ProvisionCompany req)
    {
        if (string.IsNullOrWhiteSpace(req.CompanyName) || string.IsNullOrWhiteSpace(req.AdminEmail))
            return BadRequest(new { error = "Company name and admin email are required." });
        var email = req.AdminEmail.Trim().ToLower();
        if (await _db.AppUsers.IgnoreQueryFilters().AnyAsync(u => u.Email == email))
            return Conflict(new { error = "That email already has an account." });

        var plan = await _db.Plans.FirstOrDefaultAsync(p => p.Code == req.PlanCode.ToLower())
                   ?? await _db.Plans.FirstAsync(p => p.Code == "starter");
        var tenant = new SaasTenant { CompanyName = req.CompanyName.Trim(), Plan = plan.Name, UnitQuota = plan.UnitLimit ?? int.MaxValue };
        _db.SaasTenants.Add(tenant);
        _db.Subscriptions.Add(new Subscription { SaasTenantId = tenant.Id, PlanId = plan.Id, Status = "Active", CurrentPeriodEnd = DateTime.UtcNow.AddMonths(1) });

        var tempPassword = TempPassword();
        _db.CompanySettings.Add(new CompanySettings { TenantId = tenant.Id, CompanyName = tenant.CompanyName });
        _db.AppUsers.Add(new AppUser
        {
            TenantId = tenant.Id, FullName = req.AdminName.Trim(), Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(tempPassword),
            Role = AppRole.Admin, Status = AppUserStatus.Active,
        });
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            "Platform.ProvisionCompany", "SaasTenant", tenant.Id, req.CompanyName);
        await _db.SaveChangesAsync();
        // Production: email the credentials. Demo: returned once, here.
        return Ok(new { id = tenant.Id, adminEmail = email, tempPassword, message = $"{tenant.CompanyName} provisioned on {plan.Name}. Admin temp password (shown once): {tempPassword}" });
    }

    [HttpPost("companies/{id:guid}/toggle-active")]
    public async Task<ActionResult> ToggleActive(Guid id)
    {
        var t = await _db.SaasTenants.FirstOrDefaultAsync(x => x.Id == id);
        if (t is null || t.Id == PlatformTenantId) return NotFound(new { error = "Company not found." });
        t.IsActive = !t.IsActive;
        // Take effect on the next request, not after the 60-second cache runs out.
        HttpContext.RequestServices.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>().Remove($"company-active:{id}");
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            t.IsActive ? "Platform.Activate" : "Platform.Suspend", "SaasTenant", id, t.CompanyName);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{t.CompanyName} is now {(t.IsActive ? "active" : "suspended")}." });
    }

    /// <summary>Drill into one company: its properties (with unit counts), its
    /// staff, and its subscription. Cross-company read — SuperAdmin only.</summary>
    [HttpGet("companies/{id:guid}")]
    public async Task<ActionResult> Company(Guid id)
    {
        var t = await _db.SaasTenants.FirstOrDefaultAsync(x => x.Id == id && x.Id != PlatformTenantId);
        if (t is null) return NotFound(new { error = "Company not found." });

        var props = await _db.Properties.IgnoreQueryFilters().Where(p => p.TenantId == id)
            .OrderBy(p => p.Name).Select(p => new { p.Id, p.Name, p.Address }).ToListAsync();
        var units = await _db.Units.IgnoreQueryFilters().Where(u => u.TenantId == id)
            .Select(u => new { u.Id, u.PropertyId }).ToListAsync();
        var unitIds = units.Select(u => u.Id).ToHashSet();
        var leases = await _db.Leases.IgnoreQueryFilters()
            .Where(l => l.TenantId == id && l.IsActive).Select(l => l.UnitId).ToListAsync();
        var users = await _db.AppUsers.IgnoreQueryFilters().Where(u => u.TenantId == id)
            .OrderBy(u => u.Role).Select(u => new { u.FullName, u.Email, role = u.Role.ToString(), status = u.Status.ToString(), u.LastLoginAt })
            .ToListAsync();
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(x => x.SaasTenantId == id);
        var plan = sub is null ? null : await _db.Plans.FirstOrDefaultAsync(p => p.Id == sub.PlanId);

        return Ok(new
        {
            id = t.Id, name = t.CompanyName, isActive = t.IsActive, createdAt = t.CreatedAt,
            plan = plan?.Name ?? t.Plan, planCode = plan?.Code, priceKes = plan?.PriceKes ?? 0,
            unitLimit = plan?.UnitLimit, status = sub?.Status ?? "None", trialEndsAt = sub?.TrialEndsAt,
            currentPeriodEnd = sub?.CurrentPeriodEnd, paymentReference = sub?.PaymentReference, paymentClaimedAt = sub?.PaymentClaimedAt,
            totalUnits = units.Count, occupiedUnits = leases.Distinct().Count(),
            properties = props.Select(p => new
            {
                p.Id, p.Name, p.Address,
                units = units.Count(u => u.PropertyId == p.Id),
                occupied = leases.Distinct().Count(uid => units.Any(u => u.Id == uid && u.PropertyId == p.Id)),
            }),
            users,
        });
    }

    /// <summary>
    /// The platform owner has seen the company's Paybill payment on the statement:
    /// activate and extend one month — from the old period end if still running, so
    /// paying early never loses days.
    /// </summary>
    [HttpPost("companies/{id:guid}/confirm-payment")]
    public async Task<ActionResult> ConfirmPayment(Guid id)
    {
        var t = await _db.SaasTenants.FirstOrDefaultAsync(x => x.Id == id && x.Id != PlatformTenantId);
        if (t is null) return NotFound(new { error = "Company not found." });
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(x => x.SaasTenantId == id);
        if (sub is null) return NotFound(new { error = "No subscription." });
        var now = DateTime.UtcNow;
        var from = sub.Status == "Active" && sub.CurrentPeriodEnd > now ? sub.CurrentPeriodEnd.Value : now;
        sub.Status = "Active"; sub.CurrentPeriodEnd = from.AddMonths(1);
        var reference = sub.PaymentReference ?? "manual";
        sub.PaymentReference = null; sub.PaymentClaimedAt = null;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            "Platform.ConfirmPayment", "SaasTenant", id, $"{t.CompanyName} · {reference} · paid to {sub.CurrentPeriodEnd:dd MMM yyyy}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{t.CompanyName} active until {sub.CurrentPeriodEnd:dd MMM yyyy}." });
    }

    public record PlatformPlanChange(string PlanCode);

    /// <summary>Move a company onto another plan (support/sales action), audited.</summary>
    [HttpPost("companies/{id:guid}/plan")]
    public async Task<ActionResult> ChangePlan(Guid id, PlatformPlanChange dto)
    {
        var t = await _db.SaasTenants.FirstOrDefaultAsync(x => x.Id == id && x.Id != PlatformTenantId);
        if (t is null) return NotFound(new { error = "Company not found." });
        var plan = await _db.Plans.FirstOrDefaultAsync(p => p.Code == dto.PlanCode.ToLower());
        if (plan is null) return NotFound(new { error = "Plan not found." });

        var used = await _db.Units.IgnoreQueryFilters().CountAsync(u => u.TenantId == id);
        if (plan.UnitLimit is int lim && used > lim)
            return Conflict(new { error = $"{t.CompanyName} manages {used} units — {plan.Name} allows {lim}." });

        var sub = await _db.Subscriptions.FirstOrDefaultAsync(x => x.SaasTenantId == id);
        if (sub is null) { sub = new Subscription { SaasTenantId = id, PlanId = plan.Id, Status = "Active" }; _db.Subscriptions.Add(sub); }
        else { sub.PlanId = plan.Id; sub.Status = "Active"; }
        sub.CurrentPeriodEnd = DateTime.UtcNow.AddMonths(1);
        t.Plan = plan.Name; t.UnitQuota = plan.UnitLimit ?? int.MaxValue;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            "Platform.ChangePlan", "SaasTenant", id, $"{t.CompanyName} → {plan.Name} (KES {plan.PriceKes:N0}/mo)");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{t.CompanyName} moved to {plan.Name} — KES {plan.PriceKes:N0}/month." });
    }

    /// <summary>The platform's own audit trail (provisioning, suspensions, plan moves).
    /// Company-level audits stay inside each company — this is only what YOU did.</summary>
    [HttpGet("audit")]
    public async Task<object> Audit_()
    {
        var items = await _db.AuditLogs.OrderByDescending(a => a.CreatedAt).Take(60)
            .Select(a => new { a.Id, a.Actor, a.Action, a.Detail, a.CreatedAt }).ToListAsync();
        return new { items };
    }

    // ══════════════════════════════════════════════════════════════════
    // PRICING — the owner's most consequential lever. Plans are platform-level.
    // ══════════════════════════════════════════════════════════════════

    [HttpGet("plans")]
    public async Task<object> Plans()
    {
        var subs = await _db.Subscriptions.ToListAsync();
        var plans = await _db.Plans.OrderBy(p => p.PriceKes).ToListAsync();
        return new
        {
            items = plans.Select(p => new
            {
                p.Id, p.Code, p.Name, p.PriceKes, p.UnitLimit,
                companies = subs.Count(s2 => s2.PlanId == p.Id),
                mrrKes = subs.Count(s2 => s2.PlanId == p.Id && s2.Status == "Active") * p.PriceKes,
            }),
        };
    }

    public record PlanUpsert(string Code, string Name, int PriceKes, int? UnitLimit);

    [HttpPost("plans")]
    public async Task<ActionResult> CreatePlan(PlanUpsert dto)
    {
        var code = (dto.Code ?? "").Trim().ToLower();
        if (string.IsNullOrWhiteSpace(code) || string.IsNullOrWhiteSpace(dto.Name))
            return BadRequest(new { error = "Code and name are required." });
        if (await _db.Plans.AnyAsync(p => p.Code == code))
            return Conflict(new { error = $"A plan with code '{code}' already exists." });
        if (dto.PriceKes < 0) return BadRequest(new { error = "Price cannot be negative." });

        var plan = new Plan { Code = code, Name = dto.Name.Trim(), PriceKes = dto.PriceKes, UnitLimit = dto.UnitLimit };
        _db.Plans.Add(plan);
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            "Platform.CreatePlan", "Plan", plan.Id, $"{plan.Name} · KES {plan.PriceKes:N0}/mo · {(plan.UnitLimit?.ToString() ?? "∞")} units");
        await _db.SaveChangesAsync();
        return Ok(new { id = plan.Id, message = $"Plan '{plan.Name}' created — KES {plan.PriceKes:N0}/month." });
    }

    /// <summary>Repricing affects every company on the plan at their next cycle.</summary>
    [HttpPost("plans/{id:guid}")]
    public async Task<ActionResult> UpdatePlan(Guid id, PlanUpsert dto)
    {
        var plan = await _db.Plans.FirstOrDefaultAsync(p => p.Id == id);
        if (plan is null) return NotFound(new { error = "Plan not found." });
        if (dto.PriceKes < 0) return BadRequest(new { error = "Price cannot be negative." });

        // Guard: never strand existing subscribers above a new, smaller unit cap.
        if (dto.UnitLimit is int lim)
        {
            var subIds = await _db.Subscriptions.Where(x => x.PlanId == id).Select(x => x.SaasTenantId).ToListAsync();
            var counts = await _db.Units.IgnoreQueryFilters().Where(u => subIds.Contains(u.TenantId))
                .GroupBy(u => u.TenantId).Select(g => g.Count()).ToListAsync();
            if (counts.Any(c => c > lim))
                return Conflict(new { error = $"A company on this plan manages {counts.Max()} units — a {lim}-unit cap would strand them." });
        }

        var was = $"KES {plan.PriceKes:N0}/mo, {(plan.UnitLimit?.ToString() ?? "∞")} units";
        plan.Name = dto.Name.Trim(); plan.PriceKes = dto.PriceKes; plan.UnitLimit = dto.UnitLimit;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            "Platform.UpdatePlan", "Plan", id, $"{plan.Name}: {was} → KES {plan.PriceKes:N0}/mo, {(plan.UnitLimit?.ToString() ?? "∞")} units");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{plan.Name} updated — KES {plan.PriceKes:N0}/month. Applies from each company's next cycle." });
    }

    [HttpPost("plans/{id:guid}/delete")]
    public async Task<ActionResult> DeletePlan(Guid id)
    {
        var plan = await _db.Plans.FirstOrDefaultAsync(p => p.Id == id);
        if (plan is null) return NotFound(new { error = "Plan not found." });
        if (await _db.Subscriptions.AnyAsync(x => x.PlanId == id))
            return Conflict(new { error = $"Companies are on {plan.Name} — move them first." });
        _db.Plans.Remove(plan);
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"), "Platform.DeletePlan", "Plan", id, plan.Name);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Plan '{plan.Name}' removed." });
    }

    // ══════════════════════════════════════════════════════════════════
    // PLATFORM TEAM — the people who run NyumbaPro with you.
    // ══════════════════════════════════════════════════════════════════

    [HttpGet("team")]
    public async Task<object> Team()
    {
        var items = await _db.AppUsers.IgnoreQueryFilters()
            .Where(u => u.TenantId == PlatformTenantId)
            .OrderBy(u => u.FullName)
            .Select(u => new { u.Id, u.FullName, u.Email, status = u.Status.ToString(), u.LastLoginAt })
            .ToListAsync();
        return new { items };
    }

    public record TeamAdd(string FullName, string Email);

    [HttpPost("team")]
    public async Task<ActionResult> AddTeam(TeamAdd dto)
    {
        var email = (dto.Email ?? "").Trim().ToLower();
        if (string.IsNullOrWhiteSpace(dto.FullName) || string.IsNullOrWhiteSpace(email))
            return BadRequest(new { error = "Name and email are required." });
        if (await _db.AppUsers.IgnoreQueryFilters().AnyAsync(u => u.Email == email))
            return Conflict(new { error = "That email already has an account." });

        var temp = TempPassword();
        _db.AppUsers.Add(new AppUser
        {
            TenantId = PlatformTenantId, FullName = dto.FullName.Trim(), Email = email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(temp),
            Role = AppRole.SuperAdmin, Status = AppUserStatus.Active,
        });
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            "Platform.AddTeamMember", "AppUser", null, $"{dto.FullName} ({email})");
        await _db.SaveChangesAsync();
        return Ok(new { tempPassword = temp, message = $"{dto.FullName} added to the platform team. Temp password (shown once): {temp}" });
    }

    [HttpPost("team/{id:guid}/toggle")]
    public async Task<ActionResult> ToggleTeam(Guid id)
    {
        var me = User.FindFirst("sub")?.Value ?? User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
        if (Guid.TryParse(me, out var myId) && myId == id)
            return Conflict(new { error = "You can't suspend your own account." });
        var u = await _db.AppUsers.IgnoreQueryFilters().FirstOrDefaultAsync(x => x.Id == id && x.TenantId == PlatformTenantId);
        if (u is null) return NotFound(new { error = "Team member not found." });
        var actives = await _db.AppUsers.IgnoreQueryFilters()
            .CountAsync(x => x.TenantId == PlatformTenantId && x.Status == AppUserStatus.Active);
        if (u.Status == AppUserStatus.Active && actives <= 1)
            return Conflict(new { error = "That's the last active platform admin — you'd lock everyone out." });

        u.Status = u.Status == AppUserStatus.Active ? AppUserStatus.Suspended : AppUserStatus.Active;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Platform"),
            "Platform.ToggleTeamMember", "AppUser", id, $"{u.FullName} → {u.Status}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{u.FullName} is now {u.Status.ToString().ToLower()}." });
    }

    // ══════════════════════════════════════════════════════════════════
    // REVENUE & HEALTH — is the business growing, is the machine well?
    // ══════════════════════════════════════════════════════════════════

    [HttpGet("revenue")]
    public async Task<object> Revenue()
    {
        var plans = await _db.Plans.ToListAsync();
        var subs = await _db.Subscriptions.ToListAsync();
        var tenants = await _db.SaasTenants.Where(t => t.Id != PlatformTenantId).ToListAsync();
        string NameOf(Guid id) => tenants.FirstOrDefault(t => t.Id == id)?.CompanyName ?? "—";

        var mrr = subs.Where(s2 => s2.Status == "Active")
            .Sum(s2 => plans.FirstOrDefault(p => p.Id == s2.PlanId)?.PriceKes ?? 0);
        var soon = DateTime.UtcNow.AddDays(7);
        return new
        {
            mrrKes = mrr, arrKes = mrr * 12,
            byPlan = plans.OrderBy(p => p.PriceKes).Select(p => new
            {
                plan = p.Name, priceKes = p.PriceKes,
                companies = subs.Count(s2 => s2.PlanId == p.Id),
                activeCompanies = subs.Count(s2 => s2.PlanId == p.Id && s2.Status == "Active"),
                mrrKes = subs.Count(s2 => s2.PlanId == p.Id && s2.Status == "Active") * p.PriceKes,
            }),
            trialsEnding = subs.Where(s2 => s2.Status == "Trialing" && s2.TrialEndsAt <= soon)
                .Select(s2 => new { company = NameOf(s2.SaasTenantId), endsAt = s2.TrialEndsAt,
                    plan = plans.FirstOrDefault(p => p.Id == s2.PlanId)?.Name ?? "—" }),
            attention = subs.Where(s2 => s2.Status == "PastDue" || s2.Status == "Cancelled")
                .Select(s2 => new { company = NameOf(s2.SaasTenantId), s2.Status,
                    plan = plans.FirstOrDefault(p => p.Id == s2.PlanId)?.Name ?? "—" }),
            suspended = tenants.Where(t => !t.IsActive).Select(t => new { company = t.CompanyName }),
        };
    }

    /// <summary>Is the machine well? Data volumes + which integrations each
    /// company has actually configured (the #1 support question).</summary>
    [HttpGet("health")]
    public async Task<object> Health()
    {
        var settings = await _db.CompanySettings.IgnoreQueryFilters().ToListAsync();
        var tenants = await _db.SaasTenants.Where(t => t.Id != PlatformTenantId).ToListAsync();
        return new
        {
            serverTimeUtc = DateTime.UtcNow,
            environment = Environment.GetEnvironmentVariable("ASPNETCORE_ENVIRONMENT") ?? "Development",
            database = "EF Core · InMemory (demo) — swap to Postgres/Neon for persistence",
            volumes = new
            {
                companies = tenants.Count,
                users = await _db.AppUsers.IgnoreQueryFilters().CountAsync(),
                properties = await _db.Properties.IgnoreQueryFilters().CountAsync(),
                units = await _db.Units.IgnoreQueryFilters().CountAsync(),
                leases = await _db.Leases.IgnoreQueryFilters().CountAsync(),
                invoices = await _db.Invoices.IgnoreQueryFilters().CountAsync(),
                payments = await _db.Payments.IgnoreQueryFilters().CountAsync(),
                auditRows = await _db.AuditLogs.IgnoreQueryFilters().CountAsync(),
            },
            readiness = tenants.Select(t =>
            {
                var c = settings.FirstOrDefault(x => x.TenantId == t.Id);
                return new
                {
                    company = t.CompanyName,
                    mpesa = !string.IsNullOrWhiteSpace(c?.MpesaPaybill),
                    whatsApp = !string.IsNullOrWhiteSpace(c?.WhatsAppNumber),
                    etims = (c?.VatRatePct ?? 0) > 0,
                    billingDay = c?.BillingCycleDay ?? 0,
                };
            }),
        };
    }

    [HttpGet("metrics")]
    public async Task<object> Metrics()
    {
        var companies = await _db.SaasTenants.CountAsync(t => t.Id != PlatformTenantId);
        var active = await _db.Subscriptions.CountAsync(s => s.Status == "Active" || s.Status == "Trialing");
        var units = await _db.Units.IgnoreQueryFilters().CountAsync();
        var plans = await _db.Plans.ToDictionaryAsync(p => p.Id, p => p.PriceKes);
        var mrr = (await _db.Subscriptions.Where(s => s.Status == "Active").ToListAsync())
            .Sum(s => plans.GetValueOrDefault(s.PlanId));
        return new { companies, activeSubscriptions = active, totalUnits = units, mrrKes = mrr };
    }
}

/// <summary>
/// The Broker portal — external agents log in and see THEIR world only:
/// vacancies assigned to them, their leads, their commissions. Scoped by the
/// broker record linked to their login.
/// </summary>
[ApiController]
[Route("api/broker-portal")]
[Tags("Broker portal")]
[Authorize(Roles = Rbac.BrokerOnly)]
public class BrokerPortalController : ControllerBase
{
    private readonly AppDbContext _db;
    public BrokerPortalController(AppDbContext db) => _db = db;

    private Guid? BrokerId => Guid.TryParse(User.FindFirst("record_id")?.Value, out var g) ? g : null;

    [HttpGet("me")]
    public async Task<ActionResult> Me()
    {
        if (BrokerId is not Guid bid) return NotFound(new { error = "No broker record linked to this login." });
        var broker = await _db.Brokers.FirstOrDefaultAsync(b => b.Id == bid);
        if (broker is null) return NotFound(new { error = "Broker record not found." });

        var units = await _db.Units.Select(u => new { u.Id, u.UnitNumber, Property = u.Property!.Name, u.Bedrooms }).ToListAsync();
        var myVacancyIds = await _db.VacancyBrokerAssignments.Where(a => a.BrokerId == bid && a.IsActive)
            .Select(a => a.VacancyId).ToListAsync();
        var vacancies = await _db.Vacancies.Where(v => myVacancyIds.Contains(v.Id) && v.Status != "Filled").ToListAsync();
        var leads = await _db.Leads.Where(l => l.BrokerId == bid).OrderByDescending(l => l.CreatedAt).Take(30).ToListAsync();
        var commissions = await _db.BrokerCommissions.Where(c => c.BrokerId == bid).ToListAsync();

        return Ok(new
        {
            name = broker.Name, commissionPct = broker.CommissionPctOfMonth,
            vacancies = vacancies.Select(v =>
            {
                var u = units.FirstOrDefault(x => x.Id == v.UnitId);
                return new { id = v.Id, unitId = v.UnitId, unitNumber = u?.UnitNumber ?? "—", property = u?.Property ?? "—", bedrooms = u?.Bedrooms ?? 0, askingRent = v.AskingRent };
            }),
            leads = leads.Select(l =>
            {
                var u = units.FirstOrDefault(x => x.Id == l.UnitId);
                return new { l.Id, l.ProspectName, l.ProspectPhone, l.Status, unitNumber = u?.UnitNumber ?? "—" };
            }),
            earnedKes = commissions.Sum(c => c.AmountKes),
            pendingKes = commissions.Where(c => c.Status == "Pending").Sum(c => c.AmountKes),
        });
    }

    public record BrokerLead(Guid UnitId, string ProspectName, string ProspectPhone);

    /// <summary>A broker submits a prospect for a unit — staff convert it from Leasing.</summary>
    [HttpPost("leads")]
    public async Task<ActionResult> SubmitLead(BrokerLead dto)
    {
        if (BrokerId is not Guid bid) return NotFound(new { error = "No broker record linked." });
        if (string.IsNullOrWhiteSpace(dto.ProspectName)) return BadRequest(new { error = "Who is the prospect?" });
        var unit = await _db.Units.Include(u => u.Leases).FirstOrDefaultAsync(u => u.Id == dto.UnitId);
        if (unit is null) return NotFound(new { error = "Unit not found." });
        if (unit.Leases.Any(l => l.IsActive)) return Conflict(new { error = "That unit just got occupied." });

        _db.Leads.Add(new Lead { UnitId = dto.UnitId, BrokerId = bid, ProspectName = dto.ProspectName.Trim(), ProspectPhone = dto.ProspectPhone.Trim() });
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Lead submitted for {unit.UnitNumber} — the office will follow up." });
    }
}
