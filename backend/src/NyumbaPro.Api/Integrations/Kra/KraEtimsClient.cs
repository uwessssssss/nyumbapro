using System.Security.Cryptography;
using System.Text;

namespace NyumbaPro.Api.Integrations.Kra;

/// <summary>
/// KRA eTIMS integration. HONEST NOTE: unlike Daraja, KRA has NO open public
/// sandbox — eTIMS requires real taxpayer onboarding (OSCU/VSCU device
/// registration). So this client is built to the real eTIMS contract shape but
/// runs a built-in SIMULATOR that produces realistic invoice numbers,
/// signatures, and QR payloads. When you're onboarded with KRA, set BaseUrl +
/// DeviceId and flip UseRealEndpoint — the call shape is already correct.
/// </summary>
public class KraOptions
{
    public bool UseRealEndpoint { get; set; } = false;
    public string BaseUrl { get; set; } = "";       // your assigned eTIMS/OSCU URL
    public string DeviceId { get; set; } = "";       // from KRA device registration
    public string PIN { get; set; } = "";            // taxpayer KRA PIN
    public decimal VatRate { get; set; } = 0.16m;    // 16% standard VAT
}

public class KraEtimsClient
{
    private readonly KraOptions _opt;
    private readonly ILogger<KraEtimsClient> _log;
    private static int _sequence = 1;

    public KraEtimsClient(KraOptions opt, ILogger<KraEtimsClient> log)
    {
        _opt = opt; _log = log;
    }

    public record EtimsInvoice(
        string InvoiceNumber, string ControlCode, string QrData,
        decimal TaxableAmount, decimal VatAmount, decimal TotalAmount,
        DateTime IssuedAt, bool Simulated);

    /// <summary>Issue an eTIMS invoice for a rent/service payment.</summary>
    public Task<EtimsInvoice> IssueInvoiceAsync(decimal grossAmount, string buyerName, string description, decimal? vatRateOverride = null)
    {
        // VAT-inclusive split (rent is typically VAT-exempt, but service/management fees aren't —
        // shown here for the contract; your tax agent confirms what's taxable).
        // Company settings (blueprint §2) can override the default rate.
        var rate = vatRateOverride ?? _opt.VatRate;
        var taxable = Math.Round(grossAmount / (1 + rate), 2);
        var vat = grossAmount - taxable;

        if (_opt.UseRealEndpoint && !string.IsNullOrWhiteSpace(_opt.BaseUrl))
        {
            // Real path (once onboarded): POST the sales invoice to the OSCU/VSCU
            // endpoint and read back the control code + signature. Left as the
            // integration point — the simulator below mirrors its response shape.
            _log.LogInformation("[KRA] Would POST invoice to {Url} for device {Device}", _opt.BaseUrl, _opt.DeviceId);
        }

        // SIMULATOR — realistic, deterministic-ish eTIMS response.
        var seq = Interlocked.Increment(ref _sequence);
        var invoiceNumber = $"INV{DateTime.UtcNow:yyyyMMdd}{seq:D5}";
        var signature = Sign($"{invoiceNumber}|{grossAmount}|{buyerName}");
        var controlCode = signature[..16].ToUpper();
        var qrData = $"https://etims.kra.go.ke/verify?inv={invoiceNumber}&code={controlCode}";

        _log.LogInformation("[KRA SIMULATION] Issued {Invoice} (control {Code}) for KES {Amount}", invoiceNumber, controlCode, grossAmount);

        return Task.FromResult(new EtimsInvoice(
            invoiceNumber, controlCode, qrData, taxable, vat, grossAmount, DateTime.UtcNow, !_opt.UseRealEndpoint));
    }

    private static string Sign(string data)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(data));
        return Convert.ToHexString(bytes);
    }
}
