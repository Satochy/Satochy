// Busca números reais do GitHub via GraphQL e grava em profile/data/github.json.
// Sem GITHUB_TOKEN: avisa e sai sem erro (o render usa o fallback do config.json).
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(await readFile(join(root, "profile/config.json"), "utf8"));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.warn("[fetch] GITHUB_TOKEN ausente — mantendo dados de fallback do config.json.");
  process.exit(0);
}

const query = `
query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    following { totalCount }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, first: 100) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name } }
        }
      }
    }
    pullRequests { totalCount }
    issues { totalCount }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount contributionLevel } }
      }
    }
  }
}`;

async function searchTotal(path, query) {
  const url = `https://api.github.com/search/${path}?q=${encodeURIComponent(query)}&per_page=1`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json" } });
  if (!r.ok) return null;
  const j = await r.json();
  return typeof j.total_count === "number" ? j.total_count : null;
}
// mesmos números do card: commits/PRs/issues autorais via Search API
const [commitsTotal, prsTotal, issuesTotal] = await Promise.all([
  searchTotal("commits", `author:${config.username}`),
  searchTotal("issues", `author:${config.username} is:pr`),
  searchTotal("issues", `author:${config.username} is:issue`),
]);

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ query, variables: { login: config.username } }),
});
if (!res.ok) {
  console.warn(`[fetch] GraphQL respondeu ${res.status} — mantendo fallback.`);
  process.exit(0);
}
const json = await res.json();
const user = json?.data?.user;
if (!user) {
  console.warn("[fetch] Resposta inesperada da GraphQL — mantendo fallback.");
  process.exit(0);
}

const levels = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
const days = user.contributionsCollection.contributionCalendar.weeks
  .flatMap((w) => w.contributionDays)
  .map((d) => [d.date, d.contributionCount, levels[d.contributionLevel] ?? 0])
  .sort((a, b) => a[0].localeCompare(b[0]));

const langBytes = new Map();
let stars = 0;
for (const repo of user.repositories.nodes) {
  stars += repo.stargazerCount;
  for (const edge of repo.languages.edges) {
    langBytes.set(edge.node.name, (langBytes.get(edge.node.name) ?? 0) + edge.size);
  }
}

const data = {
  fetchedAt: new Date().toISOString(),
  stats: [
    { label: "commits", value: commitsTotal ?? user.contributionsCollection.totalCommitContributions },
    { label: "PRs", value: prsTotal ?? user.pullRequests.totalCount },
    { label: "issues", value: issuesTotal ?? user.issues.totalCount },
    { label: "stars", value: stars },
    { label: "repos", value: user.repositories.totalCount },
  ],
  languages: [...langBytes.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count),
  contributions: {
    start: days[0][0],
    end: days[days.length - 1][0],
    total: user.contributionsCollection.contributionCalendar.totalContributions,
    active: days.filter((d) => d[1] > 0),
  },
};

await mkdir(join(root, "profile/data"), { recursive: true });
await writeFile(join(root, "profile/data/github.json"), JSON.stringify(data, null, 2));
console.log("[fetch] profile/data/github.json atualizado.");
