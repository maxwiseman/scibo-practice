import type { Metadata, Viewport } from "next";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";

import { cn } from "@scibo/ui";
import { Toaster } from "@scibo/ui/sonner";
import { ThemeProvider } from "@scibo/ui/theme";

import "katex/dist/katex.min.css";
import "./globals.css";

const title = "Scibo Practice";
const description =
  "Practice Science Bowl questions solo, race other players, or run a team scrimmage. Track your accuracy by topic.";

export const metadata: Metadata = {
  applicationName: title,
  manifest: "/manifest.webmanifest",
  title: { default: title, template: `%s · ${title}` },
  description,
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48 64x64 128x128 256x256" },
      { url: "/icon.svg", type: "image/svg+xml", sizes: "any" },
    ],
    apple: { url: "/apple-touch-icon.png", sizes: "180x180" },
  },
  openGraph: {
    type: "website",
    title,
    description,
    siteName: title,
  },
  twitter: { card: "summary", title, description },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "white" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout(props: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={cn(
          "bg-background text-foreground flex min-h-dvh flex-col antialiased",
          GeistSans.className,
          GeistSans.variable,
          GeistMono.variable,
        )}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {props.children}
          <Toaster position="top-center" duration={1800} />
        </ThemeProvider>
      </body>
    </html>
  );
}
