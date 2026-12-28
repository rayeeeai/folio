// Character ranges stay in the original PDF text layer, including newlines.
export function units(t, mode) {
  const lines = t.lines.filter(l => !l.turned && t.str.slice(l.a, l.b).trim());
  if (!lines.length) return [];
  const spans = [];
  function add(a, b) {
    while (a < b && /\s/.test(t.str[a])) a++;
    while (b > a && /\s/.test(t.str[b-1])) b--;
    if (b > a) spans.push({ a, b });
  }
  if (mode === 'sentence' || mode === 'paragraph') {
    let start = lines[0].a;
    const width = Math.max(...lines.map(l => l.x1-l.x0));
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i], next = lines[i+1];
      const end = !next || next.a<l.b || (l.block!=null && next.block!=null && l.block!==next.block) || !!t.str.slice(l.b,next.a).trim() || (l.down
        ? next.x0 > l.x1 || next.y0 > l.y0 + l.h
        : next.base < l.base || next.base - l.base > 1.4 * l.pitch ||
          next.x0 - l.x0 > l.h * .8 || Math.abs(next.h - l.h) > .24*l.h ||
          (l.x1 - l.x0 < .82 * width && /[.?!。？！]$/u.test(t.str.slice(l.a,l.b).trim())));
      if (!end) continue;
      if (mode === 'paragraph') add(start, l.b);
      else {
        const s = t.str.slice(start,l.b);
        let a = 0;
        for (const m of s.matchAll(/(?:[。！？!?；;]+|\.(?!\d)|[，,])["'”’」』）)]*/gu)) {
          const b = m.index + m[0].length;
          if (/^[,，]/.test(m[0]) && b - a < 44) continue;
          add(start + a, start + b);
          a = b;
        }
        add(start + a, l.b);
      }
      start = next?.a;
    }
  } else {
    const size = Number(mode) || 1;
    // One step advances one line, keeping adjacent lines for context.
    lines.forEach((l, i) => {
      const first = Math.max(0, Math.min(lines.length-size, i-Math.floor(size/2)));
      spans.push({ a:l.a, b:l.b, rows:lines.slice(first,first+size), from:lines[first].a, to:lines[Math.min(lines.length-1,first+size-1)].b });
    });
  }
  return spans;
}

export function delay(text, rate) {

  const words = text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\s\p{P}]+/gu);
  const pause = (text.match(/[，,、；;]/gu)?.length || 0)*130 + (/[.!?。？！]["”’」』]*\s*$/u.test(text) ? 430 : 0);
  return Math.max(850, (words?.length || 1)*60000/rate + pause);
}

export function progress(meta, page, fraction, pace) {
  const direction = meta.rtl ? -1 : 1;
  const remaining = meta.rtl ? page - 1 : meta.pages - page;
  const chapters = (meta.outline || []).map(o => (o.page - page)*direction).filter(n => n > 0);
  const pages = remaining + 1 - fraction;
  const percent = Math.min(100, Math.floor(100*(1-pages/meta.pages) + 1e-6));
  return { percent, total:Math.ceil(pages * pace / 60),
    chapter:chapters.length && Math.min(...chapters)>fraction ? Math.ceil((Math.min(...chapters)-fraction)*pace/60) : null };
}

export function dayKey(date = new Date()) {
  return [date.getFullYear(),date.getMonth()+1,date.getDate()].join('-');
}

// Re-anchor a sticky tab or a reading position to a typesetter block after changing type.
export function relocate(item, before, after, oldHeight, newHeight) {
  const raw = before.map.lines[item.page-1] || [];
  let best = Infinity, anchor = item.anchor;
  if (!anchor) for (let i=0;i<raw.length;i+=5) {
    const distance = Math.abs(raw[i+4]/oldHeight - item.y);
    if (raw[i] >= 0 && distance < best) {
      best = distance;
      anchor = [raw[i],raw[i+1]];
    }
  }
  anchor ||= before.at(item.page);
  const page = after.page(anchor);
  const rows = after.map.lines[page-1] || [];
  let y = item.y;
  for (let i=0;i<rows.length;i+=5) {
    if (rows[i] === anchor[0] && rows[i+1] <= anchor[1]) y = rows[i+4]/newHeight;
  }
  return { ...item, page, anchor, y, offset:undefined };
}
