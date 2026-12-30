# Folio · Reading tools

[Open the reader](https://rayeeeai.github.io/folio/) · [Original Folio](https://github.com/proclus381/folio) · [Upstream demo](https://proclus381.github.io/folio/)

This fork adds optional reading aids to [proclus381’s Folio](https://github.com/proclus381/folio/tree/a158af032972846b8e803809348fd7e8ce88d636). It keeps the original 3D bookshelf, page turns, lighting and pen tools. The new controls live in **Reading tools** in the top bar of an open book.

## Interface language

Folio starts in **Simplified Chinese**. Open the gear icon and select **设置 → 界面语言 → English** to switch to English. Choose **Settings → Language → 简体中文** to switch back. The controls update in place and the choice is saved in this browser. If browser storage is disabled, the choice lasts for the current session.

The interface language does not change a book’s text, title, annotations, saved reading position or narration language. Both sets of interface messages are available offline.

## First session

1. Add a PDF, EPUB, Markdown or plain text file. Select the book and press **Enter** to open it.
2. Press **F**, then tap a line to place the reading guide. Use **↑** and **↓** to step through the page. Press **Space** to start or pause automatic advance.
3. Press **I** while reading or use the first switch in **Reading tools → Info Highlight**. Expand **Words, numbers and custom terms** to choose what stands out. On the shelf, go to **Settings → Reading tools**.
4. Press **V** to start or stop reading aloud. Tap the current line to repeat it or another line to continue from there.
5. Press **N** to leave a note or **D** to put a second book beside the first. **Esc** dismisses the current tool or closes the book.

## What changed

| Feature | How it works |
| --- | --- |
| Focus reading | Follow one, three or five lines, a sentence or a paragraph. Fixed gaze brings successive lines to the same spot. Adjust mask color, opacity and pace. At 100% mask opacity the surrounding print disappears. For a lighter effect choose **Paragraph** and **Fade surrounding text** to keep the surrounding paper visible. |
| Low stimulation | Turn on reduced motion, steady illumination, matte paper and reduced show-through together or individually. Reduced motion defaults to the system preference. |
| Info Highlight | **Marker** uses amber for keywords, blue for figures and pink for custom terms. **Contrast** keeps key words dark and softens other words. **Word starts** adds weight to the first part of English words and keeps short Chinese words together. These effects leave the document and pen marks intact. |
| Read aloud | Follow the current guide or start in sentence mode. Use **Voice and speed** to pick a local voice and adjust playback from 60% to 180%. A compatible voice can highlight the current word. Other voices follow the selected line, sentence or paragraph. An optional [private NeuTTS Mini 1 bridge](scripts/neutts/README.md) adds playback-synchronized word highlighting to the page and Fixed gaze. |
| Sticky notes | Start from a text selection, the current focus line or a page. Choose a color and press the check mark, press **Esc** or click outside to pin it. Drag the paper to move it, even across the gutter. Click to edit and press **−** to fold it into a tab. Closing an empty note discards it. |
| Bookmark position | Press **B** to mark the spread. Drag the red bookmark along the top of either available leaf, or use **Reading tools → Bookmark position** to choose a side and adjust the distance from the spine. Each spread remembers its own position. |
| Covers and spines | Folio uses a nonblank PDF first page or an embedded EPUB cover. It also looks for cover documents and single illustrations on EPUB title pages. The spine picks up the dominant color across the cover. Books without usable artwork get a generated binding. A PDF first page that looks like body text remains readable inside. |
| Cover blending | On light, text-led covers, the binding shows through the background. Letters and line art use contrasting inks. Photographs and illustrations soften into the binding at the edges. To restore a book’s original colors, open **About this book → The book itself → File cover** and turn off **Blend with binding**. The source file and stored cover stay unchanged. |
| Reading progress | The progress indicator shows a percentage and an estimate for the chapter or book. Reading tools shows active time today, over the last seven days and in this book. Estimates start at 75 seconds per page and adapt to recent page turns. |
| Resume and room memory | Reopen a book to return to its saved place. A guided line or selection leaves a precise marker when the text layer is available. Each book can remember its lighting and wall theme. A timed candle keeps its own timer. |
| Two books | Choose a reference and drag the divider. Use independent page controls or press **Link** to synchronize turns relative to the two current pages. Narrow windows stack the books. The reference remembers its own page. |
| Link preview | Hover or focus a link to inspect its destination. Clicking an external link opens a sandboxed web panel beside the book. Closing it restores the previous reference. Internal PDF links jump within the book. |

### Text and links

The guide and highlights share character coordinates from the document’s text layer. A manual ruler is available on image-only pages. There is no OCR or PDF reflow. Columns, headers, unusual fonts and the document’s reading order can affect text selection and sentence boundaries.

**Reading tools → Focus → Skip headers, footers and notes** defaults to on. For typeset books, the guide, narrator and highlights use the saved layout to separate running heads, page numbers and footnotes from body text. The guide follows the printed order on a single column. Imported PDFs use position, size and spacing clues. Turn the filter off to read the notes. Search and copy still use the original text.

For an EPUB already on the shelf, open **Type (Aa) → Refresh EPUB layout** once to fit inline glyph images to the surrounding type. This can change pagination. Review the prompt about handwriting before proceeding. New imports apply the fix automatically. Filtering running heads does not require a layout refresh.

**Reading tools → Focus → Skip diagram labels** is on by default. It skips likely axis ticks, isolated numbers and short labels inside illustrations. The filter uses text patterns and available image bounds. It can miss labels or skip a standalone numeric answer, so turn it off for tables and exercises where every value matters. Explicit terms can still match diagram labels.

The highlighting controls take inspiration from [Info Highlight](https://info-lens.app/info-highlight). This implementation runs locally using word segmentation, length, repetition, numbers and your own terms. It uses no language model and sends no passages to an analysis service. For exact matches, enter up to 32 comma-separated terms.

Word starts uses the browser’s word segmenter. Chinese two-character content words stay whole and longer terms get an emphasized beginning. Isolated Han characters are left alone. Word boundaries can vary with browser and language.

The optional listening controls draw on [ReadLens’s reading guide](https://readlens.live/zh/guides/adhd-reading.html). By default Folio uses only voices that the browser [reports as local](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService). Install a system voice for the target language to use local playback or fallback. Opening Reading tools or hiding the tab stops speech. Images without a text layer cannot be spoken.

**Reading tools → Voice and speed → NeuTTS Mini 1** connects to your own optional service through an SSH tunnel. Read the [isolation and cost checks](scripts/neutts/README.md) before enabling it. Enter a dedicated Folio key to enable it for the current book. The connection check sends no book text. During playback the reader sends short parts of the current reading unit, with at most one part queued ahead. Mandarin and English playback follows the audio clock. Chinese characters are grouped into words when the browser supports segmentation. A connection, quota or playback error disconnects the service and retries the current part with a local voice. Closing the book clears the session key. There is no hosted voice service or subscription included.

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

- [Language preferences](js/i18n.js) and [Simplified Chinese translations](js/zh-CN.js) localize interface strings. Pass UI labels to `tr` and render user content separately.
- [Reading tools](js/study/desk.js) coordinates controls, time, saved places and lighting.
- [Guide](js/study/guide.js) and [text units](js/study/units.js) handle navigation and masks.
- [Page layer](js/study/layer.js) and [signals](js/study/signals.js) locate links and highlights.
- [Reading order](js/study/flow.js) and [narration](js/study/speech.js) keep print, guides and speech aligned.
- [Notes](js/study/notes.js) and [comparison](js/study/compare.js) manage paper tabs and the reference panel.

## Attribution

The original reader, visual assets and rendering work are by [proclus381](https://github.com/proclus381/folio). This fork retains the upstream notices and bundled third-party licenses. The referenced upstream snapshot does not include a project-wide license. No additional license for upstream material is granted here.
