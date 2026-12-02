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
    // Per-ACCOUNT lockout on top of the per-IP rate limit: 5 wrong passwords lock
    // the email for 15 minutes, so spreading a guessing attack across many IPs
    // doesn't help. In-memory: resets on restart and isn't shared across servers,
    // which is acceptable for a single instance; move to Redis when you scale out.
    private static readonly ConcurrentDictionary<string, (int Fails, DateTime Until)> _fails = new();

    [AllowAnonymous]
    [EnableRateLimiting("auth")]
    [HttpPost("login")]
    public async Task<ActionResult> Login(LoginRequest req)
    {
        var key = (req.Email ?? "").Trim().ToLowerInvariant();
        if (_fails.TryGetValue(key, out var f) && f.Until > DateTime.UtcNow)
            return StatusCode(429, new { error = $"Too many wrong passwords. Try again after {f.Until.ToLocalTime():HH:mm}, or reset your password." });

        var result = await _auth.LoginAsync(req.Email ?? "", req.Password ?? "", req.CompanyId);
        if (result is null)
        {
            var n = _fails.AddOrUpdate(key, _ => (1, DateTime.MinValue), (_, v) => (v.Fails + 1, v.Until));
            if (n.Fails >= 5) _fails[key] = (0, DateTime.UtcNow.AddMinutes(15));
            return Unauthorized(new { error = "Invalid email or password." });
        }
        _fails.TryRemove(key, out _);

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

    [Authorize]
    [HttpPost("logout")]
    public ActionResult Logout()
    {
        Response.Cookies.Delete("np_token", new CookieOptions { Path = "/" });
        return Ok(new { message = "Signed out." });
    }
}
