using System.Text;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using Microsoft.OpenApi.Models;
using NyumbaPro.Api.Auth;
using NyumbaPro.Api.Data;
using NyumbaPro.Api.Integrations.Daraja;
using NyumbaPro.Api.Integrations.Comms;
using NyumbaPro.Api.Integrations.Kra;
using NyumbaPro.Api.Tenancy;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;

// ---- Multi-tenancy ----
builder.Services.AddScoped<ITenantContext, TenantContext>();
builder.Services.AddMemoryCache();

// ---- Database ----
// PostgreSQL when a connection string is configured (env var or appsettings),
// otherwise in-memory so the app still boots for a quick look with no DB.
// Set it via the DATABASE_URL / ConnectionStrings__Default env var, or
// "ConnectionStrings:Default" in appsettings. Neon/Render URLs work directly.
// NB: appsettings.json ships "Default": "" — an EMPTY string, which `??` does not skip.
// That silently ignored DATABASE_URL and fell back to in-memory. Treat blank as unset.
static string? Blank(string? v) => string.IsNullOrWhiteSpace(v) ? null : v;
var connString = Blank(cfg.GetConnectionString("Default"))
                 ?? Blank(Environment.GetEnvironmentVariable("DATABASE_URL"));
var usingPostgres = !string.IsNullOrWhiteSpace(connString);

builder.Services.AddDbContext<AppDbContext>(o =>
{
    if (usingPostgres)
        o.UseNpgsql(NormalizeConn(connString!));
    else
        o.UseInMemoryDatabase("nyumbapro");
});

// ---- Auth: JWT options + service ----
var jwt = cfg.GetSection("Jwt").Get<JwtOptions>() ?? new JwtOptions();

// ---- Production safety: refuse to start with settings that only suit a laptop ----
// The repository is public, so the placeholder signing key in appsettings.json is
// known to everyone: a server running with it lets anyone mint a login for any
// company, SuperAdmin included. And with no database configured the app falls
// back to an in-memory store, which loses every tenant and payment on restart.
// Both are fine for `dotnet run` on a laptop and fatal anywhere else.
if (!builder.Environment.IsDevelopment())
{
    var key = Environment.GetEnvironmentVariable("Jwt__SigningKey") ?? jwt.SigningKey ?? "";
    if (key.Contains("change-me", StringComparison.OrdinalIgnoreCase) || Encoding.UTF8.GetByteCount(key) < 32)
        throw new InvalidOperationException(
            "Set a real JWT signing key (at least 32 bytes) in the Jwt__SigningKey environment variable. " +
            "The placeholder in appsettings.json is public.");
    if (!usingPostgres)
        throw new InvalidOperationException(
            "No database configured. Set DATABASE_URL (or ConnectionStrings__Default). " +
            "The in-memory fallback is for local development only and loses all data on restart.");
}
builder.Services.AddSingleton(jwt);
builder.Services.AddScoped<AuthService>();

// ---- REAL integrations ----
builder.Services.AddSingleton(cfg.GetSection("Daraja").Get<DarajaOptions>() ?? new DarajaOptions());
builder.Services.AddHttpClient<DarajaClient>();
builder.Services.AddSingleton(cfg.GetSection("Kra").Get<KraOptions>() ?? new KraOptions());
builder.Services.AddScoped<KraEtimsClient>();

// SMS + email. No credentials configured → every message is still written to the
// outbox, marked Simulated. Nothing is ever silently dropped.
builder.Services.AddSingleton(cfg.GetSection("Sms").Get<SmsOptions>() ?? new SmsOptions());
builder.Services.AddSingleton(cfg.GetSection("Email").Get<EmailOptions>() ?? new EmailOptions());
builder.Services.AddHttpClient<SmsSender>();
builder.Services.AddScoped<EmailSender>();
builder.Services.AddScoped<Messaging>();
// Sends queued SMS outside the web request (notices, debt reminders, M-Pesa receipts).
builder.Services.AddHostedService<NyumbaPro.Api.Integrations.Comms.OutboxWorker>();

// ---- JWT Bearer auth; read the token from the np_token cookie ----
builder.Services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
    .AddJwtBearer(opt =>
    {
        // Keep claim names exactly as minted (don't remap "name"/"sub"/etc. to long
        // Microsoft URIs), so FindFirst("tenant_id"/"name"/"email") works reliably.
        opt.MapInboundClaims = false;
        opt.TokenValidationParameters = new TokenValidationParameters
        {
            ValidateIssuer = true,
            ValidateAudience = true,
            ValidateLifetime = true,
            ValidateIssuerSigningKey = true,
            ValidIssuer = jwt.Issuer,
            ValidAudience = jwt.Audience,
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.SigningKey ?? throw new InvalidOperationException("Jwt:SigningKey is not set."))),
            // With mapping off, tell the framework which claim carries the role so
            // [Authorize(Roles=...)] still works.
            RoleClaimType = System.Security.Claims.ClaimTypes.Role,
            NameClaimType = "name",
        };
        // The token lives in an httpOnly cookie, not the Authorization header.
        opt.Events = new JwtBearerEvents
        {
            OnMessageReceived = ctx =>
            {
                if (ctx.Request.Cookies.TryGetValue("np_token", out var token))
                    ctx.Token = token;
                return Task.CompletedTask;
            }
        };
    });
builder.Services.AddAuthorization();

builder.Services.AddControllers();
builder.Services.AddEndpointsApiExplorer();
builder.Services.AddSwaggerGen(c =>
{
    c.SwaggerDoc("v1", new OpenApiInfo
    {
        Title = "NyumbaPro API",
        Version = "v1",
        Description = "Property-management SaaS for Kenya. Real JWT auth + role protection, " +
                      "real Daraja (M-Pesa sandbox) integration, and KRA eTIMS to-contract with a simulator. " +
                      "Log in via POST /api/auth/login (admin@acacia.co.ke / Password123!) to get the cookie, then call protected endpoints.",
    });
});

// The frontend reaches us through its own /api proxy (same origin), so browsers
// never need CORS. Allowing EVERY origin with credentials meant any website could
// script authenticated calls if the cookie policy ever loosened. Only origins listed
// in Cors__Origins (comma-separated) are allowed; in development, localhost too.
var corsOrigins = (cfg["Cors:Origins"] ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.SetIsOriginAllowed(origin =>
        corsOrigins.Contains(origin, StringComparer.OrdinalIgnoreCase)
        || (builder.Environment.IsDevelopment() && Uri.TryCreate(origin, UriKind.Absolute, out var u) && u.Host == "localhost"))
     .AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

// ---- Rate limits ----
// Login, sign-up and invite acceptance had no limit at all: a script could try
// passwords forever. "auth" allows 10 attempts a minute per IP; every other API
// call shares a generous 600/minute per IP so one runaway client can't starve the rest.
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.OnRejected = async (ctx, ct) =>
    {
        ctx.HttpContext.Response.Headers.RetryAfter = "60";
        await ctx.HttpContext.Response.WriteAsJsonAsync(new { error = "Too many attempts. Wait a minute and try again." }, ct);
    };
    o.AddPolicy("auth", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    // Changing a password checks the current one, so it is also a guessing target for
    // anyone holding a stolen session. Its own bucket: sharing the login one meant a
    // few sign-ins from an office's single IP could block a password change.
    o.AddPolicy("password", http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 5, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    o.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, string>(http => RateLimitPartition.GetFixedWindowLimiter(
        http.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 600, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

// Behind a host's load balancer (Render, Fly, nginx) the client IP and HTTPS
// arrive in X-Forwarded-* headers. Without this, every user shares the proxy's IP
// (one rate-limit bucket for the whole country) and HTTPS looks like HTTP.
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.ForwardLimit = 1;
    o.KnownNetworks.Clear(); o.KnownProxies.Clear();
});

var app = builder.Build();
app.Logger.LogInformation("Database: {Db}", usingPostgres ? "PostgreSQL" : "in-memory (demo only — data is lost on restart)");

app.UseForwardedHeaders();
// Baseline browser protections on every response.
app.Use(async (ctx, next) =>
{
    var h = ctx.Response.Headers;
    h["X-Content-Type-Options"] = "nosniff";
    h["X-Frame-Options"] = "DENY";
    h["Referrer-Policy"] = "strict-origin-when-cross-origin";
    h["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()";
    if (!app.Environment.IsDevelopment()) h["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
    await next();
});

// ---- Create schema (Postgres) + seed demo data ----
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var tenant = scope.ServiceProvider.GetRequiredService<ITenantContext>();
    // EnsureCreated builds the whole schema from the model on first run. It is
    // the right tool while there are no migrations yet; swap to db.Database
    // .Migrate() once you add EF migrations for controlled schema changes.
    if (usingPostgres)
    {
        DatabaseBootstrap.Migrate(db, app.Logger);   // EF migrations (+ one-time adoption of pre-migration databases)
    }
    // Demo companies and their public password only where they belong: a laptop,
    // or a box someone deliberately marked as a demo. Never by default in production.
    var seedDemo = app.Environment.IsDevelopment()
        || string.Equals(Environment.GetEnvironmentVariable("SEED_DEMO"), "true", StringComparison.OrdinalIgnoreCase);
    if (seedDemo) DemoSeed.Seed(db, tenant);
    else ProductionSeed.Seed(db, app.Logger);
}

// The full API map is useful on a laptop and a gift to an attacker in production.
if (app.Environment.IsDevelopment() || string.Equals(Environment.GetEnvironmentVariable("ENABLE_SWAGGER"), "true", StringComparison.OrdinalIgnoreCase))
{
app.UseSwagger();
app.UseSwaggerUI(c =>
{
    c.SwaggerEndpoint("/swagger/v1/swagger.json", "NyumbaPro API v1");
    c.RoutePrefix = "swagger";
    c.DocumentTitle = "NyumbaPro API";
});
}

app.UseCors();
app.UseRateLimiter();

// ---- Tenant resolution from the JWT (after auth) ----
app.UseAuthentication();
app.Use(async (ctx, next) =>
{
    var tenant = ctx.RequestServices.GetRequiredService<ITenantContext>();
    var claim = ctx.User.FindFirst("tenant_id")?.Value;
    // No login → NO company. This used to fall back to the demo company, so every
    // anonymous request (including M-Pesa callbacks) ran inside "Acacia" — on a real
    // server that company doesn't exist and Paybill payments vanished into it.
    tenant.Set(Guid.TryParse(claim, out var id) ? id : Guid.Empty);

    // A deactivated user's 12-hour token must stop working now, not at expiry.
    // Checked against the database, cached for 60 seconds per user.
    if (ctx.User.Identity?.IsAuthenticated == true
        && Guid.TryParse(ctx.User.FindFirst("login_uid")?.Value ?? ctx.User.FindFirst("sub")?.Value, out var uid))
    {
        var cache = ctx.RequestServices.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>();
        var active = await cache.GetOrCreateAsync($"user-active:{uid}", async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
            var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
            return await db.AppUsers.IgnoreQueryFilters().AnyAsync(u => u.Id == uid && u.Status == NyumbaPro.Api.Entities.AppUserStatus.Active);
        });
        if (!active)
        {
            ctx.Response.Cookies.Delete("np_token", new CookieOptions { Path = "/" });
            ctx.Response.StatusCode = StatusCodes.Status401Unauthorized;
            await ctx.Response.WriteAsJsonAsync(new { error = "Your account has been deactivated. Contact your administrator." });
            return;
        }
    }
    // Suspended company: the platform team switched it off. Every signed-in request
    // from its staff, tenants and owners stops, not just new logins. SuperAdmins
    // (platform team) are never blocked, or nobody could switch it back on.
    if (ctx.User.Identity?.IsAuthenticated == true && tenant.TenantId != Guid.Empty
        && ctx.User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value != "SuperAdmin"
        && !ctx.Request.Path.StartsWithSegments("/api/auth/logout"))
    {
        var cache = ctx.RequestServices.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>();
        var tid = tenant.TenantId;
        var companyActive = await cache.GetOrCreateAsync($"company-active:{tid}", async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
            var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
            return !await db.SaasTenants.IgnoreQueryFilters().AnyAsync(t => t.Id == tid && !t.IsActive);
        });
        if (!companyActive)
        {
            ctx.Response.Cookies.Delete("np_token", new CookieOptions { Path = "/" });
            ctx.Response.StatusCode = StatusCodes.Status403Forbidden;
            await ctx.Response.WriteAsJsonAsync(new { error = "This company's NyumbaPro account is suspended. Contact NyumbaPro support.", code = "company_suspended" });
            return;
        }
    }
    // Subscription gate: an expired trial or unpaid subscription makes the company
    // read-only for STAFF edits. Never blocks reads, sign-in, the subscription page
    // (so they can pay), tenant/owner portals, or M-Pesa callbacks (anonymous).
    // SUBSCRIPTION_GATE=force turns the gate on in Development and for the demo
    // company too — used by CI to prove the lock works. Never set it in production.
    var gateForced = Environment.GetEnvironmentVariable("SUBSCRIPTION_GATE") == "force";
    if ((gateForced || !app.Environment.IsDevelopment())
        && ctx.User.Identity?.IsAuthenticated == true
        && !HttpMethods.IsGet(ctx.Request.Method) && !HttpMethods.IsHead(ctx.Request.Method) && !HttpMethods.IsOptions(ctx.Request.Method)
        && !ctx.Request.Path.StartsWithSegments("/api/auth")
        && !ctx.Request.Path.StartsWithSegments("/api/subscription")
        && ctx.User.FindFirst(System.Security.Claims.ClaimTypes.Role)?.Value is "Admin" or "Manager" or "Accountant" or "Director"
        && tenant.TenantId != Guid.Empty && (gateForced || tenant.TenantId != NyumbaPro.Api.Data.DemoSeed.DemoTenantId))
    {
        var cache = ctx.RequestServices.GetRequiredService<Microsoft.Extensions.Caching.Memory.IMemoryCache>();
        var tid = tenant.TenantId;
        var gate = await cache.GetOrCreateAsync($"sub-gate:{tid}", async e =>
        {
            e.AbsoluteExpirationRelativeToNow = TimeSpan.FromSeconds(60);
            var db = ctx.RequestServices.GetRequiredService<AppDbContext>();
            var sub = await db.Subscriptions.FirstOrDefaultAsync(x => x.SaasTenantId == tid);
            return NyumbaPro.Api.Entities.SubscriptionGate.Evaluate(sub, DateTime.UtcNow);
        });
        if (gate.Locked)
        {
            ctx.Response.StatusCode = StatusCodes.Status402PaymentRequired;
            await ctx.Response.WriteAsJsonAsync(new { error = gate.Reason + " Settings → Subscription.", code = "subscription_locked" });
            return;
        }
    }
    await next();
});
app.UseAuthorization();

app.MapControllers();
app.MapGet("/health", () => Results.Ok(new { status = "healthy" }));

app.Run();


// Accepts either a native Npgsql connection string or a postgres:// URL and
// returns a native connection string. Hosted Postgres (Neon, Render, Supabase,
// Heroku) hands you a URL; Npgsql wants key=value pairs.
static string NormalizeConn(string raw)
{
    if (!raw.StartsWith("postgres://") && !raw.StartsWith("postgresql://"))
        return raw;
    var uri = new Uri(raw);
    var user = Uri.UnescapeDataString(uri.UserInfo.Split(':')[0]);
    var pass = Uri.UnescapeDataString(uri.UserInfo.Contains(':') ? uri.UserInfo.Split(':')[1] : "");
    var db = uri.AbsolutePath.TrimStart('/');
    var port = uri.Port > 0 ? uri.Port : 5432;
    var sslMode = raw.Contains("sslmode=") ? "" : "SSL Mode=Require;Trust Server Certificate=true;";
    return $"Host={uri.Host};Port={port};Database={db};Username={user};Password={pass};{sslMode}";
}
