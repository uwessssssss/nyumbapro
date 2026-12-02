using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Controllers;

/// <summary>
/// "What needs me today" — a computed, role-aware feed. No table, no read-state:
/// it derives live from the data, so it's never stale and never needs clearing.
/// Each item carries an href to the screen where you fix it.
/// </summary>
[ApiController]
[Route("api/notifications")]
[Tags("Notifications")]
[Authorize(Roles = Rbac.StaffAndDirector)]
public class NotificationsController : ControllerBase
{
    private readonly AppDbContext _db;
    public NotificationsController(AppDbContext db) => _db = db;

    public record Item(string Severity, string Title, string Detail, string Href);

    [HttpGet]
    public async Task<object> Get()
    {
        var role = User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value ?? "";
        var scope = User.ScopedPropertyIds();
        var now = DateTime.UtcNow;
        var items = new List<Item>();

        // Money with no home — Finance's daily first look.
        if (role is "Admin" or "Accountant")
        {
            var unmatched = await _db.MpesaTransactions.CountAsync(t => t.Status == "Unmatched");
            if (unmatched > 0)
                items.Add(new("urgent", $"{unmatched} unmatched M-Pesa payment{(unmatched > 1 ? "s" : "")}",
                    "Money arrived with no matching unit or phone — resolve it in the queue.", "/accounting"));

            var claims = await _db.PaymentClaims.CountAsync(c => c.Status == "Pending");
            if (claims > 0)
                items.Add(new("urgent", $"{claims} tenant payment{(claims > 1 ? "s" : "")} to confirm",
                    "Tenants reported Till, agent or cash payments. Check them against the statement and confirm.", "/accounting#claims"));
        }

        // Leases expiring — the renewal radar (scoped for Managers).
        var expQ = _db.Leases.Where(l => l.IsActive && l.EndDate <= now.AddDays(60));
        if (scope is not null) expQ = expQ.Where(l => scope.Contains(l.Unit!.PropertyId));
        var expiring = await expQ.CountAsync();
        if (expiring > 0 && role != "Director")
            items.Add(new("warn", $"{expiring} lease{(expiring > 1 ? "s" : "")} ending within 60 days",
                "Renew from the Tenants page before they lapse into vacancies.", "/tenants"));

        // Escalation: legal/eviction stages need senior eyes.
        if (role is "Admin" or "Director" or "Accountant")
        {
            var severe = await _db.DebtEscalations.CountAsync(d => d.Status == "Open" && d.Level >= 4);
            if (severe > 0)
                items.Add(new("urgent", $"{severe} debt case{(severe > 1 ? "s" : "")} at legal/eviction stage",
                    "Level 4–5 on the ladder — review and approve on Reports.", "/reports"));
        }

        // Approvals waiting (write-offs) — for the second pair of eyes.
        if (role is "Admin" or "Director")
        {
            var pending = await _db.WriteOffs.CountAsync(w => w.Status == "Pending");
            if (pending > 0)
                items.Add(new("warn", $"{pending} write-off{(pending > 1 ? "s" : "")} awaiting approval",
                    "An Accountant requested them — approve or reject in Finance.", "/finance"));
        }

        // Water readings not yet recorded this month (scoped).
        if (role is "Admin" or "Manager")
        {
            var period = now.ToString("yyyy-MM");
            var unitQ = _db.Units.AsQueryable();
            if (scope is not null) unitQ = unitQ.Where(u => scope.Contains(u.PropertyId));
            var total = await unitQ.CountAsync();
            var done = await _db.WaterReadings.CountAsync(w => w.Period == period);
            if (total - done > 0 && now.Day >= 20)
                items.Add(new("info", $"{total - done} water reading{(total - done > 1 ? "s" : "")} missing for {period}",
                    "Record them on Units before the billing run.", "/units"));
        }

        // Compliance: insurance and MRI deadlines.
        if (role is "Admin" or "Accountant" or "Director")
        {
            var insurance = await _db.InsurancePolicies.CountAsync(i => i.ExpiresAt <= now.AddDays(60));
            if (insurance > 0)
                items.Add(new("warn", $"{insurance} insurance polic{(insurance > 1 ? "ies" : "y")} expiring within 60 days",
                    "Review under Compliance before cover lapses.", "/compliance"));
            var mriDue = await _db.MriReturns.CountAsync(r => r.Status == "Draft" && r.DueDate <= now.AddDays(7));
            if (mriDue > 0)
                items.Add(new("urgent", $"{mriDue} MRI return{(mriDue > 1 ? "s" : "")} due within 7 days",
                    "File with KRA — drafts are under Finance → Owner tax.", "/finance"));
        }

        return new { count = items.Count, items };
    }
}
