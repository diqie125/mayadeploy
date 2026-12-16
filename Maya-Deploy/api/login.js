"use strict";
/* Login GitHub lewat Device Flow. Butuh env GITHUB_CLIENT_ID; tidak perlu client secret. */
const { handle, httpErr } = require("./_lib");
const vault = require("./_crypto");

async function post(url, body) {
  const r = await fetch(url, { method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => null);
  if (!d) throw httpErr(502, "GitHub tidak menjawab dengan benar.");
  return d;
}

module.exports = handle(["POST"], async function (req) {
  const id = process.env.GITHUB_CLIENT_ID;
  if (!id) throw httpErr(500, "GITHUB_CLIENT_ID belum diatur di Vercel.");
  vault.key();   // gagal lebih awal bila kunci enkripsi belum diatur
  const code = req.body && req.body.device_code;
  const d = code
    ? await post("https://github.com/login/oauth/access_token", { client_id: id, device_code: String(code), grant_type: "urn:ietf:params:oauth:grant-type:device_code" })
    : await post("https://github.com/login/device/code", { client_id: id, scope: "repo" });
  if (!code && !d.device_code) throw httpErr(502, d.error_description || "Gagal memulai login. Pastikan Device Flow aktif.");
  if (d.access_token) return { access_token: vault.seal(d.access_token) };
  return d;
});
