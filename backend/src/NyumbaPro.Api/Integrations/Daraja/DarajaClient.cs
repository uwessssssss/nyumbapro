using System.Text;
using System.Text.Json;

namespace NyumbaPro.Api.Integrations.Daraja;

/// <summary>
/// REAL Safaricom Daraja (M-Pesa) integration. Against the sandbox
/// (https://sandbox.safaricom.co.ke) this genuinely works: it gets an OAuth
/// token and fires an STK push to a real phone. Register free at
/// developer.safaricom.co.ke, create an app, and put the keys in config.
///
/// If credentials aren't set, it runs in SIMULATION mode so the app still works
/// for a demo — but with real sandbox keys, this is the real thing.
/// </summary>
public class DarajaOptions
{
    public string BaseUrl { get; set; } = "https://sandbox.safaricom.co.ke";
    public string ConsumerKey { get; set; } = "";
    public string ConsumerSecret { get; set; } = "";
    public string ShortCode { get; set; } = "174379";          // sandbox test paybill
    public string PassKey { get; set; } = "";                   // from the Daraja portal
    public string CallbackUrl { get; set; } = "https://example.com/api/mpesa/callback";
    public bool IsConfigured => !string.IsNullOrWhiteSpace(ConsumerKey) && !string.IsNullOrWhiteSpace(PassKey);
}

public class DarajaClient
{
    private readonly HttpClient _http;
    private readonly DarajaOptions _opt;
    private readonly ILogger<DarajaClient> _log;

    public DarajaClient(HttpClient http, DarajaOptions opt, ILogger<DarajaClient> log)
    {
        _http = http; _opt = opt; _log = log;
    }

    public record StkResult(bool Success, string Message, string? CheckoutRequestId, bool Simulated);

    public async Task<StkResult> StkPushAsync(string phone, decimal amount, string accountRef, string description)
    {
        phone = NormalizePhone(phone);

        if (!_opt.IsConfigured)
        {
            _log.LogWarning("[Daraja SIMULATION] STK push KES {Amount} to {Phone} — set ConsumerKey/PassKey for the real sandbox.", amount, phone);
            return new StkResult(true, "Simulated STK push (no credentials configured). Add sandbox keys to go live.", "SIM-" + Guid.NewGuid().ToString("N")[..10], true);
        }

        // 1. Get OAuth token (real call).
        var token = await GetTokenAsync();
        if (token is null) return new StkResult(false, "Could not authenticate with Daraja.", null, false);

        // 2. Build the STK push payload (real contract).
        var timestamp = DateTime.UtcNow.ToString("yyyyMMddHHmmss");
        var password = Convert.ToBase64String(Encoding.UTF8.GetBytes(_opt.ShortCode + _opt.PassKey + timestamp));

        var payload = new
        {
            BusinessShortCode = _opt.ShortCode,
            Password = password,
            Timestamp = timestamp,
            TransactionType = "CustomerPayBillOnline",
            Amount = (int)Math.Round(amount),
            PartyA = phone,
            PartyB = _opt.ShortCode,
            PhoneNumber = phone,
            CallBackURL = _opt.CallbackUrl,
            AccountReference = accountRef,
            TransactionDesc = description,
        };

        var req = new HttpRequestMessage(HttpMethod.Post, $"{_opt.BaseUrl}/mpesa/stkpush/v1/processrequest");
        req.Headers.Add("Authorization", $"Bearer {token}");
        req.Content = new StringContent(JsonSerializer.Serialize(payload), Encoding.UTF8, "application/json");

        var res = await _http.SendAsync(req);
        var body = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode)
        {
            _log.LogError("[Daraja] STK push failed: {Status} {Body}", res.StatusCode, body);
            return new StkResult(false, "STK push rejected by Daraja.", null, false);
        }

        using var doc = JsonDocument.Parse(body);
        var checkoutId = doc.RootElement.TryGetProperty("CheckoutRequestID", out var c) ? c.GetString() : null;
        return new StkResult(true, "STK push sent. Check the phone to enter the M-Pesa PIN.", checkoutId, false);
    }

    private async Task<string?> GetTokenAsync()
    {
        var creds = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{_opt.ConsumerKey}:{_opt.ConsumerSecret}"));
        var req = new HttpRequestMessage(HttpMethod.Get, $"{_opt.BaseUrl}/oauth/v1/generate?grant_type=client_credentials");
        req.Headers.Add("Authorization", $"Basic {creds}");
        var res = await _http.SendAsync(req);
        if (!res.IsSuccessStatusCode) return null;
        using var doc = JsonDocument.Parse(await res.Content.ReadAsStringAsync());
        return doc.RootElement.TryGetProperty("access_token", out var t) ? t.GetString() : null;
    }

    // 07xx / 01xx / +254… → 2547……
    private static string NormalizePhone(string phone)
    {
        var d = new string(phone.Where(char.IsDigit).ToArray());
        if (d.StartsWith("0")) d = "254" + d[1..];
        if ((d.StartsWith("7") || d.StartsWith("1")) && d.Length == 9) d = "254" + d;
        return d;
    }
}
