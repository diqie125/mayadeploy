/* Maya Deploy API (klien) v1.0.0
   Dipakai Maya Work Asisten: kirim zip / kumpulan berkas ke repositori GitHub.
   - Zip dibaca langsung di perangkat (DecompressionStream, tanpa library tambahan).
   - Berkas diunggah per batch ke /api/blobs, lalu satu commit atomik lewat /api/commit.
   - Token GitHub TIDAK pernah ada di aplikasi; hanya tersimpan di Vercel. */
"use strict";

export const VERSION = "1.0.0";

const ORIGIN = new URL(import.meta.url).origin;
const MAX_FILE_BYTES = 3 * 1024 * 1024;      // batas satu berkas (batas body Vercel 4,5 MB, base64 +33%)
const BATCH_BYTES = 2.4 * 1024 * 1024;       // total mentah per permintaan unggah
const BATCH_FILES = 40;
const MAX_FILES = 3000;
const SCAN_MAX_BYTES = 300 * 1024;

const IGNORE_DIRS = [".git", "node_modules", "__MACOSX", ".idea", ".gradle", ".vs", ".vscode-test"];
const IGNORE_FILES = [".DS_Store", "Thumbs.db", "desktop.ini"];

/* ---------------------------------------------------------------- util */
function err(message, code) { const e = new Error(message); if (code) e.code = code; return e; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function bytesToB64(u8) {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}

async function inflateRaw(u8) {
  if (typeof DecompressionStream !== "function") throw err("Perangkat ini belum mendukung membuka zip (perlu WebView/Chrome versi baru).", "NO_DS");
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ------------------------------------------------------------ zip reader */
/* Mengembalikan daftar entri {name, dir, size, mode, read()}. Mendukung method 0 (stored) dan 8 (deflate). */
export async function openZip(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw err("Berkas ini bukan zip yang valid.", "BAD_ZIP");
  let count = dv.getUint16(eocd + 10, true);
  const cdOff = dv.getUint32(eocd + 16, true);
  if (count === 0xffff || cdOff === 0xffffffff) throw err("Zip64 (zip sangat besar) belum didukung.", "ZIP64");
  const td = new TextDecoder("utf-8");
  const entries = [];
  let p = cdOff;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || dv.getUint32(p, true) !== 0x02014b50) throw err("Daftar isi zip rusak.", "BAD_ZIP");
    const madeBy = dv.getUint16(p + 4, true), flags = dv.getUint16(p + 8, true), method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const ext = dv.getUint32(p + 38, true), lho = dv.getUint32(p + 42, true);
    const name = td.decode(buf.subarray(p + 46, p + 46 + nl));
    p += 46 + nl + el + cl;
    const unixMode = (madeBy >> 8) === 3 ? (ext >>> 16) : 0;
    entries.push({
      name: name, dir: name.endsWith("/"), size: usize, mode: (unixMode & 0o111) ? "100755" : "100644",
      encrypted: !!(flags & 1), method: method,
      read: async function () {
        if (flags & 1) throw err("Zip berpassword tidak didukung.", "ENCRYPTED");
        if (dv.getUint32(lho, true) !== 0x04034b50) throw err("Zip rusak: " + name, "BAD_ZIP");
        const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
        const raw = buf.subarray(start, start + csize);
        if (method === 0) return raw;
        if (method === 8) return inflateRaw(raw);
        throw err("Metode kompresi zip tidak didukung (" + method + "): " + name, "METHOD");
      }
    });
  }
  return entries;
}

/* ------------------------------------------------------- filter & rahasia */
function cleanPath(name) {
  let s = String(name).replace(/\\/g, "/").replace(/^(\.\/)+/, "").replace(/^\/+/, "");
  return s;
}

function ignoredReason(path, hasGradle) {
  const parts = path.split("/");
  const file = parts[parts.length - 1];
  if (parts.indexOf("..") !== -1) return "path tidak aman";
  for (let i = 0; i < parts.length - 1; i++) {
    if (IGNORE_DIRS.indexOf(parts[i]) !== -1) return "folder " + parts[i];
    if (hasGradle && parts[i] === "build") return "folder build (hasil kompilasi)";
  }
  if (IGNORE_FILES.indexOf(file) !== -1) return "berkas sistem";
  return null;
}

const SECRET_NAME = /(^|\/)(\.env(\..*)?|id_rsa|id_ed25519|.*\.(pem|p12|pfx|jks|keystore))$/i;
const SECRET_TEXT = /(gsk_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_\-]{30,}|AQ\.[A-Za-z0-9_\-]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-[A-Za-z0-9_\-]{20,}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----)/;
const TEXT_EXT = /\.(js|mjs|cjs|ts|tsx|jsx|json|html?|css|txt|md|xml|yml|yaml|toml|ini|cfg|conf|env|properties|gradle|java|kt|py|rb|php|sh|bat|swift|go|rs|c|h|cpp)$/i;

/* ------------------------------------------------------- baca & siapkan */
/* Menyaring entri zip menjadi daftar berkas siap kirim. */
export function planEntries(entries, opts) {
  opts = opts || {};
  const files = [], skipped = [];
  const live = entries.filter((e) => !e.dir).map((e) => ({ e: e, path: cleanPath(e.name) })).filter((x) => x.path);
  const hasGradle = live.some((x) => /(^|\/)build\.gradle(\.kts)?$/.test(x.path));
  let kept = [];
  live.forEach((x) => {
    const why = ignoredReason(x.path, hasGradle);
    if (why) { skipped.push({ path: x.path, reason: why }); return; }
    if (x.e.encrypted) { skipped.push({ path: x.path, reason: "terenkripsi" }); return; }
    if (x.e.size > MAX_FILE_BYTES) { skipped.push({ path: x.path, reason: "lebih dari 3 MB" }); return; }
    kept.push(x);
  });
  // Buang folder induk tunggal (mis. MyProject/...), seperti hasil "Compress folder".
  let root = null;
  if (opts.stripRoot !== false && kept.length) {
    const first = kept[0].path.split("/")[0];
    if (kept.every((x) => x.path.indexOf("/") > 0 && x.path.split("/")[0] === first)) root = first;
  }
  kept.forEach((x) => {
    const path = root ? x.path.slice(root.length + 1) : x.path;
    if (path) files.push({ path: path, size: x.e.size, mode: x.e.mode, read: x.e.read });
  });
  if (files.length > MAX_FILES) throw err("Terlalu banyak berkas (" + files.length + "). Maksimal " + MAX_FILES + ".", "TOO_MANY");
  return { files: files, skipped: skipped, root: root };
}

/* Pindai rahasia di berkas teks kecil. Mengembalikan [{path, kind}]. */
export async function scanSecrets(files) {
  const hits = [];
  for (const f of files) {
    if (SECRET_NAME.test(f.path)) { hits.push({ path: f.path, kind: "berkas kunci/rahasia" }); continue; }
    if (f.size > SCAN_MAX_BYTES || !(TEXT_EXT.test(f.path) || f.path.indexOf(".") === -1)) continue;
    try {
      const txt = new TextDecoder("utf-8").decode(await f.read());
      if (SECRET_TEXT.test(txt)) hits.push({ path: f.path, kind: "API key / kunci di dalam teks" });
    } catch (e) { /* abaikan berkas yang gagal dibaca saat pemindaian */ }
  }
  return hits;
}

/* ---------------------------------------------------------------- jaringan */
async function call(cfg, path, body, method) {
  const url = (cfg.baseUrl || ORIGIN) + path;
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, {
        method: method || "POST",
        headers: { "Content-Type": "application/json", "X-Maya-Key": cfg.key || "", "X-GitHub-Token": cfg.ghToken || "" },
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      let data = null;
      try { data = await r.json(); } catch (e) { data = null; }
      if (r.ok) return data;
      const msg = (data && data.error) || (r.status === 413 ? "Permintaan terlalu besar." : "HTTP " + r.status);
      const e = err(msg, data && data.code); e.status = r.status;
      if (r.status < 500 && r.status !== 429) throw e;   // kesalahan permanen: jangan diulang
      last = e;
    } catch (e) {
      if (e && e.status && e.status < 500 && e.status !== 429) throw e;
      last = e && e.message ? e : err("Tidak bisa terhubung ke Maya Deploy. Periksa internet dan URL-nya.", "NETWORK");
    }
    await sleep(700 * (attempt + 1));
  }
  throw last;
}

export function checkConnection(cfg) { return call(cfg, "/api/health", undefined, "GET"); }
export function login(cfg, deviceCode) { return call(cfg, "/api/login", deviceCode ? { device_code: deviceCode } : {}); }
export function listRepos(cfg) { return call(cfg, "/api/repos", undefined, "GET"); }

/* ------------------------------------------------------------------ deploy */
/*
  deployZip(file, { key, baseUrl?, repo, branch?, private?, message?, mode?, allowSecrets?, onProgress? })
  repo: "nama" atau "pemilik/nama". Repositori dibuat bila belum ada (privat secara bawaan).
*/
export async function deployZip(file, opts) {
  const o = opts || {};
  const cfg = { baseUrl: o.baseUrl, key: o.key, ghToken: o.ghToken };
  const say = (stage, message, percent) => { try { o.onProgress && o.onProgress({ stage: stage, message: message, percent: percent }); } catch (e) {} };
  if (!o.key) throw err("Kunci Maya Deploy belum diisi di Pengaturan.", "NO_KEY");
  if (!o.repo) throw err("Nama repositori belum ditentukan.", "NO_REPO");

  say("prepare", "Membaca isi zip...", 2);
  const plan = planEntries(await openZip(file), { stripRoot: o.stripRoot });
  if (!plan.files.length) throw err("Zip kosong, atau semua isinya terlewat oleh filter.", "EMPTY");

  say("prepare", "Memeriksa berkas sensitif...", 5);
  const secrets = await scanSecrets(plan.files);
  const wantPrivate = o.private !== false;
  const pre = await call(cfg, "/api/prepare", { repo: o.repo, branch: o.branch, private: wantPrivate, dryRun: true });
  if (secrets.length && !pre.private && !o.allowSecrets) {
    const e = err("Ditemukan " + secrets.length + " berkas berisi kunci/rahasia dan repositori ini PUBLIK. Pengiriman dibatalkan.", "SECRETS");
    e.secrets = secrets; throw e;
  }

  say("prepare", "Menyiapkan repositori " + pre.owner + "/" + pre.repo + "...", 8);
  const info = await call(cfg, "/api/prepare", { repo: o.repo, branch: o.branch, private: wantPrivate, createIfMissing: true });

  // Unggah berkas per batch.
  const total = plan.files.reduce((s, f) => s + f.size, 0) || 1;
  const tree = [];
  let batch = [], batchBytes = 0, doneBytes = 0;
  async function flush() {
    if (!batch.length) return;
    const res = await call(cfg, "/api/blobs", { owner: info.owner, repo: info.repo, files: batch.map((b) => ({ path: b.path, content: b.content })) });
    res.blobs.forEach((bl, i) => tree.push({ path: bl.path, sha: bl.sha, mode: batch[i].mode }));
    doneBytes += batchBytes;
    batch = []; batchBytes = 0;
    say("upload", "Mengunggah berkas (" + tree.length + "/" + plan.files.length + ")...", 10 + Math.round((doneBytes / total) * 80));
  }
  say("upload", "Mengunggah berkas (0/" + plan.files.length + ")...", 10);
  for (const f of plan.files) {
    const bytes = await f.read();
    if (batch.length && (batchBytes + bytes.length > BATCH_BYTES || batch.length >= BATCH_FILES)) await flush();
    batch.push({ path: f.path, mode: f.mode, content: bytesToB64(bytes) });
    batchBytes += bytes.length;
  }
  await flush();

  say("commit", "Membuat commit di GitHub...", 92);
  const msg = o.message || ("Deploy dari Maya (" + plan.files.length + " berkas)");
  const done = await call(cfg, "/api/commit", {
    owner: info.owner, repo: info.repo, branch: info.branch, message: msg, mode: o.mode === "replace" ? "replace" : "merge",
    baseSha: info.baseSha, newBranch: info.newBranch, tree: tree
  });
  say("done", "Selesai.", 100);
  return {
    owner: info.owner, repo: info.repo, branch: info.branch, created: info.created, private: info.private,
    files: plan.files.length, bytes: total, skipped: plan.skipped, strippedRoot: plan.root,
    secrets: secrets, commitSha: done.commitSha, commitUrl: done.commitUrl, repoUrl: done.repoUrl, branchUrl: done.branchUrl
  };
}
