function clean(s, max) {
  return String(s || "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

async function gh(path, opts = {}) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error("Thiếu GITHUB_TOKEN");
  const repo = process.env.GITHUB_REPO || "ThanhY24/thiep-cuoi";
  const res = await fetch(`https://api.github.com/repos/${repo}${path}`, {
    ...opts,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "User-Agent": "thiep-cuoi-wishes",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (_) {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error((data && data.message) || res.statusText);
  }
  return data;
}

async function readWishes() {
  try {
    const file = await gh("/contents/wishes.json?ref=main");
    const json = Buffer.from(file.content.replace(/\n/g, ""), "base64").toString("utf8");
    const list = JSON.parse(json);
    return { wishes: Array.isArray(list) ? list : [], sha: file.sha };
  } catch (err) {
    if (String(err.message || "").includes("404")) {
      return { wishes: [], sha: null };
    }
    throw err;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  if (req.method === "OPTIONS") return res.status(200).end();

  try {
    if (req.method === "GET") {
      const { wishes } = await readWishes();
      const sorted = wishes
        .slice()
        .sort((a, b) => (b.ts || 0) - (a.ts || 0))
        .slice(0, 80);
      return res.status(200).json({ wishes: sorted });
    }

    if (req.method !== "POST") {
      return res.status(405).json({ error: "Method not allowed" });
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const name = clean(body.name, 40);
    const message = clean(body.message, 280);

    if (!name || !message) {
      return res.status(400).json({ error: "Nhập tên và lời chúc nhé" });
    }
    if (message.length < 4) {
      return res.status(400).json({ error: "Lời chúc hơi ngắn" });
    }

    const { wishes, sha } = await readWishes();
    const now = Date.now();
    // chống spam đơn giản: cùng tên + cùng nội dung trong 2 phút
    const dup = wishes.find(
      (w) =>
        w.name === name &&
        w.message === message &&
        now - (w.ts || 0) < 2 * 60 * 1000
    );
    if (dup) {
      return res.status(429).json({ error: "Bạn vừa gửi rồi, chờ chút nhé" });
    }

    const entry = {
      id: now.toString(36) + Math.random().toString(36).slice(2, 7),
      name,
      message,
      ts: now,
    };
    wishes.push(entry);

    const content = Buffer.from(JSON.stringify(wishes, null, 2) + "\n", "utf8").toString("base64");
    const payload = {
      message: `chore: wish from ${name}`,
      content,
      branch: "main",
    };
    if (sha) payload.sha = sha;

    await gh("/contents/wishes.json", {
      method: "PUT",
      body: JSON.stringify(payload),
    });

    const sorted = wishes
      .slice()
      .sort((a, b) => (b.ts || 0) - (a.ts || 0))
      .slice(0, 80);

    return res.status(200).json({ ok: true, wish: entry, wishes: sorted });
  } catch (err) {
    return res.status(500).json({ error: err.message || String(err) });
  }
};
