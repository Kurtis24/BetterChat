import type { SessionState } from './session-state';

// Query param name the background script appends when it opens the hidden
// worker tab. The content script checks this synchronously (before deciding
// whether to mount any UI), so role assignment never needs an async round
// trip. Deliberately a query param, not a hash fragment: navigating to a URL
// that differs only in its hash is always a same-document navigation in
// every browser (even when the hash value itself changes) - it never
// reloads the page or re-runs document_start content scripts, which is
// exactly what the worker tab needs on every turn. A query-string change
// always forces a real navigation.
export const WORKER_PARAM = 'bc_worker';

// Visible tab -> background: ask for the current session state on mount.
export const GET_SESSION_STATE = 'betterchat:get-session-state';
// Visible tab -> background: run a new turn for this question.
export const REQUEST_TURN = 'betterchat:request-turn';
// Background -> visible tab(s): the session state changed, re-render.
export const SESSION_STATE_UPDATED = 'betterchat:session-state-updated';
// Background -> worker tab: actually run this turn.
export const RUN_TURN = 'betterchat:run-turn';
// Worker tab -> background: turn finished successfully / failed.
export const TURN_RESULT = 'betterchat:turn-result';
export const TURN_ERROR = 'betterchat:turn-error';
// Visible tab -> background: render this markdown (math included) to HTML.
// Kept out of the declarative content script entirely - react-markdown,
// remark-math, rehype-katex, and katex are heavy enough that bundling them
// into the document_start content script made Chrome hang loading the whole
// extension. Background injects a separate on-demand script (see
// entrypoints/markdown-renderer.ts) into the same tab instead, only once
// there's actually something to render.
export const RENDER_MARKDOWN = 'betterchat:render-markdown';

export type TurnError = { code: string; message: string };

export type GetSessionStateMessage = { type: typeof GET_SESSION_STATE };
export type RequestTurnMessage = { type: typeof REQUEST_TURN; question: string };
export type SessionStateUpdatedMessage = { type: typeof SESSION_STATE_UPDATED; state: SessionState };
export type RunTurnMessage = { type: typeof RUN_TURN; cardId: string; seed: string };
export type TurnResultMessage = { type: typeof TURN_RESULT; cardId: string; answerMarkdown: string };
export type TurnErrorMessage = { type: typeof TURN_ERROR; cardId: string; error: TurnError };
export type RenderMarkdownMessage = { type: typeof RENDER_MARKDOWN; markdown: string };

export type BetterChatMessage =
  | GetSessionStateMessage
  | RequestTurnMessage
  | SessionStateUpdatedMessage
  | RunTurnMessage
  | TurnResultMessage
  | TurnErrorMessage
  | RenderMarkdownMessage;
