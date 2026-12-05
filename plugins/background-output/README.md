# Background Output

Click a background command in a thread's background banner ("Running background
command: …") and its output opens in the side panel as a file tab. With several
tasks, expand the banner and click a row; Stop still stops.

The output file comes from the thread's events: the `outputFile` bb records when a
task ends, or, while it runs, the path Claude Code names when it starts a background
Bash ("Output is being written to: …"). Tasks that never name a file, such as most
background agents and other providers' commands, have nothing to open and the
click does nothing.
