import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'BetterChat',
    description: 'Compact your chatgpt.com conversation into a fresh one, one click at a time.',
    permissions: ['tabs'],
    action: {},
  },
});
