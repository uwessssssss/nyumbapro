using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Blueprint §7: the leasing chain — Vacancy → Broker → Lead → Tenant + Lease →
/// BrokerCommission. Converting a lead creates the tenancy in one shot: tenant
/// record, active lease, security deposit, unit occupied, commission earned.
/// </summary>
[ApiController]
[Route("api/leasing")]
[Tags("Leasing")]
[Authorize(Roles = Rbac.Staff)]
public class LeasingController : ControllerBase
{
    private readonly AppDbContext _db;
    public LeasingController(AppDbContext db) => _db = db;

    /// <summary>Vacant units (derived vacancy list), property-scoped for Managers.</summary>
    [HttpGet("vacancies")]
    public async Task<object> Vacancies()
    {
        var q = _db.Units.Where(u => !u.Leases.Any(l => l.IsActive));
        var scope = User.ScopedPropertyIds();
        if (scope is not null) q = q.Where(u => scope.Contains(u.PropertyId));
        var blocks = await _db.Blocks.ToDictionaryAsync(b => b.Id, b => b.Name);
        var raw = await q.Select(u => new
        {
            u.Id, unitNumber = u.UnitNumber, property = u.Property!.Name,
            u.BlockId, bedrooms = u.Bedrooms, rentKes = u.RentAmount,
        }).ToListAsync();
        return new { items = raw.Select(u => new { u.Id, u.unitNumber, u.property, block = u.BlockId != null ? blocks.GetValueOrDefault(u.BlockId.Value) : null, u.bedrooms, u.rentKes }) };
    }

    [HttpGet("brokers")]
    public async Task<object> Brokers()
    {
        var commissions = await _db.BrokerCommissions.ToListAsync();
        var items = await _db.Brokers.Where(b => b.IsActive).ToListAsync();
        return new
        {
            items = items.Select(b => new
            {
                id = b.Id, name = b.Name, phone = b.Phone, commissionPct = b.CommissionPctOfMonth,
                earnedKes = commissions.Where(c => c.BrokerId == b.Id).Sum(c => c.AmountKes),
                pendingKes = commissions.Where(c => c.BrokerId == b.Id && c.Status == "Pending").Sum(c => c.AmountKes),
            }),
        };
    }

    public record BrokerUpsert(string Name, string Phone, decimal CommissionPct);

    [HttpPost("brokers")]
    public async Task<ActionResult> AddBroker(BrokerUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Name)) return BadRequest(new { error = "Broker needs a name." });
        var b = new Broker { Name = dto.Name.Trim(), Phone = dto.Phone.Trim(), CommissionPctOfMonth = Math.Clamp(dto.CommissionPct, 0, 200) };
        _db.Brokers.Add(b);
        await _db.SaveChangesAsync();
        return Ok(new { id = b.Id, message = $"{b.Name} added." });
    }

    [HttpGet("leads")]
    public async Task<object> Leads()
    {
        var scope = User.ScopedPropertyIds();
        var unitQ = _db.Units.AsQueryable();
        if (scope is not null) unitQ = unitQ.Where(u => scope.Contains(u.PropertyId));
        var units = await unitQ.Select(u => new { u.Id, u.UnitNumber, Property = u.Property!.Name, u.RentAmount }).ToDictionaryAsync(u => u.Id);
        var brokers = await _db.Brokers.ToDictionaryAsync(b => b.Id, b => b.Name);

        var leads = await _db.Leads.OrderByDescending(l => l.CreatedAt).Take(50).ToListAsync();
        return new
        {
            items = leads.Where(l => units.ContainsKey(l.UnitId)).Select(l => new
            {
                id = l.Id, prospectName = l.ProspectName, prospectPhone = l.ProspectPhone,
                status = l.Status, createdAt = l.CreatedAt,
                unitNumber = units[l.UnitId].UnitNumber, property = units[l.UnitId].Property,
                rentKes = units[l.UnitId].RentAmount,
                brokerName = l.BrokerId != null ? brokers.GetValueOrDefault(l.BrokerId.Value) : null,
            }),
        };
    }

    public record LeadUpsert(Guid UnitId, string ProspectName, string ProspectPhone, Guid? BrokerId);

    [HttpPost("leads")]
    public async Task<ActionResult> AddLead(LeadUpsert dto)
    {
        if (string.IsNullOrWhiteSpace(dto.ProspectName)) return BadRequest(new { error = "Who is the prospect?" });
        var unit = await _db.Units.Include(u => u.Leases).FirstOrDefaultAsync(u => u.Id == dto.UnitId);
        if (unit is null) return NotFound(new { error = "Unit not found." });
        if (!await User.CanSeeEntityAsync(_db, "unit", dto.UnitId)) return NotFound(new { error = "Unit not found." });
        if (unit.Leases.Any(l => l.IsActive)) return Conflict(new { error = "That unit is occupied — pick a vacant one." });

        _db.Leads.Add(new Lead { UnitId = dto.UnitId, BrokerId = dto.BrokerId, ProspectName = dto.ProspectName.Trim(), ProspectPhone = dto.ProspectPhone.Trim() });
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Lead added for {unit.UnitNumber}." });
    }

    /// <summary>The one-shot conversion: lead → tenant + lease + deposit + commission.</summary>
    /// <summary>Terms for the new lease. All optional — omitted ones fall back to
    /// the unit's own rent and deposit, starting today for 12 months.</summary>
    public record ConvertTerms(DateTime? StartDate, int? Months, decimal? RentKes, decimal? DepositKes);

    [HttpPost("leads/{id:guid}/convert")]
    public async Task<ActionResult> Convert(Guid id,
        [FromBody(EmptyBodyBehavior = Microsoft.AspNetCore.Mvc.ModelBinding.EmptyBodyBehavior.Allow)] ConvertTerms? terms)
    {
        if (!await User.CanSeeEntityAsync(_db, "lead", id)) return NotFound(new { error = "Not found." });
        var lead = await _db.Leads.FirstOrDefaultAsync(l => l.Id == id);
        if (lead is null) return NotFound(new { error = "Lead not found." });
        if (lead.Status == "Converted") return Conflict(new { error = "Already converted." });

        var unit = await _db.Units.Include(u => u.Leases).FirstOrDefaultAsync(u => u.Id == lead.UnitId);
        if (unit is null) return NotFound(new { error = "Unit not found." });
        if (unit.Leases.Any(l => l.IsActive)) return Conflict(new { error = "Unit got occupied in the meantime." });

        var start = (terms?.StartDate ?? DateTime.UtcNow).Date;
        var months = Math.Clamp(terms?.Months ?? 12, 1, 120);
        var rent = terms?.RentKes ?? unit.RentAmount;
        // The unit carries its own deposit — use it rather than assuming one month's rent.
        var deposit = terms?.DepositKes ?? (unit.DepositAmount > 0 ? unit.DepositAmount : unit.RentAmount);
        if (rent <= 0) return BadRequest(new { error = "Monthly rent must be more than zero." });
        if (deposit < 0) return BadRequest(new { error = "A deposit can't be negative." });

        var tenant = new Tenant { FullName = lead.ProspectName, Phone = lead.ProspectPhone };
        var lease = new Lease
        {
            Tenant = tenant, Unit = unit, RentAmount = rent, DepositAmount = deposit,
            StartDate = start, EndDate = start.AddMonths(months).AddDays(-1), IsActive = true,
            OccupancyType = unit.OwnerId != null ? OccupancyType.TenantOfOwner : OccupancyType.TenantOfCompany,
        };
        _db.Tenants.Add(tenant);
        _db.Leases.Add(lease);
        if (deposit > 0) _db.Deposits.Add(new Deposit { LeaseId = lease.Id, DepositType = "Security", Amount = deposit });

        string commissionNote = "";
        if (lead.BrokerId is Guid bid)
        {
            var broker = await _db.Brokers.FirstOrDefaultAsync(b => b.Id == bid);
            if (broker is not null)
            {
                var amount = Math.Round(rent * broker.CommissionPctOfMonth / 100m, 2);
                _db.BrokerCommissions.Add(new BrokerCommission { BrokerId = bid, LeadId = lead.Id, AmountKes = amount });
                commissionNote = $" {broker.Name} earns KES {amount:N0} commission.";
            }
        }

        lead.Status = "Converted";
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{tenant.FullName} is now the tenant of {unit.UnitNumber} — lease active, deposit KES {unit.RentAmount:N0} held.{commissionNote}" });
    }

    [HttpPost("leads/{id:guid}/lost")]
    public async Task<ActionResult> Lost(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "lead", id)) return NotFound(new { error = "Not found." });
        var lead = await _db.Leads.FirstOrDefaultAsync(l => l.Id == id);
        if (lead is null) return NotFound(new { error = "Lead not found." });
        lead.Status = "Lost";
        await _db.SaveChangesAsync();
        return Ok(new { message = "Marked lost." });
    }
}

/// <summary>KYC document registry per tenant (metadata; files → blob storage in production).</summary>
[ApiController]
[Route("api/kyc")]
[Tags("KYC")]
[Authorize(Roles = Rbac.Staff)]
public class KycController : ControllerBase
{
    private readonly AppDbContext _db;
    public KycController(AppDbContext db) => _db = db;

    [HttpGet("tenant/{tenantRecordId:guid}")]
    public async Task<object> ForTenant(Guid tenantRecordId)
    {
        // A scoped Manager must not read KYC for a tenant outside their properties.
        if (!await User.CanSeeTenantAsync(_db, tenantRecordId)) return new { items = Array.Empty<object>() };
        var items = await _db.KycDocuments.Where(k => k.TenantRecordId == tenantRecordId)
            .OrderByDescending(k => k.UploadedAt)
            .Select(k => new { k.Id, k.DocType, k.FileName, k.Status, k.UploadedAt }).ToListAsync();
        return new { items };
    }

    public record KycUpsert(Guid TenantRecordId, string DocType, string FileName);

    [HttpPost]
    public async Task<ActionResult> Add(KycUpsert dto)
    {
        if (!await _db.Tenants.AnyAsync(t => t.Id == dto.TenantRecordId)) return NotFound(new { error = "Tenant not found." });
        if (!await User.CanSeeTenantAsync(_db, dto.TenantRecordId)) return NotFound(new { error = "Tenant not found." });
        _db.KycDocuments.Add(new KycDocument { TenantRecordId = dto.TenantRecordId, DocType = dto.DocType, FileName = dto.FileName });
        await _db.SaveChangesAsync();
        return Ok(new { message = "Document registered — pending verification." });
    }

    [HttpPost("{id:guid}/verify")]
    public async Task<ActionResult> Verify(Guid id)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "kyc", id)) return NotFound(new { error = "Not found." });
        var k = await _db.KycDocuments.FirstOrDefaultAsync(x => x.Id == id);
        if (k is null) return NotFound(new { error = "Document not found." });
        k.Status = "Verified";
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{k.DocType} verified." });
    }
}


// The outbox used to live here as a read-only list. It now has its own
// controller (Controllers/MessagesController.cs) with delivery status, retry
// and cost — because messages are a system, not a log.
