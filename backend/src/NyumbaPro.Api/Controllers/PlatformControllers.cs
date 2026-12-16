using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Integrations.Comms;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

// ═══════════════════════════════════════════════════════════════════════
// Platform modules ported from the companion SaaS build.
// ═══════════════════════════════════════════════════════════════════════

/// <summary>
/// Kenya rental tax parameters. Every rate is configurable because KRA changes
/// them (MRI moved 10% → 7.5% in Jan 2024). NOT tax advice — values must be
/// confirmed by a registered tax agent. Verify against kra.go.ke and the
/// current Finance Act.
/// </summary>
public static class KenyaTax
{
    public const decimal MriRate = 0.075m;                 // 7.5% of gross residential rent
    public const decimal MriAnnualFloorKes = 288_000m;     // below → outside MRI
    public const decimal MriAnnualCeilingKes = 15_000_000m;// above → standard income tax
    public const decimal ResidentWhtRate = 0.10m;          // credit, not final
    public const decimal NonResidentWhtRate = 0.30m;       // final tax (s.35 ITA)
    public const int FilingDueDay = 20;                    // of the following month

    public record Mri(decimal GrossKes, decimal Rate, decimal TaxKes, decimal CreditKes, decimal NetKes, bool InRegime, string Note);

    public static Mri ComputeMri(decimal grossMonthKes, decimal whtCreditKes = 0)
    {
        var annualised = grossMonthKes * 12m;
        bool inRegime = annualised >= MriAnnualFloorKes && annualised <= MriAnnualCeilingKes;
        decimal tax = inRegime ? Math.Round(grossMonthKes * MriRate, 0) : 0m;
        decimal net = Math.Max(0, tax - whtCreditKes);
        string note = annualised < MriAnnualFloorKes
            ? "Below MRI threshold — no MRI due (file NIL if registered)."
            : annualised > MriAnnualCeilingKes
                ? "Above MRI ceiling — standard income tax applies, not MRI."
                : $"MRI at {MriRate:P1} of gross rent received.";
        return new Mri(grossMonthKes, MriRate, tax, whtCreditKes, net, inRegime, note);
    }

    public static (decimal Rate, decimal WithheldKes, bool IsFinal) ComputeWht(decimal grossKes, bool isResident)
    {
        var rate = isResident ? ResidentWhtRate : NonResidentWhtRate;
        return (rate, Math.Round(grossKes * rate, 0), !isResident);
    }

    public static DateTime DueDateFor(string period) // "YYYY-MM"
    {
        var parts = period.Split('-');
        var m = new DateTime(int.Parse(parts[0]), int.Parse(parts[1]), 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(1);
        return new DateTime(m.Year, m.Month, FilingDueDay, 0, 0, 0, DateTimeKind.Utc);
    }
}

/// <summary>Public self-serve signup: company + admin + trial subscription in one shot.</summary>
[ApiController]
[Route("api/signup")]
[Tags("Signup")]
public class SignupController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Tenancy.ITenantContext _tenant;
    private readonly Messaging _msg;

    public SignupController(AppDbContext db, Tenancy.ITenantContext tenant, Messaging msg)
    {
        _db = db; _tenant = tenant; _msg = msg;
    }

    public record SignupRequest(string CompanyName, string AdminName, string Email, string Password, string PlanCode);

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost]
    public async Task<ActionResult> Signup(SignupRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.CompanyName) || string.IsNullOrWhiteSpace(req.Email) || req.Password.Length < 8)
            return BadRequest(new { error = "Company name, email and a password of 8+ characters are required." });
        if (await _db.AppUsers.IgnoreQueryFilters().AnyAsync(u => u.Email == req.Email.Trim().ToLower()))
            return Conflict(new { error = "That email already has an account — log in instead." });

        var plan = await _db.Plans.FirstOrDefaultAsync(pl => pl.Code == req.PlanCode.ToLower())
                   ?? await _db.Plans.FirstAsync(pl => pl.Code == "starter");

        var tenant = new SaasTenant { CompanyName = req.CompanyName.Trim(), Plan = plan.Name, UnitQuota = plan.UnitLimit ?? int.MaxValue };
        _db.SaasTenants.Add(tenant);
        _db.Subscriptions.Add(new Subscription
        {
            SaasTenantId = tenant.Id, PlanId = plan.Id,
            Status = "Trialing", TrialEndsAt = DateTime.UtcNow.AddDays(14),
        });

        _tenant.Set(tenant.Id);   // stamp the rest into the new company
        _db.CompanySettings.Add(new CompanySettings { TenantId = tenant.Id, CompanyName = req.CompanyName.Trim() });
        _db.AppUsers.Add(new AppUser
        {
            TenantId = tenant.Id, FullName = req.AdminName.Trim(), Email = req.Email.Trim().ToLower(),
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password), Role = AppRole.Admin, Status = AppUserStatus.Active,
        });
        await _db.SaveChangesAsync();
        await _msg.EmailAsync(req.Email, $"{req.CompanyName} is live on NyumbaPro",
            $"Hello {req.AdminName.Split(' ')[0]},\n\n{req.CompanyName} is live on NyumbaPro — your 14-day {plan.Name} trial has started.\n\n" +
            $"Sign in: {req.Email}\n\nFirst steps: add a property, import your units, connect your M-Pesa paybill.\n\n— NyumbaPro",
            "Invite", "SaasTenant", tenant.Id);
        await _db.SaveChangesAsync();

        return Ok(new { tenantId = tenant.Id, message = $"{req.CompanyName} is live — 14-day {plan.Name} trial started. Log in to begin." });
    }

    /// <summary>Public plan list for the signup page.</summary>
    [AllowAnonymous]
    [HttpGet("plans")]
    public async Task<object> Plans() => new { items = await _db.Plans.OrderBy(p => p.PriceKes)
        .Select(p => new { p.Code, p.Name, p.PriceKes, p.UnitLimit }).ToListAsync() };
}

/// <summary>Token-based staff invitations: Admin creates, invitee accepts with a password.</summary>
[ApiController]
[Route("api/invites")]
[Tags("Invites")]
public class InvitesController : ControllerBase
{
    private readonly AppDbContext _db;
    public InvitesController(AppDbContext db) => _db = db;

    public record InviteCreate(string Email, string FullName, string Role);

    [Authorize(Roles = Rbac.AdminOnly)]
    [HttpPost]
    public async Task<ActionResult> Create(InviteCreate dto)
    {
        var email = dto.Email.Trim().ToLower();
        if (!Enum.TryParse<AppRole>(dto.Role, true, out var role) || !StaffRoles.IsInvitable(role))
            return BadRequest(new { error = "Role must be a staff role (Admin, Manager, Accountant, Director)." });
        var existing = await _db.AppUsers.IgnoreQueryFilters().Where(u => u.Email == email).Select(u => u.TenantId).ToListAsync();
        if (existing.Contains(_db.CurrentTenantId))
            return Conflict(new { error = "That email already has an account here." });
        if (existing.Count > 0)
            return Conflict(new { error = "That email already signs in to another company on NyumbaPro. Use a different email, or ask NyumbaPro support to link this person to both companies." });
        if (role == AppRole.Accountant && await _db.AppUsers.AnyAsync(u => u.Role == AppRole.Accountant && u.Status != AppUserStatus.Suspended))
            return Conflict(new { error = "This company already has an Accountant — the blueprint allows exactly one." });

        var inv = new StaffInvite { Email = email, FullName = dto.FullName.Trim(), Role = role };
        _db.StaffInvites.Add(inv);
        await _db.SaveChangesAsync();
        // Production: email the link. Demo: return it so you can click it.
        return Ok(new { inviteUrl = $"/accept-invite?token={inv.Token}", token = inv.Token, message = $"Invite created for {inv.FullName} — expires in 7 days." });
    }

    [Authorize(Roles = Rbac.AdminOnly)]
    [HttpGet]
    public async Task<object> List() => new { items = await _db.StaffInvites
        .Where(i => i.AcceptedAt == null && i.ExpiresAt > DateTime.UtcNow)
        .Select(i => new { i.Id, i.Email, i.FullName, role = i.Role.ToString(), i.ExpiresAt, i.Token }).ToListAsync() };

    public record AcceptRequest(string Token, string Password);

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost("accept")]
    public async Task<ActionResult> Accept(AcceptRequest req)
    {
        if (req.Password.Length < 8) return BadRequest(new { error = "Password must be 8+ characters." });
        var inv = await _db.StaffInvites.IgnoreQueryFilters().FirstOrDefaultAsync(i => i.Token == req.Token);
        if (inv is null || inv.AcceptedAt != null || inv.ExpiresAt < DateTime.UtcNow)
            return NotFound(new { error = "Invite not found, already used, or expired." });
        // Re-checked at acceptance: invites created before the role whitelist could carry
        // SuperAdmin, and the email may have been taken since.
        if (!StaffRoles.IsInvitable(inv.Role))
            return BadRequest(new { error = "This invite carries a role that can't be granted by invitation." });
        if (await _db.AppUsers.IgnoreQueryFilters().AnyAsync(u => u.Email == inv.Email))
            return Conflict(new { error = "That email already has a NyumbaPro login. Sign in instead." });

        _db.AppUsers.Add(new AppUser
        {
            TenantId = inv.TenantId, FullName = inv.FullName, Email = inv.Email,
            PasswordHash = BCrypt.Net.BCrypt.HashPassword(req.Password), Role = inv.Role, Status = AppUserStatus.Active,
        });
        inv.AcceptedAt = DateTime.UtcNow;
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Welcome aboard, {inv.FullName.Split(' ')[0]} — log in with your new password." });
    }
}

/// <summary>The company's subscription: plan, status, unit quota.</summary>
[ApiController]
[Route("api/subscription")]
[Tags("Subscription")]
[Authorize(Roles = Rbac.AdminOnly)]
public class SubscriptionController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Tenancy.ITenantContext _tenant;
    public SubscriptionController(AppDbContext db, Tenancy.ITenantContext tenant) { _db = db; _tenant = tenant; }

    [HttpGet]
    public async Task<ActionResult> Get()
    {
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(s => s.SaasTenantId == _tenant.TenantId);
        if (sub is null) return Ok(new { exists = false });
        var plan = await _db.Plans.FirstAsync(p => p.Id == sub.PlanId);
        var used = await _db.Units.CountAsync();
        var gate = SubscriptionGate.Evaluate(sub, DateTime.UtcNow);
        return Ok(new
        {
            exists = true, plan = plan.Name, planCode = plan.Code, priceKes = plan.PriceKes,
            status = sub.Status, trialEndsAt = sub.TrialEndsAt, currentPeriodEnd = sub.CurrentPeriodEnd,
            unitsUsed = used, unitLimit = plan.UnitLimit,
            atLimit = plan.UnitLimit.HasValue && used >= plan.UnitLimit.Value,
            locked = gate.Locked, lockReason = gate.Reason, daysLeft = gate.DaysLeft,
            paybill = Environment.GetEnvironmentVariable("PLATFORM_PAYBILL"),
            paybillAccount = (await _db.CompanySettings.Select(c => c.CompanyName).FirstOrDefaultAsync()) ?? "",
            pendingReference = sub.PaymentReference, pendingSince = sub.PaymentClaimedAt,
        });
    }

    public record PaymentClaimDto(string Reference);

    /// <summary>
    /// "We've paid": the company records the M-Pesa code of its Paybill payment. Nothing
    /// activates until the platform owner checks the statement and confirms it.
    /// </summary>
    [HttpPost("payment")]
    public async Task<ActionResult> ClaimPayment(PaymentClaimDto dto)
    {
        var r = (dto.Reference ?? "").Trim().ToUpperInvariant();
        if (r.Length < 8 || r.Length > 20 || !r.All(char.IsLetterOrDigit))
            return BadRequest(new { error = "Enter the M-Pesa code from your confirmation SMS, e.g. SLK4H7XQ2P." });
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(s => s.SaasTenantId == _tenant.TenantId);
        if (sub is null) return NotFound(new { error = "No subscription found." });
        sub.PaymentReference = r; sub.PaymentClaimedAt = DateTime.UtcNow;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Admin"), "Subscription.PaymentClaim", "Subscription", sub.Id, r);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Thanks — payment {r} sent for confirmation. Usually within a few hours." });
    }

    public record ChangePlan(string PlanCode);

    [HttpPost("change-plan")]
    public async Task<ActionResult> Change(ChangePlan dto)
    {
        var plan = await _db.Plans.FirstOrDefaultAsync(p => p.Code == dto.PlanCode.ToLower());
        if (plan is null) return NotFound(new { error = "Plan not found." });
        var used = await _db.Units.CountAsync();
        if (plan.UnitLimit.HasValue && used > plan.UnitLimit.Value)
            return Conflict(new { error = $"You manage {used} units — {plan.Name} allows {plan.UnitLimit}. Pick a bigger plan." });
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(s => s.SaasTenantId == _tenant.TenantId);
        if (sub is null) return NotFound(new { error = "No subscription found." });
        sub.PlanId = plan.Id;
        // Changing plan is not paying for it. This used to set Status = "Active" and
        // push CurrentPeriodEnd a month out — so any admin could end their own trial
        // as "paid" with one click. Activation stays with the platform owner
        // (SuperAdmin → Platform → company → set plan), who confirms payment first.
        await _db.SaveChangesAsync();
        return Ok(new { message = sub.Status == "Active"
            ? $"Switched to {plan.Name} — KES {plan.PriceKes:N0}/month from your next invoice."
            : $"{plan.Name} selected — KES {plan.PriceKes:N0}/month. Your account activates once payment is confirmed." });
    }
}

/// <summary>Subscription state for the banner every staff role sees. Separate class:
/// the main SubscriptionController is Admin-only, and a method attribute can't widen that.</summary>
[ApiController]
[Route("api/subscription/state")]
[Tags("Subscription")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class SubscriptionStateController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Tenancy.ITenantContext _tenant;
    public SubscriptionStateController(AppDbContext db, Tenancy.ITenantContext tenant) { _db = db; _tenant = tenant; }

    [HttpGet]
    public async Task<ActionResult> State()
    {
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(s => s.SaasTenantId == _tenant.TenantId);
        var gate = SubscriptionGate.Evaluate(sub, DateTime.UtcNow);
        return Ok(new { status = sub?.Status ?? "None", locked = gate.Locked, reason = gate.Reason, daysLeft = gate.DaysLeft,
            pending = sub?.PaymentReference is not null,
            canPay = User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value == "Admin" });
    }
}

/// <summary>Kenya rental tax per owner: MRI + WHT summaries and monthly returns.
/// Figures are indicative — a registered tax agent confirms before filing.</summary>
[ApiController]
[Route("api/tax")]
[Tags("Tax")]
[Authorize(Roles = Rbac.FinanceOversight)]
public class TaxController : ControllerBase
{
    private readonly AppDbContext _db;
    public TaxController(AppDbContext db) => _db = db;

    /// <summary>"2026-12" → that Kenyan calendar month as a UTC window (00:00 EAT on the 1st).
    /// Server-clock parsing put 00:00–03:00 EAT payments on the 1st into the previous month.</summary>
    internal static bool TryMonth(string? period, out DateTime start, out DateTime end)
    {
        start = end = default;
        if (period is null || !System.Text.RegularExpressions.Regex.IsMatch(period, @"^\d{4}-\d{2}$")) return false;
        var y = int.Parse(period[..4]); var m = int.Parse(period[5..]);
        if (y < 2000 || y > 2100 || m < 1 || m > 12) return false;
        var first = new DateTime(y, m, 1, 0, 0, 0, DateTimeKind.Utc);
        start = first.AddHours(-3);
        // From the NEXT month's 1st — start.AddMonths(1) from "30 Nov 21:00" lands on
        // 30 Dec, silently dropping 31 December from December (caught by a unit test).
        end = first.AddMonths(1).AddHours(-3);
        return true;
    }

    private async Task<(BillingMath.OwnerCollections C, List<Guid> Units)> RentReceivedAsync(Guid ownerId, DateTime from, DateTime to)
    {
        var unitIds = await _db.Units.Where(u => u.OwnerId == ownerId).Select(u => u.Id).ToListAsync();
        return (await BillingMath.CollectedAsync(_db, unitIds, from, to), unitIds);
    }

    [HttpGet("owners/{ownerId:guid}/summary")]
    public async Task<ActionResult> Summary(Guid ownerId, string? period)
    {
        var owner = await _db.Owners.FirstOrDefaultAsync(o => o.Id == ownerId);
        if (owner is null) return NotFound(new { error = "Owner not found." });
        var profile = await _db.TaxProfiles.FirstOrDefaultAsync(t => t.OwnerId == ownerId);

        period ??= Eat.Period;
        if (!TryMonth(period, out var monthStart, out var monthEnd))
            return BadRequest(new { error = "Period must look like 2026-12." });
        // MRI is on RENT received — not service charge, water, VAT or other pass-through
        // charges the agent collects on the side. Advance rent counts in the month received.
        var (c, _) = await RentReceivedAsync(ownerId, monthStart, monthEnd);
        var gross = c.RentForTax;

        var isResident = profile?.IsResident ?? true;
        var mri = KenyaTax.ComputeMri(gross);
        // Withholding is not assumed: a resident's tenant withholds only when KRA has
        // appointed it a withholding agent. Credits come from actual certificates on the return.
        var (whtRate, withheld, isFinal) = isResident ? (0m, 0m, false) : KenyaTax.ComputeWht(gross, false);

        return Ok(new
        {
            ownerName = owner.FullName, period, grossRentKes = gross,
            breakdown = new { collectedKes = c.Gross, rentKes = c.Rent, advanceRentKes = c.Advance,
                              serviceChargeKes = c.ServiceCharge, penaltyKes = c.Penalty, passThroughKes = c.PassThrough },
            kraPin = profile?.KraPin, isResident, mriRegistered = profile?.MriRegistered ?? true,
            mri = new { mri.Rate, mri.TaxKes, mri.InRegime, mri.Note },
            withholding = new { rate = whtRate, withheldKes = withheld, isFinalTax = isFinal,
                note = isResident ? "Only if a tenant is an appointed withholding agent — enter certificate amounts on the return." : "Non-resident: withholding is the final tax." },
            filingDueDate = KenyaTax.DueDateFor(period),
            disclaimer = "Indicative only — confirm with a registered tax agent before filing.",
        });
    }

    public record BuildReturn(string Period, decimal WithholdingCreditKes = 0);

    [HttpPost("owners/{ownerId:guid}/mri-return")]
    public async Task<ActionResult> BuildMriReturn(Guid ownerId, BuildReturn dto)
    {
        var owner = await _db.Owners.FirstOrDefaultAsync(o => o.Id == ownerId);
        if (owner is null) return NotFound(new { error = "Owner not found." });
        if (!TryMonth(dto.Period, out var monthStart, out var monthEnd))
            return BadRequest(new { error = "Period must look like 2026-12." });
        if (await _db.MriReturns.AnyAsync(r => r.OwnerId == ownerId && r.Period == dto.Period))
            return Conflict(new { error = $"A return for {dto.Period} already exists." });

        var (c, _) = await RentReceivedAsync(ownerId, monthStart, monthEnd);
        var gross = c.RentForTax;
        var probe = KenyaTax.ComputeMri(gross);
        if (dto.WithholdingCreditKes < 0 || dto.WithholdingCreditKes > probe.TaxKes)
            return BadRequest(new { error = $"Withholding credit must be between 0 and the MRI of KES {probe.TaxKes:N0} (from withholding certificates)." });
        var mri = KenyaTax.ComputeMri(gross, dto.WithholdingCreditKes);
        var ret = new MriReturn
        {
            OwnerId = ownerId, Period = dto.Period, GrossRentKes = gross,
            TaxKes = mri.TaxKes, WithholdingCreditKes = dto.WithholdingCreditKes, NetPayableKes = mri.NetKes,
            DueDate = KenyaTax.DueDateFor(dto.Period),
        };
        _db.MriReturns.Add(ret);
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"), "MriReturn.Build", "Owner", ownerId, $"{dto.Period}: KES {mri.TaxKes:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { id = ret.Id, message = $"Draft MRI return for {owner.FullName} · {dto.Period}: KES {mri.NetKes:N0} payable by {ret.DueDate:d MMM}." });
    }

    [HttpGet("mri-returns")]
    public async Task<object> Returns()
    {
        var owners = await _db.Owners.ToDictionaryAsync(o => o.Id, o => o.FullName);
        var items = await _db.MriReturns.OrderByDescending(r => r.Period).Take(50).ToListAsync();
        return new { items = items.Select(r => new { r.Id, owner = owners.GetValueOrDefault(r.OwnerId, "—"), r.Period, r.GrossRentKes, r.TaxKes, r.NetPayableKes, r.DueDate, r.Status }) };
    }

    [HttpPost("mri-returns/{id:guid}/mark-filed")]
    public async Task<ActionResult> MarkFiled(Guid id)
    {
        var r = await _db.MriReturns.FirstOrDefaultAsync(x => x.Id == id);
        if (r is null) return NotFound(new { error = "Return not found." });
        r.Status = "Filed";
        await _db.SaveChangesAsync();
        return Ok(new { message = $"MRI return {r.Period} marked filed." });
    }
}

/// <summary>Kenya DPA 2019 consent registry — record exactly what was agreed to.</summary>
[ApiController]
[Route("api/consent")]
[Tags("Consent")]
[Authorize(Roles = Rbac.Staff)]
public class ConsentController : ControllerBase
{
    private readonly AppDbContext _db;
    public ConsentController(AppDbContext db) => _db = db;

    [HttpGet("{subjectType}/{subjectId:guid}")]
    public async Task<object> ForSubject(string subjectType, Guid subjectId) => !await User.CanSeeEntityAsync(_db, subjectType, subjectId)
        ? new { items = Array.Empty<object>() } : new
    {
        items = await _db.ConsentRecords
            .Where(c => c.SubjectType == subjectType && c.SubjectId == subjectId)
            .OrderByDescending(c => c.ConsentedAt)
            .Select(c => new { c.Id, c.ConsentGiven, c.ConsentedAt, c.Method, c.ScopeText }).ToListAsync(),
    };

    public record ConsentUpsert(string SubjectType, Guid SubjectId, string Method, string ScopeText);

    [HttpPost]
    public async Task<ActionResult> Record(ConsentUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.ScopeText))
            return BadRequest(new { error = "Store the exact scope wording shown — that's what makes consent defensible." });
        if (!await User.CanSeeEntityAsync(_db, dto.SubjectType, dto.SubjectId)) return Forbid();
        var c = new ConsentRecord { SubjectType = dto.SubjectType, SubjectId = dto.SubjectId, Method = dto.Method, ScopeText = dto.ScopeText.Trim() };
        _db.ConsentRecords.Add(c);
        await _db.SaveChangesAsync();
        return Ok(new { id = c.Id, message = "Consent recorded." });
    }
}
