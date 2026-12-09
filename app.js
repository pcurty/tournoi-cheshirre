'use strict';
(() => {
  // ---------- outils ----------
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const uid = () => Math.random().toString(36).slice(2, 10);
  const params = new URLSearchParams(location.search);
  if (params.has("obs")) document.body.classList.add("obs");
  let toastT;
  const toast = (msg) => { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), 2200); };

  const EMPTY = () => ({ titre: "Tournoi Brawlhalla", date: "", statut: "inscriptions", joueurs: [], rounds: [], live: null, mode: "1v1", bo: 3 });

  // ---------- rangs Brawlhalla (ranked 1v1) ----------
  const RANKS = [[2000, "Diamant", "diamond"], [1680, "Platine", "plat"], [1390, "Or", "gold"], [1130, "Argent", "silver"], [910, "Bronze", "bronze"], [0, "Étain", "tin"]];
  const rankOf = (elo) => { if (elo === null || elo === undefined || elo === "") return null; const v = +elo; return isNaN(v) ? null : RANKS.find((r) => v >= r[0]); };
  const rankBadge = (elo) => { const r = rankOf(elo); if (!r) return null; const b = el("span", "rank r-" + r[2], r[1]); b.title = `${r[1]} · ${elo} élo`; return b; };
  const DISCORD_RE = /^[a-z0-9_.]{2,32}$/;
  const teamSize = () => ({ "2v2": 2, "3v3": 3 }[state.mode] || 1);
  const MEMBRE_RE = /^[A-Za-z0-9À-ÿ _.\-]{2,32}$/;
  const parseMembres = (v) => (v || "").split(",").map((x) => x.trim()).filter(Boolean);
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
    const ids = state.joueurs.map((j) => j.id);
    const shuffle = mode === "hasard";
    if (!shuffle) { const elo = (id) => +((state.joueurs.find((j) => j.id === id) || {}).elo) || 0; ids.sort((x, y) => elo(y) - elo(x)); }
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
    const exists = new Set(state.joueurs.map((j) => j.id));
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
  const nameOf = (id) => (state.joueurs.find((j) => j.id === id) || {}).nom || "";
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
    const n = state.joueurs.length;
    const team = teamSize() > 1, unit = team ? "équipe" : "joueur";
    $("countText").textContent = n + " " + unit + (n > 1 ? "s" : "");
    $("formatText").textContent = `${state.mode || "1v1"} · BO${state.bo || 1}`;
    document.body.classList.toggle("team", team);
    $("lblPseudo").textContent = team ? "Nom de l'équipe" : "Pseudo Brawlhalla";
    $("inPseudo").placeholder = team ? "Le nom de ton équipe" : "Ton pseudo en jeu";
    $("lblElo").textContent = state.mode === "2v2" ? "Élo (ranked 2v2 de l'équipe)" : state.mode === "3v3" ? "Élo moyen de l'équipe" : "Élo (ranked 1v1)";
    $("lblMembres").textContent = `Pseudos des ${teamSize()} joueurs de l'équipe (séparés par des virgules)`;
    $("inMembres").placeholder = teamSize() === 3 ? "ex : Joueur1, Joueur2, Joueur3" : "ex : Joueur1, Joueur2";
    $("inMembres").required = team;
    $("inNewPlayer").placeholder = team ? "Nom de l'équipe" : "Pseudo du joueur";

    // participants
    const eliminated = new Set();
    state.rounds.forEach((round) => round.forEach((m) => { if (m.w && m.a && m.b) eliminated.add(m.w === m.a ? m.b : m.a); }));
    const grid = $("playerGrid"); grid.replaceChildren();
    if (!n) { const p0 = el("p", "empty", "Aucun participant pour l'instant."); p0.style.gridColumn = "1 / -1"; grid.append(p0); }
    [...state.joueurs].sort((x, y) => (+y.elo || 0) - (+x.elo || 0)).forEach((j, k) => {
      const d = el("div", "player" + (eliminated.has(j.id) ? " out" : ""));
      const tags = el("span", "tags");
      const rb = rankBadge(j.elo); if (rb) tags.append(rb);
      if (j.elo !== null && j.elo !== undefined && j.elo !== "") tags.append(el("span", "elo", j.elo + " élo"));
      const pw = el("span", "pwrap"); const pn = el("span", "pn", j.nom); pn.title = j.nom; pw.append(pn);
      if (j.membres) { const mb = el("span", "membres", j.membres); mb.title = j.membres; pw.append(mb); }
      d.append(el("span", "n", String(k + 1)), pw, tags);
      grid.append(d);
    });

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
          const s = el("div", "slot");
          const isBye = !pid && (r === 0 || !!(state.rounds[r - 1][2 * i + (side === "a" ? 0 : 1)] || {}).dead);
          if (isBye) s.classList.add("bye"); else if (!pid) s.classList.add("tbd");
          if (pid && m.w) s.classList.add(m.w === pid ? "win" : "lose");
          const played = m.w && m.a && m.b;
          if (showPlacement && r === 0 && !played) {
            const sel = el("select", "slot-sel");
            sel.append(new Option("— exempt / vide —", ""));
            [...state.joueurs].sort((x, y) => x.nom.localeCompare(y.nom)).forEach((j) => sel.append(new Option(j.nom + (j.elo != null && j.elo !== "" ? ` (${j.elo})` : ""), j.id)));
            sel.value = pid || "";
            sel.title = "Placer un joueur (échange s'il est déjà placé ailleurs)";
            sel.addEventListener("click", (e) => e.stopPropagation());
            sel.addEventListener("change", () => placePlayer(i, side, sel.value));
            s.append(sel);
          } else {
            s.append(el("span", "name", pid ? nameOf(pid) : isBye ? "— exempt —" : "À déterminer"));
          }
          if (pid) { const j = state.joueurs.find((x) => x.id === pid); if (j && j.membres) s.title = j.membres; }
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

    // champion
    const final = state.rounds.length ? state.rounds[total - 1][0] : null;
    $("champion").classList.toggle("hidden", !(final && final.w));
    if (final && final.w) {
      $("championName").textContent = nameOf(final.w);
      const pod = $("podium"); pod.replaceChildren();
      const add = (label, ids) => { ids = ids.filter(Boolean); if (!ids.length) return; const sp = el("span", null, label + " : "); sp.append(el("b", null, ids.map(nameOf).join(", "))); pod.append(sp); };
      const loserOf = (m) => (m && m.w && m.a && m.b ? (m.w === m.a ? m.b : m.a) : null);
      add("2e", [loserOf(final)]);
      if (total >= 2) add("3e", state.rounds[total - 2].map(loserOf));
    }
    if (isAdmin && total) {
      const placed = new Set(); state.rounds[0].forEach((m) => { if (m.a) placed.add(m.a); if (m.b) placed.add(m.b); });
      const rest = state.joueurs.filter((j) => !placed.has(j.id)).map((j) => j.nom);
      $("unplaced").textContent = rest.length ? `Pas encore placés dans le bracket : ${rest.join(", ")}` : "";
    } else $("unplaced").textContent = "";

    // bandeau « match en cours »
    $("liveCard").classList.toggle("hidden", !live);
    if (live) {
      const side = (pid) => { const j = state.joueurs.find((x) => x.id === pid) || {}; const f = document.createDocumentFragment(); f.append(el("span", null, j.nom || "?")); const rb = rankBadge(j.elo); if (rb) f.append(rb); return f; };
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
        else { state.joueurs.push({ id: "i_" + ins.id, nom: ins.pseudo, elo: ins.elo, membres: ins.membres || "" }); commit(); }
        await store.setInscription(ins.id, "valide"); refreshInscriptions();
      });
      const no = el("button", "btn danger small", "✕");
      no.title = "Refuser";
      no.addEventListener("click", async () => { await store.deleteInscription(ins.id); refreshInscriptions(); });
      if (ins.membres) { name.textContent = `${ins.pseudo} (${ins.membres})`; name.title = name.textContent; }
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
    let membres = "";
    if (teamSize() > 1) {
      const ms = parseMembres($("inMembres").value);
      if (ms.length !== teamSize() || !ms.every((x) => MEMBRE_RE.test(x))) { msg.textContent = `Indique les ${teamSize()} pseudos de l'équipe, séparés par des virgules.`; return; }
      membres = ms.join(", ");
    }
    if (state.joueurs.some((j) => j.nom.toLowerCase() === pseudo.toLowerCase())) { msg.textContent = "Ce nom est déjà inscrit."; return; }
    const btn = $("signupForm").querySelector("button"); btn.disabled = true;
    const r = await store.addInscription(pseudo, elo, discord, membres);
    btn.disabled = false;
    if (r === "ok") { msg.textContent = `Merci ${pseudo} ! Ton inscription est en attente de validation.`; msg.className = "hint ok"; $("signupForm").reset(); $("eloRank").replaceChildren(); refreshInscriptions(); }
    else if (r === "discord") msg.textContent = "Pseudo Discord invalide : ton nom d'utilisateur (minuscules, chiffres, « _ » et « . »).";
    else if (r === "equipe") msg.textContent = `Indique les ${teamSize()} pseudos de l'équipe, séparés par des virgules.`;
    else if (r === "doublon") msg.textContent = "Ce nom est déjà inscrit ou en attente.";
    else if (r === "spam") msg.textContent = "Beaucoup d'inscriptions en même temps : réessaie dans une minute.";
    else msg.textContent = "Inscription impossible pour le moment (inscriptions fermées ?).";
  });

  // ---------- panneau admin ----------
  function renderAdmin(onlyList) {
    if (!isAdmin) return;
    if (onlyList && $("editList").contains(document.activeElement)) return;
    if (document.activeElement !== $("inTitle")) $("inTitle").value = state.titre || "";
    if (document.activeElement !== $("inDate")) $("inDate").value = state.date || "";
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
        if (state.rounds.length && !confirm(`Retirer ${j.nom} ? Il disparaîtra aussi du bracket.`)) return;
        state.joueurs = state.joueurs.filter((x) => x.id !== j.id); rebuild(); commit();
        if (typeof j.id === "string" && j.id.startsWith("i_")) store.deleteInscription(j.id.slice(2)).then(refreshInscriptions);
      });
      const dc = discordOfPlayer(j);
      const dcs = el("span", "dc", dc ? "@" + dc : ""); dcs.title = dc ? "Discord : " + dc : "";
      const items = [el("span", "n", String(k + 1)), inp];
      if (teamSize() > 1) {
        const mi = el("input", "in"); mi.value = j.membres || ""; mi.maxLength = 120; mi.placeholder = "joueurs";
        mi.addEventListener("change", () => { j.membres = parseMembres(mi.value).join(", "); commit(); });
        items.push(mi);
      }
      row.append(...items, dcs, eloIn, del);
      list.append(row);
    });
  }
  function addPlayer() {
    const v = $("inNewPlayer").value.trim(); if (!v) return;
    if (state.joueurs.some((j) => j.nom.toLowerCase() === v.toLowerCase())) { toast("Ce pseudo est déjà inscrit"); return; }
    const e = parseInt($("inNewElo").value, 10);
    const mb = teamSize() > 1 ? parseMembres($("inNewMembres").value).join(", ") : "";
    state.joueurs.push({ id: uid(), nom: v, elo: isNaN(e) ? null : e, membres: mb }); $("inNewPlayer").value = ""; $("inNewElo").value = ""; $("inNewMembres").value = "";
    if (state.rounds.length) toast("Joueur ajouté. Regénère le bracket pour l'y placer.");
    commit(); $("inNewPlayer").focus();
  }

  let saving = Promise.resolve();
  function commit() { render(); const snap = JSON.parse(JSON.stringify(state)); saving = saving.then(() => store.save(snap)); }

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
  document.querySelectorAll("[data-mode]").forEach((b) => b.addEventListener("click", () => {
    if (b.dataset.mode === (state.mode || "1v1")) return;
    if ((state.joueurs.length || inscriptions.length) && !confirm("Changer de mode alors qu'il y a déjà des inscrits ? Fais « Nouveau tournoi » si les inscriptions ne correspondent plus.")) return;
    state.mode = b.dataset.mode; commit();
  }));
  document.querySelectorAll("[data-bo]").forEach((b) => b.addEventListener("click", () => { state.bo = +b.dataset.bo; commit(); }));
  document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => { state.statut = b.dataset.status; commit(); }));
  $("btnPlacement").onclick = () => { placementMode = !placementMode; render(); };
  $("btnGenerate").onclick = () => {
    if (state.joueurs.length < 2) { toast("Il faut au moins 2 joueurs"); return; }
    const played = state.rounds.some((r) => r.some((m) => m.w && m.a && m.b));
    if (played && !confirm("Des résultats existent déjà. Regénérer le bracket les effacera. Continuer ?")) return;
    const mode = (document.querySelector('input[name="seed"]:checked') || {}).value || "elo";
    generate(mode);
    placementMode = mode === "manuel";
    state.live = null;
    if (state.statut === "inscriptions") state.statut = "en_cours";
    commit(); toast("Bracket généré");
  };
  $("btnResetResults").onclick = () => {
    if (!confirm("Effacer tous les résultats et scores ?")) return;
    state.rounds.forEach((r) => r.forEach((m) => { m.w = null; m.sa = ""; m.sb = ""; })); state.live = null; rebuild(); commit();
  };
  $("btnClearBracket").onclick = () => { if (confirm("Supprimer le bracket ? Les participants sont conservés.")) { state.rounds = []; state.live = null; commit(); } };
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

  // ---------- démarrage ----------
  (async () => {
    $("demoBar").classList.toggle("hidden", !DEMO || document.body.classList.contains("obs"));
    const s = await store.load(); if (s) state = Object.assign(EMPTY(), s);
    await refreshAdmin();
    await refreshInscriptions();
    store.subscribeInscriptions(refreshInscriptions);
    store.subscribe((s2) => {
      if (!s2) return;
      state = Object.assign(EMPTY(), s2);
      render();
    });
    if (!DEMO) sb.auth.onAuthStateChange(() => refreshAdmin());
  })();
})();
