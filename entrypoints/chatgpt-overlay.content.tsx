import ReactDOM from 'react-dom/client';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { browser } from 'wxt/browser';
import { StudyCard } from '@/components/StudyCard';
import { resumePendingTurn, startWorkerTurn } from '@/lib/compact-and-continue';
import { RUN_TURN, WORKER_PARAM, type BetterChatMessage } from '@/lib/messages';
import { showTransitionOverlay } from '@/lib/transition-overlay';
import './chatgpt-overlay-ui.css';

function waitForBody(): Promise<void> {
  if (document.body) return Promise.resolve();
  return new Promise((resolve) => {
    const observer = new MutationObserver(() => {
      if (document.body) {
        observer.disconnect();
        resolve();
      }
    });
    observer.observe(document.documentElement, { childList: true });
  });
}

export default defineContentScript({
  matches: ['*://chatgpt.com/*', '*://chat.openai.com/*'],
  cssInjectionMode: 'ui',
  // Runs before ChatGPT's own page has a chance to paint anything, so the
  // visible-tab branch below can cover it before the first frame rather than
  // racing it.
  runAt: 'document_start',
  async main(ctx) {
    if (new URLSearchParams(window.location.search).has(WORKER_PARAM)) {
      // Worker tab: never mounts UI, just drives the real page invisibly.
      // Every navigation it makes is a real hard reload, so this runs fresh
      // each time - resumePendingTurn() picks back up right where the last
      // reload left off.
      void resumePendingTurn();
      browser.runtime.onMessage.addListener((message: BetterChatMessage) => {
        if (message.type === RUN_TURN) startWorkerTurn(message);
      });
      return;
    }

    // Visible tab: the real ChatGPT UI must never be seen, even for a
    // frame - cover it synchronously first, then mount our own card once
    // the page is ready enough to hold it. StudyCard removes the cover
    // itself once it has real content to show.
    showTransitionOverlay();
    await waitForBody();

    const ui = await createShadowRootUi(ctx, {
      name: 'betterchat-overlay',
      position: 'modal',
      zIndex: 2147483647,
      anchor: 'body',
      // WXT's "modal" position gives the *inner* shadow html fixed/inset:0,
      // but leaves the outer host element (the real light-DOM node sitting
      // on the actual page) at width:0;height:0, which is invisible to
      // hit-testing outside its own 0x0 box even though the fixed
      // descendant still paints fullscreen - clicks anywhere but that one
      // point fall through to the real page underneath. Setting this via a
      // plain inline style after mount doesn't work: WXT's own shadow-root
      // reset stylesheet sets `:host{all:initial !important}`, and only a
      // later, equally-`!important` :host rule in the same stylesheet can
      // out-cascade it - a bare .style.foo assignment from JS can't.
      // z-index is reset the same way - `all: initial` zeroes it back to
      // `auto` too, so without an !important override here the real page's
      // own stacking contexts can end up on top despite the huge zIndex
      // option above.
      css: ':host { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; z-index: 2147483647 !important; }',
      onMount: (container) => {
        const root = ReactDOM.createRoot(container);
        root.render(<StudyCard />);
        return root;
      },
      onRemove: (root) => {
        root?.unmount();
      },
    });

    ui.mount();
  },
});
