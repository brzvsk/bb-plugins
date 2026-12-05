import { definePluginApp } from "@get-bb/plugin-sdk/app";
import "./app.css";
import { WidgetsHost } from "./card";

export default definePluginApp(app => {
  // The card is drawn over the New thread screen; the section itself takes no room.
  app.slots.homepageSection({ id: "widgets", title: "Project widgets", component: WidgetsHost });
});
