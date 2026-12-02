using Microsoft.EntityFrameworkCore;   // IgnoreQueryFilters / EF query extensions
using NyumbaPro.Api.Entities;
using NyumbaPro.Api.Tenancy;

namespace NyumbaPro.Api.Data;

/// <summary>
/// Seeds a demo company with realistic Kenyan data so every endpoint returns
/// something the moment the app starts — no setup, no empty screens in Swagger.
/// </summary>
public static class DemoSeed
{
    public static readonly Guid DemoTenantId = Guid.Parse("11111111-1111-1111-1111-111111111111");

    public static void Seed(AppDbContext db, ITenantContext tenant)
    {
        tenant.Set(DemoTenantId);
        // Guard against double-seeding (IgnoreQueryFilters so the tenant filter
        // doesn't hide existing rows during the check).
        if (db.SaasTenants.IgnoreQueryFilters().Any()) return;

        db.SaasTenants.Add(new SaasTenant { Id = DemoTenantId, CompanyName = "Acacia Property Management", Plan = "Growth", UnitQuota = 50 });
        // Second company — for the multi-company identity demo (blueprint §1).
        var baobabId = Guid.Parse("22222222-2222-2222-2222-222222222222");
        db.SaasTenants.Add(new SaasTenant { Id = baobabId, CompanyName = "Baobab Estates", Plan = "Starter", UnitQuota = 20 });
        // The platform's own tenant — home of the SuperAdmin, excluded from company lists.
        var platformId = Guid.Parse("00000000-0000-0000-0000-000000000001");
        db.SaasTenants.Add(new SaasTenant { Id = platformId, CompanyName = "— NyumbaPro Platform —", Plan = "—", UnitQuota = 0 });
        db.AppUsers.Add(new AppUser
        {
            TenantId = platformId, FullName = "Jawan (System Admin)", Email = "root@nyumbapro.app",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.SuperAdmin, Status = AppUserStatus.Active,
        });

        // Platform plans + Acacia's live subscription (growth).
        var planStarter = new Plan { Code = "starter", Name = "Starter", PriceKes = 2500, UnitLimit = 20 };
        var planGrowth = new Plan { Code = "growth", Name = "Growth", PriceKes = 6500, UnitLimit = 100 };
        var planAgency = new Plan { Code = "agency", Name = "Agency", PriceKes = 15000, UnitLimit = null };
        db.Plans.AddRange(planStarter, planGrowth, planAgency);
        db.Subscriptions.Add(new Subscription
        {
            SaasTenantId = DemoTenantId, PlanId = planGrowth.Id, Status = "Active",
            CurrentPeriodEnd = DateTime.UtcNow.AddMonths(1),
        });

        var prop = new Property { TenantId = DemoTenantId, Name = "Kileleshwa Heights", Address = "Ring Road, Kileleshwa, Nairobi" };
        var prop2 = new Property { TenantId = DemoTenantId, Name = "Westlands Court", Address = "Waiyaki Way, Westlands" };

        var u1 = new Unit { TenantId = DemoTenantId, Property = prop, UnitNumber = "B-204", Bedrooms = 2, RentAmount = 45000, ServiceCharge = 5000, DepositAmount = 45000 };
        var u2 = new Unit { TenantId = DemoTenantId, Property = prop, UnitNumber = "B-205", Bedrooms = 1, RentAmount = 32000, ServiceCharge = 4000, DepositAmount = 32000 };
        var u3 = new Unit { TenantId = DemoTenantId, Property = prop2, UnitNumber = "A-112", Bedrooms = 3, RentAmount = 78000, ServiceCharge = 8000, DepositAmount = 78000 };
        prop.Units.AddRange(new[] { u1, u2 });
        prop2.Units.Add(u3);

        var t1 = new Tenant { TenantId = DemoTenantId, FullName = "Mary Achieng", Phone = "254722000111", Email = "mary@example.co.ke", PaymentScore = 92 };
        var t2 = new Tenant { TenantId = DemoTenantId, FullName = "James Mwangi", Phone = "254733000222", PaymentScore = 64 };

        // Susan is a diaspora landlord (GBP home currency). She owns two units:
        // B-205 (occupied by James) and A-112 (vacant) — a realistic small portfolio.
        var owner = new Owner { TenantId = DemoTenantId, FullName = "Dr. Susan Kamau", Phone = "447700900000", Email = "susan@example.com", KraPin = "A001234567X", HomeCurrency = "GBP" };
        u2.Owner = owner;
        u3.Owner = owner;

        var lease1 = new Lease { TenantId = DemoTenantId, Tenant = t1, Unit = u1, StartDate = DateTime.UtcNow.AddMonths(-8), EndDate = DateTime.UtcNow.AddMonths(4), RentAmount = 45000, DepositAmount = 45000, OccupancyType = OccupancyType.TenantOfCompany, IsActive = true };
        u1.Leases.Add(lease1);
        t1.Leases.Add(lease1);
        // James rents Susan's B-205 directly from the owner.
        var lease2 = new Lease { TenantId = DemoTenantId, Tenant = t2, Unit = u2, StartDate = DateTime.UtcNow.AddMonths(-5), EndDate = DateTime.UtcNow.AddMonths(7), RentAmount = 32000, DepositAmount = 32000, OccupancyType = OccupancyType.TenantOfOwner, IsActive = true };
        u2.Leases.Add(lease2);
        t2.Leases.Add(lease2);

        // Blueprint §7: Property → Block → Unit hierarchy.
        var blockB = new Block { TenantId = DemoTenantId, PropertyId = prop.Id, Name = "Block B" };
        var blockA = new Block { TenantId = DemoTenantId, PropertyId = prop2.Id, Name = "Block A" };
        u1.BlockId = blockB.Id; u2.BlockId = blockB.Id; u3.BlockId = blockA.Id;
        db.Blocks.AddRange(blockB, blockA);

        db.Properties.AddRange(prop, prop2);
        db.Tenants.AddRange(t1, t2);
        db.Owners.Add(owner);
        db.Leases.AddRange(lease1, lease2);

        // Blueprint §7.3: deposits held against each lease.
        db.Deposits.AddRange(
            new Deposit { TenantId = DemoTenantId, LeaseId = lease1.Id, DepositType = "Security", Amount = 45000 },
            new Deposit { TenantId = DemoTenantId, LeaseId = lease1.Id, DepositType = "Utility", Amount = 5000 },
            new Deposit { TenantId = DemoTenantId, LeaseId = lease2.Id, DepositType = "Security", Amount = 32000 }
        );

        // Leasing chain: broker + a live lead on the vacant unit.
        var broker = new Broker { TenantId = DemoTenantId, Name = "Kevin Otieno", Phone = "254711223344", CommissionPctOfMonth = 50 };
        db.Brokers.Add(broker);
        // Kevin can log in — his portal shows HIS vacancies, leads and commissions.
        db.AppUsers.Add(new AppUser
        {
            TenantId = DemoTenantId, FullName = "Kevin Otieno", Email = "kevin@broker.co.ke",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Broker,
            Status = AppUserStatus.Active, LinkedRecordId = broker.Id,
        });
        // Directors — the many-to-many demo: Grace directs BOTH properties;
        // Peter co-directs Kileleshwa. So Kileleshwa answers to two directors,
        // and Grace oversees two properties.
        var grace = new AppUser
        {
            TenantId = DemoTenantId, FullName = "Grace Wambui", Email = "director@acacia.co.ke",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Director, Status = AppUserStatus.Active,
        };
        var peter = new AppUser
        {
            TenantId = DemoTenantId, FullName = "Peter Njoroge", Email = "peter.director@acacia.co.ke",
            PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Director, Status = AppUserStatus.Active,
        };
        db.AppUsers.AddRange(grace, peter);
        db.DirectorPropertyAssignments.AddRange(
            new DirectorPropertyAssignment { TenantId = DemoTenantId, DirectorUserId = grace.Id, PropertyId = prop.Id },
            new DirectorPropertyAssignment { TenantId = DemoTenantId, DirectorUserId = grace.Id, PropertyId = prop2.Id },
            new DirectorPropertyAssignment { TenantId = DemoTenantId, DirectorUserId = peter.Id, PropertyId = prop.Id });
        db.Leads.Add(new Lead { TenantId = DemoTenantId, UnitId = u3.Id, BrokerId = broker.Id, ProspectName = "Aisha Noor", ProspectPhone = "254722556677", Status = "Viewing", CreatedAt = DateTime.UtcNow.AddDays(-2) });

        // KYC: Mary verified ID, contract pending.
        db.KycDocuments.AddRange(
            new KycDocument { TenantId = DemoTenantId, TenantRecordId = t1.Id, DocType = "NationalId", FileName = "mary-id.pdf", Status = "Verified" },
            new KycDocument { TenantId = DemoTenantId, TenantRecordId = t1.Id, DocType = "LeaseContract", FileName = "lease-b204.pdf", Status = "Pending" }
        );

        db.Payments.AddRange(
            new Payment { TenantId = DemoTenantId, TenantRecordId = t1.Id, TenantName = "Mary Achieng", UnitNumber = "B-204", Channel = "M-Pesa", Amount = 50000, Reference = "SI92K3LMNO", PaidAt = DateTime.UtcNow.AddDays(-3), IsMatched = true },
            new Payment { TenantId = DemoTenantId, TenantRecordId = t1.Id, TenantName = "Mary Achieng", UnitNumber = "B-204", Channel = "M-Pesa", Amount = 50000, Reference = "SH81J2KABC", PaidAt = DateTime.UtcNow.AddDays(-34), IsMatched = true },
            // Unmatched — landed but not yet tied to a tenant/invoice (the accountant's worklist).
            new Payment { TenantId = DemoTenantId, TenantRecordId = t2.Id, TenantName = "James Mwangi", UnitNumber = "B-205", Channel = "M-Pesa", Amount = 32000, Reference = "SJ44M8XQRS", PaidAt = DateTime.UtcNow.AddDays(-1), IsMatched = false },
            new Payment { TenantId = DemoTenantId, TenantRecordId = t2.Id, TenantName = "Unknown sender", UnitNumber = "—", Channel = "Bank", Amount = 78000, Reference = "TRF-99812", PaidAt = DateTime.UtcNow.AddHours(-6), IsMatched = false }
        );

        db.Expenses.AddRange(
            new Expense { TenantId = DemoTenantId, Description = "Borehole pump repair", Category = "Repairs", Amount = 18500, PropertyId = prop.Id, Status = "Posted" },
            new Expense { TenantId = DemoTenantId, Description = "Security guards (monthly)", Category = "Security", Amount = 42000, PropertyId = prop.Id, Status = "Draft" }
        );

        db.CompanySettings.Add(new CompanySettings
        {
            TenantId = DemoTenantId, CompanyName = "Acacia Property Managers",
            BillingCycleDay = 1, GracePeriodDays = 5, PenaltyType = "Percent", PenaltyValue = 5,
            VatRatePct = 16, MpesaPaybill = "888880", WhatsAppNumber = "254700111222", WaterRatePerUnitKes = 150,
        });

        // ── Schema-complete demo data (blueprint §4 entities) ──
        db.ChargeTypes.AddRange(
            new ChargeType { TenantId = DemoTenantId, Name = "Rent", Code = "RENT", IsRecurring = true, IsVatApplicable = false },
            new ChargeType { TenantId = DemoTenantId, Name = "Service Charge", Code = "SERVICE", IsRecurring = true, IsVatApplicable = true, DefaultAmount = 5000 },
            new ChargeType { TenantId = DemoTenantId, Name = "Water", Code = "WATER", IsRecurring = true, IsVatApplicable = false }
        );
        db.Guarantors.Add(new Guarantor { TenantId = DemoTenantId, TenantRecordId = t1.Id, FullName = "Joseph Achieng", Phone = "254720000111", NationalId = "12345678", EmployerName = "Kenya Power", IsVerified = true });
        // Kenya tax: Susan is a resident, MRI-registered landlord.
        db.TaxProfiles.Add(new TaxProfile { TenantId = DemoTenantId, OwnerId = owner.Id, KraPin = "A004512345K", IsResident = true, MriRegistered = true });
        // Kenya DPA 2019: Mary's consent to hold and process her records.
        db.ConsentRecords.Add(new ConsentRecord
        {
            TenantId = DemoTenantId, SubjectType = "Tenant", SubjectId = t1.Id,
            Method = "SignedForm", ConsentedAt = DateTime.UtcNow.AddMonths(-3),
            ScopeText = "I consent to Acacia Property Management collecting and processing my personal data (ID, contact, payment history) for tenancy administration, per the Data Protection Act 2019.",
        });
        db.Inspections.Add(new Inspection { TenantId = DemoTenantId, UnitId = u1.Id, PropertyId = prop.Id, Type = "Routine", ScheduledFor = DateTime.UtcNow.AddDays(7), Status = "Scheduled" });
        db.KeyRegisters.Add(new KeyRegister { TenantId = DemoTenantId, UnitId = u1.Id, KeyLabel = "B-204 main + gate", HolderName = "Mary Achieng", Status = "Issued" });
        var vac1 = new Vacancy { TenantId = DemoTenantId, UnitId = u3.Id, PropertyId = prop2.Id, AskingRent = 78000, Status = "Open" };
        db.Vacancies.Add(vac1);
        db.VacancyBrokerAssignments.Add(new VacancyBrokerAssignment { TenantId = DemoTenantId, VacancyId = vac1.Id, BrokerId = broker.Id });
        db.InsurancePolicies.Add(new InsurancePolicy { TenantId = DemoTenantId, PropertyId = prop.Id, Insurer = "Jubilee", PolicyNumber = "JUB-2026-0091", PremiumKes = 120000, ExpiresAt = DateTime.UtcNow.AddMonths(9) });
        db.ServiceChargeBudgets.Add(new ServiceChargeBudget { TenantId = DemoTenantId, PropertyId = prop.Id, Year = DateTime.UtcNow.Year, AnnualBudgetKes = 1200000, Notes = "Security, cleaning, common-area electricity." });
        db.NoticeTemplates.Add(new NoticeTemplate { TenantId = DemoTenantId, Name = "Water interruption", Body = "Dear resident, water will be interrupted on {date} from {start} to {end} for maintenance." });
        db.AuditLogs.Add(new AuditLog { TenantId = DemoTenantId, Actor = "System", Action = "Seed.Init", EntityType = "Company", Detail = "Demo data initialised." });
        db.Companies.Add(new Company { TenantId = DemoTenantId, Name = "Acacia Property Management", KraPin = "P051234567X", IsActive = true });

        var period = DateTime.UtcNow.ToString("yyyy-MM");
        db.WaterReadings.AddRange(
            new WaterReading { TenantId = DemoTenantId, UnitId = u1.Id, UnitNumber = "B-204", Period = period, PreviousReading = 412, CurrentReading = 419, RatePerUnitKes = 150 },
            new WaterReading { TenantId = DemoTenantId, UnitId = u2.Id, UnitNumber = "B-205", Period = period, PreviousReading = 233, CurrentReading = 238, RatePerUnitKes = 150 }
        );

        db.Notices.Add(new Notice
        {
            TenantId = DemoTenantId, Title = "Water maintenance this Saturday",
            Body = "Nairobi Water will service the mains between 9am and 1pm on Saturday. Please store enough water for the morning.",
            PostedBy = "Acacia Management", CreatedAt = DateTime.UtcNow.AddDays(-1),
        });

        db.MaintenanceRequests.Add(new MaintenanceRequest
        {
            TenantId = DemoTenantId, TenantRecordId = t1.Id, TenantName = "Mary Achieng",
            UnitNumber = "B-204", Category = "Plumbing", Title = "Kitchen tap leaking",
            Description = "Constant drip under the sink since yesterday.", Status = "Open",
            CreatedAt = DateTime.UtcNow.AddHours(-5),
        });

        db.Vendors.AddRange(
            new Vendor { TenantId = DemoTenantId, Name = "John Otieno", Phone = "254700111222", Trades = "Plumbing,Electrical", JobsCompleted = 14 },
            new Vendor { TenantId = DemoTenantId, Name = "Grace Wairimu", Phone = "254700333444", Trades = "Painting,Cleaning", JobsCompleted = 7 }
        );

        var mgr1 = new AppUser { TenantId = DemoTenantId, FullName = "Susan Manager", Email = "manager@acacia.co.ke", PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Manager, Status = AppUserStatus.Active };
        // Second manager — James runs Westlands Court ONLY (blueprint §1.3 scoping demo).
        var mgr2 = new AppUser { TenantId = DemoTenantId, FullName = "James Kamau", Email = "james@acacia.co.ke", PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Manager, Status = AppUserStatus.Active };

        db.AppUsers.AddRange(
            new AppUser { TenantId = DemoTenantId, FullName = "Admin User", Email = "admin@acacia.co.ke", PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Admin, Status = AppUserStatus.Active, LastLoginAt = DateTime.UtcNow.AddHours(-2) },
            new AppUser { TenantId = DemoTenantId, FullName = "Peter Njoroge", Email = "accountant@acacia.co.ke", PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Accountant, Status = AppUserStatus.Active },
            mgr1,
            // A tenant login, linked to Mary Achieng's tenant record, for the resident portal.
            new AppUser { TenantId = DemoTenantId, FullName = "Mary Achieng", Email = "mary@example.co.ke", PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Tenant, Status = AppUserStatus.Active, LinkedRecordId = t1.Id },
            mgr2,
            // An owner login, linked to Susan's landlord record, for the owner portal.
            new AppUser { TenantId = DemoTenantId, FullName = "Dr. Susan Kamau", Email = "susan@example.com", PasswordHash = BCrypt.Net.BCrypt.HashPassword("Password123!"), Role = AppRole.Owner, Status = AppUserStatus.Active, LinkedRecordId = owner.Id }
        );

        // Blueprint §4.3.3: every property has exactly one Manager.
        // Susan Manager runs Kileleshwa Heights; James Kamau runs Westlands Court.
        db.ManagerAssignments.AddRange(
            new ManagerPropertyAssignment { TenantId = DemoTenantId, ManagerUserId = mgr1.Id, PropertyId = prop.Id },
            new ManagerPropertyAssignment { TenantId = DemoTenantId, ManagerUserId = mgr2.Id, PropertyId = prop2.Id }
        );

        // Blueprint §1: global identity. Susan is Owner at Acacia AND Director at Baobab —
        // one email, two companies, a company picker at login.
        var susanPerson = new Person { Email = "susan@example.com", FullName = "Dr. Susan Kamau" };
        db.People.Add(susanPerson);
        db.UserCompanyRoles.AddRange(
            new UserCompanyRole { PersonId = susanPerson.Id, CompanyTenantId = DemoTenantId, Role = AppRole.Owner, LinkedRecordId = owner.Id },
            new UserCompanyRole { PersonId = susanPerson.Id, CompanyTenantId = baobabId, Role = AppRole.Director }
        );

        db.SaveChanges();
    }
}
