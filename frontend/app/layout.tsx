import type { ReactNode } from "react";
import NavBar from "@/components/NavBar";
import SubscriptionBanner from "@/components/SubscriptionBanner";
import { DialogProvider } from "@/components/Dialogs";
import SetupShell from "@/components/SetupShell";

export const metadata = { title: "NyumbaPro", description: "Property management for Kenya" };

/**
 * Without this, mobile browsers render the page at ~980px and zoom out — text
 * becomes unreadable and taps miss their targets. Kenya and Uganda are
 * mobile-first markets; tenants live in this app on a phone.
 * maximumScale is deliberately NOT set to 1: pinch-zoom is an accessibility
 * need, and locking it out fails WCAG.
 */
export const viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover" as const,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, -apple-system, sans-serif", background: "#F7F6F3", color: "#2C2C2A" }}>
        <DialogProvider>
          <NavBar />
          <SubscriptionBanner />
        {/* Pages own their canvas: full-bleed personas (platform, broker,
            director) and self-constrained ones (staff 1200px, portals) all
            manage their own width and padding. */}
          <main><SetupShell>{children}</SetupShell></main>
        </DialogProvider>
      </body>
    </html>
  );
}
