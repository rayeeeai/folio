import { tr } from '../i18n.js';
import { boxes, letterAt } from '../text.js';
import { clamp } from '../anim.js';
import { $ } from '../ui-common.js';
import { Narrator } from './speech.js';
import { readingText } from './flow.js';
import { units, delay } from './units.js';

export const modes = { '1':'1 line', '3':'3 lines', '5':'5 lines', sentence:'Sentence', paragraph:'Paragraph', fixed:'Fixed gaze' };
const tints = ['#16140f','#ebe2ce','#213835'];
const middle = l => (l.y0+l.y1)/2;

export class Guide {
  constructor(desk) {
    this.desk = desk;
    this.r = desk.r;
    this.mask = $('reading-mask');
    this.strip = $('reading-strip');
    this.controls = $('guide-controls');
    this.speech = new Narrator(this);
    this.controls.onclick = e => {
      const act = e.target.closest('button')?.dataset.do;
      if (act === 'speak') this.speech.toggle();
      if (act === 'exit') { this.set(null); desk.ui.pokeChrome() }
      if (act === 'auto') this.play(!this.auto);
      if (act === 'settings') desk.panel();
      if (act === 'next' || act === 'prev') this.step(act === 'next' ? 1 : -1);
    };
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.play(false) });
  }
  get prefs() { return this.desk.prefs }
  get enabled() { return !!this.mode && !this.r.tool && !this.r.picked && !this.r.search && !this.desk.notes.current }

  set(mode) {
    this.play(false);
    const r = this.r;
    if (mode) {
      if (this.desk.moving()) return;
      if (r.tool) r.setTool(null);
      r.dropPicked();
      if (r.search) r.endSearch();
      if (r.app.magnifier.enabled) r.app.toggleMagnifier();
    }
    this.mode = mode;
    this.desk.flash = null;
    if (!mode) { this.nextPage = 0; this.loading = false }
    this.controls.hidden = !mode;
    $('study-btn').setAttribute('aria-pressed',String(!!mode));
    document.body.toggleAttribute('data-guided',!!mode);
    if (mode) {
      this.prefs.mode = mode;
      this.desk.savePrefs();
      this.select(this.desk.here());
      this.desk.ui.setChrome(false);
    } else {
      this.clear();
      $('guide-live').textContent = '';
      this.value = this.text = this.ranges = null;
      this.list = [];
    }
    this.desk.invalidate();
  }

  clear() {
    this.mask.hidden = this.strip.hidden = true;
    this.old = null;
    this.key = null;
  }

  select(page, end = false) {
    const r = this.r, mark = r.meta.readSpot;
    this.speech.cancel();
    this.page = page;
    this.text = readingText(r.text.words(page),this.prefs.skipLabels,this.prefs.skipMargins);
    this.loading = !this.text && (!r.text.doc || r.text.asked.has(page));
    if (this.loading && r.text.doc) {
      const source = r.text;
      source.asked.get(page).then(text=>{
        if (source !== r.text || this.page !== page || !this.mode || !this.loading) return;
        if (text) this.select(page,end);
        else { this.loading = false; this.nextPage = 0; this.changed() }
      });
    }
    this.list = this.text ? units(this.text, this.mode) : [];
    this.index = end ? Math.max(0,this.list.length-1) : 0;
    this.free = end ? .91 : .09;
    if (mark?.page === page && !this.nextPage && this.list.length) {
      const idx = mark.offset == null ? -1 : this.list.findIndex(u=> u.a<=mark.offset && u.b > mark.offset);
      this.index = idx >= 0 ? idx : this.closest(mark.y);
    } else if (mark?.page === page && !this.nextPage) this.free = mark.y;
    const skipBlank=this.text?.generatedBody || (this.speech.running && r.meta.text && this.text);
    if (!this.loading && this.nextPage && !this.list.length && skipBlank && !this.text.lines.length) {
      // Skip blank leaves and note-only pages during continuous reading.
      const dir=this.nextPage;
      this.nextPage=0;
      if (this.turn(dir)) return;
    }
    if (!this.loading) this.nextPage = 0;
    this.changed();
  }

  closest(y) {
    let best = Infinity, index = 0;
    this.list.forEach((u,i) => {
      const box = boxes(this.text,u.a,u.b)[0];
      if (box && Math.abs(middle(box)-y) < best) {
        best = Math.abs(middle(box)-y);
        index = i;
      }
    });
    return index;
  }

  changed() {
    const u = this.list[this.index], t = this.text;
    this.ranges = u?.rows ? u.rows.flatMap(l=>boxes(t,l.a,l.b)) : u ? boxes(t,u.a,u.b) : [];
    const line = u && boxes(t,u.a,u.b)[0];
    this.value = u ? t.str.slice(u.a,u.b).replace(/\n/g,' ') : '';
    this.label();
    this.strip.textContent = this.value;
    this.desk.layer.strip();
    $('guide-live').textContent = this.value;
    if (!this.loading) this.desk.remember(this.page,line ? middle(line) : this.free,u?.a);
    this.schedule();
    if (!this.loading && this.speech.running) this.speech.read();
    if (!this.desk.ui.panelMode) this.desk.ui.setChrome(false);
    this.desk.invalidate();
    if (line && this.r.zoomed && this.mode !== 'fixed') this.r.lookAt(this.page,(line.x0+line.x1)/2,middle(line));
  }

  label() {
    const u = this.list[this.index];
    $('guide-label').textContent = this.loading ? tr('Locating…') : u ? tr(modes[this.mode]) : tr('Manual ruler');
    $('guide-label').title = u ? tr('Reading tools') : tr('No text layer here. Drag the ruler or step by hand.');
  }

  localize() {
    if (this.mode) this.label();
    this.updateSpeech();
    this.updatePlay();
  }

  updateSpeech() {
    const b=$('guide-speak'), on=this.speech.running;
    b.setAttribute('aria-pressed',String(on));
    b.setAttribute('aria-label',on?tr('Stop reading'):tr('Read aloud'));
    b.title=on?tr('Stop reading (V)'):tr('Read aloud (V)');
    $('guide-live').setAttribute('aria-live',on?'off':'polite');
  }

  play(on) {
    if (this.speech.running) this.speech.stop();
    this.auto = on;
    this.updatePlay();
    this.schedule();
  }
  updatePlay() {
    const on = !!this.auto;
    const b = $('guide-auto');
    b.setAttribute('aria-label',on ? tr('Pause') : tr('Auto advance'));
    b.setAttribute('aria-pressed',String(on));
    b.title = on ? tr('Pause') : tr('Auto advance');
  }
  schedule() {
    clearTimeout(this.timer);
    if (!this.auto || this.loading) return;
    this.timer = setTimeout(() => {
      if (!this.enabled || this.desk.ui.panelMode || this.desk.ui.popped || this.r.gesture || this.desk.moving()) {
        this.schedule();
      } else this.step(1);
    }, this.value ? delay(this.value,this.prefs.rate) : 1800);
  }
  step(dir) {
    if (!this.enabled || this.loading || this.desk.moving()) return;
    const n = this.index + dir;
    if (this.list.length && n >= 0 && n < this.list.length) {
      this.index = n;
      return this.changed();
    }
    if (!this.list.length && this.free+dir*.033 > .035 && this.free+dir*.033 < .97) {
      this.free += dir*.033;
      return this.changed();
    }
    this.turn(dir);
  }
  turn(dir) {
    const r = this.r, by = r.meta.rtl ? -dir : dir;
    const page = this.page + by;
    if (page < (r.d.from > 1 ? 2 : 1) || page > r.meta.pages) {
      this.play(false);
      this.desk.ui.toast(dir > 0 ? tr('End of book') : tr('Start of book'));
      return false;
    }
    this.nextPage = dir;
    if (this.desk.visible().includes(page)) this.select(page, dir < 0);
    else if (!r.step(by)) {
      this.nextPage = 0;
      this.play(false);
      return false;
    }
    return true;
  }

  wheel(e) {
    if (!this.enabled || e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return false;
    const now = performance.now();
    if (!this.lastWheel || now - this.lastWheel > 135) {
      this.step(Math.sign(e.deltaY));
      this.lastWheel = now;
    }
    return true;
  }

  point(x,y) {
    const hit = this.r.hitPage(x,y);
    if (!hit || !this.desk.visible().includes(hit.page)) return this.desk.ui.pokeChrome();
    if (hit.page !== this.page) this.select(hit.page);
    const l = letterAt(this.text,hit.u,hit.v);
    const next = l ? this.list.findIndex(u=>u.a<=l.i && u.b>l.i) : -1;
    if (next >= 0 && next === this.index) {
      if (this.speech.running) this.speech.read();
      return;
    }
    if (next >= 0) this.index = next;
    else this.free = clamp(hit.v,.02,.98);
    this.changed();
  }

  // Project short pieces of each line onto the actual curved leaf. No canvas
  // readback or second 3D render is needed, even on a two-page spread.
  shapes() {
    let rows = this.ranges;
    if (!rows.length) {
      const h = .017 * (Number(this.mode)||1);
      rows = [{x0:0,x1:1,y0:this.free-h,y1:this.free+h}];
    }
    const polygons = [];
    for (const row of rows) {
      let {x0,x1,y0,y1,line:l} = row;
      if (l && !l.down) {
        const mid = middle(l);
        const half = Math.min(l.pitch * .50, Math.max(l.h*.57,(y1-y0)/2));
        y0 = mid-half;
        y1 = mid+half;
        if (this.mode !== 'sentence' && !this.desk.flash) { x0 = l.x0; x1 = l.x1 }
      }
      const poly = [];
      for (let i=0;i<=10;i++) {
        const u = x0-.005+(x1-x0+.01)*i/10;
        const top = this.r.pagePx(this.page,u,y0), bottom = this.r.pagePx(this.page,u,y1);
        if (!top || !bottom) return [];
        poly.push(top);
        poly.unshift(bottom);
      }
      polygons.push(poly);
    }
    return polygons;
  }

  paint(flash = null) {
    const { app } = this.desk;
    const fixed = this.mode === 'fixed' && this.value && !flash;
    const c = this.mask, prefs = this.prefs;
    const w = app.width, h = app.height;
    const dpr = Math.min(window.devicePixelRatio,1.5);
    if (c.width !== Math.round(w*dpr) || c.height !== Math.round(h*dpr)) {
      c.width = Math.round(w*dpr);
      c.height = Math.round(h*dpr);
      this.old = null;
    }
    const g = c.getContext('2d');
    g.setTransform(dpr,0,0,dpr,0,0);
    const fade=prefs.fade && !flash && !fixed && this.ranges?.length;
    const target = fixed ? [] : this.shapes();
    if (!fixed && !target.length) return this.clear();
    const key = [this.page,this.index,this.free,this.mode,!!flash].join(':');
    if (key !== this.key) {
      this.start = performance.now();
      this.from = this.old;
      this.key = key;
      if (fixed && !prefs.still) this.strip.animate([{ opacity:.35,transform:'translateY(9px)' },{ opacity:1,transform:'none' }],{duration:180});
    }
    const k = prefs.still || flash || !this.from || this.from.length !== target.length ? 1 : Math.min(1,(performance.now()-this.start)/150);
    const mix = 1-(1-k)**3;
    this.old = k === 1 ? target : target.map((poly,i)=>poly.map((p,j)=>p.map((v,a)=>v*mix+this.from[i][j][a]*(1-mix))));
    if (k < 1) this.desk.overlayDirty = true;
    c.hidden = false;
    this.strip.hidden = !fixed;
    this.controls.classList.toggle("at-top", !flash && !fixed && target.some(poly=>poly.some(point=>point[1]>h-68)));
    g.clearRect(0,0,w,h);
    if (!flash && !fade) {
      g.fillStyle = tints[prefs.tint] || tints[0];
      g.globalAlpha = prefs.shade/100;
      g.fillRect(0,0,w,h);
    }
    g.globalCompositeOperation = flash ? 'source-over' : 'destination-out';
    g.fillStyle = '#f5c34b';
    this.old.forEach((poly,i) => {
      const line = this.ranges[i]?.line;
      g.globalAlpha = flash ? flash : (prefs.shade < 100 && line && this.list[this.index]?.a > -1 && ['3','5'].includes(this.mode) && line.a !== this.list[this.index].a ? .72 : 1);
      g.beginPath();
      poly.forEach(([x,y]) => g.lineTo(x,y));
      g.closePath();
      g.fill();
    });
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    if (!fixed && !flash && this.speech.range && this.list[this.index]) {
      const [a,b]=this.speech.range, start=this.list[this.index].a;
      g.fillStyle='rgba(255,167,24,.43)';
      for (const box of boxes(this.text,start+a,start+b)) {
        const p=this.r.pagePx(this.page,box.x0,box.y0),q=this.r.pagePx(this.page,box.x1,box.y1);
        if (p && q) g.fillRect(p[0],p[1],q[0]-p[0],q[1]-p[1]);
      }
    }
  }
}
