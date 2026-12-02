using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Dtos;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>Full CRUD for Tenants (renters).</summary>
[Authorize(Roles = Rbac.StaffAndDirector)]
[ApiController]
[Route("api/tenants")]
[Tags("Tenants")]
public class TenantsController : ControllerBase
{
    private readonly AppDbContext _db;
    public TenantsController(AppDbContext db) => _db = db;

    // BalanceKes is computed by the SAME allocator the statement uses
    // (billed − allocated payments, manager-scoped the same way), so the number
    // on the list can never disagree with the number on the tenant's statement.
    public record TenantDto(Guid Id, string FullName, string Phone, string? Email, int? ScorePct, string? UnitNumber, Guid? LeaseId, int KycVerified, int KycTotal, decimal BalanceKes);
    public record TenantUpsert(string FullName, string Phone, string? Email, string? NationalId);

    /// <summary>
    /// Search, filter and page on the SERVER. The list used to fetch page 1 (25
    /// rows) and page those 25 in the browser, so tenant #26 onwards was simply
    /// invisible. filter: owing | kyc (incomplete) | nolease. pageSize up to 500
    /// so pickers (move-in, record payment) can load a whole portfolio at once.
    /// </summary>
    [HttpGet]
    public async Task<PagedResult<TenantDto>> List([FromQuery] ListQuery q, [FromQuery] string? filter = null)
    {
        var query = _db.Tenants.Where(t => !t.IsArchived);
        var scope = User.ScopedPropertyIds();          // blueprint: tenants belong to properties via lease
        if (scope is not null)
            query = query.Where(t => t.Leases.Any(l => l.IsActive && scope.Contains(l.Unit!.PropertyId)));
        if (!string.IsNullOrWhiteSpace(q.Search))
        {
            var s = q.Search.Trim();
            query = query.Where(t => t.FullName.Contains(s) || t.Phone.Contains(s)
                || t.Leases.Any(l => l.IsActive && l.Unit!.UnitNumber.Contains(s)));
        }
        if (filter == "nolease") query = query.Where(t => !t.Leases.Any(l => l.IsActive));

        var rows = await query.OrderBy(t => t.FullName)
            .Select(t => new { t.Id, t.FullName, t.Phone, t.Email, t.PaymentScore,
                UnitNumber = t.Leases.Where(l => l.IsActive).Select(l => l.Unit!.UnitNumber).FirstOrDefault(),
                LeaseId = t.Leases.Where(l => l.IsActive).Select(l => (Guid?)l.Id).FirstOrDefault() }).ToListAsync();

        var ids = rows.Select(r => r.Id).ToHashSet();
        var kyc = (await _db.KycDocuments.Where(k => ids.Contains(k.TenantRecordId)).ToListAsync())
            .GroupBy(k => k.TenantRecordId)
            .ToDictionary(g => g.Key, g => (v: g.Count(k => k.Status == "Verified"), t: g.Count()));
        var balances = await BalancesAsync(ids, scope);

        IEnumerable<TenantDto> shaped = rows.Select(t => new TenantDto(t.Id, t.FullName, t.Phone, t.Email, t.PaymentScore,
            t.UnitNumber, t.LeaseId, kyc.GetValueOrDefault(t.Id).v, kyc.GetValueOrDefault(t.Id).t,
            balances.GetValueOrDefault(t.Id)));
        if (filter == "owing") shaped = shaped.Where(x => x.BalanceKes > 0).OrderByDescending(x => x.BalanceKes);
        if (filter == "kyc") shaped = shaped.Where(x => x.KycTotal == 0 || x.KycVerified < x.KycTotal);

        var list = shaped.ToList();
        var take = Math.Clamp(q.PageSize, 1, 500);
        var skip = Math.Max(0, (q.Page - 1) * take);
        return new PagedResult<TenantDto>(list.Skip(skip).Take(take).ToList(), list.Count, q.Page, take);
    }

    private async Task<Dictionary<Guid, decimal>> BalancesAsync(HashSet<Guid> ids, List<Guid>? scope)
    {
        var invoices = await _db.Invoices.Include(i => i.Lines).Where(i => ids.Contains(i.TenantRecordId)).ToListAsync();
        var payments = await _db.Payments.Where(p => !p.IsReversed && ids.Contains(p.TenantRecordId)).ToListAsync();
        var alloc = BillingMath.Allocate(invoices, payments, await BillingMath.CreditsAsync(_db));
        var owed = invoices
            .Where(i => ids.Contains(i.TenantRecordId) && (scope == null || scope.Contains(i.PropertyId)))
            .GroupBy(i => i.TenantRecordId)
            .ToDictionary(g => g.Key, g => g.Sum(i => BillingMath.Owed(i, alloc)));
        // Overpayments / advance rent: cash received that no invoice could absorb.
        // Previously dropped on the floor, so "In credit" could never appear.
        foreach (var id in ids)
        {
            var received = payments.Where(p => p.TenantRecordId == id).Sum(p => p.Amount);
            var applied = invoices.Where(i => i.TenantRecordId == id).Sum(i => alloc[i.Id].PaidTotal);
            var unapplied = received - applied;
            if (unapplied > 0) owed[id] = owed.GetValueOrDefault(id) - unapplied;
        }
        return owed;
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<TenantDto>> Get(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "tenant", id)) return NotFound(new { error = "Not found." });
        var t = await _db.Tenants.Where(x => x.Id == id)
            .Select(x => new TenantDto(x.Id, x.FullName, x.Phone, x.Email, x.PaymentScore,
                x.Leases.Where(l => l.IsActive).Select(l => l.Unit!.UnitNumber).FirstOrDefault(),
                x.Leases.Where(l => l.IsActive).Select(l => (Guid?)l.Id).FirstOrDefault(), 0, 0, 0m)).FirstOrDefaultAsync();
        return t is null ? NotFound(new { error = "Tenant not found." }) : t;
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPost]
    public async Task<ActionResult> Create(TenantUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.FullName) || string.IsNullOrWhiteSpace(dto.Phone))
            return BadRequest(new { error = "Name and phone are required." });
        var t = new Tenant { FullName = dto.FullName.Trim(), Phone = dto.Phone.Trim(), Email = dto.Email?.Trim(), NationalId = dto.NationalId?.Trim() };
        _db.Tenants.Add(t);
        await _db.SaveChangesAsync();
        return Ok(new { id = t.Id, message = "Tenant created." });
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPut("{id:guid}")]
    public async Task<ActionResult> Update(Guid id, TenantUpsert dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "tenant", id)) return NotFound(new { error = "Not found." });
        var t = await _db.Tenants.FirstOrDefaultAsync(x => x.Id == id);
        if (t is null) return NotFound(new { error = "Tenant not found." });
        t.FullName = dto.FullName.Trim(); t.Phone = dto.Phone.Trim(); t.Email = dto.Email?.Trim(); t.NationalId = dto.NationalId?.Trim();
        await _db.SaveChangesAsync();
        return Ok(new { message = "Tenant updated." });
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpDelete("{id:guid}")]
    public async Task<ActionResult<DeleteResult>> Delete(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "tenant", id)) return NotFound(new { error = "Not found." });
        var t = await _db.Tenants.Include(x => x.Leases).FirstOrDefaultAsync(x => x.Id == id);
        if (t is null) return NotFound(new { error = "Tenant not found." });
        if (t.Leases.Any(l => l.IsActive))
            return Conflict(new DeleteResult(false, "This tenant has an active lease."));
        if (await _db.Payments.AnyAsync(p => p.TenantRecordId == id))
        {
            t.IsArchived = true;
            await _db.SaveChangesAsync();
            return new DeleteResult(true, "Tenant had payment history, so was archived to keep records intact.");
        }
        _db.Tenants.Remove(t);
        await _db.SaveChangesAsync();
        return new DeleteResult(true, null);
    }
}

/// <summary>
/// Owners (landlords, incl. diaspora). Read is open to Directors as well as
/// operating staff — a Director oversees owner payouts, so they need to see the
/// owners underneath them. Writes stay with operating staff: the class grants
/// read, each mutating action re-authorizes narrower (attributes combine as AND).
/// </summary>
[Authorize(Roles = Rbac.StaffAndDirector)]
[ApiController]
[Route("api/owners")]
[Tags("Owners")]
public class OwnersController : ControllerBase
{
    private readonly AppDbContext _db;
    public OwnersController(AppDbContext db) => _db = db;

    public record OwnerDto(Guid Id, string FullName, string Phone, string? Email, string HomeCurrency, int Units);
    public record OwnerUpsert(string FullName, string? Phone, string? Email, string? KraPin, string? HomeCurrency);

    [HttpGet]
    public async Task<PagedResult<OwnerDto>> List([FromQuery] ListQuery q)
    {
        var query = _db.Owners.AsQueryable();
        // Property scope: a Manager only sees landlords who own at least one unit
        // in their properties. Without this a scoped manager sees every owner in
        // the company, including landlords with nothing in their buildings.
        var scope = User.ScopedPropertyIds();
        if (scope is not null)
            query = query.Where(o => o.Units.Any(u => scope.Contains(u.PropertyId)));
        if (!string.IsNullOrWhiteSpace(q.Search)) query = query.Where(o => o.FullName.Contains(q.Search));
        var total = await query.CountAsync();
        var items = await query.OrderBy(o => o.FullName).Skip(q.Skip).Take(q.Take)
            // Unit count respects scope too — a scoped manager shouldn't be told
            // an owner has 12 units when only 3 are in their buildings.
            .Select(o => new OwnerDto(o.Id, o.FullName, o.Phone, o.Email, o.HomeCurrency,
                scope == null ? o.Units.Count : o.Units.Count(u => scope.Contains(u.PropertyId)))).ToListAsync();
        return new PagedResult<OwnerDto>(items, total, q.Page, q.Take);
    }

    // ── The owner side of the spine: every unit this landlord owns, grouped by
    //    property, plus what their portfolio is producing and their payout
    //    history. Mirror of the property hub, from the owner's perspective. ──
    public record OwnerUnitLine(Guid Id, string PropertyName, string UnitNumber, int Bedrooms,
        decimal RentKes, bool Occupied, string? TenantName, Guid? TenantId);
    public record OwnerPayoutLine(string Period, decimal GrossKes, decimal FeeKes, decimal NetKes, string Status);
    public record OwnerDetail(Guid Id, string FullName, string Phone, string? Email, string? KraPin, string HomeCurrency,
        int UnitCount, int Occupied, int Vacant, double OccupancyPct,
        decimal PotentialRentKes, decimal ContractedRentKes, decimal CollectedThisMonthKes,
        List<OwnerUnitLine> Units, List<OwnerPayoutLine> Payouts);

    [HttpGet("{id:guid}/detail")]
    public async Task<ActionResult<OwnerDetail>> Detail(Guid id)
    {
        var owner = await _db.Owners.FirstOrDefaultAsync(o => o.Id == id);
        if (owner is null) return NotFound(new { error = "Owner not found." });

        // Property scope: a Manager sees only this owner's units inside their own
        // buildings. Every figure below (occupancy, rent, collections) is then
        // derived from that subset, so a scoped manager never sees an owner's
        // portfolio in properties they don't manage.
        var scope = User.ScopedPropertyIds();
        var unitsQ = _db.Units.Where(u => u.OwnerId == id);
        if (scope is not null) unitsQ = unitsQ.Where(u => scope.Contains(u.PropertyId));
        var units = await unitsQ.ToListAsync();
        // An owner with nothing in this manager's properties simply isn't theirs to see.
        if (scope is not null && units.Count == 0) return NotFound(new { error = "Owner not found." });

        var unitIds = units.Select(u => u.Id).ToList();
        var propNames = await _db.Properties.ToDictionaryAsync(pr => pr.Id, pr => pr.Name);
        var leases = await _db.Leases.Where(l => l.IsActive && unitIds.Contains(l.UnitId))
            .Include(l => l.Tenant).ToListAsync();
        var leaseByUnit = leases.GroupBy(l => l.UnitId).ToDictionary(g => g.Key, g => g.First());

        var unitLines = units
            .OrderBy(u => propNames.GetValueOrDefault(u.PropertyId)).ThenBy(u => u.UnitNumber)
            .Select(u =>
            {
                var lease = leaseByUnit.GetValueOrDefault(u.Id);
                // Use the LEASE rent when occupied (that's what's actually billed);
                // fall back to the unit's list rent only when vacant. This matches
                // the property hub so the same unit shows the same rent everywhere.
                var rent = lease?.RentAmount ?? u.RentAmount;
                return new OwnerUnitLine(u.Id, propNames.GetValueOrDefault(u.PropertyId) ?? "—",
                    u.UnitNumber, u.Bedrooms, rent,
                    lease is not null, lease?.Tenant?.FullName, lease?.LeaseTenantId);
            }).ToList();

        // Collections this month on this owner's units. Water is a pass-through
        // (collected for the utility, not the owner's money), so we EXCLUDE it —
        // exactly as the owner's own portal does, so both views show the same
        // figure. (Demo model keys payments by unit number; a full build keys them
        // to leases directly.)
        var unitNos = units.Select(u => u.UnitNumber).ToList();
        var monthStart = Eat.MonthStartUtc;
        var grossCollected = await _db.Payments
            .Where(pm => !pm.IsReversed && unitNos.Contains(pm.UnitNumber) && pm.PaidAt >= monthStart)
            .SumAsync(pm => (decimal?)pm.Amount) ?? 0;
        // Isolate water via the same allocator the ledger + owner portal use.
        var ownerInvoices = await _db.Invoices.Include(i => i.Lines)
            .Where(i => unitNos.Contains(i.UnitNumber)).ToListAsync();
        var allNonReversed = await _db.Payments.Where(pm => !pm.IsReversed).ToListAsync();
        var ownerAlloc = BillingMath.Allocate(ownerInvoices, allNonReversed, await BillingMath.CreditsAsync(_db));
        var waterCollected = ownerInvoices
            .Where(i => i.IssuedAt >= monthStart)
            .Sum(i => ownerAlloc[i.Id].PaidByType.GetValueOrDefault(ChargeTypes.Water));
        var collected = grossCollected - waterCollected;

        // Payout history is whole-portfolio (OwnerPayout carries no property), and
        // the dedicated payouts endpoint is Finance-oversight only — Managers are
        // deliberately excluded there. So a property-scoped manager gets no payout
        // history here either, rather than a back door to figures spanning
        // properties they don't manage.
        var payouts = scope is not null
            ? new List<OwnerPayoutLine>()
            : await _db.OwnerPayouts.Where(x => x.OwnerId == id)
                .OrderByDescending(x => x.Period).Take(12)
                .Select(x => new OwnerPayoutLine(x.Period, x.GrossKes, x.FeeKes, x.NetKes, x.Status))
                .ToListAsync();

        var occupied = unitLines.Count(u => u.Occupied);
        return new OwnerDetail(
            owner.Id, owner.FullName, owner.Phone, owner.Email, owner.KraPin, owner.HomeCurrency,
            units.Count, occupied, units.Count - occupied,
            units.Count == 0 ? 0 : Math.Round((double)occupied / units.Count * 100, 1),
            units.Sum(u => u.RentAmount),
            unitLines.Where(u => u.Occupied).Sum(u => u.RentKes),
            collected, unitLines, payouts);
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPost]
    public async Task<ActionResult> Create(OwnerUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.FullName)) return BadRequest(new { error = "Name required." });
        var o = new Owner { FullName = dto.FullName.Trim(), Phone = dto.Phone?.Trim() ?? "", Email = dto.Email?.Trim(),
            KraPin = dto.KraPin?.Trim(), HomeCurrency = string.IsNullOrWhiteSpace(dto.HomeCurrency) ? "KES" : dto.HomeCurrency.ToUpper() };
        _db.Owners.Add(o);
        await _db.SaveChangesAsync();
        return Ok(new { id = o.Id, message = "Owner created." });
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPut("{id:guid}")]
    public async Task<ActionResult> Update(Guid id, OwnerUpsert dto)
    {
        var o = await _db.Owners.FirstOrDefaultAsync(x => x.Id == id);
        if (o is null) return NotFound(new { error = "Owner not found." });
        o.FullName = dto.FullName.Trim(); o.Phone = dto.Phone?.Trim() ?? ""; o.Email = dto.Email?.Trim();
        o.KraPin = dto.KraPin?.Trim(); o.HomeCurrency = string.IsNullOrWhiteSpace(dto.HomeCurrency) ? "KES" : dto.HomeCurrency.ToUpper();
        await _db.SaveChangesAsync();
        return Ok(new { message = "Owner updated." });
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpDelete("{id:guid}")]
    public async Task<ActionResult<DeleteResult>> Delete(Guid id)
    {
        var o = await _db.Owners.Include(x => x.Units).FirstOrDefaultAsync(x => x.Id == id);
        if (o is null) return NotFound(new { error = "Owner not found." });
        if (o.Units.Count > 0) return Conflict(new DeleteResult(false, $"This owner has {o.Units.Count} unit(s) assigned."));
        _db.Owners.Remove(o);
        await _db.SaveChangesAsync();
        return new DeleteResult(true, null);
    }
}

/// <summary>Full CRUD for Vendors (fundis).</summary>
[Authorize(Roles = Rbac.Staff)]
[ApiController]
[Route("api/vendors")]
[Tags("Vendors")]
public class VendorsController : ControllerBase
{
    private readonly AppDbContext _db;
    public VendorsController(AppDbContext db) => _db = db;

    public record VendorDto(Guid Id, string Name, string Phone, string Trades, int JobsCompleted);
    public record VendorUpsert(string Name, string Phone, string? Trades);

    [HttpGet]
    public async Task<PagedResult<VendorDto>> List([FromQuery] ListQuery q)
    {
        var query = _db.Vendors.Where(v => v.IsActive);
        if (!string.IsNullOrWhiteSpace(q.Search)) query = query.Where(v => v.Name.Contains(q.Search));
        var total = await query.CountAsync();
        var items = await query.OrderBy(v => v.Name).Skip(q.Skip).Take(q.Take)
            .Select(v => new VendorDto(v.Id, v.Name, v.Phone, v.Trades, v.JobsCompleted)).ToListAsync();
        return new PagedResult<VendorDto>(items, total, q.Page, q.Take);
    }

    [HttpPost]
    public async Task<ActionResult> Create(VendorUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Name)) return BadRequest(new { error = "Name required." });
        var v = new Vendor { Name = dto.Name.Trim(), Phone = dto.Phone.Trim(), Trades = dto.Trades?.Trim() ?? "" };
        _db.Vendors.Add(v);
        await _db.SaveChangesAsync();
        return Ok(new { id = v.Id, message = "Vendor created." });
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult> Update(Guid id, VendorUpsert dto)
    {
        var v = await _db.Vendors.FirstOrDefaultAsync(x => x.Id == id);
        if (v is null) return NotFound(new { error = "Vendor not found." });
        v.Name = dto.Name.Trim(); v.Phone = dto.Phone.Trim(); v.Trades = dto.Trades?.Trim() ?? "";
        await _db.SaveChangesAsync();
        return Ok(new { message = "Vendor updated." });
    }

    [HttpDelete("{id:guid}")]
    public async Task<ActionResult<DeleteResult>> Delete(Guid id)
    {
        var v = await _db.Vendors.FirstOrDefaultAsync(x => x.Id == id);
        if (v is null) return NotFound(new { error = "Vendor not found." });
        if (v.JobsCompleted > 0)
        {
            v.IsActive = false;
            await _db.SaveChangesAsync();
            return new DeleteResult(true, "Vendor had job history, so was deactivated rather than deleted.");
        }
        _db.Vendors.Remove(v);
        await _db.SaveChangesAsync();
        return new DeleteResult(true, null);
    }
}

/// <summary>Full CRUD for Expenses.</summary>
[Authorize(Roles = Rbac.Staff)]
[ApiController]
[Route("api/expenses")]
[Tags("Expenses")]
public class ExpensesController : ControllerBase
{
    private readonly AppDbContext _db;
    public ExpensesController(AppDbContext db) => _db = db;

    public record ExpenseDto(Guid Id, string Description, string Category, decimal Amount, DateTime IncurredAt, string Status, Guid? PropertyId, string? PropertyName);
    public record ExpenseUpsert(string Description, string? Category, decimal AmountKes, Guid? PropertyId, DateTime? IncurredAt = null);

    private Task<bool> IsClosedAsync(DateTime d) =>
        _db.AccountingPeriods.AnyAsync(x => x.Year == d.Year && x.Month == d.Month && x.Status == "Closed");

    [HttpGet]
    public async Task<PagedResult<ExpenseDto>> List([FromQuery] ListQuery q)
    {
        var query = _db.Expenses.AsQueryable();
        // Property scope: expenses carry a PropertyId, so a Manager sees only the
        // spend on their own buildings. Company-level expenses (no property) are
        // finance's domain and stay out of a scoped manager's list.
        var scope = User.ScopedPropertyIds();
        if (scope is not null)
            query = query.Where(e => e.PropertyId != null && scope.Contains(e.PropertyId.Value));
        if (!string.IsNullOrWhiteSpace(q.Search)) query = query.Where(e => e.Description.Contains(q.Search));
        var total = await query.CountAsync();
        var items = await query.OrderByDescending(e => e.IncurredAt).Skip(q.Skip).Take(q.Take)
            .Select(e => new ExpenseDto(e.Id, e.Description, e.Category, e.Amount, e.IncurredAt, e.Status, e.PropertyId,
                _db.Properties.Where(p => p.Id == e.PropertyId).Select(p => p.Name).FirstOrDefault())).ToListAsync();
        return new PagedResult<ExpenseDto>(items, total, q.Page, q.Take);
    }

    [HttpPost]
    public async Task<ActionResult> Create(ExpenseUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Description)) return BadRequest(new { error = "Say what the expense was for." });
        if (dto.AmountKes <= 0) return BadRequest(new { error = "Amount must be > 0." });
        var when = dto.IncurredAt ?? DateTime.UtcNow;
        if (when > DateTime.UtcNow.AddDays(1)) return BadRequest(new { error = "That date is in the future." });
        if (await IsClosedAsync(when)) return Conflict(new { error = $"{when:MMMM yyyy} is closed. Date it in an open month." });
        // A scoped manager can only spend against their own buildings.
        var scope = User.ScopedPropertyIds();
        if (scope is not null && (dto.PropertyId is null || !scope.Contains(dto.PropertyId.Value)))
            return BadRequest(new { error = "Choose one of your properties for this expense." });
        if (dto.PropertyId is not null && !await _db.Properties.AnyAsync(p => p.Id == dto.PropertyId))
            return NotFound(new { error = "Property not found." });
        var e = new Expense { Description = dto.Description.Trim(), Category = dto.Category?.Trim() ?? "General",
            Amount = dto.AmountKes, PropertyId = dto.PropertyId, IncurredAt = when, Status = "Draft" };
        _db.Expenses.Add(e);
        await _db.SaveChangesAsync();
        return Ok(new { id = e.Id, message = "Expense saved as a draft — post it to put it on the books." });
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult> Update(Guid id, ExpenseUpsert dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "expense", id)) return NotFound(new { error = "Not found." });
        var e = await _db.Expenses.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "Expense not found." });
        if (e.Status != "Draft") return Conflict(new { error = "Posted expense can't be edited. Reverse it instead." });
        if (dto.AmountKes <= 0) return BadRequest(new { error = "Amount must be > 0." });
        e.Description = dto.Description.Trim(); e.Category = dto.Category?.Trim() ?? "General"; e.Amount = dto.AmountKes;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Expense updated." });
    }

    /// <summary>
    /// Post drafts to the books. Drafts used to have no way out — nothing ever
    /// posted them, so manually entered costs never reached the ledger, the P&amp;L
    /// or the owner statements. Finance only: posting is the accounting decision.
    /// </summary>
    public record PostExpenses(List<Guid> Ids);

    [HttpPost("post")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Post(PostExpenses dto)
    {
        if (dto.Ids is null || dto.Ids.Count == 0) return BadRequest(new { error = "Choose expenses to post." });
        var items = await _db.Expenses.Where(x => dto.Ids.Contains(x.Id) && x.Status == "Draft").ToListAsync();
        if (items.Count == 0) return Conflict(new { error = "Those are already posted." });
        var closed = new List<string>();
        foreach (var x in items)
        {
            if (await IsClosedAsync(x.IncurredAt)) { closed.Add(x.Description); continue; }
            x.Status = "Posted";
            Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"), "Expense.Post", "Expense", x.Id, $"{x.Description} · KES {x.Amount:N0}");
        }
        await _db.SaveChangesAsync();
        var posted = items.Count - closed.Count;
        var msg = $"Posted {posted} expense{(posted == 1 ? "" : "s")} · KES {items.Where(x => x.Status == "Posted").Sum(x => x.Amount):N0}.";
        if (closed.Count > 0) msg += $" {closed.Count} skipped — dated in a closed month.";
        return Ok(new { posted, skipped = closed.Count, message = msg });
    }

    [HttpDelete("{id:guid}")]
    public async Task<ActionResult<DeleteResult>> Delete(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "expense", id)) return NotFound(new { error = "Not found." });
        var e = await _db.Expenses.FirstOrDefaultAsync(x => x.Id == id);
        if (e is null) return NotFound(new { error = "Expense not found." });
        if (e.Status != "Draft") return Conflict(new DeleteResult(false, "Posted expense — reverse it rather than delete."));
        _db.Expenses.Remove(e);
        await _db.SaveChangesAsync();
        return new DeleteResult(true, null);
    }
}
