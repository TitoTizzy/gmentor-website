// Vercel serverless function: sends the contact form to Mme Mentor through Resend.
// Env vars (Vercel → Project → Settings → Environment Variables):
//   RESEND_API_KEY  – Resend API key (secret)
//   CONTACT_TO      – recipient(s), comma-separated
//   CONTACT_FROM    – verified sender, e.g. "Site MGM <site@mgmdesignplanning.com>"
const MAX = { fullName: 120, email: 160, phone: 40, city: 80, country: 80, projectType: 160, description: 4000 };

function clean(value, max) {
  return String(value == null ? "" : value).replace(/\r/g, "").trim().slice(0, max);
}
function esc(value) {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "method_not_allowed" });
  }
  const key = process.env.RESEND_API_KEY;
  const to = (process.env.CONTACT_TO || "").split(",").map((s) => s.trim()).filter(Boolean);
  const from = process.env.CONTACT_FROM;
  if (!key || !to.length || !from) return res.status(503).json({ ok: false, error: "not_configured" });

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = {}; } }
  body = body || {};
  if (body.website) return res.status(200).json({ ok: true }); // honeypot: silently drop bots

  const d = {};
  for (const k of Object.keys(MAX)) d[k] = clean(body[k], MAX[k]);
  d.usesWhatsapp = body.usesWhatsapp ? "Oui" : "Non";
  if (!d.fullName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) {
    return res.status(400).json({ ok: false, error: "invalid" });
  }

  const rows = [["Nom", d.fullName], ["Courriel", d.email], ["Téléphone", d.phone], ["WhatsApp", d.usesWhatsapp],
    ["Lieu", [d.city, d.country].filter(Boolean).join(", ")], ["Type de projet", d.projectType]];
  const text = rows.map(([k, v]) => `${k} : ${v}`).join("\n") + `\n\nMessage :\n${d.description}\n`;
  const html = `<h2 style="font-family:Arial,sans-serif">Nouvelle demande depuis le site</h2><table style="font-family:Arial,sans-serif;border-collapse:collapse">` +
    rows.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#666">${k}</td><td style="padding:4px 0"><strong>${esc(v)}</strong></td></tr>`).join("") +
    `</table><p style="font-family:Arial,sans-serif;white-space:pre-wrap;margin-top:16px">${esc(d.description)}</p>`;

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to, reply_to: d.email, subject: `Demande de projet – ${d.fullName}`, text, html })
    });
    if (!r.ok) {
      console.error("Resend error", r.status, await r.text());
      return res.status(502).json({ ok: false, error: "send_failed" });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error("Resend request failed", err);
    return res.status(502).json({ ok: false, error: "send_failed" });
  }
}
