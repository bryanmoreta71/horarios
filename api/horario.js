// Saves/loads one week of shifts in Redis: Upstash REST API, or any Redis via REDIS_URL.
// Vercel may add a custom prefix to the variable names (e.g. STORAGE_KV_REST_API_URL), so match by suffix.
const env = k => process.env[k] || Object.entries(process.env).find(([n]) => n.endsWith("_" + k))?.[1];
const URL_ = env("KV_REST_API_URL") || env("UPSTASH_REDIS_REST_URL");
const TOKEN = env("KV_REST_API_TOKEN") || env("UPSTASH_REDIS_REST_TOKEN");
const REDIS_URL = env("REDIS_URL");
let client; // reused across requests while the function stays warm
const WEEK = /^\d{4}-\d{2}-\d{2}$/;
const LEGACY = /^[0-4]{28}$/; // old format: 28 digits, Sunday too
const TIMES = /^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/;
const OLD_SUNDAY = ["", "10:00-16:00", "10:00-17:00", "16:00-22:00", "16:00-23:00"];
const blank = () => Array.from({ length: 28 }, (_, i) => (i % 7 === 6 ? "" : 0));
// A week is 28 cells (4 people x 7 days): Mon-Sat a shift index 0-4, Sunday "" (libre) or "HH:MM-HH:MM".
const validWeek = d => Array.isArray(d) && d.length === 28 && d.every((v, i) => i % 7 === 6
  ? v === "" || (TIMES.test(v) && v.slice(0, 5) < v.slice(6))
  : Number.isInteger(v) && v >= 0 && v <= 4);
const parse = raw => !raw ? blank() : LEGACY.test(raw) ? [...raw].map((c, i) => (i % 7 === 6 ? OLD_SUNDAY[c] : +c)) : JSON.parse(raw);

async function redis(cmd) {
  if (!URL_ || !TOKEN) {
    if (!client) client = require("redis").createClient({ url: REDIS_URL }).on("error", () => {});
    if (!client.isOpen) await client.connect();
    return client.sendCommand(cmd);
  }
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error(`Redis ${r.status}`);
  return (await r.json()).result;
}

module.exports = async (req, res) => {
  if (!(URL_ && TOKEN) && !REDIS_URL) return res.status(500).json({ error: "Redis no está conectado al proyecto (conéctalo y haz Redeploy)" });
  try {
    if (req.method === "GET") {
      const week = req.query.week;
      if (!WEEK.test(week || "")) return res.status(400).json({ error: "Semana inválida" });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ data: parse(await redis(["GET", "horario:" + week])) });
    }
    if (req.method === "POST") {
      const { week, data, pin, resetPin } = req.body || {};
      if (!/^\d{4,8}$/.test(pin || "")) return res.status(400).json({ error: "El PIN debe tener de 4 a 8 números" });
      // Sindy's PIN lives in Redis: the first PIN ever entered becomes it (NX = only if not set yet).
      await redis(["SET", "horario:pin", pin, "NX"]);
      if (pin !== (await redis(["GET", "horario:pin"]))) return res.status(401).json({ error: "PIN incorrecto" });
      if (resetPin) { await redis(["DEL", "horario:pin"]); return res.json({ ok: true }); } // next PIN entered becomes the new one
      if (data === undefined) return res.json({ ok: true }); // PIN check only
      if (!WEEK.test(week || "") || !validWeek(data)) return res.status(400).json({ error: "Datos inválidos" });
      await redis(["SET", "horario:" + week, JSON.stringify(data)]);
      return res.json({ ok: true });
    }
    res.status(405).end();
  } catch (e) {
    res.status(502).json({ error: "No se pudo conectar con Redis" });
  }
};
