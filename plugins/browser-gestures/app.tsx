import { useEffect } from "react";
import { definePluginApp, useSettings, type ExperimentalPluginBrowserToolbarActionProps } from "@get-bb/plugin-sdk/app";
import { canGo, go } from "./back";
import { cleanupScript, installScript } from "./page-script";
import { attachSwipeBack } from "./swipe";

/** Both places are on unless turned off in the plugin's settings. */
function useEnabled(key: "app" | "browser") {
  const values = (useSettings().values ?? {}) as Record<string, unknown>;
  return values[key] !== false;
}

/** A browser tab: the gesture script runs inside its page, renewed while the tab is mounted. */
function BrowserGestures({ experimental_page: page }: ExperimentalPluginBrowserToolbarActionProps) {
  const enabled = useEnabled("browser");
  useEffect(() => {
    if (!page || !enabled) return;
    let disposed = false;
    let pending = false;
    const refresh = async () => {
      if (pending || disposed) return;
      pending = true;
      try {
        await page.evaluate(installScript());
      } catch {
      } finally {
        pending = false;
        if (disposed) void page.evaluate(cleanupScript).catch(() => {});
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 250);
    return () => {
      disposed = true;
      clearInterval(timer);
      void page.evaluate(cleanupScript).catch(() => {});
    };
  }, [page, enabled]);
  return null;
}

/** The app's main area (everything right of the sidebar); the whole page as a fallback. */
const AREA = '[data-testid="app-layout-content-shell"]';

/** The BB window: swipes step through its history like ⌘[ / ⌘]. */
function AppGestures() {
  const enabled = useEnabled("app");
  useEffect(() => {
    if (!enabled) return;
    return attachSwipeBack(document, {
      area: () => document.querySelector(AREA) ?? document.body,
      onBack: () => go(document, "back"),
      onForward: () => go(document, "forward"),
      enabled: direction => canGo(document, direction),
    });
  }, [enabled]);
  return null;
}

export default definePluginApp(app => {
  app.slots.experimental_browserToolbarAction({ id: "gestures", title: "Browser gestures", component: BrowserGestures });
  app.slots.experimental_appOverlay({ id: "app-gestures", component: AppGestures });
});
