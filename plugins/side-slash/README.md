# Side Slash

Type `/side <question>` in a thread's composer and press Enter: bb's Side chat opens
in the side panel with the question sent there, instead of to the thread. `/side`
alone opens an empty side chat with the caret in it.

bb has no plugin slash commands yet (get-bb/bb#4807 asks for exactly this) and does
not let one plugin open another plugin's tab, so this drives bb's own UI: it opens
the side panel if needed, its New tab menu, and the "Start side chat" row, then
types into the side chat's composer. If any step fails, the `/side` draft goes back
into the composer. Expect it to need repairs when bb changes that markup; retire it
when bb ships #4807.
