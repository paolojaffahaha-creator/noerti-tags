/* Nörti Liga – Eröffnungs-Show zum Anpfiff (Nachtrag 011): Feuerwerk „Spieltag 1“ → Glücksrad (Gruppen) → Gruppen → Spieltag 1.
   Das Rad spielt nur die gespeicherte Ziehung ab (bei allen gleich). Jederzeit schließbar; „Direkt zu den Gruppen“ überspringt das Rad.
   Aufruf: LigaEroeffnung.zeigen({ saison, ziehung: [{name, gruppe}], ich, ringHtml, spieleHtml, fristText, onGesehen, onClose, onOeffnen(paarungId) }) */
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const reduced = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };
  const COL = ['#FFD23F', '#7A4DE8', '#F06A1D', '#2E9E58', '#FFFFFF', '#FF7EB6'];
  const SEG = ['#EDE6FD', '#FDE9DC', '#DDF1E4', '#FFFFFF'];
  const CSS = `
  .eroe{position:fixed;inset:0;z-index:60;overflow-y:auto;color:var(--ink);background:var(--paper) radial-gradient(var(--dot) 1.2px,transparent 1.2px) 0 0/18px 18px}
  .eroe .in{max-width:460px;min-height:100%;margin:0 auto;padding:calc(18px + env(safe-area-inset-top)) 18px calc(24px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:12px}
  .eroe.nacht{background:#14131A;color:#fff}
  .eroe.nacht .in{justify-content:center;align-items:center;text-align:center}
  .eroe canvas.fw{position:fixed;inset:0;width:100%;height:100%;pointer-events:none}
  .eroe .zu{position:fixed;top:calc(12px + env(safe-area-inset-top));right:12px;z-index:2;font:500 13px var(--body);border-radius:99px;padding:7px 12px;min-height:36px;cursor:pointer;background:var(--white);color:var(--ink);border:2px solid var(--ink)}
  .eroe.nacht .zu{background:none;color:#C9C8D2;border:1px solid #55535F}
  .eroe .kick{position:relative;font:400 20px var(--disp);opacity:0;transform:translateY(10px);transition:opacity .4s,transform .4s}
  .eroe .kick.da{opacity:1;transform:none}
  .eroe .stamp{position:relative;font:400 clamp(40px,13vw,58px)/.95 var(--disp);color:var(--marker);white-space:nowrap;text-shadow:4px 4px 0 var(--sound),8px 8px 0 #000;transform:scale(0) rotate(-8deg);opacity:0}
  .eroe .stamp.da{animation:eroeStamp .55s cubic-bezier(.2,1.6,.4,1) forwards}
  @keyframes eroeStamp{to{transform:scale(1) rotate(-4deg);opacity:1}}
  .eroe .tag1{margin-top:20px;font-size:clamp(32px,11vw,44px);color:#fff;text-shadow:3px 3px 0 var(--street)}
  .eroe .sub{font:400 15px var(--body);color:#C9C8D2;margin:6px 0 0}
  .eroe.nacht .btn-main{position:relative;max-width:320px;margin-top:22px;opacity:0;transition:opacity .4s}
  .eroe.nacht .btn-main.da{opacity:1}
  .eroe .stag{font:700 11px var(--body);border:2px solid var(--ink);border-radius:99px;padding:1px 9px;background:var(--marker);align-self:flex-start}
  .eroe h2{font:400 26px/1.05 var(--disp);margin:0}
  .eroe .rad{position:relative;width:min(100%,300px);aspect-ratio:1;align-self:center}
  .eroe .rad svg{width:100%;height:100%;display:block}
  .eroe .rad g{transform-origin:150px 150px}
  .eroe .ptr{position:absolute;left:50%;top:-6px;transform:translateX(-50%);border-left:14px solid transparent;border-right:14px solid transparent;border-top:26px solid var(--ink);filter:drop-shadow(0 -2px 0 var(--marker))}
  .eroe .treffer{font:400 22px var(--disp);text-align:center;min-height:28px}
  .eroe .grps{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .eroe .grp{border:2px solid var(--ink);border-radius:14px;padding:8px;background:var(--white);display:flex;flex-direction:column;gap:4px;min-height:60px}
  .eroe .grp b{font:400 14px var(--disp);color:#fff;border:2px solid var(--ink);border-radius:99px;padding:1px 8px;align-self:flex-start}
  .eroe .grp.A b{background:var(--sound)} .eroe .grp.B b{background:var(--street)}
  .eroe .slot{font:700 14px var(--body);border:2px solid var(--ink);border-radius:10px;padding:3px 8px;animation:eroePop .45s cubic-bezier(.2,1.6,.4,1) backwards}
  .eroe .A .slot{background:#EDE6FD} .eroe .B .slot{background:#FDE9DC} .eroe .slot.ich{background:var(--marker)}
  @keyframes eroePop{from{transform:scale(.3);opacity:0}}
  .eroe .knoepfe{display:grid;grid-template-columns:1.3fr 1fr;gap:8px}
  .eroe .knoepfe .btn{font:700 14px var(--body)}
  .eroe .konf{position:fixed;inset:0;pointer-events:none;z-index:1}
  .eroe .spiele{display:flex;flex-direction:column;gap:8px}
  .eroe .spiele>*{animation:eroePop .5s backwards}
  @media (prefers-reduced-motion: reduce){.eroe .stamp.da,.eroe .slot,.eroe .spiele>*{animation:none;transform:none;opacity:1}.eroe .rad g{transition:none!important}}`;

  function zeigen(o) {
    if (!document.getElementById('eroe-css')) { const st = document.createElement('style'); st.id = 'eroe-css'; st.textContent = CSS; document.head.appendChild(st); }
    const el = document.createElement('div'); el.className = 'eroe'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Eröffnung der Saison');
    document.body.appendChild(el); document.body.style.overflow = 'hidden';
    let timers = [], raf = 0, gesehen = false, zu = false;
    const later = (fn, ms) => timers.push(setTimeout(fn, reduced() ? Math.min(ms, 150) : ms));
    const clear = () => { timers.forEach(clearTimeout); timers = []; cancelAnimationFrame(raf); };
    const merken = () => { if (!gesehen) { gesehen = true; try { o.onGesehen && o.onGesehen(); } catch {} } };
    const schliessen = () => { if (zu) return; zu = true; clear(); merken(); el.remove(); document.body.style.overflow = ''; o.onClose && o.onClose(); };
    const zuKnopf = '<button class="zu" data-zu>Schließen ✕</button>';
    const bindZu = () => el.querySelectorAll('[data-zu]').forEach((b) => b.onclick = schliessen);
    const ziehung = o.ziehung || [];

    // ---------- 1. Feuerwerk ----------
    function feuer() {
      clear(); el.className = 'eroe nacht';
      el.innerHTML = `<canvas class="fw"></canvas>${zuKnopf}<div class="in">
        <div class="kick" id="e1">NÖRTI LIGA · ${esc(String(o.saison.name).toUpperCase())}</div>
        <div class="stamp" id="e2">ANPFIFF!</div>
        <div class="kick tag1" id="e3">SPIELTAG 1</div>
        <p class="kick sub" id="e4">Die Saison ist eröffnet. Jetzt wird gelost, wer in welche Gruppe kommt.</p>
        <button class="btn-main" id="e5">GRUPPEN AUSLOSEN</button></div>`;
      bindZu();
      const $ = (id) => el.querySelector('#' + id);
      $('e5').onclick = rad;
      later(() => $('e1').classList.add('da'), 300);
      later(() => { $('e2').classList.add('da'); try { if (navigator.userActivation && navigator.userActivation.hasBeenActive && navigator.vibrate) navigator.vibrate([30, 40, 60]); } catch {} }, 1300);
      later(() => { $('e3').classList.add('da'); boom(); }, 2100);
      later(() => $('e4').classList.add('da'), 2900);
      later(() => $('e5').classList.add('da'), 3500);
      if (!reduced()) feuerwerk(el.querySelector('canvas'));
    }
    let boom = () => {};
    function feuerwerk(cv) {
      const W = innerWidth, H = innerHeight, dpr = devicePixelRatio || 1;
      cv.width = W * dpr; cv.height = H * dpr; const c = cv.getContext('2d'); c.scale(dpr, dpr);
      const P = [], R = [];
      const platzen = (x, y, col) => { for (let i = 0; i < 46; i++) { const a = Math.PI * 2 * i / 46, v = 2 + Math.random() * 2.6; P.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, col, k: 0 }); } };
      boom = () => { for (let i = 0; i < 110; i++) P.push({ x: W / 2, y: H * 0.45, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 9 - 2, life: 1.6, col: COL[i % COL.length], k: 1, rot: Math.random() * 6, w: 6 + Math.random() * 5 }); };
      let t = 0;
      const loop = () => {
        t++; c.fillStyle = 'rgba(20,19,26,.28)'; c.fillRect(0, 0, W, H);
        if (t % 26 === 1 && t < 1200) R.push({ x: W * (0.15 + Math.random() * 0.7), y: H, vy: -(7 + Math.random() * 3), ziel: H * (0.12 + Math.random() * 0.3), col: COL[Math.random() * COL.length | 0] });
        for (let i = R.length - 1; i >= 0; i--) { const q = R[i]; q.y += q.vy; c.fillStyle = q.col; c.fillRect(q.x - 1.5, q.y, 3, 10); if (q.y < q.ziel) { platzen(q.x, q.y, q.col); R.splice(i, 1); } }
        for (let i = P.length - 1; i >= 0; i--) {
          const p = P[i]; p.x += p.vx; p.y += p.vy; p.vy += p.k ? 0.22 : 0.06; p.vx *= 0.985; p.life -= p.k ? 0.006 : 0.016;
          if (p.life <= 0 || p.y > H + 20) { P.splice(i, 1); continue; }
          c.globalAlpha = Math.min(1, p.life); c.fillStyle = p.col;
          if (p.k) { p.rot += 0.15; c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.fillRect(-p.w / 2, -p.w / 4, p.w, p.w / 2); c.restore(); } else c.fillRect(p.x, p.y, 3, 3);
          c.globalAlpha = 1;
        }
        raf = requestAnimationFrame(loop);
      };
      loop();
    }
    function konfetti() {
      if (reduced()) return;
      const cv = document.createElement('canvas'); cv.className = 'konf'; el.appendChild(cv);
      const W = innerWidth, H = innerHeight; cv.width = W; cv.height = H; const c = cv.getContext('2d');
      const P = Array.from({ length: 90 }, (_, i) => ({ x: W / 2, y: H * 0.3, vx: (Math.random() - 0.5) * 12, vy: -Math.random() * 8, r: 0, col: COL[i % 4] }));
      let f = 0; const loop = () => { c.clearRect(0, 0, W, H); P.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.r += 0.2; c.save(); c.translate(p.x, p.y); c.rotate(p.r); c.fillStyle = p.col; c.fillRect(-4, -2, 8, 4); c.restore(); });
        if (++f < 110 && cv.isConnected) requestAnimationFrame(loop); else cv.remove(); };
      loop();
    }

    // ---------- 2. Glücksrad: die gespeicherte Ziehung nacheinander abspielen ----------
    const slot = (z, i) => `<div class="slot ${z.name === o.ich ? 'ich' : ''}" style="animation-delay:${(i || 0) * 0.12}s">${esc(z.name)}${z.name === o.ich ? ' (du)' : ''}</div>`;
    function rad() {
      clear(); el.className = 'eroe';
      let k = 0, winkel = 0, dreht = false;
      let rest = ziehung.map((z) => z.name).sort(() => Math.random() - 0.5);
      el.innerHTML = `${zuKnopf}<div class="in"><span class="stag">SPIELTAG 1</span><h2>AUSLOSUNG DER GRUPPEN</h2>
        <div class="rad"><svg viewBox="0 0 300 300" aria-label="Glücksrad mit den Spielern"><g id="er-g"></g><circle cx="150" cy="150" r="20" fill="#18171C"/><circle cx="150" cy="150" r="8" fill="#FFD23F"/></svg><div class="ptr"></div></div>
        <div class="treffer" id="er-t" aria-live="polite"></div>
        <div class="grps"><div class="grp A" id="er-A"><b>GRUPPE A</b></div><div class="grp B" id="er-B"><b>GRUPPE B</b></div></div>
        <div class="knoepfe"><button class="btn-main" id="er-spin">DREHEN</button><button class="btn" id="er-skip">Direkt zu den Gruppen</button></div></div>`;
      bindZu();
      const g = el.querySelector('#er-g'), hit = el.querySelector('#er-t');
      const zeichnen = () => {
        const n = rest.length, a = 360 / n;
        g.innerHTML = rest.map((name, i) => {
          const a0 = (i * a - 90) * Math.PI / 180, a1 = ((i + 1) * a - 90) * Math.PI / 180, m = (i + 0.5) * a - 90;
          const p = (w) => `${150 + 140 * Math.cos(w)} ${150 + 140 * Math.sin(w)}`;
          const fill = name === o.ich ? '#FFD23F' : SEG[i % 4];
          const form = n === 1 ? `<circle cx="150" cy="150" r="140" fill="${fill}" stroke="#18171C" stroke-width="3"/>`
            : `<path d="M150 150 L${p(a0)} A140 140 0 ${a > 180 ? 1 : 0} 1 ${p(a1)} Z" fill="${fill}" stroke="#18171C" stroke-width="3"/>`;
          const kurz = name.length > 10 ? name.slice(0, 9) + '…' : name;
          return `${form}<text transform="rotate(${m} 150 150) translate(228 150)" text-anchor="middle" dominant-baseline="middle" style="font:400 ${n > 6 ? 13 : 16}px var(--disp);fill:#18171C">${esc(kurz)}</text>`;
        }).join('');
      };
      const drehen = () => {
        if (dreht || k >= ziehung.length) return;
        dreht = true; hit.textContent = '';
        const z = ziehung[k], n = rest.length, a = 360 / n, idx = rest.indexOf(z.name), mitte = (idx + 0.5) * a;
        const ziel = 5 * 360 + (360 - mitte) + (Math.random() - 0.5) * a * 0.6, dauer = reduced() ? 0 : 3400;
        g.style.transition = 'none'; g.style.transform = `rotate(${winkel % 360}deg)`; void g.getBoundingClientRect();
        g.style.transition = `transform ${dauer}ms cubic-bezier(.12,.75,.15,1)`; g.style.transform = `rotate(${ziel}deg)`;
        later(() => {
          hit.innerHTML = `${esc(z.name)} → <span style="color:${z.gruppe === 'A' ? 'var(--sound)' : 'var(--street)'}">Gruppe ${esc(z.gruppe)}</span>`;
          el.querySelector('#er-' + z.gruppe).insertAdjacentHTML('beforeend', slot(z));
          if (z.name === o.ich) konfetti();
          k++;
          later(() => {
            rest = rest.filter((x) => x !== z.name); winkel = 0; g.style.transition = 'none'; g.style.transform = 'rotate(0deg)';
            dreht = false;
            if (rest.length) zeichnen(); else gruppen();
          }, 900);
        }, dauer + 50);
      };
      zeichnen();
      el.querySelector('#er-spin').onclick = drehen;
      el.querySelector('#er-skip').onclick = gruppen;
    }

    // ---------- 3. Die Gruppen stehen ----------
    function gruppen() {
      clear(); el.className = 'eroe';
      const meine = (ziehung.find((z) => z.name === o.ich) || {}).gruppe;
      el.innerHTML = `${zuKnopf}<div class="in"><span class="stag">SPIELTAG 1</span><h2>DIE GRUPPEN STEHEN</h2>
        ${meine ? `<p style="margin:0">Du spielst in <b>Gruppe ${esc(meine)}</b>.</p>` : ''}
        <div class="grps">${['A', 'B'].map((gr) => `<div class="grp ${gr}"><b>GRUPPE ${gr}</b>${ziehung.filter((z) => z.gruppe === gr).map(slot).join('')}</div>`).join('')}</div>
        <p class="small muted" style="margin:0">Die Gruppen zählen für Tabelle und Play-offs: Die besten 2 jeder Gruppe kommen weiter. Gekämpft wird in der Regular Season gegen alle.</p>
        <button class="btn-main" id="er-weiter">SPIELTAG 1 ANSEHEN</button></div>`;
      bindZu();
      konfetti();
      el.querySelector('#er-weiter').onclick = spieltag;
    }

    // ---------- 4. Spieltag 1 ----------
    function spieltag() {
      clear(); el.className = 'eroe'; merken();
      el.innerHTML = `${zuKnopf}<div class="in"><span class="stag">SPIELTAG 1</span><h2>DER RING IST GEZOGEN</h2>
        <span class="small muted">Jeder kämpft gegen seine beiden Nachbarn${o.fristText ? ' · ' + esc(o.fristText) : ''}</span>
        <div class="card" style="padding:6px">${o.ringHtml || ''}</div>
        ${o.spieleHtml ? `<h3>Deine Gegner</h3><div class="spiele">${o.spieleHtml}</div>` : ''}
        <button class="btn-main" data-zu>LOS GEHT'S</button></div>`;
      bindZu();
      el.querySelectorAll('.spiele [data-open]').forEach((b) => b.onclick = (e) => { e.preventDefault(); schliessen(); o.onOeffnen && o.onOeffnen(+b.dataset.open); });
    }

    feuer();
    return { schliessen };
  }
  window.LigaEroeffnung = { zeigen };
})();
