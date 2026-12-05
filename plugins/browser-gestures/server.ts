import type { BbPluginApi } from "@get-bb/plugin-sdk";

export default function plugin(bb: BbPluginApi) {
  bb.settings.define({
    app: { type: "boolean", label: "Swipe through the BB window's history (like ⌘[ / ⌘])", default: true },
    browser: { type: "boolean", label: "Swipe back and forward in browser tabs", default: true },
  });
}
