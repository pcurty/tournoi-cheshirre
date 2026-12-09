'use strict';
(() => {
  // version du site (ajoutée par le déploiement : app.js?v=xxxx) : sert à recharger les pages ouvertes après une mise à jour
  const APP_V = (() => { try { return new URL(document.currentScript.src).searchParams.get("v"); } catch { return null; } })();
  function checkVersion(s) {
    if (!APP_V || !s || !s.appv || s.appv === APP_V) return false;
    try { if (sessionStorage.getItem("cheshirre_reload") === s.appv) return false; sessionStorage.setItem("cheshirre_reload", s.appv); } catch { return false; }
    location.reload(); return true;
  }
  // ---------- outils ----------
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const uid = () => Math.random().toString(36).slice(2, 10);
  const params = new URLSearchParams(location.search);
  if (params.has("obs")) document.body.classList.add("obs");
  let toastT;
  const toast = (msg) => { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2200); };

  const EMPTY = () => ({ titre: "Tournoi Brawlhalla", date: "", statut: "inscriptions", joueurs: [], equipes: [], rounds: [], live: null, mode: "1v1", bo: 3 });

  // ---------- rangs Brawlhalla (ranked 1v1) ----------
  const RANKS = [[2400, "Valhallan", "valh"], [2000, "Diamant", "diamond"], [1680, "Platine", "plat"], [1390, "Or", "gold"], [1130, "Argent", "silver"], [910, "Bronze", "bronze"], [0, "Étain", "tin"]];
  const rankOf = (elo) => { if (elo === null || elo === undefined || elo === "") return null; const v = +elo; return isNaN(v) ? null : RANKS.find((r) => v >= r[0]); };
  const rankBadge = (elo) => { const r = rankOf(elo); if (!r) return null; const b = el("span", "rank r-" + r[2], r[1]); b.title = `${r[1]} · ${elo} élo`; return b; };
  const DISCORD_RE = /^[a-z0-9_.]{2,32}$/;
  const teamSize = () => ({ "2v2": 2, "3v3": 3 }[state.mode] || 1);
  const isTeam = () => teamSize() > 1;
  // une équipe = des joueurs inscrits individuellement, regroupés par les admins
  function teamInfo(t) {
    const ms = t.membres.map((id) => state.joueurs.find((j) => j.id === id)).filter(Boolean);
    const elos = ms.map((j) => parseInt(j.elo, 10)).filter((v) => !isNaN(v));
    return { id: t.id, nom: ms.map((j) => j.nom).join(" & ") || "Équipe", elo: elos.length ? Math.round(elos.reduce((a, b) => a + b, 0) / elos.length) : null, membres: ms, complete: ms.length === teamSize() };
  }
  // ce qui s'affronte dans le bracket : les joueurs en 1v1, les équipes complètes en 2v2/3v3
  const entrants = () => (isTeam() ? (state.equipes || []).map(teamInfo).filter((t) => t.complete) : state.joueurs);
  const entrantOf = (id) => entrants().find((e) => e.id === id);
  const cleanDiscord = (v) => (v || "").trim().replace(/^@/, "").toLowerCase();
  let state = EMPTY();
  let isAdmin = false;
  let placementMode = false;   // affiche les menus de placement au 1er tour (admin)

  // ---------- stockage : Supabase (en ligne) ou navigateur (démo) ----------
  const CFG = window.TOURNOI_CONFIG || {};
  const DEMO = !CFG.SUPABASE_URL || !CFG.SUPABASE_ANON_KEY || !window.supabase;
  const sb = DEMO ? null : window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
  const toEmail = (id) => { id = id.trim().toLowerCase(); return id.includes("@") ? id : `${id}@${CFG.DOMAINE_ADMIN || "tournoi-cheshirre.com"}`; };
  const store = {
    async load() {
      if (DEMO) { try { return JSON.parse(localStorage.getItem("cheshirre_tournoi")) || null; } catch { return null; } }
      const { data, error } = await sb.from("tournoi").select("data").eq("id", 1).single();
      if (error) { console.error(error); return null; }
      return data && data.data && data.data.joueurs ? data.data : null;
    },
    async save(s) {
      if (DEMO) { try { localStorage.setItem("cheshirre_tournoi", JSON.stringify(s)); } catch {} return true; }
      const { data, error } = await sb.from("tournoi").update({ data: s, updated_at: new Date().toISOString() }).eq("id", 1).select("id");
      if (error || !data || !data.length) { console.error(error); toast("Enregistrement refusé : reconnecte-toi en admin"); return false; }
      return true;
    },
    // --- inscriptions publiques ---
    async listInscriptions() {
      if (DEMO) { try { return JSON.parse(localStorage.getItem("cheshirre_inscriptions")) || []; } catch { return []; } }
      const { data, error } = await sb.from("inscriptions").select("id,pseudo,elo,membres,statut,created_at").order("created_at");
      if (error) { console.error(error); return []; }
      return data;
    },
    async addInscription(pseudo, elo, discord, membres) {
      if (DEMO) {
        const l = await store.listInscriptions();
        if (l.some((x) => x.pseudo.toLowerCase() === pseudo.toLowerCase() && x.statut !== "refuse")) return "doublon";
        l.push({ id: uid(), pseudo, elo, discord, membres, statut: "en_attente", created_at: new Date().toISOString() });
        localStorage.setItem("cheshirre_inscriptions", JSON.stringify(l)); return "ok";
      }
      const { error } = await sb.rpc("inscrire_v2", { p_pseudo: pseudo, p_elo: elo, p_discord: discord, p_membres: membres || "" });
      if (!error) return "ok";
      const m = error.message || "";
      if (error.code === "23505") return "doublon";
      if (m.startsWith("Trop")) return "spam";
      if (m.startsWith("Discord")) return "discord";
      if (m.startsWith("Equipe")) return "equipe";
      console.error(error); return "refus";
    },
    // pseudos Discord : lisibles uniquement par les admins (table privée)
    async listDiscords() {
      if (DEMO) { const m = {}; (await store.listInscriptions()).forEach((i) => { if (i.discord) m[i.id] = i.discord; }); return m; }
      const { data, error } = await sb.from("inscriptions_discord").select("inscription_id,discord");
      if (error) { console.error(error); return {}; }
      const m = {}; data.forEach((d) => { m[d.inscription_id] = d.discord; }); return m;
    },
    async setInscription(id, statut) {
      if (DEMO) {
        const l = await store.listInscriptions(); const x = l.find((i) => i.id === id); if (x) x.statut = statut;
        localStorage.setItem("cheshirre_inscriptions", JSON.stringify(l)); return true;
      }
      const { error } = await sb.from("inscriptions").update({ statut }).eq("id", id);
      if (error) { console.error(error); toast("Action refusée"); return false; }
      return true;
    },
    async deleteInscription(id) {
      if (DEMO) { const l = (await store.listInscriptions()).filter((i) => i.id !== id); localStorage.setItem("cheshirre_inscriptions", JSON.stringify(l)); return true; }
      const { error } = await sb.from("inscriptions").delete().eq("id", id);
      if (error) { console.error(error); return false; }
      return true;
    },
    async deleteAllInscriptions() {
      if (DEMO) { localStorage.setItem("cheshirre_inscriptions", "[]"); return true; }
      const { error } = await sb.from("inscriptions").delete().gte("created_at", "1970-01-01");
      if (error) { console.error(error); toast("Impossible d'effacer les inscriptions"); return false; }
      return true;
    },
    subscribeInscriptions(cb) {
      if (DEMO) { window.addEventListener("storage", (e) => { if (e.key === "cheshirre_inscriptions") cb(); }); return; }
      sb.channel("inscriptions-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "inscriptions" }, () => cb())
        .subscribe();
      setInterval(cb, 30000);
    },
    subscribe(cb) {
      if (DEMO) { window.addEventListener("storage", (e) => { if (e.key === "cheshirre_tournoi") cb(JSON.parse(e.newValue)); }); return; }
      sb.channel("tournoi-live")
        .on("postgres_changes", { event: "UPDATE", schema: "public", table: "tournoi" }, (p) => { if (p.new && p.new.data) cb(p.new.data); })
        .subscribe();
      setInterval(async () => { const s = await store.load(); if (s) cb(s); }, 30000); // filet de sécurité
    }
  };

  // ---------- bracket : génération et calcul ----------
  function seedOrder(size) {               // ordre classique : 1 contre le dernier, etc.
    let o = [1];
    while (o.length < size) { const n = o.length * 2 + 1; o = o.flatMap((s) => [s, n - s]); }
    return o;
  }
  function generate(mode) {
    const ids = entrants().map((j) => j.id);
    const shuffle = mode === "hasard";
    if (!shuffle) { const elo = (id) => +((entrantOf(id) || {}).elo) || 0; ids.sort((x, y) => elo(y) - elo(x)); }
    if (shuffle) for (let i = ids.length - 1; i > 0; i--) { const k = Math.floor(Math.random() * (i + 1)); [ids[i], ids[k]] = [ids[k], ids[i]]; }
    let size = 2; while (size < ids.length) size *= 2;
    const order = mode === "manuel" ? Array(size).fill(null) : seedOrder(size).map((s) => ids[s - 1] ?? null);
    const rounds = [];
    const first = [];
    for (let i = 0; i < size; i += 2) first.push({ a: order[i], b: order[i + 1], w: null, sa: "", sb: "", bye: false });
    rounds.push(first);
    for (let n = size / 4; n >= 1; n /= 2) rounds.push(Array.from({ length: n }, () => ({ a: null, b: null, w: null, sa: "", sb: "" })));
    state.rounds = rounds;
    rebuild();
  }
  // recalcule tout le bracket à partir du 1er tour et des gagnants enregistrés
  function rebuild() {
    const R = state.rounds; if (!R.length) return;
    const exists = new Set(entrants().map((j) => j.id));
    for (let r = 0; r < R.length; r++) {
      R[r].forEach((m, i) => {
        if (r > 0) { const p = R[r - 1]; m.a = p[2 * i].w; m.b = p[2 * i + 1].w; }
        if (m.a && !exists.has(m.a)) m.a = null;
        if (m.b && !exists.has(m.b)) m.b = null;
        // match « mort » : aucune chance d'avoir un joueur (cases vides au 1er tour)
        m.dead = r === 0 ? !m.a && !m.b : R[r - 1][2 * i].dead && R[r - 1][2 * i + 1].dead;
        const byeA = r === 0 ? !m.a : R[r - 1][2 * i].dead, byeB = r === 0 ? !m.b : R[r - 1][2 * i + 1].dead;
        if (byeA && m.b) { m.w = m.b; m.bye = true; }          // passe directement (adversaire absent)
        else if (byeB && m.a) { m.w = m.a; m.bye = true; }
        else {
          if (m.bye) { m.w = null; m.bye = false; }            // un 2e joueur vient d'être placé : le match doit se jouer
          if (m.w && m.w !== m.a && m.w !== m.b) m.w = null;
          if (!m.a || !m.b) m.w = null;
        }
      });
    }
  }
  // match « en cours » : valable seulement si les 2 joueurs sont connus et qu'il n'y a pas encore de gagnant
  function liveMatch() {
    const L = state.live; if (!L) return null;
    const m = state.rounds[L.r] && state.rounds[L.r][L.i];
    return m && m.a && m.b && !m.w ? m : null;
  }
  function toggleLive(r, i) {
    const stopping = state.live && state.live.r === r && state.live.i === i;
    if (!stopping) { state.live = { r, i }; commit(); return; }
    // STOP : celui qui a le plus de manches gagnées passe au tour suivant
    state.live = null;
    const m = state.rounds[r][i];
    const sa = parseInt(m.sa, 10) || 0, sb = parseInt(m.sb, 10) || 0;
    if (sa !== sb) { setWinner(r, i, sa > sb ? m.a : m.b); toast(`${nameOf(sa > sb ? m.a : m.b)} passe au tour suivant`); }
    else { commit(); toast("Égalité ou pas de score : choisis le gagnant avec ✓"); }
  }
  // placement à la main au 1er tour (échange si le joueur est déjà placé ailleurs)
  function placePlayer(i, side, pid) {
    const R0 = state.rounds[0], m = R0[i], prev = m[side];
    if (pid) R0.forEach((x) => ["a", "b"].forEach((sd) => { if (x[sd] === pid && !(x === m && sd === side)) { x[sd] = prev; x.w = null; x.bye = false; x.sa = x.sb = ""; } }));
    m[side] = pid || null; m.w = null; m.bye = false; m.sa = m.sb = "";
    rebuild();
    if (state.live && !liveMatch()) state.live = null;
    commit();
  }
  // score à la main pendant le match ; le gagnant est désigné au « STOP » (ou avec ✓)
  function setScore(r, i, sk, v) {
    const m = state.rounds[r][i];
    m[sk] = String(v).replace(/[^0-9]/g, "").slice(0, 1);
    commit();
  }
  function setWinner(r, i, pid) {
    const m = state.rounds[r][i];
    if (!m.a || !m.b) return;
    m.w = m.w === pid ? null : pid;
    rebuild();
    if (state.live && !liveMatch()) state.live = null;
    const R = state.rounds, f = R[R.length - 1][0];
    if (f.w && state.statut !== "termine") { state.statut = "termine"; toast("Finale terminée : bravo au champion !"); }
    else if (!f.w && state.statut === "termine") state.statut = "en_cours";
    commit();
  }

  // ---------- affichage ----------
  const nameOf = (id) => (entrantOf(id) || {}).nom || "—";
  function roundName(r, total) {
    const fromEnd = total - 1 - r;
    return ["Finale", "Demi-finales", "Quarts de finale", "Huitièmes", "16es de finale", "32es de finale"][fromEnd] || `Tour ${r + 1}`;
  }
  function render() {
    $("title").replaceChildren();
    const words = (state.titre || "Tournoi Brawlhalla").trim().split(" ");
    const last = words.length > 1 ? words.pop() : null;
    $("title").append(document.createTextNode(words.join(" ") + (last ? " " : "")));
    if (last) $("title").append(el("span", null, last));
    document.title = (state.titre || "Tournoi") + " – Cheshirre";
    const st = { inscriptions: ["Inscriptions", ""], en_cours: ["En cours", "live"], termine: ["Terminé", "done"] }[state.statut] || ["Inscriptions", ""];
    $("statusText").textContent = st[0]; $("statusPill").className = "pill " + st[1];
    $("dateText").textContent = state.date || "Date à venir";
    const reward = (state.recompense || "").trim();
    $("rewardPill").classList.toggle("hidden", !reward); $("rewardText").textContent = reward; $("rewardPill").title = reward ? "Récompense : " + reward : "";
    $("champReward").classList.toggle("hidden", !reward); $("champReward").textContent = reward ? "🏆 Remporte : " + reward : "";
    const n = state.joueurs.length;
    const team = isTeam(), nbEq = team ? entrants().length : 0;
    $("countText").textContent = n + (n > 1 ? " joueurs" : " joueur") + (team && nbEq ? ` · ${nbEq} équipe${nbEq > 1 ? "s" : ""}` : "");
    $("formatText").textContent = `${state.mode || "1v1"} · BO${state.bo || 1}`;
    document.body.classList.toggle("team", team);

    renderParticipants();

    // bracket
    const B = $("bracket"); B.replaceChildren();
    $("bracketEmpty").classList.toggle("hidden", state.rounds.length > 0);
    const total = state.rounds.length;
    const live = liveMatch();
    const showPlacement = isAdmin && placementMode;
    const hasByes = total > 1 && state.rounds[0].some((m) => m.bye || m.dead);
    $("btnPlacement").textContent = placementMode ? "✅ Placement terminé" : "✏️ Modifier le placement";
    $("btnPlacement").classList.toggle("hidden", !total);
    state.rounds.forEach((round, r) => {
      const col = el("div", "round");
      col.append(el("h3", null, r === 0 && hasByes && !showPlacement ? "Tour préliminaire" : roundName(r, total)));
      const list = el("div", "matches");
      round.forEach((m, i) => {
        const isLive = live === m;
        // 1er tour : les matchs sans adversaire (exempts) sont invisibles, le joueur apparaît directement au tour suivant
        if (r === 0 && total > 1 && !showPlacement && (m.bye || m.dead)) { const g = el("div", "match ghost"); for (let k = 0; k < 2; k++) { const sl = el("div", "slot"); sl.append(el("span", "name", "·")); g.append(sl); } list.append(g); return; }
        const box = el("div", "match" + (r === total - 1 ? " final" : "") + (isLive ? " live" : ""));
        if (isLive) box.append(el("span", "live-tag", "EN COURS"));
        if (isAdmin && m.a && m.b && !m.w) {
          const lb = el("button", "live-btn", isLive ? "■ STOP" : "▶ EN COURS");
          lb.type = "button"; lb.title = isLive ? "Ce match n'est plus en cours" : "Mettre ce match en avant pour tout le monde";
          lb.addEventListener("click", (e) => { e.stopPropagation(); toggleLive(r, i); });
          box.append(lb);
        }
        [["a", "sa"], ["b", "sb"]].forEach(([side, sk]) => {
          const pid = m[side];
          const s = el("div", "slot"); if (pid) s.dataset.id = pid;
          const isBye = !pid && (r === 0 || !!(state.rounds[r - 1][2 * i + (side === "a" ? 0 : 1)] || {}).dead);
          if (isBye) s.classList.add("bye"); else if (!pid) s.classList.add("tbd");
          if (pid && m.w) s.classList.add(m.w === pid ? "win" : "lose");
          const played = m.w && m.a && m.b;
          if (showPlacement && r === 0 && !played && pid) {
            const sel = el("select", "slot-sel");
            sel.append(new Option("— exempt / vide —", ""));
            [...entrants()].sort((x, y) => x.nom.localeCompare(y.nom)).forEach((j) => sel.append(new Option(j.nom + (j.elo != null && j.elo !== "" ? ` (${j.elo})` : ""), j.id)));
            sel.value = pid || "";
            sel.title = "Placer un joueur (échange s'il est déjà placé ailleurs)";
            sel.addEventListener("click", (e) => e.stopPropagation());
            sel.addEventListener("change", () => placePlayer(i, side, sel.value));
            s.append(sel);
          } else {
            s.append(el("span", "name", pid ? nameOf(pid) : showPlacement && r === 0 ? "— libre —" : isBye ? "— exempt —" : "À déterminer"));
          }
          if (isAdmin && pid && m.a && m.b) {
            s.classList.add("pickable");
            s.title = "Clique pour désigner le gagnant";
            s.addEventListener("click", (e) => { if (!["INPUT", "SELECT", "BUTTON", "OPTION"].includes(e.target.tagName)) setWinner(r, i, pid); });
            const inp = el("input", "score-in"); inp.value = m[sk] || ""; inp.maxLength = 1; inp.inputMode = "numeric"; inp.placeholder = "-";
            inp.addEventListener("click", (e) => e.stopPropagation());
            inp.addEventListener("change", () => setScore(r, i, sk, inp.value));
            const wb = el("button", "win-btn", "✓"); wb.type = "button"; wb.title = m.w === pid ? "Annuler la victoire" : "Désigner gagnant";
            wb.addEventListener("click", (e) => { e.stopPropagation(); setWinner(r, i, pid); });
            s.append(inp, wb);
          } else {
            s.append(el("span", "score", m[sk] || ""));
          }
          box.append(s);
        });
        list.append(box);
      });
      col.append(list); B.append(col);
    });
    requestAnimationFrame(drawLines);

    // champion
    const final = state.rounds.length ? state.rounds[total - 1][0] : null;
    $("champion").classList.toggle("hidden", !(final && final.w));
    if (final && final.w) {
      $("championName").textContent = nameOf(final.w);
      if (lastChamp !== final.w) { lastChamp = final.w; confetti(); }
      const pod = $("podium"); pod.replaceChildren();
      const add = (label, ids) => { ids = ids.filter(Boolean); if (!ids.length) return; const sp = el("span", null, label + " : "); sp.append(el("b", null, ids.map(nameOf).join(", "))); pod.append(sp); };
      const loserOf = (m) => (m && m.w && m.a && m.b ? (m.w === m.a ? m.b : m.a) : null);
      add("2e", [loserOf(final)]);
      if (total >= 2) add("3e", state.rounds[total - 2].map(loserOf));
    }
    if (isAdmin && total) {
      const placed = placedSet();
      const rest = entrants().filter((j) => !placed.has(j.id)).map((j) => j.nom);
      $("unplaced").textContent = rest.length ? `Pas encore placés dans le bracket : ${rest.join(", ")}` : "";
    } else $("unplaced").textContent = "";

    // bandeau « match en cours »
    $("liveCard").classList.toggle("hidden", !live);
    if (live) {
      const side = (pid) => { const j = entrantOf(pid) || {}; const f = document.createDocumentFragment(); f.append(el("span", null, j.nom || "?")); const rb = rankBadge(j.elo); if (rb) f.append(rb); return f; };
      $("liveA").replaceChildren(side(live.a)); $("liveB").replaceChildren(side(live.b));
      $("liveScore").textContent = (live.sa !== "" && live.sa != null) || (live.sb !== "" && live.sb != null) ? `${live.sa || 0} - ${live.sb || 0}` : "VS";
      $("liveRound").textContent = roundName(state.live.r, total);
    }

    const open = state.statut === "inscriptions";
    $("signupCard").classList.toggle("hidden", !open);
    $("signupClosed").classList.toggle("hidden", open || state.statut === "termine");
    renderPending();
    renderAdmin();
  }

  const placedSet = () => { const p = new Set(); (state.rounds[0] || []).forEach((m) => { if (m.a) p.add(m.a); if (m.b) p.add(m.b); }); return p; };
  function eliminatedSet() {
    const out = new Set();
    state.rounds.forEach((round) => round.forEach((m) => { if (m.w && m.a && m.b) out.add(m.w === m.a ? m.b : m.a); }));
    return out;
  }
  function playerCard(k, nom, elo, sub) {
    const d = el("div", "player");
    const tags = el("span", "tags");
    const rb = rankBadge(elo); if (rb) tags.append(rb);
    if (elo !== null && elo !== undefined && elo !== "") tags.append(el("span", "elo", elo + " élo"));
    const pw = el("span", "pwrap"); const pn = el("span", "pn", nom); pn.title = nom; pw.append(pn);
    if (sub) { const mb = el("span", "membres", sub); mb.title = sub; pw.append(mb); }
    d.append(el("span", "n", String(k)), pw, tags);
    return d;
  }
  // classement en direct : les joueurs encore en lice d'abord (les plus avancés en tête), les éliminés à la fin
  function standingKey() {
    const reach = {}, R = state.rounds, out = eliminatedSet();
    R.forEach((round, r) => round.forEach((m) => { [m.a, m.b].forEach((id) => { if (id) reach[id] = Math.max(reach[id] ?? -1, r); }); }));
    const f = R.length ? R[R.length - 1][0] : null; if (f && f.w) reach[f.w] = R.length;
    return (id, elo) => [out.has(id) ? 1 : 0, -(reach[id] ?? -1), -(+elo || 0)];
  }
  const cmpKeys = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  function renderParticipants() {
    const team = isTeam(), out = eliminatedSet(), placed = placedSet();
    const teamOfPlayer = {}; (state.equipes || []).forEach((t, k) => t.membres.forEach((pid) => { teamOfPlayer[pid] = { t, k }; }));
    const grid = $("playerGrid"); grid.replaceChildren();
    if (!state.joueurs.length) { const p0 = el("p", "empty", "Aucun participant pour l'instant."); p0.style.gridColumn = "1 / -1"; grid.append(p0); }
    const key = standingKey(), sid = (j) => (team ? (teamOfPlayer[j.id] ? teamOfPlayer[j.id].t.id : "") : j.id);
    [...state.joueurs].sort((x, y) => cmpKeys(key(sid(x), x.elo), key(sid(y), y.elo))).forEach((j, k) => {
      const tm = teamOfPlayer[j.id];
      const d = playerCard(k + 1, j.nom, j.elo);
      d.dataset.hl = team ? (tm ? tm.t.id : "") : j.id;
      if (team) {
        if (tm) { d.classList.add("picked"); d.querySelector(".tags").prepend(el("span", "teamtag", "É" + (tm.k + 1))); if (out.has(tm.t.id)) d.classList.add("out"); }
      } else {
        if (out.has(j.id)) d.classList.add("out");
        if (isAdmin && placementActive() && placed.has(j.id)) d.classList.add("placed");
      }
      if (isAdmin) { d.classList.add("clickable"); d.addEventListener("click", () => (team ? toggleTeamMember(j.id) : placeEntrant(j.id))); }
      grid.append(d);
    });
    // équipes
    const tg = $("teamGrid"); tg.replaceChildren();
    if (team) {
      const eqs = (state.equipes || []).map((t, k) => ({ ...teamInfo(t), num: k + 1 })).sort((x, y) => cmpKeys(key(x.id, x.elo), key(y.id, y.elo)));
      if (!eqs.length) { const p0 = el("p", "empty", isAdmin ? "Aucune équipe : clique sur les joueurs pour les regrouper, ou « Former les équipes »." : "Les équipes seront formées par les organisateurs."); p0.style.gridColumn = "1 / -1"; tg.append(p0); }
      eqs.forEach((t, k) => {
        const d = playerCard(k + 1, "Équipe " + t.num, t.elo, t.complete ? t.membres.map((j) => j.nom).join(" & ") : `${t.membres.map((j) => j.nom).join(" & ")} + … (${t.membres.length}/${teamSize()})`);
        d.querySelector(".membres").classList.add("wrap");
        if (!t.complete) d.classList.add("forming");
        d.dataset.hl = t.id;
        if (out.has(t.id)) d.classList.add("out");
        if (isAdmin && t.complete && placementActive() && placed.has(t.id)) d.classList.add("placed");
        if (isAdmin && t.complete) { d.classList.add("clickable"); d.title = "Clique pour placer l'équipe dans le bracket"; d.addEventListener("click", () => placeEntrant(t.id)); }
        tg.append(d);
      });
    }
    $("clickHint").textContent = team
      ? `Clique sur ${teamSize()} joueurs pour les mettre dans la même équipe (reclique pour retirer). Ensuite, clique sur 2 équipes pour les faire s'affronter dans le bracket.`
      : "Clique sur 2 joueurs pour les faire s'affronter dans le bracket (reclique pour retirer un joueur du bracket).";
  }
  const placementActive = () => !state.rounds.length || placementMode;

  // ---------- formation des équipes et placement au clic ----------
  const inBracket = (id) => state.rounds.some((r) => r.some((m) => m.a === id || m.b === id));
  function toggleTeamMember(pid) {
    const eqs = state.equipes || (state.equipes = []);
    const cur = eqs.find((t) => t.membres.includes(pid));
    if (cur) {
      if (inBracket(cur.id) && !confirm("Cette équipe est dans le bracket : la défaire la retire du bracket. Continuer ?")) return;
      cur.membres = cur.membres.filter((x) => x !== pid);
      if (!cur.membres.length) state.equipes = eqs.filter((t) => t !== cur);
    } else {
      let open = eqs.find((t) => t.membres.length < teamSize());
      if (!open) { open = { id: "t_" + uid(), membres: [] }; eqs.push(open); }
      open.membres.push(pid);
      if (open.membres.length === teamSize()) toast(`Équipe formée : ${teamInfo(open).nom}`);
    }
    rebuild(); if (state.live && !liveMatch()) state.live = null; commit();
  }
  function autoTeams() {
    const size = teamSize();
    const free = state.joueurs.filter((j) => !(state.equipes || []).some((t) => t.membres.length === size && t.membres.includes(j.id)));
    const keep = (state.equipes || []).filter((t) => t.membres.length === size);
    const nb = Math.floor(free.length / size);
    if (!nb) { toast("Pas assez de joueurs libres pour former une équipe"); return; }
    // répartition « serpent » par élo : les équipes ont un niveau moyen proche
    const sorted = [...free].sort((x, y) => (+y.elo || 0) - (+x.elo || 0));
    const teams = Array.from({ length: nb }, () => ({ id: "t_" + uid(), membres: [] }));
    sorted.slice(0, nb * size).forEach((j, k) => { const row = Math.floor(k / nb), col = k % nb; teams[row % 2 ? nb - 1 - col : col].membres.push(j.id); });
    state.equipes = keep.concat(teams);
    const left = free.length - nb * size;
    rebuild(); commit();
    toast(`${nb} équipe${nb > 1 ? "s" : ""} formée${nb > 1 ? "s" : ""}` + (left ? ` · ${left} joueur${left > 1 ? "s" : ""} sans équipe` : ""));
  }
  // ordre de remplissage des matchs (réparti dans tout le bracket)
  function fillOrder(n) { const bits = Math.log2(n); return Array.from({ length: n }, (_, i) => parseInt(i.toString(2).padStart(bits, "0").split("").reverse().join("") || "0", 2)); }
  let halfMatch = null;   // match où le dernier joueur cliqué attend son adversaire
  function placeEntrant(id) {
    if (!state.rounds.length) {
      if (entrants().length < 2) { toast(isTeam() ? "Forme d'abord au moins 2 équipes" : "Il faut au moins 2 joueurs"); return; }
      generate("manuel"); placementMode = true; halfMatch = null;
    } else if (!placementMode) { toast("Clique sur « Modifier le placement » pour changer le bracket"); return; }
    const R0 = state.rounds[0];
    for (const m of R0) for (const sd of ["a", "b"]) if (m[sd] === id) {   // déjà placé : on le retire
      m[sd] = null; m.w = null; m.bye = false; m.sa = m.sb = ""; rebuild(); commit(); return;
    }
    let m = halfMatch !== null && R0[halfMatch] && (!!R0[halfMatch].a !== !!R0[halfMatch].b) ? R0[halfMatch] : null;
    if (m) { if (!m.a) m.a = id; else m.b = id; halfMatch = null; toast(`${nameOf(m.a)} contre ${nameOf(m.b)}`); }
    else {
      const k = fillOrder(R0.length).find((i) => !R0[i].a && !R0[i].b);
      if (k === undefined) { toast("Le bracket est plein : supprime-le et recommence pour l'agrandir"); return; }
      R0[k].a = id; halfMatch = k;
    }
    rebuild(); commit();
  }

  // ---------- traits du bracket : chaque match relié au match suivant ----------
  function drawLines() {
    const B = $("bracket"); const old = B.querySelector("svg.lines"); if (old) old.remove();
    const cols = [...B.querySelectorAll(".round")]; if (cols.length < 2) return;
    const NS = "http://www.w3.org/2000/svg", svg = document.createElementNS(NS, "svg");
    svg.setAttribute("class", "lines"); svg.setAttribute("width", B.scrollWidth); svg.setAttribute("height", B.scrollHeight);
    const base = B.getBoundingClientRect();
    const boxes = cols.map((c) => [...c.querySelectorAll(".matches > .match")]);
    for (let r = 1; r < boxes.length; r++) boxes[r].forEach((tgt, i) => {
      const t = tgt.getBoundingClientRect(), ty = t.top + t.height / 2 - base.top, tx = t.left - base.left;
      [boxes[r - 1][2 * i], boxes[r - 1][2 * i + 1]].forEach((src, k) => {
        if (!src || src.classList.contains("ghost")) return;
        const f = src.getBoundingClientRect(), fx = f.right - base.left, fy = f.top + f.height / 2 - base.top, mx = (fx + tx) / 2;
        const path = document.createElementNS(NS, "path");
        path.setAttribute("d", `M${fx},${fy} H${mx} V${ty} H${tx}`);
        const done = (state.rounds[r - 1][2 * i + k] || {}).w;
        path.setAttribute("fill", "none"); path.setAttribute("stroke", done ? "#8A5CF6" : "#3A3480"); path.setAttribute("stroke-width", "2");
        svg.append(path);
      });
    });
    B.prepend(svg);
  }
  window.addEventListener("resize", () => requestAnimationFrame(drawLines));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => drawLines());

  // pluie de confettis quand un champion est désigné
  let lastChamp = null;
  function confetti() {
    const box = $("champion"); if (!box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const colors = ["#F5C542", "#B98CFF", "#8A5CF6", "#F2A65A", "#E8456B", "#FFFFFF"];
    for (let k = 0; k < 46; k++) {
      const c = el("span", "confetti");
      c.style.left = (Math.random() * 100).toFixed(1) + "%";
      c.style.background = colors[k % colors.length];
      c.style.animationDelay = (Math.random() * 0.5).toFixed(2) + "s";
      c.style.setProperty("--dx", ((Math.random() - 0.5) * 160).toFixed(0) + "px");
      c.style.setProperty("--rot", ((Math.random() - 0.5) * 900).toFixed(0) + "deg");
      box.append(c); setTimeout(() => c.remove(), 2600);
    }
  }

  // ---------- inscriptions ----------
  let inscriptions = [];
  let discords = {};
  async function refreshInscriptions() {
    inscriptions = await store.listInscriptions();
    if (isAdmin) discords = await store.listDiscords();
    renderPending(); renderAdmin(true);
  }
  const discordOfPlayer = (j) => (typeof j.id === "string" && j.id.startsWith("i_") ? discords[j.id.slice(2)] : null);
  function renderPending() {
    const waiting = inscriptions.filter((i) => i.statut === "en_attente");
    const pub = $("pendingPublic"); pub.replaceChildren();
    if (waiting.length) pub.textContent = `En attente de validation : ${waiting.map((w) => w.pseudo).join(", ")}`;
    if (!isAdmin) return;
    $("pendingCount").textContent = `(${waiting.length})`;
    const list = $("pendingList"); list.replaceChildren();
    if (!waiting.length) list.append(el("p", "hint", "Aucune inscription en attente."));
    waiting.forEach((ins) => {
      const row = el("div", "edit-row");
      const name = el("span", null, ins.pseudo); name.style.flex = "1"; name.style.fontWeight = "500";
      const ok = el("button", "btn primary small", "✓ Valider");
      ok.addEventListener("click", async () => {
        if (state.joueurs.some((j) => j.nom.toLowerCase() === ins.pseudo.toLowerCase())) { toast("Déjà dans les participants"); }
        else { state.joueurs.push({ id: "i_" + ins.id, nom: ins.pseudo, elo: ins.elo }); commit(); }
        await store.setInscription(ins.id, "valide"); refreshInscriptions();
      });
      const no = el("button", "btn danger small", "✕");
      no.title = "Refuser";
      no.addEventListener("click", async () => { await store.deleteInscription(ins.id); refreshInscriptions(); });
      const info = el("span", "tags");
      const dc = discords[ins.id]; if (dc) { const d = el("span", "dc", "@" + dc); d.title = "Discord : " + dc; info.append(d); }
      const rb = rankBadge(ins.elo); if (rb) info.append(rb);
      info.append(el("span", "elo", (ins.elo ?? "?") + " élo"));
      name.style.minWidth = "0"; name.style.overflow = "hidden"; name.style.textOverflow = "ellipsis"; name.style.whiteSpace = "nowrap";
      row.append(name, info, ok, no);
      list.append(row);
    });
  }
  $("signupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pseudo = $("inPseudo").value.trim(), elo = parseInt($("inElo").value, 10), discord = cleanDiscord($("inDiscord").value);
    const msg = $("signupMsg"); msg.className = "hint";
    if (!DISCORD_RE.test(discord)) { msg.textContent = "Pseudo Discord invalide : ton nom d'utilisateur (minuscules, chiffres, « _ » et « . », sans le #)."; return; }
    if (pseudo.length < 2 || isNaN(elo) || elo < 0 || elo > 4000) { msg.textContent = "Vérifie ton pseudo et ton élo (entre 0 et 4000)."; return; }
    if (!/^[A-Za-z0-9À-ÿ _.\-]+$/.test(pseudo)) { msg.textContent = "Pseudo : lettres, chiffres, espaces, « _ », « . » et « - » uniquement."; return; }
    if (state.joueurs.some((j) => j.nom.toLowerCase() === pseudo.toLowerCase())) { msg.textContent = "Ce pseudo est déjà inscrit."; return; }
    const btn = $("signupForm").querySelector("button"); btn.disabled = true;
    const r = await store.addInscription(pseudo, elo, discord, "");
    btn.disabled = false;
    if (r === "ok") { msg.textContent = `Merci ${pseudo} ! Ton inscription est en attente de validation.`; msg.className = "hint ok"; $("signupForm").reset(); $("eloRank").replaceChildren(); refreshInscriptions(); }
    else if (r === "discord") msg.textContent = "Pseudo Discord invalide : ton nom d'utilisateur (minuscules, chiffres, « _ » et « . »).";
    else if (r === "doublon") msg.textContent = "Ce pseudo est déjà inscrit ou en attente.";
    else if (r === "spam") msg.textContent = "Beaucoup d'inscriptions en même temps : réessaie dans une minute.";
    else msg.textContent = "Inscription impossible pour le moment (inscriptions fermées ?).";
  });

  // ---------- panneau admin ----------
  function renderAdmin(onlyList) {
    if (!isAdmin) return;
    if (onlyList && $("editList").contains(document.activeElement)) return;
    if (document.activeElement !== $("inTitle")) $("inTitle").value = state.titre || "";
    if (document.activeElement !== $("inDate")) $("inDate").value = state.date || "";
    if (document.activeElement !== $("inReward")) $("inReward").value = state.recompense || "";
    document.querySelectorAll("[data-status]").forEach((b) => b.classList.toggle("primary", b.dataset.status === state.statut));
    document.querySelectorAll("[data-mode]").forEach((b) => b.classList.toggle("primary", b.dataset.mode === (state.mode || "1v1")));
    document.querySelectorAll("[data-bo]").forEach((b) => b.classList.toggle("primary", +b.dataset.bo === +(state.bo || 1)));
    const list = $("editList");
    if (list.contains(document.activeElement)) return;   // ne pas casser la saisie en cours
    list.replaceChildren();
    $("editCount").textContent = `(${state.joueurs.length})`;
    state.joueurs.forEach((j, k) => {
      const row = el("div", "edit-row");
      const inp = el("input", "in"); inp.value = j.nom; inp.maxLength = 32;
      inp.addEventListener("change", () => { const v = inp.value.trim(); if (v) { j.nom = v; commit(); } else inp.value = j.nom; });
      const eloIn = el("input", "in elo-in"); eloIn.type = "number"; eloIn.min = 0; eloIn.max = 4000; eloIn.placeholder = "élo"; eloIn.value = j.elo ?? "";
      eloIn.addEventListener("change", () => { const v = parseInt(eloIn.value, 10); j.elo = isNaN(v) ? null : v; commit(); });
      const del = el("button", "btn danger", "✕"); del.title = "Retirer ce joueur";
      del.addEventListener("click", () => {
        if ((state.rounds.length || (state.equipes || []).some((t) => t.membres.includes(j.id))) && !confirm(`Retirer ${j.nom} ? Il disparaîtra aussi de son équipe et du bracket.`)) return;
        state.joueurs = state.joueurs.filter((x) => x.id !== j.id);
        state.equipes = (state.equipes || []).map((t) => ({ ...t, membres: t.membres.filter((x) => x !== j.id) })).filter((t) => t.membres.length);
        rebuild(); commit();
        if (typeof j.id === "string" && j.id.startsWith("i_")) store.deleteInscription(j.id.slice(2)).then(refreshInscriptions);
      });
      const dc = discordOfPlayer(j);
      const dcs = el("span", "dc", dc ? "@" + dc : ""); dcs.title = dc ? "Discord : " + dc : "";
      row.append(el("span", "n", String(k + 1)), inp, dcs, eloIn, del);
      list.append(row);
    });
  }
  function addPlayer() {
    const v = $("inNewPlayer").value.trim(); if (!v) return;
    if (state.joueurs.some((j) => j.nom.toLowerCase() === v.toLowerCase())) { toast("Ce pseudo est déjà inscrit"); return; }
    const e = parseInt($("inNewElo").value, 10);
    state.joueurs.push({ id: uid(), nom: v, elo: isNaN(e) ? null : e }); $("inNewPlayer").value = ""; $("inNewElo").value = "";
    if (state.rounds.length) toast("Joueur ajouté. Regénère le bracket pour l'y placer.");
    commit(); $("inNewPlayer").focus();
  }

  let saving = Promise.resolve();
  function commit() { if (APP_V) state.appv = APP_V; render(); const snap = JSON.parse(JSON.stringify(state)); saving = saving.then(() => store.save(snap)); }

  // ---------- connexion ----------
  async function refreshAdmin() {
    if (DEMO) { isAdmin = !params.has("vue"); }
    else {
      const { data: { session } } = await sb.auth.getSession();
      if (!session) isAdmin = false;
      else { const { data, error } = await sb.rpc("is_admin"); isAdmin = !error && data === true; }
    }
    document.body.classList.toggle("admin", isAdmin && !document.body.classList.contains("obs"));
    $("btnLogin").classList.toggle("hidden", isAdmin || DEMO);
    $("btnLogout").classList.toggle("hidden", !isAdmin || DEMO);
    render();
  }

  // ---------- événements ----------
  $("btnAdd").onclick = addPlayer;
  $("inElo").addEventListener("input", () => { const rb = rankBadge(parseInt($("inElo").value, 10)); $("eloRank").replaceChildren(...(rb ? [rb] : [])); });
  $("btnCopyDiscord").onclick = async () => {
    const list = state.joueurs.map(discordOfPlayer).filter(Boolean);
    if (!list.length) { toast("Aucun pseudo Discord (joueurs ajoutés à la main ?)"); return; }
    const txt = list.map((d) => "@" + d).join(" ");
    try { await navigator.clipboard.writeText(txt); toast(`${list.length} pseudo(s) Discord copiés`); }
    catch { prompt("Copie la liste :", txt); }
  };
  $("inNewPlayer").addEventListener("keydown", (e) => { if (e.key === "Enter") addPlayer(); });
  $("inTitle").addEventListener("change", (e) => { state.titre = e.target.value.trim() || "Tournoi Brawlhalla"; commit(); });
  $("inDate").addEventListener("change", (e) => { state.date = e.target.value.trim(); commit(); });
  $("inReward").addEventListener("change", (e) => { state.recompense = e.target.value.trim().slice(0, 80); commit(); });
  document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.mode === (state.mode || "1v1")) return;
    if ((state.rounds.length || (state.equipes || []).length) && !confirm("Changer de mode défait les équipes et supprime le bracket (les joueurs restent). Continuer ?")) return;
    state.mode = b.dataset.mode; state.equipes = []; state.rounds = []; state.live = null; placementMode = false; commit();
  }));
  document.querySelectorAll("[data-bo]").forEach((b) => b.addEventListener("click", () => { state.bo = +b.dataset.bo; commit(); }));
  document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => { state.statut = b.dataset.status; commit(); }));
  $("btnPlacement").onclick = () => { placementMode = !placementMode; render(); };
  $("btnAutoTeams").onclick = autoTeams;
  $("btnClearTeams").onclick = () => {
    if (!(state.equipes || []).length) return;
    if (!confirm("Défaire toutes les équipes ? Le bracket sera supprimé.")) return;
    state.equipes = []; state.rounds = []; state.live = null; placementMode = false; commit();
  };
  $("btnGenerate").onclick = () => {
    if (entrants().length < 2) { toast(isTeam() ? "Forme d'abord au moins 2 équipes complètes" : "Il faut au moins 2 joueurs"); return; }
    const played = state.rounds.some((r) => r.some((m) => m.w && m.a && m.b));
    if (played && !confirm("Des résultats existent déjà. Regénérer le bracket les effacera. Continuer ?")) return;
    const mode = (document.querySelector('input[name="seed"]:checked') || {}).value || "elo";
    generate(mode);
    placementMode = mode === "manuel"; halfMatch = null;
    state.live = null;
    if (state.statut === "inscriptions") state.statut = "en_cours";
    commit(); toast("Bracket généré");
  };
  $("btnResetResults").onclick = () => {
    if (!confirm("Effacer tous les résultats et scores ?")) return;
    state.rounds.forEach((r) => r.forEach((m) => { m.w = null; m.sa = ""; m.sb = ""; })); state.live = null; rebuild(); commit();
  };
  $("btnClearBracket").onclick = () => { if (confirm("Supprimer le bracket ? Les participants sont conservés.")) { state.rounds = []; state.live = null; placementMode = false; halfMatch = null; commit(); } };
  $("btnNewTournament").onclick = async () => {
    if (!confirm("Nouveau tournoi : le bracket, les participants et TOUTES les inscriptions seront effacés. Continuer ?")) return;
    if (!confirm("Sûr ? C'est définitif.")) return;
    const ok = await store.deleteAllInscriptions();
    const keep = { mode: state.mode, bo: state.bo }; state = Object.assign(EMPTY(), keep); commit();
    await refreshInscriptions();
    toast(ok ? "Tout est remis à zéro" : "Bracket effacé, mais pas les inscriptions");
  };
  $("btnLogin").onclick = () => { $("loginModal").classList.remove("hidden"); $("inEmail").focus(); };
  $("btnCancelLogin").onclick = () => $("loginModal").classList.add("hidden");
  $("btnLogout").onclick = async () => { await sb.auth.signOut(); refreshAdmin(); toast("Déconnecté"); };
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault(); $("loginErr").textContent = "";
    const { error } = await sb.auth.signInWithPassword({ email: toEmail($("inEmail").value), password: $("inPass").value });
    if (error) { $("loginErr").textContent = error.status === 429 ? "Trop d'essais : réessaie dans quelques minutes." : "Identifiant ou mot de passe incorrect."; return; }
    $("inPass").value = ""; $("loginModal").classList.add("hidden");
    await refreshAdmin();
    if (isAdmin) refreshInscriptions();
    toast(isAdmin ? "Connecté en admin" : "Ce compte n'est pas admin du tournoi");
  });

  // ---------- survol d'un participant : il s'allume dans le bracket ----------
  const clearHl = () => document.querySelectorAll("#bracket .slot.hl").forEach((x) => x.classList.remove("hl"));
  $("participants").addEventListener("mouseover", (e) => {
    const c = e.target.closest(".player"); clearHl();
    if (c && c.dataset.hl) document.querySelectorAll("#bracket .slot").forEach((x) => { if (x.dataset.id === c.dataset.hl) x.classList.add("hl"); });
  });
  $("participants").addEventListener("mouseleave", clearHl);

  // ---------- fond : symboles de cartes qui montent doucement ----------
  (function suits() {
    const box = $("suits"); if (!box || document.body.classList.contains("obs")) return;
    const NS = "http://www.w3.org/2000/svg";
    const shapes = [
      ["-10 -33 20 19", '<path d="M0,-32 C-6,-25 -9,-22 -6,-19 C-4,-17 -1,-18 0,-20 C1,-18 4,-17 6,-19 C9,-22 6,-25 0,-32 Z M-1.5,-20 L-3,-15 L3,-15 L1.5,-20 Z"/>'],
      ["-12 -14 24 21", '<path d="M0,6 C-9,-1 -12,-6 -9,-10 C-6,-13 -2,-12 0,-8 C2,-12 6,-13 9,-10 C12,-6 9,-1 0,6 Z"/>'],
      ["-10 -13 20 26", '<path d="M0,-12 L9,0 L0,12 L-9,0 Z"/>'],
      ["-10 -11 20 22", '<circle cx="0" cy="-6" r="4.5"/><circle cx="-5" cy="1" r="4.5"/><circle cx="5" cy="1" r="4.5"/><path d="M-1.5,1 L-3,10 L3,10 L1.5,1 Z"/>']
    ];
    const colors = ["#B98CFF", "#8A5CF6", "#F2A65A", "#FFFFFF"];
    const n = window.innerWidth < 700 ? 12 : 22;
    for (let k = 0; k < n; k++) {
      const [vb, inner] = shapes[k % shapes.length];
      const sp = el("span", "suit");
      const size = 14 + Math.random() * 30, dur = 22 + Math.random() * 26;
      sp.style.left = (Math.random() * 100).toFixed(1) + "%";
      sp.style.width = sp.style.height = size.toFixed(0) + "px";
      sp.style.animationDuration = dur.toFixed(1) + "s";
      sp.style.animationDelay = (-Math.random() * dur).toFixed(1) + "s";
      sp.style.setProperty("--o", (0.06 + Math.random() * 0.12).toFixed(2));
      sp.style.setProperty("--r", ((Math.random() < 0.5 ? -1 : 1) * (90 + Math.random() * 270)).toFixed(0) + "deg");
      const svg = document.createElementNS(NS, "svg"); svg.setAttribute("viewBox", vb); svg.setAttribute("fill", colors[k % colors.length]);
      svg.innerHTML = inner;   // formes fixes écrites ici, aucune donnée externe
      sp.append(svg); box.append(sp);
    }
  })();

  // ---------- démarrage ----------
  (async () => {
    $("demoBar").classList.toggle("hidden", !DEMO || document.body.classList.contains("obs"));
    const s = await store.load(); if (checkVersion(s)) return; if (s) state = Object.assign(EMPTY(), s);
    await refreshAdmin();
    await refreshInscriptions();
    store.subscribeInscriptions(refreshInscriptions);
    store.subscribe((s2) => {
      if (!s2 || checkVersion(s2)) return;
      state = Object.assign(EMPTY(), s2);
      render();
    });
    if (!DEMO) sb.auth.onAuthStateChange(() => refreshAdmin());
  })();
})();
