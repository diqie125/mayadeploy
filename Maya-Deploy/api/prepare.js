"use strict";
const { gh, handle, httpErr, vName, vBranch } = require("./_lib");

/* Ambil sha commit ujung branch. null = branch belum ada, "EMPTY" = repositori masih kosong. */
async function getHead(owner, repo, branch) {
  const r = await gh("GET", "/repos/" + owner + "/" + repo + "/git/ref/heads/" + branch.split("/").map(encodeURIComponent).join("/"), undefined, [404, 409]);
  if (r.status === 409) return "EMPTY";
  if (r.status === 404) return null;
  return r.data.object.sha;
}

/* Repositori kosong tidak bisa menerima git data API: buat commit awal lewat Contents API. */
async function seed(owner, repo, branch) {
  await gh("PUT", "/repos/" + owner + "/" + repo + "/contents/README.md", {
    message: "Initial commit",
    content: Buffer.from("# " + repo + "\n").toString("base64"),
    branch: branch
  });
}

/*
  Menyiapkan repositori tujuan.
  Masukan : { repo:"nama" | "pemilik/nama", branch?, private?, createIfMissing?, dryRun? }
  Keluaran: { owner, repo, branch, exists, created, private, baseSha, newBranch, defaultBranch, html_url }
*/
module.exports = handle(["POST"], async function (req) {
  const b = req.body || {};
  let owner = null, name = String(b.repo || "").trim();
  if (name.indexOf("/") !== -1) { const p = name.split("/"); owner = p[0]; name = p[1]; }
  name = vName(name, "Nama repositori");
  if (owner) owner = vName(owner, "Pemilik repositori");
  const me = (await gh("GET", "/user")).data.login;
  if (!owner) owner = me;
  const wantBranch = b.branch ? vBranch(b.branch) : null;

  const base = "/repos/" + owner + "/" + name;
  let info = await gh("GET", base, undefined, [404]);
  let created = false;
  if (info.status === 404) {
    if (b.dryRun) return { owner: owner, repo: name, exists: false, private: b.private !== false };
    if (!b.createIfMissing) throw httpErr(404, "Repositori " + owner + "/" + name + " tidak ditemukan.");
    const body = { name: name, private: b.private !== false, auto_init: true, description: "Dikirim oleh Maya Deploy" };
    const c = owner === me ? await gh("POST", "/user/repos", body) : await gh("POST", "/orgs/" + owner + "/repos", body);
    info = { data: c.data, status: 200 };
    created = true;
  }
  if (b.dryRun) return { owner: owner, repo: name, exists: true, private: !!info.data.private };
  if (info.data.permissions && info.data.permissions.push === false) throw httpErr(403, "Token tidak punya izin menulis ke " + owner + "/" + name + ".");
  if (info.data.archived) throw httpErr(409, "Repositori " + owner + "/" + name + " diarsipkan (read-only).");

  const defaultBranch = info.data.default_branch || "main";
  const branch = wantBranch || defaultBranch;
  let head = await getHead(owner, name, branch);
  if (head === "EMPTY") { await seed(owner, name, branch); head = await getHead(owner, name, branch); }

  let newBranch = false, baseSha = head;
  if (head === null) {
    // Branch baru: cabang dari branch bawaan.
    let d = await getHead(owner, name, defaultBranch);
    if (d === "EMPTY") { await seed(owner, name, defaultBranch); d = await getHead(owner, name, defaultBranch); }
    if (!d) throw httpErr(409, "Branch bawaan repositori tidak ditemukan.");
    baseSha = d; newBranch = true;
  }
  return {
    owner: owner, repo: name, branch: branch, exists: !created, created: created, private: !!info.data.private,
    baseSha: baseSha, newBranch: newBranch, defaultBranch: defaultBranch, html_url: info.data.html_url
  };
});
