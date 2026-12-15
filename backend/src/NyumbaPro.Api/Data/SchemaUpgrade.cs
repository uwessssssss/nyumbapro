using Microsoft.EntityFrameworkCore;

namespace NyumbaPro.Api.Data;

/// <summary>
/// Used ONCE per database by DatabaseBootstrap, when adopting a database that was
/// created by the old EnsureCreated() (before EF migrations, Dec 2026).
///
/// EnsureCreated() builds the schema once, on an EMPTY database, and never touches it
/// again. So a database created before a model change is missing the new columns and
/// indexes, and the first query that needs them crashes. Every statement here is
/// idempotent (IF NOT EXISTS) and safe to run on every start.
///
/// New schema changes do NOT go here — add a migration:
///   dotnet ef migrations add &lt;Name&gt; -o Data/Migrations
/// </summary>
public static class SchemaUpgrade
{
    private static readonly (string Name, string Sql)[] Steps =
    {
        // 2026-12-03 · subscription payment claims
        ("Subscriptions.PaymentReference", "ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PaymentReference\" text NULL"),
        ("Subscriptions.PaymentClaimedAt", "ALTER TABLE \"Subscriptions\" ADD COLUMN IF NOT EXISTS \"PaymentClaimedAt\" timestamp with time zone NULL"),

        // 2026-12-02 · lookups used by statements, balances, credits
        ("IX_Payments_TenantRecordId", "CREATE INDEX IF NOT EXISTS \"IX_Payments_TenantRecordId\" ON \"Payments\" (\"TenantRecordId\")"),
        ("IX_CreditNotes_InvoiceId",   "CREATE INDEX IF NOT EXISTS \"IX_CreditNotes_InvoiceId\" ON \"CreditNotes\" (\"InvoiceId\")"),
        ("IX_WriteOffs_InvoiceId",     "CREATE INDEX IF NOT EXISTS \"IX_WriteOffs_InvoiceId\" ON \"WriteOffs\" (\"InvoiceId\")"),

        // 2026-12-02 · no double billing / no double-credited M-Pesa retries.
        // These fail if duplicates ALREADY exist — logged, not fatal: clean the
        // duplicates (query in the log line) and restart.
        ("IX_Invoices_UnitId_Period (unique)",
         "CREATE UNIQUE INDEX IF NOT EXISTS \"IX_Invoices_UnitId_Period\" ON \"Invoices\" (\"UnitId\", \"Period\")"),
        ("IX_MpesaTransactions_TenantId_TransId (unique)",
         "CREATE UNIQUE INDEX IF NOT EXISTS \"IX_MpesaTransactions_TenantId_TransId\" ON \"MpesaTransactions\" (\"TenantId\", \"TransId\")"),
    };

    public static void Apply(AppDbContext db, ILogger log)
    {
        foreach (var (name, sql) in Steps)
        {
            try { db.Database.ExecuteSqlRaw(sql); }
            catch (Exception ex)
            {
                log.LogError(ex, "Schema upgrade step {Step} failed. If it is a unique index, find duplicates first, e.g. " +
                    "SELECT \"UnitId\",\"Period\",count(*) FROM \"Invoices\" GROUP BY 1,2 HAVING count(*)>1;", name);
            }
        }
    }
}
