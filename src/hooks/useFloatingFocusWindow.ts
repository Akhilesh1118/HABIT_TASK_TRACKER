import { useCallback, useEffect, useRef, useState } from 'react';

export interface DocumentPictureInPictureOptions {
  width?: number;
  height?: number;
  disallowReturnToOpener?: boolean;
}

export interface DocumentPictureInPictureApi extends EventTarget {
  requestWindow(options?: DocumentPictureInPictureOptions): Promise<Window>;
  readonly window: Window | null;
}

export type FloatingFallbackReason = 'unsupported' | 'blocked' | 'failed';
export type FloatingOpenResult = 'pip' | 'fallback';

export const FLOATING_PIP_WINDOW_DIMENSIONS = {
  width: 176,
  height: 118,
} as const;

type WindowWithDocumentPiP = Window & {
  documentPictureInPicture?: DocumentPictureInPictureApi;
};

export function getDocumentPictureInPictureApi(
  win?: Window | null
): DocumentPictureInPictureApi | null {
  const target = win !== undefined ? win : typeof window !== 'undefined' ? window : null;
  if (!target) return null;
  const pip = (target as WindowWithDocumentPiP).documentPictureInPicture;
  if (!pip || typeof pip.requestWindow !== 'function') {
    return null;
  }
  return pip;
}

export function isDocumentPictureInPictureSupported(win?: Window | null): boolean {
  return getDocumentPictureInPictureApi(win) !== null;
}

export function getFloatingFallbackMessage(reason: FloatingFallbackReason): string {
  switch (reason) {
    case 'unsupported':
      return 'Always-on-top floating windows require a desktop browser with Document Picture-in-Picture support (such as Chrome or Edge). You can use In-App Compact Mode instead — it stays visible inside this app tab, not above other desktop apps.';
    case 'blocked':
      return 'Your browser restricted opening an always-on-top floating window here. You can use In-App Compact Mode instead — it stays visible inside this app tab, not above other desktop apps.';
    case 'failed':
    default:
      return 'Unable to open the always-on-top floating window right now. You can use In-App Compact Mode instead — it stays visible inside this app tab, not above other desktop apps.';
  }
}

/**
 * Copies active stylesheets and font links from the opener document into a Document PiP window
 * so the compact floating UI renders with full Tailwind & typography styling immediately.
 */
export function copyDocumentStylesToPipWindow(sourceDoc: Document, targetDoc: Document): void {
  const head = targetDoc.head;
  if (!head) return;

  const copiedHrefs = new Set<string>();

  // Copy stylesheets safely (handles Vite injected <style> tags + same-origin CSS + cross-origin <link> fallback)
  const sheets = sourceDoc.styleSheets ? Array.from(sourceDoc.styleSheets) : [];
  for (const sheet of sheets) {
    try {
      const rules = sheet.cssRules;
      if (rules && rules.length > 0) {
        const styleEl = targetDoc.createElement('style');
        styleEl.textContent = Array.from(rules)
          .map((rule) => rule.cssText)
          .join('\n');
        head.appendChild(styleEl);
        if (sheet.href) {
          copiedHrefs.add(sheet.href);
        }
        continue;
      }
    } catch {
      // Cross-origin stylesheet (e.g. Google Fonts) cannot read cssRules; fall through to <link>
    }

    if (sheet.href && !copiedHrefs.has(sheet.href)) {
      const linkEl = targetDoc.createElement('link');
      linkEl.rel = 'stylesheet';
      linkEl.href = sheet.href;
      head.appendChild(linkEl);
      copiedHrefs.add(sheet.href);
    }
  }

  // Copy any remaining font/stylesheet links not reflected in styleSheets yet
  if (typeof sourceDoc.querySelectorAll === 'function') {
    const links = Array.from(
      sourceDoc.querySelectorAll('link[rel="stylesheet"], link[rel="preconnect"]')
    ) as HTMLLinkElement[];
    for (const link of links) {
      if (link.rel === 'stylesheet' && link.href && !copiedHrefs.has(link.href)) {
        const cloned = targetDoc.createElement('link');
        cloned.rel = 'stylesheet';
        cloned.href = link.href;
        head.appendChild(cloned);
        copiedHrefs.add(link.href);
      }
    }
  }

  // Ensure dark charcoal surface immediately with zero white flash
  if (targetDoc.documentElement) {
    targetDoc.documentElement.classList.add('dark');
    targetDoc.documentElement.style.colorScheme = 'dark';
    targetDoc.documentElement.style.backgroundColor = '#0e1012';
    targetDoc.documentElement.style.height = '100%';
  }

  if (targetDoc.body) {
    targetDoc.body.style.margin = '0';
    targetDoc.body.style.padding = '0';
    targetDoc.body.style.height = '100%';
    targetDoc.body.style.overflow = 'hidden';
    targetDoc.body.style.backgroundColor = '#0e1012';
    targetDoc.body.style.color = '#f5f5f4';
    targetDoc.body.style.fontFamily =
      "'Plus Jakarta Sans', 'Inter', system-ui, -apple-system, sans-serif";
  }
}

export interface UseFloatingFocusWindowOptions {
  onReturnToFullZen: () => void;
}

export interface FloatingFocusWindowState {
  isDocumentPiPSupported: boolean;
  isPiPOpen: boolean;
  isCompactFallbackOpen: boolean;
  isFloatingOpen: boolean;
  pipWindow: Window | null;
  pipContainer: HTMLElement | null;
  fallbackNotice: string | null;
  openFloatingWindow: () => Promise<FloatingOpenResult>;
  openCompactFallback: () => void;
  closeFloatingWindow: () => void;
  returnToFullZen: () => void;
  dismissFallbackNotice: () => void;
}

export function useFloatingFocusWindow({
  onReturnToFullZen,
}: UseFloatingFocusWindowOptions): FloatingFocusWindowState {
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [pipContainer, setPipContainer] = useState<HTMLElement | null>(null);
  const [isCompactFallbackOpen, setIsCompactFallbackOpen] = useState<boolean>(false);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const pipWindowRef = useRef<Window | null>(null);
  const pageHideHandlerRef = useRef<(() => void) | null>(null);
  const onReturnRef = useRef(onReturnToFullZen);
  onReturnRef.current = onReturnToFullZen;

  const isSupported = isDocumentPictureInPictureSupported();

  const cleanupPipReferences = useCallback(() => {
    const win = pipWindowRef.current;
    if (win && pageHideHandlerRef.current) {
      try {
        win.removeEventListener('pagehide', pageHideHandlerRef.current);
      } catch {
        // Ignore cross-window teardown errors
      }
    }
    pageHideHandlerRef.current = null;
    pipWindowRef.current = null;
    setPipWindow(null);
    setPipContainer(null);
  }, []);

  const closePipWindowOnly = useCallback(() => {
    const win = pipWindowRef.current;
    cleanupPipReferences();
    if (win && !win.closed) {
      try {
        win.close();
      } catch {
        // Ignore browser close restriction
      }
    }
  }, [cleanupPipReferences]);

  const closeFloatingWindow = useCallback(() => {
    closePipWindowOnly();
    setIsCompactFallbackOpen(false);
  }, [closePipWindowOnly]);

  const openCompactFallback = useCallback(() => {
    closePipWindowOnly();
    setFallbackNotice(null);
    setIsCompactFallbackOpen(true);
  }, [closePipWindowOnly]);

  const openFloatingWindow = useCallback(async (): Promise<FloatingOpenResult> => {
    // If Document PiP window is already open, focus it cleanly
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      try {
        pipWindowRef.current.focus();
      } catch {
        // Ignore focus errors
      }
      return 'pip';
    }

    const pipApi = getDocumentPictureInPictureApi();
    if (!pipApi) {
      setFallbackNotice(getFloatingFallbackMessage('unsupported'));
      return 'fallback';
    }

    try {
      // Request compact always-on-top window directly inside user activation handler
      const nextPipWindow = await pipApi.requestWindow({
        width: FLOATING_PIP_WINDOW_DIMENSIONS.width,
        height: FLOATING_PIP_WINDOW_DIMENSIONS.height,
      });

      nextPipWindow.document.title = 'Zen Focus · Floating Timer';
      copyDocumentStylesToPipWindow(document, nextPipWindow.document);

      const mountRoot = nextPipWindow.document.createElement('div');
      mountRoot.id = 'zen-pip-root';
      mountRoot.style.width = '100%';
      mountRoot.style.height = '100%';
      nextPipWindow.document.body.innerHTML = '';
      nextPipWindow.document.body.appendChild(mountRoot);

      const handlePageHide = () => {
        // Closing the floating window must never end, pause, or reset the active focus session
        cleanupPipReferences();
      };

      pageHideHandlerRef.current = handlePageHide;
      nextPipWindow.addEventListener('pagehide', handlePageHide, { once: true });

      pipWindowRef.current = nextPipWindow;
      setIsCompactFallbackOpen(false);
      setFallbackNotice(null);
      setPipWindow(nextPipWindow);
      setPipContainer(mountRoot);

      return 'pip';
    } catch (error: unknown) {
      const errName = error instanceof Error ? error.name : '';
      const reason: FloatingFallbackReason =
        errName === 'NotAllowedError' || errName === 'SecurityError' ? 'blocked' : 'failed';
      setFallbackNotice(getFloatingFallbackMessage(reason));
      return 'fallback';
    }
  }, [cleanupPipReferences]);

  const returnToFullZen = useCallback(() => {
    closeFloatingWindow();
    if (typeof window !== 'undefined') {
      try {
        window.focus();
      } catch {
        // Ignore window focus restriction
      }
    }
    onReturnRef.current();
  }, [closeFloatingWindow]);

  const dismissFallbackNotice = useCallback(() => {
    setFallbackNotice(null);
  }, []);

  // Ensure PiP window & listeners are cleaned up on app unmount or tab unload
  useEffect(() => {
    const handleBeforeUnload = () => {
      closePipWindowOnly();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', handleBeforeUnload);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('beforeunload', handleBeforeUnload);
      }
      closePipWindowOnly();
    };
  }, [closePipWindowOnly]);

  const isPiPOpen = Boolean(pipWindow && pipContainer && !pipWindow.closed);

  return {
    isDocumentPiPSupported: isSupported,
    isPiPOpen,
    isCompactFallbackOpen,
    isFloatingOpen: isPiPOpen || isCompactFallbackOpen,
    pipWindow,
    pipContainer,
    fallbackNotice,
    openFloatingWindow,
    openCompactFallback,
    closeFloatingWindow,
    returnToFullZen,
    dismissFallbackNotice,
  };
}
