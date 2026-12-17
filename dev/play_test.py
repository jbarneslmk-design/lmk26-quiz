#!/usr/bin/env python3
"""Plays a whole game on phone-sized screens: a host plus 4 players, from self-portraits to the gallery.

Needs: pip install playwright && playwright install chromium (or set CHROME=/path/to/chrome); dev/mock_neon.py and dev/serve_test_site.sh running,
and a fresh lobby:  psql -d neondb -c "update quiz.game set tree='{\\"state\\":{\\"phase\\":\\"lobby\\"}}', rev=rev+1, quizdef=null; delete from quiz.log;"
Screenshots go to dev/shots/. Prints the final scores and any page errors (there should be none).
Uses real taps and key presses (not fill()), because a fill() test once hid a bug where boxes ignored typing.
"""
import asyncio, math, os, random
from playwright.async_api import async_playwright
BASE = os.environ.get("BASE", "http://localhost:8000/")
SH = os.path.join(os.path.dirname(__file__), "shots"); os.makedirs(SH, exist_ok=True)
QA = {"Which was our busiest month?": 3, "Who makes the best brew?": 1, "Longest-serving customer?": 0}
# PHONE=375x667 tests a small phone (iPhone SE); default is a typical 390x844
W, H = (int(x) for x in os.environ.get("PHONE", "390x844").split("x"))
PHONE = dict(viewport={"width": W, "height": H}, is_mobile=True, has_touch=True)
SCROLLS = {}
LAST = {}    # the final standings on the last page
BOARDS = []  # where the leaderboard was shown
STUCK = []   # steps that should have moved on by themselves but didn't
async def check_fit(pg, who):
    """Record any screen that needs scrolling (the join screen and the gallery are allowed to)."""
    r = await pg.evaluate("""() => { const st = document.querySelector('.pstage');
      if (!st || st.querySelector('.join, .pgallery, .psaid, .pstand')) return null;
      const over = document.documentElement.scrollHeight - innerHeight;
      return over > 4 ? { over, screen: (st.firstElementChild && st.firstElementChild.className) || '?', zoom: st.style.zoom || '1' } : null; }""")
    if r: SCROLLS.setdefault(r["screen"], (who, r["over"], r["zoom"]))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get("CHROME") or None); errs = []
        host = await (await b.new_context(**PHONE)).new_page(); host.on("pageerror", lambda e: errs.append(("host", str(e))))
        await host.goto(BASE + "host.html"); await host.tap("#pin"); await host.keyboard.type("2512"); await host.keyboard.press("Enter")
        await host.wait_for_selector(".lobby", timeout=15000)
        names, cols, ps = ["Dave", "Sharon", "Kev", "Priya"], ["#ff2e88", "#18c6ff", "#21d07a", "#ff8a00"], []
        for i, n in enumerate(names):
            pg = await (await b.new_context(**PHONE)).new_page(); pg.on("pageerror", lambda e, n=n: errs.append((n, str(e))))
            await pg.goto(BASE); await pg.tap("#pw"); await pg.keyboard.type("snowball"); await pg.tap("#nm"); await pg.keyboard.type(n); await pg.keyboard.press("Enter")
            await pg.wait_for_selector(".wait", timeout=10000); ps.append(pg)
        shot = lambda pg, name, full=False: pg.screenshot(path=os.path.join(SH, name + ".png"), full_page=full)
        await host.wait_for_timeout(1500); await shot(ps[0], "01_lobby")
        label = lambda: host.evaluate("document.querySelector('[data-act=next]').textContent")
        async def nxt():
            if await host.locator("[data-act=next]").is_enabled(): await host.tap("[data-act=next]")
        async def draw(pg, i, portrait):
            bx = await pg.locator("#cv").bounding_box(); X = lambda x: bx["x"] + x * bx["width"]; Y = lambda y: bx["y"] + y * bx["height"]
            async def path(pts, col=None, size=None):
                if col: await pg.tap(f'[data-col="{col}"]')
                if size: await pg.tap(f'[data-size="{size}"]')
                await pg.mouse.move(X(pts[0][0]), Y(pts[0][1])); await pg.mouse.down()
                for x, y in pts[1:]: await pg.mouse.move(X(x), Y(y), steps=2)
                await pg.mouse.up()
            circ = lambda cx, cy, r, a0=0, a1=2 * math.pi, k=30: [(cx + r * math.cos(a0 + (a1 - a0) * j / k), cy + r * math.sin(a0 + (a1 - a0) * j / k)) for j in range(k + 1)]
            if portrait:
                await path(circ(.5, .42, .25), cols[i], 8); await path([(.42, .37), (.43, .37)], "#14112b", 8); await path([(.58, .37), (.59, .37)])
                await path(circ(.5, .47, .11, .2, math.pi - .2, 12)); await path([(.2, .85), (.25, .75), (.3, .85), (.35, .75)])
            else:
                await path(circ(.5, .5, .3), "#7b5cff", 8); await path([(.2, .8), (.8, .2)], "#ff2e88", 18)
            await pg.tap('[data-tool="send"]')
        taken = set()
        for _ in range(150):
            await host.wait_for_timeout(450); l = await label()
            for i, pg in enumerate(ps): await check_fit(pg, names[i])
            if "Close the vote" in l:  # voted drawing round: every phone votes for someone else
                await asyncio.sleep(1.3)
                for i, pg in enumerate(ps):
                    await pg.wait_for_selector(".vopt", timeout=8000)
                    if "vote_screen" not in taken and i == 1: taken.add("vote_screen"); await shot(pg, "02_vote_screen")
                    await pg.locator(".vopt").first.tap()
                await host.wait_for_timeout(2500)  # everyone's voted: it closes and counts by itself
                continue
            if "Start drawing" in l:
                await ps[1].wait_for_timeout(1200); await shot(ps[1], "02_vote_result"); await shot(host, "02_vote_result_host"); await nxt(); continue
            if "Pencils down" in l:
                cur = await host.evaluate("Backend.get('current')"); key = f"drew{cur.get('drawRound')}"
                if key in taken:  # already drew: should move on by itself once everyone's in
                    for _ in range(16):
                        await host.wait_for_timeout(500)
                        if (await label()) != l: break
                    else:
                        STUCK.append("Pencils down (everyone had drawn)"); await nxt()
                    continue
                taken.add(key); await asyncio.sleep(1.3)
                drawers = cur.get("drawers")  # a voted round: only the chosen few draw
                ids = await asyncio.gather(*(pg.evaluate("Object.keys(localStorage).filter(k => k.startsWith('nn_pid_')).map(k => localStorage.getItem(k))[0]") for pg in ps))
                for i, pg in enumerate(ps):
                    if drawers is not None and ids[i] not in drawers:
                        await pg.wait_for_selector(".vpicked", timeout=8000)
                        if "watch_screen" not in taken: taken.add("watch_screen"); await shot(pg, "02_watching_drawers")
                        continue
                    await pg.wait_for_selector("#cv", timeout=8000)
                    if i == 1 and "draw_screen" not in taken: taken.add("draw_screen"); await shot(pg, "02_drawing_screen")
                    await draw(pg, i, cur.get("portrait"))
                continue
            if "Reveal answer" in l or "Start guessing" in l or "Count the votes" in l or "Lock in the answers" in l:
                # these should happen automatically; give it 8 s before calling it stuck
                for _ in range(16):
                    await host.wait_for_timeout(500)
                    if (await label()) != l: break
                else:
                    STUCK.append(l.strip()); await nxt()
                continue
            if "Stop answers" in l:
                await asyncio.sleep(1.3); cur = await host.evaluate("Backend.get('current')")
                if cur.get("type") == "survey" and "survey" not in taken: taken.add("survey"); await shot(ps[1], "02_survey_screen")
                if cur.get("survey") and "survey_q" not in taken: taken.add("survey_q"); await shot(ps[1], "02_survey_question"); await shot(host, "02_survey_question_host")
                if "question" not in taken and not cur.get("drawingOf"): taken.add("question"); await shot(ps[1], "02_question")
                if cur.get("whoSaid") and "whosaid" not in taken: taken.add("whosaid"); await shot(ps[1], "02_who_said_it")
                for i, pg in enumerate(ps):
                    try:
                        o = pg.locator(".opt[data-v]")
                        if await o.count():
                            await (pg.tap(f'.opt[data-v="{QA[cur["text"]]}"]') if i == 0 and cur["text"] in QA else o.nth(random.randrange(await o.count())).tap(timeout=2500))
                        elif await pg.locator("#ask").count():
                            if "ask" not in taken and i == 1: taken.add("ask"); await shot(pg, "02_ask_screen")
                            await pg.tap("#ask"); await pg.keyboard.type(["Lapland, obviously", "Somewhere with a heated pool", "Back to my mum's", "The Black Bull, permanently"][i]); await pg.tap("#askgo")
                        elif await pg.locator("#num").count():
                            await pg.tap("#num"); await pg.keyboard.type(str(18000 if i == 0 else random.randint(500, 60000))); await pg.tap("#numgo")
                    except Exception: pass
                await host.wait_for_timeout(2500)  # everyone answered: it closes and reveals by itself
                continue
            ph = (await host.evaluate("Backend.get('state')") or {}).get("phase")
            if ph == "reveal":
                cur = await host.evaluate("Backend.get('current')"); k = "draw" if cur.get("drawingOf") else cur["type"]
                if k not in taken: taken.add(k); await ps[1].wait_for_timeout(1500); await shot(ps[1], "02_reveal_" + k, True)
                await nxt(); continue
            if ph == "board":  # only where the quiz has a Leaderboard step, never after every question
                BOARDS.append((await host.evaluate("Backend.get('state')"))["q"])
                await ps[1].wait_for_timeout(1500); await shot(ps[1], f"02_leaderboard_{len(BOARDS)}"); await shot(host, f"02_leaderboard_{len(BOARDS)}_host")
                await nxt(); continue
            if "Reveal 2nd" in l or "Reveal the winner" in l:
                await ps[1].wait_for_timeout(1500); await shot(ps[1], "03_podium_" + ("3rd" if "2nd" in l else "2nd")); await nxt(); continue
            if "The gallery" in l:
                await ps[1].wait_for_timeout(1500); await shot(ps[1], "04_awards"); await nxt(); continue
            if "Special awards" in l:
                await asyncio.sleep(1.6); await shot(ps[0], "03_winner_own_phone"); await shot(ps[2], "04_winner_other_phone", True); await nxt(); continue
            if "wrap" in l:
                await ps[1].wait_for_timeout(1500); await shot(ps[1], "05_gallery", True); await shot(host, "05_last_page_host", True)
                LAST.update(await host.evaluate("({ host: [...document.querySelectorAll('.lb.standings li')].map(li => li.querySelector('.nm').textContent + ' ' + li.querySelector('.pts').textContent), phone: null })"))
                LAST["phone"] = await ps[1].evaluate("[...document.querySelectorAll('.lb.pstand li')].map(li => li.querySelector('.nm').textContent + ' ' + li.querySelector('.pts').textContent)")
                break
            await nxt()
        ans = await host.evaluate("Backend.get('answers').then(a => Object.fromEntries(Object.entries(a || {}).map(([q, x]) => [q, Object.keys(x || {}).length])))")
        print("answers per question:", ans)
        sc = await host.evaluate("Backend.get('scores')")
        print("final:", sorted((v["rank"], v["name"], v["total"]) for v in sc.values()))
        arts = await host.evaluate("Backend.get('results').then(R => Object.entries(R || {}).flatMap(([q, r]) => Object.values(r || {}).filter(x => x.artist).map(x => [+q, x.pts, x.right, x.wrong, x.of])))")
        print("artist / author scores [question, points, right, fooled, of]:", arts or "none")
        print("artist scores over 1,000 (should be none):", [a for a in arts if a[1] > 1000] or "none")
        chk = await host.evaluate("""Promise.all([Backend.get('wq'), Backend.get('answers')]).then(([wq, ans]) => {
            const out = [];
            for (const list of Object.values(wq || {})) for (const q of list || []) if (q.survey) out.push({ text: q.text, options: q.options, right: q.options[q.answer], story: q.funFact });
            return out; })""")
        print("Most & least questions:", chk or "none")
        print(f"phone {W}x{H}: screens that need scrolling:", SCROLLS or "none")
        print("last page standings:", LAST or "none")
        print("leaderboards shown at steps:", BOARDS or "none")
        print("steps that didn't move on by themselves:", STUCK or "none")
        print("page errors:", errs or "none")
        await b.close()
asyncio.run(main())
