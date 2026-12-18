#!/usr/bin/env python3
"""Gera o README de perfil do Satochy: tudo feito de quadradinhos de contribuicao.

Cada secao e um card SVG com animacao interna (README do GitHub nao roda JS):
os quadrados se montam, seguram, limpam e remontam em loop.
Uso: python3 generate.py   (busca numeros reais da API do GitHub; sem rede/token
usa data.json como ultimo estado conhecido)
"""
import io, json, os, random, urllib.request
from pathlib import Path

ROOT = Path(__file__).parent
ASSETS = ROOT / "assets"
USER = "Satochy"
AVATAR_URL = "https://avatars.githubusercontent.com/u/62358848?v=4&s=460"
CYCLE = 14  # segundos por ciclo monta-segura-limpa

THEMES = {
    "dark":  dict(bg="#0d1117", panel="#161b22", border="#30363d", text="#e6edf3",
                  muted="#8b949e", empty="#21262d",
                  greens=["#0e4429", "#006d32", "#26a641", "#39d353"], accent="#39d353"),
    "light": dict(bg="#ffffff", panel="#f6f8fa", border="#d0d7de", text="#1f2328",
                  muted="#59636e", empty="#ebedf0",
                  greens=["#9be9a8", "#40c463", "#30a14e", "#216e39"], accent="#1a7f37"),
}
LANG_COLORS = {"JavaScript": "#f1e05a", "Python": "#3572A5", "TypeScript": "#3178c6",
               "HTML": "#e34c26", "CSS": "#663399", "C++": "#f34b7d", "C": "#555555",
               "Java": "#b07219", "Shell": "#89e051", "Outras": "#8b949e"}

# Fonte pixel 5x7 para escrever com quadradinhos
FONT = {
 "A": [".###.","#...#","#...#","#####","#...#","#...#","#...#"],
 "B": ["####.","#...#","#...#","####.","#...#","#...#","####."],
 "C": [".####","#....","#....","#....","#....","#....",".####"],
 "D": ["####.","#...#","#...#","#...#","#...#","#...#","####."],
 "E": ["#####","#....","#....","####.","#....","#....","#####"],
 "F": ["#####","#....","#....","####.","#....","#....","#...."],
 "G": [".####","#....","#....","#.###","#...#","#...#",".###."],
 "H": ["#...#","#...#","#...#","#####","#...#","#...#","#...#"],
 "I": [".###.","..#..","..#..","..#..","..#..","..#..",".###."],
 "J": ["..###","...#.","...#.","...#.","...#.","#..#.",".##.."],
 "K": ["#...#","#..#.","#.#..","##...","#.#..","#..#.","#...#"],
 "L": ["#....","#....","#....","#....","#....","#....","#####"],
 "M": ["#...#","##.##","#.#.#","#.#.#","#...#","#...#","#...#"],
 "N": ["#...#","##..#","#.#.#","#..##","#...#","#...#","#...#"],
 "O": [".###.","#...#","#...#","#...#","#...#","#...#",".###."],
 "P": ["####.","#...#","#...#","####.","#....","#....","#...."],
 "Q": [".###.","#...#","#...#","#...#","#.#.#","#..#.",".##.#"],
 "R": ["####.","#...#","#...#","####.","#.#..","#..#.","#...#"],
 "S": [".####","#....","#....",".###.","....#","....#","####."],
 "T": ["#####","..#..","..#..","..#..","..#..","..#..","..#.."],
 "U": ["#...#","#...#","#...#","#...#","#...#","#...#",".###."],
 "V": ["#...#","#...#","#...#","#...#","#...#",".#.#.","..#.."],
 "W": ["#...#","#...#","#...#","#.#.#","#.#.#","##.##","#...#"],
 "X": ["#...#",".#.#.","..#..","..#..","..#..",".#.#.","#...#"],
 "Y": ["#...#","#...#",".#.#.","..#..","..#..","..#..","..#.."],
 "Z": ["#####","....#","...#.","..#..",".#...","#....","#####"],
 "0": [".###.","#..##","#.#.#","##..#","#...#","#...#",".###."],
 "1": ["..#..",".##..","..#..","..#..","..#..","..#..",".###."],
 "2": [".###.","#...#","....#","...#.","..#..",".#...","#####"],
 "3": ["#####","...#.","..#..","...#.","....#","#...#",".###."],
 "4": ["...#.","..##.",".#.#.","#..#.","#####","...#.","...#."],
 "5": ["#####","#....","####.","....#","....#","#...#",".###."],
 "6": [".###.","#....","#....","####.","#...#","#...#",".###."],
 "7": ["#####","....#","...#.","..#..","..#..","..#..","..#.."],
 "8": [".###.","#...#","#...#",".###.","#...#","#...#",".###."],
 "9": [".###.","#...#","#...#",".####","....#","....#",".###."],
 " ": ["....."]*7, ".": [".....",".....",".....",".....",".....",".##..",".##.."],
 "!": ["..#..","..#..","..#..","..#..","..#..",".....","..#.."],
 "-": [".....",".....",".....","#####",".....",".....","....."],
 "/": ["....#","....#","...#.","..#..",".#...","#....","#...."],
}

def esc(s):
    return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

def style():
    return f"""<style>
.sq{{transform-box:fill-box;transform-origin:center;animation:build {CYCLE}s ease-in-out infinite}}
@keyframes build{{0%{{transform:scale(0);opacity:0}}12%{{transform:scale(1.25);opacity:1}}18%{{transform:scale(1);opacity:1}}82%{{transform:scale(1);opacity:1}}92%,100%{{transform:scale(0);opacity:0}}}}
.fade{{opacity:0;animation:fade {CYCLE}s ease-in-out infinite}}
@keyframes fade{{0%,8%{{opacity:0}}20%,82%{{opacity:1}}92%,100%{{opacity:0}}}}
.flip{{transform-box:fill-box;transform-origin:center;animation:flip {CYCLE}s ease-in-out infinite}}
@keyframes flip{{0%{{transform:scaleY(0);opacity:0}}14%{{transform:scaleY(1.15);opacity:1}}20%{{transform:scaleY(1);opacity:1}}82%{{transform:scaleY(1);opacity:1}}92%,100%{{transform:scaleY(0);opacity:0}}}}
text{{font-family:'Segoe UI',Helvetica,Arial,sans-serif}}
.mono{{font-family:ui-monospace,'Cascadia Mono',Consolas,monospace}}
</style>"""

def svg(w, h, t, body):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" '
            f'viewBox="0 0 {w} {h}" role="img">{style()}'
            f'<rect width="{w}" height="{h}" rx="12" fill="{t["bg"]}" stroke="{t["border"]}"/>'
            f'{body}</svg>\n')

def sq(x, y, s, fill, delay):
    return (f'<rect class="sq" x="{x:.1f}" y="{y:.1f}" width="{s}" height="{s}" rx="{s*0.22:.1f}" '
            f'fill="{fill}" style="animation-delay:{delay:.2f}s"/>')

def pixel_text(text, x, y, cell, t, base_delay=0.0, color=None):
    """Escreve texto com quadradinhos; fundo aleatorio acende as letras."""
    out, rng = [], random.Random(42)
    cx = x
    for ch in text.upper():
        glyph = FONT.get(ch, FONT[" "])
        for r, row in enumerate(glyph):
            for c, bit in enumerate(row):
                px, py = cx + c * (cell + 2), y + r * (cell + 2)
                if bit == "#":
                    out.append(sq(px, py, cell, color or t["greens"][3],
                                  base_delay + (cx - x) * 0.004 + r * 0.05))
                elif rng.random() < 0.35:
                    out.append(sq(px, py, cell, t["empty"], base_delay + rng.random() * 0.6))
        cx += 6 * (cell + 2)
    return "".join(out), cx - x

def title(label, t, x=28, y=34):
    body, _ = pixel_text(label, x, y - 14, 3, t)
    return body + f'<text class="fade" x="{x}" y="{y + 22}" font-size="11" fill="{t["muted"]}" letter-spacing="2">{esc(label.upper())}</text>'

# ---------------------------------------------------------------- dados reais
def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "satochy-readme",
        **({"Authorization": f"Bearer {os.environ['GITHUB_TOKEN']}"} if os.environ.get("GITHUB_TOKEN") else {})})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)

def load_data():
    data = json.loads((ROOT / "data.json").read_text())
    try:
        u = fetch_json(f"https://api.github.com/users/{USER}")
        data.update(public_repos=u["public_repos"], followers=u["followers"],
                    following=u["following"])
        repos = fetch_json(f"https://api.github.com/users/{USER}/repos?per_page=100&type=owner")
        langs = {}
        for r in repos:
            if r.get("fork"):
                continue
            for lang, nbytes in fetch_json(r["languages_url"]).items():
                langs[lang] = langs.get(lang, 0) + nbytes
        if langs:
            data["languages_bytes"] = langs
        (ROOT / "data.json").write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n")
        print("dados atualizados da API do GitHub")
    except Exception as e:
        print(f"sem API ({e}); usando data.json")
    return data

def avatar_grid(n=34):
    from PIL import Image, ImageOps
    try:
        req = urllib.request.Request(AVATAR_URL, headers={"User-Agent": "satochy-readme"})
        raw = urllib.request.urlopen(req, timeout=20).read()
        im = Image.open(io.BytesIO(raw))
    except Exception:
        im = Image.open(ROOT / "avatar.png")
    im = ImageOps.fit(im.convert("L"), (n, n))
    px = list(im.getdata())
    return [px[i * n:(i + 1) * n] for i in range(n)]

# ---------------------------------------------------------------- cards
def header(t, grid):
    n, cell, gap = len(grid), 6, 2
    size = n * (cell + gap)
    body = []
    for r, row in enumerate(grid):
        for c, lum in enumerate(row):
            # avatar de fundo claro: o que e escuro (rosto/cabelo) acende forte
            inv = 255 - lum
            lvl = min(3, max(0, int((inv / 256) * 5) - 1))
            fill = t["greens"][lvl] if inv > 55 else t["empty"]
            body.append(sq(28 + c * (cell + gap), 24 + r * (cell + gap), cell, fill,
                           (r + c) * 0.012))
    tx = 28 + size + 36
    name, _ = pixel_text("SATOCHY", tx, 44, 11, t, base_delay=0.5)
    body.append(name)
    body.append(f'<text class="fade" x="{tx}" y="168" font-size="21" font-weight="600" fill="{t["text"]}" style="animation-delay:.8s">Onde o Design encontra a Lógica. 🎨⚡</text>')
    body.append(f'<text class="fade mono" x="{tx}" y="200" font-size="15" fill="{t["muted"]}" style="animation-delay:1s">⊹ Welcome to my profile! ⊹</text>')
    body.append(f'<text class="fade" x="{tx}" y="232" font-size="14" fill="{t["muted"]}" style="animation-delay:1.2s">📍 Itapetininga SP Brasil · 🔗 linktr.ee/satochytanabe</text>')
    # fileira de quadrados decorativa
    rng = random.Random(7)
    for i in range(46):
        body.append(sq(tx + i * 11, 258, 8, rng.choice(t["greens"] + [t["empty"]]),
                       1.2 + i * 0.03))
    return svg(860, 300, t, "".join(body))

def about(t):
    lines = [
        ("design-grafico", "Vindo do Design Gráfico, em transição para ser um Dev"),
        ("logica", "Unir o olhar analítico com a lógica: interfaces além do visual,"),
        ("interfaces", "tecnicamente eficientes e intuitivas"),
        ("foco", "Foco: Desenvolvimento web Full Stack e UI/UX"),
        ("objetivo", "Objetivo: oportunidade na área de desenvolvimento"),
    ]
    body = [title("Sobre mim", t)]
    body.append(f'<text class="fade mono" x="28" y="86" font-size="14" fill="{t["accent"]}">$ git log --oneline satochy</text>')
    y = 118
    for i, (tag, msg) in enumerate(lines):
        d = 0.4 + i * 0.45
        body.append(sq(40, y - 11, 11, t["greens"][3], d))
        if i < len(lines) - 1:
            for k in range(3):
                body.append(sq(44, y + 4 + k * 9, 3, t["border"], d + 0.15 + k * 0.08))
        body.append(f'<text class="fade mono" x="66" y="{y}" font-size="14.5" fill="{t["text"]}" style="animation-delay:{d:.2f}s">'
                    f'<tspan fill="{t["accent"]}">{tag}</tspan>  {esc(msg)}</text>')
        y += 34
    return svg(860, y + 6, t, "".join(body))

def stack(t):
    tools = ["TypeScript", "JavaScript", "React", "Node.js", "Next.js", "Tailwind CSS",
             "Python", "C", "C++", "MySQL", "Prisma"]
    body = [title("My Stack", t)]
    x, y = 28, 84
    for i, tool in enumerate(tools):
        w = 26 + len(tool) * 9.5
        if x + w > 832:
            x, y = 28, y + 62
        d = 0.3 + i * 0.22
        body.append(f'<g class="flip" style="animation-delay:{d:.2f}s">'
                    f'<rect x="{x}" y="{y}" width="{w:.0f}" height="46" rx="9" fill="{t["panel"]}" stroke="{t["border"]}"/>'
                    + sq(x + 12, y + 16, 14, t["greens"][i % 4], d)
                    + f'<text x="{x + 36}" y="{y + 29}" font-size="15" font-weight="600" fill="{t["text"]}">{esc(tool)}</text></g>')
        x += w + 14
    return svg(860, y + 74, t, "".join(body))

def stats(t, data):
    items = [("Repositórios públicos", data["public_repos"]),
             ("Seguidores", data["followers"]), ("Seguindo", data["following"])]
    body = [title("GitHub Status", t)]
    maxv = max(v for _, v in items)
    for i, (label, v) in enumerate(items):
        cx = 150 + i * 280
        blocks = max(1, round(v / maxv * 10))
        for b in range(blocks):
            body.append(sq(cx - 17, 232 - b * 17, 34, t["greens"][min(3, b // 3)],
                           0.3 + i * 0.3 + b * 0.12))
        body.append(f'<text class="fade" x="{cx}" y="86" font-size="30" font-weight="700" text-anchor="middle" fill="{t["text"]}" style="animation-delay:{0.8 + i * 0.3:.2f}s">{v}</text>')
        body.append(f'<text class="fade" x="{cx}" y="262" font-size="13.5" text-anchor="middle" fill="{t["muted"]}">{esc(label)}</text>')
    return svg(860, 282, t, "".join(body))

def languages(t, data):
    raw = data.get("languages_bytes") or data.get("languages_repos", {})
    total = sum(raw.values())
    top = sorted(raw.items(), key=lambda kv: -kv[1])[:6]
    rest = total - sum(v for _, v in top)
    if rest > 0:
        top.append(("Outras", rest))
    # 100 quadrados, cada um = 1%
    counts, acc = [], 0
    for i, (lang, v) in enumerate(top):
        n = round(v / total * 100) if i < len(top) - 1 else 100 - acc
        counts.append((lang, max(0, n), v / total * 100)); acc += counts[-1][1]
    body = [title("Linguagens", t)]
    cells = []
    for lang, n, _ in counts:
        cells += [LANG_COLORS.get(lang, "#8b949e")] * n
    cells = (cells + [t["empty"]] * 100)[:100]
    for i, fill in enumerate(cells):
        r, c = divmod(i, 20)
        body.append(sq(28 + c * 24, 78 + r * 24, 19, fill, 0.3 + i * 0.02))
    y = 78
    for lang, n, pct in counts:
        body.append(sq(540, y, 14, LANG_COLORS.get(lang, "#8b949e"), 0.8))
        body.append(f'<text class="fade" x="564" y="{y + 13}" font-size="14.5" fill="{t["text"]}">{esc(lang)} '
                    f'<tspan fill="{t["muted"]}">{pct:.1f}%</tspan></text>')
        y += 26
    return svg(860, 216, t, "".join(body))

LINKS = [("Facebook", "https://www.facebook.com/satochy.tanabe"),
         ("Instagram", "https://www.instagram.com/satochy_t/"),
         ("LinkedIn", "https://www.linkedin.com/in/satochy-tanabe-6b7275220/"),
         ("Twitter", "https://twitter.com/SatochyT"),
         ("Gmail", "mailto:ssatochytanabe@gmail.com"),
         ("Behance", "https://www.behance.net/matheussatochytanabe"),
         ("Stack Overflow", "https://stackoverflow.com/users/20823429/satochy")]

def link_button(t, label):
    w = 52 + len(label) * 9
    body = (f'<rect x="1" y="1" width="{w - 2}" height="42" rx="9" fill="{t["panel"]}" stroke="{t["border"]}"/>'
            + sq(14, 14, 16, t["greens"][3], 0.1)
            + f'<text class="fade" x="40" y="28" font-size="15" font-weight="600" fill="{t["text"]}">{esc(label)}</text>')
    return svg(w, 44, t, body)

def footer(t):
    body = [f'<text class="fade mono" x="28" y="44" font-size="15" fill="{t["text"]}">$ git push origin main</text>']
    for i in range(52):
        body.append(sq(28 + i * 15.5, 60, 12, t["greens"][3] if i % 5 else t["greens"][1],
                       0.4 + i * 0.05))
    body.append(f'<text class="fade mono" x="28" y="102" font-size="13.5" fill="{t["accent"]}" style="animation-delay:3s">Everything up-to-date ✓</text>')
    return svg(860, 122, t, "".join(body))

def picture(name, alt, width=860):
    return (f'<picture><source media="(prefers-color-scheme: dark)" srcset="assets/{name}-dark.svg">'
            f'<source media="(prefers-color-scheme: light)" srcset="assets/{name}-light.svg">'
            f'<img alt="{esc(alt)}" src="assets/{name}-dark.svg" width="{width}"></picture>')

def readme():
    links = "\n".join(
        f'<a href="{url}">{picture("link-" + label.lower().replace(" ", "-"), label, 52 + len(label) * 9)}</a>'
        for label, url in LINKS)
    return f'''<div align="center">

{picture("header", "Satochy — Onde o Design encontra a Lógica. Welcome to my profile!")}

{links}

</div>

## 👩🏻‍💻 Sobre mim:

<div align="center">
{picture("about", "Sobre mim: vindo do Design Gráfico, em transição para ser um Dev; foco em Desenvolvimento web Full Stack e UI/UX; objetivo: oportunidade na área de desenvolvimento")}
</div>

<i>Vindo do Design Gráfico, estou em transição para ser um Dev, busco unir o olhar analítico com a lógica para criar interfaces que vão além do visual, sendo tecnicamente eficientes e intuitivas.</i><br>
<i>🖥 **Foco:** Desenvolvimento web Full Stack e UI/UX. </i><br>
<i>📈 **Objetivo:** oportunidade na área de desenvolvimento. </i>

#### My Stack:
<div align="center">
{picture("stack", "Stack: TypeScript, JavaScript, React, Node.js, Next.js, Tailwind CSS, Python, C, C++, MySQL, Prisma")}
</div>

## 📊 GitHub Status:

<div align="center">
{picture("stats", "GitHub Status em quadradinhos")}

{picture("languages", "Linguagens mais usadas, 100 quadradinhos")}
</div>

<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Satochy/Satochy/output/github-contribution-grid-snake-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/Satochy/Satochy/output/github-contribution-grid-snake-dark.svg">
    <img alt="github contribution grid snake animation" src="https://raw.githubusercontent.com/Satochy/Satochy/output/github-contribution-grid-snake-dark.svg">
  </picture>
</div>

<div align="center">
{picture("footer", "git push origin main — Everything up-to-date")}
</div>
'''

def main():
    ASSETS.mkdir(exist_ok=True)
    data, grid = load_data(), avatar_grid()
    cards = {"header": lambda t: header(t, grid), "about": about, "stack": stack,
             "stats": lambda t: stats(t, data), "languages": lambda t: languages(t, data),
             "footer": footer}
    for theme, t in THEMES.items():
        for name, fn in cards.items():
            (ASSETS / f"{name}-{theme}.svg").write_text(fn(t))
        for label, _ in LINKS:
            slug = "link-" + label.lower().replace(" ", "-")
            (ASSETS / f"{slug}-{theme}.svg").write_text(link_button(t, label))
    (ROOT / "README.md").write_text(readme())
    print(f"gerados {len(list(ASSETS.glob('*.svg')))} SVGs + README.md")

if __name__ == "__main__":
    main()
