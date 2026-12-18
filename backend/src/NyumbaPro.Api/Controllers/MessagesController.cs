using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Integrations.Comms;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// The outbox. Every SMS and email this system has ever attempted, with what
/// the provider said back. When a landlord asks "did my tenant get the receipt?"
/// this is the answer — including the provider's message id.
/// </summary>
[ApiController]
[Route("api/messages")]
[Tags("Messaging")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class MessagesController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly Messaging _msg;
    public MessagesController(AppDbContext db, Messaging msg) { _db = db; _msg = msg; }

    [HttpGet]
    public async Task<object> Outbox([FromQuery] string? channel, [FromQuery] string? status, [FromQuery] int take = 100)
    {
        var q = _db.OutboundMessages.AsQueryable();
        if (!string.IsNullOrWhiteSpace(channel) && channel != "all") q = q.Where(m => m.Channel == channel);
        if (!string.IsNullOrWhiteSpace(status) && status != "all") q = q.Where(m => m.Status == status);

        var items = await q.OrderByDescending(m => m.CreatedAt).Take(Math.Clamp(take, 1, 300))
            .Select(m => new
            {
                m.Id, m.Channel, m.To, m.Subject, m.Body, m.Purpose, m.Context, m.Status,
                m.Provider, m.ProviderRef, m.Error, m.Attempts, m.CostKes, m.CreatedAt, m.SentAt,
            }).ToListAsync();

        var all = await _db.OutboundMessages.ToListAsync();
        var monthStart = Eat.MonthStartUtc;

        return new
        {
            items,
            summary = new
            {
                total = all.Count,
                sent = all.Count(m => m.Status == "Sent"),
                simulated = all.Count(m => m.Status == "Simulated"),
                failed = all.Count(m => m.Status == "Failed"),
                queued = all.Count(m => m.Status == "Queued"),
                sms = all.Count(m => m.Channel == "SMS"),
                email = all.Count(m => m.Channel == "Email"),
                // SMS is not free — the outbox is also a bill.
                costThisMonthKes = all.Where(m => m.CreatedAt >= monthStart).Sum(m => m.CostKes),
            },
            // Honest about what's actually wired up in this environment.
            providers = new { smsLive = _msg.SmsLive, emailLive = _msg.EmailLive },
        };
    }

    /// <summary>Retry one failed message in place.</summary>
    [HttpPost("{id:guid}/retry")]
    // Admin and Accountant only. A retry re-sends (and pays for) a message to anyone in
    // the company, and the outbox isn't split by building, so a Manager could resend
    // messages for buildings that aren't theirs.
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> Retry(Guid id)
    {
        var m = await _db.OutboundMessages.FirstOrDefaultAsync(x => x.Id == id);
        if (m is null) return NotFound(new { error = "Message not found." });
        if (m.Status is "Sent") return BadRequest(new { error = "That one already went out." });

        await _msg.RetryAsync(m);
        await _db.SaveChangesAsync();
        return Ok(new
        {
            message = m.Status switch
            {
                "Sent" => $"Sent — provider ref {m.ProviderRef}.",
                "Simulated" => "Recorded as simulated: no SMS/email credentials are configured yet.",
                _ => $"Still failing: {m.Error}",
            },
            status = m.Status,
        });
    }

    /// <summary>Retry everything that failed — after fixing credentials, say.</summary>
    [HttpPost("retry-failed")]
    [Authorize(Roles = Rbac.Finance)]
    public async Task<ActionResult> RetryFailed()
    {
        var failed = await _db.OutboundMessages.Where(m => m.Status == "Failed").Take(50).ToListAsync();
        if (failed.Count == 0) return Ok(new { message = "Nothing to retry — nothing has failed.", retried = 0, sent = 0 });

        foreach (var m in failed) await _msg.RetryAsync(m);
        await _db.SaveChangesAsync();
        var ok = failed.Count(m => m.Status is "Sent" or "Simulated");
        return Ok(new { message = $"{ok} of {failed.Count} cleared.", retried = failed.Count, sent = ok });
    }

    public record TestDto(string Channel, string To, string? Body);

    /// <summary>Send yourself one message — the fastest way to know if credentials work.</summary>
    [HttpPost("test")]
    [Authorize(Roles = Rbac.AdminOnly)]
    public async Task<ActionResult> Test(TestDto dto)
    {
        if (string.IsNullOrWhiteSpace(dto.To)) return BadRequest(new { error = "Who should it go to?" });
        var body = string.IsNullOrWhiteSpace(dto.Body)
            ? "Test from NyumbaPro. If you're reading this, your messaging is configured correctly."
            : dto.Body;

        var m = dto.Channel == "Email"
            ? await _msg.EmailAsync(dto.To, "NyumbaPro test message", body, "General")
            : await _msg.SmsAsync(dto.To, body, "General", "Test message");
        await _db.SaveChangesAsync();

        return Ok(new
        {
            status = m.Status,
            message = m.Status switch
            {
                "Sent" => $"Sent to {m.To} · provider ref {m.ProviderRef}.",
                "Simulated" => $"Recorded for {m.To}, but not actually sent — no {dto.Channel} credentials configured. Add them in appsettings.",
                _ => $"Failed: {m.Error}",
            },
        });
    }
}
