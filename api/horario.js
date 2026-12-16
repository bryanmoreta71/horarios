// Saves/loads one week of shifts in Upstash Redis (Vercel Marketplace) via its REST API.
const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const WEEK = /^\d{4}-\d{2}-\d{2}$/;
const DATA = /^[0-4]{28}$/; // 4 people x 7 days, shift index 0-4

async function redis(cmd) {
  const r = await fetch(URL_, { method: "POST", headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd) });
  if (!r.ok) throw new Error(`Redis ${r.status}`);
  return (await r.json()).result;
}

module.exports = async (req, res) => {
  if (!URL_ || !TOKEN || !process.env.EDIT_PIN) return res.status(500).json({ error: "Falta configurar Redis o EDIT_PIN" });
  try {
    if (req.method === "GET") {
      const week = req.query.week;
      if (!WEEK.test(week || "")) return res.status(400).json({ error: "Semana inválida" });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ data: (await redis(["GET", "horario:" + week])) || "0".repeat(28) });
    }
    if (req.method === "POST") {
      const { week, data, pin } = req.body || {};
      if (pin !== process.env.EDIT_PIN) return res.status(401).json({ error: "PIN incorrecto" });
      if (data === undefined) return res.json({ ok: true }); // PIN check only
      if (!WEEK.test(week || "") || !DATA.test(data || "")) return res.status(400).json({ error: "Datos inválidos" });
      await redis(["SET", "horario:" + week, data]);
      return res.json({ ok: true });
    }
    res.status(405).end();
  } catch (e) {
    res.status(502).json({ error: "No se pudo conectar con Redis" });
  }
};
