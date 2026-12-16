using Microsoft.EntityFrameworkCore;

namespace NyumbaPro.Api.Data;

/// <summary>
/// Brings the database to the latest EF migration on startup.
///
/// Databases created before Dec 2026 were built by EnsureCreated(): they have all the
/// tables but no "__EFMigrationsHistory", so a plain Migrate() would try to CREATE
/// tables that exist and crash. Those are adopted once: patch them to the Initial
/// schema (SchemaUpgrade), record Initial as applied, then migrate normally.
///
/// Future schema change (on your machine, then commit the files):
///   cd backend/src/NyumbaPro.Api && dotnet ef migrations add &lt;Name&gt; -o Data/Migrations
/// </summary>
public static class DatabaseBootstrap
{
    private const string Baseline = "20261215090126_Initial";
    private const string EfVersion = "8.0.6";

    public static void Migrate(AppDbContext db, ILogger log)
    {
        var hasHistory = Exists(db, "__EFMigrationsHistory");
        var hasTables = Exists(db, "Subscriptions");

        if (!hasHistory && hasTables)
        {
            log.LogWarning("Adopting a pre-migration database: patching schema and recording {Baseline} as applied.", Baseline);
            SchemaUpgrade.Apply(db, log);
            db.Database.ExecuteSqlRaw(
                "CREATE TABLE IF NOT EXISTS \"__EFMigrationsHistory\" (\"MigrationId\" varchar(150) NOT NULL PRIMARY KEY, \"ProductVersion\" varchar(32) NOT NULL)");
            db.Database.ExecuteSqlRaw(
                "INSERT INTO \"__EFMigrationsHistory\" (\"MigrationId\",\"ProductVersion\") VALUES ({0},{1}) ON CONFLICT DO NOTHING",
                Baseline, EfVersion);
        }

        var pending = db.Database.GetPendingMigrations().ToList();
        if (pending.Count > 0)
        {
            log.LogInformation("Applying migrations: {Migrations}", string.Join(", ", pending));
            if (hasTables) DedupeUnitNumbers(db, log);   // or the unique (property, unit number) index can't be built
        }
        db.Database.Migrate();
        BackfillUnitIds(db, log);
    }

    /// <summary>Two units with the same number in ONE building: rename the later ones
    /// "B-204 (2)" so the unique index can exist. Logged so someone can tidy them.</summary>
    private static void DedupeUnitNumbers(AppDbContext db, ILogger log)
    {
        var n = db.Database.ExecuteSqlRaw(@"
            WITH d AS (SELECT ""Id"", row_number() OVER (PARTITION BY ""TenantId"", ""PropertyId"", upper(""UnitNumber"") ORDER BY ""Id"") AS rn FROM ""Units"")
            UPDATE ""Units"" u SET ""UnitNumber"" = u.""UnitNumber"" || ' (' || d.rn || ')' FROM d WHERE u.""Id"" = d.""Id"" AND d.rn > 1");
        if (n > 0) log.LogWarning("Renamed {Count} duplicate unit number(s) within the same property to '<number> (n)'. Review them under Units.", n);
    }

    /// <summary>Payments / repair requests saved before UnitId existed: tenant + unit
    /// number identifies the unit (the number alone does not). Idempotent.</summary>
    private static void BackfillUnitIds(AppDbContext db, ILogger log)
    {
        foreach (var table in new[] { "Payments", "MaintenanceRequests" })
        {
            // table is one of two constants above — not user input.
            var sql = $@"
                UPDATE ""{table}"" t SET ""UnitId"" = s.""UnitId"" FROM (
                    SELECT DISTINCT ON (x.""Id"") x.""Id"" AS rid, l.""UnitId""
                    FROM ""{table}"" x
                    JOIN ""Leases"" l ON l.""LeaseTenantId"" = x.""TenantRecordId""
                    JOIN ""Units"" u ON u.""Id"" = l.""UnitId"" AND upper(u.""UnitNumber"") = upper(x.""UnitNumber"")
                    WHERE x.""UnitId"" IS NULL
                    ORDER BY x.""Id"", l.""IsActive"" DESC) s
                WHERE t.""Id"" = s.rid";
            var n = db.Database.ExecuteSqlRaw(sql);
            if (n > 0) log.LogInformation("Linked {Count} {Table} row(s) to their exact unit.", n, table);
        }
    }

    private static bool Exists(AppDbContext db, string table) =>
        db.Database.SqlQueryRaw<bool>("SELECT to_regclass({0}) IS NOT NULL AS \"Value\"", $"\"{table}\"").AsEnumerable().First();
}
