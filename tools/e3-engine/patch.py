#!/usr/bin/env python3
"""Builds the iPhone 3GS engine version of the camera app from the current index.html.
usage: patch.py <src index.html> <out index.html> [--beta]"""
import sys, pathlib
here = pathlib.Path(__file__).parent
src, out = sys.argv[1], sys.argv[2]
beta = '--beta' in sys.argv
s = pathlib.Path(src).read_text(encoding='utf-8')

def rep(old, new, count=1):
    global s
    n = s.count(old)
    if n != count:
        raise SystemExit(f'expected {count} match(es), found {n}: {old[:90]!r}')
    s = s.replace(old, new)

# 1. the main camera + the set of bodies that run on the new engine
rep("const CAMS = {\n  ig:     {", "const CAMS = {\n  ip3:    { n:'iPhone 3GS', sub:'2008-2010 · the main camera. 3 megapixels, soft n warm, iphone 4 flash', skin:'ios' },\n  ig:     {")
rep("const GENS = [2009, 2010, 2011, 2013, 2015, 2016];", "const GENS = [2009, 2010, 2011, 2013, 2015, 2016];\n/* these run on the iPhone 3GS engine (E3, near the end of this file). everything else is in the Vault */\nconst MAIN = new Set(['ip3', 'ig', 'snap']);")

# 2. no beauty filters, smoothing or touch-ups
rep("function btEff() {\n  const b = S.bt,", "function btEff() {\n  const b = Object.assign({}, S.bt, { on:false, polish:0 }),")
rep("function liveAmt() { const b = S.bt; return b.on ?", "function liveAmt() { return 0; const b = S.bt; return b.on ?")
rep(", { k:'warp', n:'Warp', photo:1 }, { k:'beauty', n:'Beautify', photo:1 }, { k:'gu', n:'Locked', photo:1 }]);", ", { k:'warp', n:'Warp', photo:1 }]);")

# 3. engine hooks: viewfinder, shutter, develop, export
rep("function liveFrame(src, mirror, ae, t, ctx, ow, oh, fxi) {\n  const [w, h] = intSize();",
    "function liveFrame(src, mirror, ae, t, ctx, ow, oh, fxi) {\n  if (MAIN.has(S.cam)) return e3Frame(src, mirror, ae, t, ctx, ow, oh, fxi);\n  const [w, h] = intSize();")
rep("async function grabJob(lag, o) {\n  o = o || {};", "async function grabJob(lag, o) {\n  if (MAIN.has(S.cam)) return e3Grab(lag, o);\n  o = o || {};")
rep("  if (S.meta && S.meta.flat) return developFlat();\n  const meta = S.meta, E = camEra(), front = !!meta.front;",
    "  if (S.meta && S.meta.flat) return developFlat();\n  if (MAIN.has(S.devCam)) return e3Develop();\n  const meta = S.meta, E = camEra(), front = !!meta.front;")
rep("function camEra() {\n  const E = Object.assign({}, ERAS[S.year]);", "function camEra() {\n  if (MAIN.has(S.devCam)) return e3Era();\n  const E = Object.assign({}, ERAS[S.year]);")
rep("  const blob = await toBlob(c, 'image/jpeg', .88); dropCv(c);\n  S.shotNo = (S.shotNo + 1) % 10000; store.set('shotNo', S.shotNo);\n  return { kind:'photo', blob, w, h, name:'IMG_' + String(S.shotNo).padStart(4, '0') + '.jpg', url:await blobToDataURL(blob), fx:fxName(), phone:E.phone };",
    "  const blob = await toBlob(c, 'image/jpeg', E.e3 ? .8 : .88); dropCv(c);\n  S.shotNo = (S.shotNo + 1) % 10000; store.set('shotNo', S.shotNo);\n  return { kind:'photo', blob, w, h, name:'IMG_' + String(S.shotNo).padStart(4, '0') + '.jpg', url:await blobToDataURL(blob), fx:fxName(), phone:E.phone, cam:E.e3 ? S.devCam : undefined };")
rep("    if (p) p.job = job; else p = await plainPhoto(job);\n    S.roll.unshift(p);", "    if (p) p.job = job; else p = await plainPhoto(job);\n    if (!p.cam && job.cam) p.cam = job.cam;\n    S.roll.unshift(p);")

# 4. camera bodies: room for the mode bar, stop motion + time-lapse on the shutter
rep("  need: asp => 113 + 307 / asp + 118,\n  fps: ae => liveFps(ae),", "  need: asp => 113 + 307 / asp + 118 + (MAIN.has(S.cam) ? 30 : 0),\n  fps: ae => liveFps(ae),")
rep("  need: () => ios6() ? 427 + 66 : 44 + 427 + 120,", "  need: () => ios6() ? 427 + 66 + (S.cam === 'ip3' ? 30 : 0) : 44 + 427 + 120,")
rep("    if (S.iosMode === 'video') { iosRec(); return; }\n    if (S.iosGrid) {", "    if (S.cam === 'ip3' && S.e3Mode === 'stop') { await smShoot(); return; }\n    if (S.cam === 'ip3' && S.e3Mode === 'lapse') { tlToggle(); return; }\n    if (S.iosMode === 'video') { iosRec(); return; }\n    if (S.iosGrid) {")
rep("  S.cam = id; store.set('cam', id); document.documentElement.dataset.cam = id; S.lz = 1;", "  S.cam = id; store.set('cam', id); document.documentElement.dataset.cam = id; S.lz = 1; e3OnCam(id);")
rep("  S.iosMode = m; store.set('iosMode', m); S.format = SK.ios.format(); prevOk = false; S.iosGrid = false;", "  S.iosMode = m; if (S.cam !== 'ip3') store.set('iosMode', m); S.format = SK.ios.format(); prevOk = false; S.iosGrid = false;")
rep("  requestAnimationFrame(() => {\n    const tr = $('#ioTrack'),", "  if (typeof syncE3 === 'function') syncE3();\n  requestAnimationFrame(() => {\n    const tr = $('#ioTrack'),")
rep("$('#ioPopCams').addEventListener('click', () => { $('#ioPop').hidden = true; openCams(); });", "$('#ioPopCams').addEventListener('click', () => { $('#ioPop').hidden = true; if (MAIN.has(S.cam)) openSheet('#setSheet'); else openCams(); });")
rep('<div class="row"><span>All cameras, roll n settings</span>', '<div class="row"><span>Settings n the Vault</span>')

rep("  if (VID.cur || S.snapRec || iosRecS || RT.rec) { hud(\"stop recording first\"); return; }\n  const prev = S.cam && SK[CAMS[S.cam].skin];", "  if (VID.cur || S.snapRec || iosRecS || RT.rec || TL.on) { hud(\"stop recording first\"); return; }\n  const prev = S.cam && SK[CAMS[S.cam].skin];")
rep("    b.hidden = S.kind === 'video' && !!t.photo;", "    b.hidden = (S.kind === 'video' && !!t.photo) || ((k === 'sun' || k === 'lens') && MAIN.has(S.devCam) && !(S.meta && S.meta.flat));")

# 5. the main screen opens straight on the 3GS; the old menu is the Vault (#vault)
rep("function openHome() {\n  if (S.ui !== 'phone') { startCamera(); return; }\n  S.home = true; openCams(); $('#camSheet').classList.add('home'); $('#camClose').textContent = 'Camera';\n}",
    "function openHome() { startCamera(); vaultRoute(); }")
rep("setCam(store.get('cam', 'ig'), true);", "setCam('ip3', true);")
rep("if (!store.get('menuTip') && S.ui === 'phone' && !S.home) {", "if (!store.get('menuTip') && S.ui === 'phone' && !S.home && !MAIN.has(S.cam)) {")
rep("document.querySelectorAll('#camGrid .ccard').forEach(b => { b.hidden = CAT[b.dataset.cam] !== c; });", "document.querySelectorAll('#camGrid .ccard').forEach(b => { b.hidden = CAT[b.dataset.cam] !== c || b.dataset.cam === 'ig' || b.dataset.cam === 'snap'; });")
rep("    if (b.dataset.year) b.disabled = !!CAMS[S.cam].retro;", "    if (b.dataset.year) b.disabled = !!CAMS[S.cam].retro || MAIN.has(S.cam);")

# 6. Camera Roll replaces the photo book
rep("    else b.addEventListener('click', () => { closeSheets(); openRollItem(p); });\n    g.appendChild(b);", "    else b.addEventListener('click', () => crOpen(p));\n    g.appendChild(b);")
rep("  if (document.documentElement.classList.contains('th-grind')) renderBook();\n}", "}")
rep('<header><h2>Roll</h2>', '<header><h2>Camera Roll</h2>')

# 7. a lost WebGL context forgets the engine's buffers too
rep("  pp = null; rtPP = null; vidTex = null;", "  pp = null; rtPP = null; vidTex = null; e3Reset();")

# 8. the engine itself, its styles
rep("/* ---------- start ---------- */\nVID.mime = pickMime();", (here / 'e3.js').read_text(encoding='utf-8') + "\n/* ---------- start ---------- */\nVID.mime = pickMime();")
rep('</style>\n\n<div id="app">', '</style>\n' + (here / 'e3.css').read_text(encoding='utf-8') + '\n<div id="app">')

if beta:
    rep("MODEL:['models/depth-anything-v2-small-q.onnx',", "MODEL:['../models/depth-anything-v2-small-q.onnx',")

pathlib.Path(out).parent.mkdir(parents=True, exist_ok=True)
pathlib.Path(out).write_text(s, encoding='utf-8')
print('ok', len(s))
