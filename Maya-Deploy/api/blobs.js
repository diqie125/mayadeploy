"use strict";
const { gh, handle, httpErr, vName, vPath } = require("./_lib");

const MAX_FILES = 60;

/* Unggah sekelompok berkas sebagai git blob. Masukan: { owner, repo, files:[{path, content(base64)}] } */
module.exports = handle(["POST"], async function (req) {
  const b = req.body || {};
  const owner = vName(b.owner, "Pemilik"), repo = vName(b.repo, "Repositori");
  const files = Array.isArray(b.files) ? b.files : [];
  if (!files.length) throw httpErr(400, "Tidak ada berkas.");
  if (files.length > MAX_FILES) throw httpErr(400, "Terlalu banyak berkas dalam satu permintaan.");
  files.forEach(function (f) {
    vPath(f && f.path);
    if (typeof f.content !== "string") throw httpErr(400, "Isi berkas harus base64.");
  });
  const out = new Array(files.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= files.length) return;
      const r = await gh("POST", "/repos/" + owner + "/" + repo + "/git/blobs", { content: files[i].content, encoding: "base64" });
      out[i] = { path: files[i].path, sha: r.data.sha };
    }
  }
  const n = Math.min(4, files.length), ws = [];
  for (let k = 0; k < n; k++) ws.push(worker());
  await Promise.all(ws);
  return { blobs: out };
});
