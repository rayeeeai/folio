import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindPrint } from '../js/cover-print.js';

const w = 240, h = 340;
const navy = [28, 51, 95];
const paper = [248, 248, 246];

function cover(base = paper) {
  const data = new Uint8ClampedArray(w*h*4);
  const index = (x,y) => 4*(y*w+x);
  const get = (x,y) => [...data.slice(index(x,y), index(x,y)+4)];
  const fill = (x,y,width,height,rgb) => {
    const rgba = [...rgb,255];
    for (let v = y; v < y+height; v++)
      for (let u = x; u < x+width; u++) data.set(rgba, index(u,v));
  };
  fill(0,0,w,h,base);
  return { data, get, fill };
}

test('light title pages expose the binding and preserve stroke coverage and thin rules', () => {
  const {data,get,fill} = cover();
  fill(0,0,w,9,navy);
  fill(0,h-6,w,6,navy);
  fill(40,80,160,4,[0,0,0]);
  fill(40,84,160,1,[140,140,140]);
  fill(80,135,80,2,navy);
  assert.equal(bindPrint(data,w,h,navy,true), 'ink');
  for (const y of [0,5,15,100,h-3]) assert.deepEqual(get(120,y), [...navy,0]);
  assert.ok(get(120,9)[3] > 0 && get(120,h-7)[3] > 0);
  const title = get(120,82), soft = get(120,84), accent = get(120,135);
  assert.ok(title[0] > 230 && title[2] > 200);
  assert.ok(soft[0] > navy[0] && soft[0] < title[0]);
  assert.ok(soft[3] > 0 && soft[3] < title[3]);
  assert.ok(accent[0] - accent[2] > 80);
});

test('pale linen uses dark ink for text and line art', () => {
  const {data,get,fill} = cover();
  const linen = [215,205,173];
  fill(40,80,160,4,[10,10,10]);
  fill(80,135,80,2,navy);
  assert.equal(bindPrint(data,w,h,linen,false), 'ink');
  assert.deepEqual(get(50,25), [...linen,0]);
  for (const y of [81,136]) assert.ok(get(120,y).slice(0,3).every(c => c < 80));
});

test('full colour art only fades at the turn-in, without embossing', () => {
  const rgb = [235,120,37];
  const {data,get,fill} = cover(rgb);
  fill(60,120,50,80,[52,60,68]);
  assert.equal(bindPrint(data,w,h,navy,true), 'colour');
  assert.deepEqual(get(80,140), [52,60,68,0]);
  assert.deepEqual(get(8,140), [...rgb,0]);
  assert.ok(navy[0] < get(0,140)[0] && get(0,140)[0] < get(3,140)[0] && get(3,140)[0] < rgb[0]);
  assert.deepEqual(get(w-1,140),get(0,140));
});

test('an inset illustration on a white page keeps its original tones', () => {
  const {data,get,fill} = cover();
  fill(90,130,60,80,[95,97,99]);
  fill(105,150,9,15,[222,156,103]);
  assert.equal(bindPrint(data,w,h,navy,true), 'colour');
  assert.deepEqual(get(108,152), [222,156,103,0]);
  assert.deepEqual(get(91,139), [95,97,99,0]);
  assert.deepEqual(get(60,60), [...paper,0]);
});
