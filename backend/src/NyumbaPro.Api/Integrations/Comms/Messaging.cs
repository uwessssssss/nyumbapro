using System.Net;
using System.Net.Mail;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Integrations.Comms;

public class SmsOptions
{
    public string BaseUrl { get; set; } = "https://api.africastalking.com/version1/messaging";
    public string Username { get; set; } = "";
    public string ApiKey { get; set; } = "";
    public string SenderId { get; set; } = "";
    public decimal CostPerSmsKes { get; set; } = 0.80m;
    public bool Enabled => !string.IsNullOrWhiteSpace(ApiKey) && !string.IsNullOrWhiteSpace(Username);
}

public class EmailOptions
{
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string User { get; set; } = "";
    public string Password { get; set; } = "";
    public string From { get; set; } = "no-reply@nyumbapro.app";
    public string FromName { get; set; } = "NyumbaPro";
    public bool UseSsl { get; set; } = true;
    public bool Enabled => !string.IsNullOrWhiteSpace(Host);
}

public record SendResult(bool Ok, string? ProviderRef, string? Error, decimal CostKes = 0);

/// <summary>
/// SMS via Africa's Talking — the channel Kenyan tenants actually read. With no
/// API key configured every message is recorded as Simulated rather than thrown
/// away, so the demo shows exactly what production would send, to whom.
/// </summary>
public class SmsSender
{
    private readonly HttpClient _http;
    private readonly SmsOptions _opt;
    private readonly ILogger<SmsSender> _log;

    public SmsSender(HttpClient http, SmsOptions opt, ILogger<SmsSender> log)
    { _http = http; _opt = opt; _log = log; }

    public bool Live => _opt.Enabled;

    /// <summary>Kenyan numbers arrive as 07…, 7…, 254… or +254… — Africa's Talking wants +254…</summary>
    public static string Normalize(string phone)
    {
        var d = new string((phone ?? "").Where(char.IsDigit).ToArray());
        if (d.StartsWith("254")) return "+" + d;
        if (d.StartsWith("0")) return "+254" + d[1..];
        if (d.Length == 9 && (d.StartsWith("7") || d.StartsWith("1"))) return "+254" + d;
        return string.IsNullOrWhiteSpace(d) ? "" : "+" + d;
    }

    public async Task<SendResult> SendAsync(string to, string body, string? senderId)
    {
        var msisdn = Normalize(to);
        if (string.IsNullOrWhiteSpace(msisdn)) return new SendResult(false, null, "No usable phone number");

        if (!_opt.Enabled)
        {
            _log.LogInformation("[SMS · simulated] {To}: {Body}", msisdn, body);
            return new SendResult(true, null, null);   // caller records Status = Simulated
        }

        try
        {
            var form = new List<KeyValuePair<string, string>>
            {
                new("username", _opt.Username),
                new("to", msisdn),
                new("message", body),
            };
            var from = string.IsNullOrWhiteSpace(senderId) ? _opt.SenderId : senderId;
            if (!string.IsNullOrWhiteSpace(from)) form.Add(new("from", from));

            var req = new HttpRequestMessage(HttpMethod.Post, _opt.BaseUrl) { Content = new FormUrlEncodedContent(form) };
            req.Headers.Add("apiKey", _opt.ApiKey);
            req.Headers.Add("Accept", "application/json");

            var res = await _http.SendAsync(req);
            var text = await res.Content.ReadAsStringAsync();
            if (!res.IsSuccessStatusCode) return new SendResult(false, null, $"{(int)res.StatusCode}: {text}");

            // { "SMSMessageData": { "Recipients": [ { "messageId": "...", "cost": "KES 0.8000", "status": "Success" } ] } }
            using var doc = JsonDocument.Parse(text);
            var rec = doc.RootElement.GetProperty("SMSMessageData").GetProperty("Recipients");
            if (rec.GetArrayLength() == 0) return new SendResult(false, null, "Provider accepted nothing — check the sender ID");
            var first = rec[0];
            var status = first.GetProperty("status").GetString() ?? "";
            var id = first.TryGetProperty("messageId", out var m) ? m.GetString() : null;
            if (!status.Equals("Success", StringComparison.OrdinalIgnoreCase))
                return new SendResult(false, id, status);

            var cost = _opt.CostPerSmsKes;
            if (first.TryGetProperty("cost", out var c) &&
                decimal.TryParse((c.GetString() ?? "").Replace("KES", "").Trim(), out var parsed)) cost = parsed;
            return new SendResult(true, id, null, cost);
        }
        catch (Exception ex) { return new SendResult(false, null, ex.Message); }
    }
}

/// <summary>Email via SMTP. Same contract: unconfigured means Simulated, never silently dropped.</summary>
public class EmailSender
{
    private readonly EmailOptions _opt;
    private readonly ILogger<EmailSender> _log;
    public EmailSender(EmailOptions opt, ILogger<EmailSender> log) { _opt = opt; _log = log; }

    public bool Live => _opt.Enabled;

    public async Task<SendResult> SendAsync(string to, string subject, string body, string? from)
    {
        if (string.IsNullOrWhiteSpace(to) || !to.Contains('@')) return new SendResult(false, null, "No usable email address");
        if (!_opt.Enabled)
        {
            _log.LogInformation("[Email · simulated] {To} · {Subject}", to, subject);
            return new SendResult(true, null, null);
        }
        try
        {
            using var client = new SmtpClient(_opt.Host, _opt.Port)
            {
                EnableSsl = _opt.UseSsl,
                Credentials = new NetworkCredential(_opt.User, _opt.Password),
            };
            var msg = new MailMessage
            {
                From = new MailAddress(string.IsNullOrWhiteSpace(from) ? _opt.From : from, _opt.FromName),
                Subject = subject, Body = body, IsBodyHtml = false,
            };
            msg.To.Add(to);
            await client.SendMailAsync(msg);
            return new SendResult(true, Guid.NewGuid().ToString("N")[..12], null);
        }
        catch (Exception ex) { return new SendResult(false, null, ex.Message); }
    }
}

/// <summary>
/// The one way anything leaves this system. Everything is written to the outbox
/// first and then attempted, so a failed send is a row you can see and retry —
/// not a silence. Nothing is ever sent without a record of it.
/// </summary>
public class Messaging
{
    private readonly AppDbContext _db;
    private readonly SmsSender _sms;
    private readonly EmailSender _email;

    public Messaging(AppDbContext db, SmsSender sms, EmailSender email)
    { _db = db; _sms = sms; _email = email; }

    public bool SmsLive => _sms.Live;
    public bool EmailLive => _email.Live;

    private async Task<CompanySettings?> SettingsAsync() =>
        await _db.CompanySettings.FirstOrDefaultAsync();

    /// <summary>Queue + attempt an SMS. Returns the outbox row.</summary>
    public async Task<OutboundMessage> SmsAsync(string to, string body, string purpose,
        string? context = null, string? relatedKind = null, Guid? relatedId = null)
    {
        var cfg = await SettingsAsync();
        var m = new OutboundMessage
        {
            Channel = "SMS", To = SmsSender.Normalize(to), Body = body,
            Purpose = purpose, Context = context ?? purpose, Status = "Queued",
            RelatedKind = relatedKind, RelatedId = relatedId, Attempts = 1,
        };
        var r = await _sms.SendAsync(to, body, cfg?.SmsSenderId);
        Apply(m, r, _sms.Live ? "AfricasTalking" : null);
        _db.OutboundMessages.Add(m);
        return m;
    }

    /// <summary>
    /// Write an SMS to the outbox as Queued and return at once; <see cref="OutboxWorker"/>
    /// sends it a few seconds later. For anything sent in bulk or inside a time-critical
    /// request (notices to a whole building, debt reminders, the M-Pesa receipt that
    /// Safaricom waits on): sending 2,000 texts one by one inside the request held it open
    /// for minutes, and a timeout + retry sent them all twice.
    /// </summary>
    public OutboundMessage QueueSms(string to, string body, string purpose,
        string? context = null, string? relatedKind = null, Guid? relatedId = null)
    {
        var m = new OutboundMessage
        {
            Channel = "SMS", To = SmsSender.Normalize(to), Body = body,
            Purpose = purpose, Context = context ?? purpose, Status = "Queued",
            RelatedKind = relatedKind, RelatedId = relatedId, Attempts = 0,
        };
        if (string.IsNullOrWhiteSpace(m.To)) { m.Status = "Failed"; m.Error = "No usable phone number"; }
        _db.OutboundMessages.Add(m);
        return m;
    }

    public async Task<OutboundMessage> EmailAsync(string to, string subject, string body, string purpose,
        string? relatedKind = null, Guid? relatedId = null)
    {
        var cfg = await SettingsAsync();
        var m = new OutboundMessage
        {
            Channel = "Email", To = to, Subject = subject, Body = body,
            Purpose = purpose, Context = purpose, Status = "Queued",
            RelatedKind = relatedKind, RelatedId = relatedId, Attempts = 1,
        };
        var r = await _email.SendAsync(to, subject, body, cfg?.EmailFrom);
        Apply(m, r, _email.Live ? "Smtp" : null);
        _db.OutboundMessages.Add(m);
        return m;
    }

    /// <summary>Retry a failed row in place — same message, new attempt.</summary>
    public async Task<OutboundMessage> RetryAsync(OutboundMessage m)
    {
        var cfg = await SettingsAsync();
        m.Attempts++;
        var r = m.Channel == "Email"
            ? await _email.SendAsync(m.To, m.Subject ?? "NyumbaPro", m.Body, cfg?.EmailFrom)
            : await _sms.SendAsync(m.To, m.Body, cfg?.SmsSenderId);
        Apply(m, r, m.Channel == "Email" ? (_email.Live ? "Smtp" : null) : (_sms.Live ? "AfricasTalking" : null));
        return m;
    }

    internal static void ApplyResult(OutboundMessage m, SendResult r, string? provider) => Apply(m, r, provider);

    private static void Apply(OutboundMessage m, SendResult r, string? provider)
    {
        m.Provider = provider;
        if (!r.Ok) { m.Status = "Failed"; m.Error = r.Error; return; }
        // No provider configured → the message is real, the send is simulated.
        m.Status = provider is null ? "Simulated" : "Sent";
        m.ProviderRef = r.ProviderRef; m.CostKes = r.CostKes; m.SentAt = DateTime.UtcNow; m.Error = null;
    }
}

/// <summary>
/// The words tenants actually receive. Kept together so the tone stays
/// consistent and an SMS never runs past one billable segment by accident.
/// </summary>
public static class Msg
{
    public static string Receipt(string tenant, string unit, decimal amount, string reference, decimal balance) =>
        $"Asante {First(tenant)}. Received KES {amount:N0} for {unit}. Ref {reference}. " +
        (balance > 0 ? $"Balance KES {balance:N0}." : "You're fully paid. ") + "— NyumbaPro";

    public static string Reminder(string tenant, string unit, decimal balance, DateTime due) =>
        $"Hi {First(tenant)}, rent for {unit} of KES {balance:N0} is due {due:d MMM}. " +
        "Pay via the paybill using your unit number as the account. — NyumbaPro";

    public static string Escalation(string tenant, string unit, decimal balance, int level) => level switch
    {
        1 => $"Hi {First(tenant)}, {unit} shows KES {balance:N0} outstanding. Please settle when you can. — NyumbaPro",
        2 => $"{First(tenant)}, {unit} is overdue: KES {balance:N0}. Kindly pay to avoid further action. — NyumbaPro",
        3 => $"NOTICE: {unit} arrears of KES {balance:N0}. Contact the office to agree a plan. — NyumbaPro",
        4 => $"FINAL DEMAND: {unit} arrears KES {balance:N0}. Legal steps follow if unpaid. — NyumbaPro",
        _ => $"{unit}: eviction proceedings have been authorised over KES {balance:N0} arrears. Contact the office immediately. — NyumbaPro",
    };

    public static string RentReview(string tenant, string unit, decimal newRent, DateTime from) =>
        $"Hi {First(tenant)}, rent for {unit} changes to KES {newRent:N0}/month from {from:MMMM yyyy}. " +
        "Talk to us if you have questions. — NyumbaPro";

    public static string InviteEmail(string name, string company, string link) =>
        $"Hello {First(name)},\n\n{company} has invited you to NyumbaPro.\n\n" +
        $"Set your password here:\n{link}\n\nThe link is single-use. If you weren't expecting this, ignore it.\n\n— NyumbaPro";

    public static string WelcomeEmail(string name, string company, string email, string password) =>
        $"Hello {First(name)},\n\n{company} is live on NyumbaPro.\n\n" +
        $"Sign in: {email}\nTemporary password: {password}\n\n" +
        "Change it after your first sign-in.\n\nFirst steps: add a property, import your units, connect your M-Pesa paybill.\n\n— NyumbaPro";

    private static string First(string full) => (full ?? "").Split(' ').FirstOrDefault() ?? "there";
}
