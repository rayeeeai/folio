// Offline, deterministic reading cues. Offsets refer to the PDF's UTF-16 text.
const stop = new Set(('their these those where would should could about because there which every after through being before while other again first little between without above shall having under just into still from have were they also that with this when more some than then what only very been them will your 这个 那个 他们 我们 自己 一下 一个 已经 可以 但是 因为 所以 时候 没有 这种 这些 那些 以及 这样 什么 一直 还有 可能 如果 进行 其中').split(' '));
let tokenizer;
export function signals(str, prefs, terms='') {
  const result = [];
  // Custom terms take precedence, even when they include a number.
  const add = (a,b,kind) => {
    if (result.length<300 && !result.some(x=>x.a<b && x.b>a)) result.push({a,b,kind});
  };
  for (const term of new Set(terms.split(/[,，、;\n]/).map(t=>t.trim()).filter(Boolean).slice(0,32))) {
    const re = new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'giu');
    for (const m of str.matchAll(re)) add(m.index,m.index+m[0].length,'custom');
  }
  if (prefs.figures) {
    for (const m of str.matchAll(/(?:[¥$€£])?\d+(?:[.,:/-]\d+)*(?:[%％年月日倍万亿]|km|kg|cm|mm|ms|°C)?/gu)) add(m.index,m.index+m[0].length,'figure');
  }
  if (prefs.keywords && typeof Intl.Segmenter === "function") {
    const freq = new Map(), candidates = [];
    tokenizer ||= new Intl.Segmenter('zh',{granularity:'word'});
    for (const {segment,index,isWordLike} of tokenizer.segment(str)) {
      const word = segment.toLowerCase();
      if (!isWordLike || stop.has(word) || /\d/.test(word)) continue;
      const cjk = /\p{Script=Han}/u.test(word);
      const acronym = /^[A-Z]{2,}$/.test(segment);
      if (!acronym && word.length < (cjk?2:4)) continue;
      freq.set(word,1+(freq.get(word)||0));
      candidates.push({word,index,weight:(acronym?5:0)+Math.min(9,word.length*(cjk?2:1))});
    }
    // Reward recurring terms and longer words. Limit density in each passage.
    for (const c of candidates) c.weight += Math.min(3,freq.get(c.word)-1);
    const budget = Math.ceil(candidates.length * (prefs.dense ? .42 : .2));
    let count = 0;
    for (const c of candidates.sort((a,b)=>b.weight-a.weight)) {
      if (count >= budget) break;
      if (result.some(x=>x.b>c.index-2 && x.a<c.index+c.word.length+2)) continue;
      add(c.index,c.index+c.word.length,'keyword');
      count++;
    }
  }
  return result.sort((a,b)=>a.a-b.a);
}

export function webUrl(raw) {
  try {
    const url = new URL(raw);
    if (['http:','https:'].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch { /* malformed or relative URL */ }
  return null;
}

export function visibleUrls(str) {
  const out = [];
  for (const m of str.matchAll(/https?:\/\/[^\s<>"“”‘’。！？、，；（）]+/giu)) {
    const raw = m[0].replace(/[.,;:!?'）\]}]+$/u,'').replace(/\)$/,v=>m[0].includes('(')?v:'');
    const url = webUrl(raw);
    if (url) out.push({a:m.index,b:m.index+raw.length,url});
  }
  return out;
}

export function linkRect(rect,vp,place) {
  const [a,b,c,d] = vp.convertToViewportRectangle(rect);
  const width = Math.max(vp.width,vp.height*place), height = width/place;
  const ox = (width-vp.width)/2, oy = (height-vp.height)/2;
  return {x0:(Math.min(a,c)+ox)/width,x1:(Math.max(a,c)+ox)/width,
    y0:(Math.min(b,d)+oy)/height,y1:(Math.max(b,d)+oy)/height};
}
