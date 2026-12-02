using System.Text;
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

// ---- Database ----
// PostgreSQL when a connection string is configured (env var or appsettings),
// otherwise in-memory so the app still boots for a quick look with no DB.
// Set it via the DATABASE_URL / ConnectionStrings__Default env var, or
// "ConnectionStrings:Default" in appsettings. Neon/Render URLs work directly.
var connString = cfg.GetConnectionString("Default")
                 ?? Environment.GetEnvironmentVariable("DATABASE_URL");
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
            IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.SigningKey)),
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

var app = builder.Build();

// ---- Create schema (Postgres) + seed demo data ----
using (var scope = app.Services.CreateScope())
{
    var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
    var tenant = scope.ServiceProvider.GetRequiredService<ITenantContext>();
    // EnsureCreated builds the whole schema from the model on first run. It is
    // the right tool while there are no migrations yet; swap to db.Database
    // .Migrate() once you add EF migrations for controlled schema changes.
    if (usingPostgres) db.Database.EnsureCreated();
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

// ---- Tenant resolution from the JWT (after auth) ----
app.UseAuthentication();
app.Use(async (ctx, next) =>
{
    var tenant = ctx.RequestServices.GetRequiredService<ITenantContext>();
    var claim = ctx.User.FindFirst("tenant_id")?.Value;
    tenant.Set(Guid.TryParse(claim, out var id) ? id : DemoSeed.DemoTenantId);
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
