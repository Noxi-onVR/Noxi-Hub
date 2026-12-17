# Noxi hub (public version)

Accounts (username + password), "I'll chat as a guest" -> guest guy idk,
global chat, DuckDuckGo search, app grid, Snowball Clicker.
No dependencies — plain Node 18+.

## Put it online free on Render
1. Make a free account at https://render.com (sign up with GitHub or email).
2. Put this folder in a GitHub repo, OR use Render's "New > Web Service" and connect the repo.
3. Settings: Runtime = Node, Build command = (leave empty), Start command = `npm start`.
4. Deploy. Render gives you a public link like https://noxi-hub.onrender.com — anyone can open it.

Notes:
- Free tier sleeps when nobody visits for a while; first load after sleep takes ~30-60s.
- Accounts/messages save to data.json on the server. On free hosting that file can reset when the
  service restarts/redeploys, so accounts may need re-creating. Fine for starting out; add a real
  database later if it takes off.
- Passwords are stored hashed (scrypt), never in plain text. Still: don't reuse an important password.
