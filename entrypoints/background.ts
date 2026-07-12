import { TRIGGER_COMPACT_AND_CONTINUE } from '@/lib/messages';

const CHATGPT_URL_PATTERN = /^https:\/\/(chatgpt\.com|chat\.openai\.com)\//;

export default defineBackground(() => {
  browser.action.onClicked.addListener(async (tab) => {
    if (tab.id && tab.url && CHATGPT_URL_PATTERN.test(tab.url)) {
      try {
        await browser.tabs.sendMessage(tab.id, { type: TRIGGER_COMPACT_AND_CONTINUE });
        return;
      } catch {
        // Content script isn't present on this tab (e.g. loaded before install/update) - fall through.
      }
    }
    await browser.tabs.create({ url: 'https://chatgpt.com/' });
  });
});
