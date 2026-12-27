import { useEffect, useState } from 'react';
import { initialHeaderScroll, updateHeaderScroll } from '../lib/headerScroll';

/**
 * Breakpoint where the full desktop header is displayed and mobile bottom
 * navigation is completely hidden.
 *
 * Set to 900px (rather than 1024px) so mobile browsers in "Desktop site" mode
 * (which typically synthesize a 980px layout viewport on Android Chrome, iOS
 * Safari, Firefox, and Samsung Internet) cleanly switch to the desktop header
 * without keeping mobile bottom navigation visible.
 */
export const DESKTOP_NAV_BREAKPOINT = 900;

export interface ViewportMetrics {
  innerWidth: number;
  innerHeight?: number;
  screenWidth?: number;
  screenHeight?: number;
}

/**
 * Pure layout evaluator for desktop vs. mobile navigation visibility.
 * Avoids user-agent sniffing by relying strictly on CSS layout viewport width
 * and orientation-aware viewport-to-screen geometry (for mobile browsers forcing
 * Desktop Site mode).
 */
export function evaluateDesktopNavigationLayout({
  innerWidth,
  innerHeight = 0,
  screenWidth = 0,
  screenHeight = 0,
}: ViewportMetrics): boolean {
  if (innerWidth >= DESKTOP_NAV_BREAKPOINT) {
    return true;
  }

  // Fallback for mobile browsers enabling Desktop Site mode with an intermediate
  // synthesized viewport (e.g. 800px–899px layout viewport on a ~360–430px phone).
  // Account for orientation so iOS mobile landscape (where screen.width stays
  // portrait width) is not misclassified as Desktop Site mode.
  if (screenWidth > 0 && innerWidth >= 768) {
    const orientationScreenWidth =
      screenHeight > 0
        ? innerHeight > 0 && innerWidth > innerHeight
          ? Math.max(screenWidth, screenHeight)
          : Math.min(screenWidth, screenHeight)
        : screenWidth;

    if (orientationScreenWidth > 0 && innerWidth / orientationScreenWidth >= 1.35) {
      return true;
    }
  }

  return false;
}

function readIsDesktopNav(): boolean {
  if (typeof window === 'undefined') return true;
  const layoutWidth = document.documentElement?.clientWidth || window.innerWidth;
  const layoutHeight = document.documentElement?.clientHeight || window.innerHeight;
  const screenWidth = window.screen?.width || 0;
  const screenHeight = window.screen?.height || 0;
  return evaluateDesktopNavigationLayout({
    innerWidth: layoutWidth,
    innerHeight: layoutHeight,
    screenWidth,
    screenHeight,
  });
}

/**
 * Tracks whether the viewport is in desktop navigation mode or mobile bottom
 * navigation mode, staying synchronized across resizes, orientation changes,
 * and mobile browser "Desktop Site" toggles.
 */
export function useNavigationLayout(): { isDesktopNav: boolean } {
  const [isDesktopNav, setIsDesktopNav] = useState<boolean>(() => readIsDesktopNav());

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const update = () => {
      setIsDesktopNav(readIsDesktopNav());
    };

    update();

    const mq = window.matchMedia(`(min-width: ${DESKTOP_NAV_BREAKPOINT}px)`);
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update, { passive: true });
    window.visualViewport?.addEventListener('resize', update, { passive: true });
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
    }

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      if (typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', update);
      }
    };
  }, []);

  return { isDesktopNav };
}

export function useHeaderScroll(page: string) {
  const [state, setState] = useState({ isScrolled: false, headerHidden: false, showWhatsAppFab: false });
  useEffect(() => {
    let scroll = initialHeaderScroll(window.scrollY);
    let frame: number | null = null;
    const update = () => {
      const next = { isScrolled: scroll.y > 12, headerHidden: scroll.hidden, showWhatsAppFab: scroll.y > 360 };
      setState(previous => previous.isScrolled === next.isScrolled && previous.headerHidden === next.headerHidden &&
        previous.showWhatsAppFab === next.showWhatsAppFab ? previous : next);
    };
    const onScroll = () => {
      if (frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        scroll = updateHeaderScroll(scroll, window.scrollY);
        update();
      });
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [page]);
  return state;
}
