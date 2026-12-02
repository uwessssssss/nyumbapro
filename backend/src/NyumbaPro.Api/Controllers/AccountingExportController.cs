using System.Globalization;
using System.Text;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// Get the books OUT — into whatever the accountant already runs. Every finance
/// team asks "can I get this into QuickBooks / Xero?" in the first meeting, and
/// because NyumbaPro keeps a real double-entry ledger, the answer is a clean
/// export rather than a re-key.
///
///   • IIF  — QuickBooks Desktop's native import format (accounts + journal).
///   • CSV  — a generic journal Xero, Sage, Zoho and Excel all ingest.
///   • XLSX — a formatted workbook for review or a manual import.
///
/// All three read the same journal the ledger already computes, so the export
/// reconciles with the trial balance rather than telling a new story.
/// </summary>
[ApiController]
[Route("api/export/accounting")]
[Tags("AccountingExport")]
[Authorize(Roles = Rbac.Finance)]
public class AccountingExportController : ControllerBase
{
    private readonly AppDbContext _db;
    public AccountingExportController(AppDbContext db) => _db = db;

    private static string Inv(FormattableString s) => FormattableString.Invariant(s);
    private static readonly CultureInfo Ci = CultureInfo.InvariantCulture;

    // QuickBooks account-type words, mapped from our AccountType.
    private static string QbType(AccountType t) => t switch
    {
        AccountType.Asset => "OCASSET",
        AccountType.Liability => "OCLIAB",
        AccountType.Equity => "EQUITY",
        AccountType.Income => "INC",
        AccountType.Expense => "EXP",
        _ => "OCASSET",
    };

    private async Task<(List<LedgerAccount> accs, List<JournalEntry> entries)> LoadAsync(DateTime? from, DateTime? to)
    {
        var accs = await _db.LedgerAccounts.OrderBy(a => a.Code).ToListAsync();
        var q = _db.JournalEntries.Include(e => e.Lines).AsQueryable();
        if (from is DateTime f) q = q.Where(e => e.EntryDate >= f);
        if (to is DateTime t) q = q.Where(e => e.EntryDate <= t);
        var entries = await q.OrderBy(e => e.EntryDate).ThenBy(e => e.CreatedAt).ToListAsync();
        return (accs, entries);
    }

    // ── QuickBooks Desktop IIF ────────────────────────────────────────────

    /// <summary>
    /// QuickBooks Desktop .IIF — tab-delimited, with an account list then one
    /// balanced TRNS/SPL block per journal entry. Import via File → Utilities →
    /// Import → IIF Files.
    /// </summary>
    [HttpGet("quickbooks-iif")]
    public async Task<IActionResult> QuickBooksIif([FromQuery] DateTime? from, [FromQuery] DateTime? to)
    {
        var (accs, entries) = await LoadAsync(from, to);
        var byId = accs.ToDictionary(a => a.Id, a => a);
        var sb = new StringBuilder();

        // 1 · account list
        sb.AppendLine("!ACCNT\tNAME\tACCNTTYPE");
        foreach (var a in accs)
            sb.AppendLine(Inv($"ACCNT\t{a.Code} {a.Name}\t{QbType(a.Type)}"));

        // 2 · transactions — headers first, then rows (IIF requires this order)
        sb.AppendLine("!TRNS\tTRNSTYPE\tDATE\tACCNT\tAMOUNT\tMEMO");
        sb.AppendLine("!SPL\tTRNSTYPE\tDATE\tACCNT\tAMOUNT\tMEMO");
        sb.AppendLine("!ENDTRNS");

        foreach (var e in entries)
        {
            if (e.Lines.Count == 0) continue;
            // QuickBooks models a journal as: first line = TRNS, rest = SPL, and
            // the SPL amounts are the NEGATED opposite side so the block nets to
            // zero. We put the largest debit line first as the TRNS anchor.
            var ordered = e.Lines.OrderByDescending(l => l.Debit).ToList();
            var head = ordered[0];
            string Acc(Guid id) => byId.TryGetValue(id, out var a) ? $"{a.Code} {a.Name}" : "Uncategorised";
            string Amt(decimal d, decimal c) => (d - c).ToString("0.00", Ci);
            var date = e.EntryDate.ToString("MM/dd/yyyy", Ci);
            var memo = (e.Memo ?? "").Replace('\t', ' ');

            sb.AppendLine(Inv($"TRNS\tGENERAL JOURNAL\t{date}\t{Acc(head.AccountId)}\t{Amt(head.Debit, head.Credit)}\t{memo}"));
            foreach (var l in ordered.Skip(1))
                sb.AppendLine(Inv($"SPL\tGENERAL JOURNAL\t{date}\t{Acc(l.AccountId)}\t{Amt(l.Debit, l.Credit)}\t{(l.Memo ?? memo).Replace('\t', ' ')}"));
            sb.AppendLine("ENDTRNS");
        }

        var bytes = Encoding.UTF8.GetBytes(sb.ToString());
        return File(bytes, "application/octet-stream", $"nyumbapro-quickbooks-{Stamp(from, to)}.iif");
    }

    // ── generic journal CSV (Xero / Sage / Zoho / Excel) ──────────────────

    /// <summary>
    /// One row per journal LINE — Date, Journal, Account code, Account name,
    /// Debit, Credit, Memo, Reference, Source. This is the shape Xero's manual
    /// journal import, Sage, Zoho Books and a plain spreadsheet all accept.
    /// </summary>
    [HttpGet("journal-csv")]
    public async Task<IActionResult> JournalCsv([FromQuery] DateTime? from, [FromQuery] DateTime? to)
    {
        var (accs, entries) = await LoadAsync(from, to);
        var byId = accs.ToDictionary(a => a.Id, a => a);
        var sb = new StringBuilder();
        sb.AppendLine("Date,JournalNo,AccountCode,AccountName,Debit,Credit,Memo,Reference,Source");

        int no = 0;
        foreach (var e in entries)
        {
            no++;
            foreach (var l in e.Lines)
            {
                var a = byId.GetValueOrDefault(l.AccountId);
                sb.Append(e.EntryDate.ToString("yyyy-MM-dd", Ci)).Append(',')
                  .Append("JE-").Append(no.ToString("0000", Ci)).Append(',')
                  .Append(Csv(a?.Code ?? "")).Append(',')
                  .Append(Csv(a?.Name ?? "Uncategorised")).Append(',')
                  .Append(l.Debit.ToString("0.00", Ci)).Append(',')
                  .Append(l.Credit.ToString("0.00", Ci)).Append(',')
                  .Append(Csv(l.Memo ?? e.Memo ?? "")).Append(',')
                  .Append(Csv(e.Reference ?? "")).Append(',')
                  .Append(Csv(e.SourceKind))
                  .AppendLine();
            }
        }

        return File(Encoding.UTF8.GetBytes(sb.ToString()), "text/csv", $"nyumbapro-journal-{Stamp(from, to)}.csv");
    }

    // ── formatted XLSX ────────────────────────────────────────────────────

    /// <summary>A formatted workbook: a chart-of-accounts sheet and a journal sheet.</summary>
    [HttpGet("workbook-xlsx")]
    public async Task<IActionResult> WorkbookXlsx([FromQuery] DateTime? from, [FromQuery] DateTime? to)
    {
        var (accs, entries) = await LoadAsync(from, to);
        var byId = accs.ToDictionary(a => a.Id, a => a);
        using var wb = new XLWorkbook();

        // Sheet 1 — chart of accounts with balances
        var lineList = entries.SelectMany(e => e.Lines).ToList();
        var s1 = wb.AddWorksheet("Chart of Accounts");
        s1.Cell(1, 1).Value = "Code"; s1.Cell(1, 2).Value = "Account"; s1.Cell(1, 3).Value = "Type";
        s1.Cell(1, 4).Value = "Debits"; s1.Cell(1, 5).Value = "Credits"; s1.Cell(1, 6).Value = "Balance (KES)";
        s1.Range(1, 1, 1, 6).Style.Font.Bold = true;
        s1.Range(1, 1, 1, 6).Style.Fill.BackgroundColor = XLColor.FromHtml("#0B5C55");
        s1.Range(1, 1, 1, 6).Style.Font.FontColor = XLColor.White;
        int r = 2;
        foreach (var a in accs)
        {
            var mine = lineList.Where(l => l.AccountId == a.Id).ToList();
            var dr = mine.Sum(l => l.Debit); var cr = mine.Sum(l => l.Credit);
            var bal = a.Type is AccountType.Asset or AccountType.Expense ? dr - cr : cr - dr;
            s1.Cell(r, 1).Value = a.Code; s1.Cell(r, 2).Value = a.Name; s1.Cell(r, 3).Value = a.Type.ToString();
            s1.Cell(r, 4).Value = dr; s1.Cell(r, 5).Value = cr; s1.Cell(r, 6).Value = bal;
            r++;
        }
        s1.Columns(4, 6).Style.NumberFormat.Format = "#,##0.00";
        s1.Columns().AdjustToContents();

        // Sheet 2 — the journal, one row per line
        var s2 = wb.AddWorksheet("Journal");
        var heads = new[] { "Date", "Journal", "Code", "Account", "Debit", "Credit", "Memo", "Reference", "Source" };
        for (int c = 0; c < heads.Length; c++) s2.Cell(1, c + 1).Value = heads[c];
        s2.Range(1, 1, 1, heads.Length).Style.Font.Bold = true;
        s2.Range(1, 1, 1, heads.Length).Style.Fill.BackgroundColor = XLColor.FromHtml("#0B5C55");
        s2.Range(1, 1, 1, heads.Length).Style.Font.FontColor = XLColor.White;
        int rr = 2, jn = 0;
        foreach (var e in entries)
        {
            jn++;
            foreach (var l in e.Lines)
            {
                var a = byId.GetValueOrDefault(l.AccountId);
                s2.Cell(rr, 1).Value = e.EntryDate;
                s2.Cell(rr, 1).Style.DateFormat.Format = "yyyy-mm-dd";
                s2.Cell(rr, 2).Value = $"JE-{jn:0000}";
                s2.Cell(rr, 3).Value = a?.Code ?? "";
                s2.Cell(rr, 4).Value = a?.Name ?? "Uncategorised";
                s2.Cell(rr, 5).Value = l.Debit;
                s2.Cell(rr, 6).Value = l.Credit;
                s2.Cell(rr, 7).Value = l.Memo ?? e.Memo ?? "";
                s2.Cell(rr, 8).Value = e.Reference ?? "";
                s2.Cell(rr, 9).Value = e.SourceKind;
                rr++;
            }
        }
        s2.Columns(5, 6).Style.NumberFormat.Format = "#,##0.00";
        s2.Columns().AdjustToContents();

        using var ms = new MemoryStream();
        wb.SaveAs(ms);
        return File(ms.ToArray(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            $"nyumbapro-books-{Stamp(from, to)}.xlsx");
    }

    /// <summary>A quick JSON preview so the UI can show what an export will contain.</summary>
    [HttpGet("preview")]
    public async Task<object> Preview([FromQuery] DateTime? from, [FromQuery] DateTime? to)
    {
        var (accs, entries) = await LoadAsync(from, to);
        var lines = entries.SelectMany(e => e.Lines).ToList();
        return new
        {
            from, to,
            accounts = accs.Count,
            entries = entries.Count,
            lines = lines.Count,
            totalDebits = lines.Sum(l => l.Debit),
            totalCredits = lines.Sum(l => l.Credit),
            balanced = Math.Round(lines.Sum(l => l.Debit) - lines.Sum(l => l.Credit), 2) == 0,
            earliest = entries.Count > 0 ? entries.Min(e => e.EntryDate) : (DateTime?)null,
            latest = entries.Count > 0 ? entries.Max(e => e.EntryDate) : (DateTime?)null,
        };
    }

    private static string Stamp(DateTime? from, DateTime? to)
    {
        var a = from?.ToString("yyyyMMdd", Ci) ?? "all";
        var b = to?.ToString("yyyyMMdd", Ci) ?? DateTime.UtcNow.ToString("yyyyMMdd", Ci);
        return $"{a}-{b}";
    }

    // Minimal RFC-4180 CSV escaping.
    private static string Csv(string v)
    {
        if (string.IsNullOrEmpty(v)) return "";
        var needs = v.Contains(',') || v.Contains('"') || v.Contains('\n') || v.Contains('\r');
        v = v.Replace("\"", "\"\"");
        return needs ? $"\"{v}\"" : v;
    }
}
