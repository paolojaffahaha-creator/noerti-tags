/* Nörti Arena als App: Service Worker anmelden + „App installieren“-Knopf in der Kopfzeile.
   Android/Chrome/Edge: echter Installationsdialog. iPhone/iPad: kurze Anleitung (Teilen → Zum Home-Bildschirm). */
(function () {
  const ROOT = new URL('../', document.currentScript.src).href;
  if ('serviceWorker' in navigator) {
    addEventListener('load', () => navigator.serviceWorker.register(ROOT + 'sw.js', { scope: ROOT }).catch(() => {}));
  }

  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (standalone) { document.documentElement.classList.add('is-app'); return; }

  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let deferred = null;

  function pill() {
    let b = document.getElementById('installApp');
    if (b) return b;
    const nav = document.querySelector('header.top .navr');
    if (!nav) return null;
    b = document.createElement('button');
    b.id = 'installApp'; b.type = 'button'; b.className = 'pill qpill install-pill';
    b.title = 'Als App installieren'; b.setAttribute('aria-label', 'Nörti Arena als App installieren');
    b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3v11m0 0-4.5-4.5M12 14l4.5-4.5M5 16v3h14v-3" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    b.addEventListener('click', install);
    nav.prepend(b);
    return b;
  }

  async function install() {
    if (deferred) {
      deferred.prompt();
      const { outcome } = await deferred.userChoice.catch(() => ({}));
      deferred = null;
      if (outcome === 'accepted') document.getElementById('installApp')?.remove();
      return;
    }
    howto();
  }

  function howto() {
    const d = document.createElement('dialog');
    d.className = 'install-dlg';
    const share = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" style="vertical-align:-3px"><path d="M12 15V3m0 0L8 7m4-4 4 4M6 11H5v10h14V11h-1" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    d.innerHTML = `<img src="${ROOT}app/icons/icon-192.png" alt="" width="72" height="72">
      <h2>Nörti Arena als App</h2>
      ${ios ? `<ol><li>Unten in Safari auf <b>Teilen</b> ${share} tippen</li><li><b>Zum Home-Bildschirm</b> wählen</li><li>Oben rechts <b>Hinzufügen</b></li></ol>
        <p class="small muted">Geht nur in Safari. In einem anderen Browser: Seite zuerst in Safari öffnen.</p>`
      : `<ol><li>Browser-Menü öffnen (<b>⋮</b> oben rechts)</li><li><b>App installieren</b> bzw. <b>Zum Startbildschirm hinzufügen</b> wählen</li></ol>`}
      <form method="dialog"><button class="btn-main">Alles klar</button></form>`;
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }

  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; pill(); });
  addEventListener('appinstalled', () => { deferred = null; document.getElementById('installApp')?.remove(); });
  if (ios) {
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', pill); else pill();
  }
})();

/* Push-Nachrichten: Glocke in der Kopfzeile (nur für Spieler mit Namen).
   Einschalten → Erlaubnis fragen, Handy beim Push-Dienst anmelden, Abo in Supabase speichern (Nachtrag 023).
   Danach meldet die Datenbank über die Edge Function „push“, sobald der Gegner auf dich wartet.
   iPhone/iPad: geht nur in der installierten App (ab iOS 16.4) – im Browser erklärt die Glocke das. */
(function () {
  const N = window.Noerti;
  if (!N || N.MOCK || /\/editor\//.test(location.pathname)) return;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const kann = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const nurApp = !kann && ios && !standalone;
  if (!kann && !nurApp) return;
  const MERK = 'noerti-push';
  let an = false;

  const b64 = (s) => Uint8Array.from(atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  const gleich = (buf, arr) => { if (!buf) return false; const a = new Uint8Array(buf); return a.length === arr.length && a.every((x, i) => x === arr[i]); };
  const reg = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('Die App ist noch nicht bereit – Seite neu laden')), 8000))]);
  const fehler = (e) => {
    const m = N.errMsg(e);
    N.toast(/push_abo|push_test/.test(m) && /find|schema|exist/i.test(m) ? 'Push: SQL-Nachtrag 023 fehlt noch' : m, 'err');
  };
  const speichern = (sub) => { const j = sub.toJSON(); return N.api.pushAboSpeichern(j.endpoint, j.keys.p256dh, j.keys.auth); };

  const GLOCKE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20.5a2.2 2.2 0 0 0 4 0" fill="FILL" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  function setAn(v) {
    an = v;
    const b = document.getElementById('pushBell');
    if (!b) return;
    b.classList.toggle('an', v);
    b.innerHTML = GLOCKE.replace('FILL', v ? 'currentColor' : 'none');
    b.title = v ? 'Benachrichtigungen sind an' : 'Benachrichtigen, wenn du dran bist';
    b.setAttribute('aria-label', b.title);
  }

  function dialog(html, knoepfe) {
    const d = document.createElement('dialog');
    d.className = 'install-dlg push-dlg';
    d.innerHTML = `<p class="push-gross" aria-hidden="true">🔔</p>${html}<div class="push-knoepfe"></div>`;
    const k = d.querySelector('.push-knoepfe');
    for (const [text, fn, cls] of knoepfe) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls || 'btn-main'; b.textContent = text;
      b.addEventListener('click', async () => { if (!fn) return d.close(); b.disabled = true; try { await fn(); d.close(); } catch (e) { fehler(e); } finally { b.disabled = false; } });
      k.append(b);
    }
    document.body.append(d);
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }

  // Erlaubnis zuerst (iPhone: muss direkt auf das Antippen folgen), dann Push-Dienst und Supabase. null = nicht erlaubt
  async function abonnieren() {
    if (Notification.permission === 'denied') { blockiert(); return null; }
    const p = await Notification.requestPermission();
    if (p !== 'granted') { if (p === 'denied') blockiert(); return null; }
    const key = b64(await N.api.pushKey());
    const r = await reg();
    let sub = await r.pushManager.getSubscription();
    if (sub && !gleich(sub.options && sub.options.applicationServerKey, key)) { await sub.unsubscribe().catch(() => {}); sub = null; }
    if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    await N.api.ensureUser();
    await speichern(sub);
    localStorage.setItem(MERK, '1');
    setAn(true);
    return sub;
  }
  async function einschalten() {
    if (await abonnieren()) N.toast('🔔 An! Du bekommst Bescheid, sobald dein Gegner auf dich wartet.');
  }
  // für die Spielleitung (liga/#admin): Handy anmelden bzw. Abo-Adresse dieses Handys
  if (!nurApp) N.push = {
    sicherstellen: abonnieren,
    async endpoint() { const sub = Notification.permission === 'granted' ? await (await reg()).pushManager.getSubscription() : null; return sub ? sub.endpoint : null; },
  };

  async function ausschalten() {
    const sub = await (await reg()).pushManager.getSubscription();
    if (sub) { await N.api.pushAboLoeschen(sub.endpoint).catch(() => {}); await sub.unsubscribe().catch(() => {}); }
    localStorage.removeItem(MERK);
    setAn(false);
    N.toast('🔕 Benachrichtigungen sind aus');
  }

  function blockiert() {
    dialog(`<h2>Benachrichtigungen blockiert</h2><p>Du hast sie für diese Seite abgelehnt. Erlauben kannst du sie wieder in den
      ${ios ? '<b>Einstellungen → Mitteilungen → Nörti Arena</b>' : 'Seiten-Einstellungen (Schloss bzw. ⋮ neben der Adresse → <b>Benachrichtigungen</b>)'}.
      Danach nochmal auf die Glocke tippen.</p>`, [['Alles klar']]);
  }

  function klick() {
    if (nurApp) {
      dialog(`<h2>Erst als App installieren</h2><p>Auf dem iPhone gibt es Benachrichtigungen nur in der App:</p>
        <ol><li>In Safari auf <b>Teilen</b> tippen → <b>Zum Home-Bildschirm</b></li><li>Die Nörti Arena vom Home-Bildschirm öffnen</li><li>Dort auf die 🔔 tippen</li></ol>`, [['Alles klar']]);
      return;
    }
    if (an) {
      dialog(`<h2>Benachrichtigungen sind an</h2><p>Dein Handy meldet sich, wenn dein Gegner im Liga-Duell auf dich wartet
        oder eine Frist naht, bei neuen Spieltagen, Chat und Tauschangeboten.</p>`,
        [['Test schicken', async () => { await N.api.pushTest(); N.toast('Test ist unterwegs – gleich sollte es klingeln'); }],
         ['Ausschalten', ausschalten, 'btn'], ['Schließen', null, 'btn']]);
      return;
    }
    dialog(`<h2>Benachrichtigen, wenn du dran bist?</h2><p>Dein Handy meldet sich, sobald dein Gegner im Liga-Duell
      gewählt, aufgestellt oder gezogen hat und auf dich wartet. Außerdem: rechtzeitig vor Zeitstrafen und Fristen, neue Spieltage, Chat und Tauschangebote.</p>
      <p class="small muted">Gilt für dieses Handy. Ausschalten geht jederzeit über die Glocke.</p>`,
      [['Einschalten', einschalten], ['Lieber nicht', null, 'btn']]);
  }

  async function start() {
    const nav = document.querySelector('header.top .navr');
    if (!nav || document.getElementById('pushBell')) return;
    let me = null;
    try { me = await N.api.me(); } catch {}
    if (!me || !me.name) return;
    const b = document.createElement('button');
    b.id = 'pushBell'; b.type = 'button'; b.className = 'pill qpill push-pill';
    b.addEventListener('click', klick);
    nav.prepend(b);
    setAn(false);
    if (nurApp || Notification.permission !== 'granted') return;
    try {   // Stand prüfen; war die Glocke hier schon an (Kontowechsel, neues Abo), still neu eintragen
      const sub = await (await reg()).pushManager.getSubscription();
      if (!sub) return;
      if (await N.api.pushAboDa(sub.endpoint)) setAn(true);
      else if (localStorage.getItem(MERK) === '1') { await speichern(sub); setAn(true); }
    } catch {}
  }
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start); else start();
})();
