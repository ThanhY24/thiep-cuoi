function slugify(s) {
  return String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function cleanName(s) {
  return String(s || "").replace(/[<>"'`]/g, "").trim().slice(0, 60);
}

function guestsJs(guests) {
  const body = Object.keys(guests)
    .sort()
    .map((k) => `  ${JSON.stringify(k)}: ${JSON.stringify(guests[k])}`)
    .join(",\n");
  return `/* Auto-generated — dùng trang /tao-link.html để thêm khách */\nwindow.THIEP_GUESTS = {\n${body}\n};\n`;
}

async function gh(path, opts = {}) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("Thiếu GITHUB_TOKEN trên Vercel");
  const repo = process.env.GITHUB_REPO || "ThanhY24/thiep-cuoi";
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...opts,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "thiep-cuoi-admin",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (_) { data = { raw: text }; }
  if (!res.ok) {
    const msg = (data && (data.message || data.error)) || res.statusText;
    throw new Error(`GitHub ${res.status}: ${msg}`);
  }
  return data;
}

async function readGuestsFile() {
  const file = await gh("/contents/guests.json?ref=main");
  const json = Buffer.from(file.content.replace(/\n/g, ""), "base64").toString("utf8");
  return { guests: JSON.parse(json), sha: file.sha };
}

async function writeFile(path, content, sha, message) {
  return gh(`/contents/${path}`, {
    method: "PUT",
    body: JSON.stringify({
      message,
      content: Buffer.from(content, "utf8").toString("base64"),
      sha,
      branch: "main",
    }),
  });
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-admin-key");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    if (req.method === "GET") {
      const { guests } = await readGuestsFile();
      return res.status(200).json({ guests });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const adminKey = process.env.ADMIN_KEY || "";
    const key = req.headers["x-admin-key"] || (req.body && req.body.key) || "";
    if (!adminKey || key !== adminKey) {
      return res.status(401).json({ error: "Sai mã quản trị" });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    const name = cleanName(body.name);
    let slug = cleanName(body.slug || "").toLowerCase() || slugify(name);
    slug = slugify(slug);

    if (!name || !slug) {
      return res.status(400).json({ error: "Thiếu tên hoặc slug" });
    }

    const { guests, sha } = await readGuestsFile();

    if (guests[slug]) {
      return res.status(409).json({
        error: "Slug đã tồn tại",
        slug,
        existing: guests[slug],
        url: `https://thanhy-hami.vercel.app/m/${slug}`,
      });
    }

    const dupName = Object.keys(guests).find(
      (k) => String(guests[k]).toLowerCase() === name.toLowerCase()
    );
    if (dupName) {
      return res.status(409).json({
        error: "Tên đã tồn tại",
        slug: dupName,
        existing: guests[dupName],
        url: `https://thanhy-hami.vercel.app/m/${dupName}`,
      });
    }

    guests[slug] = name;
    const json = JSON.stringify(guests, null, 2) + "\n";
    await writeFile("guests.json", json, sha, `chore: add guest ${name} (${slug})`);

    // sync guests.js (best effort)
    try {
      const jsFile = await gh("/contents/guests.js?ref=main");
      await writeFile(
        "guests.js",
        guestsJs(guests),
        jsFile.sha,
        `chore: sync guests.js for ${slug}`
      );
    } catch (_) {}

    return res.status(200).json({
      ok: true,
      slug,
      name,
      url: `https://thanhy-hami.vercel.app/m/${slug}`,
      guests,
    });
  } catch (err) {
    return res.status(500).json({ error: err.message || String(err) });
  }
};
