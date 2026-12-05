import { definePluginApp } from "@get-bb/plugin-sdk/app";
import "./app.css";
import { WidgetsHost } from "./card";
import { WidgetsSettings } from "./settings";

export default definePluginApp(app => {
  // The card is drawn over the New thread screen; the section itself takes no room.
  app.slots.homepageSection({ id: "widgets", title: "Project widgets", component: WidgetsHost });
  // Settings → Project Widgets: what each project's card shows, where it comes from, and its order.
  app.slots.settingsSection({
    id: "widgets",
    title: "Widgets",
    description: "What each project's card shows, and the kinds a widget can take.",
    component: WidgetsSettings,
  });
});
