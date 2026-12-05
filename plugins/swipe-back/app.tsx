import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { useEffect } from "react";
import { canGoBack, goBack } from "./back";
import { attachSwipeBack } from "./swipe";

/** The app's main area (everything right of the sidebar); the whole page as a fallback. */
const AREA = '[data-testid="app-layout-content-shell"]';

function SwipeBack() {
  useEffect(
    () =>
      attachSwipeBack(document, {
        area: () => document.querySelector(AREA) ?? document.body,
        onBack: () => goBack(document),
        enabled: () => canGoBack(document),
      }),
    [],
  );
  return null;
}

export default definePluginApp(app => {
  app.slots.experimental_appOverlay({ id: "swipe-back", component: SwipeBack });
});
