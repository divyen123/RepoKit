// Lazy-loaded offline cl100k_base tokenizer (js-tiktoken/lite).
// Development and Node use the package directly. The production build loads its local JSON on demand.

let encoderInstance = null;
let loadPromise = null;

export function isExactTokenizerLoaded() {
  return encoderInstance !== null;
}

export async function loadExactTokenizer() {
  if (encoderInstance) return encoderInstance;
  if (!loadPromise) {
    loadPromise = Promise.all([
      import('js-tiktoken/lite'),
      import('js-tiktoken/ranks/cl100k_base'),
    ])
      .then(async ([{ Tiktoken }, { default: source }]) => {
        const ranks = typeof source === 'function' ? await source() : source;
        encoderInstance = new Tiktoken(ranks);
        return encoderInstance;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}

export function countExactTokens(text) {
  if (!encoderInstance || !text || typeof text !== 'string') return 0;
  try {
    // Allow special tokens as literal text so source code containing <|endoftext|> never throws
    return encoderInstance.encode(text, 'all').length;
  } catch {
    return Math.ceil(text.length / 4);
  }
}
