# youtube-focus

An MVP Chrome extension, loosely inspired by RescueTime, that keeps YouTube on-topic while you're trying to focus.

## Demo

[![Watch the walkthrough video](https://img.youtube.com/vi/H2jOO21O0lc/maxresdefault.jpg)](https://youtu.be/H2jOO21O0lc)

[https://youtu.be/H2jOO21O0lc](https://youtu.be/H2jOO21O0lc)

## What it does

- **Focus mode toggle.** Turn focus mode on or off from the extension popup.
- **Topic gate.** With focus mode on, YouTube only loads after you say what you're there for. The topic is checked by TypeSafe's **Jev** decision model: "kubernetes tutorial" passes, "super bowl halftime show" doesn't.
- **Relevance filtering.** Once a topic is accepted, videos on search results and in the watch-page sidebar that aren't related to the topic are hidden. Jev scores each video from its title and channel.
- **Filtered list.** An icon in the top right of the YouTube page lists the videos that were filtered out.
- **Off-topic videos are blocked.** Opening a `/watch` page for a video Jev judges unrelated to your topic (same question and thresholds as the tiles, P(yes) <= 0.3) replaces the page with a "Not related to your topic" page showing your topic and the video title. The video is paused while Jev decides. The block page has **Go back** and **Watch anyway** (the video then stays allowed until you change topic).
- **Hidden home feed.** The YouTube home feed is hidden while focus mode is on.
- **Fails open.** If Jev is slow (over 4 s) or unreachable, video tiles stay visible, watch pages play with a small banner saying the video wasn't checked, and the hidden-videos icon shows a warning. Only the topic gate stays blocked when Jev errors.

## How it uses Jev

Jev is TypeSafe's "System One" model for fast, structured decisions. The extension's service worker is the only component that calls it, using the API key you enter on the options page:

- one yes/no question to decide whether the topic is a valid reason to use YouTube
- batched yes/no questions (up to 20 videos per request) to decide whether each video is related to the topic

## Try it yourself

No build step; the repo folder is the extension.

1. `git clone https://github.com/nijanthanh/youtube-focus.git` (or `git pull` if you have it).
2. In Chrome open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the repo folder (the one with `manifest.json`). After pulling changes, click the reload icon on the extension's card.
3. Get a key: TypeSafe console, **API Keys**, **Create key**. Open the extension's **Details**, then **Extension options**, paste the key and click **Save and check**. You should see "Key works."
4. Click the extension icon (pin it from the puzzle-piece menu) and switch **Focus mode** on. The switch is disabled until a key is saved.
5. Open youtube.com. You are redirected to "What do you need YouTube for?".
   - Enter `super bowl halftime show`: you stay on the gate with "That doesn't look like focused work."
   - Enter `kubernetes tutorial`: you are sent to YouTube.
6. On the home page the feed is hidden and replaced by a short note with your topic.
7. Search `python` (an ambiguous query) with the kubernetes topic: unrelated results and Shorts disappear within a second or two, and ads are gone. A search for `kubernetes tutorial` keeps its results.
8. Click the target icon with the red count, top right left of your avatar: it lists the hidden videos (thumbnail, title, channel, link).
9. Open a Kubernetes video: the sidebar keeps related videos and hides the rest; the icon count updates.
10. Fail open: in the options page save a bad key (or go offline) and reload a search. Tiles stay visible and the icon shows a warning triangle. The topic gate stays blocked if Jev errors.
11. Open a clearly unrelated video (for example a halftime show) with the kubernetes topic: you land on the block page. **Watch anyway** plays it. Watch-page checks appear in the Jev activity log as "Watch page".
12. In the popup, **Change topic** re-shows the gate; switching Focus off removes all filtering.

Tests: `npm test` (unit), `npm run test:e2e` (real Chromium, mocked Jev and YouTube; needs Playwright). Live tests against the real services: `JEV_API_KEY=... node test/live/topics.mjs` and `node test/live/youtube.e2e.mjs` (or put the key in the gitignored `.secrets/jev-key`).

## Status

Early MVP, under construction. See the spec doc for the design. Run `npm test` for unit tests.
