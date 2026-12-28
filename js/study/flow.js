import { STYLES, CURIOS } from '../type/styles.js';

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

const folio = /^(?:[-—–·•(（]\s*)?(?:(?:p(?:age)?\.?\s*|第\s*)?\d{1,5}(?:\s*(?:页|頁|of\s*\d+|\/\s*\d+))?|[ivxlcdm]{1,8})(?:\s*[-—–·•)）])?$/i;

// Work in the compositor's original units, even on a padded PDF page.
// The stored map also exists in books imported before reading tools.
export function markLayout(t,meta,n,spots) {
  const info=meta?.text;
  t.generatedBody=!!info && n>info.front;
  if (t.down || !t.lines.length) return;
  const style=STYLES[info?.style] || CURIOS[info?.style];
  const sy=t.sy || 1/meta?.pageH, oy=t.oy || 0;
  const head=((style?.top ?? 13)*72/25.4+7)*sy+oy;
  const hasHead=style && !['none','folio'].includes(style.head) && info.choice?.head!==false;
  const row=t.lines.filter(l=>!l.turned);
  const heights=row.map(l=>l.h).sort((a,b)=>a-b);
  const typical=heights[heights.length>>1];
  const edges=[];
  const margins=new Set(info?.margins);
  const notes=new Set();
  for (let i=0;i<spots?.length;i+=5) if (spots[i]<=-1000) notes.add(Math.floor(-spots[i]/1000));
  const sameRow=(a,b)=>Math.abs(a.base-b.base)<.33*Math.max(a.h,b.h);
  for (const l of row) {
    if (spots?.length) {
      let best=Infinity;
      for (let i=0;i<spots.length;i+=5) {
        const d=Math.abs(spots[i+4]*sy+oy-l.base);
        if (d>l.h*.68 || d>=best) continue;
        const left=spots[i+2]*t.sx+t.ox, right=spots[i+3]*t.sx+t.ox;
        if (l.x0>right+.035 || l.x1<left-.035) continue;
        l.block=spots[i];
        best=d;
      }
      if (l.block<=-1000) l.role='note';
      else if (margins.has(l.block)) l.role='margin';
      else if (info && notes.size && l.raised) {
        for (const [a,b] of l.raised) {
          if (+t.str.slice(a,b)<=notes.size && /[\p{Script=Han}。！？》）”.,;!?”]/u.test(t.str[a-1]||'')) (t.refs ||= []).push([a,b]);
        }
      }
    }
    if (l.block!=null) continue;
    const y=(l.base-oy)/(1-2*oy);
    if (y>.135 && y<.865) continue;
    const s=t.str.slice(l.a,l.b).trim().normalize('NFKC');
    if ((hasHead && Math.abs(l.base-head)<.22*l.h) || folio.test(s)) l.role='margin';
    else if (!info && l.h<=typical && s.length<=96 && (y<.1 || y>.9)) {
      const gap=row.every(o=>o===l || sameRow(o,l) || Math.abs(o.base-l.base)>typical*1.65);
      const numbered=/^\d+\s+|\s+\d+$/.test(s);
      if ((gap && (l.h<=typical*.92 || numbered || s===meta?.title)) || (numbered && l.h<typical*.92)) l.role='margin';
    }
    edges.push(l);
  }
  // Page number and running title can be separate objects in either order.
  for (const l of edges) if (l.role==='margin') {
    for (const o of edges) if (sameRow(o,l) && o.h<=typical*1.08) o.role='margin';
  }
  t.columns=style?.columns>1;
  if (t.refs) {
    let text=t.str;
    for (const [a,b] of t.refs) text=text.slice(0,a)+' '.repeat(b-a)+text.slice(b);
    t.withoutRefs=text;
  }
}

export function readingText(t, skip=true, skipMargins=true) {
  if (!t) return t;
  const lines=t.lines.filter(l=>!l.turned && !(skipMargins && l.role) && !(skip && label(t,l)));
  if (!t.down && !t.columns) {
    // Preserve column order when the text layer already groups narrow columns.
    const left=lines.filter(l=>l.x1<.53), right=lines.filter(l=>l.x0>.47);
    if (left.length<3 || right.length<3 || left.length+right.length<lines.length*.72) {
      lines.sort((a,b)=>a.base-b.base || a.x0-b.x0);
    }
  }
  const str=skipMargins && t.withoutRefs || t.str;
  return str===t.str && lines.length===t.lines.length && lines.every((l,i)=>l===t.lines[i]) ? t : {...t,lines,str};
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
