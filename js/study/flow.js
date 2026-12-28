// Only the guide and suggested highlights use these filters. The original text remains
// available to search, copy, ink and links, including text inside figures.
const number = String.raw`[+−–—-]?\s*(?:\d+(?:[.,]\d+)?|[.]\d+)(?:[/⁄]\d+)?(?:[%°℃]|mm|cm|kg|km|m|s|米|度)?`;
const tick = new RegExp('^'+number+'$','iu');
const axis = /^[\dA-Za-z\s,，、.…·|→←−–—-]+$/u;
const numeric = /[0-9]/;
const relation = /[=≠<>≤≥≈∝∈∉×÷∑√∫^²³]/u;

function label(t,l) {
  const source = t.str.slice(l.a,l.b).trim();
  const raw = source.normalize('NFKC');
  const s = raw.replace(/\s/g,'');
  if (l.down || !s) return false;
  // Equations and prose containing digits are part of the text.
  if (relation.test(raw) || /[⁰¹²³⁴⁵⁶⁷⁸⁹]/u.test(source)) return false;
  if (tick.test(raw) || /^[（(]?[A-Za-zΑ-Ωα-ω][′'₀-₉0-9]*[)）]?$/.test(s)) return true;
  if (/^(?:[（(]\d+[)）]|[零〇一二三四五六七八九十百]+|[.·…─—–−|→←↑↓]+)$/.test(s)) return true;
  if (/^(?:图|表|fig(?:ure)?\.?)\d+(?:[-–.]\d+)*$/iu.test(s)) return true;
  if (numeric.test(s) && axis.test(raw)) {
    const numbers = raw.match(/\d+(?:[.,]\d+)?/g) || [];
    // Adjacent signed ticks have a gap before each sign. Keep subtraction.
    if (numbers.length>=3 && !/[a-z]{3}/i.test(s) && !/\d[−–-]|\s[−–-]\s/u.test(raw)) return true;
  }
  if (l.inPicture && s.length<=16 && !/[。!?！？；;]/.test(raw)) return true;
  if (/^[A-Za-z](?:\s+[A-Za-z]){2,}$/.test(raw) && raw===raw.toUpperCase()) return true;
  return false;
}

// A page number alone shouldn't trigger a walk through all drawing commands.
export function needsPictureBounds(t) {
  return t.lines.some(l=>!l.turned && l.b-l.a<=20 && numeric.test(t.str.slice(l.a,l.b)) && !label(t,l));
}

export function readingText(t, skip=true) {
  if (!t || !skip) return t;
  const lines = t.lines.filter(l=>!l.turned && !label(t,l));
  return {...t,lines};
}

// Convert image rectangles in PDF graphics state to the same padded page
// coordinates as the text. A full-page scan may carry a useful OCR layer.
export function pictureBounds(ops,OPS,transform,vp,sx,sy,ox,oy) {
  const bounds = [], stack = [];
  let m=vp.transform;
  for (let i=0;i<ops.fnArray.length;i++) {
    const op=ops.fnArray[i],args=ops.argsArray[i];
    if (op===OPS.save) stack.push(m);
    else if (op===OPS.restore || op===OPS.paintFormXObjectEnd) m=stack.pop() || m;
    else if (op===OPS.transform) m=transform(m,args);
    else if (op===OPS.paintFormXObjectBegin) {
      stack.push(m);
      if (args?.[0]) m=transform(m,args[0]);
    } else if (op===OPS.paintImageXObject || op===OPS.paintInlineImageXObject) {
      const [a,b,c,d,x,y]=m;
      const fraction=Math.abs(a*d-b*c)/(vp.width*vp.height);
      if (fraction<.001 || fraction>.58) continue;
      bounds.push({
        x0:ox+(x+Math.min(0,a)+Math.min(0,c))*sx,
        x1:ox+(x+Math.max(0,a)+Math.max(0,c))*sx,
        y0:oy+(y+Math.min(0,b)+Math.min(0,d))*sy,
        y1:oy+(y+Math.max(0,b)+Math.max(0,d))*sy
      });
    }
  }
  return bounds;
}
