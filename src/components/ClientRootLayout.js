'use client';

import { Inter, Plus_Jakarta_Sans, Literata } from "next/font/google";
import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";

import Navbar from "@/components/Navbar";
import Footer from "@/components/Footer";
import MobileNav from "@/components/MobileNav";
import NavProgress from "@/components/NavProgress";
import AppSidebar from "@/components/AppSidebar";
import BanKontrol from "@/components/BanKontrol";
import { BlockProvider } from "@/lib/blocks";
import WarningSystem from "@/components/WarningSystem";
import PushSetup from "@/components/PushSetup";
import RefreshWrapper from "@/components/RefreshWrapper";
import {
  initializeInterstitialSchedule,
  isInterstitialCooldownComplete,
  showInterstitialIfReady,
} from "@/lib/admobHelper";
import { runBackHandler } from "@/lib/backHandler";

import { ThemeProvider } from "next-themes";
import { Toaster, toast } from "react-hot-toast";

import { Capacitor } from "@capacitor/core";

const inter = Inter({
  subsets: ["latin", "latin-ext"],
  variable: "--font-sans",
  display: "swap",
});

// Başlıklar için güçlü, uygulama tarzı bir yazı tipi
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin", "latin-ext"],
  variable: "--font-display",
  display: "swap",
});

// Okuma metni için kitap yazı tipi (bölüm okuyucu "font-serif" kullanır)
const literata = Literata({
  subsets: ["latin", "latin-ext"],
  variable: "--font-serif",
  display: "swap",
});

const AD_EXCLUDED_PATHS = [
  "/giris",
  "/kayit",
  "/sifre-yenile",
  "/auth",
  "/bakim",
  "/yakinda",
  "/premium",
];

function isAdExcludedPath(pathname) {
  return AD_EXCLUDED_PATHS.some(
    (excludedPath) =>
      pathname === excludedPath || pathname.startsWith(`${excludedPath}/`)
  );
}

export default function ClientRootLayout({
  children,
  isMaintenanceMode = false,
}) {
  const pathname = usePathname();
  const router = useRouter();
  const pendingInterstitialPathRef = useRef(null);

  // ✅ anlık path'i ref'te tut
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  useEffect(() => {
    initializeInterstitialSchedule();
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    const handleNavigationClick = (event) => {
      if (
        !event.isTrusted ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        cancelled
      ) {
        return;
      }

      const target = event.target;
      const anchor = target instanceof Element ? target.closest("a[href]") : null;
      if (
        !anchor ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download") ||
        anchor.dataset.noInterstitial === "true"
      ) {
        return;
      }

      const destinationUrl = new URL(anchor.href, window.location.href);
      if (
        destinationUrl.origin !== window.location.origin ||
        destinationUrl.pathname === window.location.pathname ||
        isAdExcludedPath(pathnameRef.current || "/") ||
        isAdExcludedPath(destinationUrl.pathname)
      ) {
        return;
      }

      if (
        cancelled ||
        pendingInterstitialPathRef.current ||
        !isInterstitialCooldownComplete()
      ) {
        return;
      }

      // Linkin normal şekilde açılmasına izin ver. Reklam hedef rota
      // ekrana yerleştirildikten sonra pathname effect'i tarafından gösterilir.
      pendingInterstitialPathRef.current = destinationUrl.pathname;
    };

    document.addEventListener("click", handleNavigationClick, true);

    return () => {
      cancelled = true;
      document.removeEventListener("click", handleNavigationClick, true);
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    if (pendingInterstitialPathRef.current !== pathname) return;

    pendingInterstitialPathRef.current = null;
    let cancelled = false;
    let secondFrame = null;

    // Yeni rotanın en az bir kez boyanmasına fırsat ver; reklam hazırlanırken
    // kullanıcı eski ve donmuş sayfada beklemesin.
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => {
        if (cancelled) return;
        showInterstitialIfReady().catch((error) => {
          console.error("[ClientRootLayout] interstitial hatası:", error);
        });
      });
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(firstFrame);
      if (secondFrame !== null) window.cancelAnimationFrame(secondFrame);
    };
  }, [pathname]);

  // ✅ Back handler (Android exit, iOS toast)
useEffect(() => {
  if (!Capacitor.isNativePlatform()) return;

  const lastBackPressRef = { current: 0 };
  let cancelled = false;
  let listenerHandle = null;

  const setupBackHandler = async () => {
    const { App } = await import("@capacitor/app");

    if (cancelled) return;

    const onBack = () => {
    // Açık bir panel/menü varsa geri tuşu önce onu kapatsın.
    if (runBackHandler()) return;

    const currentPath = pathnameRef.current || "/";

    // ✅ Ana sayfa: 1 uyarı, 2. basışta (Android) çık
    if (currentPath === "/") {
      const now = Date.now();

      if (Capacitor.getPlatform() !== "android") {
        toast("Çıkmak için tekrar basın", {
          icon: "🚪",
          duration: 2000,
        });
        return;
      }

      if (now - lastBackPressRef.current < 2000) {
        App.exitApp();
        return;
      }

      lastBackPressRef.current = now;
      toast("Çıkmak için tekrar basın", {
        icon: "🚪",
        duration: 2000,
        style: { background: "#333", color: "#fff" },
      });
      return;
    }

    router.back();
    };

    await App.removeAllListeners();

    if (cancelled) return;
    listenerHandle = await App.addListener("backButton", onBack);
  };

  setupBackHandler().catch(() => {});

  return () => {
    cancelled = true;
    listenerHandle?.remove().catch(() => {});
  };
}, [router]);

  // --- BAŞLIK (senin mevcut mantık) ---
  useEffect(() => {
    let baslik = "KitapLab - Kendi Hikayeni Yaz";

    if (pathname === "/giris") baslik = "Giriş Yap | KitapLab";
    else if (pathname === "/kayit") baslik = "Kayıt Ol | KitapLab";
    else if (pathname === "/profil") baslik = "Profilim | KitapLab";
    else if (pathname === "/premium") baslik = "Plus, Premium & LabCoin | KitapLab";
    else if (pathname === "/arama") baslik = "Kitap Ara & Keşfet | KitapLab";
    else if (pathname === "/admin") baslik = "Yönetici Paneli | KitapLab";
    else if (pathname === "/bakim") baslik = "Kısa Bir Bakım Molası | KitapLab";
    else if (pathname === "/kitap-ekle") baslik = "Yeni Kitap Yaz | KitapLab";
    else if (pathname === "/alinti-ekle") baslik = "Alıntı Paylaş | KitapLab";
    else if (pathname === "/alintilar") baslik = "Alıntılar | KitapLab";
    else if (pathname.startsWith("/alinti-duzenle/")) baslik = "Alıntıyı Düzenle | KitapLab";
    else if (pathname.startsWith("/kitap-duzenle/")) baslik = "Kitap Düzenle | KitapLab";
    else if (pathname.startsWith("/yazar/")) baslik = "Yazar Profili | KitapLab";
    else if (pathname.startsWith("/kategori/")) baslik = "Kategori İncele | KitapLab";
    else if (pathname.startsWith("/kitap/")) {
      if (pathname.includes("/bolum/")) return; // başlık sunucudan (bölüm adı) gelir
      else if (pathname.includes("/bolum-ekle")) baslik = "Yeni Bölüm Ekle | KitapLab";
      else return; // kitap sayfasının başlığı sunucudan (kitap adı) gelir
    }

    document.title = baslik;
  }, [pathname]);

  const isMaintenancePage = isMaintenanceMode || pathname === "/bakim";
  // Okuyucu sayfasının üstte sabit bir araç çubuğu var; ona yer bırak.
  const isReaderPage = /^\/kitap\/[^/]+\/bolum\//.test(pathname || "");
  const hideNavbarBase =
    pathname === "/giris" ||
    pathname === "/kayit" ||
    pathname === "/yakinda" ||
    isMaintenancePage;
  const hideNavbar = hideNavbarBase;
  // Masaüstünde Spotify tarzı sabit sol menü; okuma ekranında gizlenir.
  const showSidebar = !hideNavbar && !isReaderPage;

  return (
    <html lang="tr" suppressHydrationWarning>
      <head>
        <script
          async
          src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9356201064551661"
          crossOrigin="anonymous"
        />
      </head>
      <body className={`${inter.variable} ${jakarta.variable} ${literata.variable} ${inter.className} bg-paper text-gray-900 transition-colors duration-300 dark:bg-night dark:text-gray-100`}>
        <ThemeProvider attribute="class" defaultTheme="dark" enableSystem={false} storageKey="kitaplab-tema">
        <BlockProvider>
          <NavProgress />
          <Toaster
            position="top-center"
            gutter={8}
            containerStyle={{ zIndex: 99999 }}
            toastOptions={{
              duration: 3500,
              success: { duration: 2200 },
              error: { duration: 5000 },
              loading: { duration: 15000 },
              style: {
                maxWidth: 'min(92vw, 420px)',
                wordBreak: 'break-word',
                borderRadius: '14px',
                padding: '10px 14px',
                fontSize: '14px',
                background: 'var(--kl-surface)',
                color: 'var(--kl-ink)',
                border: '1px solid var(--kl-border)',
                boxShadow: '0 18px 40px -12px rgba(28, 22, 16, 0.22)',
              },
            }}
          />
          {!isMaintenancePage && <PushSetup />}
          {!isMaintenancePage && <BanKontrol />}
          {!isMaintenancePage && <WarningSystem />}

          {showSidebar && <AppSidebar />}
          <div className={showSidebar ? "lg:pl-[var(--kl-sidebar-w)]" : ""}>
            {!hideNavbar && <Navbar showLogoOnDesktop={!showSidebar} />}
            <main
              className={
                hideNavbar
                  ? "min-h-[100dvh]"
                  : `${isReaderPage ? "pt-20" : "pt-2 md:pt-4"} min-h-[100dvh] pb-24 lg:pb-0`
              }
            >
              {isMaintenancePage ? (
                children
              ) : (
                <RefreshWrapper>
                  {children}
                </RefreshWrapper>
              )}
            </main>
            {!hideNavbar && <Footer />}
          </div>
          {!hideNavbar && <MobileNav />}
        </BlockProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
