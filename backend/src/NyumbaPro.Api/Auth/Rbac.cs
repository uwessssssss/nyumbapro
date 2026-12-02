namespace NyumbaPro.Api.Auth;

/// <summary>
/// THE single source of truth for who can do what (blueprint §3.7).
/// Controllers reference these named policies instead of magic strings, so a
/// permission change happens in exactly one place and the whole matrix is
/// readable at a glance.
///
///   Admin      — everything
///   Manager    — operations on THEIR properties (scoped via property_ids claim)
///   Accountant — everything financial (exactly one per company)
///   Director   — oversight: reports, approvals, audit; no operational CRUD
///   Owner      — their own portal only
///   Tenant     — their own portal only
/// </summary>
public static class Rbac
{
    /// <summary>Admin only: settings, user management, destructive actions.</summary>
    public const string AdminOnly = "Admin";

    /// <summary>Day-to-day operations: properties, units, tenants, leases, payments.</summary>
    public const string Staff = "Admin,Manager,Accountant";

    /// <summary>Money configuration and reconciliation: accounting, charge types, compliance.</summary>
    public const string Finance = "Admin,Accountant";

    /// <summary>Physical property work: inspections, keys, maintenance photos, vacancies.</summary>
    public const string PropertyOps = "Admin,Manager";

    /// <summary>Read-heavy oversight: reports, analytics (Director included).</summary>
    public const string StaffAndDirector = "Admin,Manager,Accountant,Director";

    /// <summary>Financial oversight: write-offs, payouts, tax, audit trail.</summary>
    public const string FinanceOversight = "Admin,Accountant,Director";

    /// <summary>Second-pair-of-eyes approvals: evictions, write-offs, payouts.</summary>
    public const string Approvers = "Admin,Director";

    /// <summary>Platform level — the person who runs NyumbaPro itself.</summary>
    public const string Platform = "SuperAdmin";

    /// <summary>External agent portal.</summary>
    public const string BrokerOnly = "Broker";

    public const string TenantOnly = "Tenant";
    public const string OwnerOnly = "Owner";
}
