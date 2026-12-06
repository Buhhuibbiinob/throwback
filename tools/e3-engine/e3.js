/* ======================================================================================================
   E3 · the iPhone 3G / 3GS camera engine (2008-2010), with iPhone 4 flash.
   Every main mode (Photo, Video, Stop Motion, Time-Lapse, Instagram, Snapchat) runs through this.
   Nothing here is an overlay on a finished modern photo: frames come straight off the live video
   stream (never ImageCapture.takePhoto) and are rebuilt in WebGL as that sensor would have made them:
     optics   37mm-equivalent centre crop (front 1.85x, rear 1.60x) + pincushion counter-distortion
     sensor   linear exposure, sensor noise in linear light, low-light shutter drag (3 frames)
     colour   short latitude, filmic highlight shoulder, deep shadows, -8% midtone red chroma
     glass    highlight halation; on flash shots an uncoated-lens diagonal streak
     flash    locked-low exposure, gamma 1.18, centre-weighted falloff, pupil eyeshine
   ====================================================================================================== */
const E3K = { front:1.85, rear:1.60, k1:.055 };
const E3 = () => MAIN.has(S.cam);
const e3Zoom = front => FILEV.on ? 1 : front ? E3K.front : E3K.rear;
const E3TONE = `
vec3 e3tone(vec3 lin){
  lin*=1.10;
  vec3 c=pow(max(lin,0.0),vec3(1.0/2.2));
  vec3 s=max(c-0.72,0.0)/0.28;
  c=min(c,0.72)+0.28*(1.0-exp(-s))/0.667;
  c=min(c,1.0);
  float mx=max(c.r,max(c.g,c.b));float L=luma(c);
  c=mix(c,vec3(L),smoothstep(0.88,1.0,mx)*0.5);
  c=mix(c,c*c*(3.0-2.0*c),0.16);
  c=max(c-0.02,0.0)/0.98;
  vec3 y=rgb2ycc(c);
  float mid=smoothstep(0.12,0.35,y.x)*(1.0-smoothstep(0.72,0.95,y.x));
  y.z*=1.0-0.08*mid*step(0.0,y.z);
  y.yz*=0.95;
  float sk=skinMask(c);y.y-=0.006*sk;y.z-=0.003*sk;
  c=ycc2rgb(y)*vec3(1.0,1.012,0.955);
  return clamp(c,0.0,1.0);
}`;
Object.assign(FS, {
/* optics + exposure. out = linear light at half scale (1 stop of headroom), gamma encoded for 8-bit storage */
e3a: HEAD + `uniform sampler2D tVid;uniform vec4 crop;uniform float mirror;uniform float k1;uniform float asp;uniform float gain;uniform vec3 wbL;uniform vec2 px;uniform float defocus;
void main(){
 vec2 d=v-0.5;vec2 q=d*vec2(asp,1.0);float r2=dot(q,q)/(0.25*(asp*asp+1.0));
 d*=1.0-k1*r2;
 vec2 uv=d+0.5;if(mirror>0.5)uv.x=1.0-uv.x;
 vec2 t=crop.xy+uv*crop.zw;
 vec3 c=texture2D(tVid,t).rgb*0.4+(texture2D(tVid,t+vec2(px.x,0.0)).rgb+texture2D(tVid,t-vec2(px.x,0.0)).rgb+texture2D(tVid,t+vec2(0.0,px.y)).rgb+texture2D(tVid,t-vec2(0.0,px.y)).rgb)*0.15;
 if(defocus>0.01){vec3 s=c;for(int i=1;i<=12;i++){float fi=float(i);float r=sqrt(fi/12.0)*defocus*7.0;float a=fi*2.39996;s+=texture2D(tVid,t+vec2(cos(a),sin(a))*r*px).rgb;}c=s/13.0;}
 vec3 lin=pow(max(c,0.0),vec3(2.2))*gain*wbL;
 gl_FragColor=vec4(pow(min(lin*0.5,vec3(1.0)),vec3(1.0/2.2)),1.0);}`,
/* sensor: shutter drag (weighted blend of the last frames), noise, vignette, flash, then the colour science */
e3b: HEAD + E3TONE + `uniform sampler2D t0;uniform sampler2D t1;uniform sampler2D t2;uniform sampler2D tNoise;uniform vec3 wt;uniform float noiseL;uniform float noiseC;uniform vec2 res;uniform vec2 seed;uniform float asp;uniform float vig;uniform float fAmt;uniform float fBoost;
vec3 dec(sampler2D t){return pow(texture2D(t,v).rgb,vec3(2.2))*2.0;}
void main(){
 vec3 lin=dec(t0)*wt.x;
 if(wt.y>0.001)lin+=dec(t1)*wt.y+dec(t2)*wt.z;
 float Lp=luma(lin);
 lin+=vec3(nz(tNoise,(v*res/1.1+seed)/512.0)*sqrt(0.012*Lp+0.0006)*noiseL);
 vec2 nc=(texture2D(tNoise,(v*res/3.5+seed.yx*1.7)/512.0).gb-0.502)/0.157;
 lin+=vec3(nc.x,-(nc.x+nc.y)*0.45,nc.y)*sqrt(0.004*Lp+0.0005)*noiseC;
 float rn=radn(v,asp);float r2=rn*rn;
 lin*=1.0-vig*smoothstep(0.12,1.0,r2);
 if(fAmt>0.001){
  lin=pow(max(lin,0.0),vec3(mix(1.0,1.18,fAmt)));
  float f=fBoost*(1.0-0.45*r2);
  lin*=1.0+f*vec3(1.0,0.99,0.955);
 }
 gl_FragColor=vec4(e3tone(lin),1.0);}`,
e3br: HEAD + `uniform sampler2D t;uniform vec2 dpx;uniform float thr;void main(){vec2 o=dpx*0.25;
 vec3 c=(texture2D(t,v+vec2(-o.x,-o.y)).rgb+texture2D(t,v+vec2(o.x,-o.y)).rgb+texture2D(t,v+vec2(-o.x,o.y)).rgb+texture2D(t,v+vec2(o.x,o.y)).rgb)*0.25;
 gl_FragColor=vec4(c*smoothstep(thr,min(thr+0.12,1.0),luma(c)),1.0);}`,
/* one diagonal streak: a long directional blur that trails further one way than the other */
e3sk: HEAD + `uniform sampler2D t;uniform vec2 dir;uniform float back;void main(){vec3 a=vec3(0.0);float w0=0.0;
 for(int i=-12;i<=12;i++){float f=float(i);float w=exp(-f*f/46.0)*(f<0.0?back:1.0);a+=texture2D(t,v+dir*f).rgb*w;w0+=exp(-f*f/46.0)*0.5;}
 gl_FragColor=vec4(a/w0,1.0);}`,
e3c: HEAD + `uniform sampler2D t;uniform sampler2D tB1;uniform sampler2D tB2;uniform sampler2D tS1;uniform sampler2D tS2;uniform float bloom;uniform float streak;
void main(){vec3 c=texture2D(t,v).rgb;
 vec3 hi=(texture2D(tB1,v).rgb*0.55+texture2D(tB2,v).rgb*0.75)*bloom*vec3(1.0,0.97,0.92);
 hi+=(texture2D(tS1,v).rgb+texture2D(tS2,v).rgb*0.55)*streak;
 gl_FragColor=vec4(1.0-(1.0-c)*(1.0-clamp(hi,0.0,1.0)),1.0);}`,
/* flash bouncing straight back out of the pupils. e = (centre x, centre y, radius, strength) */
e3eye: HEAD + `uniform sampler2D t;uniform vec4 e0;uniform vec4 e1;uniform vec4 e2;uniform vec4 e3;uniform float asp;uniform vec3 tint;
float blob(vec4 e){if(e.w<=0.0)return 0.0;vec2 d=(v-e.xy)*vec2(asp,1.0);float r=length(d)/max(e.z,0.0001);return exp(-r*r*1.4)*e.w;}
void main(){vec3 c=texture2D(t,v).rgb;
 float a=blob(e0)+blob(e1)+blob(e2)+blob(e3);
 a=clamp(a*(1.0-smoothstep(0.30,0.62,luma(c))),0.0,1.0);
 gl_FragColor=vec4(mix(c,max(c,tint),a),1.0);}`
});

/* ---------- live viewfinder (also what video, stop motion and time-lapse record) ---------- */
const E3L = { H:[], n:0, valid:0 };
function e3Buf(k, w, h) { w = Math.max(4, Math.round(w)); h = Math.max(4, Math.round(h)); const o = E3L[k]; if (!o || o.w !== w || o.h !== h) { free(o); E3L[k] = fbo(w, h); } return E3L[k]; }
function e3Reset() { for (const k in E3L) if (E3L[k] && E3L[k].tex) E3L[k] = null; E3L.H = []; E3L.valid = 0; }
function e3Live(src, mirror, ae, t, fmt, w, h) {
  if (t - ae.meterT > (isRec() ? 600 : 220) && !(S.aeLock && ae === AE)) {
    ae.meterT = t; const m = meter(src, fpFull(src, mirror, fmt));
    const g = Math.pow(1 + (Math.pow(m.gain, 1 / 2.2) - 1) * .7, 2.2), tg = Math.log(g);
    if (ae.started && Math.abs(tg - ae.tg) > .45 && !S.af) startAF(t, .6);
    ae.tg = tg; ae.twb = m.cast; ae.iso = ae.started ? ae.iso + (m.iso - ae.iso) * .4 : m.iso; ae.started = true; ae.m = m;
  }
  stepAE(ae, t);
  if (!vidTex) vidTex = newTex(0, 0);
  gl.bindTexture(gl.TEXTURE_2D, vidTex.tex);
  try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); vidTex.src = src; } catch (e) { return null; }
  for (let i = 0; i < 3; i++) if (!E3L.H[i] || E3L.H[i].w !== w || E3L.H[i].h !== h) { free(E3L.H[i]); E3L.H[i] = fbo(w, h); E3L.valid = 0; }
  if (!prevOk) E3L.valid = 0;
  /* 37mm equivalent: keep only the centre of the modern wide lens */
  const c = cropUV(src, fmt), z = src === vid ? e3Zoom(mirror) : 1;
  const cw = c[2] / z, ch = c[3] / z, crop = [c[0] + (c[2] - cw) / 2, c[1] + (c[3] - ch) / 2, cw, ch];
  const cur = E3L.H[E3L.n], p1 = E3L.H[(E3L.n + 2) % 3], p2 = E3L.H[(E3L.n + 1) % 3];
  E3L.n = (E3L.n + 1) % 3; E3L.valid = Math.min(3, E3L.valid + 1);
  run('e3a', cur, { tVid:vidTex }, { crop, mirror:mirror ? 1 : 0, k1:src === vid && !FILEV.on ? E3K.k1 : 0, asp:w / h, gain:Math.exp(ae.lg), wbL:ae.wb, px:[cw / w * .9, ch / h * .9], defocus:afAmount(t) });
  /* low light, no flash: the shutter drags, so the last three frames smear together (0.65 / 0.25 / 0.10) */
  const k = E3L.valid >= 3 ? clamp((ae.iso - 1.35) / .35, 0, 1) : 0, iso = ae.iso;
  const T = e3Buf('T', w, h);
  run('e3b', T, { t0:cur, t1:p1, t2:p2, tNoise:NOISE }, { wt:[1 - .35 * k, .25 * k, .10 * k], noiseL:(.2 + .55 * clamp((iso - .9) / 1.2, 0, 1)) * (mirror ? 1.2 : 1), noiseC:.1 + .45 * clamp((iso - .9) / 1.2, 0, 1),
    res:[w, h], seed:[Math.random() * 512, Math.random() * 512], asp:w / h, vig:.3, fAmt:0, fBoost:0 });
  const a = e3Buf('b4a', w / 4, h / 4), a2 = e3Buf('b4b', w / 4, h / 4), b = e3Buf('b8a', w / 8, h / 8), b2 = e3Buf('b8b', w / 8, h / 8);
  run('e3br', a, { t:T }, { dpx:[1 / a.w, 1 / a.h], thr:.85 });
  blur(a, a2, 1); blur(a, a2, 2);
  run('down', b, { t:a }, { dpx:[1 / b.w, 1 / b.h] }); blur(b, b2, 1.5); blur(b, b2, 3);
  const out = e3Buf('out', w, h);
  run('e3c', out, { t:T, tB1:a, tB2:b, tS1:BLACK, tS2:BLACK }, { bloom:.6, streak:0 });
  prevOk = true;
  return out;
}
function e3Frame(src, mirror, ae, t, ctx, ow, oh, fxi) {
  const [w, h] = intSize();
  let f = e3Live(src, mirror, ae, t, S.format, w, h); if (!f) return false;
  const fi = fxi == null ? S.liveFx : fxi;
  /* Instagram and Snapchat looks sit on top of the sensor output, never on the raw feed */
  if (fi > 0) { const o = e3Buf('fx', w, h); run('filter', o, { tBase:f, tBlur:f, tLut:lutTex(fi) }, Object.assign(fx(fi, 1), { asp:w / h, lux:0, tilt:0, border:0, hold:0, res:[w, h], stab:[0, 0, 1] })); f = o; }
  present(f, ctx, ow, oh);
  liveOverlay(ctx, ow, oh, src, mirror, t, S.format);
  if (S.cam === 'ip3') e3ModeFrame(ctx, ow, oh, t);
  return true;
}

/* ---------- taking the picture ---------- */
async function e3Grab(lag, o) {
  o = o || {};
  const front = isFront(), useFlash = !o.noFlash && (S.flash === 'on' || (S.flash === 'auto' && AE.iso > 1.6));
  const full = document.createElement('canvas'); full.width = vid.videoWidth; full.height = vid.videoHeight;
  let torch = null, real = false;
  if (useFlash && front) {
    /* front camera: the whole screen fires warm white for 180ms and the frame is taken inside the pulse */
    const f = $('#flashOv'), t0 = performance.now(); f.style.background = '#FFFDF5'; f.classList.add('on'); real = true;
    await wait(125); if (!o.silent) click(); await within(nextVideoFrame(), 60); grab(full, front, 1);
    await wait(Math.max(0, 180 - (performance.now() - t0))); f.classList.remove('on');
  } else {
    if (useFlash) { torch = await setTorch(true); real = !!torch; }
    await wait(Math.min(lag || 0, 260) + (torch ? 220 : 0));
    if (!o.silent) click();
    if (!useFlash && !o.single && AE.iso > 1.5) {
      /* shutter drag: three frames in a row, newest weighted 0.65, then 0.25, then 0.10 */
      grab(full, front, 1); await nextVideoFrame(); grab(full, front, .714); await nextVideoFrame(); grab(full, front, .65);
    } else grab(full, front, 1);
    if (torch) setTorch(false);
  }
  return { srcFull:full, meta:{ front, realFlash:real, iso:AE.iso, time:Date.now(), lz:S.lz, e3:1 }, flashLook:useFlash,
    format:S.format, filter:o.filter == null ? S.liveFx : o.filter, lens:S.liveLens, year:2009, cam:S.cam };
}
function e3Era() {
  const m = S.meta || {}, front = !!m.front && !m.imported;
  return Object.assign({}, ERAS[2009], { phone:'iPhone 3GS', out:front ? 1200 : 1536, cap:4096, jpeg:.8, e3:1 });
}
/* the still: same sensor, at the 3GS's 3 megapixels (2048x1536) on the back and 2 megapixels (1600x1200) on the front */
async function e3Develop() {
  const meta = S.meta || {}, live = !meta.imported, front = !!meta.front && live, full = S.srcFull, fw = full.width, fh = full.height;
  const r = cropRect(fw, fh, S.format), z = (live ? (front ? E3K.front : E3K.rear) : 1) * (meta.lz || 1);
  const cw = r.w / z, ch = r.h / z, cx = r.x + (r.w - cw) / 2, cy = r.y + (r.h - ch) / 2;
  const [oW, oH] = outDims(Math.round(cw), Math.round(ch), front ? 1200 : 1536), asp = oW / oH, k1 = live ? E3K.k1 : 0;
  const fl = !!S.flashLook;
  const an = document.createElement('canvas'), sc = 640 / Math.max(cw, ch); an.width = Math.max(8, Math.round(cw * sc)); an.height = Math.max(8, Math.round(ch * sc));
  an.getContext('2d').drawImage(full, cx, cy, cw, ch, 0, 0, an.width, an.height);
  const a = meter(an, null, null, live ? 0 : .4); if (meta.iso) a.iso = Math.max(a.iso, meta.iso);
  const dark = live && meta.iso ? clamp((meta.iso - 1.05) / .9, 0, 1) : sceneNight(a);
  /* pupils, only on flash shots */
  const eyes = [];
  if (fl) {
    $('#busyTxt').textContent = 'Finding eyes';
    /* the face finder loads a few seconds after the app opens; a flash shot never waits long for it */
    let list = []; try { if (!facesReady()) await within(loadFaces(), 2500, false); if (facesReady()) list = await within(findFaces(an, true), 4000, []) || []; } catch (e) {}
    $('#busyTxt').textContent = 'Developing';
    list.slice(0, 2).forEach(n => [36, 42].forEach(i0 => {
      let x = 0, y = 0; for (let i = i0; i < i0 + 6; i++) { x += n[i].x / 6; y += n[i].y / 6; }
      const wpx = Math.hypot((n[i0 + 3].x - n[i0].x) * oW, (n[i0 + 3].y - n[i0].y) * oH);
      const open = Math.hypot(((n[i0 + 1].x + n[i0 + 2].x) - (n[i0 + 5].x + n[i0 + 4].x)) / 2 * oW, ((n[i0 + 1].y + n[i0 + 2].y) - (n[i0 + 5].y + n[i0 + 4].y)) / 2 * oH) / Math.max(wpx, 1);
      if (open < .13 || wpx < 6) return;
      /* where that point lands after the lens correction */
      const dx = x - .5, dy = y - .5, r2 = (dx * dx * asp * asp + dy * dy) / (.25 * (asp * asp + 1)), s = 1 / (1 - k1 * r2);
      /* glint radius = 25% of the iris, and the iris is about 42% of the eye's width */
      eyes.push([.5 + dx * s, .5 + dy * s, wpx * .42 * .25 / oH, .55 * (.35 + .65 * dark)]);
    }));
  }
  dropCv(an);
  const T = [], mk = (w, h) => { const f = fbo(Math.max(4, Math.round(w)), Math.max(4, Math.round(h))); T.push(f); return f; };
  const tSrc = texFrom(full); T.push(tSrc);
  /* flash: exposure is locked low so the room stays deep, and the light lands centre-weighted */
  const gain = fl ? Math.min(a.gain, 1) * (meta.realFlash ? .95 : .82) : a.gain;
  const wb = fl ? a.cast.map(c => 1 + (c - 1) * .4) : a.cast;
  /* the sensor works at its own pixel grid (the cropped frame), so noise is born there and gets scaled up with the picture: grain that is in the image, never a layer on top */
  const sW = Math.min(oW, Math.max(16, Math.round(cw))), sH = Math.min(oH, Math.max(16, Math.round(ch)));
  const A = mk(sW, sH);
  run('e3a', A, { tVid:tSrc }, { crop:[cx / fw, cy / fh, cw / fw, ch / fh], mirror:0, k1, asp, gain, wbL:wb, px:[cw / fw / sW * .45, ch / fh / sH * .45], defocus:0 });
  const fm = front ? 1.2 : 1, nk = clamp((a.iso - .9) / 1.2, 0, 1), B0 = mk(sW, sH);
  run('e3b', B0, { t0:A, t1:A, t2:A, tNoise:NOISE }, { wt:[1, 0, 0], noiseL:(.14 + .5 * nk) * fm, noiseC:(.08 + .42 * nk) * fm,
    res:[sW, sH], seed:[Math.random() * 512, Math.random() * 512], asp, vig:.3, fAmt:fl ? 1 : 0, fBoost:fl ? (meta.realFlash ? .28 : .35 + .75 * dark) : 0 });
  /* halation: highlights above 0.85 bloom out through two blur scales */
  const d1 = Math.max(4, Math.round(Math.max(oW, oH) / 160)), b1 = mk(oW / d1, oH / d1), b1t = mk(oW / d1, oH / d1), b2 = mk(oW / d1 / 2, oH / d1 / 2), b2t = mk(oW / d1 / 2, oH / d1 / 2);
  run('e3br', b1, { t:B0 }, { dpx:[1 / b1.w, 1 / b1.h], thr:.85 });
  blur(b1, b1t, 1); blur(b1, b1t, 2);
  run('down', b2, { t:b1 }, { dpx:[1 / b2.w, 1 / b2.h] }); blur(b2, b2t, 1.5); blur(b2, b2t, 3);
  /* flash only: anything brighter than 0.96 (a mirror, chrome, the flash itself) drags a diagonal streak across the uncoated lens */
  let s1 = BLACK, s2 = BLACK;
  if (fl) {
    const sb = mk(b1.w, b1.h), sA = mk(b1.w, b1.h), sA2 = mk(b1.w, b1.h), sB = mk(b1.w, b1.h), sB2 = mk(b1.w, b1.h);
    run('e3br', sb, { t:B0 }, { dpx:[1 / sb.w, 1 / sb.h], thr:.96 });
    const dir = (deg, st) => { const q = deg * Math.PI / 180; return [Math.cos(q) * st / sb.w, Math.sin(q) * st / sb.h]; };
    run('e3sk', sA, { t:sb }, { dir:dir(-32, 1.3), back:.45 }); run('e3sk', sA2, { t:sA }, { dir:dir(-32, 3.6), back:.45 });
    run('e3sk', sB, { t:sb }, { dir:dir(32, 1.1), back:.7 }); run('e3sk', sB2, { t:sB }, { dir:dir(32, 2.6), back:.7 });
    s1 = sA2; s2 = sB2;
  }
  let out = mk(oW, oH);
  run('e3c', out, { t:B0, tB1:b1, tB2:b2, tS1:s1, tS2:s2 }, { bloom:.6, streak:fl ? .55 : 0 });
  if (eyes.length) {
    const z4 = [0, 0, 0, 0], o2 = mk(oW, oH);
    run('e3eye', o2, { t:out }, { e0:eyes[0] || z4, e1:eyes[1] || z4, e2:eyes[2] || z4, e3:eyes[3] || z4, asp, tint:[1, 215 / 255, 200 / 255] });
    out = o2;
  }
  const img = readFbo(out); T.forEach(free);
  const base = document.createElement('canvas'); base.width = oW; base.height = oH; base.getContext('2d').putImageData(img, 0, 0);
  installBase(base, oW, oH);
  S.faceCount = 0; S.flareUsed = false; S.streakUsed = false; S.eyeshine = eyes.length;
}

/* ---------- the six modes ---------- */
S.e3Mode = 'photo';
const E3MODES = [['photo', 'Photo'], ['video', 'Video'], ['stop', 'Stop Motion'], ['lapse', 'Time-Lapse'], ['insta', 'Instagram'], ['snap', 'Snapchat']];
const SM = { frames:[], ghost:null, want:null, busy:false };
const TL = { on:false, every:+store.get('tlEvery', 2) || 2, frames:[], t0:0, next:0 };
$('#app').insertAdjacentHTML('beforeend',
  '<nav class="e3bar" id="e3Bar" aria-label="Camera mode"><div class="e3track" id="e3Track">' + E3MODES.map(m => '<button type="button" data-m="' + m[0] + '">' + m[1] + '</button>').join('') +
  '<button type="button" class="e3set" id="e3Set" aria-label="Settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M10.3 4.3c.4-1.8 3-1.8 3.4 0a1.7 1.7 0 0 0 2.6 1.1c1.5-1 3.3.8 2.4 2.4a1.7 1.7 0 0 0 1 2.5c1.8.4 1.8 3 0 3.4a1.7 1.7 0 0 0-1 2.6c.9 1.5-.9 3.3-2.4 2.4a1.7 1.7 0 0 0-2.6 1c-.4 1.8-3 1.8-3.4 0a1.7 1.7 0 0 0-2.6-1c-1.5.9-3.3-.9-2.4-2.4a1.7 1.7 0 0 0-1-2.6c-1.8-.4-1.8-3 0-3.4a1.7 1.7 0 0 0 1-2.5c-.9-1.6.9-3.4 2.4-2.4 1 .6 2.3.1 2.6-1.1z"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg></button></div></nav>');
$('#vf').insertAdjacentHTML('beforeend',
  '<div class="e3hud" id="e3Hud" hidden><span id="e3Cnt"></span>' +
  '<div class="e3seg" id="e3Every" hidden><button type="button" data-v="1">1s</button><button type="button" data-v="2">2s</button><button type="button" data-v="5">5s</button></div>' +
  '<button type="button" id="e3Undo" hidden>Undo</button><button type="button" id="e3Clear" hidden>Clear</button><button type="button" class="go" id="e3Done" hidden>Done</button></div>');
['#e3Hud', '#e3Bar'].forEach(s => ['pointerdown', 'pointerup', 'click', 'touchstart'].forEach(ev => $(s).addEventListener(ev, e => e.stopPropagation())));
function e3Busy() { return !!(VID.cur || S.snapRec || iosRecS || TL.on || SM.busy || S.busy); }
function setE3Mode(m) {
  if (m === S.e3Mode && E3()) return;
  if (e3Busy()) { hud('stop recording first'); return; }
  if (S.e3Mode === 'stop' && m !== 'stop' && SM.frames.length) { hud('tap Done to save your stop motion first, or Clear to drop it'); return; }
  S.e3Mode = m;
  const cam = m === 'insta' ? 'ig' : m === 'snap' ? 'snap' : 'ip3';
  if (S.cam !== cam) setCam(cam);
  else if (cam === 'ip3') setIosMode(m === 'video' ? 'video' : 'photo');
  if (cam === 'ig') setMode('photo');
  syncE3(); layout();
  hud(E3MODES.find(x => x[0] === m)[1]);
}
/* runs inside setCam: keeps the main cameras on the 3GS, puts the mode bar into whichever body is showing */
function e3OnCam(id) {
  const main = MAIN.has(id);
  $('#app').classList.toggle('e3main', main); $('#app').classList.toggle('e3vault', !main);
  if (main) {
    S.year = 2009;
    if (id === 'ig') S.e3Mode = 'insta'; else if (id === 'snap') S.e3Mode = 'snap'; else if (S.e3Mode === 'insta' || S.e3Mode === 'snap') S.e3Mode = 'photo';
    if (id === 'ip3') S.iosMode = S.e3Mode === 'video' ? 'video' : 'photo';
    const bar = $('#e3Bar'); bar.hidden = false;
    if (id === 'ip3') $('#camIos .ibot').insertBefore(bar, $('#camIos .iorow'));
    else if (id === 'ig') $('#deck').insertBefore(bar, $('#deck').firstChild);
    else $('#camSnap').appendChild(bar);
  } else {
    const y = +store.get('year', 2013); S.year = ERAS[y] ? y : 2013; $('#e3Bar').hidden = true;
  }
  E3L.valid = 0;
  setTimeout(syncE3, 0);
}
function syncE3() {
  const main = E3(), m = S.e3Mode, ip = S.cam === 'ip3';
  document.querySelectorAll('#e3Track button[data-m]').forEach(b => b.setAttribute('aria-pressed', main && b.dataset.m === m ? 'true' : 'false'));
  const on = $('#e3Track [aria-pressed="true"]'); if (on && on.scrollIntoView) { try { const tr = $('#e3Bar'); tr.scrollLeft = on.offsetLeft - (tr.clientWidth - on.offsetWidth) / 2; } catch (e) {} }
  const stop = ip && m === 'stop', lapse = ip && m === 'lapse', hudEl = $('#e3Hud');
  hudEl.hidden = !(stop || lapse);
  $('#e3Every').hidden = !lapse || TL.on; $('#e3Undo').hidden = !stop || !SM.frames.length; $('#e3Clear').hidden = !stop || !SM.frames.length; $('#e3Done').hidden = !stop || SM.frames.length < 2;
  if (stop) $('#e3Cnt').textContent = SM.frames.length ? SM.frames.length + (SM.frames.length === 1 ? ' frame' : ' frames') : 'tap the shutter for each frame';
  if (lapse && !TL.on) $('#e3Cnt').textContent = 'a frame every';
  segSet('#e3Every', TL.every);
  const sh = $('#ioShut'); if (sh && ip) { sh.classList.toggle('rec', !!iosRecS || TL.on); sh.setAttribute('aria-label', stop ? 'Add a frame' : lapse ? (TL.on ? 'Stop the time-lapse' : 'Start the time-lapse') : S.iosMode === 'video' ? (iosRecS ? 'Stop recording' : 'Record video') : 'Take photo'); }
  $('#ioSwitch').style.visibility = ip ? 'hidden' : '';
}
/* a clean copy of the frame that is on the viewfinder right now, before anything is drawn over it */
function e3Snap() { const c = document.createElement('canvas'); c.width = vfOut.width; c.height = vfOut.height; c.getContext('2d').drawImage(vfOut, 0, 0); return c; }
function e3ModeFrame(ctx, ow, oh, t) {
  if (SM.want) { const res = SM.want; SM.want = null; res(e3Snap()); }
  if (TL.on && t >= TL.next) {
    TL.next = Math.max(TL.next + TL.every * 1000, t + 200);
    const c = e3Snap(), i = TL.frames.length; TL.frames.push(null);
    toBlob(c, 'image/jpeg', .9).then(b => { TL.frames[i] = b; dropCv(c); }, () => dropCv(c));
    if (TL.frames.length >= 900) setTimeout(tlToggle, 0);
  }
  if (TL.on) { const s = Math.floor((t - TL.t0) / 1000); $('#e3Cnt').textContent = 'REC ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') + ' · ' + TL.frames.length + ' frames'; }
  /* stop motion: the last frame ghosts over the live view so the next one lines up */
  if (S.e3Mode === 'stop' && SM.ghost) { ctx.save(); ctx.globalAlpha = .38; ctx.drawImage(SM.ghost, 0, 0, ow, oh); ctx.restore(); }
}
async function smShoot() {
  if (SM.busy) return;
  if (SM.frames.length >= 600) { hud("that's 600 frames, tap Done to save it"); return; }
  const c = await new Promise(r => { SM.want = r; setTimeout(() => r(null), 700); }); if (!c) return;
  click(); const b = $('#blink'); b.classList.remove('go'); void b.offsetWidth; b.classList.add('go');
  const blob = await toBlob(c, 'image/jpeg', .9); SM.frames.push(blob);
  if (SM.ghost) dropCv(SM.ghost); SM.ghost = c; syncE3();
}
async function smUndo() {
  if (SM.busy || !SM.frames.length) return;
  SM.frames.pop(); if (SM.ghost) dropCv(SM.ghost); SM.ghost = null;
  const last = SM.frames[SM.frames.length - 1];
  if (last) { try { const im = await loadImg(last), c = document.createElement('canvas'); c.width = im.naturalWidth || im.width; c.height = im.naturalHeight || im.height; c.getContext('2d').drawImage(im, 0, 0); if (im.close) im.close(); SM.ghost = c; } catch (e) {} }
  syncE3();
}
function smClear() { if (SM.busy) return; SM.frames = []; if (SM.ghost) dropCv(SM.ghost); SM.ghost = null; syncE3(); }
async function smDone() {
  if (SM.busy || SM.frames.length < 2) return;
  SM.busy = true;
  try { if (await e3Movie(SM.frames, 12, 'Stop Motion')) { SM.busy = false; smClear(); } } finally { SM.busy = false; syncE3(); }
}
async function tlToggle() {
  if (!TL.on) {
    if (!S.live) { hud('the time-lapse needs the live camera'); return; }
    getAC(); beep(1200, .06); TL.frames = []; TL.t0 = TL.next = performance.now(); TL.on = true; syncE3(); return;
  }
  TL.on = false; beep(900, .06); syncE3();
  await wait(250);
  const fr = TL.frames; TL.frames = [];
  if (fr.filter(Boolean).length < 2) { hud('that was too short to make a time-lapse'); return; }
  SM.busy = true; try { await e3Movie(fr, 30, 'Time-Lapse'); } finally { SM.busy = false; syncE3(); }
}
/* frames -> one video file, played into a canvas at the right speed and recorded */
async function e3Movie(blobs, fps, label) {
  blobs = blobs.filter(Boolean); if (!blobs.length) return null;
  if (!canRecord()) { hud("this browser can't make videos, sorry"); return null; }
  showBusy(true, 'Making your ' + label.toLowerCase());
  let c = null;
  try {
    const first = await loadImg(blobs[0]), W = first.naturalWidth || first.width, H = first.naturalHeight || first.height;
    c = document.createElement('canvas'); c.width = W; c.height = H; c.style.cssText = HIDE; document.body.appendChild(c);
    const x = c.getContext('2d'); x.drawImage(first, 0, 0, W, H);
    const poster = c.toDataURL('image/jpeg', .7);
    const r = newRecorder(c, null, 3000000), step = 1000 / fps, t0 = performance.now();
    for (let i = 0; i < blobs.length; i++) {
      const im = i ? await loadImg(blobs[i]) : first; x.drawImage(im, 0, 0, W, H); if (im.close) im.close();
      await wait(Math.max(1, t0 + (i + 1) * step - performance.now()));
    }
    await wait(150); try { r.rec.stop(); } catch (e) {}
    const blob = await within(r.done, 8000, null); if (!blob || !blob.size) throw new Error('empty video');
    S.shotNo = (S.shotNo + 1) % 10000; store.set('shotNo', S.shotNo);
    const p = { kind:'video', cam:'ip3', blob, w:W, h:H, name:'IMG_' + String(S.shotNo).padStart(4, '0') + (/mp4/.test(blob.type) ? '.mp4' : '.webm'), url:URL.createObjectURL(blob), fx:label, phone:'iPhone 3GS', dur:blobs.length / fps, poster, time:Date.now() };
    S.roll.unshift(p); renderRoll(); setLibThumb(p.poster); syncIosThumb();
    hud(label + ' saved to your Camera Roll');
    return p;
  } catch (e) { console.error(e); hud("couldn't make that video, try again"); return null; }
  finally { if (c) c.remove(); showBusy(false); }
}
$('#e3Track').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'e3Set') { openSheet('#setSheet'); return; } setE3Mode(b.dataset.m); });
$('#e3Undo').addEventListener('click', smUndo); $('#e3Clear').addEventListener('click', smClear); $('#e3Done').addEventListener('click', smDone);
seg('#e3Every', v => { TL.every = +v || 2; store.set('tlEvery', TL.every); });

/* ---------- the Vault: every other camera lives here, off the main screen ---------- */
CAT.ip3 = 'phone';
function vaultRoute() { if (/^#\/?vault\/?$/i.test(location.hash) && S.ui === 'phone') openCams(); }
window.addEventListener('hashchange', vaultRoute);
{ const row = $('#softSkin') && $('#softSkin').closest('.row'); if (row) row.remove();
  const g = $('#setSheet .group');
  if (g) { const d = document.createElement('div'); d.className = 'row'; d.innerHTML = '<span>The Vault<small>every other camera: the digicams, film, camcorders n the newer iphones</small></span><button class="dbtn" id="vaultBtn" type="button">Open</button>'; g.insertBefore(d, g.firstChild); $('#vaultBtn').addEventListener('click', () => openCams()); }
  const h = $('#camSheet header h2'); if (h) h.textContent = 'The Vault'; }
/* no beauty filters, skin smoothing or touch-ups anywhere */
S.bt.on = false; S.btMax = false; S.softSkin = false;

/* ---------- Camera Roll: 4-across grid, full-screen viewer with swipe, share and delete ---------- */
$('#app').insertAdjacentHTML('beforeend',
  '<section class="crview" id="crView" aria-label="Camera Roll photo" hidden>' +
  '<div class="crstage" id="crStage"><img id="crImg" alt=""><video id="crVid" playsinline controls hidden></video></div>' +
  '<header class="crtop"><button type="button" class="crbtn back" id="crDone">Camera Roll</button><b id="crCount"></b><button type="button" class="crbtn" id="crEdit">Edit</button></header>' +
  '<footer class="crbot"><button type="button" id="crShare" aria-label="Share or save to Photos"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M5 13v10h18V13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 17V4M9 8.5 14 3.5l5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
  '<button type="button" id="crFav" aria-label="Favorite" aria-pressed="false"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M14 24S3.5 17.6 3.5 10.4A5.6 5.6 0 0 1 14 7.6a5.6 5.6 0 0 1 10.5 2.8C24.500 17.6 14 24 14 24z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg></button>' +
  '<span id="crName"></span>' +
  '<button type="button" id="crDel" aria-label="Delete"><svg viewBox="0 0 28 28" aria-hidden="true"><path d="M5 8h18M11 8V5h6v3M7.500 8l1 15.500h11L20.500 8M11.500 12v8M16.500 12v8" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></footer>' +
  '<div class="crask" id="crAsk" hidden><div class="crsheet"><button type="button" class="red" id="crDelYes">Delete Photo</button><button type="button" id="crDelNo">Cancel</button></div></div></section>');
const CR = { list:[], i:0 };
function crOpen(p) {
  CR.list = bookList().slice(); CR.i = Math.max(0, CR.list.indexOf(p));
  $('#crView').hidden = false; $('#crView').classList.remove('bare'); crShow(0);
}
function crClose() { const v = $('#crVid'); v.pause(); v.removeAttribute('src'); try { v.load(); } catch (e) {} $('#crAsk').hidden = true; $('#crView').hidden = true; }
function crShow(dir) {
  const p = CR.list[CR.i]; if (!p) { crClose(); return; }
  S.current = p;
  const im = $('#crImg'), v = $('#crVid'), isV = p.kind === 'video';
  v.pause(); im.hidden = isV; v.hidden = !isV;
  if (isV) { if (p.poster) v.poster = p.poster; else v.removeAttribute('poster'); v.src = p.url; } else { v.removeAttribute('src'); im.src = p.url; }
  $('#crCount').textContent = (CR.i + 1) + ' of ' + CR.list.length;
  $('#crEdit').style.visibility = isV || p.gif ? 'hidden' : '';
  $('#crName').textContent = (p.name || '') + (isV && p.dur ? ' · ' + fmtDur(p.dur) : '');
  $('#crFav').setAttribute('aria-pressed', p.fav ? 'true' : 'false');
  $('#crDelYes').textContent = isV ? 'Delete Video' : 'Delete Photo';
  const st = $('#crStage'); st.classList.remove('inL', 'inR'); if (dir) { void st.offsetWidth; st.classList.add(dir > 0 ? 'inL' : 'inR'); }
}
function crStep(d) { const n = clamp(CR.i + d, 0, CR.list.length - 1); if (n === CR.i) return; CR.i = n; crShow(d); }
$('#crDone').addEventListener('click', crClose);
$('#crShare').addEventListener('click', () => saveItem(CR.list[CR.i]));
$('#crFav').addEventListener('click', () => { const p = CR.list[CR.i]; if (!p) return; p.fav = !p.fav; $('#crFav').setAttribute('aria-pressed', p.fav ? 'true' : 'false'); if (p.stored) rollMeta(p); else rollSave(p); renderRoll(); });
$('#crEdit').addEventListener('click', () => { const p = CR.list[CR.i]; if (!p || p.kind !== 'photo') return; crClose(); closeSheets(true); S.current = p; $('#backEdit').click(); });
$('#crDel').addEventListener('click', () => { $('#crAsk').hidden = false; });
$('#crDelNo').addEventListener('click', () => { $('#crAsk').hidden = true; });
$('#crAsk').addEventListener('click', e => { if (e.target.id === 'crAsk') $('#crAsk').hidden = true; });
$('#crDelYes').addEventListener('click', async () => {
  const p = CR.list[CR.i]; $('#crAsk').hidden = true; if (!p) return;
  CR.list.splice(CR.i, 1); await rollDelete(p); syncIosThumb();
  if (!CR.list.length) { crClose(); return; }
  CR.i = Math.min(CR.i, CR.list.length - 1); crShow(-1);
});
{ const st = $('#crStage'); let sx = null, sy = 0, moved = false;
  st.addEventListener('pointerdown', e => { if (e.target.id === 'crVid' && e.offsetY > e.target.clientHeight - 60) { sx = null; return; } sx = e.clientX; sy = e.clientY; moved = false; });
  st.addEventListener('pointermove', e => { if (sx != null && Math.abs(e.clientX - sx) > 12) moved = true; });
  const end = e => { if (sx == null) return; const dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.3) crStep(dx < 0 ? 1 : -1);
    else if (!moved && Math.abs(dy) < 10 && e.target.id !== 'crVid') $('#crView').classList.toggle('bare'); };
  st.addEventListener('pointerup', end); st.addEventListener('pointercancel', () => { sx = null; });
}
document.addEventListener('keydown', e => { if ($('#crView').hidden) return; if (e.key === 'ArrowRight') crStep(1); else if (e.key === 'ArrowLeft') crStep(-1); else if (e.key === 'Escape') crClose(); });
window.__e3 = { E3K, E3L, SM, TL, CR, setE3Mode, e3Develop, e3Grab, e3Movie, smShoot, smDone, tlToggle, crOpen, syncE3 };

