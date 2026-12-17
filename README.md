# LMK 26 — the LMK Christmas quiz

A live phone quiz for the Christmas meal. You read the questions out, everyone answers on their phone, and the big screen shows who got it right. There's also a drawing round, a live leaderboard, a podium with prizes and a gallery of everyone's drawings at the end.

- **Players** go to `https://YOUR-NAME.github.io/lmk26-quiz/`, type the **quiz password** (you announce it on the night) and their name, and they're in. There's no app or sign-up.
- **You** (the host) open `https://YOUR-NAME.github.io/lmk26-quiz/host.html` on a laptop, ideally plugged into a TV, and enter the **host PIN**.
- **Nothing is lost.** Every answer and score is saved in Neon the moment it happens. If your laptop or someone's phone refreshes, crashes or loses signal, it carries on exactly where it was.
- **Locked down.** The password and PIN are checked inside Neon, not in the web page, and the questions and answers are stored in Neon where only the host PIN can read them. They are never in this public repository.

---

## 1. The database (Neon project "LMK TESTING")

The quiz uses its own Neon project, kept separate from SHELL's data.

1. In the Neon console open **LMK TESTING → SQL Editor** (database `neondb`).
2. Open `neon/SETUP_LMK_TESTING.sql`. On its last line, replace `TYPE-QUIZ-PASSWORD` and `TYPE-HOST-PIN` with your own. Then paste the whole file into the editor and press **Run**.
3. `js/config.js` holds the connection string for the restricted `quiz_web` login. It's fine for that to be public: the login can only call the quiz functions, and each one checks the password or PIN.

To **change the password or PIN** later, run `select quiz.setup('lmk26', 'new password', 'new pin');` in the SQL Editor. Everyone signs in again automatically.

Until a connection string is in `js/config.js`, the quiz runs in **LOCAL TEST MODE**: tabs in one browser sync with each other, which is handy for rehearsing alone. In that mode the PIN is `2512`.

## 2. GitHub Pages

The site is the files in this repository: no build step and no server. Pages is set to deploy from branch `main`, folder `/ (root)`. The live site updates about a minute after each push.

## 3. Rehearse

- **On your own:** open `host.html` in one tab, then `index.html?as=1`, `index.html?as=2` and so on in other tabs. Each `?as=` tab acts as a separate player.
- **With real phones:** get a couple of colleagues to join on the live link.
- **Before the night:** in host.html, open **⋯ → Reset game**. That clears rehearsal players and scores but keeps your questions.

## 4. On the night

1. Laptop on the TV, `host.html` open, then enter the PIN. A QR code and the web address appear on screen.
2. Everyone scans the QR code and types their name. Their names pop up on screen. Tap a name to remove it if someone's being cheeky.
3. Press **Start** (or the **space bar**). From then on you only ever press one button, and it always says what happens next:
   *question → stop answers → reveal → next question…*
   The standings only come up where you've put a **Leaderboard** step in the builder (🏆, **+ Add leaderboard**), never after every question. Its arrows show who has moved up or down since the last leaderboard.
4. Each question closes automatically when the timer runs out or when everyone has answered. Use **+10s** if you're still reading it out.
5. **The drawing round:** first everyone votes on their phone for who should draw (20 seconds; you can't vote for yourself). The top 3 each get a secret, funny work-situation prompt and draw it on their phone (90 seconds by default), while everyone else's phone shows who's drawing. Drawings save as they go, so a phone that refreshes keeps the picture. Straight after, everyone else guesses *"What on earth is this?"* for each of the 3 drawings, and the artist earns up to 1,000 points, depending on what share of the room guesses it right. Ties in the vote are settled at random, and the same person can be picked again in a later round.
   In the builder (Drawing prompts → Who draws) you can switch back to **Everyone draws**: then the drawings come back spread through the quiz as *"What on earth is this?"* and *"Who drew this?"*, and with 15–20 people only 10 become questions (`maxQuestions`). **Every** drawing appears in the gallery at the end.
6. **Who said it?** questions (💬 in the builder): everyone types a short answer on their phone, such as *"You can't live in Britain any more. Where are you moving to?"*. Five answers, picked at random, come back later in the quiz as *"Who said this?"* with 4 names; the person whose answer it is earns up to 1,000 points, depending on what share of the room they fool. Every answer goes up under **Who said what** at the very end.
   The "Who said this?" questions show the question everyone was first asked, above the answer.
7. **Most & least** (📊 in the builder): everyone types a number on their phone, such as *"How many pairs of shoes do you own?"*. Later come *"Who owns the most?"* and *"Who owns the fewest?"* (you write both), each with 4 names: the highest, the lowest and 2 others. A tie for highest or lowest is settled at random. Both questions show the original question, and the reveal says what the person said. Every answer goes up under **Who said what** at the end.
8. **Finale:** reveal 3rd, then 2nd, then the winner, each with their prize. Then the special awards (Fastest Finger, Hot Streak, Wildest Guess, Christmas Pudding for last place), then the last page: the gallery wall, **Who said what**, and the **final standings** with everyone ranked from highest score to lowest, on the big screen and every phone (your own row is highlighted).
7. Press **Save results** (top right) to download the full results, a scores spreadsheet (CSV) and a gallery page with every drawing.

**Pub checklist:** ask the Black Bull for the Wi-Fi password and put it on the table cards, because phone signal in villages can be patchy. Bring a laptop charger and an HDMI cable, and check the TV input beforehand.

### No big screen needed
Every phone shows the shared screens:
- how many people have locked in
- after each question: how the room answered, who got it right, the fastest finger, the closest and wildest guesses, and the real story
- the full standings, with everyone's self-portrait
- the podium reveal, 3rd and then 2nd
- the **winner celebration**: their portrait bouncing in front of a flashing star, with confetti. The winner's phone says "THAT'S YOU!"
- the awards and the gallery

The host page works on a phone or a laptop.

### Self-portraits
The quiz starts with a 30-second round where everyone draws themselves and writes their name. Those drawings become their picture for the night. You can switch it off or change the seconds in the builder (Prizes & setup → Self-portraits).

## 5. Writing the questions

**The easy way: the question builder.** Open `https://jbarneslmk-design.github.io/lmk26-quiz/builder.html` (or go to host page → **⋯ → ✏️ Question builder**) and log in with the host PIN.
- Pick **Edit the quiz's questions**, or open a file. Then go through it one question at a time: the type, the question, the answers (tick the right one), the real story, the seconds, and double points. A phone preview shows how each question will look.
- After that come the prizes, the fun awards and the drawing prompts.
- Numbered circles along the top show each question's status: green means ready, yellow means still a placeholder, and red means something's missing.
- Your work saves on that device as you go, so a refresh loses nothing.
- At the end, **Upload to the quiz** sends it straight into Neon. Then go to host page → **⋯ → ↻ Reload questions**. You can also **download lmk26-questions.js** as a backup.

**By hand:** edit the file as described below.


Write the quiz in `js/questions.js` **on your laptop**. It's deliberately not in this repository. On host.html, choose **⋯ → Load quiz file** to upload it into Neon, where only the host PIN can read it. Load it again after any edit.

- `choice` has up to 6 options; `answer` is the position of the right one (0 = first).
- `number` is "closest guess wins", e.g. "How many orders did we ship?". Being within 2% counts as spot on, and the closest guess gets a bullseye bonus.
- `double: true` doubles the points (good for the last question).
- `funFact` is the story you tell after the reveal. This is where the funny real-company stuff goes.
- `todo: true` marks a placeholder. The host screen shows how many are left.
- `drawPrompts` holds the secret drawing prompts. Have at least one per person. Write them as `"Prompt | look-alike | look-alike | look-alike"`: the look-alikes are near-misses that become the wrong answers, so the real one does not stand out. In the builder, **Drawing prompts → Use the LMK prompt pack** gives you 65 ready-made ones.
- `{ type: "board" }` is a Leaderboard step: the standings so far, shown only there.
- `{ type: "survey", text, unit, most, least }` is a Most & least: a number from everyone, then "most" and "least" questions.
- `prizes` lists the podium prizes in order 1st, 2nd, 3rd.

Players only ever receive each question as you show it, and the answer only when you reveal it.

## 6. Afterwards

Press **Save results**, then delete the **LMK TESTING** project in Neon (Settings → Delete project) and make this repository private or delete it.

---
Scoring: a correct multiple-choice answer earns 500 points plus up to 500 more for speed. Whoever drew a drawing, or wrote a "Who said it?" answer, can't answer that question and earns up to 1,000 by the share of the room who guess it right ("What is it?") or who they fool ("Who drew / said this?"), so a big room gives them no more than a small one. Number questions earn up to 1,000 points depending on how close the guess is, plus 200 for the closest guess. Streaks show as ★ stars.
