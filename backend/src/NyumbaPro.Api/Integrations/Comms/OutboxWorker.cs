using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Tenancy;

namespace NyumbaPro.Api.Integrations.Comms;

/// <summary>
/// Sends what <see cref="Messaging.QueueSms"/> put in the outbox. Every few seconds it
/// picks up Queued messages that have never been tried (Attempts = 0), one company at
/// a time, and sends them through the same <see cref="Messaging.RetryAsync"/> path as a
/// manual retry, so the outbox shows Sent / Simulated / Failed exactly as before.
///
/// Single instance: the server runs one API process. If you ever run two, claim rows
/// first (UPDATE ... SET "Status" = 'Sending' ... RETURNING) so both don't send them.
/// </summary>
public class OutboxWorker : BackgroundService
{
    private readonly IServiceScopeFactory _scopes;
    private readonly ILogger<OutboxWorker> _log;
    private static readonly TimeSpan Every = TimeSpan.FromSeconds(3);
    private const int Batch = 200;

    public OutboxWorker(IServiceScopeFactory scopes, ILogger<OutboxWorker> log) { _scopes = scopes; _log = log; }

    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        while (!stop.IsCancellationRequested)
        {
            try
            {
                var did = await DrainOnceAsync(stop);
                if (did == 0) await Task.Delay(Every, stop);
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested) { break; }
            catch (Exception ex)
            {
                _log.LogError(ex, "[Outbox] send pass failed; will try again");
                await Task.Delay(Every, stop);
            }
        }
    }

    /// <summary>Send one batch. Returns how many messages were attempted.</summary>
    public async Task<int> DrainOnceAsync(CancellationToken stop = default)
    {
        List<Guid> companies;
        using (var scope = _scopes.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            companies = await db.OutboundMessages.IgnoreQueryFilters()
                .Where(m => m.Status == "Queued" && m.Attempts == 0)
                .Select(m => m.TenantId).Distinct().ToListAsync(stop);
        }

        var total = 0;
        foreach (var company in companies)
        {
            // A fresh scope per company: the DbContext's tenant filter and the sender
            // ID / settings lookups inside Messaging all follow the scope's company.
            using var scope = _scopes.CreateScope();
            scope.ServiceProvider.GetRequiredService<ITenantContext>().Set(company);
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var msg = scope.ServiceProvider.GetRequiredService<Messaging>();
            var batch = await db.OutboundMessages
                .Where(m => m.Status == "Queued" && m.Attempts == 0)
                .OrderBy(m => m.CreatedAt).Take(Batch).ToListAsync(stop);
            foreach (var m in batch)
            {
                if (stop.IsCancellationRequested) break;
                await msg.RetryAsync(m);
                total++;
            }
            await db.SaveChangesAsync(stop);
        }
        return total;
    }
}
