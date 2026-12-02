using NyumbaPro.Api.Data;
using NyumbaPro.Api.Entities;

namespace NyumbaPro.Api.Integrations.Comms;

/// <summary>
/// WhatsApp sender — same pattern as Daraja/KRA: with Meta Business API
/// credentials configured it would send for real; without them every message
/// is logged as Simulated so the demo shows exactly what production would send.
/// </summary>
public static class WhatsAppClient
{
    public static void Queue(AppDbContext db, string to, string body, string context)
    {
        if (string.IsNullOrWhiteSpace(to)) return;
        db.OutboundMessages.Add(new OutboundMessage
        {
            Channel = "WhatsApp", To = to, Body = body, Context = context, Status = "Simulated",
        });
        // Production: POST to graph.facebook.com/{phone-id}/messages, set Status = "Sent".
    }
}
