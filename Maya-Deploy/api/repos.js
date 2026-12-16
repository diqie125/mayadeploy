"use strict";
const { gh, handle } = require("./_lib");

/* Daftar repositori terbaru milik / yang bisa ditulis oleh pemilik token. */
module.exports = handle(["GET"], async function () {
  const r = await gh("GET", "/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member");
  return {
    repos: (r.data || []).filter(function (x) { return x.permissions && x.permissions.push; }).map(function (x) {
      return { full_name: x.full_name, private: !!x.private, default_branch: x.default_branch, pushed_at: x.pushed_at };
    })
  };
});
