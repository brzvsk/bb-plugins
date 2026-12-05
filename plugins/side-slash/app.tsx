import { definePluginApp } from "@get-bb/plugin-sdk/app";
import { openSideChat, replaceText, sideCommand, THREAD_COMPOSER } from "./side";

export default definePluginApp(app => {
  app.contentScripts.register({
    id: "side-slash",
    mount() {
      let busy = false;
      // Capture, ahead of bb's composer: Enter on a `/side …` draft never reaches the thread.
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Enter" || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.isComposing) return;
        const editor = event.target instanceof Element ? event.target.closest<HTMLElement>(THREAD_COMPOSER) : null;
        if (!editor) return;
        const text = sideCommand(editor.innerText);
        if (text === null) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (busy) return;
        busy = true;
        replaceText(document, editor, "");
        const submit = (window as unknown as { __sideSlashNoSubmit?: boolean }).__sideSlashNoSubmit !== true;
        void openSideChat(document, text, { submit })
          .then(ok => {
            // Nothing opened: give the draft back rather than lose it.
            if (!ok) replaceText(document, editor, `/side ${text}`.trimEnd());
          })
          .finally(() => { busy = false; });
      };
      document.addEventListener("keydown", onKeyDown, true);
      return () => document.removeEventListener("keydown", onKeyDown, true);
    },
  });
});
