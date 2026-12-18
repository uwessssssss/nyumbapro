using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Integrations.Comms;
using NyumbaPro.Api.Entities;
using NyumbaPro.Api.Integrations.Daraja;
using NyumbaPro.Api.Integrations.Kra;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// M-Pesa payments via Daraja. Initiating a rent collection is restricted to
/// finance roles; the callback is public (Safaricom calls it server-to-server).
/// </summary>
[ApiController]
[Route("api/mpesa")]
[Tags("M-Pesa (Daraja)")]
public class MpesaController : ControllerBase
{
    /// <summary>Safaricom's documented reply is {"ResultCode":0,"ResultDesc":"Accepted"} —
    /// PascalCase. ASP.NET camel-cases by default, so write it with plain options.</summary>
    private static JsonResult Daraja(int code, string desc, int status = 200) =>
        new(new { ResultCode = code, ResultDesc = desc }, new System.Text.Json.JsonSerializerOptions()) { StatusCode = status };

    private readonly DarajaClient _daraja;
    private readonly AppDbContext _db;
    private readonly ILogger<MpesaController> _log;
    private readonly Messaging _msg;

    private readonly IConfiguration _cfg;
    public MpesaController(DarajaClient daraja, AppDbContext db, ILogger<MpesaController> log, Messaging msg, IConfiguration cfg)
    {
        _daraja = daraja; _db = db; _log = log; _msg = msg; _cfg = cfg;
    }

    public record PayRequest(string Phone, decimal AmountKes, string AccountRef);

    /// <summary>Trigger an STK push to collect rent. Finance roles only.</summary>
    [Authorize(Roles = Rbac.Staff)]
    [HttpPost("stk-push")]
    public async Task<ActionResult> StkPush(PayRequest req)
    {
        if (req.AmountKes <= 0) return BadRequest(new { error = "Amount must be greater than zero." });
        var result = await _daraja.StkPushAsync(req.Phone, req.AmountKes, req.AccountRef, "Rent payment");
        return result.Success
            ? Ok(new { message = result.Message, checkoutRequestId = result.CheckoutRequestId, simulated = result.Simulated })
            : StatusCode(502, new { error = result.Message });
    }

    // ── C2B: money that arrives on its own (blueprint §6/§7.2) ──────────────
    // Safaricom posts a confirmation for every Paybill/Till payment. We stage it
    // as an MpesaTransaction, then auto-match: account number → unit with an
    // active lease; else payer phone → tenant; else it parks in the queue.

    /// <summary>The C2B payload Safaricom posts. Named distinctly from the action
    /// below: C# forbids a nested type and a method sharing one name (CS0102).</summary>
    /// <summary>Billed minus paid for one tenant — the number that belongs on a receipt.</summary>
    private async Task<decimal> Outstanding(Guid tenantRecordId)
    {
        var billed = await _db.Invoices.Where(i => i.TenantRecordId == tenantRecordId)
            .SelectMany(i => i.Lines).SumAsync(l => (decimal?)l.Amount) ?? 0;
        var paid = await _db.Payments.Where(p => p.TenantRecordId == tenantRecordId && p.IsMatched && !p.IsReversed)
            .SumAsync(p => (decimal?)p.Amount) ?? 0;
        return Math.Max(0, billed - paid);
    }

    public record C2bPayload(string TransID, decimal TransAmount, string MSISDN,
        string BillRefNumber, string? FirstName, string? LastName, string? BusinessShortCode = null);

    /// <summary>Safaricom C2B confirmation URL — public, server-to-server.</summary>
    [AllowAnonymous]
    [HttpPost("c2b-confirmation")]
    public async Task<ActionResult> C2bConfirmation(C2bPayload dto)
    {
        if (!CallbackAuthentic())
        {
            _log.LogWarning("[C2B] rejected a callback with a bad or missing secret (trans={Trans})", dto.TransID);
            return Daraja(1, "Rejected", 401);
        }
        var result = await IngestC2b(dto);
        // Daraja expects this exact acknowledgement shape.
        _log.LogInformation("[C2B] {Trans} {Amount} ref={Ref} → {Status}", dto.TransID, dto.TransAmount, dto.BillRefNumber, result);
        return Daraja(0, "Accepted");
    }

    public record SimulateC2b(decimal AmountKes, string BillRefNumber, string Phone, string PayerName);

    /// <summary>Demo helper: simulate a Paybill payment arriving — same pipeline as the real callback.</summary>
    [Authorize(Roles = Rbac.Staff)]
    [HttpPost("c2b-simulate")]
    public async Task<ActionResult> C2bSimulate(SimulateC2b dto)
    {
        // A simulated payment goes through the real pipeline and lands in the books as
        // money received. That's a demo tool, not something staff should have on a live
        // company: off outside Development unless Mpesa:AllowSimulate is set explicitly.
        var env = HttpContext.RequestServices.GetRequiredService<IWebHostEnvironment>();
        if (!env.IsDevelopment() && !string.Equals(_cfg["Mpesa:AllowSimulate"], "true", StringComparison.OrdinalIgnoreCase))
            return NotFound(new { error = "Simulated payments are switched off on this server." });
        if (dto.AmountKes <= 0) return BadRequest(new { error = "Amount must be more than zero." });
        if (dto.AmountKes > 10_000_000) return BadRequest(new { error = "Amount is too large for a simulated payment." });
        var fake = new C2bPayload(
            // Random, like a real receipt: a per-second stamp collided when two were sent
            // in the same second, and the second payment was dropped as a "retry".
            $"SIM{Guid.NewGuid().ToString("N")[..7].ToUpperInvariant()}", dto.AmountKes, dto.Phone,
            dto.BillRefNumber, dto.PayerName, null);
        var status = await IngestC2b(fake);
        return Ok(new { message = status, simulated = true });
    }

    /// <summary>
    /// Is this callback really from Safaricom?
    ///
    /// The C2B endpoints must be anonymous — Daraja posts to them unauthenticated —
    /// which means anything that reaches the URL lands in the books as a real
    /// payment. The standard mitigation is a secret embedded in the callback URL
    /// you register with Safaricom (…/api/mpesa/c2b-confirmation?s=SECRET).
    ///
    /// Left unset the guard is open, so sandbox and demo setups keep working; a
    /// warning is logged once per rejected call so a misconfigured production
    /// deployment is visible rather than silent.
    /// </summary>
    private bool CallbackAuthentic()
    {
        var expected = _cfg["Daraja:CallbackSecret"];
        // Unconfigured used to mean OPEN: anyone who knew a company's Paybill (it's
        // shown to every tenant) could post a fake confirmation and clear any
        // tenant's arrears. Now unconfigured is open only on a developer laptop.
        if (string.IsNullOrWhiteSpace(expected))
            return HttpContext.RequestServices.GetRequiredService<IWebHostEnvironment>().IsDevelopment();

        var supplied = Request.Query["s"].ToString();
        if (string.IsNullOrWhiteSpace(supplied))
            supplied = Request.Headers["X-Callback-Secret"].ToString();

        // Constant-time compare: a short-circuiting == leaks the secret's prefix
        // to anyone willing to time the responses.
        if (supplied.Length != expected.Length) return false;
        var diff = 0;
        for (var i = 0; i < expected.Length; i++) diff |= supplied[i] ^ expected[i];
        return diff == 0;
    }

    private async Task<string> IngestC2b(C2bPayload dto)
    {
        // A callback arrives with no login, so it has no company. Find it from the
        // Paybill/Till Safaricom says the money went to. (Simulations from a logged-in
        // user already have their company.)
        var tenantCtx = HttpContext.RequestServices.GetRequiredService<Tenancy.ITenantContext>();
        if (tenantCtx.TenantId == Guid.Empty)
        {
            var code = dto.BusinessShortCode?.Trim();
            var owners = string.IsNullOrEmpty(code) ? new List<Guid>() : await _db.CompanySettings.IgnoreQueryFilters()
                .Where(c => c.MpesaPaybill == code || c.MpesaTill == code).Select(c => c.TenantId).Distinct().Take(2).ToListAsync();
            if (owners.Count == 0)
            {
                _log.LogWarning("[C2B] {Trans}: no company uses shortcode {Code} — not ingested", dto.TransID, code);
                return "UnknownShortCode";
            }
            // Never guess between companies: whichever row came first used to get the money.
            // Settings now refuses a shortcode another company holds; this catches old data.
            if (owners.Count > 1)
            {
                _log.LogError("[C2B] {Trans}: shortcode {Code} is registered to more than one company — not ingested, fix the settings", dto.TransID, code);
                return "AmbiguousShortCode";
            }
            tenantCtx.Set(owners[0]);
        }

        // Idempotency. Safaricom re-sends a callback when it doesn't get a timely
        // acknowledgement, so without this the SAME payment is ingested twice in
        // ordinary operation — the tenant is credited twice and the books overstate
        // collections. TransID is Safaricom's own unique receipt, so it's the key.
        if (!string.IsNullOrWhiteSpace(dto.TransID))
        {
            var seen = await _db.MpesaTransactions.AnyAsync(x => x.TransId == dto.TransID);
            if (seen)
            {
                _log.LogInformation("[C2B] {Trans} already ingested — ignoring retry", dto.TransID);
                return "Duplicate";
            }
        }

        var payer = $"{dto.FirstName} {dto.LastName}".Trim();
        var tx = new MpesaTransaction
        {
            TransId = dto.TransID, Amount = dto.TransAmount, Msisdn = dto.MSISDN,
            BillRefNumber = dto.BillRefNumber?.Trim().ToUpperInvariant() ?? "",
            PayerName = string.IsNullOrWhiteSpace(payer) ? "M-Pesa customer" : payer,
        };

        // Match 1 — account number is a unit with an active lease. Unit numbers repeat
        // across buildings ("B-204" in two blocks), so a reference that fits more than
        // one active lease is NEVER guessed: it goes to the unmatched queue for a human.
        Lease? lease = null; Unit? unit = null;
        var byRef = string.IsNullOrEmpty(tx.BillRefNumber) ? new List<Lease>() : await _db.Leases
            .Where(l => l.IsActive && l.Unit!.UnitNumber.ToUpper() == tx.BillRefNumber)
            .Include(l => l.Tenant).Include(l => l.Unit).ThenInclude(u => u!.Property).ToListAsync();
        string? ambiguity = null;
        if (byRef.Count == 1) { lease = byRef[0]; unit = lease.Unit; tx.MatchNote = "Matched by account number"; }
        else if (byRef.Count > 1)
            ambiguity = $"Account '{tx.BillRefNumber}' fits {byRef.Count} units ({string.Join(", ", byRef.Select(l => l.Unit!.Property?.Name ?? "?"))}) — needs a human";

        // Match 2 — payer phone, only when it is a real number (Safaricom may mask or
        // omit it: an empty tail used to match EVERY tenant) and fits exactly one tenant.
        if (lease is null && ambiguity is null)
        {
            var digits = new string((tx.Msisdn ?? "").Where(char.IsDigit).ToArray());
            if (digits.Length >= 9)
            {
                var tail = digits[^9..];
                var hits = await _db.Tenants.Include(t => t.Leases).ThenInclude(l => l.Unit)
                    .Where(t => t.Phone.EndsWith(tail) && t.Leases.Any(l => l.IsActive)).Take(2).ToListAsync();
                if (hits.Count == 1)
                {
                    lease = hits[0].Leases.First(l => l.IsActive); unit = lease.Unit;
                    tx.MatchNote = "Matched by payer phone";
                }
                else if (hits.Count > 1) ambiguity = "Payer phone fits more than one tenant — needs a human";
            }
        }

        string status;
        Payment? matched = null;
        Unit? matchedUnit = null;
        if (lease is not null && unit is not null)
        {
            var payment = new Payment
            {
                TenantRecordId = lease.LeaseTenantId,
                TenantName = lease.Tenant?.FullName ?? tx.PayerName,
                UnitNumber = unit.UnitNumber, UnitId = unit.Id,
                Amount = tx.Amount, Channel = "M-Pesa Paybill",
                Reference = tx.TransId, PaidAt = DateTime.UtcNow, IsMatched = true,
            };
            _db.Payments.Add(payment);
            tx.Status = "AutoMatched";
            tx.PaymentId = payment.Id;
            matched = payment; matchedUnit = unit;
            status = $"Auto-matched to {payment.TenantName} · {unit.UnitNumber} ({tx.MatchNote?.ToLower()}).";
        }
        else
        {
            tx.Status = "Unmatched";
            tx.MatchNote = ambiguity ?? "No unit or phone match — needs a human";
            status = ambiguity is not null
                ? $"Ref '{tx.BillRefNumber}' is ambiguous — parked in the unmatched queue for a human."
                : $"No match for ref '{tx.BillRefNumber}' — parked in the unmatched queue.";
        }

        _db.MpesaTransactions.Add(tx);
        await _db.SaveChangesAsync();

        // The receipt goes out only AFTER the payment is committed. Queue it any
        // earlier and Outstanding() can't see the payment we just took — the
        // tenant gets a receipt quoting a balance that still includes their money.
        if (matched is not null && matchedUnit is not null)
        {
            var cfg = await _db.CompanySettings.FirstOrDefaultAsync();
            if (cfg?.SmsReceiptsEnabled != false)
            {
                var owing = await Outstanding(matched.TenantRecordId);
                // Queued, not sent here: Safaricom is waiting on this request for its answer.
                _msg.QueueSms(tx.Msisdn,
                    Msg.Receipt(matched.TenantName, matchedUnit.UnitNumber, tx.Amount, tx.TransId, owing),
                    "Receipt", "C2B receipt", "Payment", matched.Id);
                await _db.SaveChangesAsync();
            }
        }
        return status;
    }

    /// <summary>Daraja calls this server-to-server with the STK payment result.</summary>
    [AllowAnonymous]
    [HttpPost("callback")]
    public IActionResult Callback([FromBody] object payload)
    {
        // Guarded now, while it only logs — this endpoint is slated to mark
        // payments matched, and an unguarded public write is how fake payments
        // get in. Better to fix the door before the room has anything in it.
        if (!CallbackAuthentic())
        {
            _log.LogWarning("[M-Pesa callback] rejected — bad or missing secret");
            return Daraja(1, "Rejected", 401);
        }

        // In production: parse the callback, find the CheckoutRequestID, mark the
        // payment matched, allocate it, issue the eTIMS invoice. Logged here.
        _log.LogInformation("[M-Pesa callback] {Payload}", payload?.ToString());
        return Daraja(0, "Accepted");
    }
}

/// <summary>
/// KRA eTIMS invoicing. Issuing an invoice is a finance action. The simulator
/// returns realistic data so this works end-to-end before KRA onboarding.
/// </summary>
[ApiController]
[Route("api/kra")]
[Tags("KRA eTIMS")]
public class KraController : ControllerBase
{
    private readonly KraEtimsClient _kra;
    private readonly AppDbContext _db;   // the VAT rate lives in CompanySettings

    public KraController(KraEtimsClient kra, AppDbContext db)
    {
        _kra = kra; _db = db;
    }

    public record InvoiceRequest(decimal AmountKes, string BuyerName, string Description);

    [Authorize(Roles = Rbac.Finance)]
    [HttpPost("invoice")]
    public async Task<ActionResult> Issue(InvoiceRequest req)
    {
        if (req.AmountKes <= 0) return BadRequest(new { error = "Amount must be greater than zero." });
        var vatCfg = await _db.CompanySettings.Select(c => (decimal?)c.VatRatePct).FirstOrDefaultAsync();
        var inv = await _kra.IssueInvoiceAsync(req.AmountKes, req.BuyerName, req.Description, vatCfg / 100m);
        return Ok(inv);
    }
}
