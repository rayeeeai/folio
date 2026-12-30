// Only the user's local end of an SSH tunnel. No arbitrary endpoints or saved secrets.
const endpoint = 'http://127.0.0.1:18765/v1/';

export async function requestSpeech(path, key, data, signal) {
  const request = new AbortController();
  const abort = () => request.abort();
  if (signal.aborted) abort();
  signal.addEventListener('abort', abort, {once:true});
  const timer = setTimeout(abort, path === 'check' ? 5000 : 30000);
  try {
    const res = await fetch(endpoint + path, {
      method:'POST', cache:'no-store', credentials:'omit', redirect:'error',
      referrerPolicy:'no-referrer', signal:request.signal,
      headers:{'Content-Type':'application/json', Authorization:'Bearer ' + key},
      body:JSON.stringify(data)
    });
    if (!res.ok) throw new Error('Speech unavailable');
    if (path === 'check') {
      const info = await res.json();
      if (info.api !== 1 || !Number.isSafeInteger(info.remaining) || info.remaining < 1024)
        throw new Error('Speech disabled');
      return info.remaining;
    }
    const size = Number(res.headers.get('Content-Length'));
    if (!(size > 4 && size <= 256*1024)) throw new Error('Invalid audio length');
    return decodeClip(await res.arrayBuffer(), data.text);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort',abort);
  }
}

// Keep indices in the original guide string, including whitespace and surrogate pairs.
export function passages(text) {
  const parts = [];
  for (let a=0; a<text.length;) {
    const limit = /\p{Script=Han}/u.test(text.slice(a,a+140)) ? 64 : 140;
    let b = Math.min(a+limit,text.length);
    if (b < text.length) {
      const piece = text.slice(a,b);
      const stops = [...piece.matchAll(/[。！？；，、.!?;,]\s*/gu)];
      const last = stops.at(-1);
      const cut = last && last.index + last[0].length;
      if (cut >= limit*.35) b = a + cut;
      else if (piece.lastIndexOf(' ') > limit*.4) b = a + piece.lastIndexOf(' ')+1;
      if (/[\uD800-\uDBFF]/.test(text[b-1])) b--;
    }
    const value = text.slice(a,b).replace(/[\x00-\x1f]/g,' ');
    if (value.trim()) parts.push({offset:a,text:value});
    a=b;
  }
  return parts;
}

export function decodeClip(bytes,text) {
  const n = new DataView(bytes).getUint32(0);
  if (!n || 4+n >= bytes.byteLength) throw new Error('Invalid speech data');
  const cues = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,4,n)));
  if (!Array.isArray(cues) || !cues.length) throw new Error('Missing timings');
  const segments = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('zh',{granularity:'word'}).segment(text) : null;
  const words = [];
  for (const [a,b,start,end] of cues) {
    const prev = words.at(-1);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a<0 || b<=a || b>text.length ||
        !Number.isFinite(start) || !Number.isFinite(end) || start<0 || end<=start || end>31 ||
        (prev && start<prev.start)) throw new Error('Invalid word timing');
    // A Chinese model may emit one cue per character. Light the whole lexical word.
    const seg = segments?.containing(a);
    const group = seg?.isWordLike && b <= seg.index+seg.segment.length;
    const from = group ? seg.index : a, to = group ? seg.index+seg.segment.length : b;
    if (prev && prev.from===from && prev.to===to) prev.end = Math.max(prev.end,end);
    else words.push({from,to,start,end});
  }
  return {words, audio:new Blob([bytes.slice(4+n)],{type:'audio/mpeg'})};
}

export function playClip(clip, rate, signal, change) {
  return new Promise((resolve,reject)=>{
    if (signal.aborted) return reject(signal.reason);
    const audio = new Audio();
    const url = URL.createObjectURL(clip.audio);
    let frame, last, finished = false, i=0;
    const complete = error=>{
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort',cancel);
      clearTimeout(timeout);
      cancelAnimationFrame(frame);
      audio.onended = audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      if (error) reject(error);
      else resolve();
    };
    const cancel = ()=>complete(signal.reason || new Error('Stopped'));
    const timeout = setTimeout(()=>complete(new Error('Playback timed out')),60000);
    const tick = ()=>{
      if (finished) return;
      const t = audio.currentTime; // follows rate changes, buffering and audio clock drift
      while (i+1<clip.words.length && clip.words[i+1].start<=t) i++;
      const word = clip.words[i];
      const active = t>=word.start && t<word.end ? word : null;
      if (last !== active) {
        last = active;
        change(active ? [active.from,active.to] : null);
      }
      frame = requestAnimationFrame(tick);
    };
    signal.addEventListener('abort',cancel,{once:true});
    audio.onended = ()=>complete();
    audio.onerror = ()=>complete(new Error('Audio unavailable'));
    audio.src = url;
    audio.playbackRate = rate;
    try { audio.play().then(tick,complete) } catch (error) { complete(error) }
  });
}

export class NeuTTS {
  #key;
  constructor(request=requestSpeech,play=playClip) {
    this.request=request;
    this.play=play;
    this.speaker='lin';
  }
  get connected() { return !!this.#key }
  disconnect() {
    this.check?.abort();
    this.#key=null;
  }
  async connect(key) {
    this.disconnect();
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(key)) throw new Error('Invalid key');
    const check=this.check=new AbortController();
    await this.request('check',key,{},check.signal);
    if (check.signal.aborted) throw new Error('Cancelled');
    this.#key=key;
  }
  async read(text,rate,signal,change,position) {
    const parts=passages(text);
    const load=async part=>{
      const language=/\p{Script=Han}/u.test(part.text)?'zh':'en';
      const speaker=language==='zh'?this.speaker:'nora';
      return this.request('speech',this.#key,{text:part.text,language,speaker},signal);
    };
    let next;
    for (const [i,part] of parts.entries()) {
      if (signal.aborted) return;
      position(part.offset);
      const clip=await (next || load(part));
      if (signal.aborted) return;
      if (!clip) throw new Error('Prefetch unavailable');
      // At most one lookahead, never into another guide unit.
      next=parts[i+1] && load(parts[i+1]).catch(()=>null);
      await this.play(clip,rate,signal,range=>{
        if (!signal.aborted) change(range && range.map(x=>x+part.offset));
      });
      if (!signal.aborted) change(null);
    }
  }
}
