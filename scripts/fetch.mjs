#!/usr/bin/env node
/**
 * Pulls your Postcrossing history into data/raw.json.
 *
 * The /user/<name>/map page defines two globals, `sentPostcards` and
 * `receivedPostcards`, keyed by postcard id and carrying the partner's exact
 * lat/lon. That single page is the whole dataset — no pagination, no API key,
 * one request per refresh.
 *
 * Auth: POSTCROSSING_COOKIE (preferred) or POSTCROSSING_USER + POSTCROSSING_PASS.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) postcrossing-map/0.1 (personal archive)";

// ---- credentials -------------------------------------------------------------
/**
 * Reads a secret from the macOS Keychain.
 *
 * Preferred over .env: the file on disk is encrypted, unlocked with the login
 * password, readable only by your user account, and never sits in the project
 * directory where it could be committed, rsynced, or picked up by a backup. The
 * value is passed straight from `security` into this process, so it is not in
 * the shell history, not in the environment of other processes, and not printed.
 *
 * Store one (you will be prompted, so the secret never reaches your history):
 *   security add-generic-password -s postcrossing-map -a cookie -w
 *   security add-generic-password -s postcrossing-map -a password -w
 *
 * Change one later:
 *   security add-generic-password -s postcrossing-map -a cookie -w -U
 * Delete one:
 *   security delete-generic-password -s postcrossing-map -a cookie
 */
function keychain(account) {
  try {
    return execFileSync(
      "security",
      ["find-generic-password", "-s", "postcrossing-map", "-a", account, "-w"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch {
    return "";
  }
}

// ---- tiny .env loader (no dependency) ---------------------------------------
if (existsSync(join(ROOT, ".env"))) {
  for (const line of readFileSync(join(ROOT, ".env"), "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

// Order: environment (for CI), then Keychain, then .env. Keychain beats .env so
// that adding one is enough to retire the plaintext copy.
const USER = process.env.POSTCROSSING_USER || keychain("username");
const COOKIE = process.env.POSTCROSSING_COOKIE || keychain("cookie");
const PASSWORD = process.env.POSTCROSSING_PASS || keychain("password");

if (!USER) {
  die(
    "No username. Either:\n" +
    "    security add-generic-password -s postcrossing-map -a username -w\n" +
    "  or set POSTCROSSING_USER in .env",
  );
}

function die(msg) {
  console.error(`\n  ✗ ${msg}\n`);
  process.exit(1);
}

// ---- cookie jar --------------------------------------------------------------
const jar = new Map();
function remember(res) {
  for (const raw of res.headers.getSetCookie?.() ?? []) {
    const [pair] = raw.split(";");
    const i = pair.indexOf("=");
    if (i > 0) jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
  }
}
const cookieHeader = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");

async function get(url, redirects = 0) {
  if (new URL(url).origin !== "https://www.postcrossing.com") {
    die("Refusing to send Postcrossing cookies to another origin.");
  }
  const res = await fetch(url, {
    headers: { "user-agent": UA, cookie: cookieHeader() },
    redirect: "manual",
  });
  remember(res);
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("location");
    if (!loc || redirects >= 5) die("Unexpected redirect from Postcrossing.");
    return get(new URL(loc, url).href, redirects + 1);
  }
  return res;
}

// ---- auth --------------------------------------------------------------------
async function login() {
  if (COOKIE) {
    // Accept either "name=value" or a bare value for the default session cookie.
    const c = COOKIE.trim();
    if (c.includes("=")) {
      for (const part of c.split(/;\s*/)) {
        const i = part.indexOf("=");
        if (i > 0) jar.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
      }
    } else {
      jar.set("symfony", c);
    }
    console.error("  · authenticating with a saved session cookie");
    return;
  }

  const pass = PASSWORD;
  if (!pass) {
    die(
      "No credential. Store one in the Keychain (you will be prompted, so it\n" +
      "  never touches your shell history):\n" +
      "    security add-generic-password -s postcrossing-map -a cookie -w\n" +
      "  A session cookie is preferred over a password: it is revocable by\n" +
      "  logging out, and it cannot change your account.",
    );
  }

  console.error("  · logging in as", USER);
  const page = await get("https://www.postcrossing.com/login");
  const html = await page.text();
  const csrf = html.match(/name="signin\[_csrf_token\]"\s+value="([^"]+)"/)?.[1];
  if (!csrf) die("Could not find the CSRF token — the login form changed.");

  const body = new URLSearchParams({
    "signin[_csrf_token]": csrf,
    "signin[username]": USER,
    "signin[password]": pass,
    "signin[remember]": "1",
  });
  const res = await fetch("https://www.postcrossing.com/login", {
    method: "POST",
    headers: {
      "user-agent": UA,
      cookie: cookieHeader(),
      "content-type": "application/x-www-form-urlencoded",
    },
    body,
    redirect: "manual",
  });
  remember(res);
  if (res.status !== 302) die("Login failed — check your credentials.");
}

// ---- extract the two globals -------------------------------------------------
/** Pull `name = {...};` out of page source by balanced-brace matching. */
function extractObject(src, name) {
  const at = src.search(new RegExp(`\\b${name}\\s*=\\s*\\{`));
  if (at === -1) die(`Could not find \`${name}\` on the map page.`);
  const start = src.indexOf("{", at);
  let depth = 0, inStr = null, esc = false;
  for (let i = start; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === "\\") esc = true;
      else if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === '"' || ch === "'") inStr = ch;
    else if (ch === "{") depth++;
    else if (ch === "}" && --depth === 0) return JSON.parse(src.slice(start, i + 1));
  }
  die(`Unbalanced braces while reading \`${name}\`.`);
}

// ---- main --------------------------------------------------------------------
await login();

const url = `https://www.postcrossing.com/user/${USER}/map`;
console.error("  · fetching", url);
const res = await get(url);
const html = await res.text();
if (/Log in to see this content/.test(html)) die("Not authenticated — cookie expired? Re-copy it, or use POSTCROSSING_PASS.");

const sent = extractObject(html, "sentPostcards");
const received = extractObject(html, "receivedPostcards");

const pack = (obj, dir) =>
  Object.entries(obj).map(([id, c]) => {
    const p = dir === "sent" ? c.to : c.from;
    return {
      id, dir,
      lat: p?.lat, lon: p?.lon, user: p?.username,
      received_date: Number(c.received_date),
      days: c.days,
      dist_mi: c.dist,
    };
  });

const all = [...pack(sent, "sent"), ...pack(received, "received")];
const missing = all.filter((r) => r.lat == null).length;

writeFileSync(join(ROOT, "data", "raw.json"), JSON.stringify(all));
console.error(
  `\n  ✓ ${all.length} cards (${Object.keys(sent).length} sent, ` +
  `${Object.keys(received).length} received)` +
  (missing ? `, ${missing} without coordinates` : "") +
  `\n    → data/raw.json\n\n  Next: npm run data\n`
);
