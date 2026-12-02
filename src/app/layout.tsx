import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { AppShell } from "@/components/app-shell";
import { PageTitleProvider } from "@/components/page-title";

const SITE_URL = "https://tcg-bet.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "TCGBet | แพลตฟอร์มเปิดซองการ์ดออนไลน์",
    // CHANGED: the brand always leads — "TCGBet | Crash", never "Crash | TCGBet".
    template: "TCGBet | %s",
  },
  description:
    "เปิดซองการ์ดสะสมออนไลน์ทุกยุค ตั้งแต่ Base Set 1999 ถึงชุดล่าสุด พร้อมแอนิเมชัน 3D ระบบคลังการ์ด ขายคืนเป็นพอยต์ และจัดส่งการ์ดจริงถึงบ้าน",
  applicationName: "TCGBet",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    siteName: "TCGBet",
    locale: "th_TH",
    url: SITE_URL,
    title: "TCGBet | แพลตฟอร์มเปิดซองการ์ดออนไลน์",
    description: "เปิดซองการ์ดสะสมออนไลน์ เก็บเข้าคลัง ขายคืนเป็นพอยต์ หรือขอรับการ์ดจริง",
  },
  twitter: {
    card: "summary_large_image",
    title: "TCGBet | แพลตฟอร์มเปิดซองการ์ดออนไลน์",
    description: "เปิดซองการ์ดสะสมออนไลน์ เก็บเข้าคลัง ขายคืนเป็นพอยต์ หรือขอรับการ์ดจริง",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: "#07080b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        {/* App Router renders this <head> for every route (the `no-page-custom-font` rule targets
            the Pages Router, where a <link> in one page only applied to that page), so the family
            set is loaded once for the whole site. */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          href="https://fonts.googleapis.com/css2?family=Sora:wght@400;600;700;800&family=IBM+Plex+Sans+Thai:wght@400;500;600;700&family=Inter:wght@400;500;600&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="min-h-dvh antialiased">
        <Providers>
          <PageTitleProvider>
            <AppShell>{children}</AppShell>
          </PageTitleProvider>
        </Providers>
      </body>
    </html>
  );
}
