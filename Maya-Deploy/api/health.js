"use strict";
const { gh, handle } = require("./_lib");

/* Cek koneksi: kunci benar + token GitHub berfungsi. */
module.exports = handle(["GET", "POST"], async function () {
  const r = await gh("GET", "/user");
  return { ok: true, login: r.data.login, scopes: r.headers.get("x-oauth-scopes") || null, version: "1.0.0" };
});
