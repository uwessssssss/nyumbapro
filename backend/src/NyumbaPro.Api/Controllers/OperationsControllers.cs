using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Integrations.Comms;
using NyumbaPro.Api.Dtos;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>Leases — create with picker data, update terms, terminate (not delete).</summary>
[ApiController]
[Route("api/leases")]
[Tags("Leases")]
[Authorize(Roles = Rbac.Staff)]
public class LeasesController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Messaging _msg;

    public LeasesController(AppDbContext db, Messaging msg)
    {
        _db = db; _msg = msg;
    }

    public record LeaseDto(Guid Id, string TenantName, string UnitNumber, DateTime StartDate, DateTime EndDate, decimal RentKes, string OccupancyType, string Status);
    public record LeaseCreate(Guid TenantId, Guid UnitId, DateTime StartDate, DateTime EndDate, decimal RentKes, decimal DepositKes, string OccupancyType, decimal? UtilityDepositKes = null);
    public record Terminate(DateTime EndDate, string? Reason);

    [HttpGet]
    public async Task<PagedResult<LeaseDto>> List([FromQuery] ListQuery q)
    {
        var now = DateTime.UtcNow;
        var query = _db.Leases.AsQueryable();
        var scope = User.ScopedPropertyIds();
        if (scope is not null) query = query.Where(l => scope.Contains(l.Unit!.PropertyId));
        var total = await query.CountAsync();
        var items = await query.OrderByDescending(l => l.StartDate).Skip(q.Skip).Take(q.Take)
            .Select(l => new LeaseDto(l.Id, l.Tenant!.FullName, l.Unit!.UnitNumber, l.StartDate, l.EndDate, l.RentAmount,
                l.OccupancyType.ToString(),
                !l.IsActive ? "Ended" : l.EndDate < now.AddDays(60) ? "Expiring" : "Active")).ToListAsync();
        return new PagedResult<LeaseDto>(items, total, q.Page, q.Take);
    }

    [HttpGet("new-options")]
    public async Task<object> NewOptions()
    {
        var tenants = await _db.Tenants.Where(t => !t.IsArchived && !t.Leases.Any(l => l.IsActive))
            .Select(t => new { t.Id, t.FullName }).ToListAsync();
        var units = await _db.Units.Where(u => !u.Leases.Any(l => l.IsActive))
            .Select(u => new { u.Id, Label = u.Property!.Name + " · " + u.UnitNumber, u.RentAmount }).ToListAsync();
        return new { tenants, units };
    }

    [HttpPost]
    public async Task<ActionResult> Create(LeaseCreate dto)
    {
        if (dto.EndDate <= dto.StartDate) return BadRequest(new { error = "End date must be after start." });
        if (!await User.CanSeeEntityAsync(_db, "unit", dto.UnitId)) return NotFound(new { error = "Unit not found." });
        if (dto.RentKes <= 0) return BadRequest(new { error = "Monthly rent must be more than zero." });
        if (dto.DepositKes < 0 || (dto.UtilityDepositKes ?? 0) < 0) return BadRequest(new { error = "A deposit can't be negative." });
        if (!Enum.TryParse<OccupancyType>(dto.OccupancyType, true, out var occ))
            return BadRequest(new { error = "Unknown occupancy type." });
        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == dto.TenantId);
        if (tenant is null) return NotFound(new { error = "Tenant not found." });
        var unit = await _db.Units.Include(u => u.Property).FirstOrDefaultAsync(u => u.Id == dto.UnitId);
        if (unit is null) return NotFound(new { error = "Unit not found." });
        if (await _db.Leases.AnyAsync(l => l.UnitId == dto.UnitId && l.IsActive))
            return Conflict(new { error = "That unit already has an active lease." });

        var l = new Lease { LeaseTenantId = dto.TenantId, UnitId = dto.UnitId, StartDate = dto.StartDate, EndDate = dto.EndDate,
            RentAmount = dto.RentKes, DepositAmount = dto.DepositKes, OccupancyType = occ, IsActive = true };
        _db.Leases.Add(l);

        // The deposit must exist as a Deposit record, not just a number on the
        // lease: the statement's "Deposits held" and the move-out settlement both
        // read Deposits. Without this, a tenant moved in from the Units screen
        // showed no deposit and would have been refunded KES 0 on leaving.
        if (dto.DepositKes > 0)
            _db.Deposits.Add(new Deposit { LeaseId = l.Id, DepositType = "Security", Amount = dto.DepositKes });
        if ((dto.UtilityDepositKes ?? 0) > 0)
            _db.Deposits.Add(new Deposit { LeaseId = l.Id, DepositType = "Utility", Amount = dto.UtilityDepositKes!.Value });

        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"), "Lease.Create", "Lease", l.Id,
            $"{tenant.FullName} → {unit.Property?.Name} {unit.UnitNumber} · KES {dto.RentKes:N0}/mo · deposit KES {dto.DepositKes + (dto.UtilityDepositKes ?? 0):N0}");
        await _db.SaveChangesAsync();
        return Ok(new { id = l.Id, message = $"{tenant.FullName} moved into {unit.UnitNumber} from {dto.StartDate:dd MMM yyyy}. Deposit of KES {dto.DepositKes + (dto.UtilityDepositKes ?? 0):N0} recorded as held." });
    }

    [HttpPost("{id:guid}/terminate")]
    public async Task<ActionResult> TerminateLease(Guid id, Terminate dto)
    {
        if (!await User.CanSeeEntityAsync(_db, "lease", id)) return NotFound(new { error = "Lease not found." });
        var l = await _db.Leases.FirstOrDefaultAsync(x => x.Id == id);
        if (l is null) return NotFound(new { error = "Lease not found." });
        if (!l.IsActive) return Conflict(new { error = "Already ended." });
        l.IsActive = false;
        l.EndDate = dto.EndDate == default ? DateTime.UtcNow.Date : dto.EndDate;
        l.TerminationReason = dto.Reason;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Lease terminated. Unit is now vacant." });
    }

    /// <summary>Leases ending within N days — the renewal radar (Manager-scoped).</summary>
    [HttpGet("expiring")]
    public async Task<object> Expiring(int days = 60)
    {
        var cutoff = DateTime.UtcNow.AddDays(days);
        var q = _db.Leases.Where(l => l.IsActive && l.EndDate <= cutoff);
        var scope = User.ScopedPropertyIds();
        if (scope is not null) q = q.Where(l => scope.Contains(l.Unit!.PropertyId));
        var items = await q.OrderBy(l => l.EndDate)
            .Select(l => new { l.Id, tenantName = l.Tenant!.FullName, unitNumber = l.Unit!.UnitNumber,
                endDate = l.EndDate, rentKes = l.RentAmount,
                daysLeft = (int)(l.EndDate - DateTime.UtcNow).TotalDays }).ToListAsync();
        return new { items };
    }

    public record Renewal(int Months = 12, decimal? NewRentKes = null);

    /// <summary>Renew a lease: extend the term, optionally with a rent change —
    /// audit-logged, tenant notified by SMS.</summary>
    [HttpPost("{id:guid}/renew")]
    public async Task<ActionResult> Renew(Guid id, Renewal dto)
    {
        if (!await User.CanSeeEntityAsync(_db, "lease", id)) return NotFound(new { error = "Lease not found." });
        if (dto.Months is < 1 or > 60) return BadRequest(new { error = "Renewal must be 1–60 months." });
        var l = await _db.Leases.Include(x => x.Tenant).Include(x => x.Unit).FirstOrDefaultAsync(x => x.Id == id);
        if (l is null) return NotFound(new { error = "Lease not found." });
        if (!l.IsActive) return Conflict(new { error = "Lease has ended — use Move in instead." });

        var from = l.EndDate > DateTime.UtcNow ? l.EndDate : DateTime.UtcNow;
        l.EndDate = from.AddMonths(dto.Months);
        var rentNote = "";
        if (dto.NewRentKes is decimal nr && nr > 0 && nr != l.RentAmount)
        {
            rentNote = $" Rent: KES {l.RentAmount:N0} → {nr:N0}.";
            l.RentAmount = nr;
            if (l.Unit is not null) l.Unit.RentAmount = nr;
        }
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Lease.Renew", "Lease", id, $"{l.Unit?.UnitNumber}: +{dto.Months}mo to {l.EndDate:yyyy-MM-dd}.{rentNote}");
        await _msg.SmsAsync(l.Tenant?.Phone ?? "",
            $"Good news {l.Tenant?.FullName.Split(' ')[0]} — your lease for {l.Unit?.UnitNumber} is renewed to {l.EndDate:d MMM yyyy}.{rentNote} — NyumbaPro",
            "Notice", "Lease renewal", "Lease", l.Id);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{l.Tenant?.FullName} renewed to {l.EndDate:d MMM yyyy}.{rentNote}" });
    }

    public record RentReview(decimal NewRentKes, string Reason);

    /// <summary>Rent change: updates the active lease (what billing reads) AND the unit's
    /// asking rent, audit-logged, tenant notified. Admin/Accountant only.</summary>
    [HttpPost("{id:guid}/rent")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> ReviewRent(Guid id, RentReview dto)
    {
        if (!await User.CanSeeEntityAsync(_db, "lease", id)) return NotFound(new { error = "Lease not found." });
        if (dto.NewRentKes <= 0) return BadRequest(new { error = "Rent must be positive." });
        if (string.IsNullOrWhiteSpace(dto.Reason)) return BadRequest(new { error = "A reason is required for the audit trail." });
        var l = await _db.Leases.Include(x => x.Tenant).Include(x => x.Unit).FirstOrDefaultAsync(x => x.Id == id);
        if (l is null) return NotFound(new { error = "Lease not found." });
        if (!l.IsActive) return Conflict(new { error = "Lease has ended — edit the unit's asking rent instead." });

        var old = l.RentAmount;
        l.RentAmount = dto.NewRentKes;
        if (l.Unit is not null) l.Unit.RentAmount = dto.NewRentKes;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Lease.RentReview", "Lease", id, $"{l.Unit?.UnitNumber}: KES {old:N0} → {dto.NewRentKes:N0} ({dto.Reason})");
        await _msg.SmsAsync(l.Tenant?.Phone ?? "",
            Msg.RentReview(l.Tenant?.FullName ?? "", l.Unit?.UnitNumber ?? "your unit", dto.NewRentKes, DateTime.UtcNow.AddMonths(1)),
            "RentReview", "Rent review", "Lease", l.Id);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Rent for {l.Unit?.UnitNumber}: KES {old:N0} → KES {dto.NewRentKes:N0}. Applies from the next billing run; tenant notified." });
    }

    /// <summary>Blueprint §7.3 move-out preview: deposits held − outstanding = refund.</summary>
    [HttpGet("{id:guid}/move-out-preview")]
    public async Task<ActionResult> MoveOutPreview(Guid id)
    {
        if (!await User.CanSeeEntityAsync(_db, "lease", id)) return NotFound(new { error = "Lease not found." });
        var l = await _db.Leases.Include(x => x.Tenant).Include(x => x.Unit).FirstOrDefaultAsync(x => x.Id == id);
        if (l is null) return NotFound(new { error = "Lease not found." });
        var deposits = await _db.Deposits.Where(d => d.LeaseId == id && d.Status == "Held").ToListAsync();
        var invoices = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.Where(pmt => pmt.IsMatched && !pmt.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var outstanding = invoices.Where(i => i.TenantRecordId == l.LeaseTenantId)
            .Sum(i => Math.Max(0, BillingMath.Owed(i, alloc)));
        var held = deposits.Sum(d => d.Amount);
        return Ok(new
        {
            tenantName = l.Tenant!.FullName, unitNumber = l.Unit!.UnitNumber,
            depositsHeldKes = held,
            deposits = deposits.Select(d => new { d.DepositType, d.Amount }),
            outstandingKes = outstanding,
            refundKes = Math.Max(0, held - outstanding),
            shortfallKes = Math.Max(0, outstanding - held),
        });
    }

    /// <summary>Execute move-out: end the lease, settle deposits against arrears, refund the rest.</summary>
    [HttpPost("{id:guid}/move-out")]
    public async Task<ActionResult> MoveOut(Guid id)
    {
        if (!await User.CanSeeEntityAsync(_db, "lease", id)) return NotFound(new { error = "Lease not found." });
        var l = await _db.Leases.Include(x => x.Tenant).Include(x => x.Unit).FirstOrDefaultAsync(x => x.Id == id);
        if (l is null) return NotFound(new { error = "Lease not found." });
        if (!l.IsActive) return Conflict(new { error = "Lease already ended." });

        var deposits = await _db.Deposits.Where(d => d.LeaseId == id && d.Status == "Held").ToListAsync();
        var invoices = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        var payments = await _db.Payments.Where(pmt => pmt.IsMatched && !pmt.IsReversed).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var outstanding = invoices.Where(i => i.TenantRecordId == l.LeaseTenantId)
            .Sum(i => Math.Max(0, BillingMath.Owed(i, alloc)));
        var held = deposits.Sum(d => d.Amount);
        var refund = Math.Max(0, held - outstanding);

        foreach (var d in deposits)
        {
            d.Status = outstanding >= held ? "Forfeited" : "Refunded";
            d.Note = outstanding > 0 ? $"Settled against KES {outstanding:N0} arrears at move-out" : "Refunded in full at move-out";
        }
        if (outstanding > 0 && held > 0)
        {
            // The forfeited deposit pays down the arrears like money received.
            _db.Payments.Add(new Payment
            {
                TenantRecordId = l.LeaseTenantId, TenantName = l.Tenant!.FullName,
                UnitNumber = l.Unit!.UnitNumber, Amount = Math.Min(held, outstanding),
                Channel = "Deposit offset", Reference = $"MOVEOUT-{DateTime.UtcNow:yyMMddHHmm}",
                PaidAt = DateTime.UtcNow, IsMatched = true,
            });
        }

        l.IsActive = false;
        l.EndDate = DateTime.UtcNow.Date;
        l.TerminationReason = "Move-out";
        await _msg.SmsAsync(l.Tenant!.Phone,
            $"Hello {l.Tenant.FullName.Split(' ')[0]}, your move-out from {l.Unit!.UnitNumber} is complete. " +
            (refund > 0 ? $"Deposit refund: KES {refund:N0}." : "Deposits were applied to your outstanding balance.") + " — NyumbaPro",
            "Notice", "Move-out", "Lease", l.Id);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{l.Tenant.FullName} moved out of {l.Unit.UnitNumber}. " + (refund > 0 ? $"Refund KES {refund:N0}." : $"Deposits settled KES {Math.Min(held, outstanding):N0} of arrears."), refundKes = refund });
    }
}

/// <summary>Payments — list/create/reverse. No delete (audit-safe).</summary>
[ApiController]
[Route("api/payments")]
[Tags("Payments")]
[Authorize(Roles = Rbac.StaffAndDirector)]   // blueprint §3.7: Manager CRU (their properties); no delete
public class PaymentsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Integrations.Kra.KraEtimsClient _kra;
    public PaymentsController(AppDbContext db, Integrations.Kra.KraEtimsClient kra) { _db = db; _kra = kra; }

    public record PaymentDto(Guid Id, string TenantName, string UnitNumber, string Channel, decimal Amount, DateTime PaidAt, string Reference, string Status);
    public record RecordPayment(Guid TenantRecordId, decimal AmountKes, string Channel, string? Reference);
    public record Reverse(string Reason);

    [HttpGet]
    public async Task<PagedResult<PaymentDto>> List([FromQuery] ListQuery q)
    {
        var query = _db.Payments.AsQueryable();
        var scope = User.ScopedPropertyIds();
        if (scope is not null)
        {
            // By the exact unit — unit NUMBERS repeat across buildings, and matching
            // them showed a manager payments from someone else's "B-204".
            // Unattributed money (no unit) stays with unscoped roles only.
            var unitIds = await _db.Units.Where(u => scope.Contains(u.PropertyId)).Select(u => u.Id).ToListAsync();
            query = query.Where(p => p.UnitId != null && unitIds.Contains(p.UnitId.Value));
        }
        if (!string.IsNullOrWhiteSpace(q.Search)) query = query.Where(p => p.TenantName.Contains(q.Search));
        var total = await query.CountAsync();
        var items = await query.OrderByDescending(p => p.PaidAt).Skip(q.Skip).Take(q.Take)
            .Select(p => new PaymentDto(p.Id, p.TenantName, p.UnitNumber, p.Channel, p.Amount, p.PaidAt, p.Reference,
                p.IsReversed ? "Reversed" : p.IsMatched ? "Matched" : "Pending")).ToListAsync();
        return new PagedResult<PaymentDto>(items, total, q.Page, q.Take);
    }

    // POST /api/payments was removed: it skipped the duplicate-reference check,
    // the closed-period lock and manager scope. Record cash via POST
    // /api/accounting/record-payment (Finance roles), which has all three.

    [HttpPost("{id:guid}/reverse")]
    [Authorize(Roles = Rbac.Finance)]   // §3.7 / §7.2: reversals are Admin/Accountant only, never Manager
    public async Task<ActionResult> ReversePayment(Guid id, Reverse dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Reason)) return BadRequest(new { error = "Reason required to reverse." });
        var p = await _db.Payments.FirstOrDefaultAsync(x => x.Id == id);
        if (p is null) return NotFound(new { error = "Payment not found." });
        if (p.IsReversed) return Conflict(new { error = "Already reversed." });
        // A closed month is closed for reversals too — un-receiving November cash after
        // November's books are signed off changes figures already reported.
        var k = p.PaidAt.AddHours(3);   // the Kenyan month the money landed in
        if (await _db.AccountingPeriods.AnyAsync(x => x.Year == k.Year && x.Month == k.Month && x.Status == "Closed"))
            return Conflict(new { error = $"{k:MMMM yyyy} is closed. Ask an Admin to reopen {k:MMMM} before reversing this payment." });
        p.IsReversed = true;
        p.ReversalReason = dto.Reason;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"), "Payment.Reverse", "Payment", id, $"KES {p.Amount:N0}: {dto.Reason}");
        await _db.SaveChangesAsync();
        return Ok(new { message = "Payment reversed. The tenant's balance is restored." });
    }
}

/// <summary>Users — list, invite, change role, suspend. Admin-only. Safety rules enforced.</summary>
[Authorize(Roles = Rbac.AdminOnly)]
[ApiController]
[Route("api/users")]
[Tags("Users & Access")]
public class UsersController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ILogger<UsersController> _log;
    private readonly Messaging _msg;
    private readonly IConfiguration _cfg;

    public UsersController(AppDbContext db, ILogger<UsersController> log, Messaging msg, IConfiguration cfg)
    {
        _db = db; _log = log; _msg = msg; _cfg = cfg;
    }

    public record UserDto(Guid Id, string FullName, string Email, string Role, string Status, DateTime? LastLoginAt);
    public record Invite(string FullName, string Email, string Role);
    public record RoleChange(string Role);
    public record StatusChange(string Status);

    [HttpGet]
    public async Task<List<UserDto>> List()
        => await _db.AppUsers.OrderBy(u => u.FullName)
            .Select(u => new UserDto(u.Id, u.FullName, u.Email, u.Role.ToString(), u.Status.ToString(), u.LastLoginAt)).ToListAsync();

    private async Task<bool> AccountantSlotTaken(Guid? exceptUserId = null) =>
        await _db.AppUsers.AnyAsync(u => u.Role == AppRole.Accountant
            && u.Status != AppUserStatus.Suspended
            && (exceptUserId == null || u.Id != exceptUserId));

    [HttpPost("invite")]
    public async Task<ActionResult> InviteUser(Invite dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Email) || string.IsNullOrWhiteSpace(dto.FullName))
            return BadRequest(new { error = "Name and email are required." });
        // Staff roles only — and an unknown role is a 400, not a 500.
        if (!Enum.TryParse<AppRole>(dto.Role, true, out var role)
            || !StaffRoles.IsInvitable(role))
            return BadRequest(new { error = "Role must be Admin, Manager, Accountant or Director." });
        var email = dto.Email.Trim().ToLower();
        // Checked across ALL companies: a second login with the same email made one of
        // the two unable to sign in (login can only pick one).
        var existing = await _db.AppUsers.IgnoreQueryFilters().Where(u => u.Email == email).Select(u => u.TenantId).ToListAsync();
        if (existing.Contains(_db.CurrentTenantId))
            return BadRequest(new { error = "A user with that email already exists." });
        if (existing.Count > 0)
            return Conflict(new { error = "That email already signs in to another company on NyumbaPro. Use a different email, or ask NyumbaPro support to link this person to both companies." });
        if (role == AppRole.Accountant && await AccountantSlotTaken())
            return Conflict(new { error = "This company already has an Accountant — the blueprint allows exactly one." });
        var u = new AppUser { FullName = dto.FullName.Trim(), Email = email,
            Role = role, Status = AppUserStatus.Invited, PasswordHash = "" };
        _db.AppUsers.Add(u);
        await _db.SaveChangesAsync();
        // The invite is emailed for real now — the token no longer travels back
        // through the API response for the browser to display.
        var company = (await _db.CompanySettings.FirstOrDefaultAsync())?.CompanyName ?? "Your company";
        var baseUrl = _cfg["App:BaseUrl"] ?? "http://localhost:3000";
        var link = $"{baseUrl}/accept-invite?token={u.Id}";
        var mail = await _msg.EmailAsync(u.Email, $"{company} invited you to NyumbaPro",
            Msg.InviteEmail(u.FullName, company, link), "Invite", "AppUser", u.Id);
        await _db.SaveChangesAsync();
        _log.LogInformation("[Invite] {Email} as {Role} — {Status}", u.Email, u.Role, mail.Status);

        return Ok(new
        {
            id = u.Id,
            message = mail.Status == "Sent"
                ? $"Invitation emailed to {u.Email}."
                : $"Invitation created for {u.Email} — email is not configured yet, so it's recorded in the outbox instead of sent.",
            delivery = mail.Status,
        });
    }

    [HttpPost("{id:guid}/role")]
    public async Task<ActionResult> ChangeRole(Guid id, RoleChange dto)
    {
        var u = await _db.AppUsers.FirstOrDefaultAsync(x => x.Id == id);
        if (u is null) return NotFound(new { error = "User not found." });
        // Staff ↔ staff only. Enum.Parse accepted "SuperAdmin" — a company admin could
        // promote anyone to platform owner — and threw a 500 on a typo.
        if (!Enum.TryParse<AppRole>(dto.Role, true, out var newRole) || !StaffRoles.IsInvitable(newRole))
            return BadRequest(new { error = "Role must be Admin, Manager, Accountant or Director." });
        if (!StaffRoles.IsInvitable(u.Role))
            return BadRequest(new { error = "Only staff roles can be changed here." });
        if (u.Role == AppRole.Admin && newRole != AppRole.Admin && await IsLastAdmin(id))
            return Conflict(new { error = "This is the last active admin. Promote someone else first." });
        if (newRole == AppRole.Accountant && u.Role != AppRole.Accountant && await AccountantSlotTaken(id))
            return Conflict(new { error = "This company already has an Accountant — the blueprint allows exactly one." });
        u.Role = newRole;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Role updated." });
    }

    [HttpPost("{id:guid}/status")]
    public async Task<ActionResult> SetStatus(Guid id, StatusChange dto)
    {
        var u = await _db.AppUsers.FirstOrDefaultAsync(x => x.Id == id);
        if (u is null) return NotFound(new { error = "User not found." });
        var status = Enum.Parse<AppUserStatus>(dto.Status, true);
        if (u.Role == AppRole.Admin && status != AppUserStatus.Active && await IsLastAdmin(id))
            return Conflict(new { error = "This is the last active admin." });
        u.Status = status;
        await _db.SaveChangesAsync();
        return Ok(new { message = $"User {status}." });
    }

    private async Task<bool> IsLastAdmin(Guid excluding)
        => await _db.AppUsers.CountAsync(u => u.Role == AppRole.Admin && u.Status == AppUserStatus.Active && u.Id != excluding) == 0;
}

/// <summary>Dashboard — portfolio rollup for the staff home screen.</summary>
[ApiController]
[Route("api/dashboard")]
[Tags("Dashboard")]
[Authorize(Roles = Rbac.Staff)]
public class DashboardController : ControllerBase
{
    private readonly AppDbContext _db;
    public DashboardController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> Get()
    {
        var monthStart = Eat.MonthStartUtc;
        var units = await _db.Units.CountAsync();
        var occupied = await _db.Units.CountAsync(u => u.Leases.Any(l => l.IsActive));
        var collected = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed && p.PaidAt >= monthStart).SumAsync(p => (decimal?)p.Amount) ?? 0;
        return new
        {
            properties = await _db.Properties.CountAsync(),
            units,
            occupied,
            occupancyPct = units > 0 ? Math.Round(occupied * 100.0 / units, 0) : 0,
            tenants = await _db.Tenants.CountAsync(t => !t.IsArchived),
            collectedThisMonthKes = collected,
            openExpensesKes = await _db.Expenses.Where(e => e.Status == "Draft").SumAsync(e => (decimal?)e.Amount) ?? 0,
        };
    }

    /// <summary>
    /// The operations view — a manager's command center: every unit as a live
    /// tile, plus a "needs attention" rail (vacancies, unmatched money, leases
    /// expiring soon). Staff only.
    /// </summary>
    [HttpGet("ops")]
    [Authorize(Roles = Rbac.Staff)]
    public async Task<object> Ops()
    {
        var now = DateTime.UtcNow;
        var monthStart = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);

        var scope = User.ScopedPropertyIds();          // blueprint §5.2: Manager dashboard is scoped
        var boardQ = _db.Units.AsQueryable();
        if (scope is not null) boardQ = boardQ.Where(u => scope.Contains(u.PropertyId));
        var board = await boardQ
            .OrderBy(u => u.Property!.Name).ThenBy(u => u.UnitNumber)
            .Select(u => new
            {
                u.Id, unitNumber = u.UnitNumber, property = u.Property!.Name,
                rentKes = u.RentAmount, bedrooms = u.Bedrooms,
                occupied = u.Leases.Any(l => l.IsActive),
                blockId = u.BlockId,
                tenantName = u.Leases.Where(l => l.IsActive).Select(l => l.Tenant!.FullName).FirstOrDefault(),
                ownerName = u.Owner != null ? u.Owner.FullName : null,
                leaseEnds = u.Leases.Where(l => l.IsActive).Select(l => (DateTime?)l.EndDate).FirstOrDefault(),
            }).ToListAsync();
        var blockNames = await _db.Blocks.ToDictionaryAsync(b => b.Id, b => b.Name);
        var boardOut = board.Select(b => new
        {
            b.Id, b.unitNumber, b.property, b.rentKes, b.bedrooms, b.occupied,
            block = b.blockId != null ? blockNames.GetValueOrDefault(b.blockId.Value) : null,
            b.tenantName, b.ownerName, b.leaseEnds,
        }).ToList();

        var occupied = board.Count(b => b.occupied);
        var vacancyLoss = board.Where(b => !b.occupied).Sum(b => b.rentKes);
        var scopedUnitIds = await User.ScopedUnitIdsAsync(_db);
        var scopedTenantIds = await User.ScopedTenantIdsAsync(_db);
        var payQ = _db.Payments.Where(p => p.IsMatched && !p.IsReversed);
        if (scopedUnitIds is not null) payQ = payQ.Where(p => p.UnitId != null && scopedUnitIds.Contains(p.UnitId.Value));
        var collected = await payQ.Where(p => p.PaidAt >= monthStart).SumAsync(p => (decimal?)p.Amount) ?? 0;
        var unmatched = scopedUnitIds is null
            ? await _db.Payments.CountAsync(p => !p.IsMatched && !p.IsReversed)
            : await _db.Payments.CountAsync(p => !p.IsMatched && !p.IsReversed && p.UnitId != null && scopedUnitIds.Contains(p.UnitId.Value));

        var attention = new List<object>();
        foreach (var b in board.Where(x => !x.occupied))
            attention.Add(new { kind = "vacancy", text = $"{b.unitNumber} at {b.property} is vacant — {b.rentKes:N0} KES/mo lost", href = "/properties" });
        if (unmatched > 0)
            attention.Add(new { kind = "money", text = $"{unmatched} payment(s) unmatched in reconciliation", href = "/accounting" });
        foreach (var b in board.Where(x => x.occupied && x.leaseEnds != null && x.leaseEnds <= now.AddDays(90)))
            attention.Add(new { kind = "lease", text = $"{b.tenantName}'s lease on {b.unitNumber} ends {b.leaseEnds:d MMM} — start renewal", href = "/tenants" });
        var openFixesQ = _db.MaintenanceRequests.Where(m => m.Status != "Done");
        if (scopedUnitIds is not null) openFixesQ = openFixesQ.Where(m => m.UnitId != null && scopedUnitIds.Contains(m.UnitId.Value));
        var openFixes = await openFixesQ
            .OrderByDescending(m => m.CreatedAt).Take(5).ToListAsync();
        foreach (var m in openFixes)
            attention.Add(new { kind = "fix", text = $"{m.UnitNumber}: {m.Title} ({m.Category}) — reported by {m.TenantName}", href = "/" });

        // Tenant-initiated requests are higher-signal than a generic expiry — the
        // tenant has actively asked, and is waiting on staff. Surface them here so
        // they don't sit unseen on the Requests page.
        var renewQ = _db.LeaseRenewalRequests.Where(r => r.Status == "Pending");
        if (scopedTenantIds is not null) renewQ = renewQ.Where(r => scopedTenantIds.Contains(r.TenantRecordId));
        foreach (var r in await renewQ.OrderByDescending(r => r.CreatedAt).Take(5).ToListAsync())
            attention.Add(new { kind = "renewal", text = $"{r.TenantName} ({r.UnitNumber}) asked to renew for {r.RequestedMonths} more months", href = "/tenant-requests" });

        var msgQ = _db.TenantMessages.Where(m => m.Status == "Open");
        if (scopedTenantIds is not null) msgQ = msgQ.Where(m => scopedTenantIds.Contains(m.TenantRecordId));
        foreach (var m in await msgQ.OrderByDescending(m => m.CreatedAt).Take(5).ToListAsync())
            attention.Add(new { kind = "message", text = $"{m.TenantName} ({m.UnitNumber}): {m.Subject}", href = "/tenant-requests" });

        return new
        {
            kpis = new
            {
                properties = scope is null ? await _db.Properties.CountAsync() : scope.Count,
                units = board.Count, occupied,
                occupancyPct = board.Count > 0 ? Math.Round(occupied * 100.0 / board.Count) : 0,
                collectedThisMonthKes = collected,
                vacancyLossKes = vacancyLoss,
            },
            board = boardOut,
            attention,
        };
    }
}

/// <summary>
/// The resident (Tenant) portal — scoped entirely to the logged-in tenant's own
/// record via the "record_id" claim. A tenant sees ONLY their home, their
/// balance, their lease, their receipts. They can pay rent (M-Pesa STK push).
/// </summary>
[ApiController]
[Route("api/portal")]
[Tags("Tenant portal")]
[Authorize(Roles = Rbac.TenantOnly)]
public class TenantPortalController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Integrations.Daraja.DarajaClient _daraja;
    public TenantPortalController(AppDbContext db, Integrations.Daraja.DarajaClient daraja) { _db = db; _daraja = daraja; }

    private Guid? RecordId =>
        Guid.TryParse(User.FindFirst("record_id")?.Value, out var id) ? id : null;

    [HttpGet("me")]
    public async Task<ActionResult> Me()
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });

        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tid);
        if (tenant is null) return NotFound(new { error = "Tenant record not found." });

        var lease = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Select(l => new
            {
                l.Id, unit = l.Unit!.UnitNumber, property = l.Unit.Property!.Name,
                l.RentAmount, l.StartDate, l.EndDate, occupancy = l.OccupancyType.ToString(),
            }).FirstOrDefaultAsync();

        var payments = await _db.Payments.Where(p => p.TenantRecordId == tid)
            .OrderByDescending(p => p.PaidAt).Take(12)
            .Select(p => new { p.Id, p.Amount, p.Channel, p.Reference, p.PaidAt, p.IsReversed })
            .ToListAsync();

        // Balance comes from the SAME engine as the tenant's statement (rent +
        // service charge + water + penalties, payments allocated oldest-first).
        // It used to be "months × rent − payments", which ignored every other
        // charge — so "You owe" and the statement on the same screen disagreed.
        var stmt = await StatementController.Build(_db, tid.Value, null);
        var balance = stmt.BalanceKes;
        decimal rent = lease?.RentAmount ?? 0;

        // Next due date from the company's own billing day + grace period.
        int daysToDue = 0;
        if (lease is not null)
        {
            var cfg = await _db.CompanySettings.FirstOrDefaultAsync();
            var dueDay = Math.Clamp((cfg?.BillingCycleDay ?? 1) + (cfg?.GracePeriodDays ?? 5), 1, 28);
            var now = DateTime.UtcNow;
            var due = new DateTime(now.Year, now.Month, dueDay, 0, 0, 0, DateTimeKind.Utc);
            if (now.Date > due.Date) due = due.AddMonths(1);
            daysToDue = (int)Math.Ceiling((due - now).TotalDays);
        }

        return Ok(new
        {
            name = tenant.FullName,
            phone = tenant.Phone,
            lease,
            rentKes = rent,
            balanceKes = balance,
            isPaidUp = balance <= 0,
            daysToDue,
            payments,
        });
    }

    /// <summary>
    /// How THIS company takes money: Till, Paybill (with the account reference the
    /// tenant should type — their unit), and the cash office. Most tenants pay one
    /// of these ways, not by a prompt pushed to their phone.
    /// </summary>
    [HttpGet("how-to-pay")]
    public async Task<ActionResult> HowToPay()
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        var cfg = await _db.CompanySettings.FirstOrDefaultAsync();
        var unit = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Select(l => l.Unit!.UnitNumber).FirstOrDefaultAsync();
        return Ok(new
        {
            companyName = cfg?.CompanyName ?? "",
            till = cfg?.MpesaTill,
            paybill = cfg?.MpesaPaybill,
            accountRef = unit,
            cashNote = cfg?.CashOfficeNote,
            channels = PaymentChannels.TenantReportable,
        });
    }

    public record ClaimRequest(decimal AmountKes, string Channel, string? Reference, DateTime? PaidAt, string? Note);

    /// <summary>"I've paid" — goes to finance to confirm; the balance moves once they do.</summary>
    [HttpPost("payment-claims")]
    public async Task<ActionResult> Claim(ClaimRequest req)
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        if (req.AmountKes <= 0) return BadRequest(new { error = "Enter the amount you paid." });
        if (req.AmountKes > 10_000_000) return BadRequest(new { error = "That amount looks wrong — check it and try again." });
        var channel = req.Channel?.Trim() ?? "";
        if (!PaymentChannels.TenantReportable.Contains(channel))
            return BadRequest(new { error = $"Choose how you paid: {string.Join(", ", PaymentChannels.TenantReportable)}." });
        var reference = (req.Reference ?? "").Trim().ToUpper();
        if (channel != PaymentChannels.Cash && reference.Length < 6)
            return BadRequest(new { error = "Enter the transaction code from your M-Pesa or bank message — it's how we find your payment." });
        var paidAt = req.PaidAt ?? DateTime.UtcNow;
        if (paidAt > DateTime.UtcNow.AddDays(1)) return BadRequest(new { error = "That date is in the future." });
        if (paidAt < DateTime.UtcNow.AddDays(-90)) return BadRequest(new { error = "For payments older than 90 days, please talk to the office." });

        if (reference.Length > 0)
        {
            if (await _db.Payments.AnyAsync(p => !p.IsReversed && p.Reference.ToUpper() == reference))
                return Conflict(new { error = $"{reference} is already on your account — no need to report it again." });
            if (await _db.PaymentClaims.AnyAsync(c => c.Status == "Pending" && c.Reference == reference))
                return Conflict(new { error = $"You've already reported {reference}. The office will confirm it shortly." });
        }
        if (await _db.PaymentClaims.CountAsync(c => c.TenantRecordId == tid && c.Status == "Pending") >= 5)
            return BadRequest(new { error = "You have 5 payments waiting to be confirmed. The office will clear them first." });

        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tid);
        if (tenant is null) return NotFound(new { error = "Tenant record not found." });
        var unit = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Select(l => l.Unit!.UnitNumber).FirstOrDefaultAsync() ?? "—";

        var claim = new PaymentClaim
        {
            TenantRecordId = tenant.Id, TenantName = tenant.FullName, UnitNumber = unit,
            Amount = req.AmountKes, Channel = channel, Reference = reference, PaidAt = paidAt,
            Note = string.IsNullOrWhiteSpace(req.Note) ? null : req.Note.Trim(),
        };
        _db.PaymentClaims.Add(claim);
        Audit.Log(_db, new ClaimsActor(tenant.FullName), "PaymentClaim.Submit", "PaymentClaim", claim.Id,
            $"KES {claim.Amount:N0} via {channel}{(reference.Length > 0 ? $" · {reference}" : "")}");
        await _db.SaveChangesAsync();
        return Ok(new { id = claim.Id, message = $"Thanks — KES {claim.Amount:N0} sent to the office to confirm. Your balance updates once they do." });
    }

    [HttpGet("payment-claims")]
    public async Task<ActionResult> MyClaims()
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        var items = await _db.PaymentClaims.Where(c => c.TenantRecordId == tid)
            .OrderByDescending(c => c.CreatedAt).Take(10)
            .Select(c => new { c.Id, amountKes = c.Amount, c.Channel, c.Reference, c.PaidAt, c.Status, c.RejectReason, c.CreatedAt })
            .ToListAsync();
        return Ok(new { items });
    }

    public record PayRequest(decimal AmountKes);

    /// <summary>Pay rent — fires a real Daraja STK push to the tenant's phone.</summary>
    [HttpPost("pay")]
    public async Task<ActionResult> Pay(PayRequest req)
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        if (req.AmountKes <= 0) return BadRequest(new { error = "Enter an amount greater than zero." });

        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tid);
        if (tenant is null) return NotFound(new { error = "Tenant record not found." });

        var unit = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Select(l => l.Unit!.UnitNumber).FirstOrDefaultAsync() ?? "rent";

        var result = await _daraja.StkPushAsync(tenant.Phone, req.AmountKes, unit, $"Rent · {unit}");
        return result.Success
            ? Ok(new { message = result.Message, simulated = result.Simulated })
            : StatusCode(502, new { error = result.Message });
    }

    /// <summary>Notices from management — the resident's noticeboard.</summary>
    [HttpGet("notices")]
    public async Task<object> Notices()
    {
        // Company-wide notices, plus those for the building the resident lives in.
        var tid = RecordId;
        var props = tid is null ? new List<string>() : (await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Select(l => l.Unit!.PropertyId).Distinct().ToListAsync()).Select(p => p.ToString()).ToList();
        var notices = await _db.Notices.OrderByDescending(n => n.CreatedAt).Take(50)
            .Select(n => new { n.Id, n.Title, n.Body, n.PostedBy, n.CreatedAt, n.PropertyIds })
            .ToListAsync();
        var items = notices.Where(n => n.PropertyIds == null || n.PropertyIds.Split(',').Any(props.Contains)).Take(5)
            .Select(n => new { n.Id, n.Title, n.Body, n.PostedBy, n.CreatedAt });
        return new { items };
    }

    /// <summary>The tenant's own repair requests.</summary>
    [HttpGet("maintenance")]
    public async Task<object> Maintenance()
    {
        var tid = RecordId;
        if (tid is null) return new { items = Array.Empty<object>() };
        var items = await _db.MaintenanceRequests.Where(m => m.TenantRecordId == tid)
            .OrderByDescending(m => m.CreatedAt).Take(20)
            .Select(m => new { m.Id, m.Title, m.Category, m.Status, m.VendorName, m.CreatedAt })
            .ToListAsync();
        return new { items };
    }

    public record ReportRequest(string Title, string Category, string? Description, string? Priority = null);

    /// <summary>Report an issue — lands on the manager's attention rail instantly.</summary>
    [HttpPost("maintenance")]
    public async Task<ActionResult> Report(ReportRequest req)
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        if (string.IsNullOrWhiteSpace(req.Title)) return BadRequest(new { error = "Tell us what's wrong in a few words." });

        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tid);
        if (tenant is null) return NotFound(new { error = "Tenant record not found." });
        var unit = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Select(l => l.Unit!.UnitNumber).FirstOrDefaultAsync() ?? "—";

        // A tenant can flag urgency; staff can re-triage, but an emergency leak
        // should be on the clock the moment it is reported, not after triage.
        var pri = req.Priority is "Emergency" or "Urgent" ? req.Priority : "Normal";
        var slaHours = pri switch { "Emergency" => 4, "Urgent" => 24, _ => 72 };
        var m = new MaintenanceRequest
        {
            TenantRecordId = tid.Value, TenantName = tenant.FullName, UnitNumber = unit,
            Title = req.Title.Trim(), Category = string.IsNullOrWhiteSpace(req.Category) ? "Other" : req.Category.Trim(),
            Description = req.Description?.Trim(),
            Priority = pri, SlaDueAt = DateTime.UtcNow.AddHours(slaHours),
        };
        _db.MaintenanceRequests.Add(m);
        await _db.SaveChangesAsync();
        return Ok(new { id = m.Id, message = "Reported. Your property manager has been notified." });
    }

    /// <summary>The tenant's own statement — same builder as the staff view, so
    /// the numbers a tenant sees match exactly what the office sees. Tenant-scoped
    /// by RecordId; a tenant can only ever see their own account.</summary>
    [HttpGet("statement")]
    public async Task<ActionResult> MyStatement()
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        return Ok(await StatementController.Build(_db, tid.Value, null));
    }

    /// <summary>The tenant's lease terms — everything a tenant should be able to
    /// read about their own tenancy, in one place. Tenant-scoped by RecordId.</summary>
    [HttpGet("lease")]
    public async Task<ActionResult> MyLease()
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });

        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tid);
        if (tenant is null) return NotFound(new { error = "Tenant record not found." });

        var lease = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Include(l => l.Unit).ThenInclude(u => u!.Property)
            .FirstOrDefaultAsync();
        if (lease is null) return Ok(new { hasLease = false });

        var unit = lease.Unit;
        var settings = await _db.CompanySettings.FirstOrDefaultAsync();

        // Duration + how far through the term we are (for a progress read).
        var totalDays = Math.Max(1, (lease.EndDate - lease.StartDate).TotalDays);
        var elapsedDays = Math.Max(0, Math.Min(totalDays, (DateTime.UtcNow - lease.StartDate).TotalDays));
        var daysRemaining = (int)Math.Max(0, (lease.EndDate - DateTime.UtcNow).TotalDays);

        var occupancyLabel = lease.OccupancyType switch
        {
            OccupancyType.TenantOfCompany => "Managed tenancy (agent-managed)",
            OccupancyType.TenantOfOwner => "Direct tenancy (landlord-managed)",
            OccupancyType.OwnerOccupied => "Owner-occupied",
            _ => lease.OccupancyType.ToString(),
        };

        return Ok(new
        {
            hasLease = true,
            tenant = new { tenant.FullName, tenant.Phone, tenant.Email, tenant.NationalId },
            managedBy = settings?.CompanyName ?? "Your property manager",
            property = unit?.Property?.Name,
            propertyAddress = unit?.Property?.Address,
            unitNumber = unit?.UnitNumber,
            bedrooms = unit?.Bedrooms ?? 0,
            occupancyLabel,
            startDate = lease.StartDate,
            endDate = lease.EndDate,
            daysRemaining,
            progressPct = Math.Round(elapsedDays / totalDays * 100, 0),
            rentKes = lease.RentAmount,
            serviceChargeKes = unit?.ServiceCharge ?? 0,
            depositKes = lease.DepositAmount,
            // Billing terms the tenant lives by, from company settings.
            billingCycleDay = settings?.BillingCycleDay ?? 1,
            gracePeriodDays = settings?.GracePeriodDays ?? 5,
            penaltyType = settings?.PenaltyType ?? "Percent",
            penaltyValue = settings?.PenaltyValue ?? 5,
        });
    }

    // ── Lease renewal request ────────────────────────────────────────────

    public record RenewalRequestDto(int RequestedMonths, string? Note);

    /// <summary>Tenant asks to extend their lease. Staff see it on the renewals
    /// worklist and approve (then action a rent review / new term) or decline.</summary>
    [HttpPost("renewal")]
    public async Task<ActionResult> RequestRenewal(RenewalRequestDto dto)
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tid);
        if (tenant is null) return NotFound(new { error = "Tenant record not found." });

        var lease = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Include(l => l.Unit).FirstOrDefaultAsync();
        if (lease is null) return BadRequest(new { error = "You don't have an active lease to renew." });

        // One open request at a time — don't let a tenant stack duplicates.
        var existing = await _db.LeaseRenewalRequests
            .AnyAsync(r => r.LeaseId == lease.Id && r.Status == "Pending");
        if (existing) return Conflict(new { error = "You already have a renewal request pending. Your manager will be in touch." });

        var months = dto.RequestedMonths <= 0 ? 12 : Math.Min(dto.RequestedMonths, 60);
        var req = new LeaseRenewalRequest
        {
            TenantRecordId = tid.Value, TenantName = tenant.FullName,
            LeaseId = lease.Id, UnitNumber = lease.Unit?.UnitNumber ?? "",
            CurrentEndDate = lease.EndDate, RequestedMonths = months,
            TenantNote = string.IsNullOrWhiteSpace(dto.Note) ? null : dto.Note.Trim(),
        };
        _db.LeaseRenewalRequests.Add(req);
        await _db.SaveChangesAsync();
        return Ok(new { id = req.Id, message = "Renewal request sent. Your manager will review it and get back to you." });
    }

    /// <summary>The tenant's own renewal requests (so the portal can show status).</summary>
    [HttpGet("renewals")]
    public async Task<object> MyRenewals()
    {
        var tid = RecordId;
        if (tid is null) return new { items = Array.Empty<object>() };
        var items = await _db.LeaseRenewalRequests.Where(r => r.TenantRecordId == tid)
            .OrderByDescending(r => r.CreatedAt)
            .Select(r => new { r.Id, r.RequestedMonths, r.Status, r.TenantNote, r.StaffNote, r.CreatedAt, r.CurrentEndDate })
            .ToListAsync();
        return new { items };
    }

    // ── Contact your manager (message thread) ────────────────────────────

    public record MessageDto(string Subject, string Body);

    /// <summary>Tenant sends a general message to their manager. Not maintenance —
    /// questions, notice of intent, anything. Staff reply from the messages view.</summary>
    [HttpPost("messages")]
    public async Task<ActionResult> SendMessage(MessageDto dto)
    {
        var tid = RecordId;
        if (tid is null) return BadRequest(new { error = "This login isn't linked to a tenant record." });
        if (string.IsNullOrWhiteSpace(dto.Body)) return BadRequest(new { error = "Write a short message first." });
        var tenant = await _db.Tenants.FirstOrDefaultAsync(t => t.Id == tid);
        if (tenant is null) return NotFound(new { error = "Tenant record not found." });

        var unit = await _db.Leases.Where(l => l.LeaseTenantId == tid && l.IsActive)
            .Select(l => l.Unit!.UnitNumber).FirstOrDefaultAsync() ?? "";
        var msg = new TenantMessage
        {
            TenantRecordId = tid.Value, TenantName = tenant.FullName, UnitNumber = unit,
            Subject = string.IsNullOrWhiteSpace(dto.Subject) ? "(no subject)" : dto.Subject.Trim(),
            Body = dto.Body.Trim(),
        };
        _db.TenantMessages.Add(msg);
        await _db.SaveChangesAsync();
        return Ok(new { id = msg.Id, message = "Message sent to your manager." });
    }

    /// <summary>The tenant's own message threads with replies.</summary>
    [HttpGet("messages")]
    public async Task<object> MyMessages()
    {
        var tid = RecordId;
        if (tid is null) return new { items = Array.Empty<object>() };
        var items = await _db.TenantMessages.Where(m => m.TenantRecordId == tid)
            .OrderByDescending(m => m.CreatedAt)
            .Select(m => new { m.Id, m.Subject, m.Body, m.Status, m.StaffReply, m.RepliedAt, m.CreatedAt })
            .ToListAsync();
        return new { items };
    }
}

/// <summary>
/// The Accountant's workspace data — a finance-first rollup, not a generic
/// dashboard. Covers the money position, reconciliation worklist, collection
/// trend, arrears, manual entry, and the eTIMS invoice log.
/// </summary>
[ApiController]
[Route("api/accounting")]
[Tags("Accounting")]
[Authorize(Roles = Rbac.Finance)]
public class AccountingController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Integrations.Kra.KraEtimsClient _kra;
    public AccountingController(AppDbContext db, Integrations.Kra.KraEtimsClient kra) { _db = db; _kra = kra; }

    [HttpGet("summary")]
    public async Task<object> Summary()
    {
        var now = DateTime.UtcNow;
        var monthStart = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc);

        var monthPayments = await _db.Payments.Where(p => p.PaidAt >= monthStart).ToListAsync();
        var collected = monthPayments.Where(p => p.IsMatched && !p.IsReversed).Sum(p => p.Amount);
        var reversed = monthPayments.Where(p => p.IsReversed).Sum(p => p.Amount);
        var unmatched = await _db.Payments.CountAsync(p => !p.IsMatched && !p.IsReversed);
        var postedExpenses = await _db.Expenses.Where(e => e.Status != "Draft").SumAsync(e => (decimal?)e.Amount) ?? 0;
        var draftExpenses = await _db.Expenses.Where(e => e.Status == "Draft").SumAsync(e => (decimal?)e.Amount) ?? 0;

        const decimal vatRate = 0.16m;
        var taxable = Math.Round(collected / (1 + vatRate), 2);
        var vatCollected = collected - taxable;

        return new
        {
            month = now.ToString("MMMM yyyy"),
            collectedThisMonthKes = collected,
            reversedThisMonthKes = reversed,
            netCollectedKes = collected,
            unmatchedCount = unmatched,
            postedExpensesKes = postedExpenses,
            draftExpensesKes = draftExpenses,
            netPositionKes = collected - postedExpenses,
            vat = new { taxableKes = taxable, vatKes = vatCollected, rate = vatRate },
            paymentsThisMonth = monthPayments.Count,
        };
    }

        /// <summary>The reconciliation worklist — the accountant's morning view.</summary>
    [HttpGet("reconciliation")]
    public async Task<object> Reconciliation()
    {
        var items = await _db.Payments
            .OrderByDescending(p => p.PaidAt).Take(50)
            .Select(p => new
            {
                p.Id, p.TenantName, p.UnitNumber, p.Channel, p.Amount, p.Reference, p.PaidAt,
                status = p.IsReversed ? "Reversed" : p.IsMatched ? "Matched" : "Needs review",
            }).ToListAsync();
        return new { items, needsReview = items.Count(i => i.status == "Needs review") };
    }

    /// <summary>Last 6 months of collections — for the trend chart.</summary>
    [HttpGet("trend")]
    public async Task<object> Trend()
    {
        var now = DateTime.UtcNow;
        var start = new DateTime(now.Year, now.Month, 1, 0, 0, 0, DateTimeKind.Utc).AddMonths(-5);
        var payments = await _db.Payments.Where(p => p.IsMatched && !p.IsReversed && p.PaidAt >= start).ToListAsync();

        var months = Enumerable.Range(0, 6).Select(i =>
        {
            var m = start.AddMonths(i);
            var total = payments.Where(p => p.PaidAt.Year == m.Year && p.PaidAt.Month == m.Month).Sum(p => p.Amount);
            return new { label = m.ToString("MMM"), amountKes = total };
        }).ToList();
        return new { months };
    }

    /// <summary>Arrears — tenants whose paid-to-date is below expected rent.</summary>
    [HttpGet("arrears")]
    public async Task<object> Arrears()
    {
        var now = DateTime.UtcNow;
        var leases = await _db.Leases.Where(l => l.IsActive)
            .Select(l => new { l.LeaseTenantId, l.RentAmount, l.StartDate, TenantName = l.Tenant!.FullName, Unit = l.Unit!.UnitNumber })
            .ToListAsync();

        var paidByTenant = (await _db.Payments.Where(p => p.IsMatched && !p.IsReversed).ToListAsync())
            .GroupBy(p => p.TenantRecordId)
            .ToDictionary(g => g.Key, g => g.Sum(p => p.Amount));

        var rows = new List<ArrearsRow>();
        decimal totalArrears = 0;
        foreach (var l in leases)
        {
            var monthsElapsed = Math.Max(1, ((now.Year - l.StartDate.Year) * 12) + now.Month - l.StartDate.Month + 1);
            var expected = monthsElapsed * l.RentAmount;
            var paid = paidByTenant.GetValueOrDefault(l.LeaseTenantId, 0);
            var outstanding = expected - paid;
            if (outstanding > 0)
            {
                totalArrears += outstanding;
                rows.Add(new ArrearsRow(l.TenantName, l.Unit, expected, paid, outstanding,
                    l.RentAmount > 0 ? Math.Round(outstanding / l.RentAmount, 1) : 0));
            }
        }
        return new { rows = rows.OrderByDescending(r => r.OutstandingKes), totalArrearsKes = totalArrears };
    }

    public record ArrearsRow(string TenantName, string Unit, decimal ExpectedKes, decimal PaidKes, decimal OutstandingKes, decimal MonthsBehind);

    /// <summary>Match an unreconciled payment — the core reconciliation action.</summary>
    [HttpPost("payments/{id:guid}/match")]
    public async Task<ActionResult> Match(Guid id)
    {
        var p = await _db.Payments.FirstOrDefaultAsync(x => x.Id == id);
        if (p is null) return NotFound(new { error = "Payment not found." });
        if (p.IsReversed) return Conflict(new { error = "Can't match a reversed payment." });
        p.IsMatched = true;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Payment matched and reconciled." });
    }

    /// <summary>The channels staff can record by hand. Served from the backend so
    /// the dropdown can never drift from what the API will accept.</summary>
    [HttpGet("payment-channels")]
    public object PaymentChannelList() => new { items = PaymentChannels.Manual };

    // ── Orphaned payments ────────────────────────────────────────────────
    // Before the record-payment fix, every hand-recorded payment was saved with
    // TenantRecordId = Guid.Empty. Fixing the code didn't fix the rows already
    // written: those payments are still invisible on statements, and the tenants
    // who made them still show as owing. This finds them and puts them back.

    private sealed record OrphanMatch(Payment P, Guid? TenantId, string? TenantName, string Confidence, string Why);

    private async Task<List<OrphanMatch>> ClassifyOrphansAsync()
    {
        var orphans = await _db.Payments.Where(p => p.TenantRecordId == Guid.Empty && !p.IsReversed)
            .OrderBy(p => p.PaidAt).ToListAsync();
        if (orphans.Count == 0) return new();

        // Every lease, active or not — a unit changes hands, so the tenant who paid
        // in March is the one whose lease covered March, not whoever lives there now.
        var leases = await _db.Leases.Include(l => l.Unit).Include(l => l.Tenant).ToListAsync();
        var tenants = await _db.Tenants.ToListAsync();
        static string N(string? x) => (x ?? "").Trim().ToUpperInvariant();

        var result = new List<OrphanMatch>();
        foreach (var p in orphans)
        {
            var covering = leases.Where(l => l.Unit != null && N(l.Unit.UnitNumber) == N(p.UnitNumber)
                                             && l.StartDate <= p.PaidAt && p.PaidAt <= l.EndDate.AddDays(31))
                                 .ToList();
            var byName = tenants.Where(t => N(t.FullName) == N(p.TenantName)).ToList();

            if (covering.Count == 1)
            {
                var l = covering[0];
                var nameAgrees = string.IsNullOrWhiteSpace(p.TenantName) || N(l.Tenant?.FullName) == N(p.TenantName);
                result.Add(nameAgrees
                    ? new OrphanMatch(p, l.LeaseTenantId, l.Tenant?.FullName, "Confident", $"Lease on {l.Unit!.UnitNumber} covered {p.PaidAt:dd MMM yyyy} and the name matches")
                    : new OrphanMatch(p, l.LeaseTenantId, l.Tenant?.FullName, "Review", $"Unit {l.Unit!.UnitNumber} was leased to {l.Tenant?.FullName} then, but the slip says \"{p.TenantName}\""));
            }
            else if (covering.Count == 0 && byName.Count == 1)
                result.Add(new OrphanMatch(p, byName[0].Id, byName[0].FullName, "Confident", "Exactly one tenant has this name"));
            else if (byName.Count > 1 || covering.Count > 1)
                result.Add(new OrphanMatch(p, null, null, "Ambiguous", covering.Count > 1 ? "Several leases overlap that date on this unit" : $"{byName.Count} tenants share this name"));
            else
                result.Add(new OrphanMatch(p, null, null, "Unresolved", "No lease on that unit at that date, and no tenant with that name"));
        }
        return result;
    }

    /// <summary>Preview: every orphaned payment and what it would be linked to.
    /// Read-only, so the accountant sees exactly what a repair will do first.</summary>
    [HttpGet("orphaned-payments")]
    public async Task<object> OrphanedPayments()
    {
        var rows = await ClassifyOrphansAsync();
        return new
        {
            items = rows.Select(r => new
            {
                paymentId = r.P.Id, paidAt = r.P.PaidAt, amountKes = r.P.Amount, channel = r.P.Channel,
                reference = r.P.Reference, slipName = r.P.TenantName, slipUnit = r.P.UnitNumber,
                matchTenantId = r.TenantId, matchTenantName = r.TenantName, confidence = r.Confidence, why = r.Why,
            }),
            totalKes = rows.Sum(r => r.P.Amount),
            confident = rows.Count(r => r.Confidence == "Confident"),
            needsHuman = rows.Count(r => r.Confidence != "Confident"),
        };
    }

    /// <summary>Re-link every CONFIDENT orphan in one go. Review/ambiguous ones are
    /// left for a person — crediting the wrong tenant is worse than crediting none.</summary>
    [HttpPost("orphaned-payments/repair")]
    public async Task<ActionResult> RepairOrphans()
    {
        var rows = (await ClassifyOrphansAsync()).Where(r => r.Confidence == "Confident" && r.TenantId != null).ToList();
        foreach (var r in rows)
        {
            r.P.TenantRecordId = r.TenantId!.Value;
            r.P.TenantName = r.TenantName ?? r.P.TenantName;
        }
        var actor = User.FindFirst("name")?.Value ?? "Unknown";
        if (rows.Count > 0)
            Audit.Log(_db, new ClaimsActor(actor), "Payment.RepairOrphans", "Payment", null,
                $"{rows.Count} payment(s), KES {rows.Sum(r => r.P.Amount):N0} re-linked to their tenants");
        await _db.SaveChangesAsync();
        return Ok(new { repaired = rows.Count, repairedKes = rows.Sum(r => r.P.Amount),
            message = rows.Count == 0 ? "Nothing confident to repair — anything left needs a person to choose the tenant."
                                      : $"{rows.Count} payment(s) worth KES {rows.Sum(r => r.P.Amount):N0} now show on their tenants' statements." });
    }

    public record AssignPayment(Guid TenantRecordId);

    /// <summary>A person decides: link one orphaned payment to a chosen tenant.</summary>
    [HttpPost("orphaned-payments/{id:guid}/assign")]
    public async Task<ActionResult> AssignOrphan(Guid id, AssignPayment dto)
    {
        var p = await _db.Payments.FirstOrDefaultAsync(x => x.Id == id);
        if (p is null) return NotFound(new { error = "Payment not found." });
        if (p.TenantRecordId != Guid.Empty) return Conflict(new { error = $"Already credited to {p.TenantName}." });
        var t = await _db.Tenants.FirstOrDefaultAsync(x => x.Id == dto.TenantRecordId);
        if (t is null) return NotFound(new { error = "Tenant not found." });

        var slip = p.TenantName;
        p.TenantRecordId = t.Id;
        p.TenantName = t.FullName;
        var actor = User.FindFirst("name")?.Value ?? "Unknown";
        Audit.Log(_db, new ClaimsActor(actor), "Payment.AssignOrphan", "Payment", p.Id,
            $"KES {p.Amount:N0} ({p.PaidAt:dd MMM yyyy}, slip \"{slip}\") → {t.FullName}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"KES {p.Amount:N0} credited to {t.FullName}." });
    }

    public record ManualPayment(string TenantName, string UnitNumber, decimal AmountKes, string Channel,
        string? Reference, DateTime? PaidAt, Guid? UnitId = null, Guid? TenantId = null);

    /// <summary>
    /// Record a payment that arrived outside any API — cash at the desk, a Till
    /// (Lipa na M-Pesa) confirmation, an Agent deposit, a bank slip. For most
    /// landlords this is how the majority of rent actually arrives.
    ///
    /// This USED to write TenantRecordId = Guid.Empty. BillingMath.Allocate
    /// matches payments to invoices strictly on TenantRecordId, so every payment
    /// booked here was invisible: it never appeared on the tenant's statement,
    /// never reduced their balance, never cleared the invoice — the tenant paid
    /// and still showed as owing, and would still be chased for arrears.
    /// The payment must be tied to a real tenant, so we resolve one and refuse
    /// rather than quietly create an orphan.
    /// </summary>
    /// <summary>
    /// The two rules every manually-entered payment must pass, in one place so the
    /// "Record payment" form and confirming a tenant's claim can't drift apart.
    /// Returns an error message, or null when the payment may be posted.
    /// </summary>
    private async Task<string?> PaymentGuardAsync(DateTime paidAt, string? reference, Guid? ignoreClaimId = null)
    {
        var k = paidAt.AddHours(3);   // the Kenyan month (EAT), not the UTC one
        if (await _db.AccountingPeriods.AnyAsync(x => x.Year == k.Year && x.Month == k.Month && x.Status == "Closed"))
            return $"{k:MMMM yyyy} is closed. Date the payment in an open month, or ask an Admin to reopen {k:MMMM}.";
        var r = reference?.Trim() ?? "";
        if (r.Length > 0 && !string.Equals(r, "MANUAL", StringComparison.OrdinalIgnoreCase))
        {
            var up = r.ToUpper();
            var dup = await _db.Payments.Where(x => !x.IsReversed && x.Reference.ToUpper() == up)
                .Select(x => new { x.TenantName, x.Amount, x.PaidAt }).FirstOrDefaultAsync();
            if (dup is not null)
                return $"Reference {r} is already recorded — KES {dup.Amount:N0} from {dup.TenantName} on {dup.PaidAt:dd MMM}. If that one was wrong, reverse it first.";
        }
        return null;
    }

    [HttpGet("payment-claims")]
    public async Task<object> PaymentClaims([FromQuery] string status = "Pending")
    {
        var items = await _db.PaymentClaims.Where(c => status == "All" || c.Status == status)
            .OrderBy(c => c.Status == "Pending" ? 0 : 1).ThenByDescending(c => c.CreatedAt).Take(200)
            .Select(c => new { c.Id, c.TenantRecordId, c.TenantName, c.UnitNumber, amountKes = c.Amount, c.Channel, c.Reference,
                c.PaidAt, c.Note, c.Status, c.CreatedAt, c.ReviewedBy, c.ReviewedAt, c.RejectReason })
            .ToListAsync();
        var pending = await _db.PaymentClaims.Where(c => c.Status == "Pending").ToListAsync();
        return new { items, pending = pending.Count, pendingKes = pending.Sum(c => c.Amount) };
    }

    /// <summary>Confirm a tenant's "I've paid": posts the real Payment.</summary>
    [HttpPost("payment-claims/{id:guid}/confirm")]
    public async Task<ActionResult> ConfirmClaim(Guid id)
    {
        var c = await _db.PaymentClaims.FirstOrDefaultAsync(x => x.Id == id);
        if (c is null) return NotFound(new { error = "Claim not found." });
        if (c.Status != "Pending") return Conflict(new { error = $"Already {c.Status.ToLower()}." });
        var guard = await PaymentGuardAsync(c.PaidAt, c.Reference);
        if (guard is not null) return Conflict(new { error = guard });

        var who = User.FindFirst("name")?.Value ?? "Unknown";
        var p = new Payment
        {
            TenantRecordId = c.TenantRecordId, TenantName = c.TenantName, UnitNumber = c.UnitNumber,
            Channel = c.Channel, Amount = c.Amount,
            Reference = string.IsNullOrWhiteSpace(c.Reference) ? "MANUAL" : c.Reference,
            IsMatched = true, PaidAt = c.PaidAt,
        };
        _db.Payments.Add(p);
        c.Status = "Confirmed"; c.ReviewedBy = who; c.ReviewedAt = DateTime.UtcNow; c.PaymentId = p.Id;
        Audit.Log(_db, new ClaimsActor(who), "PaymentClaim.Confirm", "PaymentClaim", c.Id,
            $"KES {c.Amount:N0} · {c.TenantName} ({c.UnitNumber}) · {c.Channel} {c.Reference}");
        await _db.SaveChangesAsync();
        return Ok(new { paymentId = p.Id, message = $"Confirmed — KES {c.Amount:N0} credited to {c.TenantName}." });
    }

    public record RejectClaim(string Reason);

    [HttpPost("payment-claims/{id:guid}/reject")]
    public async Task<ActionResult> RejectClaimAction(Guid id, RejectClaim dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Reason))
            return BadRequest(new { error = "Say why — the tenant sees this reason." });
        var c = await _db.PaymentClaims.FirstOrDefaultAsync(x => x.Id == id);
        if (c is null) return NotFound(new { error = "Claim not found." });
        if (c.Status != "Pending") return Conflict(new { error = $"Already {c.Status.ToLower()}." });
        var who = User.FindFirst("name")?.Value ?? "Unknown";
        c.Status = "Rejected"; c.ReviewedBy = who; c.ReviewedAt = DateTime.UtcNow; c.RejectReason = dto.Reason.Trim();
        Audit.Log(_db, new ClaimsActor(who), "PaymentClaim.Reject", "PaymentClaim", c.Id, $"{c.TenantName} · {c.Reference} · {c.RejectReason}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Rejected — {c.TenantName} will see your reason in their portal." });
    }

    [HttpPost("record-payment")]
    public async Task<ActionResult> RecordPayment(ManualPayment dto)
    {
        if (dto.AmountKes <= 0) return BadRequest(new { error = "Amount must be greater than zero." });

        var unitNo = dto.UnitNumber?.Trim() ?? "";
        var name = dto.TenantName?.Trim() ?? "";
        if (unitNo.Length == 0 && name.Length == 0)
            return BadRequest(new { error = "Give a unit number or a tenant name so the payment can be credited to someone." });

        Tenant? tenant = null;
        string? resolvedUnit = null;
        Guid? resolvedUnitId = null;

        // The tenant the cashier picked on the cash desk: their own active lease (the one
        // with this unit number if given). Tenant + unit number is never ambiguous.
        if (dto.TenantId is Guid tid && dto.UnitId is null)
        {
            var mine = await _db.Leases.Where(l => l.IsActive && l.LeaseTenantId == tid)
                .Include(l => l.Tenant).Include(l => l.Unit).ToListAsync();
            var lease = mine.FirstOrDefault(l => string.Equals(l.Unit!.UnitNumber, unitNo, StringComparison.OrdinalIgnoreCase))
                        ?? (mine.Count == 1 ? mine[0] : null);
            if (lease is null) return NotFound(new { error = mine.Count == 0 ? "That tenant has no active lease." : "That tenant has several units — pick the unit." });
            tenant = lease.Tenant; resolvedUnit = lease.Unit!.UnitNumber; resolvedUnitId = lease.UnitId;
        }
        // The exact unit, when the cashier picked one (after an ambiguity reply below).
        else if (dto.UnitId is Guid uid)
        {
            var lease = await _db.Leases.Where(l => l.IsActive && l.UnitId == uid)
                .Include(l => l.Tenant).Include(l => l.Unit).FirstOrDefaultAsync();
            if (lease is null) return NotFound(new { error = "No active lease on that unit." });
            tenant = lease.Tenant; resolvedUnit = lease.Unit!.UnitNumber; resolvedUnitId = uid;
        }
        // Unit number next — what a tenant writes on the slip. It is NOT unique across
        // buildings: when it fits more than one active lease, ask instead of guessing.
        else if (unitNo.Length > 0)
        {
            var leases = await _db.Leases.Where(l => l.IsActive && l.Unit!.UnitNumber.ToUpper() == unitNo.ToUpper())
                .Include(l => l.Tenant).Include(l => l.Unit).ThenInclude(u => u!.Property).ToListAsync();
            if (leases.Count > 1)
                return Conflict(new
                {
                    error = $"Unit {unitNo} exists in {leases.Count} buildings — pick the right one.",
                    code = "ambiguous_unit",
                    options = leases.Select(l => new { unitId = l.UnitId, unitNumber = l.Unit!.UnitNumber,
                        property = l.Unit.Property?.Name ?? "", tenant = l.Tenant?.FullName ?? "" }),
                });
            if (leases.Count == 1) { tenant = leases[0].Tenant; resolvedUnit = leases[0].Unit!.UnitNumber; resolvedUnitId = leases[0].UnitId; }
        }

        // Fall back to the name, but only when it identifies exactly one tenant —
        // crediting the wrong "John" is worse than asking.
        if (tenant is null && name.Length > 0)
        {
            var hits = await _db.Tenants.Where(t => t.FullName.ToUpper() == name.ToUpper()).ToListAsync();
            if (hits.Count == 0)
                hits = await _db.Tenants.Where(t => t.FullName.ToUpper().Contains(name.ToUpper())).ToListAsync();
            if (hits.Count > 1)
                return Conflict(new { error = $"\"{name}\" matches {hits.Count} tenants. Use the unit number instead." });
            tenant = hits.FirstOrDefault();
        }

        if (tenant is null)
            return NotFound(new { error = unitNo.Length > 0
                ? $"No active lease on unit {unitNo}. Check the unit number, or move the tenant in first."
                : $"No tenant matching \"{name}\"." });

        if (resolvedUnit is null)
        {
            var only = await _db.Leases.Where(l => l.LeaseTenantId == tenant.Id && l.IsActive)
                .Select(l => new { l.UnitId, l.Unit!.UnitNumber }).FirstOrDefaultAsync();
            resolvedUnit = only?.UnitNumber; resolvedUnitId = only?.UnitId;
        }

        // Cash counted at close of day belongs to the day it was received, not the
        // day it was keyed — monthly reports and period close both depend on this.
        var paidAt = dto.PaidAt ?? DateTime.UtcNow;
        if (paidAt > DateTime.UtcNow.AddDays(1))
            return BadRequest(new { error = "That payment date is in the future." });

        var channel = string.IsNullOrWhiteSpace(dto.Channel) ? PaymentChannels.Cash : dto.Channel.Trim();
        if (!PaymentChannels.All.Contains(channel))
            return BadRequest(new { error = $"Unknown channel \"{channel}\". Use one of: {string.Join(", ", PaymentChannels.All)}." });

        var guard = await PaymentGuardAsync(paidAt, dto.Reference);
        if (guard is not null) return Conflict(new { error = guard });

        var p = new Payment
        {
            TenantRecordId = tenant.Id,
            TenantName = tenant.FullName,
            UnitNumber = resolvedUnit ?? "—", UnitId = resolvedUnitId,
            Channel = channel,
            Amount = dto.AmountKes,
            Reference = string.IsNullOrWhiteSpace(dto.Reference) ? "MANUAL" : dto.Reference.Trim(),
            IsMatched = true,
            PaidAt = paidAt,
        };
        _db.Payments.Add(p);
        await _db.SaveChangesAsync();
        return Ok(new { id = p.Id, tenantId = tenant.Id, tenantName = tenant.FullName, unitNumber = p.UnitNumber,
            message = $"KES {dto.AmountKes:N0} credited to {tenant.FullName} ({p.UnitNumber}) via {channel}." });
    }

    public record EtimsRequest(Guid PaymentId, decimal AmountKes, string BuyerName, string Description);

    /// <summary>Issue an eTIMS invoice AND log it, so the accountant has a record.</summary>
    [HttpPost("etims")]
    public async Task<ActionResult> Etims(EtimsRequest dto)
    {
        if (dto.AmountKes <= 0) return BadRequest(new { error = "Amount must be greater than zero." });
        var vatCfg2 = await _db.CompanySettings.Select(c => (decimal?)c.VatRatePct).FirstOrDefaultAsync();
        var inv = await _kra.IssueInvoiceAsync(dto.AmountKes, dto.BuyerName, dto.Description, vatCfg2 / 100m);
        _db.EtimsRecords.Add(new EtimsRecord
        {
            InvoiceNumber = inv.InvoiceNumber, ControlCode = inv.ControlCode, BuyerName = dto.BuyerName,
            TotalKes = inv.TotalAmount, VatKes = inv.VatAmount, Simulated = inv.Simulated,
        });
        await _db.SaveChangesAsync();
        return Ok(new { inv.InvoiceNumber, inv.ControlCode, inv.QrData, inv.Simulated });
    }

    /// <summary>The eTIMS invoice log.</summary>
    [HttpGet("etims-log")]
    public async Task<object> EtimsLog()
    {
        var items = await _db.EtimsRecords.OrderByDescending(e => e.IssuedAt).Take(50)
            .Select(e => new { e.Id, e.InvoiceNumber, e.ControlCode, e.BuyerName, e.TotalKes, e.VatKes, e.IssuedAt, e.Simulated })
            .ToListAsync();
        return new { items };
    }

    /// <summary>C2B money that matched nothing — the human queue (blueprint §7.2).</summary>
    [HttpGet("mpesa-queue")]
    public async Task<object> MpesaQueue()
    {
        var items = await _db.MpesaTransactions
            .Where(t => t.Status == "Unmatched")
            .OrderByDescending(t => t.ReceivedAt).Take(50)
            .Select(t => new { t.Id, t.TransId, t.Amount, t.Msisdn, t.BillRefNumber, t.PayerName, t.ReceivedAt })
            .ToListAsync();
        return new { items };
    }

    public record QueueMatch(Guid TransactionId, Guid TenantRecordId);

    /// <summary>Resolve a queued transaction to a tenant — creates the matched payment.</summary>
    [HttpPost("mpesa-queue/match")]
    public async Task<ActionResult> MatchQueued(QueueMatch req)
    {
        var tx = await _db.MpesaTransactions.FirstOrDefaultAsync(t => t.Id == req.TransactionId);
        if (tx is null) return NotFound(new { error = "Transaction not found." });
        if (tx.Status != "Unmatched") return Conflict(new { error = "Already resolved." });

        var tenant = await _db.Tenants.Include(t => t.Leases).ThenInclude(l => l.Unit)
            .FirstOrDefaultAsync(t => t.Id == req.TenantRecordId);
        if (tenant is null) return NotFound(new { error = "Tenant not found." });
        var unitNo = tenant.Leases.Where(l => l.IsActive).Select(l => l.Unit!.UnitNumber).FirstOrDefault() ?? "—";

        var payment = new Payment
        {
            TenantRecordId = tenant.Id, TenantName = tenant.FullName, UnitNumber = unitNo,
            Amount = tx.Amount, Channel = "M-Pesa Paybill", Reference = tx.TransId,
            PaidAt = DateTime.UtcNow, IsMatched = true,
        };
        _db.Payments.Add(payment);
        tx.Status = "ManuallyMatched";
        tx.PaymentId = payment.Id;
        tx.MatchNote = $"Manually matched to {tenant.FullName}";
        await _db.SaveChangesAsync();
        return Ok(new { message = $"KES {tx.Amount:N0} matched to {tenant.FullName} · {unitNo}." });
    }
}

/// <summary>
/// The landlord (Owner) portal — scoped entirely to the logged-in owner's own
/// record via the "record_id" claim. Delivers the P0 owner-portal spec:
/// statements, payouts, occupancy. Built for diaspora owners too: figures are
/// shown in KES with an indicative home-currency conversion.
/// </summary>
[ApiController]
[Route("api/owner-portal")]
[Tags("Owner portal")]
[Authorize(Roles = Rbac.OwnerOnly)]
public class OwnerPortalController : ControllerBase
{
    private readonly AppDbContext _db;
    public OwnerPortalController(AppDbContext db) => _db = db;

    // Indicative FX for diaspora display only — a real build would pull a rate feed.
    private static readonly Dictionary<string, decimal> IndicativeKesPer = new()
    { ["GBP"] = 165m, ["USD"] = 129m, ["EUR"] = 140m };

    private Guid? RecordId =>
        Guid.TryParse(User.FindFirst("record_id")?.Value, out var id) ? id : null;

    [HttpGet("me")]
    public async Task<ActionResult> Me()
    {
        var oid = RecordId;
        if (oid is null) return BadRequest(new { error = "This login isn't linked to an owner record." });

        var owner = await _db.Owners.FirstOrDefaultAsync(o => o.Id == oid);
        if (owner is null) return NotFound(new { error = "Owner record not found." });

        var units = await _db.Units.Where(u => u.OwnerId == oid)
            .Select(u => new
            {
                u.Id, unitNumber = u.UnitNumber, property = u.Property!.Name,
                // Current/asking rent (for vacant units and full-potential rent roll).
                unitRentKes = u.RentAmount,
                // Lease rent, if occupied — what the tenant is actually billed.
                leaseRentKes = u.Leases.Where(l => l.IsActive).Select(l => (decimal?)l.RentAmount).FirstOrDefault(),
                serviceChargeKes = u.ServiceCharge,
                occupied = u.Leases.Any(l => l.IsActive),
                tenantName = u.Leases.Where(l => l.IsActive).Select(l => l.Tenant!.FullName).FirstOrDefault(),
            }).ToListAsync();

        // Per-unit display rent: the lease rent while occupied, else the unit's
        // current rent — so an owner sees the same figure the property hub shows
        // and what the tenant is actually invoiced.
        var unitsView = units.Select(u => new
        {
            u.Id, u.unitNumber, u.property,
            rentKes = u.occupied ? (u.leaseRentKes ?? u.unitRentKes) : u.unitRentKes,
            u.serviceChargeKes, u.occupied, u.tenantName,
        }).ToList();

        var unitIds = units.Select(u => u.Id).ToList();
        var now = DateTime.UtcNow;
        var monthStart = Eat.MonthStartUtc;

        // Statement: payments on this owner's EXACT units (unit numbers repeat across
        // buildings — matching them listed other owners' tenants here).
        var statement = await _db.Payments
            .Where(p => p.UnitId != null && unitIds.Contains(p.UnitId.Value))
            .OrderByDescending(p => p.PaidAt).Take(24)
            .Select(p => new { p.Id, p.UnitNumber, p.TenantName, p.Channel, p.Amount, p.Reference, p.PaidAt, p.IsReversed })
            .ToListAsync();

        // Same helper as the staff owner page and the saved payout: cash received this
        // month, split by what it paid. Water/VAT/custom charges are pass-through; the
        // service charge collected is the company's fee (Architecture §3).
        var c = await BillingMath.CollectedAsync(_db, unitIds, monthStart, now.AddMinutes(1));
        var grossMonth = c.Gross;
        var waterCollectedMonth = c.PassThrough;
        var fee = c.ServiceCharge;
        var ownerGross = c.OwnerShare;
        var netPayout = ownerGross - fee;

        var occupied = units.Count(u => u.occupied);
        var vacancyLossKes = units.Where(u => !u.occupied).Sum(u => u.unitRentKes);
        var rentRollKes = units.Sum(u => u.unitRentKes);

        var fx = IndicativeKesPer.GetValueOrDefault(owner.HomeCurrency, 0);

        return Ok(new
        {
            name = owner.FullName,
            homeCurrency = owner.HomeCurrency,
            indicativeKesPerHome = fx,
            month = now.ToString("MMMM yyyy"),
            units = unitsView,
            occupancy = new { occupied, total = units.Count },
            rentRollKes,
            vacancyLossKes,
            grossCollectedKes = grossMonth,
            waterPassThroughKes = waterCollectedMonth,
            ownerGrossKes = ownerGross,
            managementFeeKes = fee,
            netPayoutKes = netPayout,
            netPayoutHome = fx > 0 ? Math.Round(netPayout / fx, 2) : (decimal?)null,
            statement,
        });
    }

    /// <summary>Repairs on this owner's units — what's open, and recently completed
    /// with their cost. Closed work orders become expenses that reduce the payout,
    /// so this is the "why is my payout lower this month" explanation.</summary>
    [HttpGet("maintenance")]
    public async Task<ActionResult> Maintenance()
    {
        var oid = RecordId;
        if (oid is null) return BadRequest(new { error = "This login isn't linked to an owner record." });

        var ownUnitIds = await _db.Units.Where(u => u.OwnerId == oid).Select(u => u.Id).ToListAsync();
        if (ownUnitIds.Count == 0) return Ok(new { open = Array.Empty<object>(), recent = Array.Empty<object>() });

        var all = await _db.MaintenanceRequests
            .Where(m => m.UnitId != null && ownUnitIds.Contains(m.UnitId.Value))
            .OrderByDescending(m => m.CreatedAt).ToListAsync();

        // Costs come from the expense raised on closure (if any).
        var expenseIds = all.Where(m => m.ExpenseId != null).Select(m => m.ExpenseId!.Value).ToList();
        var expenseCost = await _db.Expenses.Where(e => expenseIds.Contains(e.Id))
            .ToDictionaryAsync(e => e.Id, e => e.Amount);

        // Open = anything not yet closed/cancelled. Owners don't need staff internals,
        // so we expose status and a plain description, never the InternalNote.
        var open = all.Where(m => m.Status != "Closed" && m.Status != "Cancelled")
            .Select(m => new { m.UnitNumber, m.Title, m.Category, m.Status, m.Priority, m.CreatedAt })
            .ToList();

        var recent = all.Where(m => m.Status == "Closed")
            .Take(8)
            .Select(m => new
            {
                m.UnitNumber, m.Title, m.Category,
                completedAt = m.ResolvedAt ?? m.ClosedAt ?? m.CreatedAt,
                costKes = m.ExpenseId is Guid eid ? expenseCost.GetValueOrDefault(eid) : 0,
                m.ResolutionNote,
            })
            .ToList();

        return Ok(new { open, recent });
    }
}

/// <summary>Staff maintenance worklist — triage tenant reports, assign vendors, close jobs.</summary>
[ApiController]
[Route("api/maintenance")]
[Tags("Maintenance")]
[Authorize(Roles = Rbac.Staff)]
public class MaintenanceController : ControllerBase
{
    private readonly AppDbContext _db;
    public MaintenanceController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List()
    {
        var q = _db.MaintenanceRequests.AsQueryable();
        var scope = User.ScopedPropertyIds();
        if (scope is not null)
        {
            var unitIds = await _db.Units.Where(u => scope.Contains(u.PropertyId)).Select(u => u.Id).ToListAsync();
            q = q.Where(m => m.UnitId != null && unitIds.Contains(m.UnitId.Value));
        }
        var items = await q
            .OrderBy(m => m.Status == "Done").ThenByDescending(m => m.CreatedAt).Take(50)
            .Select(m => new { m.Id, m.TenantName, m.UnitNumber, m.Category, m.Title, m.Description, m.Status, m.VendorName, m.CreatedAt })
            .ToListAsync();
        return new { items, open = items.Count(i => i.Status != "Done") };
    }

    public record AssignRequest(string VendorName);

    [HttpPost("{id:guid}/assign")]
    public async Task<ActionResult> Assign(Guid id, AssignRequest req)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "maintenance", id)) return NotFound(new { error = "Not found." });
        var m = await _db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Request not found." });
        if (string.IsNullOrWhiteSpace(req.VendorName)) return BadRequest(new { error = "Pick a vendor." });
        m.VendorName = req.VendorName.Trim();
        m.Status = "InProgress";
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{m.VendorName} assigned — job in progress." });
    }

    [HttpPost("{id:guid}/done")]
    public async Task<ActionResult> Done(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "maintenance", id)) return NotFound(new { error = "Not found." });
        var m = await _db.MaintenanceRequests.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Request not found." });
        m.Status = "Done";
        if (!string.IsNullOrEmpty(m.VendorName))
        {
            var v = await _db.Vendors.FirstOrDefaultAsync(x => x.Name == m.VendorName);
            if (v is not null) v.JobsCompleted++;
        }
        await _db.SaveChangesAsync();
        return Ok(new { message = "Job closed." });
    }
}

/// <summary>Staff noticeboard — post announcements every resident sees in their portal.</summary>
[ApiController]
[Route("api/notices")]
[Tags("Notices")]
[Authorize(Roles = Rbac.Staff)]
public class NoticesController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Messaging _msg;

    public NoticesController(AppDbContext db, Messaging msg)
    {
        _db = db; _msg = msg;
    }

    [HttpGet]
    public async Task<object> List()
    {
        var scope = User.ScopedPropertyIds()?.Select(p => p.ToString()).ToList();
        var notices = await _db.Notices.OrderByDescending(n => n.CreatedAt).Take(100)
            .Select(n => new { n.Id, n.Title, n.Body, n.PostedBy, n.CreatedAt, n.PropertyIds })
            .ToListAsync();
        var items = notices.Where(n => scope == null || n.PropertyIds == null || n.PropertyIds.Split(',').Any(scope.Contains)).Take(20)
            .Select(n => new { n.Id, n.Title, n.Body, n.PostedBy, n.CreatedAt });
        return new { items };
    }

    public record NoticeUpsert(string Title, string Body);

    [HttpPost]
    public async Task<ActionResult> Create(NoticeUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Title)) return BadRequest(new { error = "A notice needs a title." });
        var postedBy = User.FindFirst("name")?.Value ?? "Management";
        // A Manager's notice goes only to their own buildings. It used to be texted to
        // every resident of the company.
        var scope = User.ScopedPropertyIds();
        if (scope is { Count: 0 }) return BadRequest(new { error = "You have no buildings assigned, so there's nobody to send a notice to." });
        var n = new Notice { Title = dto.Title.Trim(), Body = dto.Body?.Trim() ?? "", PostedBy = postedBy,
            PropertyIds = scope is null ? null : string.Join(",", scope) };
        _db.Notices.Add(n);
        // Broadcast to every resident with an active lease in scope — real SMS when configured.
        var residentPhones = await _db.Tenants
            .Where(t => t.Leases.Any(l => l.IsActive && (scope == null || scope.Contains(l.Unit!.PropertyId))))
            .Select(t => t.Phone).ToListAsync();
        // A broadcast is real money: one SMS per resident, every time. Queued, and sent
        // by the outbox worker, so the request returns at once however many residents.
        foreach (var ph in residentPhones)
            _msg.QueueSms(ph, $"{n.Title} — {n.Body}", "Notice", "Notice broadcast", "Notice", n.Id);
        await _db.SaveChangesAsync();
        return Ok(new { id = n.Id, message = "Notice posted — residents see it in their portal." });
    }

    [HttpDelete("{id:guid}")]
    public async Task<ActionResult> Delete(Guid id)
    {
        var n = await _db.Notices.FirstOrDefaultAsync(x => x.Id == id);
        if (n is null) return NotFound(new { error = "Notice not found." });
        // A Manager may remove only notices for their own buildings, never a company-wide one.
        var scope = User.ScopedPropertyIds()?.Select(p => p.ToString()).ToHashSet();
        if (scope is not null && (n.PropertyIds is null || !n.PropertyIds.Split(',').All(scope.Contains)))
            return NotFound(new { error = "Notice not found." });
        _db.Notices.Remove(n);
        await _db.SaveChangesAsync();
        return Ok(new { message = "Notice removed." });
    }
}
