import { defineConfig } from 'wxt';

// Some transitive dependency of the markdown/math renderer (micromark's
// unicode-punctuation regex, as far as we've traced it) embeds raw
// zero-width/invisible-formatting characters (bidi controls, zero-width
// space, invisible separator/times/plus, etc.) as literal regex range
// boundaries. That's completely benign, legitimate use, but Chrome's
// Trojan-Source defense scans compiled extension scripts for exactly these
// characters and refuses to load the whole file if it finds even one - and
// reports that refusal as a confusing, unrelated "isn't UTF-8 encoded"
// error. Escaping any such character to its \uXXXX source form is
// behaviorally identical (still the same code point once parsed) but
// removes the raw byte Chrome's scanner is looking for. Built from explicit
// \u escapes, not literal characters, so this file doesn't itself contain
// the very characters it's trying to strip elsewhere.
const INVISIBLE_FORMATTING_RANGES = [
  [0x200b, 0x200f], // zero-width space/joiners, LRM/RLM
  [0x202a, 0x202e], // LRE/RLE/PDF/LRO/RLO
  [0x2060, 0x2064], // word joiner, function application, invisible times/plus
  [0x2066, 0x2069], // LRI/RLI/FSI/PDI
  [0xfeff, 0xfeff], // zero-width no-break space / BOM
  [0xfffd, 0xfffd], // replacement character
  [0xfdd0, 0xfdef], // noncharacters
  [0xfffe, 0xffff], // noncharacters - invalid for interchange, likely the
  // real reason chrome.scripting.executeScript's files loader has been
  // rejecting this bundle and misreporting it as an encoding problem
];
const INVISIBLE_FORMATTING_CHARS = new RegExp(
  `[${INVISIBLE_FORMATTING_RANGES.map(([lo, hi]) => `\\u${lo.toString(16)}-\\u${hi.toString(16)}`).join('')}]`,
  'g',
);

function stripInvisibleFormattingChars() {
  return {
    name: 'strip-invisible-formatting-chars',
    generateBundle(_options: unknown, bundle: Record<string, { type: string; code?: string }>) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk' && file.code && INVISIBLE_FORMATTING_CHARS.test(file.code)) {
          file.code = file.code.replace(
            INVISIBLE_FORMATTING_CHARS,
            (ch: string) => `\\u${ch.codePointAt(0)!.toString(16).padStart(4, '0')}`,
          );
        }
      }
    },
  };
}

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  vite: () => ({ plugins: [stripInvisibleFormattingChars()] }),
  manifest: {
    name: 'BetterChat',
    description: 'A single study card on chatgpt.com that keeps updating in place - every turn is a fresh chat behind the scenes.',
    permissions: ['tabs', 'storage', 'scripting'],
    host_permissions: ['*://chatgpt.com/*', '*://chat.openai.com/*'],
    action: {},
  },
});
