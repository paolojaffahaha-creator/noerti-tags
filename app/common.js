/* Nörti Arena – gemeinsame Basis für Figurenseite und Sammlung.
   Echte Daten kommen aus Supabase. Mit ?mock=1 läuft alles gegen eine Attrappe im Browser (zum Testen, nichts wird gespeichert). */
(function () {
  const ROOT = new URL('../', document.currentScript.src).href;
  const qs = new URLSearchParams(location.search);
  try {
    if (qs.get('mock') === '1') sessionStorage.setItem('noerti-mock', '1');
    if (qs.get('mock') === '0') sessionStorage.removeItem('noerti-mock');
  } catch {}
  let MOCK = false; try { MOCK = sessionStorage.getItem('noerti-mock') === '1'; } catch {}

  const json = (p) => fetch(ROOT + p, { cache: 'no-store' }).then((r) => { if (!r.ok) throw new Error(p + ' fehlt'); return r.json(); });
  let cfgP = null, typesP = null;
  const config = () => (cfgP ||= json('config.json'));
  // Typ-Namen: ein Name aus dem Editor (Spieldaten) überschreibt figuren.json
  const types = () => (typesP ||= Promise.all([json('figuren.json'), gameData().catch(() => null)]).then(([d, g]) => {
    const t = (g && g.data && g.data.typen) || {};
    return (d.figuren || []).map((x) => (t[x.id] && t[x.id].name ? { ...x, name: t[x.id].name } : x));
  }));

  // ---------- Helfer ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const KLASSE = { natur: 'Natur', street: 'Street', sound: 'Sound', original: 'Original' };
  const klasseChip = (k) => `<span class="chip k-${k || 'none'}">${esc((KLASSE[k] || '?').toUpperCase())}</span>`;
  // XP gesamt für Level 2 … 20 (Vorgabe; die Werkstatt kann sie unter regeln.xp_kurve ändern – gleiche Tabelle wie in der Datenbank)
  let XP_KURVE = [40, 90, 150, 220, 300, 390, 500, 630, 780, 950, 1140, 1360, 1610, 1890, 2200, 2540, 2920, 3340, 3800];
  const xpFuer = (level) => (level <= 1 ? 0 : XP_KURVE[Math.min(level, 20) - 2]);
  function levelInfo(xp, level) {
    if (level >= 20) return { pct: 100, text: `${xp} XP · Max-Level` };
    const lo = xpFuer(level), hi = xpFuer(level + 1);
    return { pct: Math.max(0, Math.min(100, Math.round(((xp - lo) / (hi - lo)) * 100))), text: `${xp} / ${hi} XP bis Level ${level + 1}` };
  }
  const fmtDate = (iso) => { try { return new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: '2-digit' }); } catch { return ''; } };
  let toastT = null;
  function toast(msg, kind) {
    let t = document.querySelector('.toast');
    if (!t) { t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.className = 'toast' + (kind === 'err' ? ' err' : '');
    clearTimeout(toastT); toastT = setTimeout(() => t.remove(), kind === 'err' ? 6000 : 3000);
  }
  function sheet(html, onMount) {
    closeSheet();
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><span class="grab"></span>${html}</div>`;
    bg.addEventListener('click', (e) => { if (e.target === bg) closeSheet(); });
    document.body.appendChild(bg);
    const el = bg.querySelector('.sheet');
    onMount && onMount(el);
    const f = el.querySelector('input, textarea, button'); f && f.focus();
    return el;
  }
  function closeSheet() { document.querySelectorAll('.sheet-bg').forEach((n) => n.remove()); }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
  const errMsg = (e) => (e && (e.message || e.error_description)) || String(e);

  // Bild verkleinern → WebP (Fallback JPEG), max. 300 KB
  async function shrinkImage(file) {
    const bmp = await createImageBitmap(file);
    const sc = Math.min(1, 1000 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    for (const type of ['image/webp', 'image/jpeg']) {
      for (const q of [0.82, 0.7, 0.58, 0.45]) {
        const b = await new Promise((r) => c.toBlob(r, type, q));
        if (b && b.type === type && b.size <= 300 * 1024) return b;
      }
    }
    throw new Error('Bild ist zu groß, bitte ein kleineres wählen.');
  }

  // ---------- Echte API (Supabase) ----------
  function realApi() {
    let sbP = null;
    const sb = () => (sbP ||= config().then((c) => window.supabase.createClient(c.supabaseUrl, c.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
    })));
    const rpc = async (fn, args) => { const { data, error } = await (await sb()).rpc(fn, args || {}); if (error) throw error; return data; };
    const redirect = ROOT + 'sammlung/';
    return {
      getFigure: (s) => rpc('get_figure', { p_serial: s }),
      async me() {
        const c = await sb();
        const { data: { session } } = await c.auth.getSession();
        if (!session) return null;
        const u = session.user;
        const { data } = await c.from('profiles').select('display_name').eq('id', u.id).maybeSingle();
        return { id: u.id, anonymous: !!u.is_anonymous, email: u.email || null, pendingEmail: u.new_email || null, name: data ? data.display_name : null };
      },
      async ensureUser() {
        const c = await sb();
        const { data: { session } } = await c.auth.getSession();
        if (session) return;
        const { error } = await c.auth.signInAnonymously();
        if (error) throw error;
      },
      setName: (n) => rpc('set_display_name', { p_name: n }),
      myProfile: () => rpc('my_profile'),
      chooseStarter: (pid) => rpc('choose_starter', { p_public_id: pid }),
      findPlayers: (q, n) => rpc('find_players', { p_q: q || '', p_limit: n || 10 }),
      playerCollection: (name) => rpc('player_collection', { p_name: name }),
      // Anmelden mit Name + PIN über die Edge Function name-login (die E-Mail bleibt auf dem Server)
      async loginName(name, pin) {
        const cfg = await config(), c = await sb();
        const r = await fetch(`${cfg.supabaseUrl}/functions/v1/name-login`, { method: 'POST',
          headers: { 'Content-Type': 'application/json', apikey: cfg.supabaseKey }, body: JSON.stringify({ name, pin }) });
        let j = {}; try { j = await r.json(); } catch {}
        if (!r.ok) throw new Error(j.error || (r.status === 404 ? 'Anmelden mit Name + PIN ist noch nicht eingerichtet' : 'Anmelden hat nicht geklappt'));
        const { error } = await c.auth.setSession({ access_token: j.access_token, refresh_token: j.refresh_token });
        if (error) throw error;
      },
      async setPin(pin) { const { error } = await (await sb()).auth.updateUser({ password: pin }); if (error) throw error; },
      async resetPin(email) { const { error } = await (await sb()).auth.resetPasswordForEmail(email, { redirectTo: redirect }); if (error) throw error; },
      async onRecovery(cb) { (await sb()).auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') cb(); }); },
      claim: (s) => rpc('claim_figure', { p_serial: s }),
      updateFigure: (s, nick, bio, images) => rpc('update_figure', { p_serial: s, p_nickname: nick, p_bio: bio, p_images: images }),
      myCollection: () => rpc('my_collection'),
      myTradedAway: () => rpc('my_traded_away'),
      // Tauschangebote (Nachtrag 013) – Figuren immer per öffentlicher ID
      createOffer: (to, give, want, msg) => rpc('create_offer', { p_to: to, p_give: give, p_want: want, p_message: msg || null }),
      myOffers: () => rpc('my_offers'),
      answerOffer: (id, accept) => rpc('answer_offer', { p_id: id, p_accept: !!accept }),
      cancelOffer: (id) => rpc('cancel_offer', { p_id: id }),
      // Feedback & Wünsche (Nachtrag 025 + 026); die Spielleitung nutzt admin('wuensche' | 'wunsch_setzen' | 'wunsch_verstecken' | 'wunsch_loeschen', …)
      wunschEinreichen: (w) => rpc('wunsch_einreichen', { p_art: w.art, p_titel: w.titel, p_text: w.text, p_figur: w.figur || null, p_kategorie: w.kategorie || null, p_meta: w.meta || null, ...(w.bild ? { p_bild: w.bild } : {}) }),   // ohne Bild läuft es auch ohne Nachtrag 026
      meineWuensche: () => rpc('meine_wuensche'),
      wuenscheListe: (sort) => rpc('wuensche_liste', { p_sort: sort || 'beliebt' }),
      wunschStimme: (id, an) => rpc('wunsch_stimme', { p_id: id, p_an: !!an }),
      wuenscheGesehen: () => rpc('wuensche_gesehen'),
      async wunschZurueckziehen(id, bild) {
        await rpc('wunsch_zurueckziehen', { p_id: id });
        if (bild) await (await sb()).storage.from('wunsch-skizzen').remove([bild]).catch(() => {});
        return true;
      },
      // Skizze/Foto: in den eigenen Ordner, zufälliger Name (Nachtrag 026)
      async wunschSkizzeHochladen(blob) {
        const c = await sb(), { data: { session } } = await c.auth.getSession();
        if (!session) throw new Error('Nicht angemeldet');
        const name = (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).toLowerCase();
        const path = `${session.user.id}/${name}.${blob.type === 'image/jpeg' ? 'jpg' : 'webp'}`;
        const { error } = await c.storage.from('wunsch-skizzen').upload(path, blob, { contentType: blob.type, cacheControl: '86400' });
        if (error) throw error;
        return path;
      },
      async wunschBildUrl(path) { const c = await config(); return `${c.supabaseUrl}/storage/v1/object/public/wunsch-skizzen/${path}`; },
      // Spielleitung: Bild beim Löschen mit entfernen (Speicher-Regeln kennen keine PIN → Konto einmalig zum Admin machen, wie bei Standardbildern)
      async wunschBildLoeschen(path, pin) {
        const c = await sb();
        let { data: { session } } = await c.auth.getSession();
        if (!session) { const { error } = await c.auth.signInAnonymously(); if (error) throw error; }
        await rpc('become_admin', { p_pin: pin });
        const { error } = await c.storage.from('wunsch-skizzen').remove([path]); if (error) throw error;
      },
      // Push-Nachrichten (Nachtrag 023 + Edge Function push)
      async pushKey() {
        const cfg = await config();
        // ohne eingerichtete Function antwortet Supabase ohne CORS → „Failed to fetch“
        const r = await fetch(`${cfg.supabaseUrl}/functions/v1/push`, { headers: { apikey: cfg.supabaseKey } })
          .catch(() => { throw new Error('Push-Nachrichten sind auf dem Server noch nicht eingerichtet (Edge Function „push“)'); });
        let j = {}; try { j = await r.json(); } catch {}
        if (!r.ok || !j.publicKey) throw new Error(j.error || 'Push-Nachrichten sind auf dem Server noch nicht eingerichtet');
        return j.publicKey;
      },
      pushAboSpeichern: (endpoint, p256dh, auth) => rpc('push_abo_speichern', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth }),
      pushAboLoeschen: (endpoint) => rpc('push_abo_loeschen', { p_endpoint: endpoint }),
      pushAboDa: (endpoint) => rpc('push_abo_da', { p_endpoint: endpoint }),
      pushTest: () => rpc('push_test'),
      async offerCount() {   // ohne Sitzung nichts anlegen, einfach 0
        const c = await sb(); const { data: { session } } = await c.auth.getSession();
        return session ? rpc('offer_count') : 0;
      },
      async upload(pid, file, blob) {
        const { error } = await (await sb()).storage.from('figuren-bilder')
          .upload(`${pid}/${file}`, blob, { upsert: true, contentType: blob.type, cacheControl: '60' });
        if (error) throw error;
      },
      async removeImage(pid, file) {
        const { error } = await (await sb()).storage.from('figuren-bilder').remove([`${pid}/${file}`]);
        if (error) throw error;
      },
      async imageUrl(pid, file, v) {
        const c = await config();
        return `${c.supabaseUrl}/storage/v1/object/public/figuren-bilder/${pid}/${file}?v=${encodeURIComponent(v || '')}`;
      },
      async linkEmail(email) {
        const { error } = await (await sb()).auth.updateUser({ email }, { emailRedirectTo: redirect });
        if (error) throw error;
      },
      async signInEmail(email) {
        const { error } = await (await sb()).auth.signInWithOtp({ email, options: { shouldCreateUser: false, emailRedirectTo: redirect } });
        if (error) throw error;
      },
      async signOut() { await (await sb()).auth.signOut(); },
      getGameData: (v) => rpc('get_game_data', v ? { p_version: v } : {}),
      gameDataVersions: () => rpc('game_data_versions'),
      saveGameData: (data, pin, base, note) => rpc('save_game_data', { p_data: data, p_pin: pin, p_base: base, p_note: note || null }),
      chooseReward: (serial, level, option) => rpc('choose_reward', { p_serial: serial, p_level: level, p_option: option }),
      reportMatch2: (m) => rpc('report_match2', { p_client_id: m.id, p_a: m.a, p_b: m.b, p_winner: m.winner, p_rounds: m.rounds, p_reason: m.reason, p_log: m.log, p_game_version: m.version, p_spieler: m.spieler || null }),
      reportMatch: (m) => rpc('report_match', { p_client_id: m.id, p_a: m.a, p_b: m.b, p_winner: m.winner, p_rounds: m.rounds, p_reason: m.reason, p_log: m.log, p_game_version: m.version }),
      leaderboard: (n) => rpc('leaderboard', { p_limit: n || 20 }),
      getFigureById: (pid) => rpc('get_figure_by_id', { p_public_id: pid }),
      friendBook: (pid) => rpc('friend_book', { p_public_id: pid }),
      // Standardbilder (Nachtrag 007)
      typeImages: () => rpc('type_images'),
      async typeImageUrl(file, v) {
        const c = await config();
        return `${c.supabaseUrl}/storage/v1/object/public/typ-bilder/${file}?v=${encodeURIComponent(v || '')}`;
      },
      async uploadTypeImage(typeId, blob, transparent, pin) {
        const c = await sb();
        let { data: { session } } = await c.auth.getSession();
        if (!session) { const { error } = await c.auth.signInAnonymously(); if (error) throw error; }
        await rpc('become_admin', { p_pin: pin });
        const ext = blob.type === 'image/png' ? 'png' : 'webp', file = `${typeId}.${ext}`;
        const { error } = await c.storage.from('typ-bilder').upload(file, blob, { upsert: true, contentType: blob.type, cacheControl: '300' });
        if (error) throw error;
        const old = ext === 'png' ? `${typeId}.webp` : `${typeId}.png`;
        await c.storage.from('typ-bilder').remove([old]).catch(() => {});
        return rpc('set_type_image', { p_type: typeId, p_file: file, p_transparent: !!transparent });
      },
      // Spieler verwalten (Nachtrag 014) – Fehler kommen als {error} zurück
      admin: (fn, pin, args) => rpc('admin_' + fn, { p_pin: pin, ...(args || {}) }).then((r) => { if (r && r.error) throw new Error(r.error); return r; }),
      async removeTypeImage(typeId, pin) {
        const c = await sb();
        let { data: { session } } = await c.auth.getSession();
        if (!session) { const { error } = await c.auth.signInAnonymously(); if (error) throw error; }
        await rpc('become_admin', { p_pin: pin });
        await c.storage.from('typ-bilder').remove([`${typeId}.webp`, `${typeId}.png`]).catch(() => {});
        return rpc('remove_type_image', { p_type: typeId });
      },
      // Online-Liga (Nachtrag 009)
      ligaUebersicht: (id) => rpc('liga_uebersicht', id ? { p_saison: id } : {}),
      ligaEinladung: (code) => rpc('liga_einladung', { p_code: code }),
      ligaBeitreten: (code) => rpc('liga_beitreten', { p_code: code }),
      ligaDuellOeffnen: (p) => rpc('liga_duell_oeffnen', { p_paarung: p }),
      ligaStand: (d, ohneFristen) => rpc('liga_stand', ohneFristen ? { p_duell: d, p_fristen: false } : { p_duell: d }),
      ligaModus: (d, m) => rpc('liga_modus', { p_duell: d, p_modus: m }),
      ligaAufstellung: (d, ids) => rpc('liga_aufstellung', { p_duell: d, p_ids: ids }),
      ligaZug: (d, runde, wahl) => rpc('liga_zug', { p_duell: d, p_runde: runde, p_wahl: wahl }),
      ligaAuszeit: (d) => rpc('liga_auszeit', { p_duell: d }),          // Nachtrag 022: Schachuhr anhalten / weiter
      // Zuschauen und Zurücksetzen (Nachtrag 019)
      ligaZuschauen: (d) => rpc('liga_zuschauen', { p_duell: d }),
      ligaZuruecksetzen: (p, pin, frist) => rpc('liga_duell_zuruecksetzen', { p_paarung: p, p_pin: pin, p_frist: frist || null }),
      ligaFristSetzen: (p, frist, pin) => rpc('liga_frist_setzen', { p_paarung: p, p_frist: frist, p_pin: pin }),   // Nachtrag 020
      ligaErinnern: (ids, pin) => rpc('liga_erinnern', { p_paarungen: ids, p_pin: pin }),   // Nachtrag 024: Push an alle, die dran sind
      pushAdmin: (endpoint, pin, an) => rpc('push_admin', { p_endpoint: endpoint, p_pin: pin, p_an: an === undefined ? null : an }),
      // Chat im Duell (Nachtrag 015)
      ligaChat: (d, nach) => rpc('liga_chat', { p_duell: d, p_nach: nach || 0 }),
      ligaChatSenden: (d, text) => rpc('liga_chat_senden', { p_duell: d, p_text: text }),
      ligaEnde: (d, x) => rpc('liga_ende', { p_duell: d, p_winner: x.winner, p_rounds: x.rounds, p_reason: x.reason, p_lp_a: x.lpA, p_lp_b: x.lpB, p_log: x.log || null }),
      ligaSaisonAnlegen: (x, pin) => rpc('liga_saison_anlegen', { p_name: x.name, p_anmeldeschluss: x.schluss || null, p_start: x.start, p_pin: pin, p_team: x.team || 2 }),
      ligaGruppen: (s, pin) => rpc('liga_gruppen_auslosen', { p_saison: s, p_pin: pin }),
      ligaStarten: (s, pin) => rpc('liga_saison_starten', { p_saison: s, p_pin: pin }),
      ligaPlayoffs: (s, pin) => rpc('liga_playoffs_starten', { p_saison: s, p_pin: pin }),
      ligaWerten: (p, w, pin) => rpc('liga_werten', { p_paarung: p, p_winner: w, p_pin: pin }),
      ligaRaus: (s, name, pin) => rpc('liga_spieler_raus', { p_saison: s, p_name: name, p_pin: pin }),
      ligaRein: (s, name, pin) => rpc('liga_spieler_rein', { p_saison: s, p_name: name, p_pin: pin }),   // Nachtrag 012 (ab 030 auch als Nachzügler)
      ligaNachholspiel: (p, frist, pin) => rpc('liga_nachholspiel', { p_paarung: p, p_frist: frist || null, p_pin: pin }),   // Nachtrag 030
      // Anpfiff (Nachtrag 011)
      ligaSaisonAnpfiff: (x, pin) => rpc('liga_saison_anpfiff', { p_name: x.name, p_anpfiff: x.anpfiff, p_pin: pin, p_team: x.team || 2 }),
      ligaAnpfiffSetzen: (s, t, pin) => rpc('liga_anpfiff_setzen', { p_saison: s, p_anpfiff: t, p_pin: pin }),
      ligaEroeffnungGesehen: (s) => rpc('liga_eroeffnung_gesehen', { p_saison: s }),
      // Online-Kämpfe: freie Herausforderungen ohne Liga (Nachtrag 027) – der Kampf selbst läuft über die liga*-Funktionen
      kampfHerausfordern: (name, team, modus) => rpc('kampf_herausfordern', { p_name: name || null, p_team: team, p_modus: modus }),
      kampfEinladung: (code) => rpc('kampf_einladung', { p_code: code }),
      kampfAnnehmen: (id, code) => rpc('kampf_annehmen', { p_id: id || null, p_code: code || null }),
      kampfAblehnen: (id) => rpc('kampf_ablehnen', { p_id: id }),
      kampfZurueckziehen: (id) => rpc('kampf_zurueckziehen', { p_id: id }),
      kampfRevanche: (d) => rpc('kampf_revanche', { p_duell: d }),
      kampfEinstellung: (aus) => rpc('kampf_einstellung', { p_aus: !!aus }),
      meineKaempfe: () => rpc('meine_kaempfe'),
      ligaFarbeSetzen: (s, f) => rpc('liga_farbe_setzen', { p_saison: s, p_farbe: f }),   // Nachtrag 028
      // Terminfindung (Nachtrag 029)
      ligaTerminVorschlag: (p, zeiten, asy) => rpc('liga_termin_vorschlag', { p_paarung: p, p_zeiten: zeiten || null, p_async: asy ?? null }),
      ligaTerminAnnehmen: (p, z) => rpc('liga_termin_annehmen', { p_paarung: p, p_zeit: z || null }),
      ligaTerminSpaeter: (p, m) => rpc('liga_termin_spaeter', { p_paarung: p, p_min: m }),
      ligaTerminSpaeterAntwort: (p, ok) => rpc('liga_termin_spaeter_antwort', { p_paarung: p, p_ok: ok }),
      ligaBereit: (p) => rpc('liga_bereit', { p_paarung: p }),
      ligaTerminFestlegen: (p, t, asy, pin) => rpc('liga_termin_festlegen', { p_paarung: p, p_termin: t || null, p_async: asy ?? null, p_pin: pin })
    };
  }

  // ---------- Online-Liga: Auslosung (gleicher Plan wie liga_saison_starten in Nachtrag 009, hier für den Testmodus) ----------
  // n Spieler (Index 0..n-1) → [{w, x, y}]: Hin- und Rückrunde, jede Woche jeder genau 2 Kämpfe gegen 2 verschiedene Gegner
  function ringPlan(n, rnd = Math.random) {
    const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const out = [], m = n - 1;
    if (n % 2) {
      const h = m / 2, p1 = shuffle([...Array(h).keys()]), p2 = shuffle([...Array(h).keys()]);
      for (let w = 1; w <= 2 * h; w++) {
        const i = w <= h ? p1[w - 1] : p2[w - h - 1], seq = [];
        for (let k = 0; k < m; k++) { const off = k === 0 ? 0 : k % 2 ? (k + 1) / 2 : -(k / 2); seq.push((((i + off) % m) + m) % m); }
        out.push({ w, x: n - 1, y: seq[0] }, { w, x: seq[m - 1], y: n - 1 });
        for (let k = 0; k < m - 1; k++) out.push({ w, x: seq[k], y: seq[k + 1] });
      }
    } else {
      const perm = shuffle([...Array(m).keys()].map((x) => x + 1));
      for (let w = 1; w <= m; w++) for (const k of [w - 1, w % m]) {
        out.push({ w: perm[w - 1], x: n - 1, y: k });
        for (let j = 1; j <= (n - 2) / 2; j++) out.push({ w: perm[w - 1], x: (k + j) % m, y: (((k - j) % m) + m) % m });
      }
    }
    return out;
  }

  // ---------- Online-Liga im Testmodus: 7 Spieler, Woche 3, der Gegner spielt automatisch mit ----------
  function mockLiga(load, save, wait, fail, M) {
    const DAY = 86400000, FR_K = 50, FR_E = 20;
    const montag = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
    const iso = (d) => new Date(d).toISOString();
    const at = (mo, days, h, mi) => { const x = new Date(mo); x.setDate(x.getDate() + days); x.setHours(h, mi || 0, 0, 0); return x.getTime(); };
    const NEU = { jojo: 'Jojo', tami: 'Tami', kalle: 'Kalle', ronja: 'Ronja & Ben' };
    const nameOf = (s, k) => (k === 'me' ? (s.me && s.me.name) || 'Ich' : s.names[k] || k);
    const frischeOf = (f) => Math.round(Math.min(100, Math.max(0, (f.frische ?? 100) + FR_E * (Date.now() - (f.frische_at || Date.now())) / DAY)));
    function seed(s) {
      Object.assign(s.names, NEU);
      const start = montag(Date.now() - 14 * DAY).getTime();
      const P = (w, a, b, res) => ({ id: s.liga.next++, saison: 1, phase: 'regular', woche: w, serie: 0, nr: 1, a, b,
        sichtbar_ab: at(start, (w - 1) * 7, 8), frist: at(start, (w - 1) * 7 + 6, 22), duell: null,
        winner: res ? res[0] : null, wertung: res ? 'kampf' : null, lp_a: res ? res[1] : null, lp_b: res ? res[2] : null, gespielt_at: res ? at(start, (w - 1) * 7 + 3, 19) : null });
      s.liga = { next: 1, duelle: {}, saisons: [{ id: 1, name: 'Saison 1', code: 'TEST42', status: 'regular', team_groesse: 2, anmeldeschluss: iso(start - DAY), start: iso(start), wochen: 6, meister: null }],
        teilnehmer: { 1: [['me', 'A'], ['leif', 'A'], ['kalle', 'A'], ['tami', 'A'], ['mo', 'B'], ['jojo', 'B'], ['ronja', 'B']].map(([k, g]) => ({ k, gruppe: g, ausgestiegen: false })) }, paarungen: [] };
      const rings = [['me', 'kalle', 'jojo', 'mo', 'leif', 'tami', 'ronja'], ['me', 'jojo', 'leif', 'kalle', 'ronja', 'mo', 'tami'], ['me', 'mo', 'kalle', 'tami', 'jojo', 'ronja', 'leif']];
      const ergebnis = [['A', 0.62, 0], ['B', 0, 0.35], ['A', 0.4, 0], ['B', 0, 0.71], ['A', 0.18, 0], [null, 0.3, 0.3], ['A', 0.55, 0]];
      [0, 1, 2, 1, 2, 0].forEach((r, wi) => rings[r].forEach((a, i) => {
        const b = rings[r][(i + 1) % 7], w = wi + 1, mine = a === 'me' || b === 'me';
        const res = w <= 2 || (w === 3 && !mine && i % 2 === 0) ? ergebnis[(i + w) % 7] : null;
        s.liga.paarungen.push(P(w, a, b, res));
      }));
      // Nachholspiele im Testmodus: in Woche 2 ist ein fremder Kampf ausgefallen, einer kampflos gewertet
      const w2 = s.liga.paarungen.filter((p) => p.woche === 2 && p.a !== 'me' && p.b !== 'me');
      Object.assign(w2[0], { winner: null, wertung: 'ausgefallen', lp_a: null, lp_b: null });
      Object.assign(w2[1], { winner: 'B', wertung: 'kampflos', lp_a: null, lp_b: null });
      // Nina spielt noch nicht mit – zum Ausprobieren von „Spieler eintragen“ mitten in der Saison
      s.names.nina = 'Nina';
      if (!s.figures.NINA0001) for (const [sr, t, lv] of [['NINA0001', '002', 3], ['NINA0002', '005', 2]])
        s.figures[sr] = { serial: sr, public_id: 'p-' + sr.toLowerCase(), type_id: t, owner: 'nina', nickname: null, bio: '', images: [], xp: lv * 50, level: lv, wins: 0, losses: 0, opponents: 0, owner_since: '2026-12-01T10:00:00Z' };
      // Terminfindung im Testmodus: ein Gegner hat schon Zeiten vorgeschlagen, bei Fremden steht schon einiges fest
      const w3 = s.liga.paarungen.filter((p) => p.woche === 3 && !p.wertung), meine3 = w3.filter((p) => p.a === 'me' || p.b === 'me');
      const morgen = (h, m) => at(Date.now(), 1, h, m);
      if (meine3[0]) { const g = gegnerK(meine3[0]); meine3[0].termin = { status: 'vorschlag', art: 'termin', von: g, zeiten: [morgen(19, 0), morgen(20, 30)], anders: {}, summe: 0, bereit: {}, verlauf: [] };
        tLog(s, meine3[0].termin, g, 'schlägt einen Termin vor', { zeiten: meine3[0].termin.zeiten.map(iso) }); }
      w3.filter((p) => p.a !== 'me' && p.b !== 'me').forEach((p, i) => { p.termin = i % 2 ? { status: 'async', async_modus: 1, anders: {}, summe: 0, bereit: {}, verlauf: [] }
        : { status: 'termin', termin: morgen(18 + i, 0), anders: {}, summe: 0, bereit: {}, verlauf: [] }; });
    }
    // ?anpfiff=bald (Anpfiff in 20 s, du noch nicht dabei) · ?anpfiff=jetzt (Anpfiff gerade vorbei, du bist dabei)
    const SZ = (() => { try { return new URLSearchParams(location.search).get('anpfiff'); } catch { return null; } })();
    const startMontag = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + (8 - (d.getDay() || 7)) % 7); return d; };
    function seedAnpfiff(s, sz) {
      Object.assign(s.names, NEU);
      const anpfiff = Date.now() + (sz === 'jetzt' ? -60000 : 20000);
      s.liga = { next: 1, duelle: {}, szenario: sz, saisons: [{ id: 1, name: 'Saison 1', code: 'TEST42', status: 'anmeldung', team_groesse: 2, anpfiff: iso(anpfiff),
        anmeldeschluss: iso(anpfiff), start: iso(startMontag(anpfiff)), wochen: null, meister: null, ziehung: null }],
        teilnehmer: { 1: [...(sz === 'jetzt' ? ['me'] : []), 'leif', 'kalle', 'tami', 'mo', 'jojo', 'ronja'].map((k) => ({ k, gruppe: null, ausgestiegen: false, gesehen: false })) }, paarungen: [] };
    }
    function gruppenLosen(s, x) {
      const T = s.liga.teilnehmer[x.id].filter((t) => !t.ausgestiegen); if (T.length < 2) fail('Mindestens 2 Teilnehmer');
      const order = T.map((t) => [Math.random(), t]).sort((a, b) => a[0] - b[0]).map(([, t]) => t);
      order.forEach((t, i) => { t.gruppe = i % 2 ? 'B' : 'A'; }); x.ziehung = order.map((t) => t.k);
    }
    function starten(s, x) {
      if (x.status !== 'anmeldung') fail('Die Saison läuft schon');
      const T = s.liga.teilnehmer[x.id].filter((t) => !t.ausgestiegen); if (T.length < 2) fail('Mindestens 2 Teilnehmer');
      if (!x.ziehung || T.some((t) => !t.gruppe || !x.ziehung.includes(t.k))) gruppenLosen(s, x);
      const ks = T.map((t) => t.k).sort(() => Math.random() - 0.5), st = new Date(x.start).getTime();
      for (const e of ringPlan(ks.length)) { const sw = Math.random() < 0.5;
        let sb = at(st, (e.w - 1) * 7, 8); if (e.w === 1 && x.anpfiff) sb = Math.min(sb, new Date(x.anpfiff).getTime());
        s.liga.paarungen.push({ id: s.liga.next++, saison: x.id, phase: 'regular', woche: e.w, serie: 0, nr: 1, a: ks[sw ? e.y : e.x], b: ks[sw ? e.x : e.y],
          sichtbar_ab: sb, frist: at(st, (e.w - 1) * 7 + 6, 22), duell: null, winner: null, wertung: null, lp_a: null, lp_b: null, gespielt_at: null }); }
      x.status = 'regular'; x.wochen = Math.max(...s.liga.paarungen.filter((q) => q.saison === x.id).map((q) => q.woche));
    }
    const anpfiffPruefen = (s, x) => { if (x && x.status === 'anmeldung' && x.anpfiff && new Date(x.anpfiff) <= Date.now()
      && s.liga.teilnehmer[x.id].filter((t) => !t.ausgestiegen).length >= 2) { starten(s, x); save(s); } };
    const L = () => { const s = load(); if (SZ && (!s.liga || s.liga.szenario !== SZ)) { seedAnpfiff(s, SZ); save(s); } else if (!s.liga) { seed(s); save(s); } return s; };
    const saisonJson = (s, x) => ({ ...x, meister: x.meister ? nameOf(s, x.meister) : null,
      ziehung: undefined, woche_jetzt: x.status === 'anmeldung' ? 0 : Math.max(1, Math.floor((montag(Date.now()) - montag(new Date(x.start))) / (7 * DAY)) + 1) });
    function tabelle(s, sid) {
      const T = s.liga.teilnehmer[sid].filter((t) => !t.ausgestiegen), keys = T.map((t) => t.k);
      const rows = T.map((t) => {
        const g = s.liga.paarungen.filter((p) => p.saison === sid && p.phase === 'regular' && ['kampf', 'kampflos'].includes(p.wertung)
          && (p.a === t.k || p.b === t.k) && keys.includes(p.a) && keys.includes(p.b)).sort((x, y) => y.gespielt_at - x.gespielt_at);
        const side = (p) => (p.a === t.k ? 'A' : 'B');
        const S = g.filter((p) => p.winner === side(p)).length, U = g.filter((p) => !p.winner).length;
        const lp = Math.round(g.reduce((x, p) => x + (p.lp_a == null ? 0 : side(p) === 'A' ? p.lp_a - p.lp_b : p.lp_b - p.lp_a), 0) * 100);
        return { k: t.k, name: nameOf(s, t.k), gruppe: t.gruppe, k_: g.length, s: S, u: U, n: g.length - S - U, lp, pkt: S * 3 + U,
          form: g.slice(0, 5).map((p) => (!p.winner ? 'U' : p.winner === side(p) ? 'S' : 'N')).join(''), ich: t.k === 'me' };
      });
      for (const gr of ['A', 'B']) rows.filter((r) => r.gruppe === gr).sort((x, y) => y.pkt - x.pkt || y.lp - x.lp || y.s - x.s || x.name.localeCompare(y.name)).forEach((r, i) => { r.platz = i + 1; });
      return rows.sort((x, y) => (x.gruppe || '').localeCompare(y.gruppe || '') || x.platz - y.platz).map(({ k_, k, ...r }) => ({ ...r, k: k_, key: k }));
    }
    // ---------- Terminfindung (Nachtrag 029) im Testmodus: der Gegner antwortet nach ein paar Sekunden ----------
    const FEN = 15 * 60000, VORLAUF = 60000, SP_MAX = 60, AND_MAX = 2;     // Testmodus: Vorlauf nur 1 Minute statt 60
    const gegnerK = (p) => (p.a === 'me' ? p.b : p.a);
    const tOf = (p) => (p.termin ||= { status: 'offen', anders: {}, summe: 0, bereit: {}, verlauf: [] });
    const tLog = (s, t, k, was, extra = {}) => { t.verlauf = [{ at: iso(Date.now()), wer: k ? nameOf(s, k) : 'Spielleitung', was, ...extra }, ...(t.verlauf || [])].slice(0, 12); t.geaendert = Date.now(); };
    function duellMitModus(s, p, m) {
      if (p.duell) return p.duell;
      const id = 'mock-' + p.id + '-' + Date.now().toString(36), x = s.liga.saisons.find((y) => y.id === p.saison);
      s.liga.duelle[id] = { id, paarung: p.id, side: p.a === 'me' ? 'A' : 'B', gegner: gegnerK(p), n: x.team_groesse, seed: Math.floor(Math.random() * 2147483647),
        game_version: (s.game || []).length ? s.game[s.game.length - 1].version : 0, status: 'aufstellung', modus: m, modus_A: m, modus_B: m, since: Date.now(), created: Date.now(), zuege: [] };
      p.duell = id; return id;
    }
    function terminPruefen(s, p) {
      const t = tOf(p), now = Date.now(), g = gegnerK(p);
      if (p.wertung || p.duell) return;
      if (t.status === 'termin' && now > t.termin + FEN) {
        const da = ['me', g].filter((k) => t.bereit[k]), w = da.length === 1 ? (da[0] === p.a ? 'A' : 'B') : null;
        Object.assign(p, { winner: w, wertung: w ? 'kampflos' : 'ausgefallen', lp_a: w ? (w === 'A' ? 1 : 0) : null, lp_b: w ? (w === 'B' ? 1 : 0) : null, gespielt_at: now });
        t.status = 'gewertet'; tLog(s, t, w ? da[0] : null, w ? 'Gegner nicht erschienen – kampflos gewonnen' : 'Keiner ist erschienen – ausgefallen');
        return;
      }
      if (p.a !== 'me' && p.b !== 'me') return;
      // Der Gegner im Testmodus: nimmt Vorschläge an, ist zum Anstoß da, ist mit „später“ einverstanden
      if (t.status === 'vorschlag' && t.von === 'me' && now - t.geaendert > 3000) {
        if (t.art === 'async') { duellMitModus(s, p, t.async_modus); t.status = 'async'; tLog(s, t, g, 'nimmt an: asynchron', { async_modus: t.async_modus }); }
        else { t.status = 'termin'; t.termin = t.zeiten[0]; t.summe = 0; t.bereit = {}; t.spaeter = null; tLog(s, t, g, 'nimmt an – Termin steht', { termin: iso(t.zeiten[0]) }); }
      }
      if (t.status === 'termin' && t.spaeter && t.spaeter.von === 'me' && now - t.geaendert > 4000) { t.spaeter = null; tLog(s, t, g, 'ist einverstanden: später'); }
      if (t.status === 'termin' && now >= t.termin - FEN && !t.bereit[g] && now - t.geaendert > 2500) { t.bereit[g] = now; tLog(s, t, g, 'ist bereit'); }
      if (t.status === 'termin' && t.bereit.me && t.bereit[g]) { duellMitModus(s, p, 0); t.status = 'start'; tLog(s, t, 'me', 'ist bereit – Anstoß!'); }
    }
    function terminJson(s, p) {
      const t = tOf(p), mine = p.a === 'me' || p.b === 'me';
      if (!mine) return { status: t.status, termin: t.termin ? iso(t.termin) : null, async_modus: t.status === 'async' ? t.async_modus : null };
      const g = gegnerK(p);
      return { status: t.status, art: t.art || null, von_ich: t.von === 'me', von: t.von ? nameOf(s, t.von) : null, zeiten: t.zeiten ? t.zeiten.map(iso) : null,
        async_modus: t.async_modus ?? null, termin: t.termin ? iso(t.termin) : null, fenster_von: t.termin ? iso(t.termin - FEN) : null, fenster_bis: t.termin ? iso(t.termin + FEN) : null,
        spaeter: t.spaeter ? { von_ich: t.spaeter.von === 'me', min: t.spaeter.min, alt: iso(t.spaeter.alt), ablehnen_bis: iso(t.spaeter.alt + FEN) } : null,
        spaeter_rest: Math.max(0, SP_MAX - t.summe), anders_rest: Math.max(0, AND_MAX - (t.anders.me || 0)), bereit_ich: !!t.bereit.me, bereit_gegner: !!t.bereit[g],
        vorlauf_min: VORLAUF / 60000, verlauf: t.verlauf, geaendert_at: iso(t.geaendert || Date.now()), jetzt: iso(Date.now()) };
    }
    function terminHolen(s, pid) {
      const p = s.liga.paarungen.find((x) => x.id === pid) || fail('Paarung nicht gefunden');
      if (p.a !== 'me' && p.b !== 'me') fail('Nur die beiden Spieler dieser Paarung');
      terminPruefen(s, p); if (p.wertung) { save(s); fail('Diese Paarung ist schon gewertet'); }
      return [p, tOf(p)];
    }
    function nachzuegler(s, x, k) {      // wie _liga_nachzuegler: zweimal gegen jeden ab nächster Woche, höchstens 3 pro Woche
      const opp = s.liga.teilnehmer[x.id].filter((y) => !y.ausgestiegen && y.k !== k).map((y) => y.k).sort(() => Math.random() - 0.5);
      if (!opp.length) return { kaempfe: 0 };
      const K = Math.min(3, opp.length), st = new Date(x.start).getTime(), reg = () => s.liga.paarungen.filter((p) => p.saison === x.id && p.phase === 'regular');
      const ab = Math.max(1, Math.floor((montag(Date.now()) - montag(new Date(x.start))) / (7 * DAY)) + 1) + 1;
      const paar = (p, o) => (p.a === k && p.b === o) || (p.a === o && p.b === k);
      let n = 0, bis = 0;
      for (const r of [1, 2]) for (const o of opp) {
        if (reg().filter((p) => paar(p, o)).length >= r) continue;
        let w = ab;
        while (!(reg().filter((p) => p.woche === w && (p.a === k || p.b === k)).length < K && !reg().some((p) => p.woche >= w && paar(p, o))
          && !reg().some((p) => p.woche === w && (p.a === o || p.b === o) && p.art))) w++;
        const [a, b] = Math.random() < 0.5 ? [k, o] : [o, k];
        s.liga.paarungen.push({ id: s.liga.next++, saison: x.id, phase: 'regular', woche: w, serie: 0, nr: 1, a, b, art: 'nachzuegler',
          sichtbar_ab: at(st, (w - 1) * 7, 8), frist: at(st, (w - 1) * 7 + 6, 22), duell: null, winner: null, wertung: null, lp_a: null, lp_b: null, gespielt_at: null });
        n++; bis = Math.max(bis, w);
      }
      if (bis > (x.wochen || 0)) x.wochen = bis;
      return { kaempfe: n, ab_woche: n ? ab : null, bis_woche: n ? bis : null };
    }
    function uebersicht(s, sid) {
      const x = s.liga.saisons.find((y) => y.id === sid) || s.liga.saisons[s.liga.saisons.length - 1];
      if (!x) return { saison: null, admin: true };
      anpfiffPruefen(s, x); zuschauDuell(s);
      const T = s.liga.teilnehmer[x.id] || [], now = Date.now(), ichT = T.find((t) => t.k === 'me');
      // Nachtrag 028: wer noch keine Farbe hat, bekommt die erste freie (0–9)
      if (T.some((t) => t.farbe === undefined)) { T.forEach((t) => { if (t.farbe !== undefined) return;
        const f = [...Array(10).keys()].find((i) => !T.some((y) => y.farbe === i)); t.farbe = f === undefined ? null : f; }); save(s); }
      s.liga.paarungen.filter((p) => p.saison === x.id && p.sichtbar_ab <= now).forEach((p) => terminPruefen(s, p)); save(s);
      return { saison: saisonJson(s, x), saisons: s.liga.saisons.map(({ id, name, status }) => ({ id, name, status })).reverse(), admin: true,
        ich: { name: nameOf(s, 'me'), dabei: T.some((t) => t.k === 'me' && !t.ausgestiegen), gruppe: (ichT || {}).gruppe || null, eroeffnung_gesehen: ichT ? !!ichT.gesehen : null, farbe: ichT ? ichT.farbe : null },
        ziehung: x.status === 'anmeldung' || !x.ziehung ? null : x.ziehung.map((k) => ({ name: nameOf(s, k), gruppe: (T.find((t) => t.k === k) || {}).gruppe })),
        teilnehmer: T.map((t) => ({ name: nameOf(s, t.k), gruppe: t.gruppe, ausgestiegen: t.ausgestiegen, figuren: Object.values(s.figures).filter((f) => f.owner === t.k).length, farbe: t.farbe })),
        tabelle: tabelle(s, x.id).map(({ key, ...r }) => r),
        paarungen: s.liga.paarungen.filter((p) => p.saison === x.id && p.sichtbar_ab <= now).map((p) => { const d = p.duell && s.liga.duelle[p.duell];
          return { id: p.id, phase: p.phase, woche: p.woche, serie: p.serie, nr: p.nr, a: nameOf(s, p.a), b: nameOf(s, p.b), ich: p.a === 'me' ? 'A' : p.b === 'me' ? 'B' : null,
            frist: iso(p.frist), sichtbar_ab: iso(p.sichtbar_ab), winner: p.winner, wertung: p.wertung, lp_a: p.lp_a, lp_b: p.lp_b, duell: p.duell, duell_status: d ? d.status : null, modus: d ? d.modus : null, art: p.art || null, woche_alt: p.woche_alt ?? null, termin: terminJson(s, p) }; }),
        ring_wochen: Math.max(0, ...s.liga.paarungen.filter((p) => p.saison === x.id && p.phase === 'regular' && !p.art && p.woche_alt == null).map((p) => p.woche)),
        naechste_auslosung: (() => { const n = s.liga.paarungen.filter((p) => p.saison === x.id && p.sichtbar_ab > now).map((p) => p.sichtbar_ab); return n.length ? iso(Math.min(...n)) : null; })(),
        regular_offen: s.liga.paarungen.filter((p) => p.saison === x.id && p.phase === 'regular' && !p.wertung).length };
    }
    const fertige = (d) => d.zuege.filter((z) => z.A && z.B).length;
    const figZahl = (s, k) => Object.values(s.figures).filter((f) => f.owner === k).length;
    const saisonN = (s, d) => { if (d.frei) return d.n0 || 2; const p = s.liga.paarungen.find((x) => x.id === d.paarung); return (s.liga.saisons.find((y) => y.id === p.saison) || {}).team_groesse || 2; };
    // Nachtrag 012: höchstens so viele, wie jeder der beiden besitzt; steht fest, sobald einer aufgestellt hat
    const teamN = (s, d) => { if (d.team_A || d.team_B || ['kampf', 'fertig'].includes(d.status)) return d.n;
      const n = Math.max(1, Math.min(saisonN(s, d), figZahl(s, 'me'), figZahl(s, d.gegner))); if (d.status === 'aufstellung') d.n = n; return n; };
    const teamJson = (s, k, n) => Object.values(s.figures).filter((f) => f.owner === k).sort((a, b) => b.level - a.level || b.xp - a.xp).slice(0, n);
    const figJson = (s, f) => ({ public_id: f.public_id, type_id: f.type_id, level: f.level, wahlen: f.wahlen || {}, nickname: f.nickname, starter: !!(f.owner && (s.starter || {})[f.owner] === f.serial) });
    // Zugfrist wie _liga_zugfrist (Nachtrag 019): live 90 s; asynchron ohne, erst 24 h vor Spieltagsende 3 h pro Zug
    const ZUGLIMIT = 24 * 3600000;
    // Nachtrag 022: Regeln wie in den Spieldaten (Testmodus: gespeicherte Version, sonst Standard)
    const REG0 = { liga_live_uhr: 1, liga_live_zugzeit: 35, liga_live_bank_max: 30, liga_live_auszeiten: 2, liga_live_auszeit_s: 60, liga_live_einschlafen_max: 3,
      liga_async_strafe: 1, liga_nachtruhe: 1, liga_straf_intervall_min: 30, liga_strafzonen: [{ ab: 24, zug: 3, von: 2, bis: 2 }, { ab: 6, zug: 1, von: 3, bis: 8 }] };
    const regM = () => { const g = load().game || []; return { ...REG0, ...((g.length && g[g.length - 1].data && g[g.length - 1].data.regeln) || {}) }; };
    const uhrAn = (d) => d.modus === 0 && !d.zuschau && regM().liga_live_uhr === 1;
    const strafAn = (d) => !d.frei && d.modus === 1 && !!d.ende_tag && regM().liga_async_strafe === 1;
    const FREI_ZUG = 24 * 3600000, FREI_TAGE = 7;     // Nachtrag 027: Asynchron im freien Kampf – 24 h pro Zug, 7 Tage Kampfzeit
    // Schachuhr: eigene Uhr pro Seite, Zeitbank, Verschlafen → Auftanken, Auszeit hält beide an
    const uhrD = (d) => (d.uhr ||= { bank: { A: 0, B: 0 }, schlaf: { A: 0, B: 0 }, aus: { A: 0, B: 0 }, pause_bis: 0, pause_von: null });
    const seiteBis = (d, x) => d.runde_seit + (regM().liga_live_zugzeit + uhrD(d).bank[x]) * 1000;
    function rundeFertig(s, d, t) {
      const R = regM(), u = uhrD(d), cur = d.zuege[fertige(d) - 1];
      for (const x of ['A', 'B']) {
        if (cur[x].typ === 'frist') { u.bank[x] = 0; u.schlaf[x]++; continue; }
        const used = Math.max(0, ((cur['at' + x] || t) - d.runde_seit) / 1000);
        u.bank[x] = Math.round(10 * (used <= R.liga_live_zugzeit ? Math.min(R.liga_live_bank_max, u.bank[x] + (R.liga_live_zugzeit - used) / 2) : Math.max(0, u.bank[x] - (used - R.liga_live_zugzeit)))) / 10;
        u.schlaf[x] = 0;
      }
      d.runde_seit = Math.max(t, u.pause_bis || 0); d.denk = 3000 + Math.random() * 22000;
      const mx = R.liga_live_einschlafen_max, a = u.schlaf.A >= mx, b = u.schlaf.B >= mx;
      if (a || b) { const p = s.liga.paarungen.find((x) => x.id === d.paarung), w = a && b ? null : a ? 'B' : 'A';
        Object.assign(d, { status: 'fertig', winner: w, reason: w ? 'aufgabe' : 'ausfall', rounds: fertige(d) });
        Object.assign(p, { winner: w, wertung: w ? 'kampf' : 'ausgefallen', gespielt_at: Date.now() }); }
    }
    function uhrJson(d) {
      if (!uhrAn(d) || d.status !== 'kampf') return {};
      const R = regM(), u = uhrD(d), cur = d.zuege[fertige(d)] || {}, p = u.pause_bis > Date.now();
      return { uhr: { zugzeit: R.liga_live_zugzeit, bank_max: R.liga_live_bank_max, bank: { ...u.bank }, runde_seit: iso(d.runde_seit),
        bis: { A: cur.A ? null : iso(seiteBis(d, 'A')), B: cur.B ? null : iso(seiteBis(d, 'B')) },
        eingeschlafen: { A: !!cur.A && cur.A.typ === 'frist', B: !!cur.B && cur.B.typ === 'frist' },
        pause_bis: p ? iso(u.pause_bis) : null, pause_von: p ? u.pause_von : null,
        auszeiten: { A: Math.max(0, R.liga_live_auszeiten - u.aus.A), B: Math.max(0, R.liga_live_auszeiten - u.aus.B) }, auszeit_s: R.liga_live_auszeit_s,
        schlaf: { ...u.schlaf }, schlaf_max: R.liga_live_einschlafen_max } };
    }
    // Zeitstrafen (Asynchron): wie _liga_strafe in Nachtrag 022
    function zoneBei(ende, t) {
      const z = [...regM().liga_strafzonen].sort((a, b) => b.ab - a.ab), h = (ende - t) / 3600000;
      for (let i = 0; i < z.length; i++) { const ab = z[i].ab, e = i + 1 < z.length ? z[i + 1].ab : 0;
        if (h <= ab && (h > e || i === z.length - 1)) return { ...z[i], t: ab > e ? Math.min(1, Math.max(0, (ab - h) / (ab - e))) : 0 }; }
      return null;
    }
    const strafRate = (ende, t) => { const z = zoneBei(ende, t); return z ? z.von + (z.bis - z.von) * z.t : 0; };
    function faellig(d) {
      const z0 = Math.max(...regM().liga_strafzonen.map((z) => z.ab)), t0 = Math.max(d.runde_seit, d.ende_tag - z0 * 3600000), z = zoneBei(d.ende_tag, t0);
      return t0 + (z ? z.zug : 0) * 3600000;
    }
    function strafe(d, bis) {
      const R = regM(), iv = Math.max(5, R.liga_straf_intervall_min) * 60000; let t = faellig(d), s = 0;
      for (let n = 0; n < 1000 && t < d.ende_tag; n++) {
        if (R.liga_nachtruhe === 1 && new Date(t).getHours() < 7) { const x = new Date(t); x.setHours(7, 0, 0, 0); t = x.getTime(); continue; }
        if (t >= bis) return { strafe: Math.round(Math.min(s, 100) * 10) / 10, naechste: t, naechste_rate: Math.round(strafRate(d.ende_tag, t) * 10) / 10 };
        s += strafRate(d.ende_tag, t); t += iv;
      }
      return { strafe: Math.round(Math.min(s, 100) * 10) / 10, naechste: null };
    }
    function strafJson(d) {
      if (!strafAn(d) || d.status !== 'kampf') return {};
      const cur = d.zuege[fertige(d)] || {}, i = strafe(d, Math.min(Date.now(), d.ende_tag)), z0 = Math.max(...regM().liga_strafzonen.map((z) => z.ab));
      const l = (x) => (cur[x] ? cur[x].strafe || 0 : i.strafe);
      return { strafzeit: { faellig: iso(faellig(d)), ab: iso(d.ende_tag - z0 * 3600000), laeuft: { A: l('A'), B: l('B') }, gewaehlt: { A: !!cur.A, B: !!cur.B },
        naechste: i.naechste ? iso(i.naechste) : null, naechste_rate: i.naechste_rate ?? null, nachtruhe: regM().liga_nachtruhe === 1 } };
    }
    function zugfrist(d) {
      if (d.status !== 'kampf' || d.modus == null || d.modus === 2) return null;
      if (uhrAn(d)) { const cur = d.zuege[fertige(d)] || {}, b = ['A', 'B'].filter((x) => !cur[x]).map((x) => seiteBis(d, x)); return b.length ? Math.min(...b) : null; }
      if (strafAn(d)) return null;
      if (d.frei) return d.modus === 1 ? Math.min(d.runde_seit + FREI_ZUG, d.ende_tag || Infinity) : null;
      if (d.modus === 0) return d.runde_seit + 90000;
      if (!d.ende_tag) return d.runde_seit + 1800000;
      const f = Math.max(d.runde_seit, d.ende_tag - ZUGLIMIT) + 3 * 3600000; return f > d.ende_tag ? null : f;
    }
    function gegnerSpielt(s, d) {    // Testmodus: der Gegner stimmt ab, stellt auf und wählt nach kurzer Bedenkzeit
      const opp = d.side === 'A' ? 'B' : 'A', now = Date.now();
      if (d.status === 'abstimmung' && d['modus_' + opp] == null && now - d.created > 1500) d['modus_' + opp] = 0;
      if (d.status === 'abstimmung' && d.modus_A != null && d.modus_B != null) { d.modus = Math.max(d.modus_A, d.modus_B); d.status = 'aufstellung'; d.since = now; }
      if (d.status === 'aufstellung' && !d['team_' + opp] && now - d.since > 2500) d['team_' + opp] = teamJson(s, d.gegner, teamN(s, d)).map((f) => f.serial);
      if (d.status === 'aufstellung' && d.team_A && d.team_B) {
        d.frische = {}; d.snap = {};    // Schnappschuss wie in der Datenbank: Level/Wahlen beim Aufstellen, nicht die von nach dem Kampf
        for (const serial of [...d.team_A, ...d.team_B]) { d.snap[serial] = figJson(s, s.figures[serial]); const f = s.figures[serial];
          if (d.frei) { d.frische[serial] = 100; continue; }
          const fr = frischeOf(f); d.frische[serial] = fr; f.frische = Math.max(0, fr - FR_K); f.frische_at = now; }
        d.status = 'kampf'; d.runde_seit = now;
        d.ende_tag = d.frei ? (d.modus === 1 ? now + FREI_TAGE * DAY : null) : d.modus === 2 ? (at(now, 0, 23, 59) - now < 6 * 3600000 ? at(now, 1, 23, 59) : at(now, 0, 23, 59)) : d.modus === 1 ? s.liga.paarungen.find((x) => x.id === d.paarung).frist : null;
      }
      // Schachuhr: der Gegner denkt ein paar Sekunden (manchmal zu lange), abgelaufene Uhren → automatischer Zug
      if (d.status === 'kampf' && uhrAn(d)) {
        if (d.denk == null) d.denk = 3000 + Math.random() * 22000;
        for (let k = 0; k < 12 && d.status === 'kampf' && !(uhrD(d).pause_bis > now); k++) {
          const cur = (d.zuege[fertige(d)] ||= {});
          if (!cur[opp] && now - d.runde_seit > d.denk && d.denk < seiteBis(d, opp) - d.runde_seit) { cur[opp] = { typ: 'aktion', i: Math.floor(Math.random() * 5) }; cur['at' + opp] = d.runde_seit + d.denk; }
          for (const x of ['A', 'B']) if (!cur[x] && now >= seiteBis(d, x)) { cur[x] = { typ: 'frist' }; cur['at' + x] = seiteBis(d, x); }
          if (!(cur.A && cur.B)) break;
          rundeFertig(s, d, Math.max(cur.atA, cur.atB));
        }
        return;
      }
      // Zugfrist verpasst (live 90 s, asynchron 3 h erst am letzten Tag): fehlende Wahl = Frist, die Engine verteidigt dann
      for (let k = 0, f = zugfrist(d); k < 12 && f && now > f; k++, f = zugfrist(d)) {
        const z = (d.zuege[fertige(d)] ||= {}); for (const x of ['A', 'B']) if (!z[x]) z[x] = { typ: 'frist' };
        d.runde_seit = f;
      }
      if (d.status === 'kampf' && !(d.ende_tag && now > d.ende_tag)) {   // nach dem Tagesende zieht niemand mehr
        const cur = d.zuege[fertige(d)];
        if (cur && cur[d.side] && !cur[opp] && now - cur.at > 1800) { cur[opp] = { typ: 'aktion', i: Math.floor(Math.random() * 5) }; d.runde_seit = now; }
      }
    }
    // Testmodus: ein Kampf zweier anderer Spieler, der von selbst weiterläuft (alle paar Sekunden eine Wahl)
    function zuschauDuell(s) {
      if (Object.values(s.liga.duelle).some((d) => d.zuschau)) return;
      const now = Date.now(), p = s.liga.paarungen.find((x) => x.phase === 'regular' && x.a !== 'me' && x.b !== 'me' && !x.wertung && !x.duell && x.sichtbar_ab <= now && x.frist > now);
      if (!p) return;
      const id = 'mock-zu-' + p.id, d = { id, paarung: p.id, zuschau: true, n: 2, seed: Math.floor(Math.random() * 2147483647), side: 'A', gegner: p.b,
        game_version: (s.game || []).length ? s.game[s.game.length - 1].version : 0, status: 'kampf', modus: 0, created: now, runde_seit: now, ende_tag: null, zuege: [] };
      d.team_A = teamJson(s, p.a, 2).map((f) => f.serial); d.team_B = teamJson(s, p.b, 2).map((f) => f.serial);
      if (d.team_A.length < 2 || d.team_B.length < 2) return;
      d.snap = {}; d.frische = {}; for (const serial of [...d.team_A, ...d.team_B]) { d.snap[serial] = figJson(s, s.figures[serial]); d.frische[serial] = 100; }
      s.liga.duelle[id] = d; p.duell = id; save(s);
    }
    function zuschauTakt(s, d) {
      for (let k = 0; k < 40 && d.status === 'kampf' && fertige(d) < 30 && Date.now() - d.runde_seit > 4000; k++) {
        const cur = (d.zuege[fertige(d)] ||= {}), x = !cur.A && !cur.B ? (Math.random() < 0.5 ? 'A' : 'B') : !cur.A ? 'A' : 'B';
        cur[x] = { typ: 'aktion', i: Math.floor(Math.random() * 5) }; cur.at = d.runde_seit + 4000; d.runde_seit += 4000;
      }
    }
    function stand(s, d) {
      gegnerSpielt(s, d);
      const opp = d.side === 'A' ? 'B' : 'A', p = s.liga.paarungen.find((x) => x.id === d.paarung) || { id: null, a: d.side === 'A' ? 'me' : d.gegner, b: d.side === 'B' ? 'me' : d.gegner, frist: d.ende_tag }, n = fertige(d), cur = d.zuege[n] || {};
      const team = (side) => (d['team_' + side] || null) && d['team_' + side].map((serial) => ({ ...((d.snap || {})[serial] || figJson(s, s.figures[serial])), frische: d.frische ? d.frische[serial] : undefined }));
      const zf = zugfrist(d);
      return { id: d.id, paarung: p.id, phase: p.phase || null, woche: p.woche || null, serie: p.serie || null, nr: p.nr || null, side: d.side, namen: { A: nameOf(s, p.a), B: nameOf(s, p.b) },
        frei: !!d.frei, herausforderung: d.frei || null, aufstellung_bis: d.frei && d.status === 'aufstellung' ? iso(d.created + 48 * 3600000) : null,
        status: d.status, seed: null, game_version: d.game_version, team_groesse: teamN(s, d), team_saison: saisonN(s, d),
        nur_einer: teamN(s, d) < saisonN(s, d) ? ['me', d.gegner].filter((k) => figZahl(s, k) < saisonN(s, d)).map((k) => nameOf(s, k)) : null, modus: d.modus ?? null,
        modus_ich: d['modus_' + d.side] ?? null, modus_gegner_da: d['modus_' + opp] != null, modus_gegner: d.modus != null ? d['modus_' + opp] : null,
        team: { [d.side]: team(d.side), [opp]: ['kampf', 'fertig'].includes(d.status) ? team(opp) : null }, gegner_aufgestellt: !!d['team_' + opp],
        auswahl: ['abstimmung', 'aufstellung'].includes(d.status) ? Object.values(s.figures).filter((f) => f.owner === 'me').sort((a, b) => b.level - a.level)
          .map((f) => ({ ...figJson(s, f), images: f.images, updated_at: f.updated_at || 'x', frische: frischeOf(f) })) : null,
        zuege: d.zuege.slice(0, n).map((z, i) => ({ runde: i + 1, A: z.A, B: z.B, w: (d.seed ^ Math.imul(i + 1, 0x85EBCA6B)) >>> 0 })), runde: n + 1, meine_wahl: cur[d.side] || null, gegner_gewaehlt: !!cur[opp],
        frist: zf ? iso(zf) : null, zuglimit_ab: d.modus === 1 && d.ende_tag ? iso(d.ende_tag - ZUGLIMIT) : null, ende_tag: d.ende_tag ? iso(d.ende_tag) : null,
        zeit_um: d.status === 'kampf' && !!d.ende_tag && Date.now() > d.ende_tag, versaeumt: { A: 0, B: 0 }, paarung_frist: p.frist ? iso(p.frist) : null,
        winner: d.winner ?? null, reason: d.reason || null, rounds: d.rounds || null, ergebnis: d.ergebnis || null, jetzt: iso(Date.now()), ...uhrJson(d), ...strafJson(d) };
    }
    const duell = (s, id) => { const d = s.liga.duelle[id] || fail('Duell nicht gefunden'); if (d.zuschau) fail('Nur die beiden Spieler dieses Duells'); return d; };
    async function ende(id, x) {
      const s = L(), d = duell(s, id); if (d.status === 'fertig') return d.ergebnis;
      const r = await M().reportMatch2({ id, a: d.team_A.map((serial) => ({ s: serial })), b: d.team_B.map((serial) => ({ s: serial })), winner: x.winner, rounds: x.rounds,
        spieler: { A: nameOf(s, d.side === 'A' ? 'me' : d.gegner), B: nameOf(s, d.side === 'B' ? 'me' : d.gegner) } });
      const s2 = load(); const d2 = s2.liga.duelle[id], p = s2.liga.paarungen.find((y) => y.id === d2.paarung);
      Object.assign(d2, { status: 'fertig', winner: x.winner, reason: x.reason, rounds: x.rounds, ergebnis: r, ended: Date.now() });
      if (!p) { save(s2); return r; }
      Object.assign(p, { winner: x.winner, wertung: 'kampf', lp_a: x.lpA, lp_b: x.lpB, gespielt_at: Date.now() }); serieCheck(s2, p); save(s2); return r;
    }
    const pin = (p) => { if (!p) fail('Falsche PIN'); };
    // ---------- Online-Kämpfe im Testmodus (Nachtrag 027): Mo fordert dich heraus, gegen Kalle bist du dran ----------
    const FR = () => { const s = L(); if (!s.frei) { seedFrei(s); save(s); } return s; };
    function seedFrei(s) {
      const now = Date.now(), H = (o) => { const h = { id: s.frei.next++, code: null, revanche_von: null, beantwortet: null, duell: null, ...o }; s.frei.h.push(h); return h; };
      s.frei = { next: 1, h: [], aus: false };
      H({ von: 'mo', an: 'me', team_n: 2, modus: 1, status: 'offen', erstellt: now - 2 * 3600000, ablauf: now + 22 * 3600000 });
      const neu = (h, side, gegner, o) => { const id = 'mock-frei-' + h.id; const d = { id, paarung: null, frei: h.id, n0: h.team_n, n: h.team_n, side, gegner,
          seed: Math.floor(Math.random() * 2147483647), game_version: (s.game || []).length ? s.game[s.game.length - 1].version : 0, created: now - DAY, zuege: [], ...o };
        d.team_A = teamJson(s, side === 'A' ? 'me' : gegner, h.team_n).map((f) => f.serial); d.team_B = teamJson(s, side === 'B' ? 'me' : gegner, h.team_n).map((f) => f.serial);
        d.snap = {}; d.frische = {}; for (const serial of [...d.team_A, ...d.team_B]) { d.snap[serial] = figJson(s, s.figures[serial]); d.frische[serial] = 100; }
        s.liga.duelle[id] = d; h.duell = id; return d; };
      const hk = H({ von: 'kalle', an: 'me', team_n: 2, modus: 1, status: 'angenommen', erstellt: now - DAY, ablauf: now, beantwortet: now - DAY + 600000 });
      neu(hk, 'B', 'kalle', { status: 'kampf', modus: 1, runde_seit: now - 3 * 3600000, ende_tag: now + 6 * DAY,
        zuege: [{ A: { typ: 'aktion', i: 0 }, B: { typ: 'aktion', i: 1 }, at: now - 3 * 3600000 }, { A: { typ: 'aktion', i: 2 }, at: now - 3600000 }] });
      const hj = H({ von: 'me', an: 'jojo', team_n: 1, modus: 0, status: 'angenommen', erstellt: now - 2 * DAY, ablauf: now - DAY, beantwortet: now - 2 * DAY + 300000 });
      neu(hj, 'A', 'jojo', { status: 'fertig', modus: 0, winner: 'A', reason: 'ko', rounds: 6, ended: now - 2 * DAY + 900000, ergebnis: { figures: [] } });
    }
    const fH = (s, id) => s.frei.h.find((h) => h.id === id);
    const keyOf = (s, name) => { const k = String(name || '').trim().toLowerCase(); if (nameOf(s, 'me').toLowerCase() === k) return 'me'; return Object.keys(s.names).find((x) => s.names[x].toLowerCase() === k) || null; };
    const hJson = (s, h) => ({ id: h.id, von: nameOf(s, h.von), an: h.an ? nameOf(s, h.an) : null, code: h.von === 'me' ? h.code : null, link: !!h.code, team_n: h.team_n, modus: h.modus,
      status: h.status, ablauf: iso(h.ablauf), erstellt: iso(h.erstellt), beantwortet: h.beantwortet ? iso(h.beantwortet) : null, duell: h.duell, revanche: !!h.revanche_von,
      ich_bin: h.von === 'me' ? 'von' : h.an === 'me' ? 'an' : null });
    function freiDuell(s, h, side, gegner) {
      const id = 'mock-frei-' + h.id + '-' + Date.now().toString(36);
      s.liga.duelle[id] = { id, paarung: null, frei: h.id, n0: h.team_n, side, gegner, seed: Math.floor(Math.random() * 2147483647),
        game_version: (s.game || []).length ? s.game[s.game.length - 1].version : 0, status: 'aufstellung', modus: h.modus, modus_A: h.modus, modus_B: h.modus,
        created: Date.now(), since: Date.now(), zuege: [] };
      Object.assign(h, { status: 'angenommen', duell: id, beantwortet: Date.now() }); return id;
    }
    function freiTakt(s) {     // Ablauf; der Gegner nimmt deine Herausforderung nach ein paar Sekunden an (ein Link: Tami)
      const now = Date.now();
      for (const h of s.frei.h) {
        if (h.status === 'offen' && h.ablauf < now) Object.assign(h, { status: 'abgelaufen', beantwortet: now });
        if (h.status === 'offen' && h.von === 'me' && now - h.erstellt > (h.an ? 5000 : 9000)) { if (!h.an) h.an = 'tami'; freiDuell(s, h, 'A', h.an); }
      }
      for (const d of Object.values(s.liga.duelle)) if (d.frei && d.status !== 'fertig') gegnerSpielt(s, d);
    }
    const freiDran = (d) => { if (d.status === 'aufstellung') return !d['team_' + d.side]; if (d.status !== 'kampf') return false;
      if (d.ende_tag && Date.now() > d.ende_tag) return true; const cur = d.zuege[fertige(d)] || {}; return !cur[d.side]; };
    function freiHerausfordern(s, name, team, modus, rv) {
      if (!s.me || !s.me.name) fail('Zum Kämpfen brauchst du einen Spielernamen');
      if (!(team >= 1 && team <= 3)) fail('Teamgröße 1–3'); if (![0, 1].includes(modus)) fail('Ungültiger Modus');
      if (!figZahl(s, 'me')) fail('Du hast noch keinen Nörti in deiner Sammlung');
      if (s.frei.h.filter((h) => h.von === 'me' && h.status === 'offen').length >= 5) fail('Du hast schon 5 offene Herausforderungen – warte auf Antworten oder zieh eine zurück');
      let an = null, code = null;
      if (name && String(name).trim()) {
        an = keyOf(s, name); if (!an) fail(`Spieler „${String(name).trim()}“ gibt es nicht`);
        if (an === 'me') fail('Gegen dich selbst geht nicht – nimm „Auf einem Handy“ in der Arena');
        if (!figZahl(s, an)) fail(`${nameOf(s, an)} hat noch keinen Nörti`);
        if (s.frei.h.some((h) => h.status === 'offen' && ((h.von === 'me' && h.an === an) || (h.von === an && h.an === 'me')))) fail('Zwischen euch gibt es schon eine offene Herausforderung');
      } else code = Math.random().toString(36).slice(2, 8).toUpperCase();
      const h = { id: s.frei.next++, von: 'me', an, code, team_n: team, modus, status: 'offen', erstellt: Date.now(), ablauf: Date.now() + DAY, duell: null, revanche_von: rv || null, beantwortet: null };
      s.frei.h.push(h); return hJson(s, h);
    }
    function serieCheck(s, p) {
      if (p.phase === 'regular') return;
      const ser = s.liga.paarungen.filter((x) => x.saison === p.saison && x.phase === p.phase && x.serie === p.serie);
      const wa = ser.filter((x) => x.winner === 'A').length, wb = ser.filter((x) => x.winner === 'B').length;
      const po = (phase, serie, nr, a, b) => s.liga.paarungen.push({ id: s.liga.next++, saison: p.saison, phase, woche: p.woche + (phase !== p.phase ? 1 : 0), serie, nr, a, b,
        sichtbar_ab: Date.now() - 1000, frist: at(montag(Date.now()), 6, 22), duell: null, winner: null, wertung: null, lp_a: null, lp_b: null, gespielt_at: null });
      if (wa < 2 && wb < 2) { if (ser.every((x) => x.wertung) && ser.length < 5) po(p.phase, p.serie, ser.length + 1, p.a, p.b); return; }
      s.liga.paarungen = s.liga.paarungen.filter((x) => !(ser.includes(x) && !x.wertung && !x.duell));
      if (p.phase === 'finale') { const x = s.liga.saisons.find((y) => y.id === p.saison); x.status = 'fertig'; x.meister = wa >= 2 ? p.a : p.b; return; }
      const sieger = [1, 2].map((k) => { const sr = s.liga.paarungen.filter((x) => x.saison === p.saison && x.phase === 'hf' && x.serie === k);
        return sr.filter((x) => x.winner === 'A').length >= 2 ? sr[0].a : sr.filter((x) => x.winner === 'B').length >= 2 ? sr[0].b : null; });
      if (sieger.every(Boolean) && !s.liga.paarungen.some((x) => x.saison === p.saison && x.phase === 'finale')) { po('finale', 1, 1, sieger[0], sieger[1]); po('finale', 1, 2, sieger[0], sieger[1]); }
    }
    return {
      async meineKaempfe() { await wait(); const s = FR(); freiTakt(s);
        const mine = Object.values(s.liga.duelle).filter((d) => d.frei && !d.zuschau);
        const item = (d) => { const h = fH(s, d.frei) || {}, rv = s.frei.h.find((x) => x.revanche_von === d.id && ['offen', 'angenommen'].includes(x.status)), zf = zugfrist(d);
          return { duell: d.id, herausforderung: d.frei, side: d.side, gegner: nameOf(s, d.gegner), status: d.status, modus: d.modus, team_n: d.n || h.team_n,
            dran: freiDran(d), gegner_dran: d.status === 'aufstellung' ? !d['team_' + (d.side === 'A' ? 'B' : 'A')] : d.status === 'kampf' && !(d.zuege[fertige(d)] || {})[d.side === 'A' ? 'B' : 'A'],
            runde: fertige(d) + 1, ende_tag: d.ende_tag ? iso(d.ende_tag) : null, frist: zf ? iso(zf) : null, aufstellung_bis: d.status === 'aufstellung' ? iso(d.created + 48 * 3600000) : null,
            gemeldet: false, streit: false, winner: d.winner ?? null, reason: d.reason || null, rounds: d.rounds || null, ended_at: d.ended ? iso(d.ended) : null, erstellt: iso(d.created),
            xp_gesperrt: false, revanche: rv ? hJson(s, rv) : null }; };
        const k = mine.map(item).sort((a, b) => (b.status !== 'fertig') - (a.status !== 'fertig') || b.dran - a.dran || new Date(b.ended_at || b.erstellt) - new Date(a.ended_at || a.erstellt));
        const bil = {}; for (const x of k.filter((y) => y.status === 'fertig' && y.reason !== 'abgelaufen')) { const b = (bil[x.gegner] ||= { gegner: x.gegner, s: 0, n: 0, u: 0 });
          if (!x.winner) b.u++; else if (x.winner === x.side) b.s++; else b.n++; }
        save(s);
        return { ich: nameOf(s, 'me'), aus: !!s.frei.aus, figuren: figZahl(s, 'me'),
          regeln: { annahme_std: 24, zugzeit_std: 24, kampf_tage: FREI_TAGE, aufstellung_std: 48, xp_max_tag: 3, offen_max: 5, laufend_max: 10 },
          eingeladen: s.frei.h.filter((h) => h.an === 'me' && h.status === 'offen').map((h) => hJson(s, h)),
          gesendet: s.frei.h.filter((h) => h.von === 'me' && (h.status === 'offen' || (['abgelehnt', 'abgelaufen'].includes(h.status) && Date.now() - h.beantwortet < DAY))).map((h) => hJson(s, h)),
          kaempfe: k, bilanz: Object.values(bil), live: [], jetzt: iso(Date.now()) }; },
      async kampfHerausfordern(name, team, modus) { await wait(); const s = FR(); const r = freiHerausfordern(s, name, team, modus); save(s); return r; },
      async kampfEinladung(code) { const s = FR(); freiTakt(s); save(s); const h = s.frei.h.find((x) => x.code && x.code === String(code || '').trim().toUpperCase());
        return h ? { ...hJson(s, h), von_figuren: figZahl(s, h.von) } : null; },
      async kampfAnnehmen(id, code) { await wait(); const s = FR(); freiTakt(s);
        const h = id ? fH(s, id) : s.frei.h.find((x) => x.code && x.code === String(code || '').trim().toUpperCase()); if (!h) fail('Herausforderung nicht gefunden');
        if (!h.an && h.von === 'me') fail('Das ist deine eigene Einladung – schick den Link an jemand anderen');
        if (h.an && h.an !== 'me') fail(h.status === 'angenommen' ? 'Diese Einladung hat schon jemand anderes angenommen' : 'Diese Herausforderung ist nicht für dich');
        if (h.status === 'angenommen' && h.duell) return h.duell;
        if (h.status !== 'offen') fail(`Diese Herausforderung ist ${h.status === 'zurueckgezogen' ? 'zurückgezogen' : h.status === 'abgelaufen' ? 'abgelaufen' : 'schon beantwortet'}`);
        if (!figZahl(s, 'me')) fail('Du hast noch keinen Nörti in deiner Sammlung');
        h.an = 'me'; const d = freiDuell(s, h, 'B', h.von); save(s); return d; },
      async kampfAblehnen(id) { await wait(); const s = FR(), h = fH(s, id); if (!h || h.an !== 'me' || h.status !== 'offen') fail('Keine offene Herausforderung an dich');
        Object.assign(h, { status: 'abgelehnt', beantwortet: Date.now() }); save(s); return hJson(s, h); },
      async kampfZurueckziehen(id) { await wait(); const s = FR(), h = fH(s, id); if (!h || h.von !== 'me' || h.status !== 'offen') fail('Keine offene Herausforderung von dir');
        Object.assign(h, { status: 'zurueckgezogen', beantwortet: Date.now() }); save(s); return hJson(s, h); },
      async kampfRevanche(did) { await wait(); const s = FR(), d = s.liga.duelle[did]; if (!d || !d.frei) fail('Kampf nicht gefunden'); if (d.status !== 'fertig') fail('Revanche gibt es erst nach dem Kampf');
        const alt = s.frei.h.find((x) => x.revanche_von === did && ['offen', 'angenommen'].includes(x.status)); if (alt) return hJson(s, alt);
        const h = fH(s, d.frei); const r = freiHerausfordern(s, nameOf(s, d.gegner), h.team_n, h.modus, did); save(s); return r; },
      async kampfEinstellung(aus) { await wait(); const s = FR(); s.frei.aus = !!aus; save(s); return !!aus; },
      async ligaUebersicht(id) { await wait(); const s = L(); return uebersicht(s, id); },
      async ligaEinladung(code) { const s = L(), x = s.liga.saisons.find((y) => y.code === String(code).toUpperCase()); if (!x) return null; anpfiffPruefen(s, x);
        const T = s.liga.teilnehmer[x.id] || []; return { ...saisonJson(s, x), teilnehmer: T.filter((t) => !t.ausgestiegen).map((t) => nameOf(s, t.k)), ich_dabei: T.some((t) => t.k === 'me') }; },
      async ligaBeitreten(code) { await wait(); const s = L(), x = s.liga.saisons.find((y) => y.code === String(code).toUpperCase()) || fail('Einladung nicht gefunden');
        if (!s.me || !s.me.name) fail('Erst einen Spielernamen wählen'); if (x.status !== 'anmeldung' || (x.anpfiff && new Date(x.anpfiff) <= Date.now())) fail('Die Anmeldung ist vorbei');
        const T = (s.liga.teilnehmer[x.id] ||= []); if (!T.some((t) => t.k === 'me')) T.push({ k: 'me', gruppe: null, ausgestiegen: false, gesehen: false }); save(s); return uebersicht(s, x.id); },
      async ligaDuellOeffnen(pid) { await wait(); const s = L(), p = s.liga.paarungen.find((x) => x.id === pid) || fail('Paarung nicht gefunden');
        if (p.a !== 'me' && p.b !== 'me') fail('Nur die beiden Spieler dieser Paarung');
        if (!p.duell) { const id = 'mock-' + pid + '-' + Date.now().toString(36), x = s.liga.saisons.find((y) => y.id === p.saison);
          s.liga.duelle[id] = { id, paarung: pid, side: p.a === 'me' ? 'A' : 'B', gegner: p.a === 'me' ? p.b : p.a, n: x.team_groesse, seed: Math.floor(Math.random() * 2147483647),
            game_version: (s.game || []).length ? s.game[s.game.length - 1].version : 0, status: 'abstimmung', created: Date.now(), zuege: [] };
          p.duell = id; save(s); }
        return p.duell; },
      async ligaStand(id) { const s = L(), d = duell(s, id), r = stand(s, d); save(s);
        // Tages-/Spieltagsende (Nachträge 018/019): hat nur einer gewählt und wartet schon 30 min vor dem Ende, verliert der andere
        const cur = d.zuege[fertige(d)] || {};
        if (d.status === 'kampf' && [1, 2].includes(d.modus) && !strafAn(d) && d.ende_tag && Date.now() > d.ende_tag && !cur.A !== !cur.B && (cur.at || 0) <= d.ende_tag - 30 * 60000) {
          await ende(id, { winner: cur.A ? 'A' : 'B', rounds: Math.max(1, fertige(d)), reason: 'nicht_gezogen', lpA: null, lpB: null }); const s2 = L(); return stand(s2, duell(s2, id)); }
        return r; },
      async ligaModus(id, m) { await wait(); const s = L(), d = duell(s, id); if (d.status !== 'abstimmung') fail('Die Abstimmung ist schon vorbei'); if (![0, 1].includes(m)) fail('Ungültiger Modus');
        d['modus_' + d.side] = m; d.created = Math.min(d.created, Date.now() - 1000); const r = stand(s, d); save(s); return r; },
      async ligaAufstellung(id, ids) { await wait(); const s = L(), d = duell(s, id); if (d.status !== 'aufstellung') fail('Gerade ist keine Aufstellung dran');
        const n = teamN(s, d); if (ids.length !== n || new Set(ids).size !== n) fail(`Bitte genau ${n} verschiedene Nörtis wählen`);
        const fs = ids.map((pid) => Object.values(s.figures).find((f) => f.public_id === pid && f.owner === 'me')); if (fs.some((f) => !f)) fail('Nur Nörtis aus deiner Sammlung');
        d['team_' + d.side] = fs.map((f) => f.serial); d.since = Date.now() - 1500; const r = stand(s, d); save(s); return r; },
      async ligaZug(id, runde, wahl) { await wait(); const s = L(), d = duell(s, id); gegnerSpielt(s, d);
        if (d.status !== 'kampf') fail('Der Kampf läuft nicht (mehr)'); if (d.ende_tag && Date.now() > d.ende_tag) fail(`${d.modus === 1 ? 'Der Spieltag' : 'Der Tag'} ist um – jetzt zählen die übrigen Lebenspunkte`); const n = fertige(d);
        if (runde !== n + 1) fail('Diese Runde ist schon vorbei – bitte neu laden');
        const cur = (d.zuege[n] ||= {});
        if (cur[d.side] && cur[d.side].typ === 'frist') fail('Deine Uhr ist abgelaufen – diese Runde tankst du auf');
        const st = strafAn(d) ? Math.max(strafe(d, Date.now()).strafe, (cur[d.side] && cur[d.side].strafe) || 0) : 0;
        cur[d.side] = { typ: wahl.typ, i: wahl.i, ...(st > 0 ? { strafe: st } : {}) }; cur.at = Date.now(); if (!cur['at' + d.side] || !uhrAn(d)) cur['at' + d.side] = Date.now();
        if (cur.A && cur.B) { if (uhrAn(d)) rundeFertig(s, d, Date.now()); else d.runde_seit = Date.now(); } const r = stand(s, d); save(s); return r; },
      async ligaAuszeit(id) { await wait(); const s = L(), d = duell(s, id); gegnerSpielt(s, d);
        if (d.status !== 'kampf' || !uhrAn(d)) fail('Auszeiten gibt es nur im laufenden Live-Kampf');
        const u = uhrD(d), R = regM(), now = Date.now();
        if (u.pause_bis > now) { if (u.pause_von !== d.side) fail('Gerade läuft schon eine Auszeit'); d.runde_seit -= u.pause_bis - now; u.pause_bis = now; }
        else { if (u.aus[d.side] >= R.liga_live_auszeiten) fail('Keine Auszeit mehr übrig');
          u.pause_bis = now + R.liga_live_auszeit_s * 1000; u.pause_von = d.side; d.runde_seit += R.liga_live_auszeit_s * 1000; u.aus[d.side]++; }
        const r = stand(s, d); save(s); return r; },
      // Chat im Testmodus: der Gegner antwortet manchmal nach ein paar Sekunden
      async ligaChat(id, nach) { const s = L(), d = duell(s, id), c = (d.chat ||= []), opp = d.side === 'A' ? 'B' : 'A';
        if (d.chatAntwort && Date.now() > d.chatAntwort) { d.chatAntwort = null;
          const t = ['Na warte!', 'Pff, das war Glück 😤', 'Mein Nörti hat heute richtig Durst 🍺', 'Gleich fliegst du vom Podest!', 'Hehe 😎'];
          c.push({ id: c.length + 1, side: opp, text: t[Math.floor(Math.random() * t.length)], at: new Date().toISOString() }); save(s); }
        return c.filter((m) => m.id > (nach || 0)).slice(-60); },
      async ligaChatSenden(id, text) { await wait(); const s = L(), d = duell(s, id), c = (d.chat ||= []);
        if (!['kampf', 'fertig'].includes(d.status)) fail('Der Chat ist nur während des Kampfs offen');
        const t = String(text || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
        if (!t) fail('Leere Nachricht'); if (t.length > 200) fail('Höchstens 200 Zeichen');
        const m = { id: c.length + 1, side: d.side, text: t, at: new Date().toISOString() }; c.push(m);
        if (Math.random() < 0.6) d.chatAntwort = Date.now() + 2500 + Math.random() * 3000; save(s); return m; },
      async ligaEnde(id, x) { await wait(); return ende(id, x); },
      async ligaZuschauen(id) { const s = L(), d = s.liga.duelle[id] || fail('Duell nicht gefunden');
        if (d.zuschau) zuschauTakt(s, d); else gegnerSpielt(s, d);
        const p = s.liga.paarungen.find((x) => x.id === d.paarung) || { id: null, a: d.zuschau ? d.a : d.side === 'A' ? 'me' : d.gegner, b: d.zuschau ? d.b : d.side === 'B' ? 'me' : d.gegner, frist: d.ende_tag }, n = fertige(d), cur = d.zuege[n] || {}, offen = ['kampf', 'fertig'].includes(d.status), zf = zugfrist(d);
        const team = (side) => (offen && d['team_' + side] ? d['team_' + side].map((serial) => ({ ...((d.snap || {})[serial] || figJson(s, s.figures[serial])), frische: d.frische ? d.frische[serial] : undefined })) : null);
        save(s);
        return { id: d.id, paarung: p.id, phase: p.phase || null, woche: p.woche || null, serie: p.serie || null, nr: p.nr || null, frei: !!d.frei, zuschauer: true, side: null, spieler: d.zuschau ? null : d.side,
          namen: { A: nameOf(s, p.a), B: nameOf(s, p.b) }, status: d.status, seed: null, game_version: d.game_version, team_groesse: d.n, modus: d.modus ?? null,
          aufgestellt: { A: !!d.team_A, B: !!d.team_B }, team: { A: team('A'), B: team('B') },
          zuege: offen ? d.zuege.slice(0, n).map((z, i) => ({ runde: i + 1, A: z.A, B: z.B, w: (d.seed ^ Math.imul(i + 1, 0x85EBCA6B)) >>> 0 })) : [], runde: n + 1,
          gewaehlt: { A: !!cur.A, B: !!cur.B }, frist: zf ? iso(zf) : null, zuglimit_ab: d.modus === 1 && d.ende_tag ? iso(d.ende_tag - ZUGLIMIT) : null,
          ende_tag: d.ende_tag ? iso(d.ende_tag) : null, zeit_um: d.status === 'kampf' && !!d.ende_tag && Date.now() > d.ende_tag, versaeumt: { A: 0, B: 0 },
          gemeldet: false, streit: false, paarung_frist: p.frist ? iso(p.frist) : null, winner: d.winner ?? null, reason: d.reason || null, rounds: d.rounds || null, jetzt: iso(Date.now()), ...uhrJson(d), ...strafJson(d) }; },
      async ligaZuruecksetzen(pid, p, frist) { await wait(); pin(p); const s = L(), q = s.liga.paarungen.find((x) => x.id === pid) || fail('Paarung nicht gefunden');
        if (frist && new Date(frist) <= new Date()) fail('Die neue Frist muss in der Zukunft liegen');
        if (q.duell) delete s.liga.duelle[q.duell];
        const fr = frist ? new Date(frist).getTime() : Math.max(q.frist, at(Date.now(), 2, 22));
        Object.assign(q, { duell: null, winner: null, wertung: null, lp_a: null, lp_b: null, gespielt_at: null, frist: fr }); save(s);
        return { ok: true, frist: iso(fr), xp_zurueck: 0 }; },
      async ligaErinnern(ids, p) { await wait(); pin(p); return { erreicht: [], ohne: [], test: true }; },
      async ligaFristSetzen(pid, frist, p) { await wait(); pin(p); const s = L(), q = s.liga.paarungen.find((x) => x.id === pid) || fail('Paarung nicht gefunden');
        const fr = new Date(frist).getTime(); if (!(fr > Date.now())) fail('Die neue Frist muss in der Zukunft liegen');
        if (q.wertung) fail('Schon gewertet – zum Neuspielen „Zurücksetzen“ nehmen'); const d = q.duell && s.liga.duelle[q.duell];
        if (d && d.status === 'fertig') fail('Der Kampf ist schon vorbei');
        q.frist = fr; if (d && d.modus === 1 && d.ende_tag) d.ende_tag = fr; save(s); return { ok: true, frist: iso(fr) }; },
      // Admin (Testmodus: jede PIN gilt)
      async ligaSaisonAnlegen(x, p) { await wait(); pin(p); const s = L(); if (new Date(x.start).getDay() !== 1) fail('Der Start muss ein Montag sein');
        const y = { id: Math.max(...s.liga.saisons.map((z) => z.id)) + 1, name: x.name, code: Math.random().toString(36).slice(2, 8).toUpperCase(), status: 'anmeldung', team_groesse: x.team || 2,
          anmeldeschluss: x.schluss || null, start: x.start, wochen: null, meister: null };
        s.liga.saisons.push(y); s.liga.teilnehmer[y.id] = []; save(s); return saisonJson(s, y); },
      async ligaGruppen(sid, p) { await wait(); pin(p); const s = L(), x = s.liga.saisons.find((y) => y.id === sid); gruppenLosen(s, x); save(s);
        return s.liga.teilnehmer[sid].filter((t) => !t.ausgestiegen).map((t) => ({ name: nameOf(s, t.k), gruppe: t.gruppe })); },
      async ligaStarten(sid, p) { await wait(); pin(p); const s = L(), x = s.liga.saisons.find((y) => y.id === sid); starten(s, x); save(s); return saisonJson(s, x); },
      async ligaSaisonAnpfiff(x, p) { await wait(); pin(p); const s = L(); if (!x.anpfiff) fail('Bitte den Anpfiff angeben');
        const y = { id: Math.max(0, ...s.liga.saisons.map((z) => z.id)) + 1, name: x.name, code: Math.random().toString(36).slice(2, 8).toUpperCase(), status: 'anmeldung', team_groesse: x.team || 2,
          anpfiff: iso(x.anpfiff), anmeldeschluss: iso(x.anpfiff), start: iso(startMontag(x.anpfiff)), wochen: null, meister: null, ziehung: null };
        s.liga.saisons.push(y); s.liga.teilnehmer[y.id] = []; save(s); return saisonJson(s, y); },
      async ligaAnpfiffSetzen(sid, t, p) { await wait(); pin(p); const s = L(), x = s.liga.saisons.find((y) => y.id === sid);
        if (!x || x.status !== 'anmeldung') fail('Den Anpfiff kann man nur vor dem Start ändern');
        Object.assign(x, { anpfiff: iso(t), anmeldeschluss: iso(t), start: iso(startMontag(t)) }); save(s); return saisonJson(s, x); },
      async ligaTerminVorschlag(pid, zeiten, asy) { await wait(); const s = L(), [p, t] = terminHolen(s, pid), now = Date.now();
        if (p.duell) fail('Der Kampf hat schon begonnen');
        if (!['offen', 'vorschlag', 'termin'].includes(t.status)) fail('Hier gibt es nichts mehr auszumachen');
        const anders = t.status === 'termin';
        if (asy != null) { if (asy !== 1) fail('Asynchron gibt es nur als Modus 1'); zeiten = null; }
        else {
          if (!zeiten || zeiten.length < 1 || zeiten.length > 3) fail('Bitte 1 bis 3 Zeiten vorschlagen');
          zeiten = [...new Set(zeiten.map((z) => new Date(z).getTime()))].sort((a, b) => a - b);
          if (zeiten.some((z) => z < now + VORLAUF)) fail('Zeiten bitte mindestens 1 Minute im Voraus (Testmodus)');
          if (zeiten.some((z) => z > p.frist - 3600000)) fail('Spätestens eine Stunde vor der Frist');
          if (anders && (t.anders.me || 0) >= AND_MAX) fail('Du hast schon zu oft verschoben – jetzt geht nur noch asynchron');
        }
        const was = asy != null ? 'schlägt asynchron vor' : anders ? 'verschiebt auf einen anderen Tag' : t.status === 'vorschlag' && t.von !== 'me' ? 'macht einen Gegenvorschlag' : 'schlägt einen Termin vor';
        if (anders && asy == null) t.anders.me = (t.anders.me || 0) + 1;
        Object.assign(t, { status: 'vorschlag', art: asy != null ? 'async' : 'termin', von: 'me', zeiten, async_modus: asy ?? null, termin: null, spaeter: null, summe: 0, bereit: {} });
        tLog(s, t, 'me', was, { zeiten: zeiten && zeiten.map(iso), async_modus: asy ?? null }); save(s); return terminJson(s, p); },
      async ligaTerminAnnehmen(pid, z) { await wait(); const s = L(), [p, t] = terminHolen(s, pid);
        if (t.status !== 'vorschlag') fail('Es gibt gerade keinen offenen Vorschlag'); if (t.von === 'me') fail('Deinen eigenen Vorschlag muss die andere Seite annehmen');
        let duell = null;
        if (t.art === 'async') { duell = duellMitModus(s, p, t.async_modus); t.status = 'async'; tLog(s, t, 'me', 'nimmt an: asynchron', { async_modus: t.async_modus }); }
        else { const zz = z ? new Date(z).getTime() : t.zeiten.length === 1 ? t.zeiten[0] : null;
          if (!zz || !t.zeiten.includes(zz)) fail('Bitte eine der vorgeschlagenen Zeiten wählen');
          Object.assign(t, { status: 'termin', termin: zz, summe: 0, bereit: {}, spaeter: null }); tLog(s, t, 'me', 'nimmt an – Termin steht', { termin: iso(zz) }); }
        save(s); return { ...terminJson(s, p), duell }; },
      async ligaTerminSpaeter(pid, m) { await wait(); const s = L(), [p, t] = terminHolen(s, pid);
        if (t.status !== 'termin') fail('Es gibt keinen vereinbarten Termin'); if (![15, 30, 60].includes(m)) fail('Später geht um 15, 30 oder 60 Minuten');
        if (t.spaeter && t.spaeter.von !== 'me') fail('Erst die Bitte des Gegners beantworten');
        if (Date.now() > t.termin + FEN) fail('Das Anstoß-Fenster ist schon vorbei');
        if (m > SP_MAX - t.summe) fail(`Insgesamt geht höchstens ${SP_MAX} Minuten später (noch ${SP_MAX - t.summe} übrig)`);
        t.spaeter = { von: 'me', min: ((t.spaeter && t.spaeter.min) || 0) + m, alt: t.spaeter ? t.spaeter.alt : t.termin };
        t.termin += m * 60000; t.summe += m; tLog(s, t, 'me', `kommt ${m} Minuten später`, { termin: iso(t.termin) }); save(s); return terminJson(s, p); },
      async ligaTerminSpaeterAntwort(pid, ok) { await wait(); const s = L(), [p, t] = terminHolen(s, pid);
        if (t.status !== 'termin' || !t.spaeter) fail('Es gibt keine offene Bitte'); if (t.spaeter.von === 'me') fail('Das ist deine eigene Bitte');
        if (ok) { t.spaeter = null; tLog(s, t, 'me', 'ist einverstanden: später'); }
        else { if (Date.now() > t.spaeter.alt + FEN) fail('Zu spät zum Ablehnen – die Bitte gilt');
          t.termin = t.spaeter.alt; t.summe -= t.spaeter.min; t.spaeter = null; tLog(s, t, 'me', 'lehnt „später“ ab – es bleibt bei der alten Zeit', { termin: iso(t.termin) }); }
        save(s); return terminJson(s, p); },
      async ligaBereit(pid) { await wait(); const s = L(), [p, t] = terminHolen(s, pid);
        if (t.status === 'start') return { ...terminJson(s, p), duell: p.duell };
        if (t.status !== 'termin') fail('Es gibt keinen vereinbarten Termin');
        if (Date.now() < t.termin - FEN) fail('Das Anstoß-Fenster öffnet um ' + new Date(t.termin - FEN).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
        if (!t.bereit.me) { t.bereit.me = Date.now(); tLog(s, t, 'me', 'ist bereit'); }
        terminPruefen(s, p); save(s); return { ...terminJson(s, p), duell: p.duell }; },
      async ligaTerminFestlegen(pid, termin, asy, pn) { await wait(); pin(pn); const s = L(), p = s.liga.paarungen.find((x) => x.id === pid) || fail('Paarung nicht gefunden');
        if (p.wertung || p.duell) fail('Der Kampf läuft schon oder ist gewertet'); const t = tOf(p);
        if (asy != null) { duellMitModus(s, p, asy); Object.assign(t, { status: 'async', art: 'async', async_modus: asy, von: null, zeiten: null, termin: null }); tLog(s, t, null, 'legt fest: asynchron', { async_modus: asy }); }
        else { const z = new Date(termin).getTime(); if (!z || z + FEN < Date.now()) fail('Bitte einen Termin in der Zukunft wählen');
          Object.assign(t, { status: 'termin', art: 'termin', termin: z, summe: 0, bereit: {}, spaeter: null, von: null, zeiten: null }); tLog(s, t, null, 'legt den Termin fest', { termin: iso(z) }); }
        save(s); return { ok: true }; },
      async ligaFarbeSetzen(sid, f) { await wait(); const s = L(), T = s.liga.teilnehmer[sid] || [], t = T.find((y) => y.k === 'me') || fail('Du spielst in dieser Saison nicht mit');
        if (!(f >= 0 && f <= 9)) fail('Diese Farbe gibt es nicht');
        const o = T.find((y) => y.farbe === f && y.k !== 'me'); if (o) fail(`Diese Farbe hat schon ${nameOf(s, o.k)}`);
        t.farbe = f; save(s); return { ok: true, farbe: f }; },
      async ligaEroeffnungGesehen(sid) { const s = L(), t = (s.liga.teilnehmer[sid] || []).find((y) => y.k === 'me'); if (t) t.gesehen = true; save(s); return { ok: !!t }; },
      async ligaPlayoffs(sid, p) { await wait(); pin(p); const s = L(), x = s.liga.saisons.find((y) => y.id === sid); if (x.status !== 'regular') fail('Play-offs starten nach der Regular Season');
        const t = tabelle(s, sid), top = (g, n) => (t.find((r) => r.gruppe === g && r.platz === n) || {}).key, w = x.wochen + 1;
        const po = (serie, nr, a, b) => s.liga.paarungen.push({ id: s.liga.next++, saison: sid, phase: 'hf', woche: w, serie, nr, a, b, sichtbar_ab: Date.now() - 1000,
          frist: at(montag(Date.now()), 6, 22), duell: null, winner: null, wertung: null, lp_a: null, lp_b: null, gespielt_at: null });
        [1, 2].forEach((nr) => { po(1, nr, top('A', 1), top('B', 2)); po(2, nr, top('B', 1), top('A', 2)); });
        x.status = 'playoffs'; save(s); return saisonJson(s, x); },
      async ligaWerten(pid, w, p) { await wait(); pin(p); const s = L(), q = s.liga.paarungen.find((x) => x.id === pid) || fail('Paarung nicht gefunden');
        if (q.wertung === 'kampf') fail('Schon gespielt'); Object.assign(q, { winner: w, wertung: w ? 'kampflos' : 'ausgefallen', lp_a: null, lp_b: null, gespielt_at: Date.now() });
        serieCheck(s, q); save(s); return { ok: true }; },
      async ligaRein(sid, name, p) { await wait(); pin(p); const s = L(), x = s.liga.saisons.find((y) => y.id === sid) || fail('Saison nicht gefunden');
        const k = name && String(name).trim().toLowerCase() === nameOf(s, 'me').toLowerCase() ? 'me' : Object.keys(s.names).find((q) => s.names[q].toLowerCase() === String(name || '').trim().toLowerCase());
        if (!k) fail('Keinen Spieler mit diesem Namen gefunden');
        const T = (s.liga.teilnehmer[sid] ||= []), t = T.find((y) => y.k === k); if (t && !t.ausgestiegen) fail(`${nameOf(s, k)} ist schon dabei`);
        if (['playoffs', 'fertig'].includes(x.status)) fail('In den Play-offs kann niemand mehr dazukommen');
        let neu = false;
        if (x.status === 'regular') {
          if (s.liga.paarungen.some((q) => q.saison === sid && (q.wertung || (q.duell && ['kampf', 'fertig'].includes((s.liga.duelle[q.duell] || {}).status))))) {
            const aktiv = T.filter((y) => !y.ausgestiegen && y.k !== k), nA = aktiv.filter((y) => y.gruppe === 'A').length, nB = aktiv.filter((y) => y.gruppe === 'B').length;
            if (t) Object.assign(t, { ausgestiegen: false, gruppe: t.gruppe || (nA <= nB ? 'A' : 'B'), gesehen: true });
            else T.push({ k, gruppe: nA <= nB ? 'A' : 'B', ausgestiegen: false, gesehen: true });
            const plan = nachzuegler(s, x, k); save(s);
            return { ok: true, name: nameOf(s, k), neu_ausgelost: false, gruppe: T.find((y) => y.k === k).gruppe, nachzuegler: plan, saison: saisonJson(s, x) };
          }
          s.liga.paarungen = s.liga.paarungen.filter((q) => q.saison !== sid); T.forEach((y) => { y.gruppe = null; y.gesehen = false; });
          Object.assign(x, { status: 'anmeldung', ziehung: null, wochen: null }); neu = true;
        }
        if (t) Object.assign(t, { ausgestiegen: false, gruppe: null }); else T.push({ k, gruppe: null, ausgestiegen: false, gesehen: false });
        if (neu) starten(s, x); save(s); return { ok: true, name: nameOf(s, k), neu_ausgelost: neu, saison: saisonJson(s, x) }; },
      async ligaNachholspiel(pid, frist, pn) { await wait(); pin(pn); const s = L(), p = s.liga.paarungen.find((x) => x.id === pid) || fail('Paarung nicht gefunden');
        const x = s.liga.saisons.find((y) => y.id === p.saison), now = Date.now();
        if (p.phase !== 'regular') fail('Nachholspiele gibt es nur in der Hauptrunde');
        if (x.status !== 'regular') fail('Nachholspiele gehen nur, solange die Hauptrunde läuft');
        if (p.wertung === 'kampf') fail('Dieser Kampf wurde schon gespielt');
        if (!p.wertung && p.frist > now) fail('Dieser Kampf läuft noch – die Frist ist noch nicht vorbei');
        let f = frist ? new Date(frist).getTime() : at(montag(now), 6, 22); if (!frist && f < now + DAY) f = at(montag(now), 13, 22);
        if (f < now + 3600000) fail('Die neue Frist muss mindestens eine Stunde in der Zukunft liegen');
        const w = Math.max(1, Math.floor((montag(f) - montag(new Date(x.start))) / (7 * DAY)) + 1);
        if (p.duell) delete s.liga.duelle[p.duell];
        Object.assign(p, { duell: null, winner: null, wertung: null, lp_a: null, lp_b: null, gespielt_at: null, art: 'nachholspiel', woche_alt: p.woche_alt ?? p.woche, woche: w, sichtbar_ab: Math.min(p.sichtbar_ab, now), frist: f });
        delete p.termin; if (w > (x.wochen || 0)) x.wochen = w; save(s); return { ok: true, woche: w, frist: iso(f) }; },
      async ligaRaus(sid, name, p) { await wait(); pin(p); const s = L(), t = s.liga.teilnehmer[sid].find((x) => nameOf(s, x.k).toLowerCase() === String(name).toLowerCase()) || fail('Kein Teilnehmer mit diesem Namen');
        t.ausgestiegen = true; s.liga.paarungen = s.liga.paarungen.filter((q) => !(q.saison === sid && (q.a === t.k || q.b === t.k) && !q.wertung && !q.duell)); save(s); return { ok: true }; }
    };
  }

  // ---------- Attrappe (?mock=1) ----------
  function mockApi() {
    const KEY = 'noerti-mock-state';
    const seed = () => ({
      me: { id: 'me', anonymous: true, email: null, name: 'Feigenkönig' }, names: { mo: 'Mo', leif: 'Leif', jojo: 'Jojo', tami: 'Tami', kalle: 'Kalle', ronja: 'Ronja & Ben' }, log: [], starter: { mo: 'BBBBBBBB' },
      figures: {
        AAAAAAAA: { serial: 'AAAAAAAA', public_id: 'p-a', type_id: '005', owner: 'me', nickname: 'DJ Feige', bio: 'Dreht immer auf Lautstärke 11.', images: [], xp: 600, level: 4, wins: 9, losses: 4, opponents: 7, owner_since: '2026-11-12T10:00:00Z' },
        BBBBBBBB: { serial: 'BBBBBBBB', public_id: 'p-b', type_id: '002', owner: 'mo', nickname: 'Kicki', bio: '', images: [], xp: 170, level: 3, wins: 5, losses: 2, opponents: 3, owner_since: '2026-10-29T10:00:00Z' },
        CCCCCCCC: { serial: 'CCCCCCCC', public_id: 'p-c', type_id: '001', owner: null, nickname: null, bio: null, images: [], xp: 0, level: 1, wins: 0, losses: 0, opponents: 0, owner_since: null },
        DDDDDDDD: { serial: 'DDDDDDDD', public_id: 'p-d', type_id: '003', owner: 'me', nickname: 'Schnecki', bio: '', images: [], xp: 1100, level: 6, wins: 12, losses: 3, opponents: 5, owner_since: '2026-11-01T10:00:00Z' },
        EEEEEEEE: { serial: 'EEEEEEEE', public_id: 'p-e', type_id: '004', owner: 'mo', nickname: null, bio: '', images: [], xp: 40, level: 2, wins: 1, losses: 1, opponents: 1, owner_since: '2026-11-10T10:00:00Z' },
        FFFFFFFF: { serial: 'FFFFFFFF', public_id: 'p-f', type_id: '001', owner: 'leif', nickname: 'Stinki', bio: '', images: [], xp: 160, level: 4, wins: 4, losses: 2, opponents: 2, owner_since: '2026-11-11T10:00:00Z' },
        GGGGGGGG: { serial: 'GGGGGGGG', public_id: 'p-g', type_id: '002', owner: 'leif', nickname: 'Zipfel', bio: '', images: [], xp: 60, level: 2, wins: 1, losses: 2, opponents: 2, owner_since: '2026-11-13T10:00:00Z' },
        HHHHHHHH: { serial: 'HHHHHHHH', public_id: 'p-h', type_id: '002', owner: null, nickname: null, bio: null, images: [], xp: 0, level: 1, wins: 0, losses: 0, opponents: 0, owner_since: null },
        // für die Online-Liga im Testmodus: noch ein paar Nörtis mehr, damit es was aufzustellen gibt
        JJJJJJJJ: { serial: 'JJJJJJJJ', public_id: 'p-j', type_id: '006', owner: 'me', nickname: null, bio: '', images: [], xp: 300, level: 5, wins: 3, losses: 3, opponents: 3, owner_since: '2026-11-20T10:00:00Z', frische: 40, frische_at: Date.now() },
        KKKKKKKK: { serial: 'KKKKKKKK', public_id: 'p-k', type_id: '008', owner: 'me', nickname: 'Glücki', bio: '', images: [], xp: 90, level: 3, wins: 1, losses: 0, opponents: 1, owner_since: '2026-11-25T10:00:00Z' },
        LLLLLLLL: { serial: 'LLLLLLLL', public_id: 'p-l', type_id: '007', owner: 'jojo', nickname: null, bio: '', images: [], xp: 220, level: 4, wins: 2, losses: 1, opponents: 2, owner_since: '2026-11-15T10:00:00Z' },
        MMMMMMMM: { serial: 'MMMMMMMM', public_id: 'p-m', type_id: '009', owner: 'jojo', nickname: null, bio: '', images: [], xp: 150, level: 3, wins: 1, losses: 1, opponents: 1, owner_since: '2026-11-16T10:00:00Z' },
        NNNNNNNN: { serial: 'NNNNNNNN', public_id: 'p-n', type_id: '004', owner: 'tami', nickname: null, bio: '', images: [], xp: 90, level: 3, wins: 1, losses: 1, opponents: 1, owner_since: '2026-11-16T10:00:00Z' },
        OOOOOOOO: { serial: 'OOOOOOOO', public_id: 'p-o', type_id: '001', owner: 'kalle', nickname: null, bio: '', images: [], xp: 40, level: 2, wins: 0, losses: 1, opponents: 1, owner_since: '2026-11-16T10:00:00Z' },
        PPPPPPPP: { serial: 'PPPPPPPP', public_id: 'p-p', type_id: '003', owner: 'kalle', nickname: null, bio: '', images: [], xp: 150, level: 3, wins: 1, losses: 1, opponents: 1, owner_since: '2026-11-16T10:00:00Z' },
        QQQQQQQQ: { serial: 'QQQQQQQQ', public_id: 'p-q', type_id: '005', owner: 'kalle', nickname: null, bio: '', images: [], xp: 90, level: 3, wins: 1, losses: 1, opponents: 1, owner_since: '2026-11-16T10:00:00Z' },
        RRRRRRRR: { serial: 'RRRRRRRR', public_id: 'p-r', type_id: '006', owner: 'ronja', nickname: null, bio: '', images: [], xp: 220, level: 4, wins: 2, losses: 1, opponents: 2, owner_since: '2026-11-16T10:00:00Z' },
        SSSSSSSS: { serial: 'SSSSSSSS', public_id: 'p-s', type_id: '002', owner: 'ronja', nickname: null, bio: '', images: [], xp: 90, level: 3, wins: 1, losses: 1, opponents: 1, owner_since: '2026-11-16T10:00:00Z' }
      }, blobs: {},
      offers: [{ id: 1, from: 'mo', to: 'me', give: ['EEEEEEEE'], want: ['DDDDDDDD'], message: 'Schnecki gegen meinen Neuen?', status: 'offen', created_at: '2026-12-05T17:00:00Z' }],
      // Beispiel-Kämpfe fürs Freundebuch
      kaempfe: [
        { at: '2026-11-14T18:00:00Z', winner: 'A', A: ['AAAAAAAA'], B: ['BBBBBBBB'] },
        { at: '2026-11-16T19:30:00Z', winner: 'B', A: ['AAAAAAAA', 'DDDDDDDD'], B: ['BBBBBBBB', 'EEEEEEEE'] },
        { at: '2026-11-18T20:10:00Z', winner: null, A: ['DDDDDDDD'], B: ['AAAAAAAA'] }
      ]
    });
    const load = () => { try { return JSON.parse(sessionStorage.getItem(KEY)) || seed(); } catch { return seed(); } };
    const save = (s) => { try { sessionStorage.setItem(KEY, JSON.stringify(s)); } catch {} };
    const wait = () => new Promise((r) => setTimeout(r, 200));
    const view = (s, f) => ({
      public_id: f.public_id, type_id: f.type_id, nickname: f.nickname, bio: f.bio, images: f.images, xp: f.xp, level: f.level,
      wins: f.wins, losses: f.losses, opponents: f.opponents, owner_since: f.owner_since, updated_at: f.updated_at || 'x',
      owner_name: f.owner === 'me' ? (s.me && s.me.name) : f.owner ? s.names[f.owner] : null,
      is_mine: !!(s.me && f.owner === 'me'), wahlen: f.wahlen || {},
      starter: !!(f.owner && (s.starter || {})[f.owner] === f.serial),
      starter_von: (() => { const o = Object.entries(s.starter || {}).find(([, x]) => x === f.serial); return o ? (o[0] === 'me' ? s.me && s.me.name : s.names[o[0]]) : null; })()
    });
    const lvOf = (xp) => { let l = 1; while (l < 20 && xp >= xpFuer(l + 1)) l++; return l; };
    const ownerKey = (s, name) => { const k = (name || '').trim().toLowerCase(); if (s.me && s.me.name && s.me.name.toLowerCase() === k) return 'me'; return Object.keys(s.names).find((x) => s.names[x].toLowerCase() === k) || null; };
    const fail = (m) => { throw new Error(m); };
    // Wünsche im Testmodus: spieler = 'me' oder ein Schlüssel aus s.names; stimmen = Liste der Spieler-Schlüssel
    const OEFF = ['figur', 'attacke', 'idee'];
    const mockWunsch = (x) => ({ id: x.id, art: x.art, titel: x.titel, text: x.text, figur: x.figur, kategorie: x.kategorie, status: x.status, antwort: x.antwort,
      gelesen: x.gelesen, erstellt: x.erstellt, geaendert: x.geaendert, bild: x.bild || null, name: x.name, oeffentlich: OEFF.includes(x.art) && !x.versteckt,
      mein: x.spieler === 'me', stimmen: (x.stimmen || []).length, ich: (x.stimmen || []).includes('me') });
    const mockWuensche = () => { const ago = (h) => new Date(Date.now() - h * 36e5).toISOString(); return [
      { id: 6, spieler: 'leif', name: 'Leif', art: 'idee', titel: 'Turnier am Wochenende', text: 'Ein K.-o.-Turnier an einem Samstag, alle gleichzeitig online.', figur: null, kategorie: null, meta: {}, status: 'angeschaut', antwort: null, gelesen: true, erstellt: ago(20), geaendert: ago(5), stimmen: ['mo', 'jojo', 'tami'] },
      { id: 5, spieler: 'jojo', name: 'Jojo', art: 'figur', titel: 'Feuerwehr-Nörti', text: 'Mit Helm und kleinem Schlauch, der Wasser spritzt.', figur: null, kategorie: null, meta: {}, status: 'neu', antwort: null, gelesen: true, erstellt: ago(8), geaendert: null, stimmen: ['leif'] },
      { id: 4, spieler: 'mo', name: 'Mo', art: 'attacke', titel: 'Hundekuss', text: 'Der Doggylover leckt dem Gegner übers Gesicht – der ist eine Runde verwirrt.', figur: '003', kategorie: 'angriff', meta: {}, status: 'geplant', antwort: 'Kommt mit dem nächsten Balancing!', gelesen: true, erstellt: ago(70), geaendert: ago(30), stimmen: ['leif', 'jojo', 'tami', 'kalle', 'me'] },
      { id: 3, spieler: 'mo', name: 'Mo', art: 'fehler', titel: 'Würfel bleibt hängen', text: 'Im Liga-Duell drehte sich der Würfel nach dem Wechseln endlos.', figur: null, kategorie: null, meta: { seite: 'liga/', geraet: 'Android 14 · Chrome' }, status: 'neu', antwort: null, gelesen: true, erstellt: ago(3), geaendert: null, stimmen: [] },
      { id: 2, spieler: 'me', name: 'Feigenkönig', art: 'attacke', titel: 'Plattenwurf', text: 'DJ Feige wirft eine Schallplatte – trifft zweimal hintereinander, wenn der erste Wurf klappt.', figur: '005', kategorie: 'angriff', meta: {}, status: 'geplant', antwort: 'Coole Idee! Kommt mit dem nächsten Balancing.', gelesen: false, erstellt: ago(30), geaendert: ago(2), stimmen: ['mo', 'leif'] },
      { id: 1, spieler: 'me', name: 'Feigenkönig', art: 'figur', titel: 'Astronauten-Nörti', text: 'Mit Helm und kleiner Rakete am Rücken.', figur: null, kategorie: null, meta: {}, status: 'neu', antwort: null, gelesen: true, erstellt: ago(50), geaendert: null, stimmen: [] }
    ]; };
    const wl = (s) => (s.wuensche && s.wuensche.some((x) => 'spieler' in x) ? s.wuensche : (s.wuensche = mockWuensche()));
    const nameOf = (s, k) => (k === 'me' ? s.me && s.me.name : s.names[k]);
    const mockOffer = (s, o) => ({ id: o.id, status: o.status, message: o.message, created_at: o.created_at, decided_at: o.decided_at || null,
      eingehend: o.to === 'me', von: nameOf(s, o.from), an: nameOf(s, o.to),
      give: o.give.map((x) => view(s, s.figures[x])), want: o.want.map((x) => view(s, s.figures[x])),
      gueltig: o.give.every((x) => s.figures[x].owner === o.from) && o.want.every((x) => s.figures[x].owner === o.to) });
    const self = {
      async getFigure(serial) { await wait(); const s = load(); const f = s.figures[serial.toUpperCase()]; return f ? view(s, f) : null; },
      async me() { const s = load(); return s.me ? { ...s.me } : null; },
      async ensureUser() { const s = load(); if (!s.me) { s.me = { id: 'me', anonymous: true, email: null, name: null }; save(s); } },
      async setName(n) { const s = load(); if (!s.me) fail('Nicht angemeldet'); const v = n.trim();
        if (v.length < 2 || v.length > 16) fail('Name: 2–16 Zeichen, Buchstaben, Ziffern, Leerzeichen, . _ -');
        if (Object.values(s.names).some((x) => x.toLowerCase() === v.toLowerCase())) fail(`Der Name „${v}“ ist schon vergeben`);
        s.me.name = v; save(s); },
      async claim(serial) {
        await wait(); const s = load(); const f = s.figures[serial]; if (!s.me) fail('Nicht angemeldet'); if (!s.me.name) fail('Erst einen Spielernamen wählen');
        if (!f) fail('Figur nicht registriert');
        let extra = {};
        if (f.owner !== 'me') {
          const first = !Object.values(s.figures).some((x) => x.owner === 'me') && !s.log.some((l) => l.to === 'me') && !(s.starter || {}).me;
          s.log.push({ serial, from: f.owner, to: 'me', at: new Date().toISOString() }); f.owner = 'me'; f.owner_since = new Date().toISOString();
          if (first) { const lv = f.level; (s.starter ||= {}).me = serial; f.xp += 90; f.level = Math.max(f.level, lvOf(f.xp)); extra = { starter_neu: true, xp_gain: 90, level_before: lv }; }
        }
        save(s); return { ...view(s, f), ...extra };
      },
      async updateFigure(serial, nick, bio, images) {
        await wait(); const s = load(); const f = s.figures[serial];
        if (!f || f.owner !== 'me' || !s.me) fail('Nur der Besitzer darf die Figur bearbeiten');
        f.nickname = (nick || '').trim() || null; f.bio = (bio || '').trim() || null; if (images) f.images = images; f.updated_at = String(Date.now());
        save(s); return view(s, f);
      },
      async myCollection() {
        const s = load(); if (!s.me) fail('Nicht angemeldet');
        return Object.values(s.figures).filter((f) => f.owner === 'me')
          .map((f) => ({ ...view(s, f), serial: f.serial, traded_in: s.log.some((l) => l.serial === f.serial && l.from) }))
          .sort((a, b) => b.level - a.level || b.xp - a.xp);
      },
      async myTradedAway() { const s = load(); return s.log.filter((l) => l.from === 'me' && s.figures[l.serial].owner !== 'me')
        .map((l) => { const f = s.figures[l.serial]; return { type_id: f.type_id, nickname: f.nickname, level: f.level, new_owner: view(s, f).owner_name, at: l.at }; }); },
      // Tauschangebote in der Attrappe (eins von Mo wartet schon)
      async createOffer(to, give, want, msg) {
        await wait(); const s = load(); if (!s.me || !s.me.name) fail('Erst einen Spielernamen wählen');
        const o = ownerKey(s, to); if (!o) fail(`Einen Spieler „${to}“ gibt es nicht`); if (o === 'me') fail('Mit dir selbst kannst du nicht tauschen');
        if (!give.length && !want.length) fail('Wähle mindestens eine Figur');
        const ser = (pid, own) => { const f = Object.values(s.figures).find((x) => x.public_id === pid && x.owner === own); return f && f.serial; };
        const g = give.map((p) => ser(p, 'me')), w = want.map((p) => ser(p, o));
        if (g.some((x) => !x)) fail('Du kannst nur Figuren aus deiner Sammlung anbieten');
        if (w.some((x) => !x)) fail('Gewünschte Figuren gehören nicht (mehr) zu dieser Sammlung');
        const off = { id: Date.now(), from: 'me', to: o, give: g, want: w, message: (msg || '').trim() || null, status: 'offen', created_at: new Date().toISOString() };
        (s.offers ||= []).push(off); save(s); return mockOffer(s, off);
      },
      async myOffers() { await wait(); const s = load(); if (!s.me) return [];
        return (s.offers || []).filter((o) => o.from === 'me' || o.to === 'me').map((o) => mockOffer(s, o))
          .sort((a, b) => (b.status === 'offen') - (a.status === 'offen') || String(b.decided_at || b.created_at).localeCompare(String(a.decided_at || a.created_at))); },
      async offerCount() { const s = load(); return s.me ? (s.offers || []).filter((o) => o.to === 'me' && o.status === 'offen').length : 0; },
      async answerOffer(id, accept) {
        await wait(); const s = load(), o = (s.offers || []).find((x) => x.id === id && x.to === 'me'); if (!o) fail('Angebot nicht gefunden');
        if (o.status !== 'offen') fail('Das Angebot ist nicht mehr offen');
        o.decided_at = new Date().toISOString();
        if (!accept) { o.status = 'abgelehnt'; save(s); return mockOffer(s, o); }
        if (!mockOffer(s, o).gueltig) { o.status = 'ungueltig'; save(s); return { ...mockOffer(s, o), fehler: 'Geht nicht mehr: eine der Figuren hat inzwischen den Besitzer gewechselt' }; }
        const move = (serial, from, to) => { const f = s.figures[serial]; s.log.push({ serial, from, to, at: o.decided_at }); f.owner = to; f.owner_since = o.decided_at; };
        o.give.forEach((x) => move(x, o.from, o.to)); o.want.forEach((x) => move(x, o.to, o.from)); o.status = 'angenommen';
        const moved = [...o.give, ...o.want];
        for (const x of s.offers) if (x !== o && x.status === 'offen' && [...x.give, ...x.want].some((y) => moved.includes(y))) { x.status = 'ungueltig'; x.decided_at = o.decided_at; }
        save(s); return mockOffer(s, o);
      },
      async cancelOffer(id) { await wait(); const s = load(), o = (s.offers || []).find((x) => x.id === id && x.from === 'me' && x.status === 'offen');
        if (!o) fail('Angebot nicht gefunden oder nicht mehr offen'); o.status = 'zurueckgezogen'; o.decided_at = new Date().toISOString(); save(s); return mockOffer(s, o); },
      // Feedback & Wünsche: eigene Einträge, öffentliche Liste, Stimmen, Skizzen; die Spielleitung „antwortet“ im Testmodus über die Werkstatt
      async wunschSkizzeHochladen(blob) { const s = load(); if (!s.me) fail('Nicht angemeldet');
        const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
        const path = 'me/' + Math.random().toString(36).slice(2, 12) + (blob.type === 'image/jpeg' ? '.jpg' : '.webp'); (s.wbilder ||= {})[path] = url; save(s); return path; },
      async wunschBildUrl(path) { return (load().wbilder || {})[path] || ''; },
      async wunschBildLoeschen(path, pin) { if (pin !== '4711') fail('Falsche PIN'); const s = load(); delete (s.wbilder || {})[path]; save(s); },
      async wunschEinreichen(w) { await wait(); const s = load(); if (!s.me || !s.me.name) fail('Erst einen Spielernamen wählen');
        const titel = String(w.titel || '').trim().replace(/\s+/g, ' '), text = String(w.text || '').trim();
        if (titel.length < 3 || titel.length > 60) fail('Titel: 3–60 Zeichen'); if (text.length < 3 || text.length > 500) fail('Beschreibung: 3–500 Zeichen');
        const L = wl(s), heute = L.filter((x) => x.spieler === 'me' && Date.now() - new Date(x.erstellt) < 864e5).length;
        if (heute >= 5) fail('Du hast heute schon 5 Wünsche geschickt – morgen geht\'s weiter');
        if (w.bild && !(s.wbilder || {})[w.bild]) fail('Bild nicht gefunden – bitte nochmal hochladen');
        const x = { id: Math.max(0, ...L.map((y) => y.id)) + 1, spieler: 'me', name: s.me.name, art: w.art, titel, text, figur: ['attacke', 'fehler', 'feedback'].includes(w.art) ? w.figur || null : null,
          kategorie: w.art === 'attacke' ? w.kategorie || null : null, meta: w.meta || {}, status: 'neu', antwort: null, gelesen: true, erstellt: new Date().toISOString(), geaendert: null, bild: w.bild || null, stimmen: [] };
        L.unshift(x); save(s); return mockWunsch(x); },
      async meineWuensche() { await wait(); const s = load(); const r = wl(s).filter((x) => x.spieler === 'me').map(mockWunsch); save(s); return r; },
      async wuenscheListe(sort) { await wait(); const s = load(); const r = wl(s).filter((x) => OEFF.includes(x.art) && !x.versteckt).map(mockWunsch); save(s);
        return r.sort((a, b) => (sort === 'neu' ? 0 : b.stimmen - a.stimmen) || b.erstellt.localeCompare(a.erstellt)).map(({ gelesen, ...x }) => x); },
      async wunschStimme(id, an) { const s = load(), x = wl(s).find((y) => y.id === id && OEFF.includes(y.art) && !y.versteckt) || fail('Wunsch nicht gefunden');
        if (x.spieler === 'me') fail('Für deinen eigenen Wunsch kannst du nicht stimmen');
        x.stimmen = (x.stimmen || []).filter((k) => k !== 'me'); if (an) x.stimmen.push('me'); save(s); return { stimmen: x.stimmen.length, ich: !!an }; },
      async wuenscheGesehen() { const s = load(); let n = 0; wl(s).forEach((x) => { if (x.spieler === 'me' && !x.gelesen) { x.gelesen = true; n++; } }); save(s); return n; },
      async wunschZurueckziehen(id) { await wait(); const s = load(), L = wl(s), i = L.findIndex((x) => x.id === id && x.spieler === 'me' && x.status === 'neu');
        if (i < 0) fail('Nicht gefunden – oder die Spielleitung hat ihn schon angeschaut'); L.splice(i, 1); save(s); return true; },
      async myProfile() { const s = load(); if (!s.me) return null; const st = (s.starter || {}).me;
        return { name: s.me.name, starter: st ? s.figures[st].public_id : null, starter_waehlen: !st && Object.values(s.figures).some((x) => x.owner === 'me') }; },
      async chooseStarter(pid) {
        await wait(); const s = load(); if ((s.starter || {}).me) fail('Du hast schon einen Starter');
        const f = Object.values(s.figures).find((x) => x.public_id === pid && x.owner === 'me'); if (!f) fail('Nur eine Figur aus deiner Sammlung');
        const lv = f.level; (s.starter ||= {}).me = f.serial; f.xp += 90; f.level = Math.max(f.level, lvOf(f.xp)); save(s);
        return { ...view(s, f), starter_neu: true, xp_gain: 90, level_before: lv };
      },
      async findPlayers(q) { const s = load(), k = (q || '').trim().toLowerCase();
        const all = [...(s.me && s.me.name ? [['me', s.me.name]] : []), ...Object.entries(s.names)];
        return all.filter(([, n]) => n.toLowerCase().startsWith(k)).map(([o, name]) => ({ name, figuren: Object.values(s.figures).filter((f) => f.owner === o).length })); },
      async playerCollection(name) { await wait(); const s = load(), o = ownerKey(s, name); if (!o) return null;
        return { name: o === 'me' ? s.me.name : s.names[o], figuren: Object.values(s.figures).filter((f) => f.owner === o).map((f) => view(s, f)).sort((a, b) => b.level - a.level) }; },
      async loginName(name, pin) { await wait(); const s = load(), o = ownerKey(s, name); if (!o || String(pin).length < 6) fail('Name oder PIN stimmt nicht');
        if (o !== 'me') fail('Im Testmodus geht nur der eigene Name'); },
      async setPin(pin) { await wait(); if (String(pin).length < 6) fail('PIN: mindestens 6 Zeichen'); },
      async resetPin() { await wait(); },
      async onRecovery() {},
      async reportMatch2(m) {
        await wait(); const s = load(); s.matches ||= {}; s.met ||= [];
        if (s.matches[m.id]) return { again: true, figures: s.matches[m.id] };
        const res = (e) => { const f = e.s ? s.figures[e.s.toUpperCase()] : Object.values(s.figures).find((x) => x.public_id === e.p); if (!f) fail('Figur nicht registriert'); return { f, live: !!e.s }; };
        const T = { A: m.a.map(res), B: m.b.map(res) }, out = [];
        for (const side of ['A', 'B']) for (const { f, live } of T[side]) {
          const opp = T[side === 'A' ? 'B' : 'A'];
          const bonus = live && opp.some((o) => o.live && o.f.owner && f.owner && o.f.owner !== f.owner && !s.met.includes(f.serial + o.f.serial)) ? 20 : 0;
          const starter = !!(f.owner && (s.starter || {})[f.owner] === f.serial), faktor = (live ? 1 : 0.5) * (starter ? 2 : 1);
          const base = m.winner == null ? 20 : m.winner === side ? 30 : 10, gain = Math.round((base + bonus) * faktor), before = f.level;
          f.xp += gain; f.level = Math.max(f.level, lvOf(f.xp));
          if (m.winner === side) f.wins++; else if (m.winner) f.losses++;
          if (live) opp.filter((o) => o.live).forEach((o) => s.met.push(f.serial + o.f.serial));
          out.push({ public_id: f.public_id, side, rated: true, xp_gain: gain, base, bonus, live, starter, faktor, level_before: before, level: f.level, xp: f.xp });
        }
        const sp = m.spieler || {}; (s.duelle ||= []).push({ A: (sp.A || '').toLowerCase(), B: (sp.B || '').toLowerCase(), w: m.winner });
        let bilanz = null;
        if (sp.A && sp.B && sp.A.toLowerCase() !== sp.B.toLowerCase()) {
          const a = sp.A.toLowerCase(), b = sp.B.toLowerCase(), ds = s.duelle.filter((d) => (d.A === a && d.B === b) || (d.A === b && d.B === a));
          bilanz = { A: ds.filter((d) => (d.A === a && d.w === 'A') || (d.B === a && d.w === 'B')).length, B: ds.filter((d) => (d.A === b && d.w === 'A') || (d.B === b && d.w === 'B')).length, u: ds.filter((d) => !d.w).length };
        }
        s.matches[m.id] = out; (s.kaempfe ||= []).push({ at: new Date().toISOString(), winner: m.winner, A: T.A.filter((x) => x.live).map((x) => x.f.serial), B: T.B.filter((x) => x.live).map((x) => x.f.serial) });
        save(s); return { again: false, figures: out, bilanz };
      },
      async upload(pid, file, blob) {
        const s = load();
        s.blobs[pid + '/' + file] = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
        save(s);
      },
      async removeImage(pid, file) { const s = load(); delete s.blobs[pid + '/' + file]; save(s); },
      async imageUrl(pid, file) { return load().blobs[pid + '/' + file] || ''; },
      async linkEmail(email) { await wait(); const s = load(); s.me.pendingEmail = email; save(s); },
      async signInEmail() { await wait(); },
      async signOut() { const s = load(); s.me = null; save(s); },
      async getGameData(v) { const g = load().game || []; return (v ? g.find((x) => x.version === v) : g[g.length - 1]) || null; },
      async gameDataVersions() { return (load().game || []).map(({ version, note, created_at }) => ({ version, note, created_at })).reverse(); },
      async saveGameData(data, pin, base, note) {
        await wait(); if (!pin) fail('Falsche PIN');
        const s = load(); s.game ||= []; const cur = s.game.length ? s.game[s.game.length - 1].version : 0;
        if (base != null && base !== cur) fail(`Inzwischen gespeichert (Version ${cur}). Bitte neu laden.`);
        s.game.push({ version: cur + 1, data, note: note || null, created_at: new Date().toISOString() }); save(s); return { version: cur + 1 };
      },
      async chooseReward(serial, level, option) {
        await wait(); const s = load(); const f = s.figures[serial.toUpperCase()]; if (!f) fail('Figur nicht registriert');
        if (level < 2 || level > f.level) fail(`Level ${level} ist noch nicht erreicht`);
        f.wahlen ||= {}; if (f.wahlen[level] != null) fail(`Für Level ${level} wurde schon gewählt`);
        f.wahlen[level] = option; save(s); return view(s, f);
      },
      async reportMatch(m) {
        await wait(); const s = load(); s.matches ||= {}; s.met ||= [];
        if (s.matches[m.id]) return { again: true, figures: s.matches[m.id] };
        const out = [];
        for (const side of ['A', 'B']) for (const serial of m[side.toLowerCase()]) {
          const f = s.figures[serial]; if (!f) fail('Figur nicht registriert');
          const opp = m[side === 'A' ? 'b' : 'a'];
          const bonus = opp.some((o) => s.figures[o].owner && f.owner && s.figures[o].owner !== f.owner && !s.met.includes(serial + o)) ? 20 : 0;
          const gain = (m.winner == null ? 20 : m.winner === side ? 30 : 10) + bonus, before = f.level;
          f.xp += gain; f.level = Math.min(20, 1 + Math.floor(Math.sqrt(f.xp / 40)));
          if (m.winner === side) f.wins++; else if (m.winner) f.losses++;
          opp.forEach((o) => s.met.push(serial + o));
          out.push({ public_id: f.public_id, side, rated: true, xp_gain: gain, bonus, level_before: before, level: f.level, xp: f.xp });
        }
        s.matches[m.id] = out; (s.kaempfe ||= []).push({ at: new Date().toISOString(), winner: m.winner, A: m.a, B: m.b }); save(s); return { again: false, figures: out };
      },
      async leaderboard() { const s = load(); return Object.values(s.figures).map((f) => view(s, f)).sort((a, b) => b.level - a.level || b.xp - a.xp || b.wins - a.wins); },
      async getFigureById(pid) { await wait(); const s = load(); const f = Object.values(s.figures).find((x) => x.public_id === pid); return f ? view(s, f) : null; },
      async friendBook(pid) {
        await wait(); const s = load(); const me = Object.values(s.figures).find((x) => x.public_id === pid); if (!me) return null;
        const agg = {};
        for (const k of s.kaempfe || []) {
          const side = k.A.includes(me.serial) ? 'A' : k.B.includes(me.serial) ? 'B' : null; if (!side) continue;
          for (const o of [...k.A, ...k.B]) {
            if (o === me.serial) continue;
            const g = !k[side].includes(o), a = (agg[o] ||= { erstes: k.at, zuletzt: k.at, als_gegner: 0, als_team: 0, siege: 0, niederlagen: 0, unentschieden: 0 });
            a.erstes = a.erstes < k.at ? a.erstes : k.at; a.zuletzt = a.zuletzt > k.at ? a.zuletzt : k.at;
            if (g) { a.als_gegner++; if (k.winner == null) a.unentschieden++; else if (k.winner === side) a.siege++; else a.niederlagen++; } else a.als_team++;
          }
        }
        const freunde = Object.entries(agg).map(([serial, a]) => { const f = s.figures[serial], v = view(s, f);
          return { public_id: f.public_id, type_id: f.type_id, nickname: f.nickname, images: f.images, updated_at: v.updated_at, level: f.level, owner_name: v.owner_name,
            gleicher_besitzer: !!(me.owner && f.owner === me.owner), ...a }; }).sort((x, y) => y.zuletzt.localeCompare(x.zuletzt));
        return { freunde, typen: [...new Set(freunde.map((f) => f.type_id))] };
      },
      // Ohne eigenen Upload im Testmodus: vier mitgelieferte Beispielbilder (mock/NNN.png, Zuordnung zu Typen nur zum Testen)
      async typeImages() {
        const s = load(), own = Object.entries(s.typImg || {}).map(([type_id, x]) => ({ type_id, file: x.file, transparent: x.transparent, updated_at: x.at }));
        const demo = ['001', '002', '003', '005'].filter((t) => !(s.typImg || {})[t]).map((t) => ({ type_id: t, file: `${t}.png`, transparent: true, updated_at: 'demo', demo: true }));
        return [...own, ...demo];
      },
      async typeImageUrl(file, v) { const s = load(); const x = Object.values(s.typImg || {}).find((y) => y.file === file); return x ? x.url : v === 'demo' ? ROOT + 'mock/' + file : ''; },
      async uploadTypeImage(typeId, blob, transparent, pin) {
        await wait(); if (!pin) fail('Falsche PIN');
        const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
        const s = load(); (s.typImg ||= {})[typeId] = { file: `${typeId}.${blob.type === 'image/png' ? 'png' : 'webp'}`, transparent: !!transparent, url, at: new Date().toISOString() }; save(s);
        return this.typeImages();
      },
      // Spieler verwalten: eigene kleine Spielerliste (der Fall „Tom“: Doppelkonto, E-Mail unbestätigt, gesperrt)
      async admin(fn, pin, a) {
        await wait(); if (pin !== '4711') fail('Falsche PIN');
        const s = load(), ago = (min) => new Date(Date.now() - min * 60000).toISOString();
        s.adm ||= { spieler: [
          { name: 'Feigenkönig', seit: ago(9000), email: 'feige@example.de', email_bestaetigt: true, email_wartet: null, anonym: false, pin: true, zuletzt_angemeldet: ago(60), admin: true, fehlversuche: 0, versuche: [{ ok: true, at: ago(60) }], angebote_offen: 1,
            figuren: [{ type_id: '005', nickname: 'DJ Feige', level: 4, xp: 160, wahlen: {3:1}, wins: 9, losses: 4, public_id: 'p-a', starter: true }, { type_id: '003', nickname: 'Schnecki', level: 6, xp: 310, wins: 12, losses: 3, public_id: 'p-d', starter: false }] },
          { name: 'Nörti Tom', seit: ago(5000), email: null, email_bestaetigt: false, email_wartet: 'tom@example.de', anonym: true, pin: false, zuletzt_angemeldet: ago(3000), admin: false, fehlversuche: 5,
            versuche: [1, 2, 3, 4, 5].map((i) => ({ ok: false, at: ago(i) })), angebote_offen: 0,
            figuren: [{ type_id: '001', nickname: 'Tommi', level: 3, xp: 120, wins: 2, losses: 1, public_id: 'p-t1', starter: true }, { type_id: '002', nickname: null, level: 1, xp: 10, wins: 0, losses: 1, public_id: 'p-t2', starter: false }] },
          { name: 'Tom', seit: ago(200), email: 'tom@example.de', email_bestaetigt: true, email_wartet: null, anonym: false, pin: true, zuletzt_angemeldet: ago(180), admin: false, fehlversuche: 0, versuche: [{ ok: true, at: ago(180) }], angebote_offen: 0, figuren: [] },
          { name: 'Kalle', seit: ago(7000), email: null, email_bestaetigt: false, email_wartet: null, anonym: true, pin: false, zuletzt_angemeldet: ago(4000), admin: false, fehlversuche: 5, versuche: [1, 2, 3, 4, 5].map((i) => ({ ok: false, at: ago(i * 2) })), angebote_offen: 0, figuren: [] },
          { name: 'Mo', seit: ago(8000), email: null, email_bestaetigt: false, email_wartet: null, anonym: true, pin: false, zuletzt_angemeldet: ago(900), admin: false, fehlversuche: 0, versuche: [], angebote_offen: 1,
            figuren: [{ type_id: '002', nickname: 'Kicki', level: 3, xp: 170, wins: 5, losses: 2, public_id: 'p-b', starter: true }] }
        ], unbekannt: [{ name: 'nörte tom', anzahl: 3, zuletzt: ago(7) }, { name: 'north tom', anzahl: 1, zuletzt: ago(12) }], sperre_min: 15, max_fehler: 5 };
        const L = s.adm.spieler, key = (n) => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase();
        const find = (n) => L.find((x) => key(x.name) === key(n)) || fail(`Spieler „${n}“ nicht gefunden`);
        let r;
        if (fn === 'players') r = s.adm;
        else if (fn === 'figure') {
          const f = find(a.p_name).figuren.find(v => v.public_id === a.p_id);
          if (!f) fail('Figur nicht gefunden');
          const revision = String(f.revision || 0);
          if (!a.p_action || a.p_action === 'read') r = { ...f, revision, curve: XP_KURVE, wahlen: f.wahlen || {} };
          else {
            if (f.busy || revision !== a.p_revision) fail('Figur gesperrt oder inzwischen geändert');
            if (a.p_action === 'edit') {
              f.nickname = a.p_nickname || null; f.bio = a.p_bio || null;
              f.xp = a.p_xp; f.level = lvOf(f.xp);
              f.wahlen = Object.fromEntries(Object.entries(f.wahlen || {}).filter(([l]) => +l <= f.level));
            } else if (a.p_action === 'progress' || a.p_action === 'choices') {
              f.wahlen = {};
              if (a.p_action === 'progress') { f.xp = 0; f.level = 1; }
            } else fail('Unbekannte Aktion');
            f.revision = Number(revision) + 1;
            r = { ok: true, level: f.level, xp: f.xp };
          }
        }
        else if (fn === 'unlock') { const p = find(a.p_name), n = p.fehlversuche; p.fehlversuche = 0; p.versuche = p.versuche.filter((v) => v.ok); r = { geloescht: n }; }
        else if (fn === 'set_pin') { const p = find(a.p_name); if (String(a.p_new_pin).length < 6) fail('Neue PIN: 6–64 Zeichen');
          if (!p.email_bestaetigt) fail('Das Konto hat keine bestätigte E-Mail – ohne die klappt Name + PIN nicht. Erst die E-Mail bestätigen lassen.'); p.pin = true; p._pin = String(a.p_new_pin); p.fehlversuche = 0; r = { ok: true }; }
        else if (fn === 'check_pin') { const p = find(a.p_name); r = { passt: !!p.pin && String(a.p_test_pin) === (p._pin || '123456'), pin: p.pin, email_bestaetigt: p.email_bestaetigt, anonym: p.anonym, gesperrt: p.fehlversuche >= 5, pin_geaendert: ago(5) }; }
        else if (fn === 'rename') { const p = find(a.p_name), v = String(a.p_new).trim().replace(/\s+/g, ' ');
          if (v.length < 2 || v.length > 16) fail('Name: 2–16 Zeichen, Buchstaben, Ziffern, Leerzeichen, . _ -');
          if (L.some((x) => x !== p && key(x.name) === key(v))) fail(`Der Name „${v}“ ist schon vergeben`); p.name = v; r = { name: v }; }
        else if (fn === 'move_figures') { const f = find(a.p_from), t = find(a.p_to); if (f === t) fail('Das ist derselbe Spieler'); if (!f.figuren.length) fail(`„${f.name}“ hat keine Figuren`);
          const hat = t.figuren.some((x) => x.starter); r = { figuren: f.figuren.length }; t.figuren.push(...f.figuren.map((x) => ({ ...x, starter: x.starter && !hat }))); f.figuren = []; }
        else if (fn === 'wuensche') { const W = wl(s); r = { wuensche: W.map((x) => ({ ...mockWunsch(x), meta: x.meta, konto: true, versteckt: !!x.versteckt }))
          .sort((a, b) => (b.status === 'neu') - (a.status === 'neu') || b.erstellt.localeCompare(a.erstellt)), offen: W.filter((x) => x.status === 'neu').length }; }
        else if (fn === 'wunsch_setzen') { const x = wl(s).find((y) => y.id === a.p_id) || fail('Wunsch nicht gefunden'), an = String(a.p_antwort || '').trim() || null;
          if (!['neu', 'angeschaut', 'geplant', 'umgesetzt', 'abgelehnt', 'doppelt'].includes(a.p_status)) fail('Unbekannter Status');
          x.gelesen = x.gelesen && x.status === a.p_status && x.antwort === an; Object.assign(x, { status: a.p_status, antwort: an, geaendert: new Date().toISOString() }); r = mockWunsch(x); }
        else if (fn === 'wunsch_verstecken') { const x = wl(s).find((y) => y.id === a.p_id) || fail('Wunsch nicht gefunden'); x.versteckt = !!a.p_versteckt; r = { ok: true, versteckt: x.versteckt }; }
        else if (fn === 'wunsch_loeschen') { const L = wl(s), i = L.findIndex((y) => y.id === a.p_id); if (i < 0) fail('Wunsch nicht gefunden'); L.splice(i, 1); r = { ok: true }; }
        else if (fn === 'delete_player') { const p = find(a.p_name); L.splice(L.indexOf(p), 1); r = { figuren: p.figuren.length }; }
        else fail('Unbekannte Funktion');
        save(s); return JSON.parse(JSON.stringify(r));
      },
      async removeTypeImage(typeId, pin) { if (!pin) fail('Falsche PIN'); const s = load(); delete (s.typImg || {})[typeId]; save(s); return this.typeImages(); }
    };
    return Object.assign(self, mockLiga(load, save, wait, fail, () => self));
  }

  const api = MOCK ? mockApi() : realApi();

  // Spieldaten (Regeln, Typen, Attacken): aktuelle Version aus der Datenbank, sonst die Startwerte aus spieldaten.json
  let gameP = null;
  // Ältere Versionen (format 1, Kampfsystem v1) passen nicht mehr zur Engine → dann gelten die Startwerte, bis im Editor neu gespeichert wird.
  const gameData = () => (gameP ||= api.getGameData().catch(() => null)
    .then((g) => (g && g.data && g.data.format >= 2 ? g
      : json('spieldaten.json').then((data) => ({ version: g ? g.version : 0, data, note: 'Startwerte', created_at: null, stale: !!g }))))
    .then((g) => {
      if (window.NoertiKampf && !g.data.regeln.dreieck) g = { ...g, data: NoertiKampf.dreieck(g.data), migriert: true };
      const k = g && g.data && g.data.regeln && g.data.regeln.xp_kurve; if (Array.isArray(k) && k.length === 19) XP_KURVE = k.map(Number); return g; }));
  // Spieldaten einer bestimmten Version (Online-Duell: beide Handys rechnen mit derselben Version); 0/alt → Startwerte
  const gameDataVersion = (v) => (!v ? gameData() : api.getGameData(v)
    .then(g => {
      if (!g || !g.data || g.data.format < 2 || Number(g.version) !== Number(v)) throw new Error('Die Regelversion des Duells ist nicht verfügbar. Bitte erneut laden.');
      return g;
    }));
  if (MOCK) document.addEventListener('DOMContentLoaded', () => {
    const b = document.createElement('div'); b.className = 'mockbar';
    b.innerHTML = 'Testmodus mit Beispieldaten – nichts wird gespeichert. <a href="?mock=0">Beenden</a>';
    document.body.prepend(b);
  });

  // Standardbilder pro Typ (Nachtrag 007): { type_id: { url, transparent } } – fehlt der Nachtrag, einfach leer
  let stdP = null;
  const stdImages = (fresh) => ((fresh || !stdP) ? (stdP = api.typeImages().catch(() => [])
    .then(async (list) => { const m = {}; for (const x of list || []) m[x.type_id] = { url: await api.typeImageUrl(x.file, x.updated_at), transparent: !!x.transparent, file: x.file }; return m; })) : stdP);
  // Hauptbild einer Figur: eigenes Foto (das erste), sonst das Standardbild des Typs
  async function figImage(f) {
    if (f.images && f.images.length) {
      const url = await api.imageUrl(f.public_id, f.images.slice().sort()[0], f.updated_at);
      if (url) return { url, own: true, transparent: false };
    }
    const s = (await stdImages())[f.type_id];
    return s ? { url: s.url, own: false, transparent: s.transparent } : { url: '', own: false, transparent: false };
  }

  // Arena-Aufstellung: liegt nur in diesem Browser, verfällt nach 30 min ohne Änderung.
  // Die Seriennummer bleibt hier lokal (sie wird später zum Melden des Ergebnisses gebraucht), angezeigt wird sie nie.
  const LOBBY = 'noerti-arena-lobby', LOBBY_TTL = 30 * 60 * 1000;
  const lobby = {
    load() {
      let l = null; try { l = JSON.parse(localStorage.getItem(LOBBY)); } catch {}
      if (!l || Date.now() - l.at > LOBBY_TTL) l = { at: Date.now(), size: 1, want: null, names: { A: '', B: '' }, A: [], B: [], lp: null, noerten: null };
      l.spieler ||= { A: null, B: null };     // wer auf welcher Seite kämpft (Spielername) – steuert, welche Sammlung zur Auswahl steht
      return l;
    },
    save(l) { l.at = Date.now(); try { localStorage.setItem(LOBBY, JSON.stringify(l)); } catch {} },
    clear() { try { localStorage.removeItem(LOBBY); } catch {} },
    // Figur in die Aufstellung: gewünschtes Team, sonst das Team ihres Besitzers, sonst das erste mit freiem Platz.
    // Gescannt (live) und die Seite hat noch keinen Spieler → der Besitzer wird Spieler dieser Seite. Gibt das Team zurück oder null (voll).
    add(entry) {
      const l = lobby.load(), key = (e) => e.public_id || e.serial;
      for (const side of ['A', 'B']) {
        const old = l[side].find((e) => key(e) === key(entry));
        if (old) { if (entry.live) { Object.assign(old, entry); lobby.save(l); } return side; }   // nochmal gescannt → jetzt live
      }
      const own = ['A', 'B'].find((x) => entry.owner_name && (l.spieler[x] || '').toLowerCase() === entry.owner_name.toLowerCase());
      const order = l.want ? [l.want, l.want === 'A' ? 'B' : 'A'] : own ? [own, own === 'A' ? 'B' : 'A'] : ['A', 'B'];
      const side = order.find((x) => l[x].length < l.size);
      if (!side) return null;
      if (entry.live && entry.owner_name && !l.spieler[side] && !['A', 'B'].some((x) => (l.spieler[x] || '').toLowerCase() === entry.owner_name.toLowerCase())) l.spieler[side] = entry.owner_name;
      l[side].push(entry); l.want = null; lobby.save(l); return side;
    }
  };
  const LIVE_TTL = 2 * 3600 * 1000;      // so lange gilt ein Scan als „live“ (doppelte XP, Freundebuch)
  const isLive = (e) => !!(e && e.live && e.serial && Date.now() - (e.liveAt || 0) < LIVE_TTL);

  // ---------- E-Mails: Hinweis auf den Spam-Ordner ----------
  // Die Mails kommen von „NörtiGang“ über eine Gmail-Adresse (ohne eigene Domain) und landen oft im Spam.
  const SPAM_TEXT = 'Keine Mail da? Schau im <b>Spam-</b> bzw. <b>Werbung-Ordner</b> nach – die Mails von <b>NörtiGang</b> landen oft dort.';
  const spamHinweis = (extra) => `<p class="spam-note" role="note"><span aria-hidden="true">📬</span><span>${SPAM_TEXT}${extra ? ' ' + extra : ''}</span></p>`;
  // Nach dem Abschicken: Fenster statt kurzer Meldung, damit niemand den Hinweis übersieht
  function mailGesendet(email, was) {
    sheet(`<h2>Mail ist unterwegs 📬</h2>
      <p>${esc(was)}${email ? ` an <b>${esc(email)}</b>` : ''}. Tippe in der Mail auf den Link.</p>
      <div class="spam-big"><b>Wichtig: Spam-Ordner prüfen!</b><span>Die Mail von <b>NörtiGang</b> landet oft im <b>Spam</b> oder unter <b>Werbung</b>. Markiere sie dort als „Kein Spam“, dann kommen die nächsten richtig an. Es kann auch 1–2 Minuten dauern.</span></div>
      <button class="btn-main" id="mailok">ALLES KLAR</button>`, (el) => { el.querySelector('#mailok').onclick = closeSheet; });
  }

  // ---------- Kopfzeile: gelbes Logo mit Menü ----------
  const MENU = [
    { href: 'arena/', icon: '⚔️', text: 'Arena', sub: 'Kampf starten' },
    { href: 'kaempfe/', icon: '🌐', text: 'Kämpfe', sub: 'Freunde online herausfordern' },
    { href: 'liga/', icon: '🏟️', text: 'Liga', sub: 'Online-Saison & Tabelle' },
    { href: 'sammlung/', icon: '🗂️', text: 'Meine Sammlung', sub: 'Deine Figuren' },
    { href: 'tausch/', icon: '🤝', text: 'Tauschen', sub: 'Angebote machen & annehmen', badge: true },
    { href: 'bestenliste/', icon: '🏆', text: 'Bestenliste', sub: 'Die stärksten Figuren' },
    { href: 'wuensche/', icon: '💡', text: 'Wünsche & Feedback', sub: 'Figuren, Attacken, Ideen, Fehler' },
    { href: 'anleitung/', icon: '❓', text: "So geht's", sub: 'Spielanleitung' }
  ];
  function menuBauen() {
    const head = document.querySelector('header.top'), logo = head && head.querySelector('a.logo');
    if (!logo || !head.querySelector('.navr')) return;     // Werkstatt (Admin) behält ihre eigene Kopfzeile
    const here = location.href.replace(/[?#].*$/, ''), titel = logo.textContent.trim() || 'NÖRTI ARENA';   // Liga-Seite: „NÖRTI LIGA“
    const wrap = document.createElement('div'); wrap.className = 'menu-wrap';
    wrap.innerHTML = `<button class="logo-btn" type="button" aria-expanded="false" aria-controls="hauptmenu" aria-label="Menü öffnen">
        <span class="burger" aria-hidden="true"><i></i><i></i><i></i></span><span class="logo-txt">${esc(titel)}</span><span class="mbadge" hidden></span></button>
      <nav class="menu" id="hauptmenu" hidden aria-label="Hauptmenü">${MENU.map((m) => {
        const url = ROOT + m.href, cur = here === url || here === url + 'index.html';
        return `<a href="${url}"${cur ? ' aria-current="page"' : ''}><span class="mi" aria-hidden="true">${m.icon}</span><span><b>${m.text}</b><small>${m.sub}</small></span>${m.badge ? '<span class="mbadge" hidden></span>' : ''}</a>`;
      }).join('')}</nav>`;
    logo.replaceWith(wrap);
    const btn = wrap.querySelector('.logo-btn'), nav = wrap.querySelector('.menu');
    const setOpen = (o) => { nav.hidden = !o; btn.setAttribute('aria-expanded', String(o)); btn.setAttribute('aria-label', o ? 'Menü schließen' : 'Menü öffnen'); };
    btn.onclick = (e) => { e.stopPropagation(); setOpen(nav.hidden); if (!nav.hidden) nav.querySelector('a').focus(); };
    document.addEventListener('click', (e) => { if (!nav.hidden && !wrap.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !nav.hidden) { setOpen(false); btn.focus(); } });
    // Neue Tauschangebote als Zahl am Menü
    Promise.resolve().then(() => api.offerCount()).then((n) => {
      if (!n) return;
      wrap.querySelectorAll('.mbadge').forEach((b) => { b.hidden = false; b.textContent = n > 9 ? '9+' : String(n); });
      btn.setAttribute('aria-label', `Menü öffnen (${n} neue Tauschangebote)`);
    }).catch(() => {});
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', menuBauen); else menuBauen();

  window.Noerti = { ROOT, MOCK, api, config, types, esc, klasseChip, levelInfo, xpFuer, fmtDate, toast, sheet, closeSheet, errMsg, shrinkImage, gameData, gameDataVersion, ringPlan, lobby, isLive, LIVE_TTL, stdImages, figImage, spamHinweis, mailGesendet };
})();
