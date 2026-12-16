"use strict";
const { gh, handle, httpErr, vName, vBranch, vPath } = require("./_lib");

/*
  Satu commit atomik berisi semua berkas.
  Masukan: { owner, repo, branch, message, mode:"merge"|"replace", baseSha, newBranch,
             tree:[{path, sha, mode?}] }
  merge   = berkas di zip menimpa/menambah, berkas lain di repo dibiarkan.
  replace = isi repo menjadi persis sama dengan zip (berkas lain dihapus dalam commit ini; riwayat git tetap ada).
*/
module.exports = handle(["POST"], async function (req) {
  const b = req.body || {};
  const owner = vName(b.owner, "Pemilik"), repo = vName(b.repo, "Repositori"), branch = vBranch(b.branch);
  const tree = Array.isArray(b.tree) ? b.tree : [];
  if (!tree.length) throw httpErr(400, "Tidak ada berkas untuk di-commit.");
  if (tree.length > 5000) throw httpErr(400, "Terlalu banyak berkas (maks 5000).");
  const base = "/repos/" + owner + "/" + repo;
  const message = String(b.message || "Deploy dari Maya").slice(0, 500);
  const replace = b.mode === "replace";

  const entries = tree.map(function (t) {
    vPath(t.path);
    if (!/^[0-9a-f]{40}$/.test(String(t.sha))) throw httpErr(400, "SHA blob tidak valid.");
    return { path: t.path, mode: t.mode === "100755" ? "100755" : "100644", type: "blob", sha: t.sha };
  });

  let parent = null, baseTree = null;
  if (b.baseSha) {
    if (!/^[0-9a-f]{40}$/.test(String(b.baseSha))) throw httpErr(400, "baseSha tidak valid.");
    parent = b.baseSha;
    if (!replace) baseTree = (await gh("GET", base + "/git/commits/" + parent)).data.tree.sha;
  }
  const treeBody = { tree: entries };
  if (baseTree) treeBody.base_tree = baseTree;
  const t = await gh("POST", base + "/git/trees", treeBody);
  const c = await gh("POST", base + "/git/commits", { message: message, tree: t.data.sha, parents: parent ? [parent] : [] });

  if (b.newBranch) await gh("POST", base + "/git/refs", { ref: "refs/heads/" + branch, sha: c.data.sha });
  else await gh("PATCH", base + "/git/refs/heads/" + branch.split("/").map(encodeURIComponent).join("/"), { sha: c.data.sha, force: false });

  return {
    commitSha: c.data.sha,
    commitUrl: "https://github.com/" + owner + "/" + repo + "/commit/" + c.data.sha,
    repoUrl: "https://github.com/" + owner + "/" + repo,
    branchUrl: "https://github.com/" + owner + "/" + repo + "/tree/" + branch
  };
});
