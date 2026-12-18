// Gera os cards SVG (dark + light) em profile/cards/ e o README.md.
// Visual: tudo feito de quadradinhos arredondados estilo gráfico de contribuições,
// vermelho, animação CSS interna em loop (constrói, segura, apaga, reconstrói).
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import subsetFont from "subset-font";
import * as icons from "simple-icons";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(await readFile(join(root, "profile/config.json"), "utf8"));
const dataPath = join(root, "profile/data/data.json");
const fetched = existsSync(dataPath) ? JSON.parse(await readFile(dataPath, "utf8")) : null;
const stats = fetched?.stats ?? config.statsFallback;
const languages = fetched?.languages ?? config.languagesFallback;
const contributions = fetched?.contributions ?? config.contributionsFallback;

const THEMES = {
  light: {
    bg: "#FBF3EC", border: "#EAD3CC", text: "#1E0B0C", sub: "#7A5E5A",
    squares: ["#F1E2DD", "#F7C6BF", "#F08A80", "#E1141A", "#9A0B10"],
    photo: ["#F1E2DD", "#F9D5CE", "#F7B3AA", "#F08A80", "#E84A4A", "#E1141A", "#9A0B10"],
    chip: "#F6E7DF",
  },
  dark: {
    bg: "#140A0B", border: "#2E1A1C", text: "#FBF3EC", sub: "#A98F8B",
    squares: ["#24100F", "#5A0D12", "#9A1218", "#E1141A", "#FF5A5E"],
    photo: ["#24100F", "#3D0B0E", "#5A0D12", "#9A1218", "#C81E24", "#E1141A", "#FF5A5E"],
    chip: "#221114",
  },
};
const LOOP = 12; // segundos

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const r2 = (n) => Math.round(n * 100) / 100;
// pseudo-aleatório determinístico (mesmo card a cada render)
const rand = (seed) => {
  let h = 2166136261;
  for (const c of String(seed)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  return ((h >>> 0) % 10000) / 10000;
};

// ---------- fonte JetBrains Mono subsetada por card ----------
// fontes/avatar são binários: se não existirem localmente (ex.: CI), baixa das fontes oficiais
async function ensureFile(path, url) {
  if (!existsSync(path)) {
    await mkdir(dirname(path), { recursive: true });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download falhou (${res.status}): ${url}`);
    await writeFile(path, Buffer.from(await res.arrayBuffer()));
  }
  return readFile(path);
}
const fontRegular = await ensureFile(join(root, "profile/fonts/JetBrainsMono-Regular.ttf"),
  "https://github.com/JetBrains/JetBrainsMono/raw/master/fonts/ttf/JetBrainsMono-Regular.ttf");
const fontBold = await ensureFile(join(root, "profile/fonts/JetBrainsMono-Bold.ttf"),
  "https://github.com/JetBrains/JetBrainsMono/raw/master/fonts/ttf/JetBrainsMono-Bold.ttf");
async function fontCss(text) {
  const chars = [...new Set(text + "0123456789.,:;!?@#%&*+-/()[]'\"·—→✓↗$ ")].join("");
  const [reg, bold] = await Promise.all([
    subsetFont(fontRegular, chars, { targetFormat: "woff2" }),
    subsetFont(fontBold, chars, { targetFormat: "woff2" }),
  ]);
  return `@font-face{font-family:'JBM';src:url(data:font/woff2;base64,${reg.toString("base64")}) format('woff2');font-weight:400}
@font-face{font-family:'JBM';src:url(data:font/woff2;base64,${bold.toString("base64")}) format('woff2');font-weight:700}`;
}

const BASE_CSS = `
text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.pop{transform-box:fill-box;transform-origin:center;animation:pop ${LOOP}s ease-in-out infinite}
@keyframes pop{0%{opacity:0;transform:scale(.3)}3.5%{opacity:1;transform:scale(1.18)}6%{opacity:1;transform:scale(1)}88%{opacity:1;transform:scale(1)}94%,100%{opacity:0;transform:scale(.5)}}
.fade{animation:fade ${LOOP}s ease-in-out infinite}
@keyframes fade{0%{opacity:0;transform:translateY(10px)}5%{opacity:1;transform:translateY(0)}88%{opacity:1}94%,100%{opacity:0}}
.flip{transform-box:fill-box;transform-origin:center;animation:flip ${LOOP}s ease-in-out infinite}
@keyframes flip{0%{opacity:0;transform:scaleY(.05)}4%{opacity:1;transform:scaleY(1.06)}7%{opacity:1;transform:scaleY(1)}88%{opacity:1;transform:scaleY(1)}94%,100%{opacity:0;transform:scaleY(.05)}}
.drop{animation:drop ${LOOP}s cubic-bezier(.2,1.4,.4,1) infinite}
@keyframes drop{0%{opacity:0;transform:translateY(-46px)}5%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0)}94%,100%{opacity:0;transform:translateY(8px)}}
.draw{stroke-dasharray:1200;animation:draw ${LOOP}s ease-in-out infinite}
@keyframes draw{0%{stroke-dashoffset:1200;opacity:1}10%{stroke-dashoffset:0}88%{opacity:1}94%,100%{opacity:0}}
.sweep{opacity:0;animation:sweep ${LOOP}s ease-in-out infinite}
@keyframes sweep{0%,4%{transform:translateX(-260px);opacity:0}8%{opacity:.55}22%{transform:translateX(760px);opacity:0}100%{transform:translateX(760px);opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;

async function card(w, h, theme, body, plainText) {
  const t = THEMES[theme];
  const css = (await fontCss(plainText)) + BASE_CSS;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">
<style>${css}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="24" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
${body}
</svg>`;
}

const sq = (x, y, size, fill, delay, cls = "pop", extra = "") =>
  `<rect class="${cls}" style="animation-delay:${r2(delay)}s" x="${r2(x)}" y="${r2(y)}" width="${size}" height="${size}" rx="${r2(size * 0.24)}" fill="${fill}" ${extra}/>`;
const txt = (x, y, s, size, fill, { weight = 400, anchor = "start", delay = 0, cls = "fade", ls = "" } = {}) =>
  `<text class="${cls}" style="animation-delay:${r2(delay)}s" x="${r2(x)}" y="${r2(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${ls ? ` letter-spacing="${ls}"` : ""}>${esc(s)}</text>`;
const label = (t, x, y, s, delay = 0) =>
  sq(x, y - 13, 14, t.squares[3], delay) + txt(x + 24, y, s.toUpperCase(), 17, t.sub, { weight: 700, delay, ls: "3" });

// ---------- foto 40×40 ----------
async function photoGrid() {
  await ensureFile(join(root, "profile/avatar.jpg"), `https://avatars.githubusercontent.com/u/62358848?v=4&s=800`);
  const { data } = await sharp(join(root, "profile/avatar.jpg"))
    .resize(40, 40, { fit: "cover", position: "top" })
    .grayscale().raw().toBuffer({ resolveWithObject: true });
  return [...data].map((v) => v / 255); // luminância 0..1
}
const PHOTO = await photoGrid();

// ---------- fonte pixel 5×7 ----------
const GLYPHS = {
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
};

const ICONS = {
  TypeScript: icons.siTypescript, JavaScript: icons.siJavascript, React: icons.siReact,
  "Node.js": icons.siNodedotjs, "Next.js": icons.siNextdotjs, "Tailwind CSS": icons.siTailwindcss,
  Python: icons.siPython, C: icons.siC, "C++": icons.siCplusplus, MySQL: icons.siMysql,
  Prisma: icons.siPrisma, instagram: icons.siInstagram, github: icons.siGithub, gmail: icons.siGmail,
};
function iconPath(icon, x, y, size, fill) {
  const s = size / 24;
  return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(s)})"><path d="${icon.path}" fill="${fill}"/></g>`;
}
const LANG_COLORS = {
  JavaScript: "#E8C832", Python: "#4B8BBE", HTML: "#E34C26", TypeScript: "#3178C6",
  CSS: "#8E6CC8", "C++": "#F34B7D", C: "#A8B9CC",
};

// ---------- 1) Header 1280×420 ----------
function headerCard(theme) {
  const t = THEMES[theme];
  let b = "";
  // foto: grade 40×40, 7 tons de vermelho; fundo liso = quadrados vazios; tons invertidos entre temas
  const ps = 7, pg = 1.7, pitch = ps + pg, px = 44, py = 40;
  for (let row = 0; row < 40; row++) for (let col = 0; col < 40; col++) {
    const lum = PHOTO[row * 40 + col];
    const v = 1 - lum; // fundo liso vira quadrado vazio nos dois temas; paleta inverte
    const tone = Math.min(6, Math.floor(Math.pow(v, 1.25) * 7));
    const delay = (col + row) * 0.012;
    b += sq(px + col * pitch, py + row * pitch, ps, t.photo[tone], delay);
  }
  // nome em quadrados: gráfico aleatório atrás, letras acendem da esquerda p/ direita
  const name = config.name, ns = 14, ng = 3.6, np = ns + ng, nx = 472, ny = 76;
  const cols = name.length * 6 - 1;
  b += `<defs><linearGradient id="sweepG" x1="0" x2="1"><stop offset="0" stop-color="${t.squares[4]}" stop-opacity="0"/><stop offset=".5" stop-color="${t.squares[4]}" stop-opacity=".8"/><stop offset="1" stop-color="${t.squares[4]}" stop-opacity="0"/></linearGradient>
<clipPath id="nameClip"><rect x="${nx}" y="${ny - 6}" width="${cols * np}" height="${7 * np + 12}"/></clipPath></defs>`;
  for (let row = 0; row < 7; row++) for (let col = 0; col < cols; col++) {
    const lit = GLYPHS[name[Math.floor(col / 6)]]?.[row]?.[col % 6] === "1";
    const x = nx + col * np, y = ny + row * np;
    if (lit) {
      const tone = 3 + (rand(`n${col}-${row}`) > 0.72 ? 1 : 0);
      b += sq(x, y, ns, t.squares[Math.min(4, tone)], 0.25 + col * 0.045);
    } else {
      const lvl = rand(`g${col}-${row}`) > 0.82 ? 1 : 0;
      b += sq(x, y, ns, t.squares[lvl], col * 0.02);
    }
  }
  b += `<g clip-path="url(#nameClip)"><rect class="sweep" x="${nx}" y="${ny - 6}" width="220" height="${7 * np + 12}" fill="url(#sweepG)"/></g>`;
  const tx = nx + 2;
  b += txt(tx, 252, config.role, 27, t.text, { weight: 700, delay: 1.15 });
  b += txt(tx, 292, config.bio.replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, "").trim(), 21, t.sub, { delay: 1.3 });
  b += sq(tx, 318, 14, t.squares[3], 1.45);
  b += txt(tx + 24, 331, `${config.location}  ·  ${config.blog}`, 19, t.sub, { delay: 1.45 });
  b += txt(tx + 24, 366, `@${config.username}  ·  twitter.com/${config.twitter}`, 19, t.sub, { delay: 1.55 });
  const plain = config.role + config.bio + config.location + config.blog + config.username + config.twitter;
  return card(1280, 420, theme, b, plain);
}

// ---------- 2) About: git log ----------
function aboutCard(theme) {
  const t = THEMES[theme];
  const rows = config.about, top = 118, rh = 62, h = top + rows.length * rh + 56;
  let b = label(t, 44, 62, "Sobre mim");
  b += txt(1196, 62, "$ git log --graph", 17, t.sub, { anchor: "end", delay: 0.1 });
  const lineX = 78;
  b += `<line class="draw" x1="${lineX}" y1="${top - 18}" x2="${lineX}" y2="${top + (rows.length - 1) * rh + 6}" stroke="${t.squares[2]}" stroke-width="3" stroke-linecap="round"/>`;
  rows.forEach((r, i) => {
    const y = top + i * rh, d = 0.35 + i * 0.55;
    const hash = createHash("sha1").update(r.message).digest("hex").slice(0, 7);
    b += sq(lineX - 9, y - 15, 18, i === 0 ? t.squares[4] : t.squares[3], d);
    b += txt(118, y, hash, 20, t.squares[3], { weight: 700, delay: d });
    b += txt(232, y, r.message, 21, t.text, { weight: i === 0 ? 700 : 400, delay: d + 0.08 });
    if (r.head) {
      const hx = 232 + r.message.length * 12.7 + 18;
      b += `<g class="fade" style="animation-delay:${r2(d + 0.2)}s"><rect x="${r2(hx)}" y="${y - 24}" width="86" height="32" rx="9" fill="${t.squares[3]}"/>${txt(hx + 43, y - 2, "HEAD", 16, "#FBF3EC", { weight: 700, anchor: "middle", delay: d + 0.2 })}</g>`;
    }
    b += txt(1196, y, r.date, 18, t.sub, { anchor: "end", delay: d + 0.12 });
  });
  b += txt(118, h - 30, config.objective, 18, t.sub, { delay: 2.8 });
  const plain = "Sobre mim $ git log --graph HEAD " + rows.map((r) => r.message + r.date).join("") + config.objective;
  return card(1280, h, theme, b, plain);
}

// ---------- 3) Stack: blocos que viram ----------
function stackCard(theme) {
  const t = THEMES[theme];
  const perRow = 8, bw = 138, bh = 104, gap = 13.4, x0 = 44, y0 = 96;
  const rowsN = Math.ceil(config.stack.length / perRow);
  const h = y0 + rowsN * (bh + gap) + 30;
  let b = label(t, 44, 62, "Stack");
  config.stack.forEach((name, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = x0 + col * (bw + gap), y = y0 + row * (bh + gap), d = 0.2 + i * 0.16;
    const icon = ICONS[name];
    const brand = ["000000", "2D3748"].includes(icon.hex) ? t.text : `#${icon.hex}`;
    b += `<g class="flip" style="animation-delay:${r2(d)}s">
<rect x="${r2(x)}" y="${r2(y)}" width="${bw}" height="${bh}" rx="16" fill="${t.chip}" stroke="${t.border}" stroke-width="1.5"/>
${iconPath(icon, x + bw / 2 - 19, y + 16, 38, brand)}
${txt(x + bw / 2, y + 84, name, name.length > 10 ? 15 : 17, t.text, { weight: 700, anchor: "middle", delay: d, cls: "" })}
</g>`;
  });
  return card(1280, h, theme, b, "Stack " + config.stack.join(""));
}

// ---------- 4) Stats (meia largura): torres de blocos ----------
function statsCard(theme) {
  const t = THEMES[theme], W = 630, H = 400;
  let b = label(t, 40, 58, "GitHub Stats");
  const base = 310, bs = 30, bg = 5;
  stats.forEach((s, i) => {
    const cx = 86 + i * 116;
    const blocks = s.value === 0 ? 0 : Math.max(1, Math.round(1 + Math.log2(s.value + 1) * 1.15));
    for (let k = 0; k < blocks; k++) {
      const y = base - (k + 1) * (bs + bg) + bg;
      const tone = k === blocks - 1 ? 4 : k > blocks - 3 ? 3 : 2;
      b += sq(cx - bs / 2, y, bs, t.squares[tone], 0.3 + i * 0.22 + k * 0.13, "drop");
    }
    if (blocks === 0) b += sq(cx - bs / 2, base - bs, bs, t.squares[0], 0.3 + i * 0.22, "drop");
    const numY = base - Math.max(blocks, 1) * (bs + bg) - 14;
    b += txt(cx, numY, String(s.value), 34, t.text, { weight: 700, anchor: "middle", delay: 0.7 + i * 0.22 });
    b += txt(cx, base + 34, s.label, 16, t.text, { weight: 700, anchor: "middle", delay: 0.5 + i * 0.15 });
    if (s.sub) b += txt(cx, base + 58, s.sub, 13, t.sub, { anchor: "middle", delay: 0.55 + i * 0.15 });
  });
  return card(W, H, theme, b, "GitHub Stats " + stats.map((s) => s.label + s.sub + s.value).join(""));
}

// ---------- 5) Languages (meia largura): grade 10×10 ----------
function languagesCard(theme) {
  const t = THEMES[theme], W = 630, H = 400;
  let b = label(t, 40, 58, "Linguagens");
  const total = languages.reduce((a, l) => a + l.count, 0) || 1;
  let shares = languages.map((l) => ({ ...l, exact: (l.count / total) * 100, pct: Math.floor((l.count / total) * 100) }));
  [...shares].sort((a, b) => (b.exact % 1) - (a.exact % 1))
    .slice(0, 100 - shares.reduce((a, l) => a + l.pct, 0)).forEach((l) => l.pct++);
  const cells = [];
  shares.forEach((l) => { for (let i = 0; i < l.pct; i++) cells.push(l.name); });
  const gs = 23, gg = 5, gx = 52, gy = 94;
  cells.slice(0, 100).forEach((name, i) => {
    const col = i % 10, row = Math.floor(i / 10);
    b += sq(gx + col * (gs + gg), gy + row * (gs + gg), gs, LANG_COLORS[name] ?? t.squares[3], 0.25 + (col + row) * 0.05);
  });
  shares.forEach((l, i) => {
    const y = 118 + i * 44, d = 0.6 + i * 0.18;
    b += sq(404, y - 15, 17, LANG_COLORS[l.name] ?? t.squares[3], d);
    b += txt(432, y, l.name, 17, t.text, { weight: 700, delay: d });
    b += txt(594, y, `${l.pct}%`, 17, t.sub, { anchor: "end", delay: d });
  });
  return card(W, H, theme, b, "Linguagens " + shares.map((l) => l.name + l.pct).join(""));
}

// ---------- 6) Streak: gráfico do ano ----------
function streakCard(theme) {
  const t = THEMES[theme], H = 380;
  const active = new Map(contributions.active.map(([d, n, lvl]) => [d, { n, lvl }]));
  const start = new Date(contributions.start + "T00:00:00Z");
  const end = new Date(contributions.end + "T00:00:00Z");
  const days = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    days.push({ iso, dow: d.getUTCDay(), ...(active.get(iso) ?? { n: 0, lvl: 0 }) });
  }
  // maior e atual sequência
  let best = 0, cur = 0, bestEnd = null;
  for (const d of days) { cur = d.n > 0 ? cur + 1 : 0; if (cur >= best && d.n > 0) { best = cur; bestEnd = d.iso; } }
  let current = 0;
  for (let i = days.length - 1; i >= 0; i--) { if (days[i].n > 0) current++; else if (i === days.length - 1) continue; else break; }
  const fmt = (iso) => iso ? iso.split("-").reverse().join("/") : "—";

  let b = label(t, 44, 62, "Contribuições");
  b += txt(1196, 62, `${contributions.total} no último ano`, 18, t.sub, { anchor: "end", delay: 0.15 });
  const gs = 16, gg = 4.4, gp = gs + gg, gx = 96, gy = 104;
  const firstDow = days[0].dow;
  days.forEach((d, i) => {
    const idx = i + firstDow, col = Math.floor(idx / 7), row = idx % 7;
    const isBest = d.iso === bestEnd && d.n > 0;
    const delay = d.n > 0 ? 0.5 + col * 0.035 : col * 0.012;
    b += sq(gx + col * gp, gy + row * gp, gs, t.squares[Math.min(4, d.lvl)], delay, "pop",
      isBest ? `stroke="${t.squares[4]}" stroke-width="2.5"` : "");
  });
  const statsRow = [
    [`${contributions.total}`, "contribuições no ano"],
    [`${current} ${current === 1 ? "dia" : "dias"}`, "sequência atual"],
    [`${best} ${best === 1 ? "dia" : "dias"}`, `maior sequência · ${fmt(bestEnd)}`],
  ];
  statsRow.forEach(([big, small], i) => {
    const x = 96 + i * 380, d = 1.1 + i * 0.25;
    b += sq(x, 292, 16, t.squares[3], d);
    b += txt(x + 28, 306, big, 26, t.text, { weight: 700, delay: d });
    b += txt(x + 28, 334, small, 16, t.sub, { delay: d + 0.08 });
  });
  const plain = `Contribuições no último ano sequência atual maior sequência dia dias ${contributions.total} ${fmt(bestEnd)}`;
  return card(1280, H, theme, b, plain);
}

// ---------- 7) Projects ----------
function projectsTitleCard(theme) {
  const t = THEMES[theme];
  let b = label(t, 44, 68, "Projetos");
  b += txt(1196, 68, "github.com/Satochy", 18, t.sub, { anchor: "end", delay: 0.15 });
  for (let i = 0; i < 24; i++) b += sq(44 + i * 24, 88, 15, t.squares[i % 5 === 4 ? 3 : i % 5 === 3 ? 2 : i % 5 === 2 ? 1 : 0], i * 0.05);
  return card(1280, 132, theme, b, "Projetos github.com/Satochy");
}
function wrap(text, max) {
  const words = text.split(" "), lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max && line) { lines.push(line); line = w; }
    else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 3);
}
function projectCard(theme, p, idx) {
  const t = THEMES[theme], W = 630, H = 248;
  let b = "";
  for (let i = 0; i < 6; i++) b += sq(40 + i * 24, 36, 15, t.squares[i < 2 ? 3 : i < 4 ? 2 : 1], idx * 0.15 + i * 0.06);
  b += txt(40, 104, p.name, 30, t.text, { weight: 700, delay: 0.25 + idx * 0.15 });
  b += txt(590, 104, "↗", 28, t.squares[3], { weight: 700, anchor: "end", delay: 0.35 + idx * 0.15 });
  wrap(p.description, 52).forEach((line, i) =>
    b += txt(40, 140 + i * 27, line, 18, t.sub, { delay: 0.45 + idx * 0.15 + i * 0.1 }));
  let x = 40;
  const langW = 34 + p.language.length * 10.5;
  b += `<g class="fade" style="animation-delay:${r2(0.8 + idx * 0.15)}s"><rect x="${x}" y="196" width="${r2(langW)}" height="34" rx="10" fill="${t.chip}"/></g>`;
  b += `<circle class="pop" style="animation-delay:${r2(0.85 + idx * 0.15)}s" cx="${x + 18}" cy="213" r="7" fill="${LANG_COLORS[p.language] ?? t.squares[3]}"/>`;
  b += txt(x + 32, 219, p.language, 16, t.text, { weight: 700, delay: 0.85 + idx * 0.15 });
  x += langW + 12;
  for (const tag of p.tags) {
    const w = 26 + tag.length * 9.6;
    if (x + w > 600) break;
    b += `<g class="fade" style="animation-delay:${r2(0.95 + idx * 0.15)}s"><rect x="${r2(x)}" y="196" width="${r2(w)}" height="34" rx="10" fill="none" stroke="${t.border}" stroke-width="1.5"/></g>`;
    b += txt(x + w / 2, 218, tag, 15, t.sub, { anchor: "middle", delay: 0.95 + idx * 0.15 });
    x += w + 12;
  }
  return card(W, H, theme, b, p.name + p.description + p.language + p.tags.join(""));
}

// ---------- 8) Links ----------
function linkCard(theme, link, idx) {
  const t = THEMES[theme], W = 300, H = 120;
  let b = "";
  if (link.icon === "linkedin") {
    b += `<g class="flip" style="animation-delay:${r2(idx * 0.18)}s"><rect x="34" y="34" width="52" height="52" rx="13" fill="#0A66C2"/>${txt(60, 72, "in", 30, "#FFFFFF", { weight: 700, anchor: "middle", cls: "" })}</g>`;
  } else {
    const icon = ICONS[link.icon];
    const brand = link.icon === "github" ? t.text : `#${icon.hex}`;
    b += `<g class="flip" style="animation-delay:${r2(idx * 0.18)}s">${iconPath(icon, 36, 36, 48, brand)}</g>`;
  }
  b += txt(104, 72, link.label, 23, t.text, { weight: 700, delay: 0.2 + idx * 0.18 });
  for (let i = 0; i < 4; i++) b += sq(104 + i * 22, 84, 13, t.squares[i === 0 ? 3 : i === 1 ? 2 : i === 2 ? 1 : 0], 0.35 + idx * 0.18 + i * 0.07);
  return card(W, H, theme, b, link.label + "in");
}

// ---------- 9) Footer ----------
function footerCard(theme) {
  const t = THEMES[theme], H = 196;
  let b = txt(44, 66, "$ git push origin main", 24, t.text, { weight: 700, delay: 0.1 });
  const n = 44, gs = 20, gg = 6.6;
  for (let i = 0; i < n; i++) {
    const tone = i === n - 1 ? 4 : i > n - 8 ? 3 : i > n - 20 ? 2 : 1;
    b += sq(44 + i * (gs + gg), 92, gs, t.squares[tone], 0.4 + i * 0.055);
  }
  b += txt(44, 162, "Everything up-to-date ✓", 20, t.squares[3], { weight: 700, delay: 3.1 });
  b += txt(1196, 162, `@${config.username}`, 18, t.sub, { anchor: "end", delay: 3.2 });
  return card(1280, H, theme, b, "$ git push origin main Everything up-to-date ✓ @" + config.username);
}

// ---------- gerar tudo ----------
const CARDS = [
  ["header", headerCard, "Satochy — Desenvolvimento web Full Stack e UI/UX, Itapetininga SP"],
  ["about", aboutCard, "Sobre mim: do Design Gráfico para Dev, foco em Full Stack e UI/UX"],
  ["stack", stackCard, "Stack: " + config.stack.join(", ")],
  ["stats", statsCard, "GitHub Stats"],
  ["languages", languagesCard, "Linguagens mais usadas"],
  ["streak", streakCard, "Contribuições e sequência no último ano"],
  ["projects-title", projectsTitleCard, "Projetos"],
  ...config.projects.map((p, i) => [`project-${i + 1}`, (th) => projectCard(th, p, i), `${p.name} — ${p.description}`]),
  ...config.links.map((l, i) => [`link-${l.icon}`, (th) => linkCard(th, l, i), l.label]),
  ["footer", footerCard, "git push origin main — Everything up-to-date"],
];

await mkdir(join(root, "profile/cards"), { recursive: true });
for (const [name, fn] of CARDS) {
  for (const theme of ["dark", "light"]) {
    const svg = await fn(theme);
    await writeFile(join(root, `profile/cards/${name}-${theme}.svg`), svg);
    console.log(`profile/cards/${name}-${theme}.svg`, `${Math.round(svg.length / 1024)} KB`);
  }
}

const pic = (name, alt, width) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg">
  <img alt="${esc(alt)}" src="profile/cards/${name}-dark.svg" width="${width}">
</picture>`;
const altOf = (name) => CARDS.find(([n]) => n === name)[2];

const readme = `<div align="center">

${pic("header", altOf("header"), "100%")}

${pic("about", altOf("about"), "100%")}

${pic("stack", altOf("stack"), "100%")}

${pic("stats", altOf("stats"), "49%")}
${pic("languages", altOf("languages"), "49%")}

${pic("streak", altOf("streak"), "100%")}

${pic("projects-title", altOf("projects-title"), "100%")}

<a href="${config.projects[0].url}">${pic("project-1", altOf("project-1"), "49%")}</a>
<a href="${config.projects[1].url}">${pic("project-2", altOf("project-2"), "49%")}</a>

<a href="${config.projects[2].url}">${pic("project-3", altOf("project-3"), "49%")}</a>
<a href="${config.projects[3].url}">${pic("project-4", altOf("project-4"), "49%")}</a>

${config.links.map((l) => `<a href="${l.url}">${pic(`link-${l.icon}`, l.label, "23%")}</a>`).join("\n")}

${pic("footer", altOf("footer"), "100%")}

</div>
`;
await writeFile(join(root, "README.md"), readme);
console.log("README.md gerado.");
