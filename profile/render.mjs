// Gera os cards SVG (dark + light) em profile/cards-v10/ e o README.md.
// cards-v10: caminho novo para furar o cache de imagens (camo) do GitHub.
//
// SISTEMA DE ESPAÇAMENTO (v10, alinhamento perfeito mesmo contrariando o Notion):
// grade total de 1280px. Cada SVG é uma célula da grade (full 1280, metade 640,
// link 320) e o card visível é recuado 8px nas laterais e 6px em cima/embaixo,
// ou seja: gap horizontal de 16px entre vizinhos, bordas externas alinhadas em
// x=8 e x=1272 em todas as fileiras, e gap vertical de ~16px (6+6+descendente
// da linha) entre fileiras. Padding interno único de 40px, título na baseline
// y=52, pares com altura idêntica. No README, larguras 100%/50%/25% sem espaço
// entre imagens da mesma fileira e <br> entre fileiras (sem margens de <p>).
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
const dataPath = join(root, "profile/data/github.json");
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
const LOOP = 8; // segundos — velocidade do vídeo: construção gradual, pausa curta, dissolução elemento a elemento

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
// Coreografia do vídeo do autor (@neev_buildss) na velocidade aprovada:
// loop de 8s, construção gradual elemento a elemento (0–3,6s), pausa
// montado curta (3,6–5,6s) e dissolução escalonada (5,6–7,2s), sem sumir
// tudo de uma vez. Defasagem suave entre seções via animation-delay
// negativo. Estado de repouso (sem animação) = card montado.
const EXIT0 = 5.6, EXIT1 = 7.2;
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
  const exit = (style) => [[ex, style.hold, EASE_IN], [Math.min(LOOP - 0.05, ex + 0.55), style.out], [LOOP, style.out]];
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
      [0, "stroke-dashoffset:420;opacity:1"], [s, "stroke-dashoffset:420;opacity:1", "cubic-bezier(.4,0,.2,1)"],
      [e, "stroke-dashoffset:0;opacity:1"],
      ...exit({ hold: "stroke-dashoffset:0;opacity:1", out: "stroke-dashoffset:0;opacity:0" })];
    case "pulse": { // quadrado da maior sequência: entra e pulsa durante a espera
      const frames = [
        [0, "opacity:0;transform:scale(.25)"], [s, "opacity:0;transform:scale(.25)", EASE_POP],
        [mid, "opacity:1;transform:scale(1.45)"], [e, "opacity:1;transform:scale(1)"]];
      for (const pu of [4.55, 5.15]) {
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
const BUILD = 1; // construção gradual na velocidade aprovada da versão do vídeo
function animClass(type, start, dur, opts = {}) {
  const s = Math.round((start * BUILD) / 0.05) * 0.05;
  const d = Math.round(((dur ?? DUR[type]) * BUILD) / 0.05) * 0.05;
  const o = { ...opts };
  // brilho/varredura só durante a pausa legível (6–16s), suave e ocasional
  if (o.pulse != null) o.pulse = Math.round(o.pulse / 0.05) * 0.05;
  if (o.dist != null) o.dist = Math.round(o.dist / 10) * 10;
  if (o.out != null) o.out = Math.round((o.out * BUILD) / 0.05) * 0.05;
  // dissolução lenta: cada elemento apaga num instante próprio entre 16s e
  // 17,9s (+0,9s de saída), ordem pseudo-aleatória determinística
  if (o.exit == null && !["ghost", "typeCover", "cursor", "noise"].includes(type)) {
    o.exit = Math.round((EXIT0 + rand(`exit|${type}|${s.toFixed(2)}|${d.toFixed(2)}`) * 1.05) / 0.05) * 0.05;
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
@keyframes sweep{0%,52%{transform:translateX(-280px);opacity:0}55%{opacity:.3}63%{transform:translateX(820px);opacity:0}100%{transform:translateX(820px);opacity:0}}
/* Sem bloqueio de prefers-reduced-motion: no Android, 'Remover animações' congela o README inteiro; a animação é o ponto do perfil (decisão do dono). */`;

// w/h = tamanho VISÍVEL do card; o canvas soma o recuo da grade (8px laterais,
// 6px verticais) para os gaps entre cards serem exatos no README.
async function card(w, h, theme, body, plainText) {
  const t = THEMES[theme];
  const css = (await fontCss(plainText)) + baseCss() + "\n" + animCss();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w + 16}" height="${h + 12}" viewBox="0 0 ${w + 16} ${h + 12}" role="img">
<style>${css}</style>
<rect x="9" y="7" width="${w - 2}" height="${h - 2}" rx="24" fill="${t.bg}" stroke="${t.border}" stroke-width="2"/>
<g transform="translate(8 6)">
${body}
</g>
</svg>`;
}

// saída dissolvendo: instante próprio por posição (ordem aleatória, como no vídeo)
const dissolveAt = (seed) => Math.round((EXIT0 + rand(`dissolve|${seed}`) * 1.05) / 0.1) * 0.1;
const sq = (x, y, size, fill, delay, cls = "pop", extra = "", dur, opts = {}) =>
  `<rect class="tf ${animClass(cls, delay, dur, { exit: dissolveAt(`${r2(x)},${r2(y)}`), ...opts })}" x="${r2(x)}" y="${r2(y)}" width="${size}" height="${size}" rx="${r2(size * 0.24)}" fill="${fill}" ${extra}/>`;
const txt = (x, y, s, size, fill, { weight = 400, anchor = "start", delay = 0, cls = "fade", ls = "", dur, opacity } = {}) =>
  `<text${cls ? ` class="tf ${animClass(cls, delay, dur, { exit: dissolveAt(`t${r2(x)},${r2(y)},${s}`) })}"` : ""}${opacity != null ? ` opacity="${opacity}"` : ""} x="${r2(x)}" y="${r2(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${ls ? ` letter-spacing="${ls}"` : ""}>${esc(s)}</text>`;
const grp = (cls, delay, inner, dur, opts = {}) =>
  `<g class="tf ${animClass(cls, delay, dur, { exit: dissolveAt(`g${delay},${inner.length}`), ...opts })}">${inner}</g>`;
const label = (t, x, y, s, delay = 0.1, command = "") =>
  sq(x, y - 14, 15, t.squares[3], delay) +
  txt(x + 25, y, s, 20, t.text, { weight: 700, delay: delay + 0.06, cls: "fadeL" }) +
  (command ? txt(x + 42 + s.length * 12.1, y, command, 17, t.sub, { delay: delay + 0.16, cls: "fadeL" }) : "");

// ---------- foto 56×56 ----------
const PHOTO_N = 56;
async function photoGrid() {
  const localAvatar = join(root, "profile/avatar.jpg");
  let source;
  if (existsSync(localAvatar)) {
    // Arquivo local já está recortado no enquadramento aprovado.
    source = sharp(localAvatar);
  } else {
    // Fallback do CI/workflow: a foto da conta é a mesma foto corporativa,
    // mas com enquadramento maior. Pedimos o maior tamanho (o GitHub entrega
    // no máximo o original de 460×460) e aplicamos o recorte focado no rosto
    // equivalente ao avatar.jpg local (correlação 0,997 no alinhamento).
    // Não gravamos o download como avatar.jpg: ele é a foto inteira, não o
    // recorte, e contaminaria renders locais seguintes.
    const res = await fetch("https://avatars.githubusercontent.com/u/62358848?v=4&s=1024");
    if (!res.ok) throw new Error(`download do avatar falhou (${res.status})`);
    const buf = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buf).metadata();
    const side = Math.min(meta.width, meta.height);
    source = sharp(buf).extract({
      left: Math.round(side * 0.226),
      top: Math.round(side * 0.009),
      width: Math.round(side * 0.739),
      height: Math.round(side * 0.739),
    });
  }
  const { data } = await source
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

// ---------- fonte pixel alta 5×12 (variante C, menos a linha do meio) ----------
// SATOCHY tem 7 letras: com glifos altos o nome preenche o vertical do
// header mantendo as células perfeitamente quadradas. Uma linha a menos
// que os 5×13 originais para o nome não passar da altura da foto.
const GLYPHS = {
  S: ["01111", "10000", "10000", "10000", "10000", "01110", "00001", "00001", "00001", "00001", "10001", "01110"],
  A: ["01110", "10001", "10001", "10001", "10001", "11111", "10001", "10001", "10001", "10001", "10001", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100", "00100", "00100", "00100", "00100", "00100"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  C: ["01111", "10000", "10000", "10000", "10000", "10000", "10000", "10000", "10000", "10000", "10000", "01111"],
  H: ["10001", "10001", "10001", "10001", "10001", "11111", "10001", "10001", "10001", "10001", "10001", "10001"],
  Y: ["10001", "10001", "10001", "01010", "00100", "00100", "00100", "00100", "00100", "00100", "00100", "00100"],
};
const GLYPH_ROWS = 12;

const ICONS = {
  TypeScript: icons.siTypescript, JavaScript: icons.siJavascript, React: icons.siReact,
  "Node.js": icons.siNodedotjs, "Next.js": icons.siNextdotjs, "Tailwind CSS": icons.siTailwindcss,
  Python: icons.siPython, C: icons.siC, "C++": icons.siCplusplus, MySQL: icons.siMysql,
  Prisma: icons.siPrisma, Laravel: icons.siLaravel, Docker: icons.siDocker,
  instagram: icons.siInstagram, linktree: icons.siLinktree, gmail: icons.siGmail,
};
function iconPath(icon, x, y, size, fill) {
  const s = size / 24;
  return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(s)})"><path d="${icon.path}" fill="${fill}"/></g>`;
}
function customIcon(name, x, y, size, t) {
  if (name === "Power BI") {
    const bars = [[0, .42], [.34, .68], [.68, 1]];
    return bars.map(([fx, fh]) => `<rect x="${r2(x + fx * size)}" y="${r2(y + (1 - fh) * size)}" width="${r2(size * .25)}" height="${r2(size * fh)}" rx="3" fill="#F2C811"/>`).join("");
  }
  if (name === "VS Code") {
    return `<g transform="translate(${r2(x)} ${r2(y)}) scale(${r2(size / 48)})"><path d="M34.5 4 16 19.5 8.5 13 4 15.5v17L8.5 35 16 28.5 34.5 44c1.8 1.5 4.5.4 4.5-2V6c0-2.4-2.7-3.5-4.5-2Z" fill="#23A9F2"/><path d="m16 19.5 18.5-15.5c1.8-1.5 4.5-.4 4.5 2v36c0 2.4-2.7 3.5-4.5 2L16 28.5l7-4.5-7-4.5Z" fill="#0065A9" opacity=".72"/><path d="M16 19.5 8.5 13 4 15.5v17L8.5 35 16 28.5l7-4.5-7-4.5Z" fill="#1F9CF0"/></g>`;
  }
  return "";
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
  const pitch = 348 / PHOTO_N, ps = 5, px = 40, py = 36;
  for (let row = 0; row < PHOTO_N; row++) for (let col = 0; col < PHOTO_N; col++) {
    const tone = photoTone(theme, PHOTO[row * PHOTO_N + col]);
    // como no vídeo: a foto nasce de pontinhos esparsos que adensam em
    // ordem aleatória até o rosto resolver (~2,6s); fundo entra por último
    const r = rand(`p${col}-${row}`);
    const delay = tone === 0 ? 1.6 + r * 1.1 : Math.pow(r, 1.35) * 2.15;
    b += sq(px + col * pitch, py + row * pitch, ps, t.photo[tone], delay, tone === 0 ? "popSoft" : "pop");
  }
  // nome em quadrados: gráfico aleatório atrás, letras acendem da esquerda p/ direita
  const name = config.name, cols0 = name.length * 6 - 1, nx = 428;
  const np = (1264 - 40 - nx) / cols0, ns = np - 2.6;
  // 12 linhas centradas no bloco anterior de 13 (topo em y=32): o nome
  // encolhe meia linha em cima e meia embaixo, alinhando com a foto
  const ny = 32 + np / 2;
  const cols = cols0;
  b += `<defs><linearGradient id="sweepG" x1="0" x2="1"><stop offset="0" stop-color="${t.squares[4]}" stop-opacity="0"/><stop offset=".5" stop-color="${t.squares[4]}" stop-opacity=".8"/><stop offset="1" stop-color="${t.squares[4]}" stop-opacity="0"/></linearGradient>
<clipPath id="nameClip"><rect x="${nx}" y="${ny - 6}" width="${cols * np}" height="${GLYPH_ROWS * np + 12}"/></clipPath></defs>`;
  for (let row = 0; row < GLYPH_ROWS; row++) for (let col = 0; col < cols; col++) {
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
  b += `<g clip-path="url(#nameClip)"><rect class="sweep" x="${nx}" y="${ny - 6}" width="220" height="${GLYPH_ROWS * np + 12}" fill="url(#sweepG)"/></g>`;
  // subtextos alinhados à base da foto (foto: y=36 + 348 = 384)
  const tx = nx + 2;
  b += txt(tx, 340, config.role, 24, t.text, { weight: 700, delay: 3.35 });
  b += sq(tx, 365, 13, t.squares[3], 3.6);
  b += txt(tx + 23, 378, config.location, 19, t.sub, { delay: 3.65, cls: "fadeL" });
  const plain = config.role + config.location;
  return card(1264, 420, theme, b, plain);
}

// ---------- 2) About: git log ----------
function aboutCard(theme) {
  const t = THEMES[theme];
  const rows = config.about, top = 112, rh = 54, h = top + (rows.length - 1) * rh + 40;
  let b = label(t, 40, 52, "about", 0.1, "git log --graph");
  const lineX = 68;
  b += `<line class="tf ${animClass("draw", 0.35, 2.2)}" style="stroke-dasharray:420" x1="${lineX}" y1="${top - 14}" x2="${lineX}" y2="${top + (rows.length - 1) * rh}" stroke="${t.squares[3]}" stroke-width="3" stroke-linecap="round"/>`;
  rows.forEach((r, i) => {
    const y = top + i * rh, d = 0.45 + i * 0.34;
    const hash = createHash("sha1").update(r.message).digest("hex").slice(0, 7);
    if (i === 0) {
      b += `<rect class="tf ${animClass("pop", d, undefined, { exit: dissolveAt("head-node") })}" x="${lineX - 9}" y="${y - 15}" width="18" height="18" rx="5" fill="${t.bg}" stroke="${t.squares[3]}" stroke-width="3"/>`;
    } else {
      b += sq(lineX - 8, y - 14, 16, t.squares[3], d);
    }
    b += txt(104, y, hash, 18, t.sub, { delay: d + 0.05, cls: "fadeL" });
    let mx = 198;
    if (r.head) {
      b += txt(mx, y, "(HEAD → main)", 18, t.squares[3], { weight: 700, delay: d + 0.12, cls: "fadeL" });
      mx += 158;
    }
    b += txt(mx, y, r.message, r.head ? 17 : 18, t.text, { delay: d + 0.16 });
    b += txt(1224, y, r.date, 16, t.sub, { anchor: "end", delay: d + 0.22 });
  });
  const plain = "about git log --graph (HEAD → main) " + rows.map((r) => r.message + r.date).join("");
  return card(1264, h, theme, b, plain);
}

// ---------- 3) Stack: blocos que viram ----------
function stackCard(theme) {
  const t = THEMES[theme];
  const perRow = 8, gap = 12, bw = (1264 - 80 - (perRow - 1) * gap) / perRow, bh = 104, x0 = 40, y0 = 88;
  const rowsN = Math.ceil(config.stack.length / perRow);
  const h = y0 + rowsN * bh + (rowsN - 1) * gap + 40;
  let b = label(t, 40, 52, "stack", 0.1, `ls ~/stack | wc -l   ${config.stack.length}`);
  config.stack.forEach((name, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = x0 + col * (bw + gap), y = y0 + row * (bh + gap);
    const d = 0.25 + i * 0.17; // flip um a um, ordem de leitura
    const icon = ICONS[name];
    const iconSvg = icon
      ? iconPath(icon, x + bw / 2 - 21, y + 8, 42, ["000000", "2D3748"].includes(icon.hex) ? t.text : `#${icon.hex}`)
      : customIcon(name, x + bw / 2 - 21, y + 8, 42, t);
    b += grp("flip", d, `<rect x="${r2(x)}" y="${r2(y)}" width="${bw}" height="${bh}" rx="16" fill="${t.chip}" stroke="${t.border}" stroke-width="1.5"/>${iconSvg}${txt(x + bw / 2, y + 82, name, name.length > 10 ? 15 : 17, t.text, { weight: 700, anchor: "middle", cls: null })}`);
  });
  return card(1264, h, theme, b, "stack ls ~/stack | wc -l " + config.stack.length + " " + config.stack.join(""));
}

// ---------- 4) Stats (meia largura): torres largas de barras ----------
function statsCard(theme) {
  const t = THEMES[theme], W = 624, H = 364;
  let b = label(t, 40, 52, "stats", 0.1, "gh api user");
  const base = 300, bw = 68, bh = 13, bg = 3;
  const max = Math.max(...stats.map((x) => x.value), 1);
  stats.forEach((s, i) => {
    const cx = 40 + (W - 80) / 10 + i * ((W - 80) / 5);
    const blocks = s.value === 0 ? 0 : Math.max(2, Math.round(2 + (Math.log10(s.value + 1) / Math.log10(max + 1)) * 9));
    const towerStart = 0.3 + i * 0.28;
    for (let k = 0; k < blocks; k++) {
      const y = base - (k + 1) * (bh + bg) + bg;
      const tone = k === blocks - 1 ? 4 : k > blocks - 4 ? 3 : 2;
      b += `<rect class="tf ${animClass("drop", towerStart + k * 0.13, undefined, { exit: dissolveAt(`stat-${i}-${k}`) })}" x="${cx - bw / 2}" y="${y}" width="${bw}" height="${bh}" rx="4" fill="${t.squares[tone]}"/>`;
    }
    if (blocks === 0) {
      b += `<rect class="tf ${animClass("drop", towerStart, undefined, { exit: dissolveAt(`stat-${i}-0`) })}" x="${cx - bw / 2}" y="${base - bh}" width="${bw}" height="${bh}" rx="4" fill="${t.squares[0]}"/>`;
    }
    const numY = base - Math.max(blocks, 1) * (bh + bg) - 14;
    const towerDone = towerStart + Math.max(blocks - 1, 0) * 0.13 + 0.4;
    b += txt(cx, numY, s.value.toLocaleString("en-US"), 25, t.text, { weight: 700, anchor: "middle", cls: "chip", delay: towerDone + 0.12 });
    b += txt(cx, base + 32, s.label, 16, t.sub, { anchor: "middle", delay: 0.5 + i * 0.15 });
  });
  return card(W, H, theme, b, "stats gh api user " + stats.map((s) => s.label + s.value).join(""));
}

// ---------- 5) Languages (meia largura): grade 10×10 ----------
function languagesCard(theme) {
  const t = THEMES[theme], W = 624, H = 364;
  let b = label(t, 40, 52, "languages", 0.1, "100 squares = 100%");
  const topLangs = [...languages].sort((a, b) => b.count - a.count).slice(0, 6);
  const total = topLangs.reduce((a, l) => a + l.count, 0) || 1;
  let shares = topLangs.map((l) => ({ ...l, exact: (l.count / total) * 100, pct: Math.floor((l.count / total) * 100) }));
  [...shares].sort((a, b) => (b.exact % 1) - (a.exact % 1))
    .slice(0, 100 - shares.reduce((a, l) => a + l.pct, 0)).forEach((l) => l.pct++);
  const cells = [];
  shares.forEach((l) => { for (let i = 0; i < l.pct; i++) cells.push(l.name); });
  const gs = 24, gg = 4, gx = 40, gy = 62;
  cells.slice(0, 100).forEach((name, i) => {
    const col = i % 10, row = Math.floor(i / 10);
    // grade preenche quadrado a quadrado em onda diagonal
    b += sq(gx + col * (gs + gg), gy + row * (gs + gg), gs, LANG_COLORS[name] ?? t.squares[3], 0.3 + i * 0.023);
  });
  shares.forEach((l, i) => {
    const y = 82 + i * 48, d = 1.1 + i * 0.18;
    b += sq(356, y - 15, 17, LANG_COLORS[l.name] ?? t.squares[3], d);
    b += txt(384, y, l.name, 17, t.text, { weight: 700, delay: d + 0.06, cls: "fadeL" });
    b += txt(584, y, `${l.pct}%`, 17, t.sub, { anchor: "end", delay: d + 0.14, cls: "chip" });
  });
  return card(W, H, theme, b, "languages 100 squares = 100% " + shares.map((l) => l.name + l.pct).join(""));
}

// ---------- 6) Streak: gráfico do ano ----------
function streakCard(theme) {
  const t = THEMES[theme], H = 330;
  const active = new Map(contributions.active.map(([d, n, lvl]) => [d, { n, lvl }]));
  const start = new Date(contributions.start + "T00:00:00Z");
  const end = new Date(contributions.end + "T00:00:00Z");
  const days = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const iso = d.toISOString().slice(0, 10);
    days.push({ iso, dow: d.getUTCDay(), ...(active.get(iso) ?? { n: 0, lvl: 0 }) });
  }
  let best = 0, cur = 0, bestEnd = null, bestStart = null, curStart = null;
  for (const d of days) {
    if (d.n > 0) { if (cur === 0) curStart = d.iso; cur++; } else cur = 0;
    if (cur >= best && d.n > 0) { best = cur; bestEnd = d.iso; bestStart = curStart; }
  }
  let current = 0, currentStart = null;
  for (let i = days.length - 1; i >= 0; i--) {
    if (days[i].n > 0) { current++; currentStart = days[i].iso; }
    else if (i === days.length - 1) continue;
    else break;
  }
  const monthFmt = (iso) => iso ? new Date(iso + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "—";

  let b = label(t, 40, 52, "streak", 0.1, "contribution calendar");
  const gs = 13.5, gp = (960 - 100 - gs) / 52, gg = gp - gs, gx = 100, gy = 112;
  const firstDow = days[0].dow;
  const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const seenMonths = new Set();
  days.forEach((d, i) => {
    const idx = i + firstDow, col = Math.floor(idx / 7);
    const month = Number(d.iso.slice(5, 7)) - 1;
    if (d.iso.endsWith("-01") || i === 0) {
      const key = d.iso.slice(0, 7);
      if (!seenMonths.has(key)) {
        seenMonths.add(key);
        b += txt(gx + col * gp, 92, monthNames[month], 13, t.sub, { delay: 0.35 + col * 0.012 });
      }
    }
  });
  [["Mon", 1], ["Wed", 3], ["Fri", 5]].forEach(([name, row], i) => {
    b += txt(86, gy + row * gp + 12, name, 13, t.sub, { anchor: "end", delay: 0.3 + i * 0.1, cls: "fadeL" });
  });
  days.forEach((d, i) => {
    const idx = i + firstDow, col = Math.floor(idx / 7), row = idx % 7;
    const isBest = d.iso === bestEnd && d.n > 0;
    if (isBest) {
      b += sq(gx + col * gp, gy + row * gp, gs, t.squares[Math.min(4, d.lvl)], 2.45, "pulse",
        `stroke="${t.squares[4]}" stroke-width="2.2"`);
    } else if (d.n > 0) {
      b += sq(gx + col * gp, gy + row * gp, gs, t.squares[Math.min(4, d.lvl)], 0.95 + col * 0.02, "glow", "", undefined,
        { pulse: 4.25 + col * 0.01 });
    } else {
      b += sq(gx + col * gp, gy + row * gp, gs, t.squares[0], 0.25 + col * 0.024 + row * 0.012, "popSoft");
    }
  });
  const statsRow = [
    [`${contributions.total.toLocaleString("en-US")}`, "contributions this year", t.squares[3]],
    [`${current} ${current === 1 ? "day" : "days"}`, `current streak  ${monthFmt(currentStart)}`, t.text],
    [`${best} ${best === 1 ? "day" : "days"}`, `longest streak  ${monthFmt(bestStart)} – ${monthFmt(bestEnd)}`, t.text],
  ];
  statsRow.forEach(([big, small, color], i) => {
    const x = 1008, y = 128 + i * 72, d = 1.9 + i * 0.25;
    b += txt(x, y, big, 25, color, { weight: 700, delay: d, cls: "chip" });
    b += txt(x, y + 24, small, 11.5, t.sub, { delay: d + 0.12, cls: "fadeL" });
  });
  const plain = `streak contribution calendar Mon Wed Fri ${monthNames.join(" ")} contributions this year current streak longest streak day days ${contributions.total} ${monthFmt(bestStart)} ${monthFmt(bestEnd)}`;
  return card(1264, H, theme, b, plain);
}

// ---------- 7) Projects ----------
function projectsTitleCard(theme) {
  const t = THEMES[theme];
  return card(1264, 80, theme, label(t, 40, 52, "projects", 0.1, "gh repo list --pinned"), "projects gh repo list --pinned");
}
function wrap(text, max) {
  const words = text.split(" "), lines = [];
  let line = "";
  for (const w of words) {
    if ((line + " " + w).trim().length > max && line) { lines.push(line); line = w; }
    else line = (line + " " + w).trim();
  }
  if (line) lines.push(line);
  return lines.slice(0, 2);
}
function projectCard(theme, p, idx) {
  const t = THEMES[theme], W = 624, H = 200;
  let b = "";
  const base = idx * 0.16;
  // ícone de repositório, nome vermelho e Public, como no modelo
  b += grp("flip", base + 0.15, `<g transform="translate(40 34)" fill="none" stroke="${t.sub}" stroke-width="2"><rect x="0" y="0" width="19" height="23" rx="3"/><path d="M0 17h19M5 6h9"/></g>`);
  b += txt(72, 55, p.name, 23, t.squares[3], { weight: 700, delay: base + 0.3, cls: "fadeL" });
  b += txt(82 + p.name.length * 13.9, 55, "Public", 14, t.sub, { delay: base + 0.42 });
  for (let i = 0; i < 3; i++) b += sq(532 + i * 20, 38, 12, t.squares[3 - i], base + 0.35 + i * 0.1);
  wrap(p.description, 52).forEach((line, i) =>
    b += txt(40, 96 + i * 26, line, 17, t.sub, { delay: base + 0.55 + i * 0.14 }));
  let x = 40;
  b += `<circle class="tf ${animClass("pop", base + 0.95)}" cx="${x + 7}" cy="158" r="7" fill="${LANG_COLORS[p.language] ?? t.squares[3]}"/>`;
  b += txt(x + 22, 164, p.language, 16, t.text, { weight: 700, delay: base + 0.98, cls: "fadeL" });
  x += 36 + p.language.length * 9.7;
  p.tags.forEach((tag, ti) => {
    if (x + tag.length * 9 > 584) return;
    b += txt(x, 164, tag, 15, t.sub, { delay: base + 1.08 + ti * 0.12, cls: "fadeL" });
    x += tag.length * 9.1 + 26;
  });
  return card(W, H, theme, b, p.name + " Public " + p.description + p.language + p.tags.join(""));
}

// ---------- 8) Links ----------
function linkCard(theme, link, idx) {
  const t = THEMES[theme], W = 304, H = 96;
  const labelW = link.label.length * 13.3;
  const totalW = 40 + 16 + labelW;
  const x = (W - totalW) / 2;
  let b = "";
  if (link.icon === "linkedin") {
    b += grp("flip", 0.2 + idx * 0.16, `<rect x="${r2(x)}" y="28" width="40" height="40" rx="9" fill="#0A66C2"/>${txt(x + 20, 56, "in", 23, "#FFFFFF", { weight: 700, anchor: "middle", cls: null })}`);
  } else {
    const icon = ICONS[link.icon];
    b += grp("flip", 0.2 + idx * 0.16, iconPath(icon, x, 28, 40, `#${icon.hex}`));
  }
  b += txt(x + 56, 56, link.label, 22, t.text, { weight: 700, delay: 0.45 + idx * 0.16, cls: "fadeL" });
  return card(W, H, theme, b, link.label + "in");
}

// ---------- 9) Footer ----------
function footerCard(theme) {
  const t = THEMES[theme], H = 156;
  const cmd = "git push origin main";
  const cmdW = (cmd.length + 2) * 14.5;
  let b = txt(40, 56, "$", 24, t.squares[3], { weight: 700, cls: null });
  b += txt(70, 56, cmd, 24, t.text, { weight: 700, cls: null });
  b += `<rect class="tr ${animClass("typeCover", 0.3, 1.15)}" opacity="0" x="36" y="28" width="${r2(cmdW + 18)}" height="40" fill="${t.bg}"/>`;
  b += `<rect class="tf ${animClass("cursor", 0.3, 1.15, { dist: cmdW + 10 })}" opacity="0" x="42" y="34" width="13" height="26" rx="3" fill="${t.squares[3]}"/>`;
  b += txt(1224, 56, "open ~/links", 15, t.sub, { anchor: "end", delay: 1.5 });
  const n = 56, gs = 16, gg = (1264 - 80 - n * gs) / (n - 1);
  for (let i = 0; i < n; i++) {
    const tone = i === n - 1 ? 4 : i > n - 10 ? 3 : i > n - 26 ? 2 : 1;
    b += sq(40 + i * (gs + gg), 78, gs, t.squares[tone], 1.6 + i * 0.032);
  }
  b += txt(40, 128, "Everything up-to-date ✓", 19, t.squares[3], { weight: 700, delay: 3.55, cls: "chip" });
  b += txt(1224, 128, `@${config.username}`, 17, t.sub, { anchor: "end", delay: 3.7 });
  return card(1264, H, theme, b, "$ git push origin main open ~/links Everything up-to-date ✓ @" + config.username);
}

// ---------- gerar tudo ----------
const CARDS = [
  ["header", headerCard, "Satochy — Desenvolvedor Full Stack Web & Engenheiro de Software, Itapetininga SP, Brasil"],
  ["about", aboutCard, "about: git log da trajetória de Satochy"],
  ["stack", stackCard, "Stack: " + config.stack.join(", ")],
  ["stats", statsCard, "GitHub Stats"],
  ["languages", languagesCard, "languages: linguagens mais usadas"],
  ["streak", streakCard, "streak: contribuições e sequência no último ano"],
  ["projects-title", projectsTitleCard, "projects"],
  ...config.projects.map((p, i) => [`project-${i + 1}`, (th) => projectCard(th, p, i), `${p.name} — ${p.description}`]),
  ...config.links.map((l, i) => [`link-${l.icon}`, (th) => linkCard(th, l, i), l.label]),
  ["footer", footerCard, "git push origin main — Everything up-to-date"],
];

// defasagem por seção, em ordem de leitura: ao abrir/rolar a página, cada
// seção está num estágio diferente do ciclo de 8s
const PHASES = { header: 0, about: 0.5, stack: 1, stats: 1.5, languages: 1.5, streak: 2,
  "projects-title": 2.5, footer: 3.5 };
const phaseOf = (name) => PHASES[name] ?? (name.startsWith("project-") ? 2.5 : name.startsWith("link-") ? 3 : 0);
await mkdir(join(root, "profile/cards-v10"), { recursive: true });
for (const [name, fn] of CARDS) {
  PHASE = phaseOf(name);
  for (const theme of ["dark", "light"]) {
    const svg = await fn(theme);
    await writeFile(join(root, `profile/cards-v10/${name}-${theme}.svg`), svg);
    console.log(`profile/cards-v10/${name}-${theme}.svg`, `${Math.round(svg.length / 1024)} KB`);
  }
}

const pic = (name, alt, width) => `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards-v10/${name}-dark.svg"><source media="(prefers-color-scheme: light)" srcset="profile/cards-v10/${name}-light.svg"><img alt="${esc(alt)}" src="profile/cards-v10/${name}-dark.svg" width="${width}"></picture>`;
const altOf = (name) => CARDS.find(([n]) => n === name)[2];

// Fileiras coladas com <br> (sem margens de <p> do GitHub) e imagens da mesma
// fileira sem espaço entre elas: os gaps vêm do recuo embutido em cada SVG.
const rows = [
  pic("header", altOf("header"), "100%"),
  pic("about", altOf("about"), "100%"),
  pic("stack", altOf("stack"), "100%"),
  pic("stats", altOf("stats"), "50%") + pic("languages", altOf("languages"), "50%"),
  pic("streak", altOf("streak"), "100%"),
  pic("projects-title", altOf("projects-title"), "100%"),
  `<a href="${config.projects[0].url}">${pic("project-1", altOf("project-1"), "50%")}</a><a href="${config.projects[1].url}">${pic("project-2", altOf("project-2"), "50%")}</a>`,
  `<a href="${config.projects[2].url}">${pic("project-3", altOf("project-3"), "50%")}</a><a href="${config.projects[3].url}">${pic("project-4", altOf("project-4"), "50%")}</a>`,
  config.links.map((l) => `<a href="${l.url}">${pic(`link-${l.icon}`, l.label, "25%")}</a>`).join(""),
  pic("footer", altOf("footer"), "100%"),
];
const readme = `<div align="center">\n${rows.join("<br>\n")}\n</div>\n`;
await writeFile(join(root, "README.md"), readme);
console.log("README.md gerado.");
