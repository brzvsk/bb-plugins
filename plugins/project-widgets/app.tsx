import { definePluginApp } from "@get-bb/plugin-sdk/app";
import "./app.css";
import { WidgetsHost } from "./card";
import { WidgetsSettings } from "./settings";
import { ThreadWidgetsSection } from "./thread";
import { ThreadDraftBridge } from "./thread-draft";

export default definePluginApp(app => {
  // The card is drawn over the New thread screen; the section itself takes no room.
  app.slots.homepageSection({ id: "widgets", title: "Project widgets", component: WidgetsHost });
  // The thread's project widgets under bb's own sections of the thread context card (placement setting).
  app.slots.experimental_threadContextItem({ id: "widgets", title: "Widgets", group: "9_widgets", card: { section: ThreadWidgetsSection } });
  // Writes composer.fillThreadDraft prompts into the thread's composer once bb shows it.
  app.slots.experimental_appOverlay({ id: "thread-drafts", component: ThreadDraftBridge });
  // Settings → Project Widgets: what each project's card shows, where it comes from, and its order.
  app.slots.settingsSection({
    id: "widgets",
    title: "Widgets",
    description: "What each project's card shows, and the kinds a widget can take.",
    component: WidgetsSettings,
  });
});
