import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { initialLanguage, language, tr, setLanguage, bindControls } from '../js/i18n.js';
import messages from '../js/zh-CN.js';

test('default and saved interface languages work even when storage is disabled', t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  const saved = new Map();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:key=>saved.get(key), setItem:(key,value)=>saved.set(key,value)
  }});
  t.after(()=>{
    setLanguage('zh-CN');
    if (previous) Object.defineProperty(globalThis,'localStorage',previous);
    else delete globalThis.localStorage;
  });
  assert.equal(initialLanguage(),'zh-CN');
  assert.equal(tr('Reading tools'),'阅读工具');
  setLanguage('en');
  assert.equal(initialLanguage(),'en');
  assert.equal(tr('Reading tools'),'Reading tools');
  setLanguage('other');
  assert.equal(language,'en');
  assert.deepEqual([...saved.keys()],['folio.language']);
  saved.set('folio.language','unknown');
  assert.equal(initialLanguage(),'zh-CN');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,get(){throw new Error('private')}});
  setLanguage('zh-CN');
  assert.equal(language,'zh-CN');
  assert.equal(initialLanguage(),'zh-CN');
  assert.equal(tr('Not in the dictionary'),'Not in the dictionary');
  setLanguage('en');
  assert.equal(tr('Settings'),'Settings');
});

test('repeated changes keep English sources, accessible labels and user content separate',()=>{
  const button = { textContent:'Files',attrs:{title:'Add books','aria-label':'Add books'},
    getAttribute(k){return this.attrs[k]},setAttribute(k,v){this.attrs[k]=v} };
  const book = {textContent:'Files'};
  const doc = {documentElement:{}, querySelectorAll:()=>[button],querySelector:()=>({})};
  const render = bindControls(doc);
  for (const lang of ['zh-CN','en','zh-CN']) {
    setLanguage(lang);
    render();
    assert.equal(doc.documentElement.lang,lang);
    assert.equal(button.textContent,lang==='en'?'Files':'选择文件');
    assert.equal(button.attrs.title,lang==='en'?'Add books':'添加书籍');
    assert.equal(button.attrs['aria-label'],button.attrs.title);
    assert.equal(book.textContent,'Files');
  }
});

test('static UI labels and literal translation calls have Chinese translations',()=>{
  const src = new URL('../',import.meta.url);
  const html = readFileSync(new URL('index.html',src),'utf8');
  const check = key => assert.ok(Object.hasOwn(messages,key),key);
  for (const m of html.matchAll(/(?:data-n|aria-label|title)="([^"]+)"|data-message>([^<]+)</g)) check(m[1]||m[2]);
  const js = new URL('js/',src);
  for (const f of readdirSync(js,{recursive:true}).filter(f=>f.endsWith('.js'))) {
    const file = readFileSync(new URL(f,js),'utf8');
    for (const m of file.matchAll(/\btr\((['"])([^\n]*?)\1\)/g)) check(m[2]);
  }
});
