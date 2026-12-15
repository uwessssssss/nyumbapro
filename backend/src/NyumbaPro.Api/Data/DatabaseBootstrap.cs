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
        if (pending.Count > 0) log.LogInformation("Applying migrations: {Migrations}", string.Join(", ", pending));
        db.Database.Migrate();
    }

    private static bool Exists(AppDbContext db, string table) =>
        db.Database.SqlQueryRaw<bool>("SELECT to_regclass({0}) IS NOT NULL AS \"Value\"", $"\"{table}\"").AsEnumerable().First();
}
