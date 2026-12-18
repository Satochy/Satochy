// Gera os cards SVG (dark + light) em profile/cards-v6/ e o README.md.
// cards-v6: caminho novo para furar o cache de imagens (camo) do GitHub.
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
const LOOP = 20; // segundos — ritmo lento p/ leitura rolando a página: constrói ~6s, segura legível ~10s, dissolve ~3s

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

// ---------- motor de animação sincronizado ----------
// Coreografia do vídeo do autor (@neev_buildss), desacelerada a pedido do
// dono: SVG em README não detecta rolagem, então o loop é longo (20s) e
// cada seção nasce defasada (animation-delay negativo) — ao rolar, o
// visitante encontra seções em estágios diferentes, a maioria montada e
// legível. Construção gradual 0–6s (ruído adensa e resolve), pausa
// montado legível 6–16s (só varredura suave nos quadrados), dissolução
// lenta 16–19s elemento a elemento, respiro vazio até 20s.
// Cada elemento ganha keyframes próprios (baldes de 0,05s) com tempos
// absolutos; a saída de cada um é escalonada (o.exit) para dissolver.
// Estado de repouso (sem animação) = card montado.
const EXIT0 = 16, EXIT1 = 19;
const pct = (t) => Math.round((t / LOOP) * 10000) / 100;
const EASE_OUT = "cubic-bezier(.22,1,.36,1)";
const EASE_POP = "cubic-bezier(.25,1.45,.4,1)";
const EASE_IN = "cubic-bezier(.55,0,.85,.4)";

// frames: [tempo, estilo, timing do trecho que sai deste frame]
function kfCss(name, frames) {
  const merged = new Map();
  for (const [t, style, timing] of frames) {
    const key = pct(Math.max(0, Math.min(LOOP, t)));
    merged.set(key, { style, timing });
  }
  const stops = [...merged.entries()].sort((a, b) => a[0] - b[0])
    .map(([p, f]) => `${p}%{${f.style}${f.timing ? `;animation-timing-function:${f.timing}` : ""}}`).join("");
  return `@keyframes ${name}{${stops}}`;
}

function keyframesFor(type, s, d, o = {}) {
  const e = s + d, mid = s + d * 0.62;
  const ex = o.exit ?? EXIT0; // instante em que ESTE elemento dissolve
  const exit = (style) => [[ex, style.hold, EASE_IN], [Math.min(LOOP - 0.05, ex + 0.9), style.out], [LOOP, style.out]];
  switch (type) {
    case "pop": return [
      [0, "opacity:0;transform:scale(.25)"], [s, "opacity:0;transform:scale(.25)", EASE_POP],
      [mid, "opacity:1;transform:scale(1.22)"], [e, "opacity:1;transform:scale(1)"],
      ...exit({ hold: "opacity:1;transform:scale(1)", out: "opacity:0;transform:scale(.55)" })];
    case "popSoft": return [
      [0, "opacity:0;transform:scale(.5)"], [s, "opacity:0;transform:scale(.5)", EASE_OUT],
      [e, "opacity:1;transform:scale(1)"],
      ...exit({ hold: "opacity:1;transform:scale(1)", out: "opacity:0;transform:scale(.7)" })];
    case "noise": { // quadrado de ruído: adensa no início e some quando a forma resolve
      const out = o.out ?? 2.6;
      return [
        [0, "opacity:0;transform:scale(.15)"], [s, "opacity:0;transform:scale(.15)", EASE_POP],
        [e, "opacity:1;transform:scale(1)"],
        [out, "opacity:1;transform:scale(1)", EASE_IN],
        [out + 0.7, "opacity:0;transform:scale(.2)"], [LOOP, "opacity:0;transform:scale(.2)"]];
    }
    case "glow": { // acende forte e depois uma onda de brilho varre o nome
      const pu = o.pulse ?? 4.3;
      return [
        [0, "opacity:0;transform:scale(.2)"], [s, "opacity:0;transform:scale(.2)", EASE_POP],
        [mid, "opacity:1;transform:scale(1.38)"], [e, "opacity:1;transform:scale(1)"],
        [pu, "opacity:1;transform:scale(1)", EASE_OUT], [pu + 0.45, "opacity:1;transform:scale(1.1)"],
        [pu + 1.0, "opacity:1;transform:scale(1)"],
        ...exit({ hold: "opacity:1;transform:scale(1)", out: "opacity:0;transform:scale(.55)" })];
    }
    case "fade": return [
      [0, "opacity:0;transform:translateY(14px)"], [s, "opacity:0;transform:translateY(14px)", EASE_OUT],
      [e, "opacity:1;transform:translateY(0)"],
      ...exit({ hold: "opacity:1;transform:translateY(0)", out: "opacity:0;transform:translateY(-9px)" })];
    case "fadeL": return [
      [0, "opacity:0;transform:translateX(-18px)"], [s, "opacity:0;transform:translateX(-18px)", EASE_OUT],
      [e, "opacity:1;transform:translateX(0)"],
      ...exit({ hold: "opacity:1;transform:translateX(0)", out: "opacity:0;transform:translateX(-10px)" })];
    case "chip": return [
      [0, "opacity:0;transform:translateY(10px) scale(.82)"], [s, "opacity:0;transform:translateY(10px) scale(.82)", EASE_POP],
      [mid, "opacity:1;transform:translateY(0) scale(1.05)"], [e, "opacity:1;transform:translateY(0) scale(1)"],
      ...exit({ hold: "opacity:1;transform:translateY(0) scale(1)", out: "opacity:0;transform:translateY(-7px) scale(.88)" })];
    case "flip": return [
      [0, "opacity:0;transform:scale(.55,.06)"], [s, "opacity:0;transform:scale(.55,.06)", EASE_POP],
      [s + d * 0.7, "opacity:1;transform:scale(1.03,1.07)"], [e, "opacity:1;transform:scale(1,1)"],
      ...exit({ hold: "opacity:1;transform:scale(1,1)", out: "opacity:0;transform:scale(.7,.15)" })];
    case "drop": return [ // cai no lugar com bounce
      [0, "opacity:0;transform:translateY(-54px) scale(.85)"], [s, "opacity:0;transform:translateY(-54px) scale(.85)", "cubic-bezier(.3,.9,.4,1)"],
      [s + d * 0.55, "opacity:1;transform:translateY(0) scale(1.06,.92)"],
      [s + d * 0.78, "opacity:1;transform:translateY(-8px) scale(.98,1.03)"],
      [e, "opacity:1;transform:translateY(0) scale(1,1)"],
      ...exit({ hold: "opacity:1;transform:translateY(0) scale(1,1)", out: "opacity:0;transform:translateY(12px) scale(.9)" })];
    case "draw": return [
      [0, "stroke-dashoffset:200;opacity:1"], [s, "stroke-dashoffset:200;opacity:1", "cubic-bezier(.4,0,.2,1)"],
      [e, "stroke-dashoffset:0;opacity:1"],
      ...exit({ hold: "stroke-dashoffset:0;opacity:1", out: "stroke-dashoffset:0;opacity:0" })];
    case "pulse": { // quadrado da maior sequência: entra e pulsa durante a espera
      const frames = [
        [0, "opacity:0;transform:scale(.25)"], [s, "opacity:0;transform:scale(.25)", EASE_POP],
        [mid, "opacity:1;transform:scale(1.45)"], [e, "opacity:1;transform:scale(1)"]];
      for (const pu of [9, 12.5]) {
        frames.push([pu, "opacity:1;transform:scale(1)", EASE_OUT],
          [pu + 0.45, "opacity:1;transform:scale(1.22)"], [pu + 1.0, "opacity:1;transform:scale(1)"]);
      }
      return [...frames, ...exit({ hold: "opacity:1;transform:scale(1)", out: "opacity:0;transform:scale(.55)" })];
    }
    case "ghost": return [ // número intermediário da contagem: só aparece no seu instante
      [0, "opacity:0;transform:translateY(8px)"], [s, "opacity:0;transform:translateY(8px)", EASE_OUT],
      [s + 0.14, "opacity:.85;transform:translateY(0)"],
      [e - 0.1, "opacity:.85;transform:translateY(0)", EASE_IN],
      [e, "opacity:0;transform:translateY(-8px)"], [LOOP, "opacity:0;transform:translateY(-8px)"]];
    case "typeCover": return [ // máscara que revela o comando como se estivesse digitando
      [0, "opacity:1;transform:scaleX(1)"], [s, "opacity:1;transform:scaleX(1)", "steps(22,end)"],
      [e, "opacity:1;transform:scaleX(0)"], [e + 0.05, "opacity:0;transform:scaleX(0)"],
      [EXIT0, "opacity:0;transform:scaleX(0)"], [EXIT1, "opacity:1;transform:scaleX(1)"], [LOOP, "opacity:1;transform:scaleX(1)"]];
    case "cursor": { // cursor de terminal que acompanha a digitação e pisca
      const dist = o.dist ?? 300;
      const frames = [
        [0, "opacity:0;transform:translateX(0)"], [s, "opacity:1;transform:translateX(0)", "steps(22,end)"],
        [e, `opacity:1;transform:translateX(${dist}px)`]];
      for (let t = e + 0.6; t < EXIT0 - 0.6; t += 1.2) {
        frames.push([t, `opacity:0;transform:translateX(${dist}px)`],
          [t + 0.6, `opacity:1;transform:translateX(${dist}px)`]);
      }
      return [...frames, [EXIT0, `opacity:1;transform:translateX(${dist}px)`, EASE_IN],
        [EXIT1, `opacity:0;transform:translateX(${dist}px)`], [LOOP, "opacity:0;transform:translateX(0)"]];
    }
    default: throw new Error(`tipo de animação desconhecido: ${type}`);
  }
}

const DUR = { pop: 0.55, popSoft: 0.6, glow: 0.6, noise: 0.5, fade: 0.7, fadeL: 0.7, chip: 0.6, flip: 0.75, drop: 0.65, draw: 2, pulse: 0.6, ghost: 0.45, typeCover: 1.2, cursor: 1.2 };
let animRegistry = new Map();
const BUILD = 1.5; // construção 1,5× mais lenta que a versão de 8s (0–4s → 0–6s)
function animClass(type, start, dur, opts = {}) {
  const s = Math.round((start * BUILD) / 0.05) * 0.05;
  const d = Math.round(((dur ?? DUR[type]) * BUILD) / 0.05) * 0.05;
  const o = { ...opts };
  // brilho/varredura só durante a pausa legível (6–16s), suave e ocasional
  if (o.pulse != null) o.pulse = Math.round((8 + (o.pulse - 4.15) * 1.5) / 0.1) * 0.1;
  if (o.dist != null) o.dist = Math.round(o.dist / 10) * 10;
  if (o.out != null) o.out = Math.round((o.out * BUILD) / 0.05) * 0.05;
  // dissolução lenta: cada elemento apaga num instante próprio entre 16s e
  // 17,9s (+0,9s de saída), ordem pseudo-aleatória determinística
  if (o.exit == null && !["ghost", "typeCover", "cursor", "noise"].includes(type)) {
    o.exit = Math.round((EXIT0 + rand(`exit|${type}|${s.toFixed(2)}|${d.toFixed(2)}`) * 1.9) / 0.05) * 0.05;
  }
  const key = `${type}|${s.toFixed(2)}|${d.toFixed(2)}|${o.pulse ?? ""}|${o.dist ?? ""}|${o.exit ?? ""}|${o.out ?? ""}`;
  if (!animRegistry.has(key)) {
    const name = `a${animRegistry.size + 1}`;
    animRegistry.set(key, { name, css: kfCss(name, keyframesFor(type, s, d, o)) });
  }
  return animRegistry.get(key).name;
}
let PHASE = 0; // defasagem da seção no ciclo (s), via animation-delay negativo
function animCss() {
  const delay = PHASE ? `;animation-delay:-${PHASE}s` : "";
  const rules = [...animRegistry.values()].map(({ name, css }) =>
    `.${name}{animation:${name} ${LOOP}s linear infinite${delay}}${css}`).join("\n");
  animRegistry = new Map();
  return rules;
}

const baseCss = () => `
text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.tf{transform-box:fill-box;transform-origin:center}
.tr{transform-box:fill-box;transform-origin:right center}
.sweep{opacity:0;animation:sweep ${LOOP}s linear infinite${PHASE ? `;animation-delay:-${PHASE}s` : ""}}
@keyframes sweep{0%,38%{transform:translateX(-280px);opacity:0}40%{opacity:.32}47%{transform:translateX(780px);opacity:0}62%{transform:translateX(-280px);opacity:0}64%{opacity:.2}69%{transform:translateX(780px);opacity:0}100%{transform:translateX(780px);opacity:0}}
/* Sem bloqueio de prefers-reduced-motion: no Android, 'Remover animações' congela o README inteiro; a animação é o ponto do perfil (decisão do dono). */`;

async function card(w, h, theme, body, plainText) {
  const t = THEMES[theme];
  const css = (await fontCss(plainText)) + baseCss() + "\n" + animCss();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">
<style>${css}</style>
<rect x="1" y="1" width="${w - 2}" height="${h - 2}" rx="24" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
${body}
</svg>`;
}

// saída dissolvendo: instante próprio por posição (ordem aleatória, como no vídeo)
const dissolveAt = (seed) => Math.round((EXIT0 + rand(`dissolve|${seed}`) * 1.9) / 0.1) * 0.1;
const sq = (x, y, size, fill, delay, cls = "pop", extra = "", dur, opts = {}) =>
  `<rect class="tf ${animClass(cls, delay, dur, { exit: dissolveAt(`${r2(x)},${r2(y)}`), ...opts })}" x="${r2(x)}" y="${r2(y)}" width="${size}" height="${size}" rx="${r2(size * 0.24)}" fill="${fill}" ${extra}/>`;
const txt = (x, y, s, size, fill, { weight = 400, anchor = "start", delay = 0, cls = "fade", ls = "", dur, opacity } = {}) =>
  `<text${cls ? ` class="tf ${animClass(cls, delay, dur, { exit: dissolveAt(`t${r2(x)},${r2(y)},${s}`) })}"` : ""}${opacity != null ? ` opacity="${opacity}"` : ""} x="${r2(x)}" y="${r2(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${ls ? ` letter-spacing="${ls}"` : ""}>${esc(s)}</text>`;
const grp = (cls, delay, inner, dur, opts = {}) =>
  `<g class="tf ${animClass(cls, delay, dur, { exit: dissolveAt(`g${delay},${inner.length}`), ...opts })}">${inner}</g>`;
const label = (t, x, y, s, delay = 0.1) =>
  sq(x, y - 13, 14, t.squares[3], delay) + txt(x + 24, y, s.toUpperCase(), 17, t.sub, { weight: 700, delay: delay + 0.08, cls: "fadeL", ls: "3" });

// ---------- foto 56×56 ----------
const PHOTO_N = 56;
async function photoGrid() {
  await ensureFile(join(root, "profile/avatar.jpg"), `https://avatars.githubusercontent.com/u/62358848?v=4&s=800`);
  const { data } = await sharp(join(root, "profile/avatar.jpg"))
    .resize(PHOTO_N, PHOTO_N, { fit: "cover", position: "top" })
    .removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = [];
  for (let i = 0; i < data.length; i += 3) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    px.push({ lum, sat: mx === 0 ? 0 : (mx - mn) / mx });
  }
  return px;
}
// fundo neutro claro (cinza da foto) vira quadrado vazio nos dois temas.
// dark: luminância vira brilho (pele acende, cabelo fica escuro mas visível);
// light: luminância invertida (cabelo/terno escuros, pele clara).
function photoTone(theme, { lum, sat }) {
  if (sat < 0.12 && lum > 0.45) return 0;
  const v = theme === "dark" ? Math.pow(lum, 0.55) : Math.pow(1 - lum, 1.1);
  return Math.max(1, Math.min(6, Math.floor(v * 7)));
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
  // foto: grade 56×56, 7 tons de vermelho, mesmo espaço (348px) do modelo
  const pitch = 348 / PHOTO_N, ps = 5, px = 44, py = 40;
  for (let row = 0; row < PHOTO_N; row++) for (let col = 0; col < PHOTO_N; col++) {
    const tone = photoTone(theme, PHOTO[row * PHOTO_N + col]);
    // como no vídeo: a foto nasce de pontinhos esparsos que adensam em
    // ordem aleatória até o rosto resolver (~2,6s); fundo entra por último
    const r = rand(`p${col}-${row}`);
    const delay = tone === 0 ? 1.6 + r * 1.1 : Math.pow(r, 1.35) * 2.15;
    b += sq(px + col * pitch, py + row * pitch, ps, t.photo[tone], delay, tone === 0 ? "popSoft" : "pop");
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
      // a letra resolve do ruído, da esquerda para a direita (~1,5s→3,4s),
      // e depois uma onda de brilho varre o nome já montado
      b += sq(x, y, ns, t.squares[Math.min(4, tone)], 1.5 + col * 0.045, "glow", "", undefined,
        { pulse: 4.15 + col * 0.022 });
    } else {
      // ruído: retângulo de quadrados aleatórios brilhantes que adensa no
      // início e dissolve conforme a letra daquela coluna resolve; atrás
      // fica só o quadrado vazio do gráfico
      const lvl = 1 + Math.floor(rand(`g${col}-${row}`) * 3.4); // tons 1..4
      b += sq(x, y, ns, t.squares[0], 2.2 + col * 0.03, "popSoft");
      b += sq(x, y, ns, t.squares[Math.min(4, lvl)], rand(`gn${col}-${row}`) * 1.5, "noise", "", undefined,
        { out: 1.65 + col * 0.045 + rand(`go${col}-${row}`) * 0.25 });
    }
  }
  b += `<g clip-path="url(#nameClip)"><rect class="sweep" x="${nx}" y="${ny - 6}" width="220" height="${7 * np + 12}" fill="url(#sweepG)"/></g>`;
  const tx = nx + 2;
  b += txt(tx, 252, config.role, 27, t.text, { weight: 700, delay: 3.35 });
  b += txt(tx, 292, config.bio.replace(/[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/gu, "").trim(), 21, t.sub, { delay: 3.55 });
  b += sq(tx, 318, 14, t.squares[3], 3.75);
  b += txt(tx + 24, 331, `${config.location}  ·  ${config.blog}`, 19, t.sub, { delay: 3.8, cls: "fadeL" });
  b += txt(tx + 24, 366, `@${config.username}  ·  twitter.com/${config.twitter}`, 19, t.sub, { delay: 3.95, cls: "fadeL" });
  const plain = config.role + config.bio + config.location + config.blog + config.username + config.twitter;
  return card(1280, 420, theme, b, plain);
}

// ---------- 2) About: git log ----------
function aboutCard(theme) {
  const t = THEMES[theme];
  const rows = config.about, top = 118, rh = 62, h = top + rows.length * rh + 56;
  let b = label(t, 44, 62, "Sobre mim");
  b += txt(1196, 62, "$ git log --graph", 17, t.sub, { anchor: "end", delay: 0.3 });
  const lineX = 78;
  // a linha do branch se desenha descendo, acompanhando as linhas que entram
  b += `<line class="tf ${animClass("draw", 0.45, 2.1)}" style="stroke-dasharray:200" x1="${lineX}" y1="${top - 18}" x2="${lineX}" y2="${top + (rows.length - 1) * rh + 6}" stroke="${t.squares[2]}" stroke-width="3" stroke-linecap="round"/>`;
  rows.forEach((r, i) => {
    const y = top + i * rh, d = 0.55 + i * 0.52;
    const hash = createHash("sha1").update(r.message).digest("hex").slice(0, 7);
    b += sq(lineX - 9, y - 15, 18, i === 0 ? t.squares[4] : t.squares[3], d);
    b += txt(118, y, hash, 20, t.squares[3], { weight: 700, delay: d + 0.06, cls: "fadeL" });
    b += txt(232, y, r.message, 21, t.text, { weight: i === 0 ? 700 : 400, delay: d + 0.14 });
    if (r.head) {
      const hx = 232 + r.message.length * 12.7 + 18;
      b += grp("chip", d + 0.34,
        `<rect x="${r2(hx)}" y="${y - 24}" width="86" height="32" rx="9" fill="${t.squares[3]}"/>${txt(hx + 43, y - 2, "HEAD", 16, "#FBF3EC", { weight: 700, anchor: "middle", cls: null })}`);
    }
    b += txt(1196, y, r.date, 18, t.sub, { anchor: "end", delay: d + 0.22 });
  });
  b += txt(118, h - 30, config.objective, 18, t.sub, { delay: 2.95, cls: "fadeL" });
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
    const x = x0 + col * (bw + gap), y = y0 + row * (bh + gap);
    const d = 0.25 + i * 0.22; // flip um a um, ordem de leitura
    const icon = ICONS[name];
    const brand = ["000000", "2D3748"].includes(icon.hex) ? t.text : `#${icon.hex}`;
    b += grp("flip", d, `
<rect x="${r2(x)}" y="${r2(y)}" width="${bw}" height="${bh}" rx="16" fill="${t.chip}" stroke="${t.border}" stroke-width="1.5"/>
${iconPath(icon, x + bw / 2 - 19, y + 16, 38, brand)}
${txt(x + bw / 2, y + 84, name, name.length > 10 ? 15 : 17, t.text, { weight: 700, anchor: "middle", cls: null })}
`);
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
    const towerStart = 0.35 + i * 0.35;
    for (let k = 0; k < blocks; k++) { // torre sobe bloco a bloco, cada um caindo com bounce
      const y = base - (k + 1) * (bs + bg) + bg;
      const tone = k === blocks - 1 ? 4 : k > blocks - 3 ? 3 : 2;
      b += sq(cx - bs / 2, y, bs, t.squares[tone], towerStart + k * 0.22, "drop");
    }
    if (blocks === 0) b += sq(cx - bs / 2, base - bs, bs, t.squares[0], towerStart, "drop");
    const numY = base - Math.max(blocks, 1) * (bs + bg) - 14;
    const towerDone = towerStart + Math.max(blocks - 1, 0) * 0.22 + 0.45;
    // número conta até o valor final enquanto a torre termina de subir
    if (s.value > 1) {
      const steps = [...new Set([0.3, 0.55, 0.8].map((f) => Math.round(s.value * f)))].filter((v) => v > 0 && v < s.value);
      steps.forEach((v, j) => {
        b += txt(cx, numY, String(v), 34, t.sub, { weight: 700, anchor: "middle", cls: "ghost", opacity: 0, delay: towerDone - 0.55 + j * 0.22, dur: 0.3 });
      });
    }
    b += txt(cx, numY, String(s.value), 34, t.text, { weight: 700, anchor: "middle", cls: "chip", delay: towerDone + 0.15 });
    b += txt(cx, base + 34, s.label, 16, t.text, { weight: 700, anchor: "middle", delay: 0.55 + i * 0.18 });
    if (s.sub) b += txt(cx, base + 58, s.sub, 13, t.sub, { anchor: "middle", delay: 0.65 + i * 0.18 });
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
    // grade preenche quadrado a quadrado em onda diagonal
    b += sq(gx + col * (gs + gg), gy + row * (gs + gg), gs, LANG_COLORS[name] ?? t.squares[3], 0.3 + i * 0.023);
  });
  shares.forEach((l, i) => {
    const y = 118 + i * 44, d = 1.6 + i * 0.22;
    b += sq(404, y - 15, 17, LANG_COLORS[l.name] ?? t.squares[3], d);
    b += txt(432, y, l.name, 17, t.text, { weight: 700, delay: d + 0.06, cls: "fadeL" });
    b += txt(594, y, `${l.pct}%`, 17, t.sub, { anchor: "end", delay: d + 0.14, cls: "chip" });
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
  b += txt(1196, 62, `${contributions.total} no último ano`, 18, t.sub, { anchor: "end", delay: 0.3 });
  const gs = 16, gg = 4.4, gp = gs + gg, gx = 96, gy = 104;
  const firstDow = days[0].dow;
  days.forEach((d, i) => {
    const idx = i + firstDow, col = Math.floor(idx / 7), row = idx % 7;
    const isBest = d.iso === bestEnd && d.n > 0;
    // o ano acende em varredura por semanas; dias ativos acendem depois,
    // e o dia da maior sequência entra por último pulsando
    if (isBest) {
      b += sq(gx + col * gp, gy + row * gp, gs, t.squares[Math.min(4, d.lvl)], 2.6, "pulse",
        `stroke="${t.squares[4]}" stroke-width="2.5"`);
    } else if (d.n > 0) {
      b += sq(gx + col * gp, gy + row * gp, gs, t.squares[Math.min(4, d.lvl)], 1.05 + col * 0.022, "glow", "", undefined,
        { pulse: 4.4 + col * 0.012 });
    } else {
      b += sq(gx + col * gp, gy + row * gp, gs, t.squares[0], 0.25 + col * 0.028 + row * 0.015, "popSoft");
    }
  });
  const statsRow = [
    [`${contributions.total}`, "contribuições no ano"],
    [`${current} ${current === 1 ? "dia" : "dias"}`, "sequência atual"],
    [`${best} ${best === 1 ? "dia" : "dias"}`, `maior sequência · ${fmt(bestEnd)}`],
  ];
  statsRow.forEach(([big, small], i) => {
    const x = 96 + i * 380, d = 2.05 + i * 0.3;
    b += sq(x, 292, 16, t.squares[3], d);
    b += txt(x + 28, 306, big, 26, t.text, { weight: 700, delay: d + 0.06, cls: "chip" });
    b += txt(x + 28, 334, small, 16, t.sub, { delay: d + 0.16, cls: "fadeL" });
  });
  const plain = `Contribuições no último ano sequência atual maior sequência dia dias ${contributions.total} ${fmt(bestEnd)}`;
  return card(1280, H, theme, b, plain);
}

// ---------- 7) Projects ----------
function projectsTitleCard(theme) {
  const t = THEMES[theme];
  let b = label(t, 44, 68, "Projetos");
  b += txt(1196, 68, "github.com/Satochy", 18, t.sub, { anchor: "end", delay: 0.3 });
  for (let i = 0; i < 24; i++) b += sq(44 + i * 24, 88, 15, t.squares[i % 5 === 4 ? 3 : i % 5 === 3 ? 2 : i % 5 === 2 ? 1 : 0], 0.3 + i * 0.055);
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
  const base = idx * 0.18;
  for (let i = 0; i < 6; i++) b += sq(40 + i * 24, 36, 15, t.squares[i < 2 ? 3 : i < 4 ? 2 : 1], base + 0.15 + i * 0.08);
  b += txt(40, 104, p.name, 30, t.text, { weight: 700, delay: base + 0.45, cls: "fadeL" });
  b += txt(590, 104, "↗", 28, t.squares[3], { weight: 700, anchor: "end", delay: base + 0.7, cls: "chip" });
  wrap(p.description, 52).forEach((line, i) =>
    b += txt(40, 140 + i * 27, line, 18, t.sub, { delay: base + 0.65 + i * 0.16 }));
  let x = 40;
  const langW = 34 + p.language.length * 10.5;
  b += grp("chip", base + 1.15, `<rect x="${x}" y="196" width="${r2(langW)}" height="34" rx="10" fill="${t.chip}"/>`);
  b += `<circle class="tf ${animClass("pop", base + 1.25)}" cx="${x + 18}" cy="213" r="7" fill="${LANG_COLORS[p.language] ?? t.squares[3]}"/>`;
  b += txt(x + 32, 219, p.language, 16, t.text, { weight: 700, delay: base + 1.25 });
  x += langW + 12;
  p.tags.forEach((tag, ti) => {
    const w = 26 + tag.length * 9.6;
    if (x + w > 600) return;
    b += grp("chip", base + 1.35 + ti * 0.14, `<rect x="${r2(x)}" y="196" width="${r2(w)}" height="34" rx="10" fill="none" stroke="${t.border}" stroke-width="1.5"/>`);
    b += txt(x + w / 2, 218, tag, 15, t.sub, { anchor: "middle", delay: base + 1.35 + ti * 0.14 });
    x += w + 12;
  });
  return card(W, H, theme, b, p.name + p.description + p.language + p.tags.join(""));
}

// ---------- 8) Links ----------
function linkCard(theme, link, idx) {
  const t = THEMES[theme], W = 300, H = 120;
  let b = "";
  if (link.icon === "linkedin") {
    b += grp("flip", 0.2 + idx * 0.2, `<rect x="34" y="34" width="52" height="52" rx="13" fill="#0A66C2"/>${txt(60, 72, "in", 30, "#FFFFFF", { weight: 700, anchor: "middle", cls: null })}`);
  } else {
    const icon = ICONS[link.icon];
    const brand = link.icon === "github" ? t.text : `#${icon.hex}`;
    b += grp("flip", 0.2 + idx * 0.2, iconPath(icon, 36, 36, 48, brand));
  }
  b += txt(104, 72, link.label, 23, t.text, { weight: 700, delay: 0.5 + idx * 0.2, cls: "fadeL" });
  for (let i = 0; i < 4; i++) b += sq(104 + i * 22, 84, 13, t.squares[i === 0 ? 3 : i === 1 ? 2 : i === 2 ? 1 : 0], 0.7 + idx * 0.2 + i * 0.09);
  return card(W, H, theme, b, link.label + "in");
}

// ---------- 9) Footer ----------
function footerCard(theme) {
  const t = THEMES[theme], H = 196;
  const cmd = "$ git push origin main";
  const cmdW = cmd.length * 14.5; // JetBrains Mono 24px ≈ 14,5px por caractere
  let b = txt(44, 66, cmd, 24, t.text, { weight: 700, cls: null });
  // máscara na cor do fundo revela o comando como digitação; cursor acompanha e pisca
  b += `<rect class="tr ${animClass("typeCover", 0.35, 1.25)}" opacity="0" x="40" y="38" width="${r2(cmdW + 16)}" height="40" fill="${t.bg}"/>`;
  b += `<rect class="tf ${animClass("cursor", 0.35, 1.25, { dist: cmdW + 8 })}" opacity="0" x="46" y="44" width="13" height="26" rx="3" fill="${t.squares[3]}"/>`;
  const n = 44, gs = 20, gg = 6.6;
  for (let i = 0; i < n; i++) { // barra preenche progressivamente após o comando
    const tone = i === n - 1 ? 4 : i > n - 8 ? 3 : i > n - 20 ? 2 : 1;
    b += sq(44 + i * (gs + gg), 92, gs, t.squares[tone], 1.75 + i * 0.042);
  }
  b += txt(44, 162, "Everything up-to-date ✓", 20, t.squares[3], { weight: 700, delay: 3.95, cls: "chip" });
  b += txt(1196, 162, `@${config.username}`, 18, t.sub, { anchor: "end", delay: 4.1 });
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

// defasagem por seção, em ordem de leitura: ao abrir/rolar a página, cada
// seção está num estágio diferente do ciclo de 20s (maioria montada/legível)
const PHASES = { header: 0, about: 2, stack: 4, stats: 6, languages: 6, streak: 8,
  "projects-title": 10, footer: 14 };
const phaseOf = (name) => PHASES[name] ?? (name.startsWith("project-") ? 10 : name.startsWith("link-") ? 12 : 0);
await mkdir(join(root, "profile/cards-v6"), { recursive: true });
for (const [name, fn] of CARDS) {
  PHASE = phaseOf(name);
  for (const theme of ["dark", "light"]) {
    const svg = await fn(theme);
    await writeFile(join(root, `profile/cards-v6/${name}-${theme}.svg`), svg);
    console.log(`profile/cards-v6/${name}-${theme}.svg`, `${Math.round(svg.length / 1024)} KB`);
  }
}

const pic = (name, alt, width) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards-v6/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="profile/cards-v6/${name}-light.svg">
  <img alt="${esc(alt)}" src="profile/cards-v6/${name}-dark.svg" width="${width}">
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
