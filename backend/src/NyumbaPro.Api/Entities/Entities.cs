namespace NyumbaPro.Api.Entities;

// ============================================================================
//  STANDALONE ENTITIES — self-contained and clean, so the app runs on its own.
//  THIS IS YOUR SWAP-POINT: when integrating, replace these with your real
//  46-entity model (or align names). Every controller/service uses these via
//  AppDbContext, so changing them here is the single place to start.
//  All entities carry TenantId for multi-tenancy.
// ============================================================================

public interface ITenantOwned { Guid TenantId { get; set; } }

public enum OccupancyType { TenantOfCompany, TenantOfOwner, OwnerOccupied }
public enum AppRole
{
    Admin, Manager, Accountant, Director, Owner, Tenant,
    Broker,       // external agent portal — their vacancies, leads, commissions
    SuperAdmin,   // platform level — runs NyumbaPro itself, provisions companies
}

/// <summary>The only roles a company may invite. Everything else (SuperAdmin, Owner,
/// Tenant, Broker) is created by its own flow — an invite used to accept ANY role,
/// so a company admin could mint a platform SuperAdmin.</summary>
public static class StaffRoles
{
    public static bool IsInvitable(AppRole r) => r is AppRole.Admin or AppRole.Manager or AppRole.Accountant or AppRole.Director;
}
public enum AppUserStatus { Invited, Active, Suspended }

public class SaasTenant
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string CompanyName { get; set; } = "";
    public string Plan { get; set; } = "Growth";
    public int UnitQuota { get; set; } = 50;
    public bool IsActive { get; set; } = true;
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class Property : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Name { get; set; } = "";
    public string? Address { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public List<Unit> Units { get; set; } = new();
}

public class Unit : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid PropertyId { get; set; }
    public Property? Property { get; set; }
    public Guid? BlockId { get; set; }          // blueprint §7: Property → Block → Unit
    public Guid? OwnerId { get; set; }          // landlord who owns this unit (nullable — company-owned if null)
    public Owner? Owner { get; set; }
    public string UnitNumber { get; set; } = "";
    public int Bedrooms { get; set; }
    public decimal RentAmount { get; set; }
    public decimal ServiceCharge { get; set; }
    public decimal DepositAmount { get; set; }
    public List<Lease> Leases { get; set; } = new();
}

public class Tenant : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string FullName { get; set; } = "";
    public string Phone { get; set; } = "";
    public string? Email { get; set; }
    public string? NationalId { get; set; }
    public int? PaymentScore { get; set; }
    public bool IsArchived { get; set; }
    public List<Lease> Leases { get; set; } = new();
}

public class Owner : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string FullName { get; set; } = "";
    public string Phone { get; set; } = "";
    public string? Email { get; set; }
    public string? KraPin { get; set; }
    public string HomeCurrency { get; set; } = "KES";
    public List<Unit> Units { get; set; } = new();
}

public class Lease : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid LeaseTenantId { get; set; }
    public Tenant? Tenant { get; set; }
    public Guid UnitId { get; set; }
    public Unit? Unit { get; set; }
    public DateTime StartDate { get; set; }
    public DateTime EndDate { get; set; }
    public decimal RentAmount { get; set; }
    public decimal DepositAmount { get; set; }
    public OccupancyType OccupancyType { get; set; }
    public bool IsActive { get; set; } = true;
    public string? TerminationReason { get; set; }
}

public class Payment : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }
    public string TenantName { get; set; } = "";
    public string UnitNumber { get; set; } = "";
    /// <summary>The exact unit paid for. Unit NUMBERS repeat across buildings — join money
    /// on this, never on UnitNumber (kept for display). Filled on save from the tenant's lease.</summary>
    public Guid? UnitId { get; set; }
    public string Channel { get; set; } = "";
    public decimal Amount { get; set; }
    public string Reference { get; set; } = "";
    public DateTime PaidAt { get; set; } = DateTime.UtcNow;
    public bool IsMatched { get; set; }
    public string? ReceiptNumber { get; set; }
    public bool IsReversed { get; set; }
    public string? ReversalReason { get; set; }
}

public class Expense : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Description { get; set; } = "";
    public string Category { get; set; } = "General";
    public decimal Amount { get; set; }
    public Guid? PropertyId { get; set; }
    public DateTime IncurredAt { get; set; } = DateTime.UtcNow;
    public string Status { get; set; } = "Draft";
}

public class Vendor : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Trades { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public int JobsCompleted { get; set; }
    public string? Email { get; set; }
    public decimal TotalBilledKes { get; set; }        // sum of actual costs across closed jobs
    public int RatingSum { get; set; }                 // 1-5 stars accumulated
    public int RatingCount { get; set; }
}

public class AppUser : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string FullName { get; set; } = "";
    public string Email { get; set; } = "";
    public string PasswordHash { get; set; } = "";   // BCrypt hash — never plaintext
    public AppRole Role { get; set; }
    public AppUserStatus Status { get; set; } = AppUserStatus.Active;
    public Guid? LinkedRecordId { get; set; }
    public DateTime? LastLoginAt { get; set; }
}

/// <summary>A record of an eTIMS invoice issued through the workspace (the log).</summary>
public class EtimsRecord : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string InvoiceNumber { get; set; } = "";
    public string ControlCode { get; set; } = "";
    public string BuyerName { get; set; } = "";
    public decimal TotalKes { get; set; }
    public decimal VatKes { get; set; }
    public DateTime IssuedAt { get; set; } = DateTime.UtcNow;
    public bool Simulated { get; set; }
}

/// <summary>Blueprint §7.3: money held against a lease — refunded at move-out
/// after outstanding balances and deductions.</summary>
public class Deposit : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid LeaseId { get; set; }
    public string DepositType { get; set; } = "Security";  // Security | Utility | Key
    public decimal Amount { get; set; }
    public string Status { get; set; } = "Held";           // Held | Refunded | Forfeited
    public string? Note { get; set; }
}

/// <summary>Blueprint §7: Property → Block → Unit hierarchy.</summary>
public class Block : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid PropertyId { get; set; }
    public string Name { get; set; } = "";
}

/// <summary>External agent who brings leads; earns commission on conversion.</summary>
public class Broker : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Name { get; set; } = "";
    public string Phone { get; set; } = "";
    public decimal CommissionPctOfMonth { get; set; } = 50;  // % of first month's rent
    public bool IsActive { get; set; } = true;
}

/// <summary>Blueprint §7: Vacancy → Broker → Lead → Tenant+Lease chain.</summary>
public class Lead : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid UnitId { get; set; }
    public Guid? BrokerId { get; set; }
    public string ProspectName { get; set; } = "";
    public string ProspectPhone { get; set; } = "";
    public string Status { get; set; } = "New";             // New | Viewing | Converted | Lost
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public class BrokerCommission : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid BrokerId { get; set; }
    public Guid LeadId { get; set; }
    public decimal AmountKes { get; set; }
    public string Status { get; set; } = "Pending";         // Pending | Paid
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>KYC document metadata for a tenant (files live in blob storage in production).</summary>
public class KycDocument : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }
    public string DocType { get; set; } = "NationalId";     // NationalId | Passport | LeaseContract
    public string FileName { get; set; } = "";
    public string Status { get; set; } = "Pending";         // Pending | Verified
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Outbound comms log — WhatsApp/SMS in production, simulated and
/// logged here so the demo shows exactly what would be sent.</summary>
public class OutboundMessage : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Channel { get; set; } = "WhatsApp";
    public string To { get; set; } = "";
    public string Body { get; set; } = "";
    public string Context { get; set; } = "";               // e.g. Escalation L1, Notice, Receipt
    public string Status { get; set; } = "Simulated";       // Queued | Sent | Failed | Simulated
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    // ── delivery record: what actually happened when we tried to send ──
    public string? Subject { get; set; }                    // email only
    public string Purpose { get; set; } = "General";        // Receipt | Reminder | Notice | Invite | Escalation | RentReview | Statement
    public string? Provider { get; set; }                   // AfricasTalking | Smtp | Meta | (none = simulated)
    public string? ProviderRef { get; set; }                // the provider's message id — your proof it left
    public string? Error { get; set; }
    public int Attempts { get; set; }
    public DateTime? SentAt { get; set; }
    public decimal CostKes { get; set; }                    // SMS isn't free; the outbox is also a bill
    public string? RelatedKind { get; set; }
    public Guid? RelatedId { get; set; }
}

/// <summary>Blueprint §1: a human being — NOT company-scoped. One person can hold
/// roles in many companies via UserCompanyRole.</summary>
public class Person
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Email { get; set; } = "";
    public string FullName { get; set; } = "";
}

/// <summary>Blueprint §1: person ↔ company ↔ role. The multi-company bridge.</summary>
public class UserCompanyRole
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid PersonId { get; set; }
    public Guid CompanyTenantId { get; set; }               // which SaaS tenant
    public AppRole Role { get; set; }
    public Guid? LinkedRecordId { get; set; }               // owner/tenant record in that company
}

// ═══════════════════════════════════════════════════════════════════════
// Blueprint §4 schema completion — entities added to match the full spec.
// ═══════════════════════════════════════════════════════════════════════

/// <summary>§4.4.1 Company — the tenant/organisation (mirrors SaasTenant; kept as the
/// blueprint-named entity. CompanySettings holds its billing config).</summary>
public class Company : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Name { get; set; } = "";
    public string? RegistrationNo { get; set; }
    public string? KraPin { get; set; }
    public bool IsActive { get; set; } = true;
}

/// <summary>§4.7 A persisted debt-escalation record (the ladder, stored not just computed).</summary>
public class DebtEscalation : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }
    public Guid PropertyId { get; set; }
    public int Level { get; set; }                          // 1..5
    public string Stage { get; set; } = "Reminder";
    public decimal BalanceKes { get; set; }
    public int DaysOverdue { get; set; }
    public string Status { get; set; } = "Open";            // Open, Resolved
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>§4.4.5 Owner ↔ Unit link (an owner can hold many units).</summary>
public class OwnerUnit : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid OwnerId { get; set; }
    public Guid UnitId { get; set; }
    public decimal OwnershipPct { get; set; } = 100;
}

/// <summary>§4.7 A vacant unit advertised for letting.</summary>
public class Vacancy : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid UnitId { get; set; }
    public Guid PropertyId { get; set; }
    public decimal AskingRent { get; set; }
    public DateTime AvailableFrom { get; set; } = DateTime.UtcNow;
    public string Status { get; set; } = "Open";            // Open, UnderOffer, Filled, Withdrawn
}

/// <summary>§4.7 Assigns a broker to work a vacancy.</summary>
public class VacancyBrokerAssignment : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid VacancyId { get; set; }
    public Guid BrokerId { get; set; }
    public DateTime AssignedAt { get; set; } = DateTime.UtcNow;
    public bool IsActive { get; set; } = true;
}

/// <summary>§4.7 A photo attached to a maintenance request.</summary>
public class MaintenancePhoto : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid MaintenanceRequestId { get; set; }
    public string PhotoUrl { get; set; } = "";
    public string Stage { get; set; } = "Before";           // Before, After
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>§4.7 A property/unit inspection record.</summary>
public class Inspection : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid UnitId { get; set; }
    public Guid PropertyId { get; set; }
    public string Type { get; set; } = "Routine";           // MoveIn, MoveOut, Routine
    public DateTime ScheduledFor { get; set; } = DateTime.UtcNow;
    public string Status { get; set; } = "Scheduled";       // Scheduled, Completed, Cancelled
    public string? Findings { get; set; }
    public Guid? InspectedBy { get; set; }
}

/// <summary>§4.7 Physical key issue/return tracking.</summary>
public class KeyRegister : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid UnitId { get; set; }
    public string KeyLabel { get; set; } = "";
    public string HolderName { get; set; } = "";
    public string Status { get; set; } = "Issued";          // Issued, Returned, Lost
    public DateTime IssuedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ReturnedAt { get; set; }
}

/// <summary>§4.7 A reusable notice template.</summary>
public class NoticeTemplate : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Name { get; set; } = "";
    public string Body { get; set; } = "";
}

/// <summary>§4.7 Immutable audit trail of who did what.</summary>
public class AuditLog : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Actor { get; set; } = "";                 // user name/email
    public string Action { get; set; } = "";                // e.g. "Payment.Reverse"
    public string EntityType { get; set; } = "";
    public Guid? EntityId { get; set; }
    public string? Detail { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>§4.7 A generic uploaded document, polymorphic by EntityType.</summary>
public class Document : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string EntityType { get; set; } = "";            // Tenant, Lease, Property, ...
    public Guid EntityId { get; set; }
    public string FileName { get; set; } = "";
    public string Url { get; set; } = "";
    public DateTime UploadedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>§4.7 An owner payout run with an approval lifecycle.</summary>
public class OwnerPayout : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid OwnerId { get; set; }
    public string Period { get; set; } = "";                // YYYY-MM
    public decimal GrossKes { get; set; }
    public decimal FeeKes { get; set; }
    public decimal NetKes { get; set; }
    public string Status { get; set; } = "Draft";           // Draft, Approved, Paid
    public Guid? ApprovedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>§4.7 Per-unit service-charge budget for a year.</summary>
public class ServiceChargeBudget : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid PropertyId { get; set; }
    public int Year { get; set; }
    public decimal AnnualBudgetKes { get; set; }
    public string? Notes { get; set; }
}

/// <summary>§4.7 An insurance policy on a property.</summary>
public class InsurancePolicy : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid PropertyId { get; set; }
    public string Insurer { get; set; } = "";
    public string PolicyNumber { get; set; } = "";
    public decimal PremiumKes { get; set; }
    public DateTime ExpiresAt { get; set; }
}

/// <summary>§4.7 A blacklisted tenant (company-level).</summary>
public class TenantBlacklist : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string FullName { get; set; } = "";
    public string Phone { get; set; } = "";
    public string Reason { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>§4.7 A credit note against an invoice.</summary>
public class CreditNote : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid InvoiceId { get; set; }
    public decimal Amount { get; set; }
    public string Reason { get; set; } = "";
    public Guid? IssuedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>§4.7 A write-off with create→approve workflow.</summary>
public class WriteOff : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid InvoiceId { get; set; }
    public decimal Amount { get; set; }
    public string Reason { get; set; } = "";
    public string Status { get; set; } = "Pending";         // Pending, Approved, Rejected
    public Guid? RequestedBy { get; set; }
    public Guid? ApprovedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}


// ═══════════════════════════════════════════════════════════════════════

/// <summary>§4.5.2 KYC document with verification workflow.</summary>
public class TenantKyc : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }
    public string DocumentType { get; set; } = "NationalId"; // NationalId,Passport,KraPin,Payslip,EmployerLetter,Reference,GuarantorId,Photo
    public string DocumentUrl { get; set; } = "";
    public string Status { get; set; } = "Pending";          // Pending, Verified, Rejected
    public Guid? VerifiedBy { get; set; }
    public DateTime? VerifiedAt { get; set; }
}

/// <summary>§4.5.3 A guarantor standing behind a tenant.</summary>
public class Guarantor : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }
    public string FullName { get; set; } = "";
    public string Phone { get; set; } = "";
    public string? NationalId { get; set; }
    public string? EmployerName { get; set; }
    public bool IsVerified { get; set; }
}

/// <summary>§4.6.1 A billable charge type, per company.</summary>
public class ChargeType : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Name { get; set; } = "";
    public string Code { get; set; } = "";                   // unique per company
    public bool IsRecurring { get; set; } = true;
    public decimal DefaultAmount { get; set; }
    public bool IsVatApplicable { get; set; }
}

/// <summary>§4.6.2 A charge attached to a specific unit, effective-dated.</summary>
public class UnitCharge : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid UnitId { get; set; }
    public Guid ChargeTypeId { get; set; }
    public decimal Amount { get; set; }
    public bool IsActive { get; set; } = true;
    public DateTime EffectiveFrom { get; set; } = DateTime.UtcNow;
    public DateTime? EffectiveTo { get; set; }
}

/// <summary>§4.6.6 A persisted allocation of a payment to an invoice (audit trail).</summary>
public class PaymentAllocation : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid PaymentId { get; set; }
    public Guid InvoiceId { get; set; }
    public decimal Amount { get; set; }
    public Guid? AllocatedBy { get; set; }
    public DateTime AllocatedAt { get; set; } = DateTime.UtcNow;
}

// ═══════════════════════════════════════════════════════════════════════
// Platform modules ported from the companion SaaS build: plans/subscriptions,
// staff invites, Kenya rental tax (MRI/WHT), and DPA consent records.
// ═══════════════════════════════════════════════════════════════════════

/// <summary>Director ↔ Property is MANY-TO-MANY: one director oversees several
/// properties; one property can answer to several directors. (Contrast with
/// ManagerPropertyAssignment, where one active manager runs a property.)</summary>
public class DirectorPropertyAssignment : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid DirectorUserId { get; set; }
    public Guid PropertyId { get; set; }
    public DateTime AssignedAt { get; set; } = DateTime.UtcNow;
    public bool IsActive { get; set; } = true;
}

/// <summary>A subscription plan. Platform-level — NOT tenant-scoped.</summary>
public class Plan
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public string Code { get; set; } = "";      // starter | growth | agency
    public string Name { get; set; } = "";
    public int PriceKes { get; set; }           // monthly
    public int? UnitLimit { get; set; }         // null = unlimited
}

/// <summary>A company's subscription. Platform-level, keyed by SaasTenantId.</summary>
public class Subscription
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid SaasTenantId { get; set; }
    public Guid PlanId { get; set; }
    public string Status { get; set; } = "Trialing";  // Trialing | Active | PastDue | Cancelled
    public DateTime? TrialEndsAt { get; set; }
    public DateTime? CurrentPeriodEnd { get; set; }
    /// <summary>M-Pesa code the company says it paid with — waits for the platform owner to confirm.</summary>
    public string? PaymentReference { get; set; }
    public DateTime? PaymentClaimedAt { get; set; }
}

/// <summary>
/// When a company may still change data. Viewing, logging in, the tenant/owner portals
/// and incoming M-Pesa rent payments are never blocked — only staff edits.
/// </summary>
public static class SubscriptionGate
{
    /// <summary>Days a paid plan keeps working after its period ends, while payment is chased.</summary>
    public const int GraceDays = 7;

    public static (bool Locked, string? Reason, int? DaysLeft) Evaluate(Subscription? sub, DateTime nowUtc)
    {
        if (sub is null) return (false, null, null);
        switch (sub.Status)
        {
            case "Cancelled":
                return (true, "This account is cancelled. Your data is safe and viewable — pay to reactivate.", 0);
            case "Trialing":
                if (sub.TrialEndsAt is null) return (false, null, null);
                var t = (int)Math.Ceiling((sub.TrialEndsAt.Value - nowUtc).TotalDays);
                if (t > 0) return (false, null, t);
                return (true, "Your free trial has ended. Everything is still viewable — pay to keep editing.", 0);
            default: // Active, PastDue
                if (sub.CurrentPeriodEnd is null) return (false, null, null);
                var end = sub.CurrentPeriodEnd.Value.AddDays(GraceDays);
                var d = (int)Math.Ceiling((end - nowUtc).TotalDays);
                if (d > 0) return (false, null, d);
                return (true, "Your subscription payment is overdue. Everything is still viewable — pay to keep editing.", 0);
        }
    }
}

/// <summary>A pending staff invitation — token-based onboarding.</summary>
public class StaffInvite : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Email { get; set; } = "";
    public string FullName { get; set; } = "";
    public AppRole Role { get; set; } = AppRole.Manager;
    public string Token { get; set; } = Guid.NewGuid().ToString("N");
    public DateTime ExpiresAt { get; set; } = DateTime.UtcNow.AddDays(7);
    public DateTime? AcceptedAt { get; set; }
}

/// <summary>Kenya DPA 2019: an explicit consent record. Stores the exact scope
/// wording shown to the person — that's what makes it defensible.</summary>
public class ConsentRecord : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string SubjectType { get; set; } = "Tenant";   // Tenant | Owner | Lead
    public Guid SubjectId { get; set; }
    public bool ConsentGiven { get; set; } = true;
    public DateTime ConsentedAt { get; set; } = DateTime.UtcNow;
    public string Method { get; set; } = "";              // SignedForm | SmsOtp | InPerson | Portal
    public string ScopeText { get; set; } = "";
}

/// <summary>An owner's Kenya tax posture (MRI regime, residency, KRA PIN).</summary>
public class TaxProfile : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid OwnerId { get; set; }
    public string? KraPin { get; set; }
    public bool IsResident { get; set; } = true;
    public bool MriRegistered { get; set; } = true;
}

/// <summary>A monthly MRI (Monthly Rental Income) return, draft → filed.</summary>
public class MriReturn : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid OwnerId { get; set; }
    public string Period { get; set; } = "";              // YYYY-MM
    public decimal GrossRentKes { get; set; }
    public decimal TaxKes { get; set; }
    public decimal WithholdingCreditKes { get; set; }
    public decimal NetPayableKes { get; set; }
    public DateTime DueDate { get; set; }
    public string Status { get; set; } = "Draft";         // Draft | Filed
}

/// <summary>Blueprint §2: company configuration that drives the billing engine.</summary>
public class CompanySettings : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string CompanyName { get; set; } = "";
    public int BillingCycleDay { get; set; } = 1;      // invoices dated this day of month
    public int GracePeriodDays { get; set; } = 5;      // due = cycle day + grace
    public string PenaltyType { get; set; } = "Percent"; // Percent | Fixed
    public decimal PenaltyValue { get; set; } = 5;     // 5% or 5 KES depending on type
    public decimal VatRatePct { get; set; } = 16;      // applied on eTIMS invoices
    public string? MpesaPaybill { get; set; }
    public string? WhatsAppNumber { get; set; }
    public decimal WaterRatePerUnitKes { get; set; } = 150;  // default rate for new readings
    public string? SmsSenderId { get; set; }                 // the alphanumeric ID tenants see, e.g. "ACACIA"
    public string? EmailFrom { get; set; }                   // reply-to for statements and invites
    public bool SmsReceiptsEnabled { get; set; } = true;     // a receipt on every matched payment
    public string? MpesaTill { get; set; }                   // Lipa na M-Pesa Buy Goods till
    public string? CashOfficeNote { get; set; }              // "Cash at the site office, Mon–Sat 8–5. Always ask for a receipt."
}

/// <summary>
/// "I've paid" — a tenant's own report of a Till, Agent, Send-Money, bank or cash
/// payment. Most tenants don't pay through a channel that calls us back, so the
/// tenant tells us and a finance user confirms it against the M-Pesa statement or
/// the cash book. Confirming creates the real Payment; nothing touches the
/// tenant's balance until then.
/// </summary>
public class PaymentClaim : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }
    public string TenantName { get; set; } = "";
    public string UnitNumber { get; set; } = "";
    public decimal Amount { get; set; }
    public string Channel { get; set; } = "";
    public string Reference { get; set; } = "";
    public DateTime PaidAt { get; set; }
    public string? Note { get; set; }
    public string Status { get; set; } = "Pending";          // Pending | Confirmed | Rejected
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public string? ReviewedBy { get; set; }
    public DateTime? ReviewedAt { get; set; }
    public string? RejectReason { get; set; }
    public Guid? PaymentId { get; set; }
}

/// <summary>Blueprint §6/§7.2: raw C2B money as Safaricom reports it — the staging
/// row that auto-matching turns into a Payment, or parks in the unmatched queue.</summary>
public class MpesaTransaction : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string TransId { get; set; } = "";          // e.g. SFI9X2K1Q0
    public decimal Amount { get; set; }
    public string Msisdn { get; set; } = "";           // payer phone
    public string BillRefNumber { get; set; } = "";    // what they typed as account (unit no.)
    public string PayerName { get; set; } = "";
    public string Status { get; set; } = "Unmatched";  // AutoMatched | ManuallyMatched | Unmatched
    public string? MatchNote { get; set; }
    public Guid? PaymentId { get; set; }
    public DateTime ReceivedAt { get; set; } = DateTime.UtcNow;
}

/// <summary>Links a Manager to a property they run (blueprint §4.3.3). One active
/// Manager per property; a Manager can hold many rows (many properties).</summary>
public class ManagerPropertyAssignment : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid ManagerUserId { get; set; }   // AppUser with Manager role
    public Guid PropertyId { get; set; }
    public DateTime AssignedAt { get; set; } = DateTime.UtcNow;
    public bool IsActive { get; set; } = true;
}

/// <summary>A monthly bill for a unit — the heart of the billing engine.
/// Lines carry the charge breakdown (Rent / ServiceCharge / Water / Penalty).</summary>
public class Invoice : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid UnitId { get; set; }
    public string UnitNumber { get; set; } = "";
    public Guid TenantRecordId { get; set; }          // the resident billed
    public string TenantName { get; set; } = "";
    public Guid PropertyId { get; set; }              // blueprint: enables Manager scoping
    public string Period { get; set; } = "";          // "2026-07"
    public DateTime IssuedAt { get; set; } = DateTime.UtcNow;
    public DateTime DueDate { get; set; }
    public bool PenaltyApplied { get; set; }
    /// <summary>Highest debt-escalation level already notified for this invoice (0 = none).
    /// Each run only notifies NEW levels — it used to re-send every reminder every run.</summary>
    public int EscalationLevelNotified { get; set; }
    public List<InvoiceLine> Lines { get; set; } = new();
}

/// <summary>
/// How money actually reaches a landlord here. Paybill and STK are the ones an
/// API can confirm, but most rent arrives as cash at the desk, a Till (Lipa na
/// M-Pesa) confirmation, or an Agent deposit — all keyed in by hand. Those were
/// missing entirely, so staff had to misfile them as "Cash" and the channel
/// breakdown in analytics was wrong.
/// </summary>
public static class PaymentChannels
{
    public const string Cash = "Cash";
    public const string Till = "M-Pesa Till";        // Lipa na M-Pesa / Buy Goods
    public const string Agent = "M-Pesa Agent";      // deposited at an agent
    public const string Send = "M-Pesa Send";        // Send Money to the company line
    public const string Paybill = "M-Pesa Paybill";
    public const string Bank = "Bank";
    public const string Cheque = "Cheque";

    public static readonly string[] All = { Cash, Till, Agent, Send, Paybill, Bank, Cheque };

    /// <summary>Channels a human keys in, in the order they're most used.</summary>
    public static readonly string[] Manual = { Cash, Till, Agent, Send, Bank, Cheque };

    /// <summary>What a tenant can report from the portal ("I've paid via …").</summary>
    public static readonly string[] TenantReportable = { Till, Paybill, Agent, Send, Bank, Cash };
}

public static class ChargeTypes
{
    public const string Rent = "Rent";
    public const string ServiceCharge = "ServiceCharge";
    public const string Water = "Water";
    public const string Penalty = "Penalty";
    /// <summary>VAT charged on a VAT-able custom charge — a liability, not income.</summary>
    public const string Vat = "VAT";

    /// <summary>
    /// Catalogue entries that mirror what billing ALREADY charges from the lease/unit
    /// (rent, service charge, water, penalties, deposits). Billing them again as a
    /// custom charge doubled them — so they are never billed from the catalogue.
    /// </summary>
    public static bool IsBuiltIn(string code, string name)
    {
        static string N(string x) => new string(x.Where(char.IsLetter).ToArray()).ToLowerInvariant();
        var c = N(code); var n = N(name);
        string[] builtIn = { "rent", "service", "servicecharge", "sc", "water", "waterbill", "penalty", "latepenalty", "latefee", "deposit", "securitydeposit", "vat" };
        return builtIn.Contains(c) || builtIn.Contains(n);
    }

    /// <summary>Which charges a payment settles first. Custom charges (garbage,
    /// security…) after water; penalties always last.</summary>
    public static int Rank(string type) => type switch
    {
        Rent => 0, ServiceCharge => 1, Water => 2, Penalty => 9, _ => 5,
    };
}

public class InvoiceLine : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid InvoiceId { get; set; }
    public Invoice? Invoice { get; set; }
    public string ChargeType { get; set; } = ChargeTypes.Rent;
    public string Description { get; set; } = "";
    public decimal Amount { get; set; }
}

/// <summary>A meter reading — consumption × rate becomes the Water invoice line.</summary>
public class WaterReading : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid UnitId { get; set; }
    public string UnitNumber { get; set; } = "";
    public string Period { get; set; } = "";          // "2026-07"
    public decimal PreviousReading { get; set; }
    public decimal CurrentReading { get; set; }
    public decimal RatePerUnitKes { get; set; } = 150;
}

/// <summary>An announcement from management to residents (e.g. water shutoff, fumigation).</summary>
public class Notice : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public string Title { get; set; } = "";
    public string Body { get; set; } = "";
    public string PostedBy { get; set; } = "";
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    /// <summary>Comma-separated property ids the notice is for; null = the whole company.
    /// A Manager's notice is limited to their own buildings.</summary>
    public string? PropertyIds { get; set; }
}

/// <summary>A repair/issue reported by a tenant, worked by staff, done by a vendor.</summary>
public class MaintenanceRequest : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }          // which tenant reported it
    public string TenantName { get; set; } = "";
    public string UnitNumber { get; set; } = "";
    /// <summary>The exact unit (numbers repeat across buildings). Filled on save from the tenant's lease.</summary>
    public Guid? UnitId { get; set; }
    public string Category { get; set; } = "Other";   // Plumbing | Electrical | Security | Other
    public string Title { get; set; } = "";
    public string? Description { get; set; }
    public string Status { get; set; } = "Open";      // Open | Assigned | InProgress | Resolved | Closed | Cancelled
    public string? VendorName { get; set; }
    public Guid? VendorId { get; set; }               // link, not just a name - enables the vendor queue
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;

    // -- work-order fields --
    public string Priority { get; set; } = "Normal";  // Emergency | Urgent | Normal | Low - drives the SLA clock
    public DateTime? SlaDueAt { get; set; }            // when this SHOULD be resolved by, set from priority
    public DateTime? ScheduledAt { get; set; }         // when the vendor is booked to attend
    public DateTime? ResolvedAt { get; set; }
    public DateTime? ClosedAt { get; set; }
    public decimal? QuotedCostKes { get; set; }        // vendor estimate
    public decimal? ActualCostKes { get; set; }        // what it actually cost - flows to expenses
    public string? ResolutionNote { get; set; }        // what was done (vendor or staff)
    public string? InternalNote { get; set; }          // staff-only, never shown to tenant/vendor
    public Guid? ExpenseId { get; set; }               // the expense raised on closure, if any
}

/// <summary>
/// A month in the books, and whether it's still open to posting.
///
/// Once a period is filed — VAT, MRI, withholding — the books behind that
/// return must stop moving, or what you filed no longer reconciles to what the
/// system says. Closing a month is the control that guarantees it: after close,
/// nothing can be posted with a date inside it. Reopening is deliberately
/// awkward (Admin only, reason required, audited), because reopening a filed
/// period is a decision someone should have to defend.
/// </summary>
public class AccountingPeriod : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public int Year { get; set; }
    public int Month { get; set; }                    // 1-12
    public string Status { get; set; } = "Closed";    // rows exist only once closed
    public string ClosedBy { get; set; } = "";
    public DateTime ClosedAt { get; set; } = DateTime.UtcNow;
    public string? Note { get; set; }                 // "Filed URA return 15 Aug"
    public decimal DebitsAtCloseKes { get; set; }     // snapshot, so you can prove
    public decimal CreditsAtCloseKes { get; set; }    // the books balanced at close
    public string? ReopenedBy { get; set; }
    public DateTime? ReopenedAt { get; set; }
    public string? ReopenReason { get; set; }
}

/// <summary>
/// A tenant's request to renew/extend their lease. Raised from the portal,
/// worked by staff — approve (which the staff then action via a rent review /
/// new lease) or decline. Keeps the "I'd like to stay" conversation inside the
/// system instead of a lost WhatsApp message.
/// </summary>
public class LeaseRenewalRequest : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }          // who asked
    public string TenantName { get; set; } = "";
    public Guid LeaseId { get; set; }                 // the lease they want to extend
    public string UnitNumber { get; set; } = "";
    public DateTime CurrentEndDate { get; set; }      // snapshot of the term end at request time
    public int RequestedMonths { get; set; } = 12;    // how much longer they'd like
    public string? TenantNote { get; set; }           // anything they want to add
    public string Status { get; set; } = "Pending";   // Pending | Approved | Declined | Withdrawn
    public string? StaffNote { get; set; }            // staff response / reason
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? ResolvedAt { get; set; }
}

/// <summary>
/// A free-text message from a tenant to their property manager (and the staff
/// reply). Not a maintenance issue — general questions, notice of intent, etc.
/// A lightweight thread so "contact your manager" isn't a dead button.
/// </summary>
public class TenantMessage : ITenantOwned
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid TenantId { get; set; }
    public Guid TenantRecordId { get; set; }          // the tenant on the thread
    public string TenantName { get; set; } = "";
    public string UnitNumber { get; set; } = "";
    public string Subject { get; set; } = "";
    public string Body { get; set; } = "";
    public string Status { get; set; } = "Open";      // Open | Answered | Closed
    public string? StaffReply { get; set; }
    public string? RepliedBy { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
    public DateTime? RepliedAt { get; set; }
}
