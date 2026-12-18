using System.IdentityModel.Tokens.Jwt;
using System.Security.Claims;
using System.Text;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Auth;

public class JwtOptions
{
    public string SigningKey { get; set; } = "dev-only-signing-key-change-me-to-32-bytes-min!";
    public string Issuer { get; set; } = "nyumbapro";
    public string Audience { get; set; } = "nyumbapro";
    public int LifetimeHours { get; set; } = 12;
}

/// <summary>
/// REAL authentication. Verifies a BCrypt password, mints a signed JWT carrying
/// the user's role + tenant, and validates credentials. This is not a stub —
/// it's the actual auth the whole role-protection system relies on.
/// </summary>
public class AuthService
{
    private readonly AppDbContext _db;
    private readonly Tenancy.ITenantContext _tenant;
    private readonly JwtOptions _jwt;

    public AuthService(AppDbContext db, Tenancy.ITenantContext tenant, JwtOptions jwt)
    {
        _db = db; _tenant = tenant; _jwt = jwt;
    }

    public record CompanyChoice(Guid Id, string Name, string Role);
    public record LoginResult(string Token, string Role, string FullName, string Email,
        bool NeedsCompanySelection = false, List<CompanyChoice>? Companies = null, bool CompanySuspended = false);

    /// <summary>Is this company allowed to work? The platform team suspends a company by
    /// clearing SaasTenant.IsActive; that flag used to be saved and then read nowhere.</summary>
    public async Task<bool> CompanyActiveAsync(Guid companyId) =>
        !await _db.SaasTenants.IgnoreQueryFilters().AnyAsync(t => t.Id == companyId && !t.IsActive);

    private LoginResult Suspended(string fullName, string email) => new("", "", fullName, email, CompanySuspended: true);

    /// <summary>Change the signed-in user's own password. Needs the current one.</summary>
    public async Task<string?> ChangePasswordAsync(Guid loginUserId, string current, string next)
    {
        if (string.IsNullOrWhiteSpace(next) || next.Length < 10)
            return "Use at least 10 characters for the new password.";
        if (next == current) return "The new password must be different from the current one.";
        var user = await _db.AppUsers.IgnoreQueryFilters().FirstOrDefaultAsync(u => u.Id == loginUserId && u.Status == AppUserStatus.Active);
        if (user is null || string.IsNullOrEmpty(user.PasswordHash) || !BCrypt.Net.BCrypt.Verify(current, user.PasswordHash))
            return "Your current password is wrong.";
        user.PasswordHash = BCrypt.Net.BCrypt.HashPassword(next);
        await _db.SaveChangesAsync();
        return null;
    }

    public async Task<LoginResult?> LoginAsync(string email, string password, Guid? companyId = null)
    {
        // Ignore tenant filter for login — we don't know the tenant until we find the user.
        // The same email can exist in more than one company (created before invites were
        // checked globally). Taking "the first row" depended on database row order and
        // could lock the real user out — instead, the active account whose password matches.
        var candidates = await _db.AppUsers.IgnoreQueryFilters()
            .Where(u => u.Email == email.Trim().ToLower() && u.Status == AppUserStatus.Active)
            .OrderBy(u => u.Id).ToListAsync();
        var user = candidates.FirstOrDefault(u => !string.IsNullOrEmpty(u.PasswordHash) && BCrypt.Net.BCrypt.Verify(password, u.PasswordHash));
        if (user is null) return null;

        // Blueprint §1: is this a multi-company person? (Person + UserCompanyRole are global.)
        var person = await _db.People.FirstOrDefaultAsync(pp => pp.Email == email.Trim().ToLower());
        if (person is not null)
        {
            var ucrs = await _db.UserCompanyRoles.Where(r => r.PersonId == person.Id).ToListAsync();
            if (ucrs.Count > 1)
            {
                if (companyId is null)
                {
                    var names = await _db.SaasTenants.IgnoreQueryFilters().ToDictionaryAsync(t => t.Id, t => t.CompanyName);
                    return new LoginResult("", "", person.FullName, person.Email, true,
                        ucrs.Select(r => new CompanyChoice(r.CompanyTenantId, names.GetValueOrDefault(r.CompanyTenantId, "?"), r.Role.ToString())).ToList());
                }
                var chosen = ucrs.FirstOrDefault(r => r.CompanyTenantId == companyId);
                if (chosen is null) return null;
                if (!await CompanyActiveAsync(chosen.CompanyTenantId)) return Suspended(person.FullName, person.Email);
                _tenant.Set(chosen.CompanyTenantId);
                user.LastLoginAt = DateTime.UtcNow;
                await _db.SaveChangesAsync();
                var ghost = new AppUser
                {
                    Id = person.Id, FullName = person.FullName, Email = person.Email,
                    TenantId = chosen.CompanyTenantId, Role = chosen.Role, LinkedRecordId = chosen.LinkedRecordId,
                };
                // A Manager picked through the company chooser still needs their buildings —
                // without this claim they were scoped to nothing.
                string? ghostProps = null;
                if (chosen.Role == AppRole.Manager)
                {
                    var companyUserIds = await _db.AppUsers.IgnoreQueryFilters()
                        .Where(u => u.TenantId == chosen.CompanyTenantId && u.Email == person.Email.ToLower())
                        .Select(u => u.Id).ToListAsync();
                    companyUserIds.Add(person.Id);
                    ghostProps = string.Join(",", await _db.ManagerAssignments.IgnoreQueryFilters()
                        .Where(a => a.TenantId == chosen.CompanyTenantId && a.IsActive && companyUserIds.Contains(a.ManagerUserId))
                        .Select(a => a.PropertyId).Distinct().ToListAsync());
                }
                return new LoginResult(MintToken(ghost, ghostProps, loginUserId: user.Id), chosen.Role.ToString(), person.FullName, person.Email);
            }
        }

        if (!await CompanyActiveAsync(user.TenantId)) return Suspended(user.FullName, user.Email);
        user.LastLoginAt = DateTime.UtcNow;
        _tenant.Set(user.TenantId);
        await _db.SaveChangesAsync();

        // Blueprint §4.3.3: a Manager's token carries their assigned property ids.
        // Managers with no assignments get an empty claim — they see nothing (fail-closed).
        string? propertyIds = null;
        if (user.Role == AppRole.Manager)
            propertyIds = string.Join(",", await _db.ManagerAssignments
                .Where(a => a.ManagerUserId == user.Id && a.IsActive)
                .Select(a => a.PropertyId).ToListAsync());

        return new LoginResult(MintToken(user, propertyIds), user.Role.ToString(), user.FullName, user.Email);
    }

    private string MintToken(AppUser user, string? propertyIds = null, Guid? loginUserId = null)
    {
        var claims = new List<Claim>
        {
            new("sub", user.Id.ToString()),
            // The AppUser that actually signed in. Differs from "sub" for multi-company
            // people (sub = Person id there). The deactivation check keys on this.
            new("login_uid", (loginUserId ?? user.Id).ToString()),
            new("name", user.FullName),
            new("email", user.Email),
            new("tenant_id", user.TenantId.ToString()),
            new(ClaimTypes.Role, user.Role.ToString()),
        };
        if (user.LinkedRecordId is Guid rec)
            claims.Add(new Claim("record_id", rec.ToString()));
        if (propertyIds is not null)
            claims.Add(new Claim("property_ids", propertyIds));

        var key = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(_jwt.SigningKey));
        var creds = new SigningCredentials(key, SecurityAlgorithms.HmacSha256);
        var token = new JwtSecurityToken(
            issuer: _jwt.Issuer, audience: _jwt.Audience, claims: claims,
            expires: DateTime.UtcNow.AddHours(_jwt.LifetimeHours), signingCredentials: creds);
        return new JwtSecurityTokenHandler().WriteToken(token);
    }
}
