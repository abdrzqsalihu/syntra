import type { Metadata, Viewport } from "next";
import "./globals.css";

import { JetBrains_Mono, Manrope } from "next/font/google";
import { ClerkProvider } from "@clerk/nextjs";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import ServiceWorker from "@/components/ServiceWorker";
import { Analytics } from "@vercel/analytics/next";

// Syntra type: Manrope for everything people read and click -- geometric,
// open apertures, crisp at 12-14px, confident at 28px. JetBrains Mono only
// for small technical accents (times, durations, links, codes).
const sans = Manrope({ subsets: ["latin"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

// Lets the call UI use the full screen and respect device safe areas.
export const viewport: Viewport = {
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#111116" },
    { media: "(prefers-color-scheme: dark)", color: "#111116" },
  ],
};

export const metadata: Metadata = {
  title: { default: "Syntra", template: "%s · Syntra" },
  description: "Video meetings for teams, with notes and tasks built in.",
  icons: {
    icon: "/logo.png",
  },
};

// Dark is the default; a saved Light or System choice is applied before first paint.
const themeScript = `try{var t=localStorage.getItem("syntra-theme");if(t==="light"||t==="system")document.documentElement.dataset.theme=t}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <ClerkProvider
      // Only Clerk's own components read these (the auth pages); plain words
      // that add to the page around them instead of repeating it.
      localization={{
        signIn: { start: { title: "Sign in to Syntra", subtitle: "Continue with an account below, or use your email or username." } },
        signUp: { start: { title: "Create your account", subtitle: "It takes a minute. You can invite your team afterwards." } },
      }}
      appearance={{
        layout: {
          unsafe_disableDevelopmentModeWarnings: true,
          logoImageUrl: "/logo-2.png",
          socialButtonsVariant: "iconButton",
        },
      }}
    >
      <html lang="en" suppressHydrationWarning>
        <head>
          <script dangerouslySetInnerHTML={{ __html: themeScript }} />
          <link rel="manifest" href="/manifest.json" />
          <link rel="icon" href="/favicon.ico" />
          <link rel="apple-touch-icon" href="/icon-192x192.png" />
        </head>
        <body
          className={`${sans.variable} ${mono.variable} bg-canvas font-sans text-content antialiased`}
          suppressHydrationWarning={true}
        >
          <TooltipProvider delayDuration={350} skipDelayDuration={150}>
            {children}
          </TooltipProvider>
          <Analytics />
          <ServiceWorker />
          <Toaster />
        </body>
      </html>
    </ClerkProvider>
  );
}
