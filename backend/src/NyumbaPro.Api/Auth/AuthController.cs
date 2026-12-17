using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using System.Collections.Concurrent;

namespace NyumbaPro.Api.Auth;

[ApiController]
[Route("api/auth")]
[Tags("Auth")]
public class AuthController : ControllerBase
{
    private readonly AuthService _auth;
    public AuthController(AuthService auth) => _auth = auth;

    public record LoginRequest(string Email, string Password, Guid? CompanyId = null);

    /// <summary>Log in. On success, sets an httpOnly JWT cookie and returns the role.</summary>
    // Two lockouts on top of the per-IP rate limit:
    //  · email + IP: 5 wrong passwords lock THAT address out of THAT account for 15 min.
    //    Keyed on the email alone, anyone who knew a colleague's email could lock them
    //    out of work with 5 bad guesses from anywhere.
    //  · email alone, at a much higher bar (25 in 15 min): stops a guessing attack spread
    //    across many IPs, which only a deliberate, distributed attack can trip.
    // In-memory: resets on restart and isn't shared across servers, which is acceptable
    // for a single instance; move to Redis when you scale out.
    private static readonly ConcurrentDictionary<string, (int Fails, DateTime Until)> _fails = new();
    private static readonly ConcurrentDictionary<string, (int Fails, DateTime WindowStart, DateTime Until)> _emailFails = new();
    private const int PerAddressLimit = 5, PerEmailLimit = 25;
    private static readonly TimeSpan LockFor = TimeSpan.FromMinutes(15);

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost("login")]
    public async Task<ActionResult> Login(LoginRequest req)
    {
        var email = (req.Email ?? "").Trim().ToLowerInvariant();
        var key = $"{email}|{HttpContext.Connection.RemoteIpAddress}";
        var now = DateTime.UtcNow;
        if ((_fails.TryGetValue(key, out var f) && f.Until > now)
            || (_emailFails.TryGetValue(email, out var ef) && ef.Until > now))
            return StatusCode(429, new { error = "Too many wrong passwords. Wait 15 minutes and try again, or ask your administrator to reset your password." });

        var result = await _auth.LoginAsync(req.Email ?? "", req.Password ?? "", req.CompanyId);
        if (result is null)
        {
            var n = _fails.AddOrUpdate(key, _ => (1, DateTime.MinValue), (_, v) => (v.Fails + 1, v.Until));
            if (n.Fails >= PerAddressLimit) _fails[key] = (0, now.Add(LockFor));
            var e = _emailFails.AddOrUpdate(email, _ => (1, now, DateTime.MinValue),
                (_, v) => now - v.WindowStart > LockFor ? (1, now, v.Until) : (v.Fails + 1, v.WindowStart, v.Until));
            if (e.Fails >= PerEmailLimit) _emailFails[email] = (0, now, now.Add(LockFor));
            return Unauthorized(new { error = "Invalid email or password." });
        }
        _fails.TryRemove(key, out _);

        if (result.CompanySuspended)
            return StatusCode(403, new { error = "This company's NyumbaPro account is suspended. Contact NyumbaPro support.", code = "company_suspended" });

        // Multi-company person, no company chosen yet → send the picker (no cookie).
        if (result.NeedsCompanySelection)
            return Ok(new { needsCompanySelection = true, companies = result.Companies!.Select(c => new { id = c.Id, name = c.Name, role = c.Role }) });

        // httpOnly so JS can't read it (no XSS token theft). The browser sends it
        // automatically on every request to the API.
        Response.Cookies.Append("np_token", result.Token, new CookieOptions
        {
            HttpOnly = true,
            // Only over HTTPS outside development — a session cookie sent in clear
            // text over HTTP can be lifted off any café Wi-Fi.
            Secure = !HttpContext.RequestServices.GetRequiredService<IWebHostEnvironment>().IsDevelopment(),
            SameSite = SameSiteMode.Lax,
            Expires = DateTimeOffset.UtcNow.AddHours(12),
            Path = "/",
        });

        return Ok(new { role = result.Role, fullName = result.FullName, email = result.Email });
    }

    /// <summary>Who am I? Reads the validated JWT. Used by the frontend to gate UI.</summary>
    [Authorize]
    [HttpGet("me")]
    public ActionResult Me()
    {
        return Ok(new
        {
            fullName = User.FindFirstValue("name"),
            email = User.FindFirstValue("email"),
            role = User.FindFirstValue(ClaimTypes.Role),
        });
    }

    public record ChangePasswordRequest(string CurrentPassword, string NewPassword);

    /// <summary>Change your own password. There was no way to do this at all, so a
    /// temporary password handed out at signup or invite stayed the password for good.</summary>
    [Authorize]
    [EnableRateLimiting("password")]
    [HttpPost("change-password")]
    public async Task<ActionResult> ChangePassword(ChangePasswordRequest req)
    {
        if (!Guid.TryParse(User.FindFirstValue("login_uid") ?? User.FindFirstValue("sub"), out var uid))
            return Unauthorized(new { error = "Sign in again." });
        var error = await _auth.ChangePasswordAsync(uid, req.CurrentPassword ?? "", req.NewPassword ?? "");
        if (error is not null) return BadRequest(new { error });
        return Ok(new { message = "Password changed." });
    }

    [Authorize]
    [HttpPost("logout")]
    public ActionResult Logout()
    {
        Response.Cookies.Delete("np_token", new CookieOptions { Path = "/" });
        return Ok(new { message = "Signed out." });
    }
}
