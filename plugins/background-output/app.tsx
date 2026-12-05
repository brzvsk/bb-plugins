import { definePluginApp, useBbNavigate, type ExperimentalMessageMetadataProps } from "@get-bb/plugin-sdk/app";
import { useEffect } from "react";
import "./app.css";
import { BRIDGE_ATTR, descriptionOf, markNames, rowFor, threadFor } from "./rows";

// Each thread pane's navigator, taken from a hidden marker beside the pane's messages: a
// navigator from inside the thread view opens files in that pane's side panel, where one from an
// app overlay is declined. (A context-row segment worked too, but kept an empty row on screen.)
const navigators = new Map<string, { navigate: ReturnType<typeof useBbNavigate>; count: number }>();
function PaneBridge({ message }: ExperimentalMessageMetadataProps) {
  const navigate = useBbNavigate();
  const { threadId } = message;
  useEffect(() => {
    const entry = navigators.get(threadId);
    if (entry && entry.navigate === navigate) entry.count++;
    else navigators.set(threadId, { navigate, count: 1 });
    return () => {
      const now = navigators.get(threadId);
      if (now?.navigate !== navigate) return;
      if (--now.count <= 0) navigators.delete(threadId);
    };
  }, [threadId, navigate]);
  return <span hidden {...{ [BRIDGE_ATTR]: threadId }} />;
}

export default definePluginApp(app => {
  app.slots.experimental_messageMetadata({ id: "pane-bridge", placement: "actionRow", component: PaneBridge });
  app.contentScripts.register({
    id: "background-output",
    mount({ pluginId, signal }) {
      const open = async (description: string, row: Element) => {
        const threadId = threadFor(row) ?? (navigators.size === 1 ? [...navigators.keys()][0]! : null);
        const navigate = threadId ? navigators.get(threadId)?.navigate : undefined;
        if (!threadId || !navigate) return;
        const response = await fetch(`/api/v1/plugins/${encodeURIComponent(pluginId)}/rpc/output`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ threadId, description }),
          signal,
        });
        const data = (await response.json()) as { ok?: boolean; result?: { path: string | null; hostId: string | null } };
        const found = response.ok && data.ok ? data.result : null;
        if (!found?.path || !found.hostId) return;
        navigate.experimental_openFilePreview({ target: { kind: "host", hostId: found.hostId, path: found.path }, location: null });
      };
      // Capture, so a click on a row opens its output instead of folding the banner; Stop still stops.
      const onClick = (event: MouseEvent) => {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        const row = rowFor(event.target);
        const description = row ? descriptionOf(row.getAttribute("aria-label")) : null;
        if (!row || !description) return;
        event.preventDefault();
        event.stopPropagation();
        void open(description, row).catch(() => {});
      };
      document.addEventListener("click", onClick, true);
      let frame = 0;
      const observer = new MutationObserver(() => {
        if (!frame) frame = requestAnimationFrame(() => { frame = 0; markNames(document); });
      });
      observer.observe(document.body, { childList: true, subtree: true });
      markNames(document);
      return () => {
        document.removeEventListener("click", onClick, true);
        observer.disconnect();
        cancelAnimationFrame(frame);
      };
    },
  });
});
