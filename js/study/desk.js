import { tr, zh, language } from '../i18n.js';
import { $, fill, slider, esc } from '../ui-common.js';
import { ICON } from '../icons.js';
import { putBook } from '../store.js';
import { LIGHTS } from '../lighting.js';
import { PageLayer } from './layer.js';
import { readingText } from './flow.js';
import { Guide, modes } from './guide.js';
import { Stickies } from './notes.js';
import { Companion } from './compare.js';
import { progress, dayKey } from './units.js';

const switches = { still:'Reduce motion', steady:'Steady light', matte:'Matte paper', opaque:'Hide reverse print' };
const defaults = { info:false, style:'marker', fade:false, voice:'', speechRate:100, skipMargins:true, skipLabels:true, keywords:true, figures:true, dense:false, still:matchMedia('(prefers-reduced-motion: reduce)').matches, steady:false, matte:false, opaque:false, shade:70, tint:0, rate:240, mode:'1', rooms:true };
const load = (key) => {
  try { return JSON.parse(localStorage.getItem('folio.'+key)) || {} } catch { return {} }
};
function save(key,value) {
  try { localStorage.setItem('folio.'+key,JSON.stringify(value)) } catch { /* private storage */ }
}
const toggle = (key,name,on) => `<div class="line"><span>${name}</span><button type="button" class="switch" role="switch" aria-checked="${!!on}" aria-label="${name}" data-option="${key}"></button></div>`;
const action = (key,name,icon) => `<button class="desk-action" data-action="${key}">${ICON[icon]}${name}${ICON.right}</button>`;
const min = value => (value ? Math.max(1,Math.round(value/60)) : 0) + (zh ? ' 分钟' : ' min');

export class Desk {
  constructor(app) {
    this.app = app;
    this.r = app.reader;
    this.ui = app.ui;
    this.prefs = {...defaults,...load('study')};
    this.prefs.shade = Math.round(this.prefs.shade/5)*5;
    this.stats = load('readingDays');
    this.notes = new Stickies(this);
    this.guide = new Guide(this);
    this.compare = new Companion(this);
    this.layer = new PageLayer(this);
    globalThis.speechSynthesis?.addEventListener('voiceschanged',()=>this.listVoices());
    this.savePrefs();
    $('study-btn').onclick = ()=>this.panel();
    $('new-note').onclick = ()=>this.notes.create();

    $('read-progress').onclick = ()=>this.panel();
    $('panel-body').addEventListener('click',e=>this.action(e));
    $('panel-body').addEventListener('input',e=>{
      if (this.ui.panelMode !== 'study') return;
      if (e.target.id === 'focus-terms') {
        this.r.meta.focusTerms = e.target.value;
        this.layer.strip();
        this.invalidate();
        this.saveSoon();
        return;
      }
      if (e.target.id==='voice-choice') {
        this.prefs.voice=e.target.value;
        this.savePrefs();
        return;
      }
      if (!e.target.matches('input[type=range]')) return;
      if (e.target.id==='bookmark-offset') {
        const flag=this.r.flags.find(f=>f.spread===this.r.s);
        if (flag) this.r.placeBookmark(flag.front,+e.target.value/100);
        fill(e.target);
        $('bookmark-value').textContent=e.target.value+'%';
        return;
      }
      const k = e.target.dataset.k;
      this.prefs[k] = +e.target.value;
      fill(e.target);
      this.savePrefs();
      this.guide.schedule();
      this.invalidate();
      $(k+'-label').textContent = e.target.value + (k==='rate'?(zh ? ' / 分钟' : ' / min'):'%');
    });
    const activity = ()=>{ this.activeUntil = Date.now()+120000 };
    for (const type of ['pointerdown','keydown','wheel']) document.addEventListener(type,activity,{passive:true});
    setInterval(()=>this.tick(),1000);
    const flush = ()=>{
      this.saveTime();
      if (this.open) {
        this.roomChanged();
        this.save();
      }
      if (this.compare.meta) this.save(this.compare.meta);
    };
    document.addEventListener('visibilitychange',()=>{ if(document.hidden) flush(); else activity() });
    window.addEventListener('pagehide',flush);
    for (const type of ['click','input']) $('light-pop').addEventListener(type,()=>this.roomChanged());
  }

  get open() { return this.r.active && this.r.phase !== 'closing' }
  moving() { return this.r.phase !== 'reading' || this.r.fan || this.r.flights.length || this.r.held }
  visible() {
    const r = this.r;
    if (r.solo) return [r.pageHere()];
    const {left,right} = r.spreadPages();
    return (r.meta.rtl ? [right,left] : [left,right]).filter(Boolean);
  }
  here() {
    const pages = this.visible();
    return pages.includes(this.current) ? this.current : pages[0] || this.r.pageHere();
  }
  savePrefs() {
    save('study',this.prefs);
    document.body.toggleAttribute('data-still',this.prefs.still);
  }
  save(meta = this.r.meta) {
    if (!meta) return;
    putBook(meta).catch(()=>this.ui.toast(tr('Could not save reading changes'),4000));
  }
  saveSoon() {
    clearTimeout(this.saveTimer);
    const meta = this.r.meta;
    this.saveTimer = setTimeout(()=>this.save(meta),450);
  }
  invalidate() { this.overlayDirty = true }

  roomChanged() {
    if (!this.open || !this.prefs.rooms) return;
    this.r.meta.room = {theme:this.app.theme,light:structuredClone(this.app.lighting.store)};
    this.saveSoon();
  }
  applyRoom(room) {
    if (!room?.light) return;
    const L = this.app.lighting, from = room.light;
    if (L.room && L.room !== from.room) L.toggle(L.room,false);
    for (const [id,s] of Object.entries(L.store.settings)) {
      const data = from.settings?.[id];
      if (!data) continue;
      for (const k of Object.keys(s)) if (typeof data[k] === typeof s[k]) s[k] = data[k];
      if (L.sources[id]) L.sources[id].applySettings(s);
    }
    L.daylight = from.day;
    L.dark = from.dark;
    if (Object.hasOwn(LIGHTS,from.choice)) L.setChoice(from.choice);
    if (Object.hasOwn(LIGHTS,from.room) && from.room !== 'candle') {
      L.toggle(from.room,true);
      L.stand(L.source(from.room));
    }
    if (['light','dark','color'].includes(room.theme)) this.app.setWall(room.theme);
    this.ui.syncLight(L);
  }

  start(at) {
    this.layer.reset();
    this.activeUntil = Date.now()+120000;
    this.started = Date.now();
    $('read-progress').textContent = '…';
    this.progress = null;
    this.current = at;
    this.pending = at;
    this.elapsed = 0;
    this.lastPages = '';
    const m = this.r.meta;
    this.resume = at == null && (!m.readProgress || m.readSpot?.page===m.readProgress.page) ? m.readSpot : null;
    if (at==null && !this.resume && m.readProgress && m.readProgress.pages===m.pages) this.current = m.readProgress.page;
    this.flash = null;
    this.lastPage = 0;
    this.guide.loading = false;
    this.guide.ranges = null;
    this.guide.page = null;
    if (this.prefs.rooms) {
      this.shelfRoom ||= {theme:this.app.theme,light:structuredClone(this.app.lighting.store)};
      this.applyRoom(m.room);
    }
    this.invalidate();
  }

  end() {
    this.layer.reset();
    this.notes.fold();
    this.notes.pending = null;
    this.guide.set(null);
    this.guide.speech.remote.disconnect();
    this.guide.controls.hidden = true;
    this.compare.close();
    this.roomChanged();
    clearTimeout(this.saveTimer);
    this.saveTime();
    this.save();
    this.applyRoom(this.shelfRoom);
    this.shelfRoom = null;
    this.notes.paint([]);
    this.flash = this.resume = null;
    this.ui.closePanel();
  }

  remember(page,y,offset) {
    this.current = page;
    this.flash = this.resume = null;
    if (this.r.finger && this.guide.mode && this.guide.page === page) {
      this.r.finger = this.r.jumpLanded = null;
      this.r.syncFinger();
      this.r.saveSpread();
    }
    if (!this.r.finger) {
      const g = this.guide;
      const fraction = g.mode && g.list.length ? (g.index+1)/g.list.length : undefined;
      this.r.meta.readSpot = {page,y,offset,fraction};
      this.saveSoon();
    }
    this.updateProgress();
  }
  toPage(page) {
    if (this.moving()) return;
    this.pending = page;
    this.r.goToPage(page);
    this.invalidate();
  }

  tick() {
    if (!this.open || this.moving() || document.hidden || this.ui.panelMode ||
        (!this.guide.auto && !this.guide.speech.running && Date.now()>this.activeUntil)) return;
    this.elapsed++;
    const key = dayKey();
    this.stats[key] = (this.stats[key] || 0) + 1;
    if (this.elapsed % 15 === 0) {
      this.saveTime();
      this.updateProgress();
      this.saveSoon();
    }
  }
  saveTime() {
    save('readingDays',this.stats);
    if (!this.open || !this.elapsed) return;
    const m = this.r.meta;
    m.readSeconds = (m.readSeconds || 0) + this.elapsed;
    this.elapsed = 0;
  }

  localize() {
    this.guide.localize();
    this.compare.localize();
    this.layer.refresh();
    if (this.open && this.progress) this.progressLabel();
  }

  updateProgress() {
    const m = this.r.meta;
    if (!m) return;
    const guide = this.guide;
    const page = this.here();
    const saved = m.readSpot?.page===page ? m.readSpot.fraction : undefined;
    const frac = guide.mode && guide.page === page && guide.list.length ? (guide.index+1)/guide.list.length : saved ?? 1;
    const pace = m.pace || 75;
    this.progress = progress(m,page,frac,pace);
    const {percent} = this.progress;
    if (!this.r.finger && !guide.loading && page) m.readProgress = {page,percent,pages:m.pages};
    this.progressLabel();
    if (this.ui.panelMode === 'study') this.statsPanel();
  }
  progressLabel() {
    const {percent,total,chapter} = this.progress;
    $('read-progress').textContent = zh
      ? `${percent}%  ·  ${chapter == null ? '全书' : '本章'}剩余 ${chapter ?? total} 分钟`
      : `${percent}%  ·  ${chapter ?? total} min ${chapter == null?'left':'in chapter'}`;
    $('read-progress').title = tr('Estimated time remaining');
  }

  statsPanel() {
    const box = $('desk-stats');
    if (!box) return;
    const days = [];
    for (let i=6; i>=0; i--) {
      const d = new Date();
      d.setDate(d.getDate()-i);
      days.push({ name:d.toLocaleDateString(language,{weekday:'short'}), seconds:this.stats[dayKey(d)] || 0 });
    }
    const max = Math.max(60,...days.map(d=>d.seconds));
    const p = this.progress;
    box.innerHTML = `${this.open && p ? `<div class="line"><b>${zh ? `已读 ${p.percent}%` : `${p.percent}% read`}</b><small>${zh ? `全书还需约 ${p.total} 分钟` : `~${p.total} min left in book`}</small></div>
      <div class="meter"><i style="width:${p.percent}%"></i></div><div class="line quiet">${p.chapter==null ? '' : zh ? `本章还需约 ${p.chapter} 分钟` : `~${p.chapter} min left in chapter`}<span>${min((this.r.meta.readSeconds||0)+this.elapsed)}${zh ? '（本书）' : ' in this book'}</span></div>` : ''}
      <div class="line"><b>${min(days[6].seconds)}${zh ? '（今天）' : ' today'}</b><small>${min(days.reduce((s,d)=>s+d.seconds,0))}${zh ? '（近七天）' : ' in 7 days'}</small></div>
      <div class="week">${days.map(d=>`<div title="${d.name} · ${min(d.seconds)}"><i style="height:${2+34*d.seconds/max}px"></i>${d.name}</div>`).join('')}</div>`;
  }

  // Called after the camera has settled for a frame. A mask update by itself
  // never invalidates the WebGL scene.
  frame(busy) {
    if (!this.open) return;
    const g = this.guide, r = this.r;
    if (this.moving()) {
      if (!this.inMotion) {
        this.inMotion = true;
        g.clear();
        this.notes.paint([]);
        this.layer.paint([]);
      }
      return;
    }
    const need = this.inMotion || this.overlayDirty || busy || this.flash || !this.lastPages;
    if (!need) return;
    this.inMotion = this.overlayDirty = false;
    const pages = this.visible();
    const key = pages.join(',');
    if (!pages.length) {
      if (g.mode) g.set(null);
      this.lastPages = 'end';
      this.layer.paint([]);
      this.notes.paint([]);
      return;
    }
    const changed = key !== this.lastPages;
    if (changed || this.pending) {
      const page = pages.includes(this.pending) ? this.pending :
        pages.includes(this.resume?.page) ? this.resume.page :
        pages.includes(this.current) ? this.current :
        g.nextPage < 0 ? pages.at(-1) : pages[0];
      if (page) {
        this.current = page;
        if (this.resume?.page === page && !g.mode) {
          const spot = this.resume;
          if (!r.text.doc) return;
          const t = readingText(r.text.words(page),this.prefs.skipLabels,this.prefs.skipMargins);
          if (!t && r.text.asked.has(page)) {
            if (this.waiting !== r.text) {
              this.waiting = r.text;
              r.text.words(page,()=>this.invalidate());
            }
            return;
          }
          const line = t?.lines.find(l=>spot.offset != null && l.a<=spot.offset && l.b>spot.offset) ||
            t?.lines.reduce((best,l)=>!best || Math.abs(l.base-spot.y)<Math.abs(best.base-spot.y)?l:best,null);
          if (line) {
            g.page = page;
            g.ranges = [line];
            g.list = [];
            this.flash = performance.now()+2400;
          }
        } else if (changed) this.flash = null;
        this.resume = this.pending = null;
        this.lastPages = key;
        if (g.mode) g.select(page,g.nextPage<0);
        this.updateProgress();
      }
    }

    const now = performance.now();
    if (this.current !== this.lastPage) {
      const m = r.meta, dt = (Date.now()-this.started)/1000;
      if (this.lastPage && Math.abs(this.current-this.lastPage)<=2 && dt>6 && dt<150) {
        const seconds = dt / Math.abs(this.current-this.lastPage);
        m.pace = m.pace ? .75*m.pace+.25*seconds : seconds;
      }
      this.started = Date.now();
      this.lastPage = this.current;
      if (this.compare.meta) this.compare.follow(this.current);
    }
    this.layer.paint(pages);
    this.notes.paint(pages);
    if (this.flash && now >= this.flash) this.flash = null;
    if (this.flash) g.paint(Math.min(.35,(this.flash-now)/2000));
    else if (g.enabled) g.paint();
    else if (!g.mask.hidden) g.clear();
  }

  panel() {
    if (this.ui.panelMode === 'study') return this.ui.closePanel();
    const speech=this.guide.speech;
    const wasSpeaking=speech.running;
    if (wasSpeaking) speech.stop();
    const prefs = this.prefs;
    const range = (k,name,min,max,step) => `<div class="line"><span>${name}</span><span class="quiet" id="${k}-label">${prefs[k]}${k==='rate'?(zh ? ' / 分钟' : ' / min'):'%'}</span></div>
      ${slider({k,min,max,step,value:prefs[k],name})}`;
    const flag = this.open && this.r.flags.find(f=>f.spread===this.r.s);
    const spread = this.open && this.r.spreadPages();
    const body = this.ui.openPanel('study',tr('Reading tools'),`<div class="study-tools">
      <section class="info-settings">
        ${toggle('info',tr('Info Highlight'),prefs.info)}
        <div class="ink-choices" role="group" aria-label="${tr("Highlight style")}">
          <button data-style-ink="marker"><i><mark>${zh?'阅读':'Read'}</mark></i>${tr("Marker")}</button>
          <button data-style-ink="contrast"><i><span>${zh?'阅读':'Re'}</span>${zh?'时':'ad'}</i>${tr("Contrast")}</button>
          <button data-style-ink="starts"><i><b>${zh?'阅读':'Re'}</b>${zh?'者':'ad'}</i>${tr("Word starts")}</button>
        </div>
        <p class="quiet" id="ink-help"></p>
        <details><summary class="quiet">${tr("Words, numbers and custom terms")}</summary>
        ${toggle('keywords',tr('Key terms'),prefs.keywords)}
        ${toggle('figures',tr('Numbers and dates'),prefs.figures)}
        ${toggle('dense',tr('More keywords'),prefs.dense)}
        ${this.open ? `<label for="focus-terms">${tr("Terms in this book")}</label>
        <input id="focus-terms" type="text" autocomplete="off" maxlength="500" placeholder="${tr("e.g. ocean, 潮汐")}" value="${esc(this.r.meta.focusTerms||'')}">
        <p class="quiet">${tr("Separate terms with commas. Press I to toggle while reading.")}</p>` : `<p class="quiet">${tr("Open a book to add your own terms. Press I while reading to toggle.")}</p>`}</details>
      </section>
      ${this.open ? `<section><h3>${tr("Focus")}</h3><div class="guide-types">
      ${Object.entries(modes).map(([key,name])=>`<button data-mode="${key}" aria-pressed="${this.guide.mode===key}">${tr(name)}</button>`).join('')}
      </div><div class="line">
        <button class="btn" data-action="off" ${!this.guide.mode?'disabled':''}>${tr("Off")}</button>
        <div class="shade-options">${[tr('Charcoal'),tr('Parchment'),tr('Pine')].map((name,i)=>`<button aria-label="${name}" title="${name}" data-tint="${i}" aria-pressed="${prefs.tint===i}"></button>`).join('')}</div></div>
        ${toggle('fade',tr('Fade surrounding text'),prefs.fade)}
        ${toggle('skipMargins',tr('Skip headers, footers and notes'),prefs.skipMargins)}
        ${toggle('skipLabels',tr('Skip diagram labels'),prefs.skipLabels)}
        ${range('shade',tr('Mask opacity'),10,100,5)}
        ${range('rate',tr('Auto advance · words or characters'),80,600,10)}
        <p class="quiet">${tr("Tap a line or drag to follow it. Use ↑ ↓ to step, Space to pause or play.")}</p>
      </section>
      ${this.open ? `<section class="speech-settings">
        <button class="btn" data-action="speak">${wasSpeaking?tr('Read again'):tr('Read aloud')} <small>V</small></button>
        <details><summary class="quiet">${tr("Voice and speed")}</summary>
          <label for="voice-choice">${tr("Local voice")}</label>
          <select id="voice-choice"></select>
          ${range('speechRate',tr('Speech speed'),60,180,10)}
          <p class="quiet">${tr("Tap a line to replay it. Opening settings stops speech.")}</p>
          <div id="neutts">
            <div class="line"><strong>NeuTTS Mini 1</strong><span id="tts-state" role="status" class="quiet"></span></div>
            <p class="quiet">${tr("Optional SSH tunnel · 127.0.0.1:18765. Connecting sends no text. Reading sends short passages to your server until you close this book. Check your data plan first.")}</p>
            <label for="tts-speaker">${tr('Mandarin voice')}</label>
            <select id="tts-speaker">
              <option value="lin">Lin</option><option value="wei">Wei</option><option value="jun">Jun</option>
            </select>
            <input id="tts-key" type="password" aria-label="${tr('Folio access key')}" placeholder="${tr('Folio access key')}" autocomplete="off" maxlength="128" spellcheck="false">
            <button class="btn" type="button" id="tts-connect"></button>
            <p class="quiet" id="tts-error" role="alert" hidden></p>
          </div>
        </details></section>` : ''}
      ${flag ? `<section><h3>${tr("Bookmark position")}</h3>
        <div class="flag-sides">${[tr('Left page'),tr('Right page')].map((name,i)=>`<button data-side="${i}" aria-pressed="${flag.front===!!i}" ${(i?spread.right:spread.left) && (i || this.r.s>0)?'':'disabled'}>${name}</button>`).join('')}</div>
        <div class="line"><span>${tr("Distance from spine")}</span><span id="bookmark-value">${Math.round(flag.u*100)}%</span></div>
        ${slider({k:'bookmark',min:6,max:94,step:1,value:Math.round(flag.u*100),name:tr('Distance from spine')}).replace('<input ','<input id="bookmark-offset" ')}
        <p class="quiet">${tr("Drag the red bookmark along the top of either page.")}</p></section>` : ''}
      <section>${action('note',tr('Add a sticky note'),'note')}${action('compare',this.compare.meta?tr('Change reference'):tr('Read side by side'),'compare')}</section>` : ''}
      <section>${toggle('calm',tr('Low stimulation'),Object.keys(switches).every(k=>prefs[k]))}
        <details><summary class="quiet">${tr("Motion, light and paper")}</summary>${Object.entries(switches).map(([k,n])=>toggle(k,tr(n),prefs[k])).join('')}</details>
        ${toggle('rooms',tr('Remember lighting per book'),prefs.rooms)}</section>
      <section id="desk-stats"></section></div>`);
    this.statsPanel();
    this.inkStyle();
    this.listVoices();
    if (this.open) this.speechPanel(speech.remote);
  }

  speechPanel(remote) {
    const button=$('tts-connect'), key=$('tts-key'), status=$('tts-state'), error=$('tts-error');
    const voices=$('tts-speaker');
    voices.value=remote.speaker;
    voices.onchange=()=>{ remote.speaker=voices.value };
    const render=()=>{
      key.hidden=remote.connected;
      status.textContent=remote.connected ? tr('Connected · this book') : tr('On device');
      button.textContent=remote.connected ? tr('Disconnect') : tr('Connect and use for this book');
      button.disabled=false;
    };
    render();
    button.onclick=async()=>{
      error.hidden=true;
      if (remote.connected) {
        remote.disconnect();
        return render();
      }
      button.disabled=true;
      status.textContent=tr('Connecting…');
      const attempt=remote.connect(key.value.trim());
      key.value='';
      try {
        await attempt;
        if (!button.isConnected || this.ui.panelMode!=='study') remote.disconnect();
      } catch {
        error.hidden=false;
        error.textContent=tr('Check the SSH tunnel, access key and quota. Local reading remains selected.');
      }
      render();
    };
  }
  listVoices() {
    const select=$('voice-choice');
    if (!select) return;
    const voices=this.guide.speech.voices();
    select.replaceChildren(new Option(voices.length?tr('Automatic · on device'):tr('No local voices available'),''),
      ...voices.map(v=>new Option(v.name+' · '+v.lang,v.voiceURI)));
    if (voices.some(v=>v.voiceURI===this.prefs.voice)) select.value=this.prefs.voice;
  }
  inkStyle() {
    for (const b of $('panel-body').querySelectorAll('[data-style-ink]')) b.setAttribute('aria-pressed',String(b.dataset.styleInk===this.prefs.style));
    $('ink-help').textContent={
      marker:tr('Color key terms, numbers and your own words.'),
      contrast:tr('Keep key phrases dark and soften surrounding words.'),
      starts:tr('Emphasize word beginnings. Short Chinese words stay together.')
    }[this.prefs.style];
  }
  action(e) {
    if (this.ui.panelMode !== 'study') return;
    const b = e.target.closest('button');
    if (!b) return;
    const {option,action,mode,tint} = b.dataset;
    const p = this.prefs;
    if (b.dataset.styleInk) {
      p.style=b.dataset.styleInk;
      p.info=true;
      b.closest('section').querySelector('[data-option="info"]').setAttribute('aria-checked','true');
      this.inkStyle();
      this.savePrefs();
      this.layer.strip();
      this.invalidate();
      return;
    }
    if (action==='speak') {
      this.ui.closePanel();
      this.guide.speech.toggle();
      return;
    }
    if (b.dataset.side != null) {
      this.r.placeBookmark(!!Number(b.dataset.side),+$('bookmark-offset').value/100);
      for (const el of b.parentElement.children) el.setAttribute('aria-pressed',String(b===el));
      return;
    }
    if (option) {
      const value = b.getAttribute('aria-checked') !== 'true';
      if (option === 'calm') for (const k of Object.keys(switches)) p[k] = value;
      else p[option] = value;
      for (const el of $('panel-body').querySelectorAll('[data-option]')) {
        const k = el.dataset.option;
        el.setAttribute('aria-checked', String(k==='calm' ? Object.keys(switches).every(key=>p[key]) : p[k]));
      }
      if ((option==='skipLabels' || option==='skipMargins') && this.guide.mode) this.guide.select(this.here());
      if (option==='rooms') {
        if (!value) this.shelfRoom = null;
        else this.roomChanged();
      }
      this.savePrefs();
      if (this.open && (option==='calm' || option in switches)) this.r.applyPaper();
      this.layer.strip();
      this.invalidate();
      this.app.invalidate();
    }
    if (tint != null) {
      p.tint = Number(tint);
      for (const el of $('panel-body').querySelectorAll('[data-tint]')) el.setAttribute('aria-pressed',String(el===b));
      this.savePrefs();
      this.invalidate();
    }
    if (action === 'compare') return this.compare.choose();
    if (action === 'note') this.notes.create();
    if (action === 'off' || mode) {
      this.ui.closePanel();
      this.guide.set(mode || null);
      if (!mode) this.ui.pokeChrome();
    }
  }

  key(e) {
    if (!this.open || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (this.notes.current) {
      if (e.key === 'Escape') this.notes.fold();
      return e.key === 'Escape';
    }
    if (this.ui.panelMode || this.ui.popped || e.target.matches?.('input,textarea,select')) return false;
    if (e.target.matches?.('button,a') && e.key===' ' && e.target.matches(':focus-visible')) return false;
    if (e.key === 'Escape' && this.compare.url) this.compare.closeWeb();
    else if (e.key === 'i') {
      this.prefs.info = !this.prefs.info;
      this.savePrefs();
      this.layer.strip();
      this.invalidate();
      this.ui.toast(this.prefs.info ? tr('Info Highlight on') : tr('Info Highlight off'),1300);
    }
    else if (e.key === 'v') this.guide.speech.toggle();
    else if (e.key === 'f') this.guide.set(this.guide.mode ? null : this.prefs.mode);
    else if (e.key === 'n') this.notes.create();
    else if (e.key === 'd') this.compare.choose();
    else if (e.key === 'Escape' && this.guide.mode) this.guide.set(null);
    else if (e.key === 'Escape' && this.compare.meta) this.compare.close();
    else if (!this.guide.enabled) return false;
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') this.guide.step(e.key==='ArrowUp'?-1:1);
    else if (e.key === ' ' && this.guide.speech.running) this.guide.speech.stop();
    else if (e.key === ' ') this.guide.play(!this.guide.auto);
    else return false;
    return true;
  }
}
