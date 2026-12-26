/** Sesi WhatsApp disimpan terenkripsi (AES-256-GCM) di folder lokal, bukan plaintext. */
import { randomBytes, scryptSync, createCipheriv, createDecipheriv } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { BufferJSON, initAuthCreds } from "@whiskeysockets/baileys";

const CONTEXT = "trident-wa-ingest-auth-v1";

function keyFrom(secret) {
  if (!secret || typeof secret !== "string" || secret.length < 8) {
    throw new Error("WA_STATE_KEY minimal 8 karakter diperlukan untuk mengenkripsi sesi WhatsApp");
  }
  return scryptSync(secret, CONTEXT, 32);
}

function safeName(value) {
  return encodeURIComponent(String(value)).replace(/%/g, "_");
}

export async function useEncryptedAuthState(folder, secret) {
  const key = keyFrom(secret);
  await fs.mkdir(folder, { recursive: true, mode: 0o700 });
  const credsPath = path.join(folder, "creds.enc");

  async function writeEnc(file, value) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const plain = Buffer.from(JSON.stringify(value, BufferJSON.replacer), "utf8");
    const body = Buffer.concat([cipher.update(plain), cipher.final()]);
    const tag = cipher.getAuthTag();
    const payload = `v1:${iv.toString("base64")}:${tag.toString("base64")}:${body.toString("base64")}`;
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, payload, { mode: 0o600 });
    await fs.rename(tmp, file);
  }

  async function readEnc(file) {
    let payload;
    try {
      payload = await fs.readFile(file, "utf8");
    } catch (e) {
      if (e?.code === "ENOENT") return null;
      throw e;
    }
    const [version, ivB64, tagB64, bodyB64] = payload.split(":");
    if (version !== "v1" || !ivB64 || !tagB64 || !bodyB64) {
      throw new Error(`File sesi tidak valid: ${path.basename(file)}`);
    }
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64"));
    decipher.setAuthTag(Buffer.from(tagB64, "base64"));
    const plain = Buffer.concat([decipher.update(Buffer.from(bodyB64, "base64")), decipher.final()]);
    return JSON.parse(plain.toString("utf8"), BufferJSON.reviver);
  }

  async function remove(file) {
    try {
      await fs.unlink(file);
    } catch (e) {
      if (e?.code !== "ENOENT") throw e;
    }
  }

  const filePath = (type, id) => path.join(folder, `${safeName(type)}__${safeName(id)}.enc`);

  const keys = {
    async get(type, ids) {
      const out = {};
      for (const id of ids) {
        const value = await readEnc(filePath(type, id));
        if (value != null) out[id] = value;
      }
      return out;
    },
    async set(data) {
      for (const [type, entries] of Object.entries(data)) {
        for (const [id, value] of Object.entries(entries)) {
          const file = filePath(type, id);
          if (value == null) await remove(file);
          else await writeEnc(file, value);
        }
      }
    },
    async delete(data) {
      for (const [type, entries] of Object.entries(data)) {
        for (const id of Object.keys(entries)) await remove(filePath(type, id));
      }
    },
  };

  const creds = (await readEnc(credsPath)) ?? initAuthCreds();
  return {
    state: { creds, keys },
    saveCreds: () => writeEnc(credsPath, creds),
  };
}
