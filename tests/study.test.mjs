import { test } from 'node:test';
import assert from 'node:assert/strict';
import { units, progress, delay, relocate } from '../js/study/units.js';
import { signals, webUrl, visibleUrls, linkRect } from '../js/study/signals.js';

import { readingText, needsPictureBounds, pictureBounds } from '../js/study/flow.js';
import { flagPlace, relay } from '../js/leaves.js';

function page(...rows) {
  let str = '';
  const lines = rows.map((row,i)=>{
    const a = str.length;
    str += row+'\n';
    return {a,b:str.length-1,x0:.1,x1:.9,h:.02,base:i*.03,pitch:.03};
  });
  return {str,lines};
}

test('three lines keep the first and last visible without dropping a step',()=>{
  const t = page('alpha','beta','gamma','delta');
  const u = units(t,'3');
  assert.equal(u.length,4);
  assert.equal(t.str.slice(u[0].from,u[0].to),'alpha\nbeta\ngamma');
  assert.equal(t.str.slice(u[3].from,u[3].to),'beta\ngamma\ndelta');
  assert.equal(units(t,'5')[0].to,u[3].b);
  assert.deepEqual(units(page(''),'1'),[]);
});

test('sentence marks span lines and preserve closing quotes and decimals',()=>{
  const t = page('他说：“我们看','到了海。”潮高3.2米！Next.');
  assert.deepEqual(units(t,'sentence').map(u=>t.str.slice(u.a,u.b)),['他说：“我们看\n到了海。”','潮高3.2米！','Next.']);
  t.lines[1].base = .13;
  assert.equal(units(t,'paragraph').length,2);
});

test('pace respects punctuation and multilingual text',()=>{
  assert.equal(delay('海水很蓝',240),1000);
  assert.equal(delay('A still blue sea.',240),1430);
  assert.ok(delay('一二三四，五六七八。',240)>delay('一二三四五六七八',240));
});

test('partial pages, chapter boundaries and reverse reading order',()=>{
  const m = {pages:10,outline:[{page:1},{page:5}]};
  assert.deepEqual(progress(m,3,.5,60),{percent:25,total:8,chapter:2});
  assert.equal(progress(m,4,1,60).chapter,null);
  assert.equal(progress({...m,rtl:true},8,.5,60).percent,25);
  assert.equal(progress({...m,rtl:true},1,1,60).total,0);
});

test('retypeset page anchors retain their source letter',()=>{
  const before = {map:{lines:[[0,0,1,2,10,0,10,1,2,60]]}};
  const after = {page:()=>2,map:{lines:[[],[0,8,1,2,21]]}};
  const item = relocate({page:1,y:.57},before,after,100,70);
  assert.deepEqual([item.anchor,item.page,item.y],[[0,10],2,.3]);
});

test('literal terms take priority over numbers, including regex punctuation',()=>{
  const str='潮汐 R2D2 C++ (test) 12.5% 海边';
  const rows=signals(str,{figures:true},'潮汐，R2D2, C++, (test)');
  assert.deepEqual(rows.map(x=>str.slice(x.a,x.b)),['潮汐','R2D2','C++','(test)','12.5%']);
  assert.equal(rows.at(-1).kind,'figure');
  assert.deepEqual(signals('nothing here',{}),[]);
});

test('keyword density is adjustable and the overlay is bounded',()=>{
  const s = 'Porcelain from the harbour. Harbour masters carried stoneware and porcelain. ';
  const light=signals(s,{keywords:true});
  const dense=signals(s,{keywords:true,dense:true});
  assert.ok(light.length && light.length<dense.length);
  assert.ok(signals('123 '.repeat(900),{figures:true}).length<=300);
});

test('links preserve offsets and reject scripts and credentials',()=>{
  const str='地址 https://example.org/abc。 Then http://example.org/a(b).';
  const out=visibleUrls(str);
  assert.deepEqual(out.map(x=>str.slice(x.a,x.b)),['https://example.org/abc','http://example.org/a(b)']);
  for (const s of ['javascript:alert(1)','data:text/plain,hi','https://name:pass@example.org','//example.org','file:///','']) assert.equal(webUrl(s),null);
});

test('PDF link rectangles account for page margins and reversed axes',()=>{
  const vp = {width:100,height:100,convertToViewportRectangle:()=>[85,80,10,20]};
  assert.deepEqual(linkRect([],vp,.5),{x0:.1,x1:.85,y0:.35,y1:.65});
});

test('focus skips axis ticks and image labels without dropping arithmetic or prose',()=>{
  const wanted = ['在原点右边 3 个单位。','The length is 5 cm.','x + 3 = 5','3x','x²','x-1','4 − 2 − 1'];
  const t = page('−3','−2','-1','0','1','2','3','A B C','−3 −2 −1 0 1 2 3','图2.3','Label 42',...wanted);
  t.lines[10].inPicture = true;
  const flow = readingText(t);
  assert.deepEqual(units(flow,'1').map(u=>t.str.slice(u.a,u.b)),wanted);
  assert.equal(flow.lines[0],t.lines[11]);
  assert.equal(readingText(t,false),t);
  assert.equal(t.lines.length,18);
});

test('filtered labels break sentences and paragraphs while retaining source positions',()=>{
  const t = page('Start here','17','then read','the rest.');
  const flow = readingText(t);
  for (const mode of ['sentence','paragraph']) {
    assert.deepEqual(units(flow,mode).map(u=>t.str.slice(u.a,u.b)),['Start here','then read\nthe rest.']);
  }
  const lines = units(flow,'3');
  assert.equal(lines.length,3);
  assert.equal(lines[1].a,t.lines[2].a);
  assert.equal(lines[0].to,t.lines[3].b);
});

test('PDF image bounds respect padding and ignore full page scans',()=>{
  assert.equal(needsPictureBounds(page('A sentence about distances.','24')),false);
  assert.equal(needsPictureBounds(page('Label 42','24')),true);
  const ops = {save:1,transform:2,paintImageXObject:3,restore:4};
  const list = {fnArray:[1,2,3,4,2,3],argsArray:[null,[20,0,0,-30,10,60],null,null,[100,0,0,100,0,0],null]};
  const vp = {width:100,height:100,transform:[1,0,0,1,0,0]};
  const [b,...rest] = pictureBounds(list,ops,(_,m)=>m,vp,.01,.005,0,.25);
  assert.deepEqual(b,{x0:.1,x1:.3,y0:.4,y1:.55});
  assert.deepEqual(rest,[]);
});

test('bookmark placement respects the leaf face and clamps to the paper',()=>{
  const m = {pages:6,flagPlaces:{0:{front:false,u:0},1:{front:false,u:.42},3:{front:true,u:1}}};
  assert.deepEqual(flagPlace(m,0),{front:true,u:.06,page:1,k:0});
  assert.deepEqual(flagPlace(m,1),{front:false,u:.42,page:2,k:0});
  assert.deepEqual(flagPlace(m,2),{front:true,u:null,page:5,k:2});
  assert.deepEqual(flagPlace(m,3),{front:false,u:.94,page:6,k:2});
});

test('bookmark names and offsets follow the page when a cover moves outside',()=>{
  const m = {pages:10,bookmarks:[2],flagPlaces:{2:{front:false,u:.31}},flagNames:{2:'Chapter'}};
  relay(m,3);
  assert.deepEqual(m.bookmarks,[1]);
  assert.deepEqual(flagPlace(m,1),{front:false,u:.31,page:4,k:0});
  assert.equal(m.flagNames[1],'Chapter');
  relay(m,2);
  assert.deepEqual(flagPlace(m,1),{front:true,u:.31,page:4,k:1});
  assert.equal(m.flagNames[1],'Chapter');
});
