import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NeuTTS, decodeClip, passages } from '../js/study/neutts.js';
import { Narrator } from '../js/study/speech.js';

const fakeKey='k'.repeat(32);
const next=()=>new Promise(resolve=>setImmediate(resolve));

function packet(cues) {
  const header=new TextEncoder().encode(JSON.stringify(cues));
  const bytes=new Uint8Array(header.length+7);
  new DataView(bytes.buffer).setUint32(0,header.length);
  bytes.set(header,4);
  bytes.set([73,68,51],4+header.length);
  return bytes.buffer;
}

test('written timings group Mandarin syllables, retaining original UTF-16 offsets',()=>{
  const clip=decodeClip(packet([[2,3,0,.2],[3,4,.2,.4],[5,8,.6,.9]]),'😀阳光 100');
  assert.deepEqual(clip.words,[{from:2,to:4,start:0,end:.4},{from:5,to:8,start:.6,end:.9}]);
  assert.equal(clip.audio.type,'audio/mpeg');
  assert.throws(()=>decodeClip(packet([[0,10,0,1]]),'阳光'));
  assert.throws(()=>decodeClip(packet([[0,1,1,.5]]),'阳光'));
});

test('long passages preserve source offsets without splitting a surrogate pair',()=>{
  const value='风'.repeat(63)+'😀窗外。'+'Hello to the ocean. '.repeat(26);
  const pieces=passages(value);
  assert.equal(pieces.map(p=>p.text).join(''),value);
  for (const p of pieces) {
    assert.ok(p.text.length<=140 && !/[\uD800-\uDBFF]$/.test(p.text));
    assert.equal(value.slice(p.offset,p.offset+p.text.length),p.text);
  }
});

function harness() {
  const local=[], updates=[];
  const guide={enabled:true,mode:'1',value:'阳光',prefs:{speechRate:120},r:{meta:{}},
    desk:{invalidate(){},moving:()=>false,ui:{toast(){}}},play(){},step(){},
    updateSpeech(){ updates.push(speech.range) }};
  const speech=new Narrator(guide,{
    getVoices:()=>[{voiceURI:'local',localService:true,lang:'zh-CN'}],
    cancel(){},speak(utter){ local.push(utter) }
  },class { constructor(text){ this.text=text } });
  return {speech,guide,local,updates};
}

test('local by default, check contains no passage, failures disable remote for subsequent lines',async()=>{
  const {speech,local,guide}=harness();
  const calls=[];
  speech.remote=new NeuTTS(async(path,key,data)=>{
    calls.push([path,data]);
    if (path==='speech') throw new Error('quota');
  });
  speech.toggle();
  assert.equal(local.length,1);
  speech.stop();
  assert.deepEqual(calls,[]);
  await speech.remote.connect(fakeKey);
  assert.deepEqual(calls,[['check',{}]]);
  speech.toggle();
  await next();
  assert.equal(speech.remote.connected,false);
  assert.equal(local[1].text,'阳光');
  guide.value='清晨';
  speech.read();
  assert.equal(local[2].text,'清晨');
  assert.equal(calls.length,2);
  speech.stop();
});

test('prefetch failure resumes at the unplayed part, local cues still address the whole page',async()=>{
  const {speech,local,guide,updates}=harness();
  guide.value='云'.repeat(64)+'清晨';
  speech.remote=new NeuTTS(async(path,key,body)=>{
    if (body.text==='清晨') throw new Error('unavailable');
    return {};
  },async(clip,rate,signal,change)=>{ assert.equal(rate,1.2); change([0,1]) });
  await speech.remote.connect(fakeKey);
  speech.toggle();
  await next();
  assert.ok(updates.some(r=>r?.[1]===1));
  assert.equal(local[0].text,'清晨');
  local[0].onboundary({charIndex:0,charLength:1});
  assert.deepEqual(speech.range,[64,66]);
  speech.stop();
});

test('jumping cancels stale responses and stopping prevents stale highlights',async()=>{
  const {speech,local,guide}=harness();
  const pending=[];
  speech.remote=new NeuTTS((path,key,body,signal)=>path==='check'?1:
    new Promise(resolve=>pending.push({resolve,signal})),async(clip,rate,signal,change)=>change([0,2]));
  await speech.remote.connect(fakeKey);
  speech.toggle();
  guide.value='夜晚';
  speech.read();
  assert.equal(pending[0].signal.aborted,true);
  speech.stop();
  for (const part of pending) part.resolve({});
  await next();
  assert.equal(speech.running,false);
  assert.equal(speech.range,null);
  assert.equal(local.length,0);
  assert.equal(speech.timer,undefined);
});

test('blank left leaf advances to visible chapter, image-only PDF stays manual',()=>{
  const {speech,guide}=harness();
  guide.value='';
  guide.r.meta.text={};
  guide.text={lines:[]};
  guide.page=2;
  guide.desk.visible=()=>[2,3];
  let turns=0;
  guide.turn=()=>turns++;
  speech.toggle();
  assert.equal(turns,1);
  guide.r.meta.text=null;
  speech.read();
  assert.equal(turns,1);
  assert.equal(speech.running,false);
});
