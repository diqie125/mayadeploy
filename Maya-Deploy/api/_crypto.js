"use strict";
/* Token GitHub dienkripsi AES-256-GCM: HP hanya menyimpan hasil enkripsinya. */
const crypto = require("crypto");
function key() {
  const k = process.env.TOKEN_ENCRYPTION_KEY || "";
  if (!/^[a-fA-F0-9]{64}$/.test(k)) throw Object.assign(new Error("TOKEN_ENCRYPTION_KEY harus 64 karakter heksadesimal."), { status: 500 });
  return Buffer.from(k, "hex");
}
function seal(text) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return ["v1", iv, c.getAuthTag(), data].map((x) => x.toString("base64url")).join(".");
}
function open(payload) {
  const p = String(payload).split(".");
  const k = key();
  try {
    if (p.length !== 4 || p[0] !== "v1") throw new Error();
    const [iv, tag, data] = p.slice(1).map((x) => Buffer.from(x, "base64url"));
    const d = crypto.createDecipheriv("aes-256-gcm", k, iv, { authTagLength: 16 });
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data), d.final()]).toString("utf8");
  } catch (e) {
    throw Object.assign(new Error("Sesi GitHub tidak berlaku. Logout lalu login ulang."), { status: 401 });
  }
}
module.exports = { seal, open, key };
