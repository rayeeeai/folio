import { tr } from '../i18n.js';
import { $ } from '../ui-common.js';
import { readingText } from './flow.js';
import { boxes } from '../text.js';
import { CanvasTexture, LinearFilter } from 'three';
import { clearInk } from '../bookmats.js';
import { emphasis, bodyText, visibleUrls, webUrl, linkRect } from './signals.js';

// Only the two pages on the table own live overlays. A settled page needs
// no timers or redraws. Browser navigation always requires an explicit tap.
export class PageLayer {
  constructor(desk) {
    this.desk = desk;
    this.root = $('page-cues');
    this.hint = $('link-hint');
    this.masks=new Map();
    this.reset();
  }
  release(n) {
    const data=this.masks.get(n);
    if (!data) return;
    if (data.leaf.u.cueMap.value===data.tex) {
      data.leaf.u.cueSide.value=0;
      data.leaf.u.cueMap.value=clearInk;
    }
    data.tex.dispose();
    this.masks.delete(n);
    this.desk.app.invalidate();
  }
  // Red increases ink weight, green fades print. One reusable map per visible leaf.
  mask(n,rows) {
    const r=this.desk.r;
    const leaf=r.leafOf.get(r.leafWith(n));
    if (!leaf || !rows.length) return this.release(n);
    let data=this.masks.get(n);
    if (!data || data.leaf!==leaf) {
      this.release(n);
      const c=document.createElement('canvas');
      c.height=1024; c.width=Math.round(1024*r.text.place);
      const tex=new CanvasTexture(c);
      tex.generateMipmaps=false;
      tex.minFilter=LinearFilter;
      data={leaf,tex};
      this.masks.set(n,data);
    }
    const c=data.tex.image,ctx=c.getContext('2d');
    ctx.clearRect(0,0,c.width,c.height);
    for (const {b,kind} of rows) {
      ctx.fillStyle=kind==='strong'?'#ff0000':kind==='soft'?'#004000':kind==='fade'?
        'rgb(0 '+Math.round(2.55*this.desk.prefs.shade)+' 0)':'#00a000';
      ctx.fillRect(b.x0*c.width,b.y0*c.height,(b.x1-b.x0)*c.width,(b.y1-b.y0)*c.height);
    }
    data.tex.needsUpdate=true;
    leaf.u.cueMap.value=data.tex;
    leaf.u.cueSide.value=r.sideWith(n)?1:-1;
    this.desk.app.invalidate();
  }
  reset() {
    for (const n of this.masks.keys()) this.release(n);
    this.root.replaceChildren();
    this.root.hidden = this.hint.hidden = true;
    this.pages = new Map();
    this.lastItems = this.items = null;
    this.key = '';
  }
  async read(n, data) {
    const {text,meta} = this.desk.r;
    const doc = text.doc;
    try {
      const ready = text.words(n);
      const t = ready || await text.asked.get(n);
      if (this.pages.get(n)!==data) return;
      data.text = t;
      if (t) {
        const links = visibleUrls(t.str);
        const used = new Map();
        for (const {label,url} of meta.text?.links?.[n] || []) {
          const a = t.str.indexOf(label,used.get(label)||0);
          if (a<0 || !label || !webUrl(url)) continue;
          used.set(label,a+label.length);
          links.push({a,b:a+label.length,url:webUrl(url)});
        }
        for (const l of links) for (const b of boxes(t,l.a,l.b)) data.links.push({...b,url:l.url});
      }
      this.refresh();
      const page = await doc.getPage(n);
      const vp = page.getViewport({scale:1});
      const annotations = await page.getAnnotations({intent:'display'});
      if (this.pages.get(n)!==data) return;
      for (const item of annotations) {
        if (item.subtype !== 'Link' || !item.rect || item.hidden) continue;
        const url = webUrl(item.url);
        if (!url && !item.dest) continue;
        const b = linkRect(item.rect,vp,text.place);
        data.links = data.links.filter(l=>l.x1<=b.x0 || l.x0>=b.x1 || l.y1<=b.y0 || l.y0>=b.y1);
        data.links.push({...b,url,dest:item.dest});
      }
      if (annotations.length) this.refresh();
    } catch { /* unavailable page, annotations or text layer */ }
  }
  refresh() {
    this.key = '';
    this.desk.invalidate();
  }
  async visit(link) {
    const {r,compare,guide,ui} = this.desk;
    const doc = r.text.doc;
    this.hint.hidden = true;
    guide.play(false);
    ui.closePanel();
    if (link.url) {
      this.desk.current = link.page;
      return compare.web(link.url);
    }
    try {
      const dest = typeof link.dest === 'string' ? await doc.getDestination(link.dest) : link.dest;
      const index = typeof dest[0] === 'number' ? dest[0] : await doc.getPageIndex(dest[0]);
      if (doc === r.text.doc && Number.isInteger(index) && index>=0 && index<r.meta.pages) r.goToPage(index+1);
    } catch { ui.toast(tr('Page unavailable')) }
  }
  link(link) {
    const el = document.createElement('button');
    const label = link.url || tr('Jump to the referenced page');
    el.setAttribute('aria-label',label);
    el.onclick = ()=>this.visit(link);
    const hint = ()=>{
      const rect = el.getBoundingClientRect();
      this.hint.textContent = link.url ? new URL(link.url).host+'  ↗  '+new URL(link.url).pathname : label;
      this.hint.hidden = false;
      this.hint.style.left = Math.max(6,Math.min(this.desk.app.width-this.hint.offsetWidth-6,rect.left))+'px';
      this.hint.style.top = (rect.top<65 ? rect.bottom+6 : rect.top-this.hint.offsetHeight-6)+'px';
    };
    el.onpointerenter = el.onfocus = hint;
    el.onpointerleave = el.onblur = ()=>this.hint.hidden = true;
    return el;
  }
  strip() {
    const {guide:g,prefs:p,r} = this.desk;
    if (g.mode !== 'fixed' || !g.value) return;
    const parts = [], s = g.value;
    let at = 0;
    const active=g.speech.range;
    const spans=p.info ? emphasis(s,p,r.meta.focusTerms) : [];
    // Split the existing emphasis spans at speech boundaries without shifting text.
    const marks=[];
    if (active) {
      const [start,end]=active;
      for (const span of spans) {
        if (span.a<start) marks.push({...span,b:Math.min(span.b,start)});
        if (span.b>end) marks.push({...span,a:Math.max(span.a,end)});
      }
      marks.push({a:start,b:end,kind:'spoken'});
      marks.sort((a,b)=>a.a-b.a);
    }
    for (const {a,b,kind} of active ? marks : spans) {
      if (a<at) continue;
      const mark = document.createElement('mark');
      mark.className = kind;
      mark.textContent = s.slice(a,b);
      parts.push(s.slice(at,a),mark);
      at=b;
    }
    g.strip.replaceChildren(...parts,s.slice(at));
  }
  paint(pages) {
    const {r,prefs:p,guide:g} = this.desk;
    if (!pages.length || !r.text?.doc || r.tool || r.picked || r.search || (g.mode==='fixed' && g.value)) {
      for (const n of this.masks.keys()) this.release(n);
      this.key='';
      this.root.hidden = this.hint.hidden = true;
      return;
    }
    for (const n of this.pages.keys()) if (!pages.includes(n)) { this.pages.delete(n); this.release(n) }
    for (const n of pages) if (!this.pages.has(n)) {
      const data = {links:[]};
      this.pages.set(n,data);
      this.read(n,data);
    }
    const fade=g.enabled && p.fade && g.ranges?.length && g.mode!=='fixed';
    const styleKey = [p.style,p.info,p.keywords,p.dense,p.figures,p.skipMargins,p.skipLabels,r.meta.focusTerms].join(':');
    const key = [pages.join(','),p.shade,fade?g.page+'-'+g.index+'-'+g.mode:'',styleKey].join(':');
    if (key!==this.key) {
      this.key=key;
      this.items=[];
      this.hint.hidden = true;
      for (const [n,data] of this.pages) {
        const t = data.text;
        // Stepping the guide only changes the fade, not the word boundaries.
        if (p.info && t && data.styleKey!==styleKey) {
          const flow = readingText(t,p.skipLabels,p.skipMargins);
          const custom = readingText(t,false,p.skipMargins);
          data.styleKey=styleKey;
          data.rows=[];
          data.marks=[];
          for (const s of emphasis(p.skipMargins?bodyText(t):t.str,p,r.meta.focusTerms)) {
            for (const b of boxes(s.kind==='custom'?custom:flow,s.a,s.b)) {
              if (['strong','soft','muted'].includes(s.kind)) { data.rows.push({b,kind:s.kind}); continue }
              const el = document.createElement('i');
              el.className=s.kind;
              data.marks.push({n,b,el});
            }
          }
        }
        const rows=p.info && t ? data.rows.slice() : [];
        if (p.info && t) this.items.push(...data.marks);
        if (fade && t) {
          const active=n===g.page ? g.ranges : [];
          for (const l of t.lines) {
            let a=l.a;
            for (const b of active) if (b.line===l) {
              if (a<b.a) for (const box of boxes(t,a,b.a)) rows.push({b:box,kind:'fade'});
              a=b.b;
            }
            if (a<l.b) for (const b of boxes(t,a,l.b)) rows.push({b,kind:'fade'});
          }
        }
        this.mask(n,rows);
        for (const b of data.links) this.items.push({n,b,el:this.link({...b,page:n})});
      }
      this.root.replaceChildren(...this.items.map(x=>x.el));
    }
    this.root.hidden = false;
    // Skip projection on a stationary page, even during auto advance and lighting updates.
    if (!this.items.length) return;
    const signature = pages.flatMap(n=>[r.pagePx(n,0,0),r.pagePx(n,1,1),r.pagePx(n,.5,.5)])
      .flat().map(x=>Math.round(x*10)).join(',');
    if (this.lastItems===this.items && signature===this.signature) return;
    this.lastItems = this.items;
    this.signature = signature;
    for (const {n,b,el} of this.items) {
      const a = r.pagePx(n,b.x0,b.y0), z = r.pagePx(n,b.x1,b.y1);
      el.hidden = !a || !z;
      if (el.hidden) continue;
      el.style.transform = `translate(${a[0]}px,${a[1]}px)`;
      el.style.width = Math.max(1,z[0]-a[0])+'px';
      el.style.height = Math.max(1,z[1]-a[1])+'px';
    }
  }
}
