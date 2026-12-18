using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// The general ledger. Until now the books were summaries computed from
/// invoices and payments — useful, but not accounting. This is double-entry:
/// a chart of accounts, balanced journal entries, a trial balance that must
/// equal zero, and a P&amp;L that can be sliced by property or by owner.
///
/// Derived entries (SourceKind != Manual) are generated from source documents
/// and can be rebuilt idempotently. Manual entries are never touched by a
/// rebuild — an accountant's adjustment is not the machine's to overwrite.
/// </summary>
[ApiController]
[Route("api/ledger")]
[Tags("Ledger")]
[Authorize]   // per-action gates: reads for oversight, writes for finance
public class LedgerController : ControllerBase
{
    private readonly AppDbContext _db;
    public LedgerController(AppDbContext db) => _db = db;

    // ── chart of accounts ────────────────────────────────────────────────
    private static readonly (string Code, string Name, AccountType Type)[] Chart =
    {
        (Acc.Bank,                "Bank / M-Pesa",                  AccountType.Asset),
        (Acc.Cash,                "Cash on hand",                   AccountType.Asset),
        (Acc.Receivable,          "Accounts receivable — tenants",  AccountType.Asset),
        (Acc.DepositsHeld,        "Deposits held for tenants",      AccountType.Liability),
        (Acc.OwnerPayable,        "Owner payable",                  AccountType.Liability),
        (Acc.VatPayable,          "VAT payable",                    AccountType.Liability),
        (Acc.WhtPayable,          "WHT payable",                    AccountType.Liability),
        (Acc.RetainedEarnings,    "Retained earnings",              AccountType.Equity),
        (Acc.RentIncome,          "Rent income",                    AccountType.Income),
        (Acc.ServiceChargeIncome, "Service charge income",          AccountType.Income),
        (Acc.WaterIncome,         "Water income",                   AccountType.Income),
        (Acc.PenaltyIncome,       "Penalty income",                 AccountType.Income),
        (Acc.OtherIncome,         "Other charges income",           AccountType.Income),
        (Acc.BadDebt,             "Bad debt written off",           AccountType.Expense),
        (Acc.Repairs,             "Repairs & maintenance",          AccountType.Expense),
        (Acc.Utilities,           "Utilities",                      AccountType.Expense),
        (Acc.Admin,               "Administration",                 AccountType.Expense),
        (Acc.GeneralExpense,      "General expenses",               AccountType.Expense),
    };

    // The ledger page fires 4 reports at once; each used to create the same missing
    // accounts in parallel. One creator per process; a lost race (unique index on
    // TenantId+Code from another server) just reloads.
    private static readonly SemaphoreSlim ChartLock = new(1, 1);

    /// <summary>Creates any missing system accounts. Safe to call repeatedly and concurrently.</summary>
    private async Task<Dictionary<string, LedgerAccount>> EnsureChartAsync()
    {
        // Fast path: once a company's chart exists (every request after the first),
        // no lock at all. The lock is static, so it used to queue every ledger report
        // of EVERY company on the server behind each other.
        var existing = await _db.LedgerAccounts.ToListAsync();
        if (Chart.All(c => existing.Any(a => a.Code == c.Code)))
            return existing.GroupBy(a => a.Code).ToDictionary(g => g.Key, g => g.First());

        await ChartLock.WaitAsync();
        try
        {
            var have = await _db.LedgerAccounts.ToListAsync();
            var added = false;
            foreach (var (code, name, type) in Chart)
            {
                if (have.Any(a => a.Code == code)) continue;
                var acc = new LedgerAccount { Code = code, Name = name, Type = type, IsSystem = true };
                _db.LedgerAccounts.Add(acc);
                have.Add(acc);
                added = true;
            }
            if (added)
            {
                try { await _db.SaveChangesAsync(); }
                catch (DbUpdateException)
                {
                    foreach (var e in _db.ChangeTracker.Entries<LedgerAccount>().Where(e => e.State == EntityState.Added).ToList())
                        e.State = EntityState.Detached;
                    have = await _db.LedgerAccounts.ToListAsync();
                }
            }
            // Never crash the books over a duplicate: keep the oldest-created row per code.
            return have.GroupBy(a => a.Code).ToDictionary(g => g.Key, g => g.First());
        }
        finally { ChartLock.Release(); }
    }

    private static string ExpenseAccountFor(string category) => category.ToLower() switch
    {
        "repairs" or "maintenance" or "plumbing" or "electrical" => Acc.Repairs,
        "water" or "electricity" or "utilities" or "garbage" => Acc.Utilities,
        "salaries" or "admin" or "management" or "security" => Acc.Admin,
        _ => Acc.GeneralExpense,
    };

    private static string IncomeAccountFor(string chargeType) => chargeType switch
    {
        ChargeTypes.Rent => Acc.RentIncome,
        ChargeTypes.ServiceCharge => Acc.ServiceChargeIncome,
        ChargeTypes.Water => Acc.WaterIncome,
        ChargeTypes.Penalty => Acc.PenaltyIncome,
        ChargeTypes.Vat => Acc.VatPayable,          // tax collected for KRA — not income
        _ => Acc.OtherIncome,                       // custom charge types
    };

    [HttpGet("accounts")]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> Accounts()
    {
        var accs = await EnsureChartAsync();
        var sums = await SumsByAccountAsync(_db.JournalLines);
        return new
        {
            items = accs.Values.OrderBy(a => a.Code).Select(a =>
            {
                var (dr, cr, n) = sums.GetValueOrDefault(a.Id);
                // Assets/expenses are debit-natured; the rest are credit-natured.
                var natural = a.Type is AccountType.Asset or AccountType.Expense ? dr - cr : cr - dr;
                return new { a.Id, a.Code, a.Name, type = a.Type.ToString(), a.IsSystem, debits = dr, credits = cr, balanceKes = natural, entries = n };
            }),
        };
    }

    /// <summary>Debits, credits and line count per account, summed by the database.
    /// The reports used to load every journal line the company ever posted into memory.</summary>
    private static async Task<Dictionary<Guid, (decimal Dr, decimal Cr, int N)>> SumsByAccountAsync(IQueryable<JournalLine> q) =>
        (await q.GroupBy(l => l.AccountId)
            .Select(g => new { g.Key, Dr = g.Sum(l => l.Debit), Cr = g.Sum(l => l.Credit), N = g.Count() })
            .ToListAsync())
        .ToDictionary(x => x.Key, x => (x.Dr, x.Cr, x.N));

    // ── rebuild: derive the ledger from the documents we already hold ─────

    // ── Period close ──────────────────────────────────────────────────────

    /// <summary>
    /// The last 18 months with their open/closed state, so you can see at a
    /// glance which books are still moving and which are filed and frozen.
    /// </summary>
    [HttpGet("periods")]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> Periods()
    {
        var closed = await _db.AccountingPeriods.ToDictionaryAsync(x => x.Year * 100 + x.Month, x => x);
        var lines = await _db.JournalEntries
            .Select(e => new { e.EntryDate, Total = e.Lines.Sum(l => l.Debit) }).ToListAsync();

        var now = DateTime.UtcNow;
        var rows = Enumerable.Range(0, 18).Select(i =>
        {
            var d = new DateTime(now.Year, now.Month, 1).AddMonths(-i);
            var key = d.Year * 100 + d.Month;
            var p = closed.GetValueOrDefault(key);
            var monthly = lines.Where(l => l.EntryDate.Year == d.Year && l.EntryDate.Month == d.Month).ToList();
            return new
            {
                year = d.Year, month = d.Month,
                label = d.ToString("MMMM yyyy"),
                status = p?.Status ?? "Open",
                entries = monthly.Count,
                postedKes = monthly.Sum(m => m.Total),
                closedBy = p?.ClosedBy, closedAt = p?.ClosedAt, note = p?.Note,
                reopenedBy = p?.ReopenedBy, reopenReason = p?.ReopenReason,
            };
        }).ToList();

        return new { rows, closedCount = rows.Count(r => r.status == "Closed") };
    }

    public record ClosePeriod(int Year, int Month, string? Note);

    /// <summary>
    /// Close a month. Refuses if the books don't balance — you should never be
    /// able to freeze a period whose debits and credits disagree, because that
    /// discrepancy becomes permanent the moment you file on it. The balancing
    /// totals are snapshotted so you can prove later what the books said at close.
    /// </summary>
    [HttpPost("periods/close")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> ClosePeriodAsync(ClosePeriod dto)
    {
        if (dto.Month < 1 || dto.Month > 12) return BadRequest(new { error = "Month must be 1-12." });
        var start = new DateTime(dto.Year, dto.Month, 1, 0, 0, 0, DateTimeKind.Utc);
        if (start > DateTime.UtcNow) return BadRequest(new { error = "That month hasn't happened yet." });

        if (await IsClosedAsync(dto.Year, dto.Month))
            return Conflict(new { error = $"{start:MMMM yyyy} is already closed." });

        // Every prior month must be closed first — closing out of order leaves a
        // gap that lets a backdated entry slip into an earlier, already-filed month.
        var prev = start.AddMonths(-1);
        var hasEarlierActivity = await _db.JournalEntries.AnyAsync(e => e.EntryDate < start);
        if (hasEarlierActivity && !await IsClosedAsync(prev.Year, prev.Month))
            return Conflict(new { error = $"Close {prev:MMMM yyyy} first — closing out of order leaves an open month behind this one." });

        // The books must balance before they're frozen.
        var end = start.AddMonths(1);
        var lines = await _db.JournalLines
            .Where(l => l.Entry!.EntryDate >= start && l.Entry.EntryDate < end).ToListAsync();
        var dr = lines.Sum(l => l.Debit);
        var cr = lines.Sum(l => l.Credit);
        if (Math.Round(dr - cr, 2) != 0)
            return Conflict(new { error = $"{start:MMMM yyyy} doesn't balance — debits {dr:N2} vs credits {cr:N2}, off by {Math.Abs(dr - cr):N2}. Fix it before closing." });

        var actor = User.FindFirst("name")?.Value ?? "Unknown";
        _db.AccountingPeriods.Add(new AccountingPeriod
        {
            Year = dto.Year, Month = dto.Month, Status = "Closed",
            ClosedBy = actor, ClosedAt = DateTime.UtcNow,
            Note = string.IsNullOrWhiteSpace(dto.Note) ? null : dto.Note.Trim(),
            DebitsAtCloseKes = dr, CreditsAtCloseKes = cr,
        });
        Audit.Log(_db, new ClaimsActor(actor), "Period.Close", "AccountingPeriod", null,
            $"{start:MMMM yyyy} · {lines.Count} lines · KES {dr:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{start:MMMM yyyy} closed — {lines.Count} lines, KES {dr:N0} balanced. Nothing can post into it now." });
    }

    public record ReopenPeriod(int Year, int Month, string Reason);

    /// <summary>
    /// Reopen a closed month. Admin only and a reason is required: if the books
    /// behind a filed return are going to move, that needs a name against it.
    /// </summary>
    [HttpPost("periods/reopen")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> ReopenPeriodAsync(ReopenPeriod dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Reason))
            return BadRequest(new { error = "A reason is required — reopening a filed period needs a name against it." });

        var p = await _db.AccountingPeriods
            .FirstOrDefaultAsync(x => x.Year == dto.Year && x.Month == dto.Month && x.Status == "Closed");
        if (p is null) return NotFound(new { error = "That period isn't closed." });

        var actor = User.FindFirst("name")?.Value ?? "Unknown";
        p.Status = "Open";
        p.ReopenedBy = actor;
        p.ReopenedAt = DateTime.UtcNow;
        p.ReopenReason = dto.Reason.Trim();
        Audit.Log(_db, new ClaimsActor(actor), "Period.Reopen", "AccountingPeriod", p.Id,
            $"{new DateTime(dto.Year, dto.Month, 1):MMMM yyyy}: {dto.Reason.Trim()}");
        await _db.SaveChangesAsync();
        return Ok(new { message = $"{new DateTime(dto.Year, dto.Month, 1):MMMM yyyy} reopened. The close record is kept — reopening is on the audit trail." });
    }

    /// <summary>Is this month locked to posting?</summary>
    private async Task<bool> IsClosedAsync(int year, int month) =>
        await _db.AccountingPeriods.AnyAsync(x => x.Year == year && x.Month == month && x.Status == "Closed");

    [HttpPost("rebuild")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Rebuild()
    {
        // Rebuild deletes every derived entry and re-derives from source documents.
        // If any closed month would be rewritten, the books behind a filed return
        // would silently change — so it refuses rather than quietly reshaping history.
        var closed = await _db.AccountingPeriods.Where(x => x.Status == "Closed").ToListAsync();
        if (closed.Count > 0)
        {
            var earliest = closed.Min(c => new DateTime(c.Year, c.Month, 1));
            var affected = await _db.JournalEntries.AnyAsync(e => e.SourceKind != "Manual" && e.EntryDate < earliest.AddMonths(1));
            if (affected)
            {
                var latest = closed.OrderByDescending(c => c.Year).ThenByDescending(c => c.Month).First();
                return Conflict(new { error = $"Rebuild would rewrite entries inside closed periods (up to {new DateTime(latest.Year, latest.Month, 1):MMMM yyyy}). Reopen them first if that's really what you want." });
            }
        }

        var acc = await EnsureChartAsync();

        // Derived entries are replaced wholesale; manual ones survive untouched.
        var derived = await _db.JournalEntries.Where(e => e.SourceKind != "Manual").ToListAsync();
        var derivedIds = derived.Select(e => e.Id).ToList();
        var oldLines = await _db.JournalLines.Where(l => derivedIds.Contains(l.EntryId)).ToListAsync();
        _db.JournalLines.RemoveRange(oldLines);
        _db.JournalEntries.RemoveRange(derived);
        await _db.SaveChangesAsync();

        var units = await _db.Units.ToDictionaryAsync(u => u.Id, u => u);
        var entries = new List<JournalEntry>();
        int invoices = 0, payments = 0, expenses = 0, writeoffs = 0;

        // 1 · Invoices: Dr receivable, Cr the income account for each charge line.
        var invs = await _db.Invoices.Include(i => i.Lines).ToListAsync();
        foreach (var inv in invs)
        {
            var total = inv.Lines.Sum(l => l.Amount);
            if (total <= 0) continue;
            var ownerId = units.TryGetValue(inv.UnitId, out var iu) ? iu.OwnerId : null;
            var e = new JournalEntry
            {
                EntryDate = inv.IssuedAt, SourceKind = "Invoice", SourceId = inv.Id,
                Memo = $"Invoice {inv.Period} · {inv.UnitNumber} · {inv.TenantName}", Reference = inv.Period,
            };
            e.Lines.Add(new JournalLine { AccountId = acc[Acc.Receivable].Id, Debit = total, PropertyId = inv.PropertyId, OwnerId = ownerId, Memo = "Billed" });
            foreach (var grp in inv.Lines.GroupBy(l => IncomeAccountFor(l.ChargeType)))
                e.Lines.Add(new JournalLine { AccountId = acc[grp.Key].Id, Credit = grp.Sum(l => l.Amount), PropertyId = inv.PropertyId, OwnerId = ownerId, Memo = grp.First().ChargeType });
            entries.Add(e); invoices++;
        }

        // 2 · Payments: Dr bank, Cr receivable. Reversed payments never hit the
        //     bank, so they must NOT post — otherwise the ledger's cash overstates
        //     reality and stops reconciling with the dashboard's collected figure,
        //     which (correctly) excludes reversals.
        foreach (var p in await _db.Payments.Where(p => p.IsMatched && !p.IsReversed).ToListAsync())
        {
            if (p.Amount <= 0) continue;
            // The exact unit — by number, another building's "B-204" took the property/owner tag.
            var unit = p.UnitId is Guid puid ? units.GetValueOrDefault(puid) : null;
            var e = new JournalEntry
            {
                EntryDate = p.PaidAt, SourceKind = "Payment", SourceId = p.Id,
                Memo = $"Payment · {p.TenantName} · {p.UnitNumber}", Reference = p.Reference,
            };
            e.Lines.Add(new JournalLine { AccountId = acc[Acc.Bank].Id, Debit = p.Amount, PropertyId = unit?.PropertyId, OwnerId = unit?.OwnerId, Memo = p.Channel });
            e.Lines.Add(new JournalLine { AccountId = acc[Acc.Receivable].Id, Credit = p.Amount, PropertyId = unit?.PropertyId, OwnerId = unit?.OwnerId, Memo = "Settled" });
            entries.Add(e); payments++;
        }

        // 3 · Expenses: Dr the category account, Cr bank.
        foreach (var x in await _db.Expenses.Where(x => x.Status != "Draft").ToListAsync())
        {
            if (x.Amount <= 0) continue;
            var code = ExpenseAccountFor(x.Category);
            var e = new JournalEntry
            {
                EntryDate = x.IncurredAt, SourceKind = "Expense", SourceId = x.Id,
                Memo = $"{x.Category} · {x.Description}",
            };
            e.Lines.Add(new JournalLine { AccountId = acc[code].Id, Debit = x.Amount, PropertyId = x.PropertyId, Memo = x.Description });
            e.Lines.Add(new JournalLine { AccountId = acc[Acc.Bank].Id, Credit = x.Amount, PropertyId = x.PropertyId });
            entries.Add(e); expenses++;
        }

        // 4 · Approved write-offs: Dr bad debt, Cr receivable.
        var wos = await _db.WriteOffs.Where(w => w.Status == "Approved").ToListAsync();
        foreach (var w in wos)
        {
            var inv = invs.FirstOrDefault(i => i.Id == w.InvoiceId);
            var e = new JournalEntry
            {
                EntryDate = w.CreatedAt, SourceKind = "WriteOff", SourceId = w.Id,
                Memo = $"Write-off · {inv?.TenantName ?? "—"} · {w.Reason}",
            };
            e.Lines.Add(new JournalLine { AccountId = acc[Acc.BadDebt].Id, Debit = w.Amount, PropertyId = inv?.PropertyId, Memo = w.Reason });
            e.Lines.Add(new JournalLine { AccountId = acc[Acc.Receivable].Id, Credit = w.Amount, PropertyId = inv?.PropertyId });
            entries.Add(e); writeoffs++;
        }

        // The invariant: no entry may leave the ledger lopsided.
        var bad = entries.Where(e => Math.Round(e.Lines.Sum(l => l.Debit) - e.Lines.Sum(l => l.Credit), 2) != 0).ToList();
        if (bad.Count > 0)
            return StatusCode(500, new { error = $"{bad.Count} entries would not balance — nothing posted.", sample = bad.First().Memo });

        _db.JournalEntries.AddRange(entries);
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Ledger.Rebuild", "JournalEntry", null, $"{entries.Count} entries from {invoices} invoices, {payments} payments, {expenses} expenses, {writeoffs} write-offs");
        await _db.SaveChangesAsync();

        return Ok(new
        {
            message = $"Ledger rebuilt — {entries.Count} balanced entries posted.",
            entries = entries.Count, invoices, payments, expenses, writeoffs,
        });
    }

    // ── manual journal ───────────────────────────────────────────────────

    public record AccRow(string Code, string Name, decimal AmountKes);
    public record ManualLine(string AccountCode, decimal Debit, decimal Credit, Guid? PropertyId, string? Memo);
    public record ManualEntry(DateTime? Date, string Memo, string? Reference, List<ManualLine> Lines);

    [HttpPost("journal")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> PostManual(ManualEntry dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Memo)) return BadRequest(new { error = "A memo is required — an entry without a reason is a mystery later." });
        if (dto.Lines is null || dto.Lines.Count < 2) return BadRequest(new { error = "Double-entry needs at least two lines." });

        var acc = await EnsureChartAsync();
        foreach (var l in dto.Lines)
            if (!acc.ContainsKey(l.AccountCode)) return NotFound(new { error = $"No account with code {l.AccountCode}." });

        var dr = dto.Lines.Sum(l => l.Debit);
        var cr = dto.Lines.Sum(l => l.Credit);
        if (Math.Round(dr - cr, 2) != 0)
            return BadRequest(new { error = $"Debits ({dr:N2}) must equal credits ({cr:N2}). Off by {Math.Abs(dr - cr):N2}." });
        if (dr == 0) return BadRequest(new { error = "An entry of zero posts nothing." });

        // The lock: a filed month must stop moving. Without this, someone can
        // backdate a journal into a period you've already returned to URA.
        var when = dto.Date ?? DateTime.UtcNow;
        if (await IsClosedAsync(when.Year, when.Month))
            return Conflict(new { error = $"{when:MMMM yyyy} is closed. Post to an open period, or have an Admin reopen it with a reason." });

        var e = new JournalEntry
        {
            EntryDate = dto.Date ?? DateTime.UtcNow, Memo = dto.Memo.Trim(), Reference = dto.Reference,
            SourceKind = "Manual", PostedBy = User.FindFirst("name")?.Value ?? "Unknown",
        };
        foreach (var l in dto.Lines)
            e.Lines.Add(new JournalLine { AccountId = acc[l.AccountCode].Id, Debit = l.Debit, Credit = l.Credit, PropertyId = l.PropertyId, Memo = l.Memo });

        _db.JournalEntries.Add(e);
        Audit.Log(_db, new ClaimsActor(User.FindFirst("name")?.Value ?? "Unknown"),
            "Ledger.ManualEntry", "JournalEntry", e.Id, $"{dto.Memo} · KES {dr:N0}");
        await _db.SaveChangesAsync();
        return Ok(new { id = e.Id, message = $"Posted — KES {dr:N0} balanced across {dto.Lines.Count} lines." });
    }

    public record ReverseEntry(DateTime? Date, string Reason);

    /// <summary>
    /// Reverse a manual journal by posting its mirror image — every debit becomes a
    /// credit and vice versa, on a date you choose. The original is never edited or
    /// deleted: a book of account corrects by adding, so both entries stay visible
    /// and the audit trail reads as what actually happened.
    ///
    /// This is also how you correct a mistake inside a CLOSED month without
    /// reopening it: the original stays in the filed period, the reversal lands in
    /// the current open one.
    ///
    /// Only manual entries reverse here. Derived entries (invoices, payments,
    /// expenses) are regenerated from their source documents on every rebuild, so
    /// the fix belongs at the source — reverse the payment, void the invoice.
    /// The reversal is itself SourceKind "Manual" deliberately: rebuild deletes
    /// every non-manual entry, so any other kind would be silently wiped on the
    /// next rebuild while the original survived — an un-reversal nobody asked for.
    /// </summary>
    [HttpPost("journal/{id:guid}/reverse")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> ReverseManual(Guid id, ReverseEntry dto)
    {
        if (string.IsNullOrWhiteSpace(dto.Reason))
            return BadRequest(new { error = "A reason is required — it goes on the reversing entry." });

        var orig = await _db.JournalEntries.Include(x => x.Lines).FirstOrDefaultAsync(x => x.Id == id);
        if (orig is null) return NotFound(new { error = "Journal entry not found." });
        if (orig.SourceKind != "Manual")
            return BadRequest(new { error = $"This entry is generated from a {orig.SourceKind.ToLower()}. Correct the {orig.SourceKind.ToLower()} itself and the ledger follows on the next rebuild." });
        if (orig.SourceId is not null)
            return BadRequest(new { error = "This entry is itself a reversal. Post a fresh entry instead of reversing a reversal." });
        if (await _db.JournalEntries.AnyAsync(x => x.SourceKind == "Manual" && x.SourceId == id))
            return Conflict(new { error = "This entry has already been reversed." });

        var when = dto.Date ?? DateTime.UtcNow;
        if (when < orig.EntryDate)
            return BadRequest(new { error = "A reversal can't be dated before the entry it reverses." });
        if (await IsClosedAsync(when.Year, when.Month))
            return Conflict(new { error = $"{when:MMMM yyyy} is closed. Date the reversal in an open month." });

        var actor = User.FindFirst("name")?.Value ?? "Unknown";
        var r = new JournalEntry
        {
            EntryDate = when,
            Memo = $"Reversal of: {orig.Memo} — {dto.Reason.Trim()}",
            Reference = orig.Reference,
            SourceKind = "Manual",
            SourceId = orig.Id,          // the link that marks this as a reversal
            PostedBy = actor,
        };
        foreach (var l in orig.Lines)
            r.Lines.Add(new JournalLine
            {
                AccountId = l.AccountId, Debit = l.Credit, Credit = l.Debit,
                PropertyId = l.PropertyId, OwnerId = l.OwnerId, Memo = l.Memo,
            });

        _db.JournalEntries.Add(r);
        var total = orig.Lines.Sum(l => l.Debit);
        Audit.Log(_db, new ClaimsActor(actor), "Ledger.Reverse", "JournalEntry", orig.Id,
            $"Reversed \"{orig.Memo}\" (KES {total:N0}) on {when:dd MMM yyyy}: {dto.Reason.Trim()}");
        await _db.SaveChangesAsync();
        return Ok(new { id = r.Id, message = $"Reversed — KES {total:N0} mirrored on {when:dd MMM yyyy}. The original stays on the record." });
    }

    // ── reports ──────────────────────────────────────────────────────────

    [HttpGet("journal")]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> Journal([FromQuery] string? accountCode, [FromQuery] int take = 60)
    {
        var accs = await _db.LedgerAccounts.ToDictionaryAsync(a => a.Id, a => a);
        var q = _db.JournalEntries.Include(e => e.Lines).AsQueryable();
        if (!string.IsNullOrWhiteSpace(accountCode))
        {
            var acc = accs.Values.FirstOrDefault(a => a.Code == accountCode);
            if (acc is null) return new { items = Array.Empty<object>() };
            q = q.Where(e => e.Lines.Any(l => l.AccountId == acc.Id));
        }
        var entries = await q.OrderByDescending(e => e.EntryDate).ThenByDescending(e => e.CreatedAt).Take(Math.Clamp(take, 1, 200)).ToListAsync();
        // Queried separately, not from the page: the reversal may be newer than
        // the 60 entries shown, and the UI must still know not to offer "Reverse".
        var reversedIds = (await _db.JournalEntries.Where(x => x.SourceKind == "Manual" && x.SourceId != null)
            .Select(x => x.SourceId!.Value).ToListAsync()).ToHashSet();
        return new
        {
            items = entries.Select(e => new
            {
                e.Id, date = e.EntryDate, e.Memo, e.Reference, source = e.SourceKind, e.PostedBy,
                isReversal = e.SourceKind == "Manual" && e.SourceId != null,
                isReversed = reversedIds.Contains(e.Id),
                totalKes = e.Lines.Sum(l => l.Debit),
                lines = e.Lines.Select(l => new
                {
                    account = accs.TryGetValue(l.AccountId, out var a) ? $"{a.Code} · {a.Name}" : "—",
                    code = accs.TryGetValue(l.AccountId, out var a2) ? a2.Code : "",
                    l.Debit, l.Credit, l.Memo,
                }),
            }),
        };
    }

    /// <summary>Trial balance. If total debits ≠ total credits, something is wrong
    /// with the ledger itself — not with the report.</summary>
    [HttpGet("trial-balance")]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> TrialBalance([FromQuery] string? asOf)
    {
        var accs = await EnsureChartAsync();

        // As-of lets you reproduce the trial balance you filed on. Without it the
        // TB always shows today, so a month later you can't tie your return back
        // to the books — the single most common thing an accountant needs to do.
        DateTime? cutoff = null;
        if (!string.IsNullOrWhiteSpace(asOf) &&
            DateTime.TryParse(asOf, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out var d))
            cutoff = d.Date.AddDays(1);   // inclusive of the whole as-of day

        var q = _db.JournalLines.AsQueryable();
        if (cutoff is DateTime c) q = q.Where(l => l.Entry!.EntryDate < c);
        var sums = await SumsByAccountAsync(q);

        var rows = accs.Values.OrderBy(a => a.Code).Select(a =>
        {
            var (dr, cr, _) = sums.GetValueOrDefault(a.Id);
            return new { a.Code, a.Name, type = a.Type.ToString(), debits = dr, credits = cr };
        }).Where(r => r.debits != 0 || r.credits != 0).ToList();

        var td = rows.Sum(r => r.debits); var tc = rows.Sum(r => r.credits);
        return new
        {
            rows, totalDebits = td, totalCredits = tc,
            balanced = Math.Round(td - tc, 2) == 0,
            differenceKes = Math.Round(td - tc, 2),
        };
    }

    /// <summary>Profit &amp; loss, sliceable by property or owner — the report a
    /// landlord actually asks for.</summary>
    [HttpGet("pnl")]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> Pnl([FromQuery] DateTime? from, [FromQuery] DateTime? to,
                                  [FromQuery] Guid? propertyId, [FromQuery] Guid? ownerId)
    {
        var f = from ?? new DateTime(DateTime.UtcNow.Year, 1, 1);
        var t = to ?? DateTime.UtcNow;
        var accs = await EnsureChartAsync();
        var byId = accs.Values.ToDictionary(a => a.Id, a => a);

        var entries = await _db.JournalEntries.Include(e => e.Lines)
            .Where(e => e.EntryDate >= f && e.EntryDate <= t).ToListAsync();
        // Income and receivable lines carry an OwnerId. Expenses do NOT — nobody
        // books "Grace's share of the roof"; a cost belongs to a PROPERTY. So a
        // naive owner filter silently drops every expense and reports a 100%
        // margin. Apportion instead: each property's costs are split by the
        // owner's share of that property's units.
        var share = new Dictionary<Guid, decimal>();
        if (ownerId is Guid oShare)
        {
            var units = await _db.Units.Select(u => new { u.PropertyId, u.OwnerId }).ToListAsync();
            foreach (var g in units.GroupBy(u => u.PropertyId))
            {
                var mine = g.Count(u => u.OwnerId == oShare);
                if (mine > 0) share[g.Key] = (decimal)mine / g.Count();
            }
        }

        var lines = new List<(Guid AccountId, decimal Debit, decimal Credit)>();
        foreach (var l in entries.SelectMany(e => e.Lines))
        {
            if (propertyId != null && l.PropertyId != propertyId) continue;
            var w = 1m;
            if (ownerId != null)
            {
                if (l.OwnerId == ownerId) w = 1m;
                else if (l.OwnerId == null && l.PropertyId is Guid lp && share.TryGetValue(lp, out var sh)) w = sh;
                else continue;   // another owner's line, or an unattributable one
            }
            lines.Add((l.AccountId, l.Debit * w, l.Credit * w));
        }

        object Section(AccountType type) => accs.Values.Where(a => a.Type == type).OrderBy(a => a.Code)
            .Select(a =>
            {
                var mine = lines.Where(l => l.AccountId == a.Id).ToList();
                var amt = type == AccountType.Income ? mine.Sum(l => l.Credit) - mine.Sum(l => l.Debit)
                                                     : mine.Sum(l => l.Debit) - mine.Sum(l => l.Credit);
                return new { a.Code, a.Name, amountKes = amt };
            }).Where(r => r.amountKes != 0).ToList();

        decimal Total(AccountType type) => lines.Where(l => byId.TryGetValue(l.AccountId, out var a) && a.Type == type)
            .Sum(l => type == AccountType.Income ? l.Credit - l.Debit : l.Debit - l.Credit);

        var income = Total(AccountType.Income);
        var expense = Total(AccountType.Expense);
        var prop = propertyId is Guid pid ? await _db.Properties.FirstOrDefaultAsync(p => p.Id == pid) : null;
        var owner = ownerId is Guid oid ? await _db.Owners.FirstOrDefaultAsync(o => o.Id == oid) : null;

        return new
        {
            from = f, to = t,
            scope = prop?.Name ?? owner?.FullName ?? "Whole portfolio",
            basis = ownerId == null ? null
                : "Property costs are apportioned to this owner by their share of each property's units.",
            income = Section(AccountType.Income),
            expenses = Section(AccountType.Expense),
            totalIncomeKes = income, totalExpensesKes = expense,
            netKes = income - expense,
            marginPct = income == 0 ? 0 : Math.Round((income - expense) / income * 100, 1),
        };
    }

    [HttpGet("balance-sheet")]
    [Authorize(Roles = Rbac.FinanceOversight)]
    public async Task<object> BalanceSheet([FromQuery] DateTime? asOf)
    {
        var t = asOf ?? DateTime.UtcNow;
        var accs = await EnsureChartAsync();
        var sums = await SumsByAccountAsync(_db.JournalLines.Where(l => l.Entry!.EntryDate <= t));
        decimal Amt(LedgerAccount a, AccountType type)
        {
            var (dr, cr, _) = sums.GetValueOrDefault(a.Id);
            return type is AccountType.Asset ? dr - cr : cr - dr;
        }

        List<AccRow> Section(AccountType type) => accs.Values.Where(a => a.Type == type).OrderBy(a => a.Code)
            .Select(a => new AccRow(a.Code, a.Name, Amt(a, type))).Where(r => r.AmountKes != 0).ToList();

        decimal Sum(AccountType type) => accs.Values.Where(a => a.Type == type).Sum(a => Amt(a, type));

        var assets = Sum(AccountType.Asset);
        var liabilities = Sum(AccountType.Liability);
        var equity = Sum(AccountType.Equity);
        var income = Sum(AccountType.Income);
        // Sum() returns credits-minus-debits for non-assets, so an expense account
        // comes back negative; flipping it gives a POSITIVE cost figure...
        var expense = Sum(AccountType.Expense) * -1;
        // ...which must therefore be SUBTRACTED. Adding it inflated retained
        // earnings by twice the costs and broke the balance check.
        var retained = income - expense;               // profit not yet closed to equity

        return new
        {
            asOf = t,
            assets = Section(AccountType.Asset), totalAssetsKes = assets,
            liabilities = Section(AccountType.Liability), totalLiabilitiesKes = liabilities,
            equityKes = equity, retainedProfitKes = retained,
            checkKes = Math.Round(assets - (liabilities + equity + retained), 2),
            balanced = Math.Round(assets - (liabilities + equity + retained), 2) == 0,
        };
    }
}
