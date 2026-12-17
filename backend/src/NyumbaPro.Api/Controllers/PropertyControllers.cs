using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Dtos;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>Full CRUD for Properties. Try it in Swagger.</summary>
[Authorize(Roles = Rbac.StaffAndDirector)]
[ApiController]
[Route("api/properties")]
[Tags("Properties")]
public class PropertiesController : ControllerBase
{
    private readonly AppDbContext _db;
    public PropertiesController(AppDbContext db) => _db = db;

    public record PropertyDto(Guid Id, string Name, string? Address, int Units, int Occupied, decimal MonthlyRentKes, string? ManagerName, Guid? ManagerUserId);
    public record PropertyUpsert(string Name, string? Address);

    [HttpGet]
    public async Task<PagedResult<PropertyDto>> List([FromQuery] ListQuery q)
    {
        var query = _db.Properties.AsQueryable();
        var scope = User.ScopedPropertyIds();          // blueprint §1.3: Managers see only theirs
        if (scope is not null) query = query.Where(p => scope.Contains(p.Id));
        if (!string.IsNullOrWhiteSpace(q.Search))
            query = query.Where(p => p.Name.Contains(q.Search));
        var total = await query.CountAsync();
        var raw = await query.OrderBy(p => p.Name).Skip(q.Skip).Take(q.Take)
            .Select(p => new { p.Id, p.Name, p.Address, Units = p.Units.Count,
                Occupied = p.Units.Count(u => u.Leases.Any(l => l.IsActive)),
                Rent = p.Units.Sum(u => (decimal?)u.RentAmount) ?? 0 })
            .ToListAsync();
        var mgrs = await _db.ManagerAssignments.Where(a => a.IsActive).ToListAsync();
        var names = await _db.AppUsers.ToDictionaryAsync(u => u.Id, u => u.FullName);
        var items = raw.Select(p =>
        {
            var a = mgrs.FirstOrDefault(x => x.PropertyId == p.Id);
            return new PropertyDto(p.Id, p.Name, p.Address, p.Units, p.Occupied, p.Rent,
                a is null ? null : names.GetValueOrDefault(a.ManagerUserId), a?.ManagerUserId);
        }).ToList();
        return new PagedResult<PropertyDto>(items, total, q.Page, q.Take);
    }

    [HttpGet("{id:guid}")]
    public async Task<ActionResult<PropertyDto>> Get(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "property", id)) return NotFound(new { error = "Not found." });
        var scope = User.ScopedPropertyIds();
        if (scope is not null && !scope.Contains(id)) return NotFound(new { error = "Property not found." });
        var p = await _db.Properties.Where(x => x.Id == id)
            .Select(x => new { x.Id, x.Name, x.Address, Units = x.Units.Count,
                Occupied = x.Units.Count(u => u.Leases.Any(l => l.IsActive)),
                Rent = x.Units.Sum(u => (decimal?)u.RentAmount) ?? 0 }).FirstOrDefaultAsync();
        if (p is null) return NotFound(new { error = "Property not found." });
        var a = await _db.ManagerAssignments.FirstOrDefaultAsync(x => x.PropertyId == id && x.IsActive);
        var name = a is null ? null : (await _db.AppUsers.FirstOrDefaultAsync(u => u.Id == a.ManagerUserId))?.FullName;
        return new PropertyDto(p.Id, p.Name, p.Address, p.Units, p.Occupied, p.Rent, name, a?.ManagerUserId);
    }

    // ── The hub. Everything that hangs off a property in one call: its units,
    //    who's in each, who owns each, and the money each brings in. This is
    //    what makes the property detail page the centre of the spine. ──
    public record UnitLine(Guid Id, string UnitNumber, int Bedrooms, decimal RentKes, decimal ServiceChargeKes,
        bool Occupied, string? TenantName, Guid? TenantId, string? OwnerName, Guid? OwnerId);
    public record OwnerLine(Guid Id, string FullName, int Units);
    public record PropertyDetail(Guid Id, string Name, string? Address, string? ManagerName,
        int UnitCount, int Occupied, int Vacant, double OccupancyPct,
        decimal PotentialRentKes, decimal ContractedRentKes,
        List<UnitLine> Units, List<OwnerLine> Owners);

    [HttpGet("{id:guid}/detail")]
    public async Task<ActionResult<PropertyDetail>> Detail(Guid id)
    {
        var scope = User.ScopedPropertyIds();
        if (scope is not null && !scope.Contains(id)) return NotFound(new { error = "Property not found." });

        var prop = await _db.Properties.FirstOrDefaultAsync(x => x.Id == id);
        if (prop is null) return NotFound(new { error = "Property not found." });

        var units = await _db.Units.Where(u => u.PropertyId == id).OrderBy(u => u.UnitNumber).ToListAsync();
        var unitIds = units.Select(u => u.Id).ToList();
        var leases = await _db.Leases.Where(l => l.IsActive && unitIds.Contains(l.UnitId))
            .Include(l => l.Tenant).ToListAsync();
        var leaseByUnit = leases.GroupBy(l => l.UnitId).ToDictionary(g => g.Key, g => g.First());

        var ownerIds = units.Where(u => u.OwnerId != null).Select(u => u.OwnerId!.Value).Distinct().ToList();
        var owners = await _db.Owners.Where(o => ownerIds.Contains(o.Id)).ToListAsync();
        var ownerName = owners.ToDictionary(o => o.Id, o => o.FullName);

        var unitLines = units.Select(u =>
        {
            var lease = leaseByUnit.GetValueOrDefault(u.Id);
            // For an OCCUPIED unit the contracted rent is the LEASE rent — that's
            // what's actually invoiced and owed. The unit's own RentAmount is the
            // current/asking rate (used for vacant units and new leases); it can
            // diverge from an active lease if edited mid-tenancy, so we never show
            // it as "contracted" while a lease is in force.
            var contractedRent = lease?.RentAmount ?? u.RentAmount;
            return new UnitLine(u.Id, u.UnitNumber, u.Bedrooms, contractedRent, u.ServiceCharge,
                lease is not null,
                lease?.Tenant?.FullName, lease?.LeaseTenantId,
                u.OwnerId is Guid oid ? ownerName.GetValueOrDefault(oid) : null, u.OwnerId);
        }).ToList();

        var ownerLines = units.Where(u => u.OwnerId != null)
            .GroupBy(u => u.OwnerId!.Value)
            .Select(g => new OwnerLine(g.Key, ownerName.GetValueOrDefault(g.Key) ?? "Owner", g.Count()))
            .OrderByDescending(o => o.Units).ToList();

        var mgr = await _db.ManagerAssignments.FirstOrDefaultAsync(x => x.PropertyId == id && x.IsActive);
        var mgrName = mgr is null ? null : (await _db.AppUsers.FirstOrDefaultAsync(u => u.Id == mgr.ManagerUserId))?.FullName;

        var occupied = unitLines.Count(u => u.Occupied);
        return new PropertyDetail(
            prop.Id, prop.Name, prop.Address, mgrName,
            units.Count, occupied, units.Count - occupied,
            units.Count == 0 ? 0 : Math.Round((double)occupied / units.Count * 100, 1),
            units.Sum(u => u.RentAmount),
            unitLines.Where(u => u.Occupied).Sum(u => u.RentKes),
            unitLines, ownerLines);
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPost]
    public async Task<ActionResult> Create(PropertyUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Name)) return BadRequest(new { error = "Name is required." });
        var p = new Property { Name = dto.Name.Trim(), Address = dto.Address?.Trim() };
        _db.Properties.Add(p);
        await _db.SaveChangesAsync();
        return Ok(new { id = p.Id, message = "Property created." });
    }

    public record BulkProps(List<PropertyUpsert> Items);

    /// <summary>Bulk-create properties (CSV import). Duplicates by name are skipped, not errors.</summary>
    [Authorize(Roles = Rbac.Staff)]
    [HttpPost("bulk")]
    public async Task<ActionResult> Bulk(BulkProps dto)
    {
        int created = 0; var skipped = new List<string>();
        foreach (var item in dto.Items)
        {
            var name = item.Name?.Trim();
            if (string.IsNullOrWhiteSpace(name)) { skipped.Add("(blank name)"); continue; }
            if (await _db.Properties.AnyAsync(x => x.Name == name)) { skipped.Add($"{name} (exists)"); continue; }
            _db.Properties.Add(new Property { Name = name, Address = item.Address?.Trim() });
            created++;
        }
        await _db.SaveChangesAsync();
        var msg = $"{created} propert{(created == 1 ? "y" : "ies")} created.";
        if (skipped.Count > 0) msg += $" Skipped: {string.Join(", ", skipped)}.";
        return Ok(new { message = msg, created, skipped });
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPut("{id:guid}")]
    public async Task<ActionResult> Update(Guid id, PropertyUpsert dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "property", id)) return NotFound(new { error = "Not found." });
        var p = await _db.Properties.FirstOrDefaultAsync(x => x.Id == id);
        if (p is null) return NotFound(new { error = "Property not found." });
        p.Name = dto.Name.Trim();
        p.Address = dto.Address?.Trim();
        await _db.SaveChangesAsync();
        return Ok(new { message = "Property updated." });
    }

    [HttpDelete("{id:guid}")]
    [Authorize(Roles = Rbac.AdminOnly)]   // blueprint §3.7: Property delete is Admin-only
    public async Task<ActionResult<DeleteResult>> Delete(Guid id)
    {
        var p = await _db.Properties.Include(x => x.Units).FirstOrDefaultAsync(x => x.Id == id);
        if (p is null) return NotFound(new { error = "Property not found." });
        if (p.Units.Count > 0)
            return Conflict(new DeleteResult(false, $"This property has {p.Units.Count} unit(s). Remove them first."));
        _db.Properties.Remove(p);
        await _db.SaveChangesAsync();
        return new DeleteResult(true, null);
    }
}

/// <summary>Full CRUD for Units.</summary>
[Authorize(Roles = Rbac.StaffAndDirector)]
[ApiController]
[Route("api/units")]
[Tags("Units")]
public class UnitsController : ControllerBase
{
    private readonly AppDbContext _db;
    public UnitsController(AppDbContext db) => _db = db;

    public record UnitDto(Guid Id, string UnitNumber, string PropertyName, Guid PropertyId, int Bedrooms, decimal RentKes, string Status);
    public record UnitUpsert(Guid PropertyId, string UnitNumber, int Bedrooms, decimal RentKes, decimal ServiceChargeKes, decimal DepositKes, Guid? OwnerId = null);
    public record UnitOwnerDto(Guid? OwnerId);

    [HttpGet]
    public async Task<PagedResult<UnitDto>> List([FromQuery] ListQuery q)
    {
        var query = _db.Units.AsQueryable();
        var scope = User.ScopedPropertyIds();
        if (scope is not null) query = query.Where(u => scope.Contains(u.PropertyId));
        if (!string.IsNullOrWhiteSpace(q.Search))
            query = query.Where(u => u.UnitNumber.Contains(q.Search));
        var total = await query.CountAsync();
        var items = await query.OrderBy(u => u.UnitNumber).Skip(q.Skip).Take(q.Take)
            .Select(u => new UnitDto(u.Id, u.UnitNumber, u.Property!.Name, u.PropertyId, u.Bedrooms, u.RentAmount,
                u.Leases.Any(l => l.IsActive) ? "Occupied" : "Vacant")).ToListAsync();
        return new PagedResult<UnitDto>(items, total, q.Page, q.Take);
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPost]
    public async Task<ActionResult> Create(UnitUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.UnitNumber)) return BadRequest(new { error = "Unit number required." });
        if (!await _db.Properties.AnyAsync(p => p.Id == dto.PropertyId)) return BadRequest(new { error = "Pick a property." });
        if (!await User.CanSeeEntityAsync(_db, "property", dto.PropertyId)) return NotFound(new { error = "Not found." });
        var num = dto.UnitNumber.Trim();
        if (await _db.Units.AnyAsync(x => x.PropertyId == dto.PropertyId && x.UnitNumber.ToUpper() == num.ToUpper()))
            return Conflict(new { error = $"Unit {num} already exists in this property." });
        if (dto.OwnerId is Guid oid && !await _db.Owners.AnyAsync(o => o.Id == oid))
            return BadRequest(new { error = "Owner not found." });
        // Subscription quota: the plan's unit limit is enforced here, where units are born.
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(sb => sb.SaasTenantId == _db.CurrentTenantId);
        if (sub is not null)
        {
            var plan = await _db.Plans.FirstOrDefaultAsync(pl => pl.Id == sub.PlanId);
            var used = await _db.Units.CountAsync();
            if (plan?.UnitLimit is int limit && used >= limit)
                return StatusCode(402, new { error = $"Your {plan.Name} plan allows {limit} units and you're at {used}. Upgrade in Settings → Subscription." });
        }
        var u = new Unit { PropertyId = dto.PropertyId, UnitNumber = num, Bedrooms = dto.Bedrooms, OwnerId = dto.OwnerId,
            RentAmount = dto.RentKes, ServiceCharge = dto.ServiceChargeKes, DepositAmount = dto.DepositKes };
        _db.Units.Add(u);
        await _db.SaveChangesAsync();
        return Ok(new { id = u.Id, message = "Unit created." });
    }

    public record BulkUnitRow(string PropertyName, string UnitNumber, int Bedrooms, decimal RentKes, decimal ServiceChargeKes, decimal DepositKes);
    public record BulkUnits(List<BulkUnitRow> Items);

    /// <summary>Bulk-create units from CSV rows. Properties are resolved BY NAME
    /// (case-insensitive); the plan's unit quota is enforced across the batch;
    /// duplicates and unknown properties are skipped with reasons.</summary>
    [Authorize(Roles = Rbac.Staff)]
    [HttpPost("bulk")]
    public async Task<ActionResult> Bulk(BulkUnits dto)
    {
        // A Manager can only add units to their own buildings (single create already checks).
        var scope = User.ScopedPropertyIds();
        var props = await _db.Properties.Where(p => scope == null || scope.Contains(p.Id)).ToListAsync();
        var sub = await _db.Subscriptions.FirstOrDefaultAsync(sb => sb.SaasTenantId == _db.CurrentTenantId);
        var plan = sub is null ? null : await _db.Plans.FirstOrDefaultAsync(pl => pl.Id == sub.PlanId);
        var used = await _db.Units.CountAsync();

        int created = 0; var skipped = new List<string>();
        foreach (var row in dto.Items)
        {
            var prop = props.FirstOrDefault(x => x.Name.Equals(row.PropertyName?.Trim(), StringComparison.OrdinalIgnoreCase));
            if (prop is null) { skipped.Add($"{row.UnitNumber} (property '{row.PropertyName}' not found)"); continue; }
            var num = row.UnitNumber?.Trim();
            if (string.IsNullOrWhiteSpace(num)) { skipped.Add("(blank unit number)"); continue; }
            if (await _db.Units.AnyAsync(x => x.PropertyId == prop.Id && x.UnitNumber == num)) { skipped.Add($"{num} (exists)"); continue; }
            if (plan?.UnitLimit is int limit && used + created >= limit)
                { skipped.Add($"{num} (plan limit {limit} reached — upgrade in Settings)"); continue; }
            _db.Units.Add(new Unit { PropertyId = prop.Id, UnitNumber = num, Bedrooms = row.Bedrooms,
                RentAmount = row.RentKes, ServiceCharge = row.ServiceChargeKes, DepositAmount = row.DepositKes });
            created++;
        }
        await _db.SaveChangesAsync();
        var msg = $"{created} unit(s) created.";
        if (skipped.Count > 0) msg += $" Skipped: {string.Join(", ", skipped)}.";
        return Ok(new { message = msg, created, skipped });
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpPut("{id:guid}")]
    public async Task<ActionResult> Update(Guid id, UnitUpsert dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "unit", id)) return NotFound(new { error = "Not found." });
        var u = await _db.Units.FirstOrDefaultAsync(x => x.Id == id);
        if (u is null) return NotFound(new { error = "Unit not found." });

        // If rent changes while a lease is active, the LEASE keeps its contracted
        // rent (you can't unilaterally re-rent a signed tenancy) — the new figure
        // applies to future leases and rent reviews. Surface that so staff aren't
        // surprised when the tenant is still invoiced the old amount.
        var newNum = dto.UnitNumber.Trim();
        if (newNum.Length == 0) return BadRequest(new { error = "Unit number required." });
        if (await _db.Units.AnyAsync(x => x.Id != id && x.PropertyId == u.PropertyId && x.UnitNumber.ToUpper() == newNum.ToUpper()))
            return Conflict(new { error = $"Unit {newNum} already exists in this property." });
        var rentChanged = u.RentAmount != dto.RentKes;
        var activeLease = await _db.Leases.FirstOrDefaultAsync(l => l.UnitId == id && l.IsActive);

        u.UnitNumber = dto.UnitNumber.Trim(); u.Bedrooms = dto.Bedrooms; u.RentAmount = dto.RentKes;
        u.ServiceCharge = dto.ServiceChargeKes; u.DepositAmount = dto.DepositKes;
        await _db.SaveChangesAsync();

        if (rentChanged && activeLease is not null)
            return Ok(new { message = $"Unit updated. Note: {u.UnitNumber} has an active lease at KES {activeLease.RentAmount:N0}/mo — that tenant is still billed the lease rent. Use a rent review on the lease to change what they pay." });
        return Ok(new { message = "Unit updated." });
    }

    /// <summary>
    /// Who owns this unit (null = company-owned). This link drives the owner portal,
    /// owner statements, payouts and MRI — before this endpoint only the demo seed
    /// could set it, so every real company's owners showed nothing.
    /// </summary>
    [Authorize(Roles = Rbac.PropertyOps)]
    [HttpPut("{id:guid}/owner")]
    public async Task<ActionResult> SetOwner(Guid id, UnitOwnerDto dto)
    {
        if (!await User.CanSeeEntityAsync(_db, "unit", id)) return NotFound(new { error = "Not found." });
        var u = await _db.Units.FirstOrDefaultAsync(x => x.Id == id);
        if (u is null) return NotFound(new { error = "Unit not found." });
        string who = "the company";
        if (dto.OwnerId is Guid oid)
        {
            var o = await _db.Owners.FirstOrDefaultAsync(x => x.Id == oid);
            if (o is null) return BadRequest(new { error = "Owner not found." });
            who = o.FullName;
        }
        u.OwnerId = dto.OwnerId;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Staff"), "Unit.SetOwner", "Unit", id, who);
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{u.UnitNumber} now belongs to {who}." });
    }

    [Authorize(Roles = Rbac.Staff)]
    [HttpDelete("{id:guid}")]
    public async Task<ActionResult<DeleteResult>> Delete(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "unit", id)) return NotFound(new { error = "Not found." });
        var u = await _db.Units.Include(x => x.Leases).FirstOrDefaultAsync(x => x.Id == id);
        if (u is null) return NotFound(new { error = "Unit not found." });
        if (u.Leases.Any(l => l.IsActive))
            return Conflict(new DeleteResult(false, "This unit has an active lease. End it first."));
        _db.Units.Remove(u);
        await _db.SaveChangesAsync();
        return new DeleteResult(true, null);
    }
}
