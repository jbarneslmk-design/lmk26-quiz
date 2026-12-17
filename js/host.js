(async () => {
  const B = Backend, C = QUIZ_CONFIG, { esc, $, fmt, pick, LETTERS, ordinal, LINES } = NN;
  NN.scenery();
  const app = $("#app");

  const gateJoinUrl = NN.joinUrl();
  // ---------- PIN gate (checked by Neon, not in the page) ----------
  const PINKEY = "nn_host_pin_" + C.gameId;
  const errText = m => /bad_pin/.test(m) ? "Wrong PIN. Try again." : /no_game/.test(m) ? "This quiz hasn't been set up in Neon yet." : /offline/.test(m) ? "No internet connection." : "Couldn't connect: " + m;
  async function tryLogin(pin) { await B.ready; return B.login({ pin }); }
  let saved = sessionStorage.getItem(PINKEY), ok = false;
  if (saved) { try { await tryLogin(saved); ok = true; } catch { sessionStorage.removeItem(PINKEY); } }
  if (!ok) {
    await new Promise(res => {
      app.innerHTML = `<div class="gatewrap">
        <div class="card gatejoin"><h2 class="title sm">PLAYERS: SCAN ME</h2>
          <div class="qr">${window.NNQR ? NNQR.svg(gateJoinUrl) : ""}</div>
          <p class="url">${esc(gateJoinUrl.replace(/^https?:\/\//, ""))}</p></div>
        <div class="card gate">
        <h1 class="logo sm">HOST</h1>
        <p>Enter the host PIN</p>
        <input id="pin" class="big-input" type="password" inputmode="numeric" autocomplete="off" />
        <button id="go" class="btn primary">Unlock</button>
        <p id="err" class="muted"></p></div></div>`;
      const go = async () => {
        const pin = $("#pin").value.trim(); if (!pin) return;
        $("#go").disabled = true; $("#err").textContent = "Checking…";
        try { await tryLogin(pin); sessionStorage.setItem(PINKEY, pin); res(); }
        catch (e) { $("#err").textContent = errText(e.message); $("#go").disabled = false; }
      };
      $("#go").onclick = go;
      $("#pin").onkeydown = e => { if (e.key === "Enter") go(); };
      $("#pin").focus();
    });
  }
  app.innerHTML = `<div class="card center"><p>Loading the quiz…</p></div>`;

  // ---------- quiz source ----------
  // Questions live in Neon behind the host PIN (never in the public site).
  // A local js/questions.js (rehearsal only) is uploaded the first time if Neon has none.
  let QUIZ = null, QSRC = "none";
  try { QUIZ = await B.hostGetQuiz(); if (QUIZ) QSRC = "db"; } catch { }
  if (!QUIZ && window.QUIZ) {
    QUIZ = window.QUIZ; QSRC = "file";
    try { await B.hostPutQuiz(QUIZ); QSRC = "db"; } catch { }
  }
  const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // Question plan = your questions, with each drawing round's guess-the-drawing questions
  // slotted in after that round (spread out, or all together), before the next drawing round.
  // The running order starts with a 30-second self-portrait round (unless switched off in setup);
  // those portraits become everyone's picture on the leaderboard, podium and awards.
  let baseCache = null, baseFor = null;
  function baseQs() {
    const qs = (QUIZ && QUIZ.questions) || [];
    if (baseFor === QUIZ && baseCache) return baseCache;
    baseFor = QUIZ;
    const wantPortrait = QUIZ && QUIZ.portraitRound !== false && !qs.some(q => q.type === "draw" && q.portrait);
    baseCache = wantPortrait ? [{ type: "draw", portrait: true, round: "Self-portraits", text: "Self-portraits", duration: QUIZ.portraitSeconds || 30 }, ...qs] : qs;
    return baseCache;
  }
  const markers = () => baseQs().filter(q => q.type === "draw");
  const portraitRound = () => markers().findIndex(m => m.portrait);
  const portraitOf = pid => { const r = portraitRound(); return r < 0 ? null : (((D[r] || {})[pid]) || {}).img || null; };
  const av = (pid, cls) => NN.avatar(portraitOf(pid), nameOf(pid), cls);
  const roundOf = q => markers().indexOf(q);
  function placeDraws(seg, dq, marker) {
    if (!dq || !dq.length) return seg;
    // a voted round's drawings are always guessed straight after it
    const place = voteRound(marker) ? "after" : (QUIZ.drawing && QUIZ.drawing.placement) || "spread", n = dq.length, L = seg.length;
    if (place === "after" || !L) return [...dq, ...seg];
    const out = []; let used = 0;
    for (let j = 0; j < L; j++) { const upto = Math.round(((j + 1) * n) / L); out.push(...dq.slice(used, upto)); used = upto; out.push(seg[j]); }
    return out;
  }
  function Q() {
    const base = baseQs(), out = [];
    let r = -1, k = 0, seg = [], marker = null;
    const flush = () => { out.push(...(r < 0 ? seg : placeDraws(seg, DQ && DQ[r], marker))); seg = []; };
    for (const q of base) {
      if (q.type === "draw") { flush(); out.push(q); r = k++; marker = q; } else seg.push(q);
    }
    flush();
    return spreadAsks(out);
  }
  // "Who said it?": an ask question (everyone types an answer) is a marker, like a drawing round.
  // Once it closes, a few answers become "Who said this?" questions, spread through the rest of
  // the quiz: each goes just before an ordinary question after it (never straight after the ask,
  // never after the last question). Placing them by the ordinary questions only keeps every index
  // up to the current question the same when later rounds add their own questions.
  // a "board" item (Leaderboard) is a step too: it shows the standings at that point in the quiz
  const isMarker = q => !!q && (q.type === "draw" || q.type === "ask" || q.type === "survey" || q.type === "board");
  // a "survey" (Most & least) works the same way: everyone types a number, and it comes back as
  // "Who said the most?" and "Who said the least?"
  const askMarkers = () => baseQs().filter(q => q.type === "ask" || q.type === "survey");
  function spreadAsks(list) {
    let out = list;
    askMarkers().forEach((m, k) => {
      const wq = WQ && WQ[k], at = out.indexOf(m);
      if (!wq || !wq.length || at < 0) return;
      const head = out.slice(0, at + 1), tail = out.slice(at + 1);
      const slots = tail.map((q, j) => (!isMarker(q) && !q.drawingOf && !q.whoSaid ? j : -1)).filter(j => j >= 0).slice(1);
      if (!slots.length) { out = [...head, ...wq, ...tail]; return; }
      const ins = {}, n = wq.length, L = slots.length; let used = 0;
      for (let j = 0; j < L; j++) { const upto = Math.round(((j + 1) * n) / L); if (upto > used) { ins[slots[j]] = wq.slice(used, upto); used = upto; } }
      out = [...head, ...tail.flatMap((q, j) => [...(ins[j] || []), q])];
    });
    return out;
  }
  const realQs = () => Q().filter(q => !isMarker(q));
  const qnum = i => Q().slice(0, i + 1).filter(q => !isMarker(q)).length;

  // ---------- live data ----------
  let REV = null, BOARD = null, menuOpen = false, D = {}, DQ = {}, ASG = {}, VOTE = {}, WQ = {}, S = { phase: "lobby" }, P = {}, A = {}, R = {}, SC = {}, F = null, connected = true, answersUnsub = null, answersQ = null;

  function watchAnswers() {
    if (S.q === answersQ) return;
    answersUnsub && answersUnsub();
    answersQ = S.q;
    A = {};
    if (S.q == null) return;
    answersUnsub = B.on("answers/" + S.q, v => { A = v || {}; render(); maybeAutoClose(); });
  }

  const players = () => Object.entries(P).map(([id, p]) => ({ id, ...p })).sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));
  const nameOf = id => (P[id] && P[id].name) || (SC[id] && SC[id].name) || "Someone";
  // who is drawing in the drawing round on now: everyone, or a voted round's chosen few
  const drawingPlayers = () => { const q = Q()[S.q]; if (!voteRound(q)) return players();
    const mine = ASG[roundOf(q)] || {}; return players().filter(p => mine[p.id]); };

  // ---------- shared sound cues: every phone plays them at `at` on the shared clock ----------
  const LEAD = 1200;
  const cue = (name, extra = {}) => B.set("fx", { n: Math.random().toString(36).slice(2, 10), name, at: B.now() + LEAD, ...extra }).catch(() => { });

  // ---------- actions ----------
  async function goQuestion(i) {
    const q = Q()[i];
    if (q.type === "draw") return voteRound(q) ? startVote(i) : startDraw(i);
    if (q.type === "ask" || q.type === "survey") return startAsk(i);
    if (q.type === "board") return startBoard(i);
    const dur = q.duration || QUIZ.defaultDuration || 30;
    await B.set("current", {
      index: i, num: qnum(i), total: realQs().length, type: q.type, text: q.text,
      quip: q.quip || null,
      drawingOf: q.drawingOf || null, drawRound: q.drawRound ?? null, artist: q.artist || null, drawMode: q.drawMode || null,
      whoSaid: !!q.whoSaid, survey: !!q.survey, quote: q.quote || null, asked: q.asked || null,
      options: q.type === "choice" ? q.options : null,
      unit: q.unit || null, image: q.image || null, round: q.round || null, double: !!q.double
    });
    await B.set("state", { phase: "question", q: i, endsAt: B.now() + dur * 1000, duration: dur });
    cue("start");
  }
  // closing early (everyone's in, or Stop pressed) gets a chime; running out of time is
  // played by each phone itself at the deadline
  const closeQ = () => { if (S.endsAt && B.now() < S.endsAt - 400) cue("allin"); return B.update("state", { phase: "closed", closedAt: B.now() }); };

  // ---------- Leaderboard: only where the quiz has a Leaderboard step ----------
  // The arrows show how far each person has moved since the last leaderboard (or since the start).
  async function startBoard(i) {
    const q = Q()[i], last = (await B.get("board")) || null;
    const sc = (await B.get("scores")) || {}, ranks = {};
    for (const pid in sc) ranks[pid] = sc[pid].rank;
    await B.set("board", { index: i, ranks, since: (last && last.index < i && last.ranks) || {}, after: qnum(i) });
    await B.set("current", { index: i, type: "board", text: q.text || "Leaderboard", round: q.round || null, total: realQs().length });
    await B.set("state", { phase: "board", q: i });
    cue("board");
  }
  const moved = (pid, rank) => { const was = BOARD && BOARD.index === S.q && BOARD.since && BOARD.since[pid]; return was ? was - rank : 0; };
  // after a question: straight on to the next step, or the final results after the last one
  const goOn = () => (S.q + 1 < Q().length ? goQuestion(S.q + 1) : startFinal());

  // ---------- "Who said it?" ----------
  // The ask is an ordinary open question whose answers are short texts (the database's
  // answer-once rule and size limit cover it), at the ask marker's own index.
  async function startAsk(i) {
    const q = Q()[i], survey = q.type === "survey", dur = q.duration || (survey ? 30 : 45);
    await B.remove("answers/" + i);
    await B.set("current", { index: i, type: q.type, text: q.text, quip: q.quip || null, unit: q.unit || null, round: q.round || null, total: realQs().length });
    await B.set("state", { phase: "question", q: i, ask: true, survey, endsAt: B.now() + dur * 1000, duration: dur });
    cue("start");
  }
  // a few answers, picked at random, each become "Who said this?" with the person and 3 others;
  // the person can't answer their own and gets points for everyone they fool
  async function buildAskQs() {
    const i = S.q, m = Q()[i], k = askMarkers().indexOf(m);
    const ans = (await B.get("answers/" + i)) || {};
    if (m.type === "survey") return finishAsk(k, surveyQs(m, ans), Object.values(ans).filter(a => a && typeof a.v === "number").length);
    const said = Object.entries(ans).map(([pid, a]) => [pid, String((a && a.v) || "").trim()]).filter(([pid, v]) => v && P[pid]);
    const list = players().length < 2 ? [] : shuffle(said).slice(0, m.picks || 5).map(([pid, v]) => {
      const name = nameOf(pid), options = shuffle([name, ...shuffle(players().filter(p => p.id !== pid)).slice(0, 3).map(p => p.name)]);
      return { type: "choice", whoSaid: true, drawMode: "who", artist: pid, quote: v, asked: m.text, round: m.round || null,
        text: pick(["Who said this?", "Whose answer is this?", "Who wrote this?"]), options, answer: options.indexOf(name), duration: m.guessDuration || 20 };
    });
    return finishAsk(k, list, said.length);
  }
  async function finishAsk(k, list, count) {
    WQ = Object.assign({}, WQ, { [k]: list });
    await B.set("wq/" + k, list);
    await B.update("state", { phase: "asked", count });
    cue("reveal");
  }
  // Most & least: "Who said the most?" and "Who said the least?", each with the same 4 names: the
  // highest, the lowest and 2 others (never anyone tied with the highest or lowest, so only one
  // option is right). A tie for highest or lowest is settled at random. Each reveal only names
  // its own answer, so the first doesn't give the second away.
  function surveyQs(m, ans) {
    const said = Object.entries(ans).filter(([pid, a]) => P[pid] && a && typeof a.v === "number").map(([pid, a]) => ({ pid, v: a.v }));
    if (said.length < 2) return [];
    const hi = Math.max(...said.map(x => x.v)), lo = Math.min(...said.map(x => x.v));
    if (hi === lo) return [];
    const top = shuffle(said.filter(x => x.v === hi))[0].pid, bottom = shuffle(said.filter(x => x.v === lo))[0].pid;
    const tied = new Set(said.filter(x => x.v === hi || x.v === lo).map(x => x.pid));
    const middle = shuffle(said.filter(x => !tied.has(x.pid)).map(x => x.pid));
    const quiet = shuffle(players().map(p => p.id).filter(id => !tied.has(id) && !middle.includes(id)));
    const others = [...middle, ...quiet].slice(0, 2), unit = m.unit ? " " + m.unit : "";
    const avg = said.reduce((a, x) => a + x.v, 0) / said.length;
    const make = most => {
      const ids = shuffle([top, bottom, ...others]), who = most ? top : bottom;
      return { type: "choice", survey: true, asked: m.text, round: m.round || null, options: ids.map(nameOf), answer: ids.indexOf(who), duration: m.guessDuration || 20,
        text: (most ? m.most : m.least) || (most ? "Who said the highest number?" : "Who said the lowest number?"),
        funFact: `${nameOf(who)} said ${fmt(most ? hi : lo)}${unit}, the ${most ? "most" : "least"} in the room. The room average was ${fmt(Math.round(avg * 10) / 10)}${unit}.` };
    };
    return [make(true), make(false)];
  }
  // every answer to every ask, for the end of the night
  async function allSaid() {
    const out = [];
    for (const m of askMarkers()) {
      const i = Q().indexOf(m); if (i < 0) continue;
      const ans = (await B.get("answers/" + i)) || {};
      const rows = m.type === "survey"
        ? Object.entries(ans).filter(([, a]) => a && typeof a.v === "number").sort((a, b) => b[1].v - a[1].v).map(([pid, a]) => ({ pid, name: nameOf(pid), v: fmt(a.v) + (m.unit ? " " + m.unit : "") }))
        : Object.entries(ans).map(([pid, a]) => ({ pid, name: nameOf(pid), v: String((a && a.v) || "").trim() })).filter(r => r.v);
      if (rows.length) out.push({ text: m.text, rows });
    }
    return out;
  }

  // ---------- drawing rounds (each has its own prompts, drawings and questions) ----------
  const DCFG = () => QUIZ.drawing || {};
  // "vote" (the default): everyone votes, the top few draw, and everyone else guesses each drawing
  // straight after. "everyone": every player draws. Self-portraits are always everyone.
  // Called from Q() (via placeDraws) before QUIZ is set, so it guards for that.
  function voteRound(q) { return !!(QUIZ && q && q.type === "draw" && !q.portrait && ((QUIZ.drawing || {}).pick || "vote") === "vote"); }
  const nDrawers = () => Math.max(1, parseInt(DCFG().drawers, 10) || 3);
  const roundLabel = q => { const fun = markers().filter(m => !m.portrait), k = fun.indexOf(q);
    return q.round && !/^drawing round$/i.test(q.round) ? q.round : fun.length > 1 ? `Drawing round ${k + 1}` : "Drawing round"; };
  const drawersOf = r => ((VOTE[r] || {}).drawers || []);
  const namesList = ids => { const n = ids.map(nameOf); return n.length > 1 ? n.slice(0, -1).join(", ") + " and " + n.at(-1) : n[0] || "Nobody"; };
  // The vote is an ordinary open question whose answers are player ids, so the database's
  // answer-once rule covers it with no change to Neon. It sits at the drawing marker's index.
  async function startVote(i) {
    const q = Q()[i], r = roundOf(q), dur = DCFG().voteDuration || 20;
    await B.remove("answers/" + i); await B.remove("vote/" + r);
    await B.set("current", { index: i, type: "vote", drawRound: r, pick: Math.min(nDrawers(), players().length), quip: q.quip || null,
      text: "Who should draw?", round: roundLabel(q), total: realQs().length });
    await B.set("state", { phase: "question", q: i, vote: true, endsAt: B.now() + dur * 1000, duration: dur });
    cue("start");
  }
  // most votes win; ties are settled at random (shuffle first, then a stable sort);
  // nobody's vote for themselves counts
  async function tallyVote() {
    const i = S.q, r = roundOf(Q()[i]);
    const ans = (await B.get("answers/" + i)) || {}, ids = players().map(p => p.id), counts = {};
    ids.forEach(id => (counts[id] = 0));
    for (const [voter, a] of Object.entries(ans)) if (a && counts[a.v] != null && a.v !== voter) counts[a.v]++;
    const drawers = shuffle(ids).sort((a, b) => counts[b] - counts[a]).slice(0, Math.min(nDrawers(), ids.length));
    VOTE = Object.assign({}, VOTE, { [r]: { drawers, counts } });
    await B.set("vote/" + r, { drawers, counts });
    await B.update("state", { phase: "voted" });
    cue("reveal");
  }
  // prompts are "Prompt | look-alike | …": players only ever see the first part
  const parsedPrompts = () => (QUIZ.drawPrompts || []).map(NN.parsePrompt).filter(x => x.p);
  const mainPrompts = () => parsedPrompts().map(x => x.p);
  // wrong answers for "What on earth is this?": the prompt's own look-alikes first, then the
  // closest-sounding other prompts, so the real one doesn't stand out
  function lookalikes(prompt, inPlay) {
    const own = (parsedPrompts().find(x => x.p === prompt) || { like: [] }).like;
    const picked = shuffle(own).slice(0, 3);
    if (picked.length < 3) {
      const pool = [...new Set([...inPlay, ...parsedPrompts().flatMap(x => [x.p, ...x.like])])].filter(x => x !== prompt && !picked.includes(x));
      const ranked = shuffle(pool).map(x => ({ x, s: NN.alike(prompt, x) })).sort((a, b) => b.s - a.s);
      for (const { x } of ranked) { if (picked.length >= 3) break; picked.push(x); }
    }
    return picked;
  }
  const usedPrompts = () => new Set(Object.values(ASG).flatMap(x => Object.values(x || {})).filter(x => x !== NN.PORTRAIT_PROMPT));
  async function startDraw(i) {
    const q = Q()[i], r = roundOf(q);
    const used = usedPrompts(), all = mainPrompts().length ? mainPrompts() : ["A very important meeting"];
    const fresh = shuffle(all.filter(x => !used.has(x))), pool = fresh.length >= players().length ? fresh : [...fresh, ...shuffle(all.filter(x => used.has(x)))];
    const asg = {}, voted = voteRound(q), drawers = voted ? drawersOf(r).filter(id => P[id]) : null;
    (voted ? players().filter(p => drawers.includes(p.id)) : players()).forEach((p, k) => (asg[p.id] = q.portrait ? NN.PORTRAIT_PROMPT : pool[k % pool.length]));
    await B.remove("drawings/" + r); await B.remove("dq/" + r); if (DQ) delete DQ[r];
    await B.set("drawAssign/" + r, asg);
    const dur = q.duration || 90;
    await B.set("current", { index: i, type: "draw", drawRound: r, portrait: !!q.portrait, quip: q.quip || null, text: q.text || "Drawing round", round: q.round || "Drawing round", total: realQs().length,
      drawers: voted ? Object.keys(asg) : null });
    await B.set("state", { phase: "draw", q: i, endsAt: B.now() + dur * 1000, duration: dur });
    cue("draw");
  }
  async function assignLate() {
    if (S.phase !== "draw") return;
    const r = roundOf(Q()[S.q]); if (r < 0 || voteRound(Q()[S.q])) return; // a voted round only has its chosen drawers
    const mine = ASG[r] || {}, missing = players().filter(p => !mine[p.id]);
    if (!missing.length) return;
    const used = usedPrompts(), pool = shuffle(mainPrompts().filter(x => !used.has(x)));
    const upd = {};
    const portrait = markers()[r] && markers()[r].portrait;
    missing.forEach((p, k) => (upd[p.id] = portrait ? NN.PORTRAIT_PROMPT : pool[k] || pick(mainPrompts())));
    await B.update("drawAssign/" + r, upd);
  }
  async function buildDrawQs(r) {
    const d = (await B.get("drawings/" + r)) || {}, asg = (await B.get("drawAssign/" + r)) || {};
    const voted = voteRound(markers()[r]);
    // a voted round: only the chosen drawers' pictures, every one of them, as "What is it?"
    const arts = shuffle(Object.entries(d).filter(([pid, x]) => x && x.img && (!voted || asg[pid])));
    const cfg = DCFG(), mode = voted ? "what" : cfg.mode || "both";
    const inPlay = Object.values(asg).filter(x => x !== NN.PORTRAIT_PROMPT);
    const names = players().map(p => p.name);
    const max = voted ? arts.length : cfg.maxQuestions ?? 10;
    const label = markers().length > 1 ? `Drawing round ${r + 1}` : "Drawing round";
    const list = arts.slice(0, max).map(([pid, x], k) => {
      const prompt = x.prompt || asg[pid] || "?", name = nameOf(pid);
      let m = mode === "both" ? (k % 2 ? "who" : "what") : mode;
      if (m === "who" && names.length < 3) m = "what";
      const decoys = m === "what" ? lookalikes(prompt, inPlay) : shuffle(names.filter(n => n !== name)).slice(0, 3);
      const options = shuffle([m === "what" ? prompt : name, ...decoys]);
      return {
        type: "choice", drawMode: m, drawingOf: pid, drawRound: r, artist: pid, round: label,
        text: m === "what" ? pick(["What on earth is this?", "Name this masterpiece", "What's going on here?", "Explain this to HR"]) : pick(["Who drew this?", "Whose handiwork is this?", "Name the artist"]),
        options, answer: options.indexOf(m === "what" ? prompt : name),
        duration: cfg.guessDuration || 20,
        funFact: `${name} was asked to draw: “${prompt}”`
      };
    });
    DQ = Object.assign({}, DQ || {}, { [r]: list });
    await B.set("dq/" + r, list);
    return list;
  }
  // every drawing from every round, for the gallery
  const allDrawings = () => Object.entries(D || {}).flatMap(([r, byPid]) =>
    Object.entries(byPid || {}).filter(([, d]) => d && d.img).map(([pid, d]) => ({ r: +r, pid, img: d.img, prompt: markers()[r] && markers()[r].portrait ? "Self-portrait" : d.prompt || (ASG[r] || {})[pid] || "" })));

  // Once everyone has answered (or time's up), reveal the answer by itself after a short
  // pause; once everyone has drawn (or time's up), carry on by itself. Reveal → standings →
  // next question stay with the host, so they can tell the story. Setting: autoAdvance.
  const AUTO_PAUSE = 1800;
  const autoOn = () => QUIZ.autoAdvance !== false;
  let autoKey = null;
  function maybeAutoAdvance() {
    if (!autoOn()) return;
    const ph = S.phase, q = S.q, key = ph + ":" + q;
    if ((ph !== "closed" && ph !== "drawdone") || autoKey === key) return;
    autoKey = key;
    const go = async () => {
      if (busy) return setTimeout(go, 400);           // the host is mid-step: try again shortly
      const st = await B.get("state");                  // still where we were? (the host may have pressed the button)
      if (!st || st.phase !== ph || st.q !== q) return;
      next();
    };
    setTimeout(go, ph === "drawdone" ? AUTO_PAUSE + 600 : AUTO_PAUSE);
  }
  function maybeAutoPencils() { // everyone has sent a drawing → pencils down early
    if (S.phase !== "draw" || !autoOn()) return;
    const r = roundOf(Q()[S.q]), dr = D[r] || {}, ps = drawingPlayers();
    if (ps.length && ps.every(p => dr[p.id] && dr[p.id].img) && maybeAutoPencils.q !== S.q) {
      const q = S.q; maybeAutoPencils.q = q;
      setTimeout(() => { if (S.phase === "draw" && S.q === q && !busy) next(); }, 1200);
    }
  }

  function maybeAutoClose() {
    if (S.phase !== "question" || QUIZ.autoCloseWhenAllAnswered === false) return;
    const art = (Q()[S.q] || {}).artist;
    const n = Object.keys(P).filter(id => id !== art).length;
    if (n && Object.keys(A).filter(id => P[id] && id !== art).length >= n && maybeAutoClose.q !== S.q) {
      const q = S.q; maybeAutoClose.q = q;
      setTimeout(() => S.phase === "question" && S.q === q && closeQ(), 1200);
    }
  }

  function score(q, ans, st) {
    // returns {pid: {pts, ok, v, err?, secs?}}
    const out = {}, mult = q.double ? 2 : 1, durMs = st.duration * 1000, grace = 1500;
    const entries = Object.entries(ans || {});
    if (q.type === "choice") {
      for (const [pid, a] of entries) {
        if (pid === q.artist) continue;
        const late = a.at > st.endsAt + grace;
        const ok = a.v === q.answer && !late;
        const left = Math.max(0, Math.min(1, (st.endsAt - a.at) / durMs));
        out[pid] = { v: a.v, ok, secs: Math.max(0, (a.at - (st.endsAt - durMs)) / 1000), pts: ok ? Math.round((500 + 500 * left) * mult) : 0 };
      }
      if (q.artist) out[q.artist] = artistScore(q, out, mult);
    } else {
      const tol = q.tolerance ?? 0.02, zeroAt = q.zeroAt ?? 0.5, base = Math.max(Math.abs(q.answer), 1e-9);
      let best = Infinity;
      for (const [pid, a] of entries) {
        if (a.at > st.endsAt + grace || typeof a.v !== "number") { out[pid] = { v: a.v, ok: false, pts: 0, err: null }; continue; }
        const err = Math.abs(a.v - q.answer) / base;
        best = Math.min(best, err);
        const ok = err <= tol;
        const pts = ok ? 1000 : Math.round(800 * Math.max(0, 1 - err / zeroAt));
        out[pid] = { v: a.v, ok, pts, err };
      }
      for (const pid in out) if (out[pid].err === best) { out[pid].pts += 200; out[pid].bullseye = true; }
      for (const pid in out) out[pid].pts *= mult;
    }
    return out;
  }

  // The person who drew it (or whose answer it is) can't answer, so they score by the share of the
  // room: up to ARTIST_MAX, the same as the best answer to an ordinary question, whether 6 or 25 play.
  // "What is it?": the share of the others who guessed it right. "Who drew / said this?": the share
  // they fooled. A share, not a count, so a bigger room doesn't hand the artist more points.
  const ARTIST_MAX = 1000;
  function artistScore(q, out, mult) {
    const rows = Object.values(out), right = rows.filter(r => r.ok).length, wrong = rows.length - right;
    const others = Math.max(rows.length, Object.keys(P).filter(id => id !== q.artist).length);
    const share = !others ? 0 : (q.drawMode === "what" ? right : wrong) / others;
    return { artist: true, ok: false, v: null, pts: Math.round(ARTIST_MAX * share) * mult, right, wrong, of: others };
  }

  function summarise(q, res) {
    const rows = Object.entries(res).filter(([, r]) => !r.artist).map(([pid, r]) => ({ pid, name: nameOf(pid), ...r }));
    const sum = { answered: rows.length, players: Object.keys(P).length };
    if (q.type === "choice") {
      sum.counts = q.options.map((_, i) => rows.filter(r => r.v === i).length);
      const right = rows.filter(r => r.ok).sort((a, b) => a.secs - b.secs);
      sum.right = right.map(r => ({ name: r.name, secs: +r.secs.toFixed(1) }));
      sum.fastest = right[0] ? { pid: right[0].pid, name: right[0].name, secs: +right[0].secs.toFixed(1) } : null;
    } else {
      const valid = rows.filter(r => r.err != null).sort((a, b) => a.err - b.err);
      sum.closest = valid.slice(0, 3).map(r => ({ name: r.name, v: r.v }));
      const w = valid.at(-1);
      sum.wildest = w && valid.length > 1 ? { pid: w.pid, name: w.name, v: w.v, err: w.err } : null;
      sum.avg = valid.length ? valid.reduce((s, r) => s + r.v, 0) / valid.length : null;
      sum.right = valid.filter(r => r.ok).map(r => ({ name: r.name }));
    }
    if (q.artist) sum.players = Math.max(0, sum.players - 1);
    sum.line = q.type === "number" ? (rows.length && !sum.right.length && Math.random() < .4 ? "Nobody spot on. Close-ish counts though." : "")
      : !rows.length || !sum.right.length ? pick(LINES.nobody)
      : sum.right.length === sum.players && sum.players > 1 ? pick(LINES.everyone) : "";
    return sum;
  }

  function totals(allResults) {
    const t = {};
    const qs = Object.keys(allResults).map(Number).sort((a, b) => a - b);
    for (const pid of new Set([...Object.keys(P), ...Object.keys(SC)])) {
      t[pid] = { name: nameOf(pid), total: 0, correct: 0, streak: 0, best: 0, fastest: 0, answered: 0 };
    }
    for (const qi of qs) {
      const res = allResults[qi] || {};
      let fastest = null;
      for (const pid in t) {
        const r = res[pid];
        if (r && r.artist) { t[pid].total += r.pts; continue; }
        if (r) { t[pid].total += r.pts; t[pid].answered++; }
        if (r && r.ok) { t[pid].correct++; t[pid].streak++; t[pid].best = Math.max(t[pid].best, t[pid].streak); if (r.secs != null && (!fastest || r.secs < fastest.secs)) fastest = { pid, secs: r.secs }; }
        else t[pid].streak = 0;
      }
      if (fastest) t[fastest.pid].fastest++;
    }
    const ranked = Object.entries(t).sort((a, b) => b[1].total - a[1].total);
    ranked.forEach(([pid, s], i) => {
      s.rank = i > 0 && ranked[i - 1][1].total === s.total ? ranked[i - 1][1].rank : i + 1;
      s.prevRank = (SC[pid] && SC[pid].rank) || null;
      s.of = ranked.length;
    });
    return t;
  }

  async function reveal() {
    const i = S.q, q = Q()[i];
    const ans = (await B.get("answers/" + i)) || {};
    const res = score(q, ans, S);
    const all = { ...((await B.get("results")) || {}), [i]: res };
    const sum = summarise(q, res);
    await B.set("results/" + i, res);
    await B.set("scores", totals(all));
    await B.set("reveal", { index: i, type: q.type, answer: q.answer, answerText: q.type === "choice" ? q.options[q.answer] : null, artist: q.artist || null, drawMode: q.drawMode || null, whoSaid: !!q.whoSaid, unit: q.unit || null, funFact: q.funFact || null, sum });
    await B.update("state", { phase: "reveal" });
    cue("reveal");
    backup();
  }

  async function startFinal() {
    const sc = (await B.get("scores")) || {};
    const ranked = Object.entries(sc).sort((a, b) => b[1].total - a[1].total);
    const prizes = QUIZ.prizes || [];
    const podium = ranked.slice(0, 3).map(([pid, s], i) => ({ pid, name: s.name, total: s.total, prize: prizes[i] || null }));
    const awards = [];
    const aw = QUIZ.awards || {};
    if (aw.fastestFinger !== false) {
      const f = ranked.map(([pid, s]) => ({ pid, ...s })).sort((a, b) => b.fastest - a.fastest)[0];
      if (f && f.fastest) awards.push({ title: "Fastest Finger", pid: f.pid, name: f.name, detail: `First correct answer ${f.fastest}× — reflexes of a getaway driver`, prize: aw.fastestFingerPrize || null });
    }
    if (aw.hotStreak !== false) {
      const f = ranked.map(([pid, s]) => ({ pid, ...s })).sort((a, b) => b.best - a.best)[0];
      if (f && f.best >= 3) awards.push({ title: "Hot Streak", pid: f.pid, name: f.name, detail: `${f.best} correct in a row`, prize: aw.hotStreakPrize || null });
    }
    if (aw.wildestGuess !== false) {
      const allRes = (await B.get("results")) || {}, rev = [];
      let worst = null;
      for (const qi in allRes) {
        const q = Q()[qi]; if (!q || q.type !== "number") continue;
        for (const pid in allRes[qi]) { const r = allRes[qi][pid]; if (r.err != null && (!worst || r.err > worst.err)) worst = { pid, err: r.err, v: r.v, q }; }
      }
      if (worst && worst.err > 0.25) awards.push({ title: "Wildest Guess", pid: worst.pid, name: (sc[worst.pid] || {}).name, detail: `Guessed ${fmt(worst.v)} when the answer was ${fmt(worst.q.answer)}${worst.q.unit ? " " + worst.q.unit : ""}`, prize: aw.wildestGuessPrize || null });
    }
    if (aw.pudding !== false && ranked.length > 4) {
      const [pid, s] = ranked.at(-1);
      awards.push({ title: "Christmas Pudding Award", pid, name: s.name, detail: "Last place, first in our hearts", prize: aw.puddingPrize || null });
    }
    await B.set("final", { stage: 0, podium, awards, said: await allSaid() });
    await B.update("state", { phase: "final" });
    cue("final");
    backup();
  }

  let busy = false;
  async function next() {
    if (busy) return;
    busy = true; render();
    try { await step(); } finally { busy = false; render(); maybeAutoAdvance(); }
  }
  async function step() {
    const ph = S.phase || "lobby";
    if (ph === "lobby") return Q().length && goQuestion(0);
    if (ph === "draw") { if (S.endsAt && B.now() < S.endsAt - 400) cue("pencils"); return B.update("state", { phase: "drawdone" }); }
    if (ph === "drawdone") {
      await new Promise(r => setTimeout(r, 1500)); // let last auto-submits land
      if (!Q()[S.q].portrait) await buildDrawQs(roundOf(Q()[S.q]));
      return goOn();
    }
    if (ph === "question") return closeQ();
    if (ph === "closed") return S.vote ? tallyVote() : S.ask ? buildAskQs() : reveal();
    if (ph === "voted") return startDraw(S.q);
    if (ph === "asked" || ph === "reveal" || ph === "board") return goOn();
    if (ph === "final" && F && F.stage < finalMax()) {
      const st = F.stage + 1, pod = F.podium || [];
      await B.update("final", { stage: st });
      // 1 = 3rd place, 2 = 2nd, 3 = the winner, 4 = awards, 5 = gallery
      if (st <= 2) return cue("podium", { pid: (pod[3 - st] || {}).pid || null });
      if (st === 3) return cue("winner", { pid: (pod[0] || {}).pid || null });
      return cue(st === 4 ? "awards" : "gallery");
    }
  }

  // the last stage shows the gallery and every "Who said it?" answer, when there are any, and
  // always the final standings: everyone, highest score first
  const finalMax = () => 5;
  async function backup() {
    try { localStorage.setItem("nn_backup_" + C.gameId, JSON.stringify(await B.get(""))); } catch { }
  }
  function download(name, text, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
  }
  async function exportAll() {
    const tree = await B.get("");
    download(`quiz-${C.gameId}.json`, JSON.stringify(tree, null, 2), "application/json");
    const rows = Object.values((tree && tree.scores) || {}).sort((a, b) => a.rank - b.rank)
      .map(s => [s.rank, `"${String(s.name).replace(/"/g, '""')}"`, s.total, s.correct, s.best, s.fastest].join(","));
    download(`scores-${C.gameId}.csv`, ["Rank,Name,Points,Correct,Best streak,Fastest answers", ...rows].join("\n"), "text/csv");
  }

  // ---------- rendering ----------
  const joinUrl = NN.joinUrl;
  const qr = url => (window.NNQR ? NNQR.svg(url) : "");
  let qrOpen = false;
  const qrOverlay = () => qrOpen ? `<div class="modal qrmodal" data-act="qrclose">
      <div class="card qrbig"><h2 class="title sm">SCAN TO PLAY</h2><div class="qr">${qr(joinUrl())}</div>
      <p class="url">${esc(joinUrl().replace(/^https?:\/\//, ""))}</p><p class="muted small">Tap anywhere to close</p></div></div>` : "";
  function optionsHtml(q, counts, correct) {
    const max = counts ? Math.max(1, ...counts) : 1;
    return `<div class="opts host">${q.options.map((o, i) => `
      <div class="opt c${i} ${correct != null ? (i === correct ? "right" : "dim") : ""}">
        <b>${LETTERS[i]}</b><span>${esc(o)}</span>
        ${counts ? `<em class="bar" style="--w:${(counts[i] / max) * 100}%"></em><strong class="cnt">${counts[i]}</strong>` : ""}
      </div>`).join("")}</div>`;
  }
  const qHead = (q, i) => `<div class="qhead">
      <span class="pill">${q.round ? esc(q.round) + " · " : ""}Q${qnum(i)}/${realQs().length}</span>
      ${q.double ? `<span class="pill hot">DOUBLE POINTS</span>` : ""}
    </div>`;

  function controls() {
    const ph = S.phase || "lobby", last = S.q + 1 >= Q().length, upNext = (Q()[S.q + 1] || {}).type;
    const onward = last ? "Final results ▶" : upNext === "board" ? "Leaderboard ▶" : upNext === "draw" ? "Drawing round ▶" : upNext === "ask" ? "Who said it? ▶" : "Next question ▶";
    const label = {
      lobby: "Start the quiz ▶", draw: "Pencils down ■", drawdone: "Start guessing ▶", question: S.vote ? "Close the vote ■" : "Stop answers ■",
      closed: S.vote ? "Count the votes ▶" : S.ask ? "Lock in the answers ▶" : "Reveal answer ▶", voted: "Start drawing ▶", reveal: onward, board: onward, asked: onward,
      final: !F ? "…" : F.stage >= finalMax() ? "That's a wrap" : ["Reveal 3rd place ▶", "Reveal 2nd place ▶", "Reveal the winner ▶", "Special awards ▶", allDrawings().length ? "The gallery ▶" : "Final standings ▶"][F.stage]
    }[ph];
    const done = ph === "final" && F && F.stage >= finalMax();
    let live = "";
    if (ph === "question" || ph === "closed" || ph === "draw") {
      const q = Q()[S.q] || {}, ps = players();
      const dps = ph === "draw" ? drawingPlayers() : ps;
      const n = ph === "draw" ? dps.filter(p => ((D[roundOf(q)] || {})[p.id] || {}).img).length : ps.filter(p => A[p.id] && p.id !== q.artist).length;
      const of = ph === "draw" ? dps.length : ps.filter(p => p.id !== q.artist).length;
      live = `<span class="ctl-live"><b id="tleft2">${ph === "closed" ? "TIME" : ""}</b> · ${n}/${of} ${ph === "draw" ? "drawn" : S.vote ? "voted" : "in"}</span>`;
    }
    return `<div class="controls">
      ${live}
      ${ph === "question" || ph === "draw" ? `<button class="btn" data-act="plus">+10s</button>` : ""}
      <button class="btn primary big" data-act="next" ${busy || done || (ph === "lobby" && !Q().length) ? "disabled" : ""}>${label}</button>
      <span class="hint">Space = next</span>
    </div>`;
  }

  function topbar() {
    const n = Object.keys(P).length;
    return `<header class="topbar">
      <div class="brand">${esc(QUIZ.title || "LMK 26")}</div>
      <span class="pill ${B.mode === "local" ? "warn" : "live"}">${B.mode === "local" ? "LOCAL TEST MODE" : "LIVE"}</span>
      <span id="conn" class="dot ${connected ? "" : "off"}" title="Connection"></span>
      <span class="pill">👥 ${n}</span>
      <span class="grow"></span>
      ${SFX.buttons()}
      <button class="btn sm" data-act="export">Save results</button>
      <button class="btn sm" data-act="qr" title="Show the join QR code full screen">📱 Join QR</button>
      <button class="btn sm ghost" data-act="menu">⋯</button>
    </header>`;
  }

  function stage() {
    const ph = S.phase || "lobby";
    const ps = players();
    if (ph === "lobby") {
      const todo = Q().filter(q => q.todo).length;
      return `<section class="lobby">
        <div class="hero"><h1 class="logo ${String(QUIZ.title || "").length > 12 ? "long" : ""}">${esc(QUIZ.title || "LMK 26")}</h1>${QUIZ.subtitle ? `<p class="sub">${esc(QUIZ.subtitle)}</p>` : ""}
          ${rulesHtml(QUIZ.rules)}</div>
        <div class="joinbox card">
          <div class="qr">${qr(joinUrl())}</div>
          <div><p class="muted">Grab your phone and go to</p><p class="url">${esc(joinUrl().replace(/^https?:\/\//, ""))}</p>
          <p class="muted small">${realQs().length} questions${Q().some(q => q.type === "draw") ? " + drawing round" : ""}${Q().some(q => q.type === "ask") ? " + Who said it?" : ""}${Q().some(q => q.type === "survey") ? " + Most & least" : ""} loaded${todo ? ` · <span class="warn-t">⚠ ${todo} still placeholders</span>` : ""}</p></div>
        </div>
        <div class="chips">${ps.map(p => `<button class="chip" data-kick="${p.id}" title="Tap to remove">${esc(p.name)}</button>`).join("") || `<p class="muted">Waiting for players…</p>`}</div>
      </section>`;
    }
    if ((ph === "question" || ph === "closed") && S.ask) {
      const q = Q()[S.q], answered = ps.filter(p => A[p.id]);
      return `<section class="qscreen askscreen">
        <div class="qhead"><span class="pill hot">${S.survey ? "MOST &amp; LEAST" : "WHO SAID IT?"}</span>${q.round ? `<span class="pill">${esc(q.round)}</span>` : ""}</div>
        <h2 class="qtext">${esc(q.text)}</h2>${q.quip ? `<p class="quip">${esc(q.quip)}</p>` : ""}
        <p class="sub">${S.survey ? "Type a number on your phone. Later you'll have to guess who said the most, and who said the least." : "Type your answer on your phone. Some of them will come back later, and you'll have to guess who said what."}</p>
        <div class="qfoot">
          <div class="timer ${ph === "closed" ? "done" : ""}"><span id="tleft">${ph === "closed" ? "TIME" : ""}</span></div>
          <div class="answered"><strong>${answered.length}/${ps.length}</strong> answered
            <div class="mini">${answered.map(p => `<span>${esc(p.name)}</span>`).join("")}</div></div>
        </div></section>`;
    }
    if (ph === "asked") {
      const q = Q()[S.q];
      return `<section class="qscreen askscreen">
        <div class="qhead"><span class="pill hot">${S.survey ? "MOST &amp; LEAST" : "WHO SAID IT?"}</span></div>
        <h2 class="title">${fmt(S.count || 0)} ANSWER${S.count === 1 ? "" : "S"} IN</h2>
        <p class="sub">“${esc(q.text)}”</p>
        <p class="zinger">${S.survey ? "Coming up later: who said the most, and who said the least?" : "Watch out: some of these will come back to haunt you. Act natural."}</p></section>`;
    }
    if ((ph === "question" || ph === "closed") && S.vote) {
      const pq = Q()[S.q], voters = ps.filter(p => A[p.id]), n = Math.min(nDrawers(), ps.length);
      return `<section class="qscreen votescreen">
        <div class="qhead"><span class="pill hot">${esc(roundLabel(pq).toUpperCase())}</span></div>
        <h2 class="qtext">Who should draw?</h2>
        <p class="sub">Vote on your phone. The top ${n} get a secret prompt to draw, and everyone else has to guess what it is.</p>
        <div class="vgrid">${ps.map(p => `<span class="vchip">${av(p.id, "sm")}${esc(p.name)}</span>`).join("")}</div>
        <div class="qfoot">
          <div class="timer ${ph === "closed" ? "done" : ""}"><span id="tleft">${ph === "closed" ? "TIME" : ""}</span></div>
          <div class="answered"><strong>${voters.length}/${ps.length}</strong> voted
            <div class="mini">${voters.map(p => `<span>${esc(p.name)}</span>`).join("")}</div></div>
        </div></section>`;
    }
    if (ph === "voted") {
      const r = roundOf(Q()[S.q]), v = VOTE[r] || {}, ids = v.drawers || [];
      return `<section class="qscreen votescreen">
        <div class="qhead"><span class="pill hot">${esc(roundLabel(Q()[S.q]).toUpperCase())}</span></div>
        <h2 class="title">THE PEOPLE HAVE SPOKEN</h2>
        <div class="vpicked">${ids.map((id, k) => `<div class="card vpick">${av(id, "lg")}<div class="pname">${esc(nameOf(id))}</div>
          <div class="small">${(v.counts || {})[id] || 0} vote${((v.counts || {})[id] || 0) === 1 ? "" : "s"}</div>${k === 0 && ((v.counts || {})[id] || 0) > 0 ? `<div class="pill hot">MOST WANTED</div>` : ""}</div>`).join("")}</div>
        <p class="sub">${esc(namesList(ids))}: check your phone for your secret prompt. Everyone else, no peeking.</p></section>`;
    }
    if (ph === "draw" || ph === "drawdone") {
      const dps = drawingPlayers(), voted = voteRound(Q()[S.q]);
      const dr = D[roundOf(Q()[S.q])] || {}, done = dps.filter(p => dr[p.id] && dr[p.id].img);
      return `<section class="qscreen drawscreen">
        ${(() => { const pq = Q()[S.q], portrait = !!pq.portrait;
          return `<div class="qhead"><span class="pill hot">${portrait ? "SELF-PORTRAITS" : esc(roundLabel(pq).toUpperCase())}</span></div>
        <h2 class="qtext">${ph === "draw" ? (portrait ? "Draw yourself — and write your name!" : voted ? `${esc(namesList(dps.map(p => p.id)))} ${dps.length === 1 ? "is" : "are"} drawing…` : "Grab your phone. Draw your secret prompt.") : "PENCILS DOWN"}</h2>
        <p class="sub">${ph === "draw" ? (portrait ? "You've got 30 seconds. This is your picture for the rest of the night, so make it count." : esc(pq.quip || (voted ? "Everyone else: heckle quietly. You'll be guessing what they drew in a minute." : "No words, no letters, no numbers. Just raw artistic talent."))) : portrait ? `${done.length} self-portraits in. Gorgeous, every one of you.` : `${done.length} masterpiece${done.length === 1 ? "" : "s"} received. Time to guess what on earth ${done.length === 1 ? "it is" : "they are"}.`}</p>`; })()}
        <div class="qfoot">
          ${ph === "draw" ? `<div class="timer"><span id="tleft"></span></div>` : ""}
          <div class="answered"><strong>${done.length}/${dps.length}</strong> submitted
            <div class="mini">${done.map(p => `<span>${esc(p.name)} ✓</span>`).join("")}</div></div>
        </div></section>`;
    }
    if (ph === "question" || ph === "closed") {
      const q = Q()[S.q], answered = ps.filter(p => A[p.id] && p.id !== q.artist), need = ps.filter(p => p.id !== q.artist).length;
      return `<section class="qscreen">
        ${qHead(q, S.q)}
        <h2 class="qtext">${esc(q.text)}</h2>${q.quip ? `<p class="quip">${esc(q.quip)}</p>` : ""}
        ${q.drawingOf ? `<div class="revwrap">${art(q, true)}<div>${optionsHtml(q)}</div></div>` : `${art(q)}
        ${q.type === "choice" ? optionsHtml(q) : `<div class="numhint card">Type your best guess${q.unit ? ` (${esc(q.unit)})` : ""} — closest wins</div>`}`}
        <div class="qfoot">
          <div class="timer ${ph === "closed" ? "done" : ""}"><span id="tleft">${ph === "closed" ? "TIME" : ""}</span></div>
          <div class="answered"><strong>${answered.length}/${need}</strong> locked in
            <div class="mini">${answered.map(p => `<span>${esc(p.name)}</span>`).join("")}</div></div>
        </div>
      </section>`;
    }
    if (ph === "reveal") {
      const q = Q()[S.q];
      return revealHtml(q);
    }
    if (ph === "board") return boardHtml();
    if (ph === "final") return finalHtml();
    return "";
  }

  const artImg = q => ((D[q.drawRound] || {})[q.drawingOf] || {}).img;
  // "Who said this?" and Most & least questions show the question everyone was first asked
  const askedHtml = q => q.asked ? `<p class="asked"><small>The question was</small>${esc(q.asked)}</p>` : "";
  const quoteHtml = q => `${askedHtml(q)}<blockquote class="quote">“${esc(q.quote)}”</blockquote>`;
  const art = (q, small) => q.whoSaid ? quoteHtml(q) : q.survey ? askedHtml(q) : q.drawingOf ? (artImg(q) ? `<img class="drawing ${small ? "sm" : ""}" src="${artImg(q)}" alt="drawing">` : `<p class="muted">Loading drawing…</p>`)
    : q.image ? `<img class="qimg" src="${esc(q.image)}" alt="">` : "";
  function artistLine(q) {
    const r = (R[S.q] || {})[q.artist];
    return r ? `<p class="small center">${q.whoSaid ? "🤫" : "🎨"} <b>${esc(nameOf(q.artist))}</b> banks <b>+${fmt(r.pts)}</b> ${q.drawMode === "what" ? `for ${r.right} correct guess${r.right === 1 ? "" : "es"}` : "for everyone they fooled"}</p>` : "";
  }
  // the quiz's own words: rules in the lobby, closing lines at the end
  const rulesHtml = rules => { const lines = String(rules || "").split("\n").map(s => s.trim()).filter(Boolean);
    return lines.length ? `<div class="card rules">${lines.map(l => `<p>${esc(l)}</p>`).join("")}</div>` : ""; };
  const finaleHtml = () => { const lines = (QUIZ.finale || []).map(s => String(s).trim()).filter(Boolean);
    return lines.length ? `<div class="card finale">${lines.map(l => `<p>${esc(l)}</p>`).join("")}<p class="xmas">Merry Christmas, you lot. 🎄</p></div>` : `<p class="zinger">Merry Christmas, you lot. 🎄</p>`; };
  // every answer to every "Who said it?", for the end of the night
  function saidHtml() {
    const said = (F && F.said) || [];
    return said.length ? `<h2 class="title sm">WHO SAID WHAT</h2><div class="said">${said.map(s => `<div class="card saidq"><h3>${esc(s.text)}</h3>
      <ul>${s.rows.map(r => `<li><b>${esc(r.name)}</b> ${esc(r.v)}</li>`).join("")}</ul></div>`).join("")}</div>` : "";
  }
  // everyone, highest score first (a tie shares its place), at the very end of the night
  function standingsHtml() {
    const rows = Object.entries(SC).map(([id, s]) => ({ id, ...s })).sort((a, b) => a.rank - b.rank || b.total - a.total || String(a.name).localeCompare(b.name));
    return rows.length ? `<h2 class="title sm">FINAL STANDINGS</h2><ol class="lb standings">${rows.map(r => `<li><span class="rk">${r.rank}</span>${av(r.id, "sm")}<span class="nm">${esc(r.name)}</span>
      <span class="ok">${r.correct || 0} right</span><span class="pts">${fmt(r.total)}</span></li>`).join("")}</ol>` : "";
  }
  function galleryHtml() {
    return `<div class="gallery">${allDrawings().map(d => `<figure><img src="${d.img}" alt=""><figcaption><b>${esc(nameOf(d.pid))}</b>${esc(d.prompt)}</figcaption></figure>`).join("")}</div>`;
  }
  async function exportGallery() {
    const items = allDrawings();
    const html = `<!doctype html><meta charset="utf-8"><title>${esc(QUIZ.title)} — Gallery</title>
<style>body{background:#2b0f5c;color:#fff;font-family:system-ui;margin:24px}h1{font-family:Anton,Impact,sans-serif;font-size:56px;color:#ffd23f;text-shadow:4px 4px 0 #160a2b}div{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:22px}figure{margin:0;background:#fff;color:#160a2b;padding:10px;border-radius:12px;border:3px solid #160a2b;box-shadow:6px 6px 0 #160a2b}img{width:100%;border-radius:6px;border:2px solid #160a2b}figcaption b{display:block;color:#ff2f86}</style>
<h1>${esc(QUIZ.title)} — The Gallery</h1><div>${items.map(d => `<figure><img src="${d.img}"><figcaption><b>${esc(nameOf(d.pid))}</b>${esc(d.prompt)}</figcaption></figure>`).join("")}</div>`;
    download(`gallery-${C.gameId}.html`, html, "text/html");
  }
  function revealHtml(q) {
    const sum = (REV && REV.index === S.q && REV.sum) || { right: [], counts: q.options && q.options.map(() => 0) };
    let body;
    if (q.type === "choice") {
      body = `${optionsHtml(q, sum.counts, q.answer)}
        <div class="who card"><h3>Got it right (${sum.right.length})</h3>
          <div class="mini big">${sum.right.map((r, i) => `<span class="${i === 0 ? "gold" : ""}">${esc(r.name)} <small>${r.secs}s</small></span>`).join("") || "<span>Nobody!</span>"}</div>
          ${sum.fastest ? `<p class="small">⚡ Fastest: <b>${esc(sum.fastest.name)}</b> in ${sum.fastest.secs}s</p>` : ""}</div>`;
    } else {
      body = `<div class="bignum"><small>The answer</small>${fmt(q.answer)}<small>${esc(q.unit || "")}</small></div>
        <div class="cols">
          <div class="who card"><h3>Closest</h3><ol>${(sum.closest || []).map(c => `<li><b>${esc(c.name)}</b> — ${fmt(c.v)}</li>`).join("") || "<li>No guesses</li>"}</ol></div>
          <div class="who card"><h3>Wildest guess</h3>${sum.wildest ? `<p><b>${esc(sum.wildest.name)}</b> said <b>${fmt(sum.wildest.v)}</b></p><p class="muted small">${pick(LINES.far)}</p>` : "<p>—</p>"}
            ${sum.avg != null ? `<p class="small">Room average: ${fmt(Math.round(sum.avg))}</p>` : ""}</div>
        </div>`;
    }
    return `<section class="qscreen reveal">
      ${qHead(q, S.q)}<h2 class="qtext sm">${esc(q.text)}</h2>${q.whoSaid || q.survey ? art(q) : ""}
      ${q.drawingOf ? `<div class="revwrap">${art(q, true)}<div>${body}</div></div>` : body}
      ${q.artist && REV && REV.index === S.q ? artistLine(q) : ""}
      ${sum.line ? `<p class="zinger">${esc(sum.line)}</p>` : ""}
      ${q.funFact ? `<div class="fact card"><b>The real story:</b> ${esc(q.funFact)}</div>` : ""}
    </section>`;
  }

  function boardHtml() {
    const rows = Object.entries(SC).map(([id, s]) => ({ id, ...s })).sort((a, b) => a.rank - b.rank || b.total - a.total).slice(0, 10);
    return `<section class="board">
      <h2 class="title">STANDINGS <small>after ${qnum(S.q)} question${qnum(S.q) === 1 ? "" : "s"}</small></h2>
      <ol class="lb">${rows.map(r => {
        const mv = moved(r.id, r.rank);
        return `<li><span class="rk">${r.rank}</span>${av(r.id, "sm")}<span class="nm">${esc(r.name)}</span>${NN.stars(r.streak)}
          <span class="mv ${mv > 0 ? "up" : mv < 0 ? "down" : ""}">${mv > 0 ? "▲" + mv : mv < 0 ? "▼" + -mv : ""}</span><span class="pts">${fmt(r.total)}</span></li>`;
      }).join("")}</ol></section>`;
  }

  function finalHtml() {
    if (!F) return "";
    const pod = F.podium || [], st = F.stage;
    const slot = (i, cls) => {
      const p = pod[i], shown = st >= 3 - i;
      return `<div class="pod ${cls} ${shown ? "show" : ""}">
        ${shown && p ? `${av(p.pid, i === 0 ? "xl" : "lg")}<div class="pname">${esc(p.name)}</div><div class="ppts">${fmt(p.total)} pts</div>
          ${p.prize ? `<div class="prize">🎁 ${esc(p.prize.name)}${p.prize.from ? `<small>from ${esc(p.prize.from)}</small>` : ""}</div>` : ""}` : `<div class="pname">?</div>`}
        <div class="block">${ordinal(i + 1)}</div></div>`;
    };
    return `<section class="final">
      ${st === 4 ? `<h2 class="title">SPECIAL AWARDS</h2>` : ""}
      ${st === 3 && pod[0] ? NN.celebration(portraitOf(pod[0].pid), pod[0].name, pod[0].total, pod[0].prize, false) : ""}
      ${st < 4 ? `<h2 class="title">${st >= 3 ? "WE HAVE A WINNER" : "THE FINAL COUNTDOWN"}</h2>
      <div class="podium">${slot(1, "p2")}${slot(0, "p1")}${slot(2, "p3")}</div>` : ""}
      ${st === 4 ? `<div class="awards">${(F.awards || []).map(a => `<div class="card award"><h3>${esc(a.title)}</h3>${av(a.pid, "md")}<p class="pname">${esc(a.name)}</p><p class="small">${esc(a.detail)}</p>${a.prize ? `<p class="prize">🎁 ${esc(a.prize)}</p>` : ""}</div>`).join("")}</div>
        ${st < 5 ? finaleHtml() : ""}` : ""}
      ${st >= 5 && allDrawings().length ? `<h2 class="title sm">THE GALLERY</h2>${galleryHtml()}` : ""}
      ${st >= 5 ? saidHtml() + standingsHtml() : ""}
    </section>`;
  }

  function render() {
    if (!QUIZ) { app.innerHTML = `<div class="card center"><h2>No questions yet</h2><p>Make them in the <a href="builder.html" target="_blank" rel="noopener">question builder</a> (it uploads straight here), or load a quiz file. They're stored in Neon where only the host PIN can read them — never on the public website.</p>${fileBtn()} <button class="btn sm ghost" data-act="reloadq">↻ I've uploaded them — reload</button></div>`; bindFile(); return; }
    app.innerHTML = topbar() + `<main class="stage">${stage()}</main>` + controls() + menuHtml() + qrOverlay();
    bindFile(); tick();
  }
  const fileBtn = () => `<label class="btn sm">Load quiz file<input type="file" id="qfile" accept=".json,.js" hidden></label>`;
  function menuHtml() {
    if (!menuOpen) return "";
    return `<div class="modal" data-act="menubg"><div class="card menu">
      <h3>Host menu</h3>
      <p class="small muted">Game id: <b>${esc(C.gameId)}</b> · ${B.mode === "local" ? "local test mode" : "live on Neon"}</p>
      <p class="small">Quiz: <b>${esc(QUIZ.title)}</b> — ${realQs().length} questions ${QSRC === "db" ? (B.mode === "neon" ? "(stored in Neon, host-only)" : "(stored in this browser)") : "(not saved)"}</p>
      <div class="row"><a class="btn sm" href="builder.html" target="_blank" rel="noopener">✏️ Question builder</a>${fileBtn()}<button class="btn sm ghost" data-act="reloadq">↻ Reload questions</button></div>
      <div class="row"><button class="btn sm" data-act="export">Download results (JSON + CSV)</button></div>
      <div class="row"><button class="btn sm" data-act="gallery" ${allDrawings().length ? "" : "disabled"}>Download drawings gallery</button></div>
      <div class="row"><button class="btn sm" data-act="jump">Jump to question…</button></div>
      <div class="row"><button class="btn sm danger" data-act="reset">Reset game (wipes scores)</button></div>
      <div class="row"><button class="btn sm ghost" data-act="menu">Close</button></div>
    </div></div>`;
  }
  function bindFile() {
    const f = $("#qfile"); if (!f) return;
    f.onchange = async () => {
      const text = await f.files[0].text();
      try {
        const quiz = /^\s*[{[]/.test(text) ? JSON.parse(text) : new Function("window", text + "\n;return window.QUIZ;")({});
        if (!quiz || !Array.isArray(quiz.questions)) throw new Error("No questions found");
        await B.hostPutQuiz(quiz); QUIZ = quiz; QSRC = "db"; menuOpen = false; render(); publishMeta();
      } catch (e) { alert("Couldn't read that quiz file: " + e.message); }
    };
  }

  function tick() {
    const el = $("#tleft"), t = $(".timer"), el2 = $("#tleft2");
    if ((!el && !el2) || (S.phase !== "question" && S.phase !== "draw")) return;
    const left = Math.max(0, (S.endsAt - B.now()) / 1000);
    if (el2) el2.textContent = Math.ceil(left) + "s";
    if (el && t) {
    el.textContent = Math.ceil(left);
    t.style.setProperty("--p", left / S.duration);
    t.classList.toggle("low", left <= 5);
    }
    if (left <= 0 && !tick.closing) {
      tick.closing = true;
      (S.phase === "draw" ? B.update("state", { phase: "drawdone" }) : closeQ()).finally(() => (tick.closing = false));
    }
  }
  setInterval(tick, 200);

  app.addEventListener("click", async e => {
    const kick = e.target.closest("[data-kick]");
    if (kick) { if (confirm(`Remove ${kick.textContent}?`)) { await B.remove("players/" + kick.dataset.kick); } return; }
    const b = e.target.closest("[data-act]"); if (!b) return;
    const act = b.dataset.act;
    if (act === "menubg") { if (e.target === b) { menuOpen = false; render(); } return; }
    if (act === "next") await next();
    if (act === "plus") await B.update("state", { endsAt: S.endsAt + 10000, duration: S.duration + 10 });
    if (act === "export") { await exportAll(); if (allDrawings().length) await exportGallery(); }
    if (act === "gallery") await exportGallery();
    if (act === "menu") { menuOpen = !menuOpen; render(); }
    if (act === "qr") { qrOpen = true; render(); }
    if (act === "reloadq") {
      try { const fresh = await B.hostGetQuiz(); if (fresh) { QUIZ = fresh; QSRC = "db"; menuOpen = false; render(); publishMeta(); alert(`Loaded ${fresh.questions.filter(q => !isMarker(q)).length} questions from the quiz database.`); } else alert("No questions saved yet."); }
      catch (e) { alert("Couldn't reload: " + e.message); }
    }
    if (act === "qrclose") { qrOpen = false; render(); }
    if (act === "jump") {
      const n = parseInt(prompt(`Jump to which question? (1–${Q().length})`), 10);
      if (n >= 1 && n <= Q().length) { menuOpen = false; await goQuestion(n - 1); }
    }
    if (act === "reset") {
      if (prompt('This wipes all players and scores for this game. Type RESET to confirm.') === "RESET") {
        await backup();
        await B.reset();
        DQ = {}; await B.set("state", { phase: "lobby" }); menuOpen = false; render();
      }
    }
  });
  document.addEventListener("keydown", e => {
    if (e.code === "Space" && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      e.preventDefault(); const b = $('[data-act="next"]'); b && !b.disabled && b.click();
    }
  });
  window.addEventListener("beforeunload", backup);

  if (!(await B.get("state"))) await B.set("state", { phase: "lobby" });
  B.on("state", v => { S = v || { phase: "lobby" }; watchAnswers(); render(); maybeAutoAdvance(); });
  B.on("players", v => { P = v || {}; render(); assignLate(); });
  B.on("drawings", v => { D = v || {}; render(); maybeAutoPencils(); });
  B.on("drawAssign", v => { ASG = v || {}; render(); });
  B.on("vote", v => { VOTE = v || {}; render(); });
  B.on("wq", v => { WQ = v || {}; render(); });
  B.on("dq", v => { DQ = v || {}; render(); });
  B.on("results", v => { R = v || {}; });
  B.on("scores", v => { SC = v || {}; render(); });
  let partied = false;
  async function publishMeta() {
    if (!QUIZ) return;
    const meta = { title: QUIZ.title || "LMK 26", subtitle: QUIZ.subtitle || "", rules: QUIZ.rules || "", finale: (QUIZ.finale || []).filter(s => String(s).trim()) };
    const cur = await B.get("meta");
    if (JSON.stringify(cur) !== JSON.stringify(meta)) await B.set("meta", meta);
  }
  publishMeta();
  SFX.useClock(B.now);
  SFX.onChange(() => render());
  let lastFx = null, fxReady = false, lastCount = null;
  B.on("fx", v => {
    if (!v || v.n === lastFx) return; lastFx = v.n;
    if (!fxReady) return; // ignore the cue already there when the page opened
    const name = v.name === "winner" ? "winner" : v.name === "podium" ? "podium" : v.name;
    SFX.playAt(name, v.at, B.now());
  });
  setTimeout(() => (fxReady = true), 1500);
  B.on("players", v => { const n = v ? Object.keys(v).length : 0; if (lastCount != null && n > lastCount && S.phase === "lobby") SFX.play("join"); lastCount = n; });
  // countdown ticks and the time's-up sound, worked out from the server-time deadline
  let ticked = {};
  setInterval(() => {
    if ((S.phase !== "question" && S.phase !== "draw") || !S.endsAt) return;
    const key = S.phase + S.q;
    for (let k = 5; k >= 0; k--) {
      const at = S.endsAt - k * 1000, d = at - B.now();
      if (d >= 0 && d < 400 && !ticked[key + ":" + k]) {
        ticked[key + ":" + k] = true;
        SFX.playAt(k === 0 ? (S.phase === "draw" ? "pencils" : "timeup") : k <= 3 ? "tickHi" : "tick", at, B.now());
      }
    }
  }, 150);
  B.on("final", v => { F = v; render(); if (F && F.stage === 3 && !partied) { partied = true; NN.confetti(140); } if (!F || F.stage < 3) partied = false; });
  B.on("reveal", v => { REV = v; render(); });
  B.on("board", v => { BOARD = v; render(); });
  B.onConnection(c => { connected = c; const d = $("#conn"); d && d.classList.toggle("off", !c); });
  render();
})();
