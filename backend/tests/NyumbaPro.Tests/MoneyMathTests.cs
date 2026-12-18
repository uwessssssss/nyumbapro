using NyumbaPro.Api.Controllers;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;
using Xunit;

namespace NyumbaPro.Tests;

/// <summary>The money math every statement, payout and tax figure rests on.</summary>
public class MoneyMathTests
{
    static readonly Guid T1 = Guid.NewGuid(), U1 = Guid.NewGuid(), U2 = Guid.NewGuid();

    static Invoice Inv(string period, Guid unit, params (string type, decimal amt)[] lines)
    {
        var i = new Invoice { TenantRecordId = T1, UnitId = unit, Period = period, IssuedAt = DateTime.Parse(period + "-01T06:00:00Z").ToUniversalTime() };
        foreach (var (t, a) in lines) i.Lines.Add(new InvoiceLine { InvoiceId = i.Id, ChargeType = t, Amount = a });
        return i;
    }
    static Payment Pay(decimal amt, string when, Guid? unit = null, bool reversed = false, bool matched = true) =>
        new() { TenantRecordId = T1, Amount = amt, PaidAt = DateTime.Parse(when).ToUniversalTime(), IsReversed = reversed, IsMatched = matched, UnitId = unit ?? U1 };

    [Fact]
    public void Allocate_settles_oldest_invoice_first_and_rent_before_water_and_penalty()
    {
        var oct = Inv("2026-10", U1, (ChargeTypes.Penalty, 500), (ChargeTypes.Water, 1000), (ChargeTypes.Rent, 10000));
        var nov = Inv("2026-11", U1, (ChargeTypes.Rent, 10000));
        var a = BillingMath.Allocate(new() { nov, oct }, new() { Pay(10500, "2026-11-05") });

        Assert.Equal(10500, a[oct.Id].PaidTotal);
        Assert.Equal(10000, a[oct.Id].PaidByType[ChargeTypes.Rent]);
        Assert.Equal(500, a[oct.Id].PaidByType[ChargeTypes.Water]);        // water before penalty
        Assert.False(a[oct.Id].PaidByType.ContainsKey(ChargeTypes.Penalty)); // penalties last
        Assert.Equal(0, a[nov.Id].PaidTotal);
    }

    [Fact]
    public void Reversed_payments_count_for_nothing()
    {
        var oct = Inv("2026-10", U1, (ChargeTypes.Rent, 10000));
        var a = BillingMath.Allocate(new() { oct }, new() { Pay(10000, "2026-10-03", reversed: true) });
        Assert.Equal(10000, BillingMath.Owed(oct, a));
    }

    [Fact]
    public void Credit_notes_reduce_what_is_owed_and_push_cash_to_the_next_invoice()
    {
        var oct = Inv("2026-10", U1, (ChargeTypes.Rent, 20348));
        var nov = Inv("2026-11", U1, (ChargeTypes.Rent, 10000));
        var credits = new Dictionary<Guid, decimal> { [oct.Id] = 5000 };
        var a = BillingMath.Allocate(new() { oct, nov }, new() { Pay(22000, "2026-11-02") }, credits);

        Assert.Equal(15348, a[oct.Id].PaidTotal);          // capped at the collectible 15,348 (audit #8)
        Assert.Equal(0, BillingMath.Owed(oct, a));
        Assert.Equal(6652, a[nov.Id].PaidTotal);
        Assert.Equal(3348, BillingMath.Owed(nov, a));
    }

    [Fact]
    public void SplitPayments_attributes_each_payment_and_keeps_advance_rent_as_unapplied()
    {
        var oct = Inv("2026-10", U1, (ChargeTypes.Rent, 10000), (ChargeTypes.Water, 1000));
        var p1 = Pay(6000, "2026-10-05");
        var p2 = Pay(8000, "2026-11-01");
        var s = BillingMath.SplitPayments(new() { oct }, new() { p2, p1 });   // order must not matter

        Assert.Equal(6000, s.Where(x => x.PaymentId == p1.Id).Sum(x => x.Amount));
        Assert.Equal(4000, s.Single(x => x.PaymentId == p2.Id && x.Type == ChargeTypes.Rent).Amount);
        Assert.Equal(1000, s.Single(x => x.PaymentId == p2.Id && x.Type == ChargeTypes.Water).Amount);
        var adv = s.Single(x => x.PaymentId == p2.Id && x.Type == "Unapplied");
        Assert.Equal(3000, adv.Amount);
        Assert.Null(adv.InvoiceId);
        Assert.Equal(U1, adv.UnitId);
        // Split and Allocate agree on totals.
        Assert.Equal(BillingMath.Allocate(new() { oct }, new() { p1, p2 })[oct.Id].PaidTotal, s.Where(x => x.InvoiceId == oct.Id).Sum(x => x.Amount));
    }

    [Fact]
    public void SplitPayments_tags_each_slice_with_the_invoice_unit_not_the_unit_number()
    {
        var a = Inv("2026-10", U1, (ChargeTypes.Rent, 1000));
        var b = Inv("2026-11", U2, (ChargeTypes.Rent, 1000));
        var s = BillingMath.SplitPayments(new() { a, b }, new() { Pay(2000, "2026-11-03") });
        Assert.Equal(1000, s.Where(x => x.UnitId == U1).Sum(x => x.Amount));
        Assert.Equal(1000, s.Where(x => x.UnitId == U2).Sum(x => x.Amount));
    }

    [Theory]
    [InlineData(23_999, false)]          // 287,988 a year — below the floor
    [InlineData(24_000, true)]           // 288,000 a year — in
    [InlineData(1_250_000, true)]        // 15m a year — in
    [InlineData(1_250_001, false)]       // above the ceiling
    public void Mri_applies_only_inside_the_band(decimal monthly, bool inRegime)
    {
        var m = KenyaTax.ComputeMri(monthly);
        Assert.Equal(inRegime, m.InRegime);
        Assert.Equal(inRegime ? Math.Round(monthly * 0.075m, 0) : 0, m.TaxKes);
    }

    [Fact]
    public void Mri_withholding_credit_reduces_net_never_below_zero()
    {
        var m = KenyaTax.ComputeMri(100_000, whtCreditKes: 10_000);
        Assert.Equal(7_500, m.TaxKes);
        Assert.Equal(0, m.NetKes);
    }

    [Theory]
    [InlineData("2026-12", true)]
    [InlineData("2026-13", false)]
    [InlineData("garbage", false)]
    [InlineData(null, false)]
    public void TryMonth_validates(string? period, bool ok) => Assert.Equal(ok, TaxController.TryMonth(period, out _, out _));

    [Fact]
    public void TryMonth_uses_Nairobi_midnight()
    {
        TaxController.TryMonth("2026-12", out var start, out var end);
        Assert.Equal(new DateTime(2026, 11, 30, 21, 0, 0, DateTimeKind.Utc), start);   // 00:00 EAT on 1 Dec
        Assert.Equal(new DateTime(2026, 12, 31, 21, 0, 0, DateTimeKind.Utc), end);
    }

    [Theory]
    [InlineData("SERVICE", "Service Charge", true)]
    [InlineData("RENT", "Rent", true)]
    [InlineData("WTR", "Water bill", true)]
    [InlineData("GARB", "Garbage", false)]
    [InlineData("SEC", "Security", false)]
    public void Catalogue_entries_that_mirror_lease_charges_are_built_in(string code, string name, bool builtIn) =>
        Assert.Equal(builtIn, ChargeTypes.IsBuiltIn(code, name));

    [Fact]
    public void Expired_trial_locks_paid_plan_gets_seven_days_grace()
    {
        var now = new DateTime(2026, 12, 16, 12, 0, 0, DateTimeKind.Utc);
        Assert.True(SubscriptionGate.Evaluate(new Subscription { Status = "Trialing", TrialEndsAt = now.AddDays(-1) }, now).Locked);
        Assert.False(SubscriptionGate.Evaluate(new Subscription { Status = "Trialing", TrialEndsAt = now.AddDays(2) }, now).Locked);
        Assert.False(SubscriptionGate.Evaluate(new Subscription { Status = "Active", CurrentPeriodEnd = now.AddDays(-6) }, now).Locked);
        Assert.True(SubscriptionGate.Evaluate(new Subscription { Status = "Active", CurrentPeriodEnd = now.AddDays(-8) }, now).Locked);
        Assert.False(SubscriptionGate.Evaluate(null, now).Locked);
    }

    [Theory]
    [InlineData(DateTimeKind.Unspecified)]
    [InlineData(DateTimeKind.Utc)]
    public void Dates_without_a_zone_are_stored_as_UTC(DateTimeKind kind)
    {
        var v = UtcDateTimeConverter.ToUtc(new DateTime(2026, 12, 1, 8, 0, 0, kind));
        Assert.Equal(DateTimeKind.Utc, v.Kind);
        Assert.Equal(8, v.Hour);
    }

    [Fact]
    public void Unconfirmed_payments_do_not_settle_invoices_or_count_as_collected()
    {
        // An "Unknown sender" bank transfer waiting to be matched is not the tenant's
        // money yet: it must not clear their balance or be paid out to the owner.
        var oct = Inv("2026-10", U1, (ChargeTypes.Rent, 10000));
        var pending = Pay(10000, "2026-10-05", matched: false);
        var alloc = BillingMath.Allocate(new() { oct }, new() { pending });
        Assert.Equal(0, alloc[oct.Id].PaidTotal);
        Assert.Empty(BillingMath.SplitPayments(new() { oct }, new() { pending }));

        var confirmed = Pay(10000, "2026-10-05");
        Assert.Equal(10000, BillingMath.Allocate(new() { oct }, new() { pending, confirmed })[oct.Id].PaidTotal);
    }

    [Fact]
    public void Allocate_keeps_each_tenants_payments_to_that_tenant()
    {
        var other = Guid.NewGuid();
        var mine = Inv("2026-10", U1, (ChargeTypes.Rent, 10000));
        var theirs = Inv("2026-10", Guid.NewGuid(), (ChargeTypes.Rent, 8000));
        theirs.TenantRecordId = other;
        var p = Pay(8000, "2026-10-03"); p.TenantRecordId = other;
        var alloc = BillingMath.Allocate(new() { mine, theirs }, new() { p, Pay(4000, "2026-10-04") });
        Assert.Equal(4000, alloc[mine.Id].PaidTotal);
        Assert.Equal(8000, alloc[theirs.Id].PaidTotal);
    }

    [Fact]
    public void Only_staff_roles_can_be_invited()
    {
        Assert.True(StaffRoles.IsInvitable(AppRole.Manager));
        Assert.False(StaffRoles.IsInvitable(AppRole.SuperAdmin));
        Assert.False(StaffRoles.IsInvitable(AppRole.Tenant));
        Assert.False(StaffRoles.IsInvitable(AppRole.Owner));
    }
}
