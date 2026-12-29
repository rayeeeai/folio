import { tr } from '../i18n.js';
import { openPdf } from '../pdfdoc.js';
import { getFile } from '../store.js';
import { ICON } from '../icons.js';
import { $, esc } from '../ui-common.js';
import { clamp } from '../anim.js';
import { pageOf, fromOf } from '../leaves.js';

// A reference needs just the current leaf. Keep a bounded cache, one PDF
// render in flight and no additional WebGL context or animation loop.
export class Companion {
  constructor(desk) {
    this.desk = desk;
    this.el = $('companion');
    this.stage = $('reference-page');
    this.cache = new Map();
    this.ratio = .5;
    this.el.onclick = e => {
      const cmd = e.target.closest('button')?.dataset.ref;
      if (cmd === 'close-web') this.closeWeb();
      if (cmd === 'close') this.close();
      if (cmd === 'book') this.choose();
      if (cmd === 'link') this.sync(!this.linked);
      if (cmd === 'zoom') this.zoom();
      if (cmd === 'prev' || cmd === 'next') this.turn(cmd==='next'?1:-1);
    };
    $('ref-num').onchange = e=>this.show(Math.round(+e.target.value) || 1,true);
    $('ref-num').onkeydown = e=> { if(e.key === 'Enter') e.target.blur() };
    this.stage.onpointerdown = e=>{this.down = e.clientX};
    this.stage.onpointerup = e=>{
      if (this.large || this.down == null) return;
      const dx = e.clientX-this.down;
      const rect = this.stage.getBoundingClientRect();
      this.turn(Math.abs(dx)>25 ? -Math.sign(dx) : e.clientX < rect.left+rect.width/2 ? -1 : 1);
      this.down = null;
    };

    const grip = $('divider');
    grip.onpointerdown = e=>grip.setPointerCapture(e.pointerId);
    grip.onpointermove = e=>{
      if (!grip.hasPointerCapture(e.pointerId)) return;
      this.ratio = this.stack ? e.clientY/innerHeight : e.clientX/innerWidth;
      this.requestResize();
    };
    grip.onkeydown = e=>{
      if (!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.stopPropagation();
      this.ratio += ['ArrowLeft','ArrowUp'].includes(e.key) ? -.04 : .04;
      this.requestResize();
    };
  }

  get active() { return !!this.meta || !!this.url }

  localize() {
    $('ref-link').textContent = this.linked ? tr('Linked') : tr('Link');
    if (!this.url) return;
    const host = new URL(this.url).host;
    this.el.setAttribute('aria-label', tr('Web preview'));
    $('web-out').textContent = host + ' · ' + tr('Open externally ↗');
    const frame = $('web-frame').querySelector('iframe');
    if (frame) frame.title = tr('Preview of ') + host;
  }

  web(url) {
    this.url = url;
    this.el.hidden = $('divider').hidden = $('web-page').hidden = false;
    this.el.classList.add('web');
    const a = $('web-out');
    a.href = url;
    a.title = url;
    const frame = document.createElement('iframe');
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('sandbox','allow-scripts');
    frame.src = url;
    $('web-frame').replaceChildren(frame);
    this.localize();
    this.desk.ui.setChrome(false);
    this.desk.app.resize();
  }

  closeWeb() {
    this.url = null;
    $('web-frame').replaceChildren();
    $('web-out').removeAttribute('href');
    $('web-page').hidden = true;
    this.el.classList.remove('web');
    this.el.setAttribute('aria-label',tr('Reference book'));
    if (!this.meta) {
      this.el.hidden = $('divider').hidden = true;
      delete document.body.dataset.compare;
    }
    this.desk.app.resize();
  }

  choose() {
    const {ui,app,r} = this.desk;
    const list = app.sortedMetas().filter(m=>m.id !== r.meta.id);
    const body = ui.openPanel('compare',tr('Read side by side'),
      `<p class="quiet">${list.length ? tr('Choose a reference. Drag the divider to resize both pages.') : tr('Add another book to your shelf to compare it here.')}</p>
      <ul class="rows">${list.map((m,i)=>`<li><button data-refbook="${i}"><i class="book-strip" style="background:${/^#[\da-f]{6}$/i.test(m.look.cloth) ? m.look.cloth : '#574436'}"></i><span class="w">${esc(m.title)}<small>${esc(m.author)}</small></span>${ICON.right}</button></li>`).join('')}</ul>
      ${this.meta ? `<button class="btn" id="end-compare">${tr("Close reference")}</button>` : ''}`);
    for (const b of body.querySelectorAll('[data-refbook]')) b.onclick = ()=>this.open(list[+b.dataset.refbook]);
    if (this.meta) $('end-compare').onclick = ()=>{ui.closePanel();this.close()};
  }

  async open(meta) {
    this.desk.ui.closePanel();
    this.close();
    const token = this.token = {};
    this.meta = meta;
    this.el.hidden = $('divider').hidden = false;
    document.body.dataset.compare = '';
    $('ref-name').textContent = meta.title;
    $('ref-num').max = meta.pages;
    $('ref-total').textContent = '/ '+meta.pages;
    $('ref-state').textContent = tr('Opening…');
    this.sync(false);
    this.desk.app.resize();
    try {
      const file = await getFile(meta.id);
      if (token !== this.token) return;
      const doc = await openPdf(await file.arrayBuffer());
      if (token !== this.token) return doc.destroy();
      this.doc = doc;
      this.show(meta.referencePage || pageOf(fromOf(meta),meta.pages,meta.spread||0));
    } catch {
      if (token === this.token) $('ref-state').textContent = tr('Could not open this book');
    }
  }

  requestResize() {
    if (this.raf) return;
    this.raf = setTimeout(()=>{
      this.raf = 0;
      if (this.active) this.desk.app.resize();
    },40);
  }
  layout(w,h) {
    this.stack = w < 820;
    const min = this.stack ? Math.min(.45,300/h) : Math.min(.45,395/w);
    this.ratio = clamp(this.ratio,min,1-min);
    if (this.stack) h = Math.round(h*this.ratio);
    else w = Math.round(w*this.ratio);
    document.body.dataset.compare = this.stack ? 'column' : 'row';
    $('divider').setAttribute('aria-orientation',this.stack ? 'horizontal':'vertical');
    $('divider').setAttribute('aria-valuenow',Math.round(100*this.ratio));
    clearTimeout(this.resizeTimer);
    if (!this.url) this.resizeTimer = setTimeout(()=>this.show(this.page),180);
    return [w,h];
  }

  zoom() {
    this.large = !this.large;
    this.stage.classList.toggle('zoom',this.large);
    $('ref-zoom').setAttribute('aria-pressed',String(this.large));
    this.show(this.page);
  }

  sync(on) {
    this.linked = on;
    this.origin = [this.desk.here(),this.page || 1];
    $('ref-link').setAttribute('aria-pressed',String(on));
    $('ref-link').textContent = on ? tr('Linked') : tr('Link');
  }
  follow(page) {
    if (this.linked && !this.driving) {
      const sign = !!this.meta.rtl === !!this.desk.r.meta.rtl ? 1 : -1;
      this.show(this.origin[1]+sign*(page-this.origin[0]));
    }
    this.driving = false;
  }
  turn(dir) { if (this.doc) this.show(this.page+dir,true) }

  show(n,manual=false) {
    if (!this.doc || n == null || this.url) return;
    const target = clamp(n,1,this.meta.pages);
    const previous = this.page;
    this.page = target;
    const r = this.desk.r;
    if (manual && this.linked && previous !== target && !this.desk.moving()) {
      const sign = !!this.meta.rtl === !!r.meta.rtl ? 1 : -1;
      const p = clamp(this.origin[0]+sign*(target-this.origin[1]),r.d.from>1?2:1,r.meta.pages);
      this.driving = p !== this.desk.here();
      this.desk.toPage(p);
    }
    $('ref-num').value = target;
    $('ref-prev').disabled = target === 1;
    $('ref-next').disabled = target === this.meta.pages;
    this.meta.referencePage = target;
    clearTimeout(this.storeTimer);
    this.storeTimer = setTimeout(()=>this.desk.save(this.meta),450);

    const scale = Math.min(2,devicePixelRatio)*(this.large?1.8:1);
    const w = Math.round((this.stage.clientWidth-32)*scale);
    const h = Math.round((this.stage.clientHeight-36)*scale);
    const id = [target,w,h].join(':');
    if (id === this.request) return;
    this.request = id;
    this.task?.cancel();
    this.render(id,target,w,h);
  }

  async render(id,n,w,h) {
    try {
      let canvas = this.cache.get(id);
      if (!canvas) {
        const page = await this.doc.getPage(n);
        if (id !== this.request) return;
        const vp = page.getViewport({scale:1});
        const scale = Math.min(w/vp.width,h/vp.height,Math.sqrt(2200000/(vp.width*vp.height)));
        const viewport = page.getViewport({scale});
        canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.setAttribute('aria-label',this.meta.title+' · '+n);
        const task = this.task = page.render({canvasContext:canvas.getContext('2d'),viewport});
        await task.promise;
        page.cleanup();
        if (id !== this.request) return;
        this.task = null;
        this.cache.set(id,canvas);
        if (this.cache.size > 3) this.cache.delete(this.cache.keys().next().value);
      }
      $('ref-state').textContent = '';
      const prev = this.visibleCanvas;
      this.visibleCanvas = canvas;
      const dir = Math.sign(n-(this.drawn||n));
      this.animation?.cancel();
      this.stage.replaceChildren(canvas);
      this.stage.scrollTop = this.stage.scrollLeft = 0;
      if (prev && prev !== canvas && dir && !this.large && !this.desk.prefs.still) {
        const leaf = dir>0 ? prev : canvas;
        this.stage.replaceChildren(dir>0 ? canvas : prev,leaf);
        leaf.classList.add('turning');
        const animation = this.animation = leaf.animate([
          { transform:'perspective(1400px) rotateY(0deg)',opacity:1 },
          { transform:'perspective(1400px) rotateY(-55deg)',opacity:.95,offset:.65 },
          { transform:'perspective(1400px) rotateY(-94deg)',opacity:0 }
        ], { duration:410, easing:'cubic-bezier(.28,.04,.2,1)',direction:dir>0?'normal':'reverse' });
        animation.onfinish = ()=>{leaf.classList.remove('turning');prev.remove()};
        animation.oncancel = ()=>leaf.classList.remove('turning');
      }
      this.drawn = n;
    } catch {
      if (id === this.request) {
        this.request = null;
        $('ref-state').textContent = tr('Could not display this page');
      }
    }
  }

  close() {
    if (this.url) this.closeWeb();
    if (!this.meta) return;
    clearTimeout(this.resizeTimer);
    clearTimeout(this.storeTimer);
    this.desk.save(this.meta);
    this.animation?.cancel();
    this.task?.cancel();
    this.doc?.destroy();
    this.cache.clear();
    this.visibleCanvas = this.animation = null;
    this.stage.replaceChildren();
    this.stage.classList.remove('zoom');
    $('ref-zoom').setAttribute('aria-pressed','false');
    this.doc = this.token = this.request = this.meta = this.task = this.page = this.drawn = null;
    this.large = this.driving = this.linked = false;
    this.el.hidden = $('divider').hidden = true;
    delete document.body.dataset.compare;
    this.desk.app.resize();
  }
}
