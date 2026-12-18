using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

// Blueprint §5.6 remaining CRUD: vacancy board, documents, photos, templates.

/// <summary>§4.7 / §5.6 Vacancy board with broker assignment.</summary>
[ApiController]
[Route("api/vacancies")]
[Tags("Vacancies")]
[Authorize(Roles = Rbac.Staff)]
public class VacanciesController : ControllerBase
{
    private readonly AppDbContext _db;
    public VacanciesController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List()
    {
        var scope = User.ScopedPropertyIds();
        var q = _db.Vacancies.Where(v => v.Status != "Filled");
        if (scope is not null) q = q.Where(v => scope.Contains(v.PropertyId));
        var units = await _db.Units.ToDictionaryAsync(u => u.Id, u => u.UnitNumber);
        var assigns = await _db.VacancyBrokerAssignments.Where(a => a.IsActive).ToListAsync();
        var brokers = await _db.Brokers.ToDictionaryAsync(b => b.Id, b => b.Name);
        var items = await q.OrderByDescending(v => v.AvailableFrom).ToListAsync();
        return new { items = items.Select(v => new
        {
            v.Id, unitNumber = units.GetValueOrDefault(v.UnitId, "—"), v.AskingRent, v.AvailableFrom, v.Status,
            broker = assigns.Where(a => a.VacancyId == v.Id).Select(a => brokers.GetValueOrDefault(a.BrokerId)).FirstOrDefault(),
        }) };
    }

    public record VacancyUpsert(Guid UnitId, decimal AskingRent, DateTime AvailableFrom);

    [HttpPost]
    public async Task<ActionResult> Create(VacancyUpsert dto)
    {
        var unit = await _db.Units.FirstOrDefaultAsync(u => u.Id == dto.UnitId);
        if (unit is null) return NotFound(new { error = "Unit not found." });
        if (!await User.CanSeeEntityAsync(_db, "unit", dto.UnitId)) return NotFound(new { error = "Unit not found." });
        var v = new Vacancy { UnitId = dto.UnitId, PropertyId = unit.PropertyId, AskingRent = dto.AskingRent, AvailableFrom = dto.AvailableFrom };
        _db.Vacancies.Add(v); await _db.SaveChangesAsync();
        return Ok(new { id = v.Id, message = $"Vacancy listed for {unit.UnitNumber}." });
    }

    public record AssignBroker(Guid BrokerId);

    [HttpPost("{id:guid}/assign-broker")]
    public async Task<ActionResult> AssignBrokerToVacancy(Guid id, AssignBroker dto)
    {
        // Manager scope on single records — lists were scoped, actions by id were not.
        if (!await User.CanSeeEntityAsync(_db, "vacancy", id)) return NotFound(new { error = "Not found." });
        var v = await _db.Vacancies.FirstOrDefaultAsync(x => x.Id == id);
        if (v is null) return NotFound(new { error = "Vacancy not found." });
        if (!await _db.Brokers.AnyAsync(b => b.Id == dto.BrokerId)) return NotFound(new { error = "Broker not found." });
        foreach (var a in await _db.VacancyBrokerAssignments.Where(a => a.VacancyId == id && a.IsActive).ToListAsync()) a.IsActive = false;
        _db.VacancyBrokerAssignments.Add(new VacancyBrokerAssignment { VacancyId = id, BrokerId = dto.BrokerId });
        await _db.SaveChangesAsync();
        return Ok(new { message = "Broker assigned to vacancy." });
    }
}

/// <summary>§4.7 Generic document store (polymorphic by EntityType).</summary>
[ApiController]
[Route("api/documents")]
[Tags("Documents")]
[Authorize(Roles = Rbac.Staff)]
public class DocumentsController : ControllerBase
{
    private readonly AppDbContext _db;
    public DocumentsController(AppDbContext db) => _db = db;

    [HttpGet("{entityType}/{entityId:guid}")]
    public async Task<object> ForEntity(string entityType, Guid entityId) => !await User.CanSeeEntityAsync(_db, entityType, entityId)
        ? new { items = Array.Empty<object>() } : new
    {
        items = await _db.Documents.Where(d => d.EntityType == entityType && d.EntityId == entityId)
            .OrderByDescending(d => d.UploadedAt)
            .Select(d => new { d.Id, d.FileName, d.Url, d.UploadedAt }).ToListAsync(),
    };

    public record DocUpsert(string EntityType, Guid EntityId, string FileName, string Url);

    [HttpPost]
    public async Task<ActionResult> Add(DocUpsert dto)
    {
        // Only real web links. A "javascript:" URL stored here would run in the
        // browser of whichever staff member clicked "Open link".
        if (!Uri.TryCreate(dto.Url?.Trim(), UriKind.Absolute, out var u) || (u.Scheme != "https" && u.Scheme != "http"))
            return BadRequest(new { error = "Use a full web link starting with https://." });
        if (!await User.CanSeeEntityAsync(_db, dto.EntityType, dto.EntityId)) return Forbid();
        var d = new Document { EntityType = dto.EntityType, EntityId = dto.EntityId, FileName = dto.FileName.Trim(), Url = dto.Url.Trim() };
        _db.Documents.Add(d); await _db.SaveChangesAsync();
        return Ok(new { id = d.Id, message = "Document attached." });
    }

    [HttpDelete("{id:guid}")]
    public async Task<ActionResult> Delete(Guid id)
    {
        var d = await _db.Documents.FirstOrDefaultAsync(x => x.Id == id);
        if (d is null) return NotFound(new { error = "Not found." });
        if (!await User.CanSeeEntityAsync(_db, d.EntityType, d.EntityId)) return NotFound(new { error = "Not found." });
        _db.Documents.Remove(d); await _db.SaveChangesAsync();
        return Ok(new { message = "Removed." });
    }
}

/// <summary>§4.7 Maintenance photos (before/after).</summary>
[ApiController]
[Route("api/maintenance/{requestId:guid}/photos")]
[Tags("Maintenance photos")]
[Authorize(Roles = Rbac.Staff)]
public class MaintenancePhotosController : ControllerBase
{
    private readonly AppDbContext _db;
    public MaintenancePhotosController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List(Guid requestId)
    {
        if (!await User.CanSeeEntityAsync(_db, "maintenance", requestId)) return new { items = Array.Empty<object>() };
        return new
        {
            items = await _db.MaintenancePhotos.Where(p => p.MaintenanceRequestId == requestId)
                .Select(p => new { p.Id, p.PhotoUrl, p.Stage, p.UploadedAt }).ToListAsync(),
        };
    }

    public record PhotoUpsert(string PhotoUrl, string Stage);

    [HttpPost]
    public async Task<ActionResult> Add(Guid requestId, PhotoUpsert dto)
    {
        if (!await _db.MaintenanceRequests.AnyAsync(m => m.Id == requestId)) return NotFound(new { error = "Request not found." });
        if (!await User.CanSeeEntityAsync(_db, "maintenance", requestId)) return NotFound(new { error = "Request not found." });
        var ph = new MaintenancePhoto { MaintenanceRequestId = requestId, PhotoUrl = dto.PhotoUrl.Trim(), Stage = dto.Stage };
        _db.MaintenancePhotos.Add(ph); await _db.SaveChangesAsync();
        return Ok(new { id = ph.Id, message = "Photo added." });
    }
}

/// <summary>§4.7 Reusable notice templates.</summary>
[ApiController]
[Route("api/notice-templates")]
[Tags("Notice templates")]
[Authorize(Roles = Rbac.Staff)]
public class NoticeTemplatesController : ControllerBase
{
    private readonly AppDbContext _db;
    public NoticeTemplatesController(AppDbContext db) => _db = db;

    [HttpGet]
    public async Task<object> List() => new { items = await _db.NoticeTemplates
        .Select(t => new { t.Id, t.Name, t.Body }).ToListAsync() };

    public record TemplateUpsert(string Name, string Body);

    [HttpPost]
    public async Task<ActionResult> Create(TemplateUpsert dto)
    {
        var t = new NoticeTemplate { Name = dto.Name.Trim(), Body = dto.Body.Trim() };
        _db.NoticeTemplates.Add(t); await _db.SaveChangesAsync();
        return Ok(new { id = t.Id, message = "Template saved." });
    }

    [HttpDelete("{id:guid}")]
    public async Task<ActionResult> Delete(Guid id)
    {
        var t = await _db.NoticeTemplates.FirstOrDefaultAsync(x => x.Id == id);
        if (t is null) return NotFound(new { error = "Not found." });
        _db.NoticeTemplates.Remove(t); await _db.SaveChangesAsync();
        return Ok(new { message = "Deleted." });
    }
}
