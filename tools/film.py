"""Films the simulator into video/florabot-demo.mp4 (needs playwright, numpy, ffmpeg).
   python3 tools/film.py            full film
   python3 tools/film.py stills     one frame per scene, for checking"""
import pathlib, subprocess, sys, wave
import numpy as np
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / 'video'
W, H, FPS = 1920, 1080, 30
STILLS = len(sys.argv) > 1 and sys.argv[1] == 'stills'

# caption, seconds, setup (runs the simulation up to the moment), rate(sim) = simulated seconds per film second, camera
SCENES = [
 ('title', 5, "set({species:'lily',routine:'home',hour0:7,noise:.6}); until(s=>s.state===4&&!s.busy&&s.t>2400,3); cam=[orbit(1.9,.75,.6,.28),orbit(1.5,.62,.95,.3)]", "1", ''),
 ('Morning. Behind on light, it looks for the sun', 9, "set({species:'lily',routine:'home',hour0:7,noise:.6}); until(s=>s.state===4,1); cam=[wide(.02),wide(.16)]", "3.2", ''),
 ('It keeps up as the sun patch crosses the floor', 7, "set({species:'cactus',routine:'work',hour0:9.1,noise:.6}); until(s=>s.state===4&&!s.busy,3); cam=[wide(.3),wide(.12)]", "1050", ''),
 ('Thirsty. It finds its person and asks', 11, "set({species:'lily',routine:'home',hour0:9,soil0:52,noise:.6,attention:.8}); until(s=>s.state===2,1); cam=[wide(.2,.95,.3),wide(.05,.6,.8)]", "s.goal&&s.goal.face&&!s.p.task?14:2.2", ''),
 ('A person answers, and the plant perks up', 7, "until(s=>s.p.task==='pour',.3); cam=[near(1.25),near(1.0)]", "1", ''),
 ('Nobody home? It waters itself at the station', 10, "set({species:'fern',routine:'away',hour0:10,soil0:56,noise:.6}); until(s=>s.state===2,1); cam=[wide(-.1),wide(-.28)]", "s.pour>0?1:2.6", ''),
 ('Low battery beats everything else', 9, "set({species:'pothos',routine:'work',hour0:13,soil0:60,batt0:80,noise:.6}); until(s=>s.t>5400&&!s.docked&&!s.busy&&s.state!==1,3); s().B=19.9; cam=[wide(.25),wide(.4)]", "3", ''),
 ('Pick it up and the wheels stop', 4.5, "set({species:'pothos',routine:'work',hour0:11,noise:1}); until(s=>s.state===4&&!s.busy,3); s().lift(); cam=[orbit(2.1,.95,.5,.6),orbit(2.0,.9,.8,.6)]", "1", ''),
 ('Put down lost, it reads two wall tags to find its place', 9, "s().x=4.9;s().y=2.1;s().th=.4;s().fault=.01; until(s=>s.fault<=0,.05); cam=[wide(.05),wide(.2)]", "4", ''),
 ('Night. It sleeps on the dock and charges', 9, "set({species:'lily',routine:'home',hour0:19.2,soil0:85,noise:.6}); until(s=>s.hour>20.6,3); cam=[wide(.3),follow(2.3,1.0,-1.2)]", "f<.35?1000:s.state===3&&!s.busy?700:3", ''),
 ('Snake plant: stoic', 1.8, "plant('snake')", "1", ''), ('Golden pothos: balanced', 1.8, "plant('pothos')", "1", ''),
 ('Boston fern: dramatic', 1.8, "plant('fern')", "1", ''), ('Cactus: aloof', 1.8, "plant('cactus')", "1", ''),
 ('end', 5, "set({species:'lily',routine:'home',hour0:7,noise:.6}); until(s=>s.state===4&&!s.busy&&s.t>5000,3); s().joy=1; cam=[wide(.3),wide(.15)]", "1", ''),
]
JS = """() => {
 const V=FloraApp.view,s=()=>FloraApp.sim,C=FloraCore; V.manual=true; V.show.ghost=true;
 const st=document.createElement('style'); st.textContent=`body>*:not(main){display:none!important}#sim{display:block}#sim>*:not(.stage),.views,.mood,.clock{display:none!important}
 .stage{position:fixed!important;inset:0;height:100vh!important}.cap,.hud{position:absolute;left:70px;background:#fff;color:#14281e;border-radius:18px;font-family:var(--head)}
 .cap{bottom:64px;padding:20px 32px;font-size:48px;font-weight:700;line-height:1.1}.hud{top:56px;padding:14px 26px;font-size:30px;display:flex;gap:26px}.hud b{min-width:88px}
 .ttl{position:absolute;left:0;top:0;bottom:0;width:41%;background:#17603f;color:#fff;display:flex;flex-direction:column;justify-content:center;padding:0 80px;font-family:var(--head)}.ttl b{font-size:128px;line-height:1;letter-spacing:-2px}.ttl span{font-size:44px;line-height:1.25;margin-top:28px}`; document.head.append(st);
 const stage=document.querySelector('.stage'),cap=document.createElement('div'),hud=document.createElement('div'),ttl=document.createElement('div'); cap.className='cap';hud.className='hud';ttl.className='ttl'; stage.append(hud,cap,ttl);
 let cam=null; const set=o=>FloraApp.set(o), until=(f,h)=>{let k=0;const T=s().t+3600*14;while(!f(s())&&s().t<T&&k++<2e6)s().step(1);V.pose={};};
 const R=()=>s().room, wide=(a,z=1,k=0)=>()=>{const r=R(),d=Math.max(r.W,r.H*1.15)*1.13*z,x=r.W/2+(s().x-r.W/2)*k,y=-r.H*.47+(-s().y+r.H*.47)*k;return[[x+d*Math.sin(a)*.95,d*.6+.3,y+d*Math.cos(a)*.86],[x,.3,y]]};
 const near=z=>{V.close();V.follow=false;const c=V.cam.position,x=s().x,y=-s().y,q=[x+(c.x-x)*z,.4+(c.y-.4)*z,y+(c.z-y)*z];return()=>[q,[x,.4,y]]};
 const orbit=(d,h,o,y)=>{const a=s().th+o,x=s().x,yy=s().y;return()=>[[x+d*Math.cos(a),h,-yy-d*Math.sin(a)],[x,y,-yy]]};
 const follow=(d,h,a)=>()=>{const x=s().x,y=s().y;return[[C.clamp(x+d*Math.cos(a),.4,R().W-.25),h,Math.min(-y-d*Math.sin(a),2)],[x,.4,-y]]};
 const plant=sp=>{set({species:sp,routine:'away',hour0:12.4,noise:0});const q=s();q.x=3.4;q.y=3.2;q.th=-1.25;q.ekf.set(3.4,3.2,-1.25,.01);q.goal=null;q.path=[];q.state=5;q.think=()=>{};q.dli=9;q.S=80;V.pose={};cam=[orbit(1.75,.72,.15,.34),orbit(1.62,.68,.32,.34)]};
 window.__scene=(text,setup,rate)=>{ cam=null; eval(setup); window.__rate=eval('((s,f)=>'+rate+')'); V.follow=false; cap.textContent=text; cap.style.display=text==='title'||text==='end'?'none':''; ttl.style.display=cap.style.display===''?'none':''; hud.style.display=cap.style.display;
  ttl.innerHTML=text==='title'?'<b>FloraBot</b><span>A plant pot that drives itself to sun, water and power</span>':'<b>Try it</b><span>Open the simulator, pick a plant, and run its day yourself</span>';
  if(ttl.style.display==='')V.cam.setViewOffset(1920,1080,-390,0,1920,1080);else V.cam.clearViewOffset(); window.__cam=null; V.render(0); };
 const draw=V.r.render.bind(V.r); window.__frame=(f,dt,skip)=>{ V.r.render=skip?()=>{}:draw; const sim=s(); sim.advance(window.__rate(sim,f)*dt); const e=f*f*(3-2*f),a=cam[0](),b=cam[1](); const m=i=>a[i].map((v,k)=>v+(b[i][k]-v)*e); let p=m(0),t=m(1); const g=window.__cam; if(g){const k=.12;p=p.map((v,i)=>g[0][i]+(v-g[0][i])*k);t=t.map((v,i)=>g[1][i]+(v-g[1][i])*k);} window.__cam=[p,t];
  V.cam.position.set(...p); V.cam.lookAt(...t); V.render(dt);
  hud.innerHTML='<b>'+String(Math.floor(sim.hour)).padStart(2,'0')+':'+String(Math.floor(sim.hour%1*60)).padStart(2,'0')+'</b><span>'+sim.mood+'</span><span>Battery '+sim.B.toFixed(0)+'%</span><span>Soil '+sim.S.toFixed(0)+'%</span>'; return [sim.state,sim.pour>0,sim.lost]; };
}"""

def soundtrack(path, seconds, cuts):
    """A soft plucked loop and a chirp at each cut, synthesised here so there is nothing to license."""
    sr = 44100; n = int(seconds * sr); a = np.zeros(n + sr * 3, np.float32)
    def note(t, midi, amp, dur=1.6, bright=2.5):
        k = int(t * sr); m = int(dur * sr); x = np.arange(m) / sr; f = 440 * 2 ** ((midi - 69) / 12)
        w = np.exp(-x * 3.2) * (np.sin(2 * np.pi * f * x) + .35 * np.exp(-x * 9) * np.sin(2 * np.pi * f * bright * 1.6 * x)); w[:200] *= np.linspace(0, 1, 200)
        a[k:k + m] += amp * w[:max(0, len(a) - k)]
    beat = .36; chords = [(48, 55, 64, 67, 71), (45, 52, 60, 64, 67), (41, 53, 60, 64, 69), (43, 50, 59, 62, 69)]; order = [0, 2, 3, 4, 3, 2, 4, 3]; i = 0
    while i * beat < seconds - 2:
        c = chords[(i // 16) % 4]
        if i % 8 == 0: note(i * beat, c[0], .20, 2.8, 1.25)
        if (i * 7) % 16 not in (5, 12): note(i * beat, c[order[i % 8]] + 12, .10 + .03 * (i % 4 == 0))
        i += 1
    for t in cuts:
        x = np.arange(int(.09 * sr)) / sr
        for j, f in enumerate((1250, 1700)): k = int((t + .1 + j * .11) * sr); a[k:k + len(x)] += .05 * np.sin(2 * np.pi * (f + 1500 * x) * x) * np.sin(np.pi * x / x[-1])
    a = a[:n]; a[-2 * sr:] *= np.linspace(1, 0, 2 * sr); a *= .8 / np.abs(a).max()
    with wave.open(str(path), 'wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes((a * 32767).astype('<i2').tobytes())

def main():
    OUT.mkdir(exist_ok=True, parents=True); parts = []; cuts = []; clock = 0
    with sync_playwright() as p:
        b = p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
        pg = b.new_page(viewport={'width': W, 'height': H}); pg.on('pageerror', lambda e: print('page error:', e))
        pg.goto((ROOT / 'index.html').as_uri() + '?film=1', wait_until='domcontentloaded'); pg.wait_for_timeout(1200); pg.evaluate(JS)
        for i, (text, secs, setup, rate, _) in enumerate(SCENES):
            n = round(secs * FPS); cuts.append(clock); clock += n / FPS
            pg.evaluate('a => __scene(...a)', [text, setup, rate])
            if STILLS:
                seen = [pg.evaluate('([f,d,s])=>__frame(f,d,s)', [k / n, 1 / FPS, k < n - 1]) for k in range(n)]
                pg.screenshot(path=str(OUT / f'still{i:02}.jpg'), type='jpeg', quality=80); print(i, text, 'states', sorted({s[0] for s in seen}), 'pour', any(s[1] for s in seen), 'lost', seen[0][2], seen[-1][2], flush=True); continue
            part = OUT / f'part{i:02}.mp4'; parts.append(part)
            if part.exists(): 
                for k in range(n): pg.evaluate('([f,d])=>__frame(f,d,true)', [k / n, 1 / FPS])
                continue
            tmp = OUT / f'tmp{i:02}.mp4'
            ff = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-framerate', str(FPS), '-i', '-', '-c:v', 'libx264', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', str(tmp)], stdin=subprocess.PIPE)
            for k in range(n):
                pg.evaluate('([f,d])=>__frame(f,d)', [k / n, 1 / FPS]); ff.stdin.write(pg.screenshot(type='jpeg', quality=92))
            ff.stdin.close()
            if ff.wait(): raise SystemExit('ffmpeg failed')
            tmp.rename(part); print('scene', i, text, flush=True)
        b.close()
    if STILLS: return
    (OUT / 'list.txt').write_text(''.join(f"file '{x.name}'\n" for x in parts)); soundtrack(OUT / 'music.wav', clock, cuts)
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-i', str(OUT / 'list.txt'), '-i', str(OUT / 'music.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-b:v', '1700k', '-maxrate', '3500k', '-bufsize', '7000k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', str(ROOT / 'video/florabot-demo.mp4')], check=True)

main()
