using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;
using NyumbaPro.Api.Tenancy;

namespace NyumbaPro.Api.Controllers;

/// <summary>Blueprint §2: company configuration — the knobs the billing engine reads.</summary>
[ApiController]
[Route("api/settings")]
[Tags("Settings")]
[Authorize(Roles = Rbac.AdminOnly)]
public class SettingsController : ControllerBase
{
    private readonly AppDbContext _db;
    private readonly ITenantContext _tenant;
    public SettingsController(AppDbContext db, ITenantContext tenant) { _db = db; _tenant = tenant; }

    [HttpGet]
    public async Task<object> Get()
    {
        var c = await _db.CompanySettings.FirstOrDefaultAsync();
        if (c is null) return new { exists = false };
        return new
        {
            exists = true,
            companyName = c.CompanyName, billingCycleDay = c.BillingCycleDay,
            gracePeriodDays = c.GracePeriodDays, penaltyType = c.PenaltyType,
            penaltyValue = c.PenaltyValue, vatRatePct = c.VatRatePct,
            mpesaPaybill = c.MpesaPaybill, whatsAppNumber = c.WhatsAppNumber,
            waterRatePerUnitKes = c.WaterRatePerUnitKes,
            smsSenderId = c.SmsSenderId, emailFrom = c.EmailFrom,
            smsReceiptsEnabled = c.SmsReceiptsEnabled,
            mpesaTill = c.MpesaTill, cashOfficeNote = c.CashOfficeNote,
        };
    }

    public record SettingsUpsert(string CompanyName, int BillingCycleDay, int GracePeriodDays,
        string PenaltyType, decimal PenaltyValue, decimal VatRatePct, string? MpesaPaybill, string? WhatsAppNumber,
        decimal WaterRatePerUnitKes = 150, string? SmsSenderId = null, string? EmailFrom = null, bool SmsReceiptsEnabled = true,
        string? MpesaTill = null, string? CashOfficeNote = null);

    [HttpPut]
    public async Task<ActionResult> Put(SettingsUpsert dto)
    {
        if (dto.BillingCycleDay is < 1 or > 28) return BadRequest(new { error = "Billing cycle day must be 1–28." });
        if (dto.GracePeriodDays is < 0 or > 60) return BadRequest(new { error = "Grace period must be 0–60 days." });
        if (dto.PenaltyType is not ("Percent" or "Fixed")) return BadRequest(new { error = "Penalty type must be Percent or Fixed." });
        if (dto.PenaltyValue < 0) return BadRequest(new { error = "Penalty value can't be negative." });

        // A Paybill or Till routes real money: the M-Pesa callback finds the company by
        // the shortcode Safaricom says was paid. If two companies could save the same
        // number, which one receives the payment would depend on database row order.
        var paybill = string.IsNullOrWhiteSpace(dto.MpesaPaybill) ? null : dto.MpesaPaybill.Trim();
        var till = string.IsNullOrWhiteSpace(dto.MpesaTill) ? null : dto.MpesaTill.Trim();
        if (paybill is not null && paybill == till)
            return BadRequest(new { error = "The Paybill and the Till can't be the same number." });
        var codes = new[] { paybill, till }.Where(x => x is not null).ToList();
        if (codes.Count > 0)
        {
            var me = _tenant.TenantId;
            var taken = await _db.CompanySettings.IgnoreQueryFilters()
                .AnyAsync(o => o.TenantId != me && (codes.Contains(o.MpesaPaybill) || codes.Contains(o.MpesaTill)));
            if (taken)
                return Conflict(new { error = "That M-Pesa Paybill or Till number is already registered to another company. If it's yours, contact NyumbaPro support to have it verified." });
        }

        var c = await _db.CompanySettings.FirstOrDefaultAsync();
        if (c is null) { c = new CompanySettings(); _db.CompanySettings.Add(c); }
        c.CompanyName = dto.CompanyName.Trim();
        c.BillingCycleDay = dto.BillingCycleDay;
        c.GracePeriodDays = dto.GracePeriodDays;
        c.PenaltyType = dto.PenaltyType;
        c.PenaltyValue = dto.PenaltyValue;
        c.VatRatePct = dto.VatRatePct;
        c.MpesaPaybill = paybill;
        c.WhatsAppNumber = dto.WhatsAppNumber?.Trim();
        c.WaterRatePerUnitKes = dto.WaterRatePerUnitKes;
        // Africa's Talking rejects sender IDs over 11 chars — fail here, not at send time.
        var sender = dto.SmsSenderId?.Trim();
        if (!string.IsNullOrWhiteSpace(sender) && sender.Length > 11)
            return BadRequest(new { error = "An SMS sender ID can be at most 11 characters." });
        c.SmsSenderId = string.IsNullOrWhiteSpace(sender) ? null : sender.ToUpper();
        c.EmailFrom = string.IsNullOrWhiteSpace(dto.EmailFrom) ? null : dto.EmailFrom.Trim();
        c.SmsReceiptsEnabled = dto.SmsReceiptsEnabled;
        c.MpesaTill = till;
        c.CashOfficeNote = string.IsNullOrWhiteSpace(dto.CashOfficeNote) ? null : dto.CashOfficeNote.Trim();
        await _db.SaveChangesAsync();
        return Ok(new { message = "Settings saved — the billing engine uses these from the next run." });
    }
}
