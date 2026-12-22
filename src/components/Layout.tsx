import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { Nav } from "./Nav";
import { Footer } from "./Footer";
import { CookieConsent } from "./CookieConsent";
import { SaleBanner } from "@/components/SaleBanner";
import { useSmoothScroll } from "@/hooks/useSmoothScroll";

export function Layout({ children }: { children: ReactNode }) {
  useSmoothScroll();
  const { pathname } = useLocation();
  const [cookiePrefs, setCookiePrefs] = useState(false);

  useEffect(() => {
    const lenis = (window as unknown as { lenis?: { scrollTo: (t: number, o?: object) => void } })
      .lenis;
    if (lenis) lenis.scrollTo(0, { immediate: true });
    else window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      {/* First in the page so keyboard and screen-reader users reach it first. */}
      <CookieConsent open={cookiePrefs} onClose={() => setCookiePrefs(false)} />
      <Nav />
      <main>
        <div className="wrap pb-3 pt-[76px] lg:hidden">
          <SaleBanner surface={pathname === "/pricing" ? "pricing" : "home"} />
        </div>
        {children}
      </main>
      <Footer onCookiePreferences={() => setCookiePrefs(true)} />
    </>
  );
}
