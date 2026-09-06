<div align="center">

<img src="public/icon/128.png" width="96" alt="BetterChat icon" />

# BetterChat

**One study document you keep editing with AI — instead of an endless chat thread.**

A browser extension that replaces the chatgpt.com interface with a single, always-current study card. Every question you ask starts a brand-new ChatGPT conversation behind the scenes, carrying forward only the previous answer.

[![Status](https://img.shields.io/badge/status-experimental-orange)](#known-limitations)
[![Chrome](https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white)](#install)
[![Firefox](https://img.shields.io/badge/Firefox-supported-FF7139?logo=firefoxbrowser&logoColor=white)](#install)
[![Built with WXT](https://img.shields.io/badge/built%20with-WXT-67D4A3)](https://wxt.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev)

[Why](#why-betterchat) · [How it works](#how-it-works) · [Install](#install) · [Usage](#usage) · [Architecture](#architecture) · [Development](#development) · [Limitations](#known-limitations)

</div>

---

## Why BetterChat

A long ChatGPT thread works against you. The model re-reads a growing pile of history on every turn, earlier tangents keep influencing later answers, and the thing you actually wanted — the current best answer — is buried somewhere in the scroll.

BetterChat treats that differently. Instead of a transcript, you get **one card that keeps improving**:

- Each question runs in a **fresh chat**, seeded with just the previous answer as context.
- The context window stays small and deliberate — no accumulated drift.
- The card is the artifact. You read the latest answer, not the archaeology.

It is **not** an API client. There is no API key and no separate model access: BetterChat drives the real chatgpt.com UI in a hidden background tab using the session you're already logged into.

> [!NOTE]
> The tradeoff is intentional: only the **last** answer carries forward. A question that depends on something said five turns ago won't have it. That constraint is the feature — if it doesn't match how you work, this extension isn't for you.

<!-- TODO: drop a demo GIF or screenshot here, e.g.
![BetterChat study card](docs/demo.gif)
-->

## How it works

Two tabs, two roles. The tab you look at never runs ChatGPT's own interface; the tab that does the work is never shown.

```mermaid
sequenceDiagram
    participant U as You
    participant C as Study card<br/>(visible tab)
    participant B as Background<br/>(service worker)
    participant W as Worker tab<br/>(hidden chatgpt.com)

    U->>C: Type a question
    C->>B: REQUEST_TURN
    Note over B: seed = previous answer + question
    B->>W: RUN_TURN (creates the tab if needed)
    Note over W: stash turn in sessionStorage,<br/>hard-navigate to a new chat
    W->>W: fill composer → send → wait for stream to finish
    W->>W: rebuild the answer as markdown from the DOM
    W->>B: TURN_RESULT
    B->>C: SESSION_STATE_UPDATED
    C->>U: Card re-renders with the new answer
```

A turn in detail:

1. **Seed.** The background script builds the prompt as `Previous Response: <last answer>` followed by your new question — the entire carried-forward context.
2. **Fresh chat.** The hidden worker tab stashes the pending turn in `sessionStorage` and performs a real navigation to `/` (or `/g/g-p-<id>` when you're inside a ChatGPT Project). The reload wipes its JS context; the content script resumes from the stash on the next load.
3. **Drive the page.** Wait for the composer, insert the seed via `execCommand('insertText')` so React's own input handlers actually fire, then poll-click Send until it's enabled.
4. **Detect completion.** Generation is considered finished only when the stop button is gone *and* the message DOM has been quiet for 700 ms — either signal alone produces false "done" reads mid-stream.
5. **Extract.** The answer is reconstructed by walking the rendered DOM back into markdown, so headings, code fences, lists, and LaTeX survive. KaTeX equations are recovered from their hidden `annotation[encoding="application/x-tex"]` node instead of the rendered glyph soup.
6. **Render.** The card renders that markdown (math included) back to HTML for display.

## Install

No published store listing yet — install from source.

**Requirements:** Node.js 20+ and npm, plus a browser you're already logged into chatgpt.com with.

```bash
git clone https://github.com/Kurtis24/BetterChat.git
cd BetterChat
npm install
```

### Run in development

```bash
npm run dev           # Chrome, with hot reload
npm run dev:firefox   # Firefox
```

WXT opens a browser window with the extension already loaded. Navigate to `chatgpt.com` and the card takes over.

### Build and load manually

```bash
npm run build         # → .output/chrome-mv3
npm run build:firefox # → .output/firefox-mv2
```

Then in Chrome: `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select `.output/chrome-mv3`.

To produce a distributable archive: `npm run zip` (or `npm run zip:firefox`).

## Usage

| Action | How |
| --- | --- |
| Start | Open `chatgpt.com` in a tab where you're signed in |
| Ask | Type in the composer, press <kbd>Enter</kbd> |
| Newline | <kbd>Shift</kbd> + <kbd>Enter</kbd> |
| Recover from a failed turn | Press **Retry** on the error message |
| Jump back to the card | Click the BetterChat toolbar icon |

The first question opens the hidden worker tab in the background; leave it alone. Closing your last visible `chatgpt.com` tab tears the worker down and clears the session — the card starts empty next time.

While a turn is in flight the composer is disabled and the card reports the live phase: *Starting a fresh chat… → Getting ready… → Sending… → Thinking…*

## Architecture

```
entrypoints/
  chatgpt-overlay.content.tsx   Content script at document_start. Picks its role from the
                                bc_worker query param: visible tab mounts the card in a
                                shadow root, worker tab mounts nothing and drives the page.
  background.ts                 Service worker. Single source of truth for session state,
                                worker-tab lifecycle, message routing, renderer injection.
  markdown-renderer.ts          Unlisted script, injected on demand. Markdown + KaTeX → HTML.
  chatgpt-overlay-ui.css        Card styling (shadow-DOM scoped).

lib/
  messages.ts                   Typed message protocol between the three contexts.
  session-state.ts              Session-scoped state: turns, phase, error, worker tab id.
  compact-and-continue.ts       The worker-tab turn driver, resumable across navigation.
  chatgpt-dom.ts                Every chatgpt.com selector and DOM interaction, plus the
                                DOM → markdown extractor. The blast radius for UI changes.
  transition-overlay.ts         Solid cover that hides page reloads and ChatGPT's own UI.

components/
  StudyCard.tsx                 The card: turn list, composer, status, retry.
  AnswerMarkdown.tsx            Asks background to render markdown, injects the result.
```

**Design decisions worth knowing before you change things:**

- **Background owns all state.** Content scripts can't reach `chrome.storage.session` without an explicit access-level call, so background holds the truth and pushes `SESSION_STATE_UPDATED` messages instead of having each tab read storage.
- **Role assignment is a query param, not a hash.** A hash-only URL change is always a same-document navigation, which would never re-run the `document_start` content script — and a real reload per turn is exactly what the worker tab needs.
- **Stale turns are dropped by `cardId`.** Every turn gets a fresh id; results arriving for an abandoned turn are discarded rather than appended.
- **The markdown renderer is hand-rolled and injected separately.** `react-markdown` + `remark-math` + `rehype-katex` + `katex` bundled into an always-loaded `document_start` content script hung Chrome outright, and even standalone it exceeded what `chrome.scripting.executeScript`'s `files` loader will accept. The renderer covers exactly the markdown subset `domToMarkdown` emits — nothing more.
- **The build strips invisible formatting characters.** A transitive dependency of the math stack embeds raw bidi/zero-width code points as literal regex bounds. Chrome's Trojan-Source defense refuses the whole file and misreports it as an encoding error, so a small Vite plugin in [`wxt.config.ts`](wxt.config.ts) re-escapes them to `\uXXXX` form.

The comments in this codebase document *why* a thing is the way it is, usually because the obvious alternative was tried and broke. Read them before simplifying something that looks redundant.

## Known limitations

- **It automates a third-party UI.** Selectors in `lib/chatgpt-dom.ts` target the most durable hooks available (`data-testid`, ARIA labels) with fallbacks, but an OpenAI redesign will break BetterChat. That file is the single place to fix it.
- **Only the previous answer is context.** By design — see [Why](#why-betterchat).
- **ChatGPT's own features are hidden.** The overlay covers the real interface completely: no model picker, attachments, voice, history, or search.
- **Session-scoped memory.** Turns live in `chrome.storage.session` and are cleared when the last `chatgpt.com` tab closes. Nothing is persisted to disk or sent anywhere.
- **Markdown coverage is partial.** Tables, numbered-list numbering, and nested lists aren't rendered by the lightweight renderer.
- **Terms of service are your call.** BetterChat drives chatgpt.com with your own logged-in session. Review OpenAI's terms and decide whether that's acceptable for your use.
- **Unaffiliated.** This project is not affiliated with, endorsed by, or connected to OpenAI.

## Development

```bash
npm run dev        # dev browser + hot reload
npm run compile    # typecheck only (tsc --noEmit)
npm run build      # production build
npm run zip        # distributable archive
```

Built on [WXT](https://wxt.dev) (Vite-based extension framework) with React 19 and TypeScript. `npm install` runs `wxt prepare`, which generates the `.wxt/` type scaffolding — if imports from `wxt/*` look unresolved, run it again.

Path alias: `@/` maps to the project root, so `@/lib/messages` and `@/components/StudyCard` resolve as written.

## Contributing

Issues and pull requests are welcome.

1. Fork and branch off `main`.
2. Make your change, keeping the existing convention: comments explain *why*, not *what*.
3. Run `npm run compile` — it must pass clean.
4. Verify manually against a live `chatgpt.com` session; there's no automated test suite yet.
5. Open a PR describing what you changed and how you tested it.

Fixing a selector after a ChatGPT redesign is the most useful contribution you can make — please include the date and what the markup changed to.

## Roadmap

- [ ] Persist sessions across browser restarts, with multiple named cards
- [ ] Edit the card directly, so it becomes a true working document
- [ ] Choose how much context carries forward (last answer / summary / pinned notes)
- [ ] Export a card to markdown
- [ ] Automated tests against recorded chatgpt.com DOM fixtures

## License

No license has been declared for this repository yet, which means default copyright applies and no reuse rights are granted. If you intend this to be open source, add a `LICENSE` file — MIT is the conventional choice for a project like this.
