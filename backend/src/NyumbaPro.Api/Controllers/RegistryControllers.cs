using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

// Blueprint §5 CRUD completion. These controllers cover the schema-complete
// entities with list/create/update/delete. Financial-workflow entities
// (WriteOff, OwnerPayout, CreditNote) live in FinanceWorkflowControllers.cs.

/// <summary>§4.6.1 Charge types (Admin-managed billing catalogue).</summary>
[ApiController]
[Route("api/charge-types")]
[Tags("Billing config")]
[Authorize(Roles = Rbac.Finance)]
public class ChargeTypesController : ControllerBase
{
    private readonly AppDbContext _db;
    public ChargeTypesController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List() => new { items = await _db.ChargeTypes.OrderBy(c => c.Name)
        .Select(c => new { c.Id, c.Name, c.Code, c.IsRecurring, c.DefaultAmount, c.IsVatApplicable }).ToListAsync() };

    public record ChargeTypeUpsert(string Name, string Code, bool IsRecurring, decimal DefaultAmount, bool IsVatApplicable);

    [HttpPost]
    public async Task<ActionResult> Create(ChargeTypeUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Name)) return BadRequest(new { error = "Name required." });
        if (await _db.ChargeTypes.AnyAsync(c => c.Code == dto.Code)) return Conflict(new { error = "Code already exists." });
        if (ChargeTypes.IsBuiltIn(dto.Code ?? "", dto.Name ?? ""))
            return BadRequest(new { error = "Rent, service charge, water, penalties and deposits are already billed from each lease — add only extra charges (garbage, security, parking…)." });
        var c = new ChargeType { Name = dto.Name.Trim(), Code = dto.Code.Trim().ToUpperInvariant(), IsRecurring = dto.IsRecurring, DefaultAmount = dto.DefaultAmount, IsVatApplicable = dto.IsVatApplicable };
        _db.ChargeTypes.Add(c); await _db.SaveChangesAsync();
        return Ok(new { id = c.Id, message = $"{c.Name} added." });
    }

    [HttpPut("{id:guid}")]
    public async Task<ActionResult> Update(Guid id, ChargeTypeUpsert dto)
    {
        var c = await _db.ChargeTypes.FirstOrDefaultAsync(x => x.Id == id);
        if (c is null) return NotFound(new { error = "Not found." });
        c.Name = dto.Name.Trim(); c.IsRecurring = dto.IsRecurring; c.DefaultAmount = dto.DefaultAmount; c.IsVatApplicable = dto.IsVatApplicable;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Updated." });
    }

    [HttpDelete("{id:guid}")]
    public async Task<ActionResult> Delete(Guid id)
    {
        var c = await _db.ChargeTypes.FirstOrDefaultAsync(x => x.Id == id);
        if (c is null) return NotFound(new { error = "Not found." });
        _db.ChargeTypes.Remove(c); await _db.SaveChangesAsync();
        return Ok(new { message = "Deleted." });
    }
}

/// <summary>§4.5.3 Guarantors behind a tenant.</summary>
[ApiController]
[Route("api/tenants/{tenantRecordId:guid}/guarantors")]
[Tags("Guarantors")]
[Authorize(Roles = Rbac.Staff)]
public class GuarantorsController : ControllerBase
{
    private readonly AppDbContext _db;
    public GuarantorsController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List(Guid tenantRecordId)
    {
        // Guarantor records hold a third party's personal data — a scoped Manager
        // must not read them for a tenant outside their properties.
        if (!await User.CanSeeTenantAsync(_db, tenantRecordId)) return new { items = Array.Empty<object>() };
        return new { items = await _db.Guarantors
            .Where(g => g.TenantRecordId == tenantRecordId)
            .Select(g => new { g.Id, g.FullName, g.Phone, g.NationalId, g.EmployerName, g.IsVerified }).ToListAsync() };
    }

    public record GuarantorUpsert(string FullName, string Phone, string? NationalId, string? EmployerName);

    [HttpPost]
    public async Task<ActionResult> Create(Guid tenantRecordId, GuarantorUpsert dto)
    {
        if (!await _db.Tenants.AnyAsync(t => t.Id == tenantRecordId)) return NotFound(new { error = "Tenant not found." });
        // Manager scope on writes too: lists were scoped, creates were not.
        if (!await User.CanSeeTenantAsync(_db, tenantRecordId)) return NotFound(new { error = "Tenant not found." });
        var g = new Guarantor { TenantRecordId = tenantRecordId, FullName = dto.FullName.Trim(), Phone = dto.Phone.Trim(), NationalId = dto.NationalId, EmployerName = dto.EmployerName };
        _db.Guarantors.Add(g); await _db.SaveChangesAsync();
        return Ok(new { id = g.Id, message = $"Guarantor {g.FullName} added." });
    }

    [HttpPost("{id:guid}/verify")]
    public async Task<ActionResult> Verify(Guid tenantRecordId, Guid id)
    {
        if (!await User.CanSeeEntityAsync(_db, "guarantor", id)) return NotFound(new { error = "Not found." });
        var g = await _db.Guarantors.FirstOrDefaultAsync(x => x.Id == id);
        if (g is null) return NotFound(new { error = "Not found." });
        g.IsVerified = true; await _db.SaveChangesAsync();
        return Ok(new { message = "Guarantor verified." });
    }

    [HttpDelete("{id:guid}")]
    public async Task<ActionResult> Delete(Guid tenantRecordId, Guid id)
    {
        if (!await User.CanSeeEntityAsync(_db, "guarantor", id)) return NotFound(new { error = "Not found." });
        var g = await _db.Guarantors.FirstOrDefaultAsync(x => x.Id == id);
        if (g is null) return NotFound(new { error = "Not found." });
        _db.Guarantors.Remove(g); await _db.SaveChangesAsync();
        return Ok(new { message = "Removed." });
    }
}

/// <summary>§4.7 Inspections (move-in/out/routine).</summary>
[ApiController]
[Route("api/inspections")]
[Tags("Inspections")]
[Authorize(Roles = Rbac.PropertyOps)]
public class InspectionsController : ControllerBase
{
    private readonly AppDbContext _db;
    public InspectionsController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List()
    {
        var scope = User.ScopedPropertyIds();
        var q = _db.Inspections.AsQueryable();
        if (scope is not null) q = q.Where(i => scope.Contains(i.PropertyId));
        var units = await _db.Units.ToDictionaryAsync(u => u.Id, u => u.UnitNumber);
        var items = await q.OrderByDescending(i => i.ScheduledFor).Take(50).ToListAsync();
        return new { items = items.Select(i => new { i.Id, unitNumber = units.GetValueOrDefault(i.UnitId, "—"), i.Type, i.ScheduledFor, i.Status, i.Findings }) };
    }

    public record InspectionUpsert(Guid UnitId, string Type, DateTime ScheduledFor);

    [HttpPost]
    public async Task<ActionResult> Create(InspectionUpsert dto)
    {
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == dto.UnitId);
        if (unit is null) return NotFound(new { error = "Unit not found." });
        if (!await User.CanSeeEntityAsync(_db, "unit", dto.UnitId)) return NotFound(new { error = "Unit not found." });
        var i = new Inspection { UnitId = dto.UnitId, PropertyId = unit.PropertyId, Type = dto.Type, ScheduledFor = dto.ScheduledFor };
        _db.Inspections.Add(i); await _db.SaveChangesAsync();
        return Ok(new { id = i.Id, message = "Inspection scheduled." });
    }

    public record CompleteInspection(string Findings);

    [HttpPost("{id:guid}/complete")]
    public async Task<ActionResult> Complete(Guid id, CompleteInspection dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "inspection", id)) return NotFound(new { error = "Not found." });
        var i = await _db.Inspections.FirstOrDefaultAsync(x => x.Id == id);
        if (i is null) return NotFound(new { error = "Not found." });
        i.Status = "Completed"; i.Findings = dto.Findings; await _db.SaveChangesAsync();
        return Ok(new { message = "Inspection completed." });
    }
}

/// <summary>§4.7 Physical key register.</summary>
[ApiController]
[Route("api/key-register")]
[Tags("Keys")]
[Authorize(Roles = Rbac.PropertyOps)]
public class KeyRegisterController : ControllerBase
{
    private readonly AppDbContext _db;
    public KeyRegisterController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List()
    {
        var units = await _db.Units.ToDictionaryAsync(u => u.Id, u => u.UnitNumber);
        var scopedUnits = await User.ScopedUnitIdsAsync(_db);
        var q = _db.KeyRegisters.AsQueryable();
        if (scopedUnits is not null) q = q.Where(k => scopedUnits.Contains(k.UnitId));
        var items = await q.OrderByDescending(k => k.IssuedAt).Take(80).ToListAsync();
        return new { items = items.Select(k => new { k.Id, unitNumber = units.GetValueOrDefault(k.UnitId, "—"), k.KeyLabel, k.HolderName, k.Status, k.IssuedAt, k.ReturnedAt }) };
    }

    public record IssueKey(Guid UnitId, string KeyLabel, string HolderName);

    [HttpPost]
    public async Task<ActionResult> Issue(IssueKey dto)
    {
        if (!await _db.Units.AnyAsync(u => u.Id == dto.UnitId)) return NotFound(new { error = "Unit not found." });
        if (!await User.CanSeeEntityAsync(_db, "unit", dto.UnitId)) return NotFound(new { error = "Unit not found." });
        var k = new KeyRegister { UnitId = dto.UnitId, KeyLabel = dto.KeyLabel.Trim(), HolderName = dto.HolderName.Trim() };
        _db.KeyRegisters.Add(k); await _db.SaveChangesAsync();
        return Ok(new { id = k.Id, message = $"Key '{k.KeyLabel}' issued to {k.HolderName}." });
    }

    [HttpPost("{id:guid}/return")]
    public async Task<ActionResult> Return(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "key", id)) return NotFound(new { error = "Not found." });
        var k = await _db.KeyRegisters.FirstOrDefaultAsync(x => x.Id == id);
        if (k is null) return NotFound(new { error = "Not found." });
        k.Status = "Returned"; k.ReturnedAt = DateTime.UtcNow; await _db.SaveChangesAsync();
        return Ok(new { message = "Key marked returned." });
    }
}

/// <summary>§4.7 Insurance policies + §4.7 service-charge budgets (property finance).</summary>
[ApiController]
[Route("api/property-finance")]
[Tags("Property finance")]
[Authorize(Roles = Rbac.FinanceOversight)]
public class PropertyFinanceController : ControllerBase
{
    private readonly AppDbContext _db;
    public PropertyFinanceController(AppDbContext db) => _db = db;

    [HttpGet("insurance")]
    public async Task<object> Insurance() => new { items = await _db.InsurancePolicies
        .Select(p => new { p.Id, p.PropertyId, p.Insurer, p.PolicyNumber, p.PremiumKes, p.ExpiresAt }).ToListAsync() };

    public record InsuranceUpsert(Guid PropertyId, string Insurer, string PolicyNumber, decimal PremiumKes, DateTime ExpiresAt);

    [HttpPost("insurance")]
    public async Task<ActionResult> AddInsurance(InsuranceUpsert dto)
    {
        if (!await _db.Properties.AnyAsync(p => p.Id == dto.PropertyId)) return NotFound(new { error = "Property not found." });
        var i = new InsurancePolicy { PropertyId = dto.PropertyId, Insurer = dto.Insurer.Trim(), PolicyNumber = dto.PolicyNumber.Trim(), PremiumKes = dto.PremiumKes, ExpiresAt = dto.ExpiresAt };
        _db.InsurancePolicies.Add(i); await _db.SaveChangesAsync();
        return Ok(new { id = i.Id, message = "Policy recorded." });
    }

    [HttpGet("budgets")]
    public async Task<object> Budgets() => new { items = await _db.ServiceChargeBudgets
        .Select(b => new { b.Id, b.PropertyId, b.Year, b.AnnualBudgetKes, b.Notes }).ToListAsync() };

    public record BudgetUpsert(Guid PropertyId, int Year, decimal AnnualBudgetKes, string? Notes);

    [HttpPost("budgets")]
    public async Task<ActionResult> AddBudget(BudgetUpsert dto)
    {
        if (!await _db.Properties.AnyAsync(p => p.Id == dto.PropertyId)) return NotFound(new { error = "Property not found." });
        var b = new ServiceChargeBudget { PropertyId = dto.PropertyId, Year = dto.Year, AnnualBudgetKes = dto.AnnualBudgetKes, Notes = dto.Notes };
        _db.ServiceChargeBudgets.Add(b); await _db.SaveChangesAsync();
        return Ok(new { id = b.Id, message = $"Budget for {dto.Year} saved." });
    }
}

/// <summary>§4.7 Tenant blacklist (company-level).</summary>
[ApiController]
[Route("api/blacklist")]
[Tags("Blacklist")]
[Authorize(Roles = Rbac.Staff)]
public class BlacklistController : ControllerBase
{
    private readonly AppDbContext _db;
    public BlacklistController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List() => new { items = await _db.TenantBlacklists.OrderByDescending(b => b.CreatedAt)
        .Select(b => new { b.Id, b.FullName, b.Phone, b.Reason, b.CreatedAt }).ToListAsync() };

    public record BlacklistUpsert(string FullName, string Phone, string Reason);

    [HttpPost]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Add(BlacklistUpsert dto)
    {
        var b = new TenantBlacklist { FullName = dto.FullName.Trim(), Phone = dto.Phone.Trim(), Reason = dto.Reason.Trim() };
        _db.TenantBlacklists.Add(b); await _db.SaveChangesAsync();
        return Ok(new { id = b.Id, message = $"{b.FullName} blacklisted." });
    }

    [HttpGet("check/{phone}")]
    public async Task<object> Check(string phone)
    {
        var hit = await _db.TenantBlacklists.FirstOrDefaultAsync(b => b.Phone == phone);
        return new { blacklisted = hit != null, reason = hit?.Reason };
    }

    [HttpDelete("{id:guid}")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Remove(Guid id)
    {
        var b = await _db.TenantBlacklists.FirstOrDefaultAsync(x => x.Id == id);
        if (b is null) return NotFound(new { error = "Not found." });
        _db.TenantBlacklists.Remove(b); await _db.SaveChangesAsync();
        return Ok(new { message = "Removed from blacklist." });
    }
}
