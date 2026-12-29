import chinese from './zh-CN.js';

const key = 'folio.language';

export function initialLanguage() {
  try {
    if (localStorage.getItem(key) === 'en') return 'en';
  } catch { /* Storage can be disabled. */ }
  return 'zh-CN';
}

export let language = initialLanguage();
export let zh = language === 'zh-CN';
export function tr(message) {
  return zh && Object.hasOwn(chinese, message) ? chinese[message] : message;
}

export function setLanguage(next) {
  if (next !== 'en' && next !== 'zh-CN') return;
  language = next;
  zh = next === 'zh-CN';
  try { localStorage.setItem(key, next) } catch { /* This session still works. */ }
}

// Capture the fixed controls once, before loading the library. Never walk
// the live document, where headings, notes and filenames can look like UI.
export function bindControls(root) {
  const bindings = [];
  for (const el of root.querySelectorAll('[aria-label], [title], [placeholder]')) {
    for (const attr of ['aria-label', 'title', 'placeholder']) {
      const source = el.getAttribute(attr);
      if (source && Object.hasOwn(chinese, source)) bindings.push(() => el.setAttribute(attr, tr(source)));
    }
  }
  for (const el of root.querySelectorAll('[data-message], #ap-group button span, #ap-order button span')) {
    const source = el.textContent;
    bindings.push(() => { el.textContent = tr(source) });
  }
  return () => {
    root.documentElement.lang = language;
    root.querySelector('meta[name="description"]').content = zh
      ? 'Folio 是可离线使用的个人书库，支持 PDF、EPUB 和文本阅读，提供立体书架、专注阅读、朗读与手写标注。'
      : 'A personal library for PDF, EPUB and text with a 3D bookshelf, focus guides, read aloud and handwritten notes. Works offline.';
    for (const update of bindings) update();
  };
}
