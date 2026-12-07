import { useSdk } from "@get-bb/plugin-sdk/app";

/**
 * A sidebar footer button that swaps the sidebar between Project Home's tiles and bb's own thread
 * list. The choice is bb's `sidebar.threadListProvider`: Automatic picks Project Home while it is
 * installed, so switching back resets it rather than pinning this plugin.
 */
const KEY = "sidebar.threadListProvider";
const BUILT_IN = "thread-list/thread-list";

type Sdk = ReturnType<typeof useSdk>;
const sdkRef: { current: Sdk | null } = { current: null };

/** Mounted app-wide so the footer button, which gets no SDK of its own, can reach it. */
export function SidebarSwitchBridge() {
  sdkRef.current = useSdk();
  return null;
}

export async function toggleSidebar() {
  const prefs = sdkRef.current?.system.uiPreferences;
  if (!prefs) return;
  const current = (await prefs.list()).preferences[KEY];
  if (current?.value === BUILT_IN) await prefs.reset({ key: KEY });
  else await prefs.set({ key: KEY, value: BUILT_IN, expectedRevision: current?.revision ?? 0 });
}
