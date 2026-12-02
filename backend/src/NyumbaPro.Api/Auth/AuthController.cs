using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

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
    [AllowAnonymous]
    [HttpPost("login")]
    public async Task<ActionResult> Login(LoginRequest req)
    {
        var result = await _auth.LoginAsync(req.Email, req.Password, req.CompanyId);
        if (result is null) return Unauthorized(new { error = "Invalid email or password." });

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
