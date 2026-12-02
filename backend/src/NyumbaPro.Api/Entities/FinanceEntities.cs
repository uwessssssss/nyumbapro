namespace NyumbaPro.Api.Entities;

// ═══════════════════════════════════════════════════════════════════════
// FILES — KYC IDs, lease PDFs, inspection photos, receipts.
// ═══════════════════════════════════════════════════════════════════════

/// <summary>
/// A stored file. Bytes live in the row because this demo runs on EF InMemory;
/// in production Data moves to S3/R2 and this row keeps the key. Everything
/// else — the tenant filter, the audit, the API — stays identical.
/// </summary>
public class Attachment : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string EntityKind { get; set; } = "";   // Tenant | Unit | Property | Inspection | Maintenance | Lease | Expense
    public Guid EntityId { get; set; }
    public string Category { get; set; } = "Document";  // KYC | Lease | Photo | Receipt | Document
    public string FileName { get; set; } = "";
    public string ContentType { get; set; } = "application/octet-stream";
    public long SizeBytes { get; set; }
    public byte[] Data { get; set; } = Array.Empty<byte>();
    public string UploadedBy { get; set; } = "";
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
}

// ═══════════════════════════════════════════════════════════════════════
// GENERAL LEDGER — double-entry. Every shilling has two sides.
// ═══════════════════════════════════════════════════════════════════════

public enum AccountType { Asset, Liability, Equity, Income, Expense }

/// <summary>A line in the chart of accounts.</summary>
public class LedgerAccount : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Code { get; set; } = "";         // "1100"
    public string Name { get; set; } = "";         // "Accounts Receivable — Tenants"
    public AccountType Type { get; set; }
    public bool IsSystem { get; set; }             // seeded accounts the posting rules rely on
}

/// <summary>
/// One balanced transaction. SourceKind/SourceId tie it back to the document
/// it came from, so a rebuild can replace derived entries without touching
/// anything a human posted by hand.
/// </summary>
public class JournalEntry : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public DateTime EntryDate { get; set; } = DateTime.UtcNow;
    public string Memo { get; set; } = "";
    public string? Reference { get; set; }
    public string SourceKind { get; set; } = "Manual";   // Invoice | Payment | Expense | WriteOff | Manual
    public Guid? SourceId { get; set; }
    public string PostedBy { get; set; } = "system";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<JournalLine> Lines { get; set; } = new();
}

/// <summary>
/// One side of a transaction. PropertyId/OwnerId are what make a per-property
/// and per-owner P&amp;L possible without a second reporting system.
/// </summary>
public class JournalLine : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid EntryId { get; set; }
    public JournalEntry? Entry { get; set; }
    public Guid AccountId { get; set; }
    public decimal Debit { get; set; }
    public decimal Credit { get; set; }
    public Guid? PropertyId { get; set; }
    public Guid? OwnerId { get; set; }
    public string? Memo { get; set; }
}

/// <summary>The account codes the posting rules depend on.</summary>
public static class Acc
{
    public const string Bank = "1000";
    public const string Cash = "1010";
    public const string Receivable = "1100";
    public const string DepositsHeld = "2000";
    public const string OwnerPayable = "2100";
    public const string VatPayable = "2200";
    public const string WhtPayable = "2300";
    public const string RetainedEarnings = "3000";
    public const string RentIncome = "4000";
    public const string ServiceChargeIncome = "4010";
    public const string WaterIncome = "4020";
    public const string PenaltyIncome = "4030";
    public const string OtherIncome = "4040";
    public const string BadDebt = "5000";
    public const string Repairs = "5100";
    public const string Utilities = "5200";
    public const string Admin = "5300";
    public const string GeneralExpense = "5400";
}

// ═══════════════════════════════════════════════════════════════════════
// BANK RECONCILIATION — does the ledger agree with the bank?
// ═══════════════════════════════════════════════════════════════════════

/// <summary>
/// One row of an imported bank/M-Pesa statement. The truth against which our
/// records are checked — never edited, only matched or set aside.
/// </summary>
public class BankStatementLine : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public DateTime StatementDate { get; set; }
    public string Description { get; set; } = "";
    public string Reference { get; set; } = "";
    public decimal Amount { get; set; }
    public string Direction { get; set; } = "In";        // In | Out
    public string Status { get; set; } = "Unmatched";    // Unmatched | Matched | Ignored
    public Guid? MatchedPaymentId { get; set; }
    public string? MatchNote { get; set; }               // how it matched — auto by ref, by amount+date, or by hand
    public DateTime ImportedAt { get; set; } = DateTime.UtcNow;
}
