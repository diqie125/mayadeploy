/* Maya Deploy - pustaka bersama untuk semua endpoint. */
"use strict";
const crypto = require("crypto");
const { AsyncLocalStorage } = require("async_hooks");
const vault = require("./_crypto");
const ctx = new AsyncLocalStorage();   // token milik pengguna, terpisah per permintaan

const GH = process.env.GITHUB_API_BASE || "https://api.github.com";

function httpErr(status, message, extra) {
  const e = new Error(message);
  e.status = status;
  if (extra) Object.assign(e, extra);
  return e;
}

function setCors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Maya-Key, X-GitHub-Token");
  res.setHeader("Access-Control-Max-Age", "86400");
  res.setHeader("Cache-Control", "no-store");
}

function checkKey(req) {
  const want = process.env.MAYA_DEPLOY_KEY || "";
  if (want.length < 16) throw httpErr(500, "MAYA_DEPLOY_KEY belum diatur di Vercel (minimal 16 karakter).");
  const got = String(req.headers["x-maya-key"] || "");
  const a = Buffer.from(got), b = Buffer.from(want);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) throw httpErr(401, "Kunci Maya Deploy salah.");
}

function token() {
  const t = ctx.getStore();
  if (!t) throw httpErr(401, "Belum login GitHub. Buka Pengaturan > Maya Deploy > Login GitHub.");
  return vault.open(t);
}

/* Bungkus handler: CORS, preflight, autentikasi, dan error JSON seragam. */
function handle(methods, fn) {
  return async function (req, res) {
    setCors(res);
    if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
    try {
      if (methods.indexOf(req.method) === -1) throw httpErr(405, "Metode tidak didukung.");
      checkKey(req);
      const out = await ctx.run(String(req.headers["x-github-token"] || ""), () => fn(req));
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(out));
    } catch (e) {
      res.statusCode = e.status || 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: String(e.message || e), code: e.code || undefined }));
    }
  };
}

/* Panggilan ke GitHub REST API. Mengembalikan {status, data}; lempar error bila bukan 2xx kecuali status ada di `allow`. */
async function gh(method, path, body, allow) {
  const r = await fetch(GH + path, {
    method,
    headers: {
      Authorization: "Bearer " + token(),
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "maya-deploy",
      "Content-Type": "application/json"
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  let data = null;
  const txt = await r.text();
  try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = { message: txt.slice(0, 200) }; }
  if (r.ok || (allow && allow.indexOf(r.status) !== -1)) return { status: r.status, data: data, headers: r.headers };
  let msg = (data && data.message) || ("HTTP " + r.status);
  if (r.status === 401) msg = "Sesi GitHub tidak berlaku. Login ulang di Pengaturan > Maya Deploy.";
  else if (r.status === 403 && /rate limit|abuse|secondary/i.test(msg)) msg = "GitHub membatasi laju permintaan. Tunggu sebentar lalu ulangi.";
  else if (r.status === 403 || r.status === 404) msg += " (periksa izin akunmu untuk repositori ini)";
  throw httpErr(r.status === 401 ? 502 : (r.status >= 500 ? 502 : r.status), "GitHub: " + msg);
}

const NAME_RE = /^[A-Za-z0-9_.-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9_./-]{1,100}$/;

function vName(v, what) {
  v = String(v || "");
  if (!NAME_RE.test(v) || v === "." || v === ".." || /\.git$/i.test(v)) throw httpErr(400, what + " tidak valid.");
  return v;
}
function vBranch(v) {
  v = String(v || "");
  if (!BRANCH_RE.test(v) || v.indexOf("..") !== -1 || /^[/.]|[/.]$|\/\//.test(v) || /\.lock$/.test(v)) throw httpErr(400, "Nama branch tidak valid.");
  return v;
}
function vPath(p) {
  p = String(p || "");
  if (!p || p.length > 300 || p[0] === "/" || p.indexOf("\\") !== -1 || p.indexOf("\0") !== -1) throw httpErr(400, "Path berkas tidak valid: " + p.slice(0, 80));
  const parts = p.split("/");
  for (let i = 0; i < parts.length; i++) {
    const s = parts[i];
    if (!s || s === "." || s === ".." || s.toLowerCase() === ".git") throw httpErr(400, "Path berkas tidak valid: " + p.slice(0, 80));
  }
  return p;
}

module.exports = { gh, handle, httpErr, vName, vBranch, vPath };
