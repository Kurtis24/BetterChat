import ReactDOM from 'react-dom/client';
import { defineContentScript } from 'wxt/utils/define-content-script';
import { createShadowRootUi } from 'wxt/utils/content-script-ui/shadow-root';
import { CompactContinueButton } from '@/components/CompactContinueButton';
import { resumePendingSeed } from '@/lib/compact-and-continue';
import { TRIGGER_COMPACT_AND_CONTINUE } from '@/lib/messages';
import './chatgpt-overlay-ui.css';

export default defineContentScript({
  matches: ['*://chatgpt.com/*', '*://chat.openai.com/*'],
  cssInjectionMode: 'ui',
  async main(ctx) {
    void resumePendingSeed();

    // A soft (in-app) navigation doesn't reload the page, so this content
    // script's main() only runs once per real page load - without this, a
    // successful soft-navigate to a new chat would never pick up the pending
    // seed at all. A hard reload re-runs main() and hits the call above
    // instead, so both navigation outcomes end up covered.
    ctx.addEventListener(window, 'wxt:locationchange', () => {
      void resumePendingSeed();
    });

    browser.runtime.onMessage.addListener((message) => {
      if ((message as { type?: string })?.type === TRIGGER_COMPACT_AND_CONTINUE) {
        window.dispatchEvent(new CustomEvent(TRIGGER_COMPACT_AND_CONTINUE));
      }
    });

    const ui = await createShadowRootUi(ctx, {
      name: 'betterchat-overlay',
      position: 'overlay',
      alignment: 'bottom-right',
      zIndex: 2147483647,
      anchor: 'body',
      onMount: (container) => {
        const root = ReactDOM.createRoot(container);
        root.render(<CompactContinueButton />);
        return root;
      },
      onRemove: (root) => {
        root?.unmount();
      },
    });

    ui.mount();
  },
});
