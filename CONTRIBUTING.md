# Contributing

Issues and pull requests are welcome: bugs, ideas, new widget kinds, fixes after a BB update.

## Issues

Open one at https://github.com/brzvsk/bb-plugins/issues. Name the plugin and its version, your BB version, and what you did, saw and expected. A screenshot helps for anything visual.

## Pull requests

1. Each plugin is independent: work inside `plugins/<name>`, with its own `package.json` and lockfile.
2. Run its checks before you open the PR:

   ```sh
   cd plugins/<name>
   npm ci
   npm run typecheck
   npm test
   bb plugin build .
   ```

3. Try it in BB from your checkout: `bb plugin install . --yes`.
4. Keep the change focused, and say in the PR what you checked by hand.
5. Update the plugin's README (and `PLUGIN_OVERVIEW.md` when what users get changes). Don't bump versions or add tags; releases are cut from `main`.

New plugins are welcome too: open an issue first so we can agree where it fits.
