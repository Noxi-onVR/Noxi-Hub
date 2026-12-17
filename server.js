// Noxi hub — standalone public server.
//
// Plain Node.js, zero dependencies: `npm start` (or `node server.js`)
// serves the full Noxi hub client from ./public and answers the client's
// POST ./actions calls ({action, args} -> {data} / {error}).
//
// Accounts, chat, reviews and site settings live in ./data.json next to
// this file. Passwords are stored only as salted PBKDF2 hashes, session
// tokens only as SHA-256 hashes — never plaintext.

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = require("fs").existsSync(path.join(__dirname,"public","index.html")) ? path.join(__dirname,"public") : __dirname;
const DATA_FILE = path.join(__dirname, "data.json");
const MAX_BODY_BYTES = 2_000_000; // avatar/site-icon uploads are base64

const GUEST_NAME = "guest guy idk";
const SESSION_DAYS = 30;
const USERNAME_RE = /^[A-Za-z0-9 _.-]+$/;
const AVATAR_PRESETS = [
  "snowflake", "tree", "snowman", "reindeer", "moon", "star",
  "gorilla", "crown", "cat", "penguin", "cocoa", "gift",
];
const SITE_ICON_PRESETS = ["snowflake", "tree", "moon", "letter-n"];
const DEFAULT_SITE_NAME = "Noxi hub";

// ---------------------------------------------------------------- storage

function emptyData() {
  return {
    nextUserId: 1,
    nextMessageId: 1,
    nextReviewId: 1,
    users: [],
    sessions: [],
    messages: [],
    reviews: [],
    siteSettings: null,
  };
}

let data = emptyData();
try {
  const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
  if (parsed && Array.isArray(parsed.users)) data = { ...emptyData(), ...parsed };
} catch {
  // No data.json yet (first run) — start fresh.
}

let saveTimer = null;
function save() {
  // Small debounce, then write atomically (tmp + rename) so a crash
  // mid-write can't corrupt data.json.
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const tmp = `${DATA_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data));
      fs.renameSync(tmp, DATA_FILE);
    } catch (err) {
      console.error("Could not save data.json:", err.message);
    }
  }, 100);
}

// ---------------------------------------------------------------- helpers

function normalizeUsername(raw) {
  return raw.trim().replace(/\s+/g, "-");
}

function isReservedGuestName(usernameKey) {
  const guestKey = normalizeUsername(GUEST_NAME).toLowerCase();
  return usernameKey === guestKey || usernameKey.startsWith(`${guestKey}-`);
}

function sha256Hex(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

const PW_ITERATIONS = 10_000;
function hashPassword(password, saltHex, iterations = PW_ITERATIONS) {
  return crypto
    .pbkdf2Sync(password, Buffer.from(saltHex, "hex"), iterations, 32, "sha256")
    .toString("hex");
}

function safeEqual(a, b) {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function findByUsernameKey(usernameKey) {
  return data.users.find((u) => u.usernameKey === usernameKey);
}

function isFounder(user) {
  return Boolean(user) && !user.isGuest && user.isFounder === true;
}

function shownName(displayName, username) {
  const trimmed = typeof displayName === "string" ? displayName.trim() : "";
  return trimmed ? trimmed : username;
}

// Stored avatar/icon: "preset:<id>" or a "data:image/...;base64,..." URL.
function resolvePicture(stored, presets) {
  if (!stored || typeof stored !== "string") return null;
  if (stored.startsWith("preset:")) {
    const id = stored.slice("preset:".length);
    return presets.includes(id) ? { kind: "preset", value: id } : null;
  }
  if (stored.startsWith("data:image/")) return { kind: "image", value: stored };
  return null;
}

function userOut(user) {
  return {
    username: user.username,
    displayName: user.displayName ?? null,
    isGuest: user.isGuest,
    isFounder: isFounder(user),
    avatar: resolvePicture(user.avatar, AVATAR_PRESETS),
  };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString("hex");
  data.sessions.push({
    userId,
    tokenHash: sha256Hex(token),
    expiresAt: Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000,
  });
  // Prune expired sessions while we're here.
  data.sessions = data.sessions.filter((s) => s.expiresAt > Date.now());
  save();
  return token;
}

function requireUser(token) {
  const tokenHash = sha256Hex(token);
  const session = data.sessions.find((s) => s.tokenHash === tokenHash);
  if (!session || session.expiresAt < Date.now()) {
    throw new Error("Your session expired. Please log in again.");
  }
  const user = data.users.find((u) => u.id === session.userId);
  if (!user) throw new Error("Your session expired. Please log in again.");
  return user;
}

function loadSiteSettings() {
  const row = data.siteSettings;
  return {
    name: row && typeof row.name === "string" && row.name.trim() ? row.name : DEFAULT_SITE_NAME,
    icon: resolvePicture(row ? row.icon : null, SITE_ICON_PRESETS),
  };
}

function messageOut(row) {
  const author = data.users.find((u) => u.id === row.userId);
  const username = author ? author.username : row.username;
  return {
    id: row.id,
    username,
    displayName: shownName(author ? author.displayName : null, username),
    isGuest: row.isGuest,
    isFounder: !row.isGuest && author ? isFounder(author) : false,
    body: row.body,
    createdAt: row.createdAt,
    avatar: resolvePicture(author ? author.avatar : null, AVATAR_PRESETS),
  };
}

function reviewOut(row) {
  const author = data.users.find((u) => u.id === row.userId);
  const username = author ? author.username : row.username;
  return {
    id: row.id,
    username,
    displayName: shownName(author ? author.displayName : null, username),
    isGuest: row.isGuest,
    isFounder: !row.isGuest && author ? isFounder(author) : false,
    rating: row.rating,
    feedback: row.feedback,
    idea: row.idea,
    createdAt: row.createdAt,
    avatar: resolvePicture(author ? author.avatar : null, AVATAR_PRESETS),
  };
}

// ------------------------------------------------------------- validation
// Same rules (and messages) as the original hub server.

function checkUsername(value) {
  if (typeof value !== "string") throw new Error("Type a username first.");
  const trimmed = value.trim();
  if (trimmed.length < 3) throw new Error("Username needs at least 3 characters.");
  if (trimmed.length > 20) throw new Error("Username can be at most 20 characters.");
  if (!USERNAME_RE.test(trimmed)) {
    throw new Error("Username can use letters, numbers, _ . and - only — no spaces (spaces become -).");
  }
  return value;
}

function checkPassword(value) {
  if (typeof value !== "string" || value.length < 6) {
    throw new Error("Password needs at least 6 characters.");
  }
  if (value.length > 72) throw new Error("Password can be at most 72 characters.");
  return value;
}

function checkToken(value) {
  if (typeof value !== "string" || value.length < 1 || value.length > 200) {
    throw new Error("Your session expired. Please log in again.");
  }
  return value;
}

function checkImage(image) {
  if (!image || typeof image !== "object") return null;
  const { dataBase64, mimeType } = image;
  if (!["image/png", "image/jpeg", "image/webp"].includes(mimeType)) {
    throw new Error("That picture type isn't supported. Use a PNG, JPG or WebP image.");
  }
  if (typeof dataBase64 !== "string" || dataBase64.length < 1 || dataBase64.length > 900_000) {
    throw new Error("That picture is too big. Try a smaller image.");
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(dataBase64)) {
    throw new Error("That picture couldn't be read. Try another image.");
  }
  return `data:${mimeType};base64,${dataBase64}`;
}

// ---------------------------------------------------------------- actions

const actions = {
  signUp(args) {
    const rawUsername = checkUsername(args.username);
    const password = checkPassword(args.password);
    const username = normalizeUsername(rawUsername);
    const usernameKey = username.toLowerCase();
    if (isReservedGuestName(usernameKey)) {
      throw new Error("That name is saved for guests. Pick another username.");
    }
    if (findByUsernameKey(usernameKey)) {
      throw new Error("That username is taken. Try another one, or log in.");
    }
    // The very first "Noxi" account (fresh hub, no founder yet) becomes
    // the Founder. Once a founder exists, taking the name "Noxi" later
    // never grants the crown or the Founder Editor.
    const founder =
      (usernameKey === "noxi" || usernameKey === "noxihub-offical") && !data.users.some((u) => u.isFounder);
    const salt = crypto.randomBytes(16).toString("hex");
    const user = {
      id: data.nextUserId++,
      username,
      usernameKey,
      passwordHash: hashPassword(password, salt),
      passwordSalt: salt,
      pwIterations: PW_ITERATIONS,
      isGuest: false,
      isFounder: founder,
      displayName: null,
      avatar: null,
      lastSeenAt: null,
    };
    data.users.push(user);
    const token = createSession(user.id);
    save();
    return { token, user: userOut(user) };
  },

  logIn(args) {
    const rawUsername = checkUsername(args.username);
    const password = checkPassword(args.password);
    const typed = rawUsername.trim();
    const hyphenated = normalizeUsername(typed).toLowerCase();
    const candidateKeys = [
      ...new Set([
        hyphenated,
        typed.replace(/\s+/g, " ").toLowerCase(),
        hyphenated.replace(/-/g, " "),
      ]),
    ];
    for (const key of candidateKeys) {
      const user = findByUsernameKey(key);
      if (!user || user.isGuest || !user.passwordHash || !user.passwordSalt) continue;
      if (!safeEqual(hashPassword(password, user.passwordSalt, user.pwIterations || 100_000), user.passwordHash)) continue;
      if ((user.pwIterations || 100_000) !== PW_ITERATIONS) { user.passwordHash = hashPassword(password, user.passwordSalt); user.pwIterations = PW_ITERATIONS; save(); }
      const token = createSession(user.id);
      return { token, user: userOut(user) };
    }
    throw new Error("Wrong username or password.");
  },

  guestLogin() {
    const taken = new Set(
      data.users.filter((u) => u.isGuest).map((u) => u.usernameKey),
    );
    let name = GUEST_NAME;
    if (taken.has(name)) {
      let n = 2;
      while (taken.has(`${GUEST_NAME} ${n}`)) n++;
      name = `${GUEST_NAME} ${n}`;
    }
    const user = {
      id: data.nextUserId++,
      username: name,
      usernameKey: name,
      passwordHash: null,
      passwordSalt: null,
      isGuest: true,
      isFounder: false,
      displayName: null,
      avatar: null,
      lastSeenAt: null,
    };
    data.users.push(user);
    const token = createSession(user.id);
    save();
    return { token, user: userOut(user) };
  },

  me(args) {
    try {
      return { user: userOut(requireUser(checkToken(args.token))) };
    } catch {
      return { user: null };
    }
  },

  logOut(args) {
    const tokenHash = sha256Hex(checkToken(args.token));
    data.sessions = data.sessions.filter((s) => s.tokenHash !== tokenHash);
    save();
    return { ok: true };
  },

  listMessages(args) {
    requireUser(checkToken(args.token));
    return { messages: data.messages.slice(-100).map(messageOut) };
  },

  sendMessage(args) {
    const user = requireUser(checkToken(args.token));
    if (typeof args.body !== "string" || !args.body.trim()) {
      throw new Error("Type a message first.");
    }
    const body = args.body.trim();
    if (body.length > 500) throw new Error("Messages can be at most 500 characters.");
    const last = [...data.messages].reverse().find((m) => m.userId === user.id);
    if (last && Date.now() - Date.parse(last.createdAt) < 800) {
      throw new Error("Slow down a tiny bit, then send again.");
    }
    const row = {
      id: data.nextMessageId++,
      userId: user.id,
      username: user.username,
      isGuest: user.isGuest,
      body,
      createdAt: new Date().toISOString(),
    };
    data.messages.push(row);
    if (data.messages.length > 2000) data.messages = data.messages.slice(-2000);
    save();
    return { message: messageOut(row) };
  },

  setAvatar(args) {
    const user = requireUser(checkToken(args.token));
    if (args.clear) {
      user.avatar = null;
    } else if (args.preset) {
      if (!AVATAR_PRESETS.includes(args.preset)) {
        throw new Error("Pick a preset picture or upload an image first.");
      }
      user.avatar = `preset:${args.preset}`;
    } else if (args.image) {
      user.avatar = checkImage(args.image);
    } else {
      throw new Error("Pick a preset picture or upload an image first.");
    }
    save();
    return { user: userOut(user) };
  },

  getSiteSettings() {
    return loadSiteSettings();
  },

  setSiteSettings(args) {
    const user = requireUser(checkToken(args.token));
    if (!isFounder(user)) {
      throw new Error("Only the Founder (Noxi) can change the site name and icon.");
    }
    if (args.name === undefined && !args.preset && !args.image && !args.clearIcon) {
      throw new Error("Type a new name or pick an icon first.");
    }
    const existing = data.siteSettings || { name: DEFAULT_SITE_NAME, icon: null };
    let icon = existing.icon ?? null;
    if (args.clearIcon) {
      icon = null;
    } else if (args.preset) {
      if (!SITE_ICON_PRESETS.includes(args.preset)) {
        throw new Error("Pick an icon first.");
      }
      icon = `preset:${args.preset}`;
    } else if (args.image) {
      icon = checkImage(args.image);
    }
    let name = existing.name ?? DEFAULT_SITE_NAME;
    if (args.name !== undefined) {
      if (typeof args.name !== "string" || !args.name.trim()) {
        throw new Error("The site name can't be empty.");
      }
      name = args.name.trim();
      if (name.length > 40) throw new Error("The site name can be at most 40 characters.");
    }
    data.siteSettings = { name, icon };
    save();
    return loadSiteSettings();
  },

  submitReview(args) {
    const user = requireUser(checkToken(args.token));
    const rating = args.rating;
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new Error("Pick a star rating first.");
    }
    for (const field of ["feedback", "idea"]) {
      if (args[field] !== undefined && typeof args[field] !== "string") {
        throw new Error("Write a little feedback or an idea first, then send it.");
      }
      if (typeof args[field] === "string" && args[field].trim().length > 500) {
        throw new Error(
          field === "feedback"
            ? "Feedback can be at most 500 characters."
            : "Ideas can be at most 500 characters.",
        );
      }
    }
    const feedback = args.feedback && args.feedback.trim() ? args.feedback.trim() : null;
    const idea = args.idea && args.idea.trim() ? args.idea.trim() : null;
    if (!feedback && !idea) {
      throw new Error("Write a little feedback or an idea first, then send it.");
    }
    const last = [...data.reviews].reverse().find((r) => r.userId === user.id);
    if (last && Date.now() - Date.parse(last.createdAt) < 3000) {
      throw new Error("Slow down a tiny bit, then send again.");
    }
    const row = {
      id: data.nextReviewId++,
      userId: user.id,
      username: user.username,
      isGuest: user.isGuest,
      rating,
      feedback,
      idea,
      createdAt: new Date().toISOString(),
    };
    data.reviews.push(row);
    if (data.reviews.length > 1000) data.reviews = data.reviews.slice(-1000);
    save();
    return { review: reviewOut(row) };
  },

  listReviews() {
    const rows = [...data.reviews].reverse().slice(0, 60);
    const reviews = rows.map(reviewOut);
    const average =
      reviews.length > 0
        ? reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length
        : null;
    return { reviews, total: data.reviews.length, average };
  },

  setDisplayName(args) {
    const user = requireUser(checkToken(args.token));
    if (typeof args.displayName !== "string") {
      throw new Error("Type a display name first.");
    }
    if (args.displayName.trim().length > 30) {
      throw new Error("Display name can be at most 30 characters.");
    }
    const cleaned = args.displayName.replace(/\s+/g, " ").trim();
    user.displayName = cleaned ? cleaned : null;
    save();
    return { user: userOut(user) };
  },

  changeUsername(args) {
    const user = requireUser(checkToken(args.token));
    const rawUsername = checkUsername(args.username);
    if (user.isGuest || !user.passwordHash || !user.passwordSalt) {
      throw new Error(
        "Guests can't change their username — create an account to pick your own name.",
      );
    }
    if (!args.password || typeof args.password !== "string") {
      throw new Error("Type your password to confirm the username change.");
    }
    if (args.password.length > 72) {
      throw new Error("Password can be at most 72 characters.");
    }
    if (!safeEqual(hashPassword(args.password, user.passwordSalt, user.pwIterations || 100_000), user.passwordHash)) {
      throw new Error("That password isn't right. Try again.");
    }
    const username = normalizeUsername(rawUsername);
    const usernameKey = username.toLowerCase();
    if (username === user.username) throw new Error("That's already your username.");
    if (isReservedGuestName(usernameKey)) {
      throw new Error("That name is saved for guests. Pick another username.");
    }
    const taken = findByUsernameKey(usernameKey);
    if (taken && taken.id !== user.id) {
      throw new Error("That username is taken. Try another one.");
    }
    user.username = username;
    user.usernameKey = usernameKey;
    for (const m of data.messages) if (m.userId === user.id) m.username = username;
    for (const r of data.reviews) if (r.userId === user.id) r.username = username;
    save();
    return { user: userOut(user) };
  },

  heartbeat(args) {
    const user = requireUser(checkToken(args.token));
    const now = Date.now();
    user.lastSeenAt = now; // presence is ephemeral — no need to save
    const people = data.users
      .filter((u) => u.lastSeenAt && u.lastSeenAt > now - 30_000)
      .sort((a, b) => b.lastSeenAt - a.lastSeenAt)
      .slice(0, 50)
      .map((u) => ({
        username: u.username,
        displayName: shownName(u.displayName, u.username),
        isGuest: u.isGuest,
        isFounder: isFounder(u),
        avatar: resolvePicture(u.avatar, AVATAR_PRESETS),
      }));
    return { online: people.length, people };
  },
};

// ------------------------------------------------------------------ http

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res, status, value) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

function handleActions(req, res) {
  const chunks = [];
  let size = 0;
  req.on("data", (chunk) => {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      sendJson(res, 413, { error: "That upload is too big. Try a smaller image." });
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on("end", () => {
    let payload;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    } catch {
      sendJson(res, 400, { error: "Something went wrong. Please try again." });
      return;
    }
    const handler = actions[payload.action];
    if (!handler) {
      sendJson(res, 400, { error: "Something went wrong. Please try again." });
      return;
    }
    try {
      const result = handler(payload.args && typeof payload.args === "object" ? payload.args : {});
      sendJson(res, 200, { data: result });
    } catch (err) {
      // The client shows this message to the user as-is.
      sendJson(res, 400, { error: err.message || "Something went wrong. Please try again." });
    }
  });
  req.on("error", () => {});
}

const server = http.createServer((req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400);
    res.end("Bad request");
    return;
  }

  if (pathname === "/actions") {
    if (req.method !== "POST") {
      sendJson(res, 405, { error: "Something went wrong. Please try again." });
      return;
    }
    handleActions(req, res);
    return;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405);
    res.end("Method not allowed");
    return;
  }

  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const filePath = path.join(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== PUBLIC_DIR) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  fs.readFile(filePath, (err, content) => {
    if (err) {
      // Unknown paths fall back to the hub itself (single-page app).
      fs.readFile(path.join(PUBLIC_DIR, "index.html"), (err2, index) => {
        if (err2) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        res.writeHead(200, { "content-type": MIME[".html"] });
        res.end(req.method === "HEAD" ? undefined : index);
      });
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
    });
    res.end(req.method === "HEAD" ? undefined : content);
  });
});

server.listen(PORT, () => {
  console.log(`Noxi hub is running on port ${PORT}`);
});
