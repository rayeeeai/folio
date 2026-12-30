import { tr, zh } from '../i18n.js';
import { NeuTTS } from './neutts.js';
// The fallback may only select voices reported by the browser as local.
export function chooseVoice(voices,uri,text,lang='') {
  const local=voices.filter(v=>v.localService);
  const picked=uri && local.find(v=>v.voiceURI===uri);
  if (picked) return picked;
  const han=/\p{Script=Han}/u.test(text), kana=/[\u3040-\u30ff]/u.test(text);
  const latin=/[a-z]{3}/i.test(text);
  const target=kana?'ja':han && !lang.startsWith('ja')?'zh':latin && /^(zh|ja|ko)/.test(lang)?'en':lang || 'en';
  const match=local.filter(v=>v.lang.split(/[-_]/)[0]===target.split(/[-_]/)[0]);
  return match.find(v=>v.default) || match.find(v=>v.lang==='zh-CN' && /Tingting|Ting-Ting|Xiaoxiao|Meijia|普通话/i.test(v.name)) ||
    match.find(v=>v.lang==='zh-CN') || match[0];
}

export function spokenRange(text,index,length,segments) {
  const word=segments?.containing(index);
  if (word?.isWordLike) return [word.index,word.index+word.segment.length];
  return length>0 ? [index,Math.min(text.length,index+length)] : null;
}

export class Narrator {
  constructor(guide,engine=globalThis.speechSynthesis,Utterance=globalThis.SpeechSynthesisUtterance) {
    this.g=guide;
    this.remote=new NeuTTS();
    this.engine=engine;
    this.Utterance=Utterance;
    this.running=false;
    this.voices();
  }
  voices() { return this.engine?.getVoices().filter(v=>v.localService) || [] }
  notify() {
    this.g.desk.invalidate();
    this.g.updateSpeech();
    if (this.g.mode==='fixed') this.g.desk.layer.strip();
  }
  cancel() {
    clearTimeout(this.timer);
    this.job?.abort();
    this.job=null;
    const active=this.utterance;
    this.utterance=this.range=null;
    if (active) this.engine.cancel();
  }
  stop(message) {
    this.cancel();
    this.running=false;
    this.notify();
    if (message) this.g.desk.ui.toast(message,4200);
  }
  toggle() {
    const g=this.g;
    if (this.running) return this.stop();
    if (!this.remote.connected && (!this.Utterance || !this.engine)) return this.stop(tr('Read aloud is unavailable in this browser'));
    if (!this.remote.connected && !this.voices().length) return this.stop(tr('No local voice available. Install a system voice and try again.'));
    if (!g.mode) g.set('sentence');
    if (!g.enabled) return;
    g.play(false);
    this.running=true;
    this.notify();
    this.read();
  }
  read() {
    this.cancel();
    if (!this.running) return;
    const g=this.g;
    if (g.loading) return;
    if (!g.value) {
      // A typeset spread can start with a blank verso before the chapter.
      if (g.r.meta.text && g.text && !g.text.lines.length && g.desk.visible().includes(g.page+1))
        return g.turn(1);
      return this.stop(tr('No readable text here. Choose a line to continue.'));
    }
    const lang=g.r.meta.text?.lang || '';
    const supported=!/[\u3040-\u30ff\uac00-\ud7af]/.test(g.value) &&
      (!lang || /^(zh|en)\b/i.test(lang) || (/\p{Script=Han}/u.test(g.value) && !/^ja/.test(lang)));
    if (this.remote.connected && supported) {
      const job=this.job=new AbortController();
      let offset=0;
      this.range=null;
      this.notify();
      this.remote.read(g.value,g.prefs.speechRate/100,job.signal,range=>{
        if (this.job!==job) return;
        this.range=range;
        this.notify();
      },pos=>{ offset=pos }).then(()=>{
        if (this.job!==job) return;
        this.job=null;
        this.advance();
      }).catch(()=>{
        if (this.job!==job) return;
        this.cancel();
        this.remote.disconnect();
        this.notify();
        g.desk.ui.toast(tr('NeuTTS disconnected. Trying the local voice.'),4200);
        this.local(offset);
      });
    } else this.local(0);
  }
  local(offset) {
    const g=this.g, text=g.value.slice(offset);
    if (!this.Utterance || !this.engine) return this.stop(tr('Read aloud is unavailable in this browser'));
    const voice=chooseVoice(this.voices(),g.prefs.voice,text,g.r.meta.text?.lang);
    if (!voice) return this.stop(tr('Choose a local voice for this language in Reading tools'));
    const utter=this.utterance=new this.Utterance(text);
    utter.voice=voice;
    utter.lang=voice.lang;
    utter.rate=g.prefs.speechRate/100;
    const segments=typeof Intl.Segmenter==='function' ? new Intl.Segmenter(undefined,{granularity:'word'}).segment(text) : null;
    utter.onboundary=e=>{
      if (this.utterance!==utter || e.name==='sentence') return;
      this.range=spokenRange(text,e.charIndex,e.charLength,segments)?.map(x=>x+offset) || null;
      this.notify();
    };
    utter.onend=()=>{
      if (this.utterance!==utter) return;
      this.utterance=null;
      this.advance();
    };
    utter.onerror=()=>{
      if (this.utterance===utter) this.stop(tr('Could not read this line. Try a different local voice.'));
    };
    try { this.engine.speak(utter) }
    catch { this.stop(tr('Speech could not start in this browser')) }
  }
  advance() {
    const g=this.g;
    this.range=null;
    this.notify();
    if (!g.enabled || g.desk.moving() || g.desk.ui.panelMode) return this.stop();
    this.timer=setTimeout(()=>{
      if (!this.running || !g.enabled || g.desk.moving()) return this.stop();
      g.step(1);
    },65);
  }
}
