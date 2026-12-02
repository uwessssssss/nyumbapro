using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Bank reconciliation. The paybill statement is the truth; our payment records
/// are a claim. This is where the two are made to agree — and where money that
/// arrived but was never recorded finally surfaces.
/// </summary>
[ApiController]
[Route("api/bank")]
[Tags("Bank")]
[Authorize]
public class BankController : ControllerBase
{
    private readonly AppDbContext _db;
    public BankController(AppDbContext db) => _db = db;

    public record ImportRow(DateTime? Date, string? Description, string? Reference, decimal Amount, string? Direction);
    public record ImportBatch(List<ImportRow> Items);

    /// <summary>
    /// Import statement rows (CSV → JSON on the client). Duplicate references
    /// are skipped: importing the same statement twice must not double-count.
    /// Then every new inbound row is auto-matched.
    /// </summary>
    [HttpPost("import")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Import(ImportBatch dto)
    {
        var existing = await _db.BankStatementLines.Select(l => l.Reference).ToListAsync();
        var seen = existing.Where(r => !string.IsNullOrWhiteSpace(r)).ToHashSet(StringComparer.OrdinalIgnoreCase);

        int added = 0; var skipped = new List<string>();
        foreach (var r in dto.Items)
        {
            var reference = (r.Reference ?? "").Trim();
            if (r.Amount == 0) { skipped.Add("(zero amount)"); continue; }
            if (!string.IsNullOrWhiteSpace(reference) && seen.Contains(reference)) { skipped.Add($"{reference} (already imported)"); continue; }
            _db.BankStatementLines.Add(new BankStatementLine
            {
                StatementDate = r.Date ?? DateTime.UtcNow,
                Description = (r.Description ?? "").Trim(),
                Reference = reference,
                Amount = Math.Abs(r.Amount),
                Direction = (r.Direction ?? (r.Amount < 0 ? "Out" : "In")).Trim(),
            });
            if (!string.IsNullOrWhiteSpace(reference)) seen.Add(reference);
            added++;
        }
        await _db.SaveChangesAsync();

        var matched = await AutoMatchAsync();
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Bank.Import", "BankStatementLine", null, $"{added} lines imported, {matched} auto-matched");
        await _db.SaveChangesAsync();

        var msg = $"{added} line(s) imported · {matched} matched automatically.";
        if (skipped.Count > 0) msg += $" Skipped: {string.Join(", ", skipped.Take(4))}{(skipped.Count > 4 ? "…" : "")}.";
        return Ok(new { message = msg, added, matched, skipped });
    }

    /// <summary>
    /// Two passes, strongest evidence first: an exact M-Pesa reference, then
    /// amount + a ±3 day window. A payment can only back one statement line.
    /// </summary>
    private async Task<int> AutoMatchAsync()
    {
        var lines = await _db.BankStatementLines
            .Where(l => l.Status == "Unmatched" && l.Direction == "In").ToListAsync();
        if (lines.Count == 0) return 0;

        var claimed = (await _db.BankStatementLines.Where(l => l.MatchedPaymentId != null)
            .Select(l => l.MatchedPaymentId!.Value).ToListAsync()).ToHashSet();
        var payments = await _db.Payments.ToListAsync();
        int n = 0;

        foreach (var line in lines)
        {
            Payment? hit = null; string? how = null;

            if (!string.IsNullOrWhiteSpace(line.Reference))
            {
                hit = payments.FirstOrDefault(p => !claimed.Contains(p.Id)
                    && string.Equals(p.Reference, line.Reference, StringComparison.OrdinalIgnoreCase));
                if (hit != null) how = $"Reference {line.Reference}";
            }
            if (hit is null)
            {
                hit = payments.FirstOrDefault(p => !claimed.Contains(p.Id)
                    && p.Amount == line.Amount
                    && Math.Abs((p.PaidAt.Date - line.StatementDate.Date).TotalDays) <= 3);
                if (hit != null) how = $"KES {line.Amount:N0} within 3 days";
            }
            if (hit is null) continue;

            line.MatchedPaymentId = hit.Id; line.Status = "Matched"; line.MatchNote = how;
            claimed.Add(hit.Id); n++;
        }
        await _db.SaveChangesAsync();
        return n;
    }

    [HttpPost("auto-match")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> AutoMatch()
    {
        var n = await AutoMatchAsync();
        return Ok(new { message = n == 0 ? "Nothing new matched — what's left needs a human." : $"{n} line(s) matched.", matched = n });
    }

    /// <summary>The reconciliation itself: lines, plus what each side is missing.</summary>
    [HttpGet]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> Board([FromQuery] string? status)
    {
        var all = await _db.BankStatementLines.OrderByDescending(l => l.StatementDate).ToListAsync();
        var payments = await _db.Payments.ToListAsync();
        var matchedPaymentIds = all.Where(l => l.MatchedPaymentId != null).Select(l => l.MatchedPaymentId!.Value).ToHashSet();

        var shown = string.IsNullOrWhiteSpace(status) || status == "all"
            ? all : all.Where(l => l.Status.Equals(status, StringComparison.OrdinalIgnoreCase)).ToList();

        var inLines = all.Where(l => l.Direction == "In").ToList();
        var bankIn = inLines.Sum(l => l.Amount);
        // A reversed payment never hit the bank, so it must NOT count toward the
        // "recorded" total we reconcile against bank inflow — otherwise the books
        // look permanently over-recorded by the sum of every reversal.
        var recorded = payments.Where(p => !p.IsReversed).Sum(p => p.Amount);

        return new
        {
            items = shown.Take(200).Select(l => new
            {
                l.Id, date = l.StatementDate, l.Description, l.Reference, amountKes = l.Amount,
                l.Direction, l.Status, l.MatchNote,
                payment = l.MatchedPaymentId is Guid pid
                    ? payments.Where(p => p.Id == pid).Select(p => new { p.TenantName, p.UnitNumber, p.Reference, amountKes = p.Amount }).FirstOrDefault()
                    : null,
            }),
            summary = new
            {
                lines = all.Count,
                matched = all.Count(l => l.Status == "Matched"),
                unmatched = all.Count(l => l.Status == "Unmatched"),
                ignored = all.Count(l => l.Status == "Ignored"),
                bankInKes = bankIn,
                recordedKes = recorded,
                varianceKes = bankIn - recorded,
                // Money on the statement we have no record of — the reason this page exists.
                unexplainedKes = inLines.Where(l => l.Status == "Unmatched").Sum(l => l.Amount),
                // Payments we recorded that never showed on the statement.
                unbackedPayments = payments.Count(p => !matchedPaymentIds.Contains(p.Id)),
            },
        };
    }

    /// <summary>Candidate payments for a stubborn line — closest amount first.</summary>
    [HttpGet("{id:guid}/candidates")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<object> Candidates(Guid id)
    {
        var line = await _db.BankStatementLines.FirstOrDefaultAsync(l => l.Id == id);
        if (line is null) return new { items = Array.Empty<object>() };
        var claimed = (await _db.BankStatementLines.Where(l => l.MatchedPaymentId != null && l.Id != id)
            .Select(l => l.MatchedPaymentId!.Value).ToListAsync()).ToHashSet();

        var items = (await _db.Payments.ToListAsync())
            .Where(p => !claimed.Contains(p.Id))
            .OrderBy(p => Math.Abs(p.Amount - line.Amount))
            .ThenBy(p => Math.Abs((p.PaidAt.Date - line.StatementDate.Date).TotalDays))
            .Take(6)
            .Select(p => new
            {
                p.Id, p.TenantName, p.UnitNumber, p.Reference, amountKes = p.Amount, p.PaidAt,
                deltaKes = p.Amount - line.Amount,
                daysApart = (int)Math.Abs((p.PaidAt.Date - line.StatementDate.Date).TotalDays),
            });
        return new { items };
    }

    public record MatchDto(Guid PaymentId);

    [HttpPost("{id:guid}/match")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Match(Guid id, MatchDto dto)
    {
        var line = await _db.BankStatementLines.FirstOrDefaultAsync(l => l.Id == id);
        if (line is null) return NotFound(new { error = "Statement line not found." });
        var pay = await _db.Payments.FirstOrDefaultAsync(p => p.Id == dto.PaymentId);
        if (pay is null) return NotFound(new { error = "Payment not found." });
        if (await _db.BankStatementLines.AnyAsync(l => l.MatchedPaymentId == dto.PaymentId && l.Id != id))
            return Conflict(new { error = "That payment already backs another statement line." });

        line.MatchedPaymentId = pay.Id; line.Status = "Matched";
        line.MatchNote = $"Matched by {User.FindFirst("name")?.Value ?? "staff"}";
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Bank.Match", "BankStatementLine", id, $"{line.Reference} → {pay.TenantName} KES {pay.Amount:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"Matched to {pay.TenantName} · KES {pay.Amount:N0}." });
    }

    public record IgnoreDto(string Reason);

    /// <summary>Set a line aside (bank charge, transfer, float top-up) — with a reason.</summary>
    [HttpPost("{id:guid}/ignore")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Ignore(Guid id, IgnoreDto dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Reason)) return BadRequest(new { error = "Say why — an ignored line without a reason is a hole in the books." });
        var line = await _db.BankStatementLines.FirstOrDefaultAsync(l => l.Id == id);
        if (line is null) return NotFound(new { error = "Statement line not found." });
        line.Status = "Ignored"; line.MatchNote = dto.Reason.Trim(); line.MatchedPaymentId = null;
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Bank.Ignore", "BankStatementLine", id, $"{line.Reference}: {dto.Reason}");
        await _db.SaveChangesAsync();
        return Ok(new { message = "Line set aside." });
    }

    [HttpPost("{id:guid}/unmatch")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Unmatch(Guid id)
    {
        var line = await _db.BankStatementLines.FirstOrDefaultAsync(l => l.Id == id);
        if (line is null) return NotFound(new { error = "Statement line not found." });
        line.Status = "Unmatched"; line.MatchedPaymentId = null; line.MatchNote = null;
        await _db.SaveChangesAsync();
        return Ok(new { message = "Back in the queue." });
    }
}
