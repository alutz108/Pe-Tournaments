# PE Tournaments

A simple web app for PE classes: enter class rosters, make random teams, and run tournaments.

**Live site:** https://alutz108.github.io/Pe-Tournaments/ (after GitHub Pages is turned on — see below)

## Features

- **Classes & rosters** — add each class period and paste in students, one name per line.
- **Team Maker** — tap absent students, then split the class by number of teams or players per team. Reshuffle anytime, rename teams, change colors, and move players between teams.
- **Tournament formats**
  - Single elimination
  - Double elimination (with a losers bracket and a championship rematch if needed)
  - Round robin (with standings: win = 3 pts, tie = 1 pt)
  - Pool play + bracket (round robin pools, then the top teams play a playoff)
  - Season (a schedule over several class days with standings and results by day, then playoffs)
  - King of the Court — free flow (a king holds each court, challengers pick any court, every win counts) or one shared line; seed a playoff bracket from the wins leaderboard
- **Courts** — set how many courts you have; each ready game is assigned a court, and the next game moves onto a court when it frees up.
- **Balanced teams** — rate players 1–3 and Team Maker spreads the skill evenly.
- **Two layouts for double elimination** — side by side (losers bracket on the right, meeting in the middle for the championship) or stacked.
- **Fix mistakes** — tap the other team to switch a winner, or press **Undo last pick**.
- **Team names** — fun names ("Red Rockets") or player names ("Jordan/Bustin").
- **Late arrivals** — add a late team to a tournament already in progress with **+ Add late team** (it fills an open spot or plays a play-in game, and games already played stay the same).
- **Byes** are handled automatically for any number of teams (2–64).
- **Big tap targets** — tap the winning team, or type both scores and the higher score wins.
- **Present mode** — full-screen bracket for a projector or TV in the gym.
- **Auto-save** — everything saves in the browser, so you can pick up next class.
- **Backup** — export everything to a file and import it on another computer, or share one tournament with another teacher.

## Turning on the website (GitHub Pages)

1. In this repo, go to **Settings → Pages**.
2. Under **Source**, choose **Deploy from a branch**.
3. Pick the **main** branch and the **/ (root)** folder, then **Save**.
4. Wait a minute or two, then open https://alutz108.github.io/Pe-Tournaments/

## Important: where data is saved

Data is stored in the browser on the device you're using (no accounts, no server, and no student data leaves the device). That means:

- Use the same computer and browser each class, and your tournaments will be there.
- Private/incognito windows and clearing browser data will erase it.
- To move data to another device or share it with another teacher, use **Backup → Export**, then **Import** on the other device.

## Files

- `index.html` — the page
- `css/style.css` — styles
- `js/bracket.js` — bracket logic (single/double elimination, round robin)
- `js/app.js` — the app (rosters, teams, tournaments, saving)

No build step: it's plain HTML, CSS and JavaScript. You can also open `index.html` directly from your computer.
