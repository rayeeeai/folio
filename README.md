# Folio · Reading tools

[Open the reader](https://rayeeeai.github.io/folio/) · [Original Folio](https://github.com/proclus381/folio) · [Upstream demo](https://proclus381.github.io/folio/)

This fork adds optional reading aids to [proclus381’s Folio](https://github.com/proclus381/folio/tree/a158af032972846b8e803809348fd7e8ce88d636). It keeps the original 3D bookshelf, page turns, lighting and pen tools. The new controls live in **Reading tools** in the top bar of an open book.

## First session

1. Add a PDF, EPUB, Markdown or plain text file. Select the book and press **Enter** to open it.
2. Press **F**, then tap a line to place the reading guide. Use **↑** and **↓** to step through the page. Press **Space** to start or pause automatic advance.
3. Press **I** while reading or use the first switch in **Reading tools → Info Highlight**. Expand **Words, numbers and custom terms** to choose what stands out. On the shelf, go to **Settings → Reading tools**.
4. Press **N** to leave a note or **D** to put a second book beside the first. **Esc** dismisses the current tool or closes the book.

## What changed

| Feature | How it works |
| --- | --- |
| Focus reading | Follow one, three or five lines, a sentence or a paragraph. Fixed gaze brings successive lines to the same spot. Adjust mask color, opacity and pace. At 100% opacity the surrounding print disappears. |
| Low stimulation | Turn on reduced motion, steady illumination, matte paper and reduced show-through together or individually. Reduced motion defaults to the system preference. |
| Info Highlight | Amber marks suggested keywords, blue marks numbers and dates, and pink marks literal terms saved for the book. Adjust keyword density or disable a category. The marks are temporary and leave the PDF and pen annotations unchanged. |
| Sticky notes | Start from a text selection, the current focus line or a page. Choose a color and press the check mark, press **Esc** or click outside to pin it. Drag the paper to move it, even across the gutter. Click to edit and press **−** to fold it into a tab. Closing an empty note discards it. |
| Bookmark position | Press **B** to mark the spread. Drag the red bookmark along the top of either available leaf, or use **Reading tools → Bookmark position** to choose a side and adjust the distance from the spine. Each spread remembers its own position. |
| Covers and spines | Folio uses a nonblank PDF first page or an embedded EPUB cover. It also looks for cover documents and single illustrations on EPUB title pages. The spine picks up the dominant color across the cover. Books without usable artwork get a generated binding. A PDF first page that looks like body text remains readable inside. |
| Reading progress | The progress indicator shows a percentage and an estimate for the chapter or book. Reading tools shows active time today, over the last seven days and in this book. Estimates start at 75 seconds per page and adapt to recent page turns. |
| Resume and room memory | Reopen a book to return to its saved place. A guided line or selection leaves a precise marker when the text layer is available. Each book can remember its lighting and wall theme. A timed candle keeps its own timer. |
| Two books | Choose a reference and drag the divider. Use independent page controls or press **Link** to synchronize turns relative to the two current pages. Narrow windows stack the books. The reference remembers its own page. |
| Link preview | Hover or focus a link to inspect its destination. Clicking an external link opens a sandboxed web panel beside the book. Closing it restores the previous reference. Internal PDF links jump within the book. |

### Text and links

The guide and highlights share character coordinates from the document’s text layer. A manual ruler is available on image-only pages. There is no OCR or PDF reflow. Columns, headers, unusual fonts and the document’s reading order can affect text selection and sentence boundaries.

**Reading tools → Focus → Skip diagram labels** is on by default. It skips likely axis ticks, isolated numbers and short labels inside illustrations. The filter uses text patterns and available image bounds. It can miss labels or skip a standalone numeric answer, so turn it off for tables and exercises where every value matters. Search, copy and explicit highlight terms still use the full text.

The highlighting controls take inspiration from [Info Highlight](https://info-lens.app/info-highlight). This implementation runs locally using word segmentation, length, repetition, numbers and your own terms. It uses no language model and sends no passages to an analysis service. For exact matches, enter up to 32 comma-separated terms.

PDF link annotations and visible HTTP(S) URLs are supported. New Markdown and EPUB imports also preserve external link labels when they can be matched to the typeset page. Wrapped URLs, repeated labels, older imports and heavily restyled text can lose a match. Hovering does not fetch the destination. Opening a link contacts the site. Some sites block embedding or need features disabled in the sandbox. Use **Open externally** for those sites.

### Performance and storage

The primary book uses the original WebGL scene. The reference uses one PDF.js render job at a time, cancels superseded work and caches up to three canvases capped at about 2.2 megapixels each. An animated page turn runs only when needed. The guide and highlights use page coordinates projected onto the resting paper.

Books, reading positions and notes live in browser storage. Different browsers and site origins have separate libraries. Use **Settings → Backup** before clearing site data or moving books. The seven-day reading history and global tool preferences are local to this browser.

## Development

Serve the repository root with a static HTTP server. A browser with WebGL 2 is required. The application needs no package installation or backend.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the development URL](http://127.0.0.1:8000/?dev) to avoid stale service worker caches. Use Node.js 22.12 or later for tests and cache regeneration.

```sh
node --test tests/*.test.mjs
node scripts/update-cache.mjs
```

Run the cache script after changing runtime files and commit the resulting `sw.js`. GitHub Pages serves the root of `main` with `.nojekyll`.

- [Reading tools](js/study/desk.js) coordinates controls, time, saved places and lighting.
- [Guide](js/study/guide.js) and [text units](js/study/units.js) handle navigation and masks.
- [Page layer](js/study/layer.js) and [signals](js/study/signals.js) locate links and highlights.
- [Notes](js/study/notes.js) and [comparison](js/study/compare.js) manage paper tabs and the reference panel.

## Attribution

The original reader, visual assets and rendering work are by [proclus381](https://github.com/proclus381/folio). This fork retains the upstream notices and bundled third-party licenses. The referenced upstream snapshot does not include a project-wide license. No additional license for upstream material is granted here.
