# One-Stroke Path

A calm ink-on-paper grid puzzle for iPhone, iPad, Android phones and tablets, and desktop browsers.

**Live site:** https://peterkuo.github.io/one-stroke/

**Public directory:** https://peterkuo.github.io/webApps/

## Features

- **Single continuous stroke**: Start from the ringed dot and pass through every open tile (4×4 to 6×6) without lifting or repeating.
- **Seamless backtracking**: Slide straight back along your line to undo as many steps as you like — no need to tap reset.
- **Gentle feedback**: Subtle tile compression and optional pentatonic chimes synthesized locally with the Web Audio API (zero silent keepalive audio).
- **Daily 3 + Streak**: Deterministic date-seeded 4×4, 5×5, and 6×6 puzzles with local streak tracking and an offline share card (text + PNG).
- **Endless mode**: Procedural Hamiltonian-path generation (backbite Markov chain with endpoint trimming) guarantees every grid is solvable and shareable by URL seed (`#mode=endless&size=5&seed=CODE`).
- **Smart hints**: Follows the canonical path or searches from your current state, showing the exact backtrack spot if stuck in a dead end.
- **18 languages & RTL support**: Follows your browser’s primary language with English fallback, including Arabic RTL.

## Updates and offline use

Browser tabs check for a new release each time you open or reload the page. An installed app keeps a separate copy. Use **? → Check for updates and install** in the installed app to upgrade it.

With the page focused, press **Ctrl+S**, **⌘S**, or **? → Download offline HTML** to save a fixed standalone copy that works even offline with zero network requests.

For iPhone and iPad, open Safari’s Share menu and choose **Add to Home Screen**. For Android phones and tablets, open Chrome’s menu and choose **Install** or **Add to Home screen**.

## Privacy & page views

All puzzle progress, streaks, and settings stay **only in your browser’s `localStorage`**. There are no accounts and no uploads.

On the official site only, [GoatCounter](https://www.goatcounter.com/help/privacy) counts online page visits under the fixed path `/one-stroke/`. URL parameters, hash seeds, gameplay actions, local previews, offline launches, and downloaded HTML files are never counted.

## Development

Requires Node.js 22.15+ (or 24+) and Git. Run from the project root:

```sh
node tools/icons.mjs
node tools/prepare-preview.mjs
node --test tools/verify.mjs
node tools/smoke.mjs
node tools/preview.mjs
```

After release authorization, publish from clean `main` via `../webapp-kit`:

```sh
node tools/publish-app.mjs one-stroke --publish --queue
```

## Author and license

I write under the pen name TaiOne, which sounds like Taiwan. If these little tools make your day a bit easier, I hope they’ll bring Taiwan a little closer to your heart.

[MIT License](LICENSE) · [Handoff](docs/HANDOFF.md)
