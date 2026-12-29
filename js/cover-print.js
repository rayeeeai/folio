// The binding shader takes sRGB dye in RGB and impression depth in alpha.
// Analyse a sparse grid once when the shelf loads the cover, never per frame.
function smooth(x) {
  return x <= 0 ? 0 : x >= 1 ? 1 : x*x*(3-2*x);
}

// Only lift the ground from predominantly plain, light title pages. A photo
// inset on a white background must keep its local shadows and highlights.
function paperLevel(p, w, h) {
  const step = Math.max(1, Math.floor(Math.min(w,h)/96));
  const tones = new Uint32Array(256);
  let count = 0, light = 0;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const i = 4*(y*w+x);
      const lo = Math.min(p[i],p[i+1],p[i+2]);
      const hi = Math.max(p[i],p[i+1],p[i+2]);
      count++;
      if (lo >= 211 && hi-lo < 24) {
        tones[lo]++;
        light++;
      }
    }
  }
  if (light < count*.73) return 0;
  let level = 255;
  for (let i = 254; i >= 211; i--) if (tones[i] > tones[level]) level = i;
  let flat = 0;
  for (let i = level-8; i <= Math.min(255,level+8); i++) flat += tones[i];
  if (flat < count*.7) return 0;

  // Preserve illustrated areas even on otherwise sparse jackets. Ignore
  // narrow trim at the head and foot when looking for continuous tones.
  for (let y = Math.floor(h*.06); y < h*.92; y += 12*step) {
    for (let x = 0; x < w; x += 12*step) {
      let mid = 0, n = 0;
      for (let v = y; v < Math.min(h*.94,y+12*step); v += step) {
        for (let u = x; u < Math.min(w,x+12*step); u += step) {
          const i = 4*(v*w+u);
          const value = (p[i]+2*p[i+1]+p[i+2])/4;
          if (value > 35 && value < level-22) mid++;
          n++;
        }
      }
      if (n >= 48 && mid > n*.46) return 0;
    }
  }
  return level;
}

// A solid edge stripe would turn into a wide band of bright ink on a
// dark binding. Keep the original position as a narrow stamped rule.
function trim(p,w,h,reverse) {
  const stride = Math.max(1,Math.floor(w/40));
  for (let row = 0; row < h*.06; row++) {
    const start = (reverse ? h-1-row : row)*w*4;
    let solid = true;
    for (let x = 0; x < w; x += stride) {
      const i = start+x*4;
      if (Math.min(p[i],p[i+1],p[i+2]) > 155 ||
          Math.abs(p[i]-p[start])+Math.abs(p[i+1]-p[start+1])+Math.abs(p[i+2]-p[start+2]) > 56) {
        solid = false;
        break;
      }
    }
    if (!solid) return row >= h*.005 ? row : 0;
  }
  return 0;
}

export function bindPrint(p,w,h,cloth,dark) {
  const paper = paperLevel(p,w,h);
  const edge = Math.max(1,Math.min(w,h)*.024);
  const [r,g,b] = cloth;
  if (!paper) {
    // Full-colour artwork stays intact in the centre. The small bleed
    // near the turn-in eases into the same dye as the spine and board.
    for (let y = 0; y < h; y++) {
      const dy = Math.min(y,h-1-y);
      for (let x = 0, i = y*w*4; x < w; x++, i += 4) {
        const d = Math.min(x,w-1-x,dy);
        p[i+3] = 0;
        if (d >= edge) continue;
        const bleed = .76*(1-smooth(d/edge));
        p[i] += (r-p[i])*bleed;
        p[i+1] += (g-p[i+1])*bleed;
        p[i+2] += (b-p[i+2])*bleed;
      }
    }
    return 'colour';
  }

  const top = trim(p,w,h,false), bottom = trim(p,w,h,true);
  const rule = Math.max(.6,w*.0015);
  const ink = dark ? [247,239,216] : [23,22,24];
  const accent = dark ? [238,199,137] : [65,28,28];
  for (let y = 0; y < h; y++) {
    const dist = Math.min(top ? y-top : Infinity,bottom ? h-1-y-bottom : Infinity);
    const band = dist < 0;
    const line = smooth(rule+.5-Math.abs(dist))* .8;
    for (let x = 0, i = y*w*4; x < w; x++, i += 4) {
      const lo = Math.min(p[i],p[i+1],p[i+2]);
      if (!line && (band || lo >= paper-5)) {
        p[i] = r; p[i+1] = g; p[i+2] = b; p[i+3] = 0;
        continue;
      }
      // Separate coverage from hue, including anti-aliased fine strokes.
      const chroma = Math.max(p[i],p[i+1],p[i+2])-lo;
      const tone = line ? 1 : smooth((chroma-4)/Math.max(12,(paper-lo)*.27));
      const amount = line || Math.min(1,(paper-5-lo)/(paper-18)*1.24);
      p[i] = r + amount*(ink[0]-r+tone*(accent[0]-ink[0]));
      p[i+1] = g + amount*(ink[1]-g+tone*(accent[1]-ink[1]));
      p[i+2] = b + amount*(ink[2]-b+tone*(accent[2]-ink[2]));
      p[i+3] = amount*180;
    }
  }
  return 'ink';
}
