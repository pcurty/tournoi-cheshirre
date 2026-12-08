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

  const EMPTY = () => ({ titre: "Tournoi Brawlhalla", date: "", statut: "inscriptions", joueurs: [], rounds: [] });
  let state = EMPTY();
  let isAdmin = false;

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
      const { error } = await sb.from("tournoi").update({ data: s, updated_at: new Date().toISOString() }).eq("id", 1);
      if (error) { console.error(error); toast("Enregistrement refusé : es-tu bien connecté en admin ?"); return false; }
      return true;
    },
    // --- inscriptions publiques ---
    async listInscriptions() {
      if (DEMO) { try { return JSON.parse(localStorage.getItem("cheshirre_inscriptions")) || []; } catch { return []; } }
      const { data, error } = await sb.from("inscriptions").select("id,pseudo,elo,statut,created_at").order("created_at");
      if (error) { console.error(error); return []; }
      return data;
    },
    async addInscription(pseudo, elo) {
      if (DEMO) {
        const l = await store.listInscriptions();
        if (l.some((x) => x.pseudo.toLowerCase() === pseudo.toLowerCase() && x.statut !== "refuse")) return "doublon";
        l.push({ id: uid(), pseudo, elo, statut: "en_attente", created_at: new Date().toISOString() });
        localStorage.setItem("cheshirre_inscriptions", JSON.stringify(l)); return "ok";
      }
      const { error } = await sb.from("inscriptions").insert({ pseudo, elo });
      if (!error) return "ok";
      if (error.code === "23505") return "doublon";
      if ((error.message || "").startsWith("Trop")) return "spam";
      console.error(error); return "refus";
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
    const order = seedOrder(size).map((s) => ids[s - 1] ?? null);
    const rounds = [];
    const first = [];
    for (let i = 0; i < size; i += 2) first.push({ a: order[i], b: order[i + 1], w: null, sa: "", sb: "" });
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
        const byeA = r === 0 && !m.a, byeB = r === 0 && !m.b;
        if (byeA && m.b) m.w = m.b;                 // passe directement (adversaire absent)
        else if (byeB && m.a) m.w = m.a;
        else if (m.w && m.w !== m.a && m.w !== m.b) m.w = null;
        if (!m.a || !m.b) { if (!(r === 0 && (byeA || byeB))) m.w = null; }
      });
    }
  }
  function setWinner(r, i, pid) {
    const m = state.rounds[r][i];
    if (!m.a || !m.b) return;
    m.w = m.w === pid ? null : pid;
    rebuild();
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
    $("countText").textContent = n + (n > 1 ? " joueurs" : " joueur");

    // participants
    const eliminated = new Set();
    state.rounds.forEach((round) => round.forEach((m) => { if (m.w && m.a && m.b) eliminated.add(m.w === m.a ? m.b : m.a); }));
    const grid = $("playerGrid"); grid.replaceChildren();
    if (!n) { const p0 = el("p", "empty", "Aucun participant pour l'instant."); p0.style.gridColumn = "1 / -1"; grid.append(p0); }
    [...state.joueurs].sort((x, y) => (+y.elo || 0) - (+x.elo || 0)).forEach((j, k) => {
      const d = el("div", "player" + (eliminated.has(j.id) ? " out" : ""));
      d.append(el("span", "n", String(k + 1)), el("span", null, j.nom));
      if (j.elo) d.append(el("span", "elo", j.elo + " élo"));
      grid.append(d);
    });

    // bracket
    const B = $("bracket"); B.replaceChildren();
    $("bracketEmpty").classList.toggle("hidden", state.rounds.length > 0);
    const total = state.rounds.length;
    state.rounds.forEach((round, r) => {
      const col = el("div", "round");
      col.append(el("h3", null, roundName(r, total)));
      const list = el("div", "matches");
      round.forEach((m, i) => {
        const box = el("div", "match" + (r === total - 1 ? " final" : ""));
        [["a", "sa"], ["b", "sb"]].forEach(([side, sk]) => {
          const pid = m[side];
          const s = el("div", "slot");
          const isBye = r === 0 && !pid;
          if (isBye) s.classList.add("bye"); else if (!pid) s.classList.add("tbd");
          if (pid && m.w) s.classList.add(m.w === pid ? "win" : "lose");
          s.append(el("span", "name", pid ? nameOf(pid) : isBye ? "— exempt —" : "À déterminer"));
          if (isAdmin && pid && m.a && m.b) {
            s.classList.add("pickable");
            s.title = "Clique pour désigner le gagnant";
            s.addEventListener("click", (e) => { if (e.target.tagName !== "INPUT") setWinner(r, i, pid); });
            const inp = el("input", "score-in"); inp.value = m[sk] || ""; inp.maxLength = 3; inp.placeholder = "-";
            inp.addEventListener("change", () => { m[sk] = inp.value.trim(); commit(); });
            s.append(inp);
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
    if (final && final.w) $("championName").textContent = nameOf(final.w);

    const open = state.statut === "inscriptions";
    $("signupCard").classList.toggle("hidden", !open);
    $("signupClosed").classList.toggle("hidden", open || state.statut === "termine");
    renderPending();
    renderAdmin();
  }

  // ---------- inscriptions ----------
  let inscriptions = [];
  async function refreshInscriptions() { inscriptions = await store.listInscriptions(); renderPending(); }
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
      no.addEventListener("click", async () => { await store.setInscription(ins.id, "refuse"); refreshInscriptions(); });
      row.append(name, el("span", "elo", (ins.elo ?? "?") + " élo"), ok, no);
      list.append(row);
    });
  }
  $("signupForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const pseudo = $("inPseudo").value.trim(), elo = parseInt($("inElo").value, 10);
    const msg = $("signupMsg"); msg.className = "hint";
    if (pseudo.length < 2 || isNaN(elo) || elo < 0 || elo > 4000) { msg.textContent = "Vérifie ton pseudo et ton élo (entre 0 et 4000)."; return; }
    if (!/^[A-Za-z0-9À-ÿ _.\-]+$/.test(pseudo)) { msg.textContent = "Pseudo : lettres, chiffres, espaces, « _ », « . » et « - » uniquement."; return; }
    if (state.joueurs.some((j) => j.nom.toLowerCase() === pseudo.toLowerCase())) { msg.textContent = "Ce pseudo est déjà inscrit."; return; }
    const r = await store.addInscription(pseudo, elo);
    if (r === "ok") { msg.textContent = `Merci ${pseudo} ! Ton inscription est en attente de validation.`; msg.className = "hint ok"; $("signupForm").reset(); refreshInscriptions(); }
    else if (r === "doublon") msg.textContent = "Ce pseudo est déjà inscrit ou en attente.";
    else if (r === "spam") msg.textContent = "Beaucoup d'inscriptions en même temps : réessaie dans une minute.";
    else msg.textContent = "Inscription impossible pour le moment (inscriptions fermées ?).";
  });

  // ---------- panneau admin ----------
  function renderAdmin() {
    if (!isAdmin) return;
    if (document.activeElement !== $("inTitle")) $("inTitle").value = state.titre || "";
    if (document.activeElement !== $("inDate")) $("inDate").value = state.date || "";
    document.querySelectorAll("[data-status]").forEach((b) => b.classList.toggle("primary", b.dataset.status === state.statut));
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
      });
      row.append(el("span", "n", String(k + 1)), inp, eloIn, del);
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
  $("inNewPlayer").addEventListener("keydown", (e) => { if (e.key === "Enter") addPlayer(); });
  $("inTitle").addEventListener("change", (e) => { state.titre = e.target.value.trim() || "Tournoi Brawlhalla"; commit(); });
  $("inDate").addEventListener("change", (e) => { state.date = e.target.value.trim(); commit(); });
  document.querySelectorAll("[data-status]").forEach((b) => b.addEventListener("click", () => { state.statut = b.dataset.status; commit(); }));
  $("btnGenerate").onclick = () => {
    if (state.joueurs.length < 2) { toast("Il faut au moins 2 joueurs"); return; }
    const played = state.rounds.some((r) => r.some((m) => m.w && m.a && m.b));
    if (played && !confirm("Des résultats existent déjà. Regénérer le bracket les effacera. Continuer ?")) return;
    generate((document.querySelector('input[name="seed"]:checked') || {}).value || "elo");
    if (state.statut === "inscriptions") state.statut = "en_cours";
    commit(); toast("Bracket généré");
  };
  $("btnResetResults").onclick = () => {
    if (!confirm("Effacer tous les résultats et scores ?")) return;
    state.rounds.forEach((r) => r.forEach((m) => { m.w = null; m.sa = ""; m.sb = ""; })); rebuild(); commit();
  };
  $("btnClearBracket").onclick = () => { if (confirm("Supprimer le bracket ? Les participants sont conservés.")) { state.rounds = []; commit(); } };
  $("btnLogin").onclick = () => { $("loginModal").classList.remove("hidden"); $("inEmail").focus(); };
  $("btnCancelLogin").onclick = () => $("loginModal").classList.add("hidden");
  $("btnLogout").onclick = async () => { await sb.auth.signOut(); refreshAdmin(); toast("Déconnecté"); };
  $("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault(); $("loginErr").textContent = "";
    const { error } = await sb.auth.signInWithPassword({ email: toEmail($("inEmail").value), password: $("inPass").value });
    if (error) { $("loginErr").textContent = error.status === 429 ? "Trop d'essais : réessaie dans quelques minutes." : "Identifiant ou mot de passe incorrect."; return; }
    $("inPass").value = ""; $("loginModal").classList.add("hidden");
    await refreshAdmin();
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
