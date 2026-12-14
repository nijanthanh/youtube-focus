# youtube-focus

An MVP Chrome extension, loosely inspired by RescueTime, that keeps YouTube on-topic while you're trying to focus.

## What it does

- **Focus mode toggle.** Turn focus mode on or off from the extension popup.
- **Topic gate.** With focus mode on, YouTube only loads after you say what you're there for. The topic is checked by TypeSafe's **Jev** decision model: "kubernetes tutorial" passes, "super bowl halftime show" doesn't.
- **Relevance filtering.** Once a topic is accepted, videos on search results and in the watch-page sidebar that aren't related to the topic are hidden. Jev scores each video from its title and channel.
- **Filtered list.** An icon in the top right of the YouTube page lists the videos that were filtered out.
- **Hidden home feed.** The YouTube home feed is hidden while focus mode is on.
- **Fails closed.** Videos stay blurred while Jev is still deciding or unreachable, so nothing distracting slips through.

## How it uses Jev

Jev is TypeSafe's "System One" model for fast, structured decisions. The extension's service worker is the only component that calls it, using the API key you enter on the options page:

- one yes/no question to decide whether the topic is a valid reason to use YouTube
- batched yes/no questions (up to 20 videos per request) to decide whether each video is related to the topic

## Status

Early MVP. No code yet. The design spec lives in the project's spec doc.
