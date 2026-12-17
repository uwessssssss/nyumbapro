using Microsoft.EntityFrameworkCore;
using NyumbaPro.Api.Entities;
using NyumbaPro.Api.Tenancy;

namespace NyumbaPro.Api.Data;

/// <summary>
/// The app's DbContext. Uses EF Core InMemory so it runs with no database.
/// Multi-tenancy is enforced by global query filters on TenantId.
///
/// IMPORTANT: the filter reads the instance property <see cref="CurrentTenantId"/>
/// (not a captured service). EF caches the model once, so the filter expression
/// must reference something evaluated per-DbContext-instance — this property is.
/// That keeps tenant isolation correct across requests, not frozen to the first.
/// </summary>
public class AppDbContext : DbContext
{
    private readonly ITenantContext _tenant;

    public AppDbContext(DbContextOptions<AppDbContext> options, ITenantContext tenant) : base(options)
        => _tenant = tenant;

    // Re-read per instance; the query filter binds to THIS, evaluated at query time.
    public Guid CurrentTenantId => _tenant.TenantId;

    public DbSet<SaasTenant> SaasTenants => Set<SaasTenant>();
    public DbSet<Property> Properties => Set<Property>();
    public DbSet<Unit> Units => Set<Unit>();
    public DbSet<Tenant> Tenants => Set<Tenant>();
    public DbSet<Owner> Owners => Set<Owner>();
    public DbSet<Lease> Leases => Set<Lease>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Expense> Expenses => Set<Expense>();
    public DbSet<Vendor> Vendors => Set<Vendor>();
    public DbSet<AppUser> AppUsers => Set<AppUser>();
    public DbSet<EtimsRecord> EtimsRecords => Set<EtimsRecord>();
    public DbSet<MaintenanceRequest> MaintenanceRequests => Set<MaintenanceRequest>();
    public DbSet<AccountingPeriod> AccountingPeriods => Set<AccountingPeriod>();
    public DbSet<LeaseRenewalRequest> LeaseRenewalRequests => Set<LeaseRenewalRequest>();
    public DbSet<TenantMessage> TenantMessages => Set<TenantMessage>();
    public DbSet<Notice> Notices => Set<Notice>();
    public DbSet<Invoice> Invoices => Set<Invoice>();
    public DbSet<InvoiceLine> InvoiceLines => Set<InvoiceLine>();
    public DbSet<WaterReading> WaterReadings => Set<WaterReading>();
    public DbSet<ManagerPropertyAssignment> ManagerAssignments => Set<ManagerPropertyAssignment>();
    public DbSet<CompanySettings> CompanySettings => Set<CompanySettings>();
    public DbSet<PaymentClaim> PaymentClaims => Set<PaymentClaim>();
    public DbSet<MpesaTransaction> MpesaTransactions => Set<MpesaTransaction>();
    public DbSet<TenantKyc> TenantKycs => Set<TenantKyc>();
    public DbSet<Guarantor> Guarantors => Set<Guarantor>();
    public DbSet<ChargeType> ChargeTypes => Set<ChargeType>();
    public DbSet<UnitCharge> UnitCharges => Set<UnitCharge>();
    public DbSet<PaymentAllocation> PaymentAllocations => Set<PaymentAllocation>();
    public DbSet<OwnerUnit> OwnerUnits => Set<OwnerUnit>();
    public DbSet<Vacancy> Vacancies => Set<Vacancy>();
    public DbSet<VacancyBrokerAssignment> VacancyBrokerAssignments => Set<VacancyBrokerAssignment>();
    public DbSet<MaintenancePhoto> MaintenancePhotos => Set<MaintenancePhoto>();
    public DbSet<Inspection> Inspections => Set<Inspection>();
    public DbSet<KeyRegister> KeyRegisters => Set<KeyRegister>();
    public DbSet<NoticeTemplate> NoticeTemplates => Set<NoticeTemplate>();
    public DbSet<AuditLog> AuditLogs => Set<AuditLog>();
    public DbSet<Document> Documents => Set<Document>();
    public DbSet<OwnerPayout> OwnerPayouts => Set<OwnerPayout>();
    public DbSet<ServiceChargeBudget> ServiceChargeBudgets => Set<ServiceChargeBudget>();
    public DbSet<InsurancePolicy> InsurancePolicies => Set<InsurancePolicy>();
    public DbSet<TenantBlacklist> TenantBlacklists => Set<TenantBlacklist>();
    public DbSet<CreditNote> CreditNotes => Set<CreditNote>();
    public DbSet<WriteOff> WriteOffs => Set<WriteOff>();
    public DbSet<Company> Companies => Set<Company>();
    public DbSet<DebtEscalation> DebtEscalations => Set<DebtEscalation>();
    public DbSet<DirectorPropertyAssignment> DirectorPropertyAssignments => Set<DirectorPropertyAssignment>();
    public DbSet<Attachment> Attachments => Set<Attachment>();
    public DbSet<LedgerAccount> LedgerAccounts => Set<LedgerAccount>();
    public DbSet<JournalEntry> JournalEntries => Set<JournalEntry>();
    public DbSet<JournalLine> JournalLines => Set<JournalLine>();
    public DbSet<BankStatementLine> BankStatementLines => Set<BankStatementLine>();
    public DbSet<Plan> Plans => Set<Plan>();                          // platform-level
    public DbSet<Subscription> Subscriptions => Set<Subscription>();  // platform-level
    public DbSet<StaffInvite> StaffInvites => Set<StaffInvite>();
    public DbSet<ConsentRecord> ConsentRecords => Set<ConsentRecord>();
    public DbSet<TaxProfile> TaxProfiles => Set<TaxProfile>();
    public DbSet<MriReturn> MriReturns => Set<MriReturn>();
    public DbSet<Deposit> Deposits => Set<Deposit>();
    public DbSet<Block> Blocks => Set<Block>();
    public DbSet<Broker> Brokers => Set<Broker>();
    public DbSet<Lead> Leads => Set<Lead>();
    public DbSet<BrokerCommission> BrokerCommissions => Set<BrokerCommission>();
    public DbSet<KycDocument> KycDocuments => Set<KycDocument>();
    public DbSet<OutboundMessage> OutboundMessages => Set<OutboundMessage>();
    public DbSet<Person> People => Set<Person>();                    // global — not company-scoped
    public DbSet<UserCompanyRole> UserCompanyRoles => Set<UserCompanyRole>();  // global bridge

    /// <summary>
    /// Postgres "timestamp with time zone" accepts only UTC DateTimes. Dates parsed from a
    /// query string or a CSV arrive as Kind=Unspecified and crashed P&amp;L and bank import.
    /// Every DateTime in the model is UTC: Unspecified is taken as UTC, Local converted.
    /// Applies to writes AND to parameters compared against these columns.
    /// </summary>
    protected override void ConfigureConventions(ModelConfigurationBuilder b)
    {
        b.Properties<DateTime>().HaveConversion<UtcDateTimeConverter>();
        b.Properties<DateTime?>().HaveConversion<NullableUtcDateTimeConverter>();
    }

    protected override void OnModelCreating(ModelBuilder b)
    {
        // ---- Explicit relationship config (don't let EF guess) ----
        // Property 1:many Unit — FK is Unit.PropertyId.
        b.Entity<Unit>()
            .HasOne(u => u.Property)
            .WithMany(p => p.Units)
            .HasForeignKey(u => u.PropertyId);

        // Lease → Tenant via LeaseTenantId (NOT the multi-tenancy TenantId column).
        // Without this, EF's convention would confuse the "Tenant" navigation with
        // the "TenantId" tenancy column and fail to build the model.
        b.Entity<Lease>()
            .HasOne(l => l.Tenant)
            .WithMany(t => t.Leases)
            .HasForeignKey(l => l.LeaseTenantId);

        // Lease → Unit via UnitId.
        b.Entity<Lease>()
            .HasOne(l => l.Unit)
            .WithMany(u => u.Leases)
            .HasForeignKey(l => l.UnitId);

        // Invoice 1:many InvoiceLine — explicit, like everything else.
        b.Entity<InvoiceLine>()
            .HasOne(l => l.Invoice)
            .WithMany(i => i.Lines)
            .HasForeignKey(l => l.InvoiceId);

        // Owner 1:many Unit — real FK now (Unit.OwnerId, nullable: company-owned units
        // have no owner). Explicitly configured so EF never guesses.
        b.Entity<Unit>()
            .HasOne(u => u.Owner)
            .WithMany(o => o.Units)
            .HasForeignKey(u => u.OwnerId)
            .IsRequired(false);

        // ---- Tenant isolation — each filter references CurrentTenantId (the
        // instance property), so EF evaluates it per query against the live tenant.
        b.Entity<Property>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Unit>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Tenant>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Owner>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Lease>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Payment>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Expense>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Vendor>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<AppUser>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<EtimsRecord>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<MaintenanceRequest>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Notice>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Invoice>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<InvoiceLine>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<WaterReading>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<ManagerPropertyAssignment>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<CompanySettings>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<PaymentClaim>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<MpesaTransaction>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<TenantKyc>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<Guarantor>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<ChargeType>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<UnitCharge>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<PaymentAllocation>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<OwnerUnit>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<Vacancy>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<VacancyBrokerAssignment>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<MaintenancePhoto>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<Inspection>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<KeyRegister>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<NoticeTemplate>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<AuditLog>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<Document>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<OwnerPayout>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<ServiceChargeBudget>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<InsurancePolicy>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<TenantBlacklist>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<CreditNote>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<WriteOff>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<Company>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<DebtEscalation>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<DirectorPropertyAssignment>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<Attachment>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<LedgerAccount>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<JournalEntry>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<JournalLine>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<BankStatementLine>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<StaffInvite>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<ConsentRecord>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<TaxProfile>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        b.Entity<MriReturn>().HasQueryFilter(x => x.TenantId == CurrentTenantId);
        // Plan + Subscription are platform-level — intentionally unfiltered.

        // ═══════════════════════════════════════════════════════════════
        // RELATIONSHIPS & CONSTRAINTS. InMemory ignores most of this, but it
        // is the contract the Neon/Postgres swap will create: real foreign
        // keys, indexes, and DeleteBehavior.Restrict everywhere money is
        // involved — you cannot cascade-delete a financial history.
        // ═══════════════════════════════════════════════════════════════

        // Core property graph
        b.Entity<Unit>().HasOne(u => u.Property).WithMany(pr => pr.Units).HasForeignKey(u => u.PropertyId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Unit>().HasOne(u => u.Owner).WithMany(o => o.Units).HasForeignKey(u => u.OwnerId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<Unit>().HasOne<Block>().WithMany().HasForeignKey(u => u.BlockId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<Block>().HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Lease>().HasOne(l => l.Tenant).WithMany(t => t.Leases).HasForeignKey(l => l.LeaseTenantId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Lease>().HasOne(l => l.Unit).WithMany(u => u.Leases).HasForeignKey(l => l.UnitId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<ManagerPropertyAssignment>().HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<ManagerPropertyAssignment>().HasOne<AppUser>().WithMany().HasForeignKey(x => x.ManagerUserId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<DirectorPropertyAssignment>().HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<JournalLine>().HasOne(x => x.Entry).WithMany(e => e.Lines).HasForeignKey(x => x.EntryId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<JournalLine>().HasOne<LedgerAccount>().WithMany().HasForeignKey(x => x.AccountId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<BankStatementLine>().HasOne<Payment>().WithMany().HasForeignKey(x => x.MatchedPaymentId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<DirectorPropertyAssignment>().HasOne<AppUser>().WithMany().HasForeignKey(x => x.DirectorUserId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<OwnerUnit>().HasOne<Owner>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<OwnerUnit>().HasOne<Unit>().WithMany().HasForeignKey(x => x.UnitId).OnDelete(DeleteBehavior.Cascade);

        // Billing chain — Restrict throughout: financial rows are immovable anchors.
        b.Entity<InvoiceLine>().HasOne(l => l.Invoice).WithMany(i => i.Lines).HasForeignKey(l => l.InvoiceId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Invoice>().HasOne<Unit>().WithMany().HasForeignKey(i => i.UnitId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<WaterReading>().HasOne<Unit>().WithMany().HasForeignKey(w => w.UnitId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Deposit>().HasOne<Lease>().WithMany().HasForeignKey(d => d.LeaseId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<UnitCharge>().HasOne<Unit>().WithMany().HasForeignKey(x => x.UnitId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<UnitCharge>().HasOne<ChargeType>().WithMany().HasForeignKey(x => x.ChargeTypeId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<PaymentAllocation>().HasOne<Payment>().WithMany().HasForeignKey(x => x.PaymentId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<PaymentAllocation>().HasOne<Invoice>().WithMany().HasForeignKey(x => x.InvoiceId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<MpesaTransaction>().HasOne<Payment>().WithMany().HasForeignKey(x => x.PaymentId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<CreditNote>().HasOne<Invoice>().WithMany().HasForeignKey(x => x.InvoiceId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<WriteOff>().HasOne<Invoice>().WithMany().HasForeignKey(x => x.InvoiceId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<DebtEscalation>().HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantRecordId).OnDelete(DeleteBehavior.Restrict);

        // Leasing chain
        b.Entity<Lead>().HasOne<Unit>().WithMany().HasForeignKey(x => x.UnitId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Lead>().HasOne<Broker>().WithMany().HasForeignKey(x => x.BrokerId).OnDelete(DeleteBehavior.SetNull);
        b.Entity<BrokerCommission>().HasOne<Broker>().WithMany().HasForeignKey(x => x.BrokerId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<BrokerCommission>().HasOne<Lead>().WithMany().HasForeignKey(x => x.LeadId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<Vacancy>().HasOne<Unit>().WithMany().HasForeignKey(x => x.UnitId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<VacancyBrokerAssignment>().HasOne<Vacancy>().WithMany().HasForeignKey(x => x.VacancyId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<VacancyBrokerAssignment>().HasOne<Broker>().WithMany().HasForeignKey(x => x.BrokerId).OnDelete(DeleteBehavior.Cascade);

        // People & compliance
        b.Entity<TenantKyc>().HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantRecordId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<KycDocument>().HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantRecordId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Guarantor>().HasOne<Tenant>().WithMany().HasForeignKey(x => x.TenantRecordId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<TaxProfile>().HasOne<Owner>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<MriReturn>().HasOne<Owner>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<OwnerPayout>().HasOne<Owner>().WithMany().HasForeignKey(x => x.OwnerId).OnDelete(DeleteBehavior.Restrict);

        // Property ops
        b.Entity<MaintenancePhoto>().HasOne<MaintenanceRequest>().WithMany().HasForeignKey(x => x.MaintenanceRequestId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Inspection>().HasOne<Unit>().WithMany().HasForeignKey(x => x.UnitId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<KeyRegister>().HasOne<Unit>().WithMany().HasForeignKey(x => x.UnitId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<InsurancePolicy>().HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<ServiceChargeBudget>().HasOne<Property>().WithMany().HasForeignKey(x => x.PropertyId).OnDelete(DeleteBehavior.Cascade);

        // Platform
        b.Entity<Subscription>().HasOne<SaasTenant>().WithMany().HasForeignKey(x => x.SaasTenantId).OnDelete(DeleteBehavior.Cascade);
        b.Entity<Subscription>().HasOne<Plan>().WithMany().HasForeignKey(x => x.PlanId).OnDelete(DeleteBehavior.Restrict);
        b.Entity<UserCompanyRole>().HasOne<Person>().WithMany().HasForeignKey(x => x.PersonId).OnDelete(DeleteBehavior.Cascade);

        // ═══ UNIQUE CONSTRAINTS — business invariants the database itself defends ═══
        b.Entity<AppUser>().HasIndex(u => new { u.TenantId, u.Email }).IsUnique();       // one account per email per company
        b.Entity<Person>().HasIndex(x => x.Email).IsUnique();                            // global identity
        b.Entity<ChargeType>().HasIndex(x => new { x.TenantId, x.Code }).IsUnique();
        b.Entity<Unit>().HasIndex(x => new { x.TenantId, x.PropertyId, x.UnitNumber }).IsUnique();   // no two "B-204" in one building
        b.Entity<Payment>().HasIndex(x => x.UnitId);                                                  // money joins on the exact unit
        b.Entity<MaintenanceRequest>().HasIndex(x => x.UnitId);     // charge codes unique per company
        b.Entity<WaterReading>().HasIndex(x => new { x.UnitId, x.Period }).IsUnique();   // one reading per unit per month
        b.Entity<Invoice>().HasIndex(x => new { x.TenantRecordId, x.Period, x.UnitId }); // billing lookups
        b.Entity<Invoice>().HasIndex(x => new { x.UnitId, x.Period }).IsUnique();         // a double-clicked billing run cannot double-bill
        b.Entity<MpesaTransaction>().HasIndex(x => new { x.TenantId, x.TransId }).IsUnique(); // Safaricom retries cannot double-credit
        b.Entity<StaffInvite>().HasIndex(x => x.Token).IsUnique();
        b.Entity<DirectorPropertyAssignment>().HasIndex(x => new { x.DirectorUserId, x.PropertyId }).IsUnique(); // one link per pair; many pairs both ways
        b.Entity<LedgerAccount>().HasIndex(x => new { x.TenantId, x.Code }).IsUnique();   // one 1100 per company
        b.Entity<Attachment>().HasIndex(x => new { x.EntityKind, x.EntityId });
        b.Entity<JournalLine>().HasIndex(x => x.AccountId);
        b.Entity<BankStatementLine>().HasIndex(x => x.Status);
        b.Entity<Subscription>().HasIndex(x => x.SaasTenantId).IsUnique();               // one subscription per company
        b.Entity<TaxProfile>().HasIndex(x => new { x.TenantId, x.OwnerId }).IsUnique();  // one tax profile per owner
        b.Entity<MriReturn>().HasIndex(x => new { x.OwnerId, x.Period }).IsUnique();     // one return per owner per month
        b.Entity<Payment>().HasIndex(x => x.PaidAt);
        b.Entity<Payment>().HasIndex(x => x.TenantRecordId);                             // statements, balances
        b.Entity<CreditNote>().HasIndex(x => x.InvoiceId);
        b.Entity<WriteOff>().HasIndex(x => x.InvoiceId);                                     // ledger scans
        b.Entity<AuditLog>().HasIndex(x => x.CreatedAt);

        // Company-first indexes. Every query is filtered by TenantId (the global query
        // filter), but none of the busy tables had an index starting with it, so each
        // company's query read every company's rows. (Audit, 16 Dec 2026.)
        b.Entity<Invoice>().HasIndex(x => new { x.TenantId, x.Period });
        b.Entity<Invoice>().HasIndex(x => new { x.TenantId, x.IssuedAt });
        b.Entity<Payment>().HasIndex(x => new { x.TenantId, x.PaidAt });
        b.Entity<Payment>().HasIndex(x => new { x.TenantId, x.IsMatched, x.IsReversed });   // the unmatched queue and "counts as received"
        b.Entity<Tenant>().HasIndex(x => x.TenantId);
        b.Entity<Lease>().HasIndex(x => new { x.TenantId, x.IsActive });
        b.Entity<JournalEntry>().HasIndex(x => new { x.TenantId, x.EntryDate });
        b.Entity<OutboundMessage>().HasIndex(x => new { x.TenantId, x.CreatedAt });
        b.Entity<MaintenanceRequest>().HasIndex(x => new { x.TenantId, x.Status });
        b.Entity<Expense>().HasIndex(x => new { x.TenantId, x.IncurredAt });
        // M-Pesa callbacks find the company by shortcode, across all companies.
        b.Entity<CompanySettings>().HasIndex(x => x.MpesaPaybill);
        b.Entity<CompanySettings>().HasIndex(x => x.MpesaTill);
        b.Entity<Deposit>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Block>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Broker>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<Lead>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<BrokerCommission>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<KycDocument>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<OutboundMessage>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        // Added later than the block above — and missed on first write, which is exactly
        // how a multi-tenant read leak happens: StampTenant() set TenantId correctly on
        // insert, so the rows looked fine, but with no filter every company could READ
        // every other company's closed periods, renewal requests and tenant messages.
        b.Entity<AccountingPeriod>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<LeaseRenewalRequest>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        b.Entity<TenantMessage>().HasQueryFilter(e => e.TenantId == CurrentTenantId);
        // Person + UserCompanyRole are intentionally unfiltered: identity is global (blueprint §1).
    }

    public override int SaveChanges()
    {
        StampTenant();
        return base.SaveChanges();
    }

    public override Task<int> SaveChangesAsync(CancellationToken ct = default)
    {
        StampTenant();
        return base.SaveChangesAsync(ct);
    }

    // New rows automatically get the current tenant id.
    /// <summary>
    /// Every new Payment / MaintenanceRequest gets its exact UnitId, wherever it was
    /// created: from THIS tenant's leases, the unit whose number matches (else their
    /// only active lease). Unit numbers repeat across buildings; tenant + number doesn't.
    /// </summary>
    private void FillUnitIds()
    {
        var pays = ChangeTracker.Entries<Payment>().Where(e => e.State == EntityState.Added && e.Entity.UnitId == null && e.Entity.TenantRecordId != Guid.Empty).Select(e => e.Entity).ToList();
        var reqs = ChangeTracker.Entries<MaintenanceRequest>().Where(e => e.State == EntityState.Added && e.Entity.UnitId == null && e.Entity.TenantRecordId != Guid.Empty).Select(e => e.Entity).ToList();
        if (pays.Count + reqs.Count == 0) return;

        var tids = pays.Select(p => p.TenantRecordId).Concat(reqs.Select(r => r.TenantRecordId)).Distinct().ToList();
        var leases = Leases.Local.Where(l => tids.Contains(l.LeaseTenantId)).Select(l => (Tid: l.LeaseTenantId, l.UnitId, l.IsActive)).ToList();
        leases.AddRange(Leases.AsNoTracking().Where(l => tids.Contains(l.LeaseTenantId))
            .Select(l => new { l.LeaseTenantId, l.UnitId, l.IsActive }).AsEnumerable()
            .Select(l => (Tid: l.LeaseTenantId, l.UnitId, l.IsActive)));
        var unitIds = leases.Select(l => l.UnitId).Distinct().ToList();
        var numbers = Units.Local.Where(u => unitIds.Contains(u.Id)).ToDictionary(u => u.Id, u => u.UnitNumber);
        foreach (var u in Units.AsNoTracking().Where(u => unitIds.Contains(u.Id)).Select(u => new { u.Id, u.UnitNumber }).ToList())
            numbers.TryAdd(u.Id, u.UnitNumber);

        Guid? Resolve(Guid tid, string number)
        {
            var mine = leases.Where(l => l.Tid == tid).Distinct().ToList();
            var hit = mine.Where(l => numbers.TryGetValue(l.UnitId, out var n) && string.Equals(n, number?.Trim(), StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(l => l.IsActive).Select(l => (Guid?)l.UnitId).FirstOrDefault();
            if (hit is not null) return hit;
            var active = mine.Where(l => l.IsActive).Select(l => l.UnitId).Distinct().ToList();
            return active.Count == 1 ? active[0] : null;
        }
        foreach (var p in pays) p.UnitId = Resolve(p.TenantRecordId, p.UnitNumber);
        foreach (var r in reqs) r.UnitId = Resolve(r.TenantRecordId, r.UnitNumber);
    }

    private void StampTenant()
    {
        FillUnitIds();
        foreach (var e in ChangeTracker.Entries<ITenantOwned>())
            if (e.State == EntityState.Added && e.Entity.TenantId == Guid.Empty)
            {
                // A company-owned row with no company is unreachable by anyone and
                // pollutes every count. Refuse it loudly instead of writing an orphan.
                if (CurrentTenantId == Guid.Empty)
                    throw new InvalidOperationException($"Refusing to save a {e.Entity.GetType().Name} with no company — no tenant context was set.");
                e.Entity.TenantId = CurrentTenantId;
            }
    }
}

public sealed class UtcDateTimeConverter : Microsoft.EntityFrameworkCore.Storage.ValueConversion.ValueConverter<DateTime, DateTime>
{
    public UtcDateTimeConverter() : base(v => ToUtc(v), v => DateTime.SpecifyKind(v, DateTimeKind.Utc)) { }
    internal static DateTime ToUtc(DateTime v) =>
        v.Kind == DateTimeKind.Utc ? v : v.Kind == DateTimeKind.Local ? v.ToUniversalTime() : DateTime.SpecifyKind(v, DateTimeKind.Utc);
}

public sealed class NullableUtcDateTimeConverter : Microsoft.EntityFrameworkCore.Storage.ValueConversion.ValueConverter<DateTime?, DateTime?>
{
    public NullableUtcDateTimeConverter() : base(
        v => v.HasValue ? UtcDateTimeConverter.ToUtc(v.Value) : v,
        v => v.HasValue ? DateTime.SpecifyKind(v.Value, DateTimeKind.Utc) : v) { }
}
