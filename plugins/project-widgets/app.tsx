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
    title: "Widgets by project",
    description: "Order is yours to change; scripts and pushes keep the data.",
    component: WidgetsSettings,
  });
});
