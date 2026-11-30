import type { Metadata, Viewport } from "next";
import "./globals.css";
import { RefCapture } from "@/components/ref-capture";

export const metadata: Metadata = {
  title: { default: "ProLyt", template: "%s · ProLyt" },
  description: "Train it. Track it. ProLyt. The athlete development platform for programs, families and coaches.",
  metadataBase: new URL(`https://${(process.env.NEXT_PUBLIC_ROOT_DOMAIN || "prolyt.app").toLowerCase()}`),
  openGraph: { title: "ProLyt", description: "Train it. Track it. ProLyt. The athlete development platform for programs, families and coaches.", siteName: "ProLyt", type: "website" },
  icons: { icon: [{ url: "/brand-icon?s=32", sizes: "32x32", type: "image/png" }, { url: "/brand-icon?s=192", sizes: "192x192", type: "image/png" }], apple: "/brand-icon?s=180" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "ProLyt" },
};

export const viewport: Viewport = { themeColor: "#070707", width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Anton&family=Barlow+Condensed:wght@600;700;800&family=Inter:wght@300;400;500;600;700;800&family=Mrs+Saint+Delafield&display=swap"
        />
      </head>
      <body className="min-h-dvh antialiased"><RefCapture />{children}</body>
    </html>
  );
}
