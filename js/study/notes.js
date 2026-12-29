import { tr } from '../i18n.js';
import { ICON } from '../icons.js';
import { $, esc } from '../ui-common.js';
import { clamp } from '../anim.js';

export const colors = ['#fae596','#aecfe9','#bcd9af','#f6b1a3','#d1bfed'];
const labels = ['Key idea','Knowledge','Try this','Question','Thought'];

export class Stickies {
  constructor(desk) {
    this.desk = desk;
    this.r = desk.r;
    this.layer = $('note-tabs');
    this.el = $('paper-note');
    this.el.innerHTML = `<header><span id="note-grip"></span><button data-fold aria-label="Fold note" title="Fold to page edge">−</button><button data-pin aria-label="Pin note" title="Pin here">${ICON.check}</button></header>
      <blockquote></blockquote><textarea maxlength="4000" aria-label="Sticky note" placeholder="A thought…" spellcheck="true"></textarea>
      <footer>${colors.map((c,i)=>`<button title="${labels[i]}" aria-label="${labels[i]}" data-color="${i}" style="--dot:${c}"></button>`).join('')}
      <button id="note-bin" title="Remove note" aria-label="Remove note">${ICON.trash}</button></footer>`;
    this.input = this.el.querySelector('textarea');
    this.input.oninput = () => { this.current.body = this.input.value; this.desk.saveSoon() };
    this.el.querySelector('[data-fold]').onclick = () => this.fold(true);
    this.el.querySelector('[data-pin]').onclick = () => this.fold();
    this.el.querySelector('footer').onclick = e => {
      const color = e.target.closest('[data-color]')?.dataset.color;
      if (color != null) {
        this.current.color = +color;
        this.style();
        this.desk.saveSoon();
      }
    };
    $('note-bin').onclick = () => {
      if (this.current.body.trim() && !this.confirming) {
        this.confirming = true;
        $('note-bin').textContent = tr('Delete?');
        return;
      }
      this.current.body = '';
      this.fold();
    };
    this.drag();
    document.addEventListener('pointerdown', e => {
      if (!this.current || this.el.contains(e.target)) return;
      this.fold();
      if (e.target === desk.app.canvas) e.stopPropagation();
    },true);
    $('note-picked').onclick = () => this.create();
    window.visualViewport?.addEventListener('resize',()=>this.current && this.position());
  }

  get list() { return this.r.meta.stickies ||= [] }

  create() {
    if (this.desk.moving()) return;
    const r = this.r, p = r.picked;
    const page = p?.page || this.desk.here();
    const line = p?.wash[0] || (this.desk.guide.mode && this.desk.guide.page===page && this.desk.guide.ranges?.[0]);
    const spot = r.meta.readSpot;
    const y = line ? (line.y0+line.y1)/2 : spot?.page === page ? spot.y : .29;
    const quote = p ? r.pickedText() : this.desk.guide.mode ? this.desk.guide.value : '';
    const input = { id:crypto.randomUUID(), page, x:r.sideWith(page) ? .69 : .31, y, body:'', quote:quote.slice(0,500), color:0 };
    if (p) this.desk.remember(page,y,p.a);
    r.dropPicked();
    this.list.push(input);
    this.open(input);
  }

  open(note) {
    this.desk.ui.closePanel();
    this.desk.ui.closePopovers();
    this.desk.guide.play(false);
    if (this.r.tool) this.r.setTool(null);
    this.desk.ui.setChrome(false);
    this.current = note;
    note.folded = false;
    this.r.hover.target = 0;
    this.input.value = note.body;
    const q = this.el.querySelector('blockquote');
    q.textContent = note.quote;
    q.hidden = !note.quote;
    this.el.hidden = false;
    this.style();
    this.position();
    this.input.focus({preventScroll:true});
    this.desk.invalidate();
  }

  fold(collapse = false) {
    if (!this.current) return;
    this.current.folded = collapse;
    this.input.blur();
    if (!this.current.body.trim()) this.list.splice(this.list.indexOf(this.current),1);
    this.current = this.dragging = null;
    this.el.classList.remove('lifted');
    this.tabKey = null;
    this.el.hidden = true;
    this.desk.save();
    this.desk.invalidate();
  }

  style() {
    this.confirming = false;
    $('note-bin').innerHTML = ICON.trash;
    this.el.style.setProperty('--paper',colors[this.current.color]);
    for (const b of this.el.querySelectorAll('[data-color]')) b.setAttribute('aria-pressed',String(+b.dataset.color === this.current.color));
  }

  position() {
    const {app} = this.desk, n = this.current;
    const point = this.r.pagePx(n.page,n.x,n.y);
    if (!point) return;
    const [x,y] = point;
    const h = Math.min(app.height,window.visualViewport?.height || innerHeight);
    this.el.style.left = clamp(x-this.el.offsetWidth/2,10,Math.max(10,app.width-this.el.offsetWidth-10))+'px';
    this.el.style.top = clamp(y-28,10,Math.max(10,h-this.el.offsetHeight-10))+'px';
  }

  drag() {
    const handle = $('note-grip');
    handle.onpointerdown = e => {
      handle.setPointerCapture(e.pointerId);
      const pos = this.r.pagePx(this.current.page,this.current.x,this.current.y);
      if (!pos) return;
      this.dragging = {dx:e.clientX-pos[0],dy:e.clientY-pos[1]};
      this.el.classList.add('lifted');
    };
    handle.onpointermove = e => {
      if (!this.dragging) return;
      const hit = this.r.hitPage(e.clientX-this.dragging.dx,e.clientY-this.dragging.dy);
      if (!hit?.page || !this.desk.visible().includes(hit.page)) return;
      Object.assign(this.current,{page:hit.page,x:hit.u,y:hit.v,anchor:undefined});
      this.position();
    };
    handle.onlostpointercapture = () => {
      this.el.classList.remove('lifted');
      this.dragging = false;
      this.desk.saveSoon();
    };
  }

  jump(note) {
    this.pending = note;
    this.desk.ui.closePanel();
    this.r.goToPage(note.page);
    this.desk.invalidate();
  }

  paint(pages) {
    if (this.pending && pages.includes(this.pending.page)) {
      this.open(this.pending);
      this.pending = null;
    }
    this.layer.hidden = !pages.length;
    if (this.current && !this.dragging && pages.length) this.position();
    if (!pages.length) return;
    const {app} = this.desk;
    const notes = this.list.filter(n=>n !== this.current && pages.includes(n.page)).sort((a,b)=>{
      // Moving one pinned note past another must not recreate the captured button.
      if (!a.folded || !b.folded) return Number(!!a.folded)-Number(!!b.folded);
      return a.y-b.y;
    });
    const key = notes.map(n=>n.id+!!n.folded).join();
    if (this.tabKey !== key || this.book !== this.r.meta) {
      this.book = this.r.meta;
      this.tabKey = key;
      this.layer.replaceChildren(...notes.map(n=>{
        const b = document.createElement('button');
        if (!n.folded) {
          b.className = 'pinned';
          const grip = document.createElement('span');
          grip.className = 'pin-grip';
          const text = document.createElement('span');
          text.className = 'pin-text';
          text.textContent = n.body;
          b.append(grip,text);
          let drag;
          b.onpointerdown = e=>{
            const point = this.r.pagePx(n.page,n.x,n.y);
            if (!point) return;
            drag = {x:e.clientX,y:e.clientY,point,moved:false};
            b.setPointerCapture(e.pointerId);
          };
          b.onpointermove = e=>{
            if (!drag || !b.hasPointerCapture(e.pointerId)) return;
            const dx=e.clientX-drag.x, dy=e.clientY-drag.y;
            if (!drag.moved && Math.hypot(dx,dy)<5) return;
            drag.moved=true;
            const hit=this.r.hitPage(drag.point[0]+dx,drag.point[1]+dy);
            if (!hit?.page || !this.desk.visible().includes(hit.page)) return;
            Object.assign(n,{page:hit.page,x:hit.u,y:hit.v,anchor:undefined});
            this.pin(b,n);
          };
          b.onlostpointercapture = ()=>{
            if (drag?.moved) { this.desk.saveSoon(); this.desk.invalidate() }
          };
          b.onclick = e=>{ if (!e.detail || !drag?.moved) this.open(n) };
        } else b.onclick = () => this.open(n);
        return b;
      }));
    }
    const bottoms = [52,52];
    notes.forEach((n,i)=>{
      const right = this.r.sideWith(n.page) ? 1 : 0;
      const b = this.layer.children[i];
      b.style.setProperty('--paper',colors[n.color]);
      b.title = n.body.slice(0,80);
      b.setAttribute('aria-label',tr(labels[n.color])+': '+b.title);
      if (!n.folded) return this.pin(b,n);
      const point = this.r.pagePx(n.page,right,n.y);
      if (!point) return;
      const y = Math.min(app.height-45,Math.max(point[1]-15,bottoms[right]));
      bottoms[right] = y+32;
      b.style.left = clamp(point[0]-(right ? 24 : 13),1,app.width-38)+'px';
      b.style.top = Math.round(y)+'px';
    });
  }

  pin(b,n) {
    const point = this.r.pagePx(n.page,n.x,n.y);
    if (!point) return;
    const {app} = this.desk;
    const w = Math.min(218,Math.max(130,app.width*(this.r.solo ? .42 : .21)));
    const h = Math.min(162,w*.78);
    b.style.width = w+'px';
    b.style.height = h+'px';
    b.style.left = Math.round(clamp(point[0]-w/2,4,app.width-w-4))+'px';
    b.style.top = Math.round(clamp(point[1]-18,4,app.height-h-4))+'px';
  }

  row(n,i) {
    return `<li><button data-sticky="${i}" type="button"><span class="paper-chip" style="background:${colors[n.color]}"></span><span class="w">${esc(n.body.slice(0,100))}</span><span class="n">${esc(this.r.pageName(n.page))}</span></button></li>`;
  }
}
