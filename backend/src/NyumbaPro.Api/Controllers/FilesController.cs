using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Files: KYC IDs, signed leases, inspection photos, expense receipts.
/// Uploads arrive as base64 from the browser (no multipart wrestling), are
/// size- and type-checked, and are stored against the record they belong to.
///
/// Bytes live in the database here because this build runs on EF InMemory.
/// The swap to S3/R2 changes only Save/Load below — the API and the UI don't move.
/// </summary>
[ApiController]
[Route("api/files")]
[Tags("Files")]
[Authorize]
public class FilesController : ControllerBase
{
    private readonly AppDbContext _db;
    public FilesController(AppDbContext db) => _db = db;

    private const long MaxBytes = 5 * 1024 * 1024;   // 5 MB — a phone photo, not a video
    private static readonly HashSet<string> Allowed = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/jpeg", "image/png", "image/webp", "image/heic",
        "application/pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/csv", "text/plain",
    };
    private static readonly HashSet<string> Kinds = new(StringComparer.OrdinalIgnoreCase)
    { "Tenant", "Unit", "Property", "Inspection", "Maintenance", "Lease", "Expense", "Owner" };

    public record UploadDto(string EntityKind, Guid EntityId, string Category, string FileName, string ContentType, string Base64);

    /// <summary>Attach a file to a record.</summary>
    [HttpPost]
    [Authorize(Roles = Rbac.Staff)]
    public async Task<ActionResult> Upload(UploadDto dto)
    {
        if (!Kinds.Contains(dto.EntityKind)) return BadRequest(new { error = $"Can't attach to '{dto.EntityKind}'." });
        if (!await User.CanSeeEntityAsync(_db, dto.EntityKind, dto.EntityId)) return Forbid();
        if (string.IsNullOrWhiteSpace(dto.FileName)) return BadRequest(new { error = "The file needs a name." });
        if (!Allowed.Contains(dto.ContentType ?? ""))
            return BadRequest(new { error = $"{dto.ContentType} isn't allowed. Use an image, a PDF, a Word/Excel file, or CSV." });

        byte[] bytes;
        try
        {
            // Browsers hand over "data:image/png;base64,AAAA…" — take the payload.
            var raw = dto.Base64.Contains(',') ? dto.Base64[(dto.Base64.IndexOf(',') + 1)..] : dto.Base64;
            bytes = Convert.FromBase64String(raw);
        }
        catch { return BadRequest(new { error = "That file didn't decode — try uploading it again." }); }

        if (bytes.LongLength == 0) return BadRequest(new { error = "The file is empty." });
        if (bytes.LongLength > MaxBytes)
            return BadRequest(new { error = $"{Math.Round(bytes.LongLength / 1024d / 1024d, 1)} MB is over the 5 MB limit." });

        var a = new Attachment
        {
            EntityKind = dto.EntityKind, EntityId = dto.EntityId,
            Category = string.IsNullOrWhiteSpace(dto.Category) ? "Document" : dto.Category.Trim(),
            FileName = Path.GetFileName(dto.FileName).Trim(),
            ContentType = dto.ContentType!, SizeBytes = bytes.LongLength, Data = bytes,
            UploadedBy = User.FindFirst("name")?.Value ?? "Unknown",
        };
        _db.Attachments.Add(a);
        Audit.Log(_db, new ClaimsActor(a.UploadedBy), "File.Upload", dto.EntityKind, dto.EntityId,
            $"{a.FileName} ({a.Category}, {Math.Round(a.SizeBytes / 1024d)} KB)");
        await _db.SaveChangesAsync();

        return Ok(new { id = a.Id, message = $"{a.FileName} attached." });
    }

    /// <summary>What's attached to one record. Never returns bytes — that's the download.</summary>
    [HttpGet]
    [Authorize(Roles = Rbac.StaffAndDirector)]
    public async Task<object> List([FromQuery] string entityKind, [FromQuery] Guid entityId)
    {
        // ID scans and payslips: a scoped Manager sees only their own buildings' files.
        if (!await User.CanSeeEntityAsync(_db, entityKind, entityId)) return new { items = Array.Empty<object>() };
        var items = await _db.Attachments
            .Where(a => a.EntityKind == entityKind && a.EntityId == entityId)
            .OrderByDescending(a => a.UploadedAt)
            .Select(a => new { a.Id, a.FileName, a.Category, a.ContentType, a.SizeBytes, a.UploadedBy, a.UploadedAt })
            .ToListAsync();
        return new { items };
    }

    /// <summary>Download. The tenant query filter is what stops company A reading company B's IDs.</summary>
    [HttpGet("{id:guid}")]
    [Authorize(Roles = Rbac.StaffAndDirector)]
    public async Task<IActionResult> Download(Guid id)
    {
        var a = await _db.Attachments.FirstOrDefaultAsync(x => x.Id == id);
        if (a is null) return NotFound(new { error = "File not found." });
        if (!await User.CanSeeEntityAsync(_db, a.EntityKind, a.EntityId)) return NotFound(new { error = "File not found." });
        return File(a.Data, a.ContentType, a.FileName);
    }

    /// <summary>Delete — Admin only, and audited: a vanished lease scan is a dispute you lose.</summary>
    [HttpPost("{id:guid}/delete")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> Delete(Guid id)
    {
        var a = await _db.Attachments.FirstOrDefaultAsync(x => x.Id == id);
        if (a is null) return NotFound(new { error = "File not found." });
        _db.Attachments.Remove(a);
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "File.Delete", a.EntityKind, a.EntityId, $"{a.FileName} ({a.Category})");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{a.FileName} deleted." });
    }
}
