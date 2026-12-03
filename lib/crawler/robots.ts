/**
 * Minimal robots.txt support (RFC 9309): groups by user-agent, Allow/Disallow
 * with `*` and `$`, longest match wins, Allow wins ties.
 */

export const CRAWLER_TOKEN = "NineDigitsLeadFinder";

type Rule = { allow: boolean; pattern: string };
export type Robots = { rules: Rule[] } | "allow-all" | "disallow-all";

export function parseRobots(txt: string, token = CRAWLER_TOKEN): Robots {
  const groups: Array<{ agents: string[]; rules: Rule[] }> = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    const m = line.match(/^([a-zA-Z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const value = m[2].trim();
    if (key === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((key === "allow" || key === "disallow") && current) {
      if (value || key === "allow") current.rules.push({ allow: key === "allow", pattern: value });
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  const t = token.toLowerCase();
  const specific = groups.filter((g) => g.agents.some((a) => a !== "*" && t.includes(a)));
  const chosen = specific.length ? specific : groups.filter((g) => g.agents.includes("*"));
  return { rules: chosen.flatMap((g) => g.rules).filter((r) => r.pattern !== "" || r.allow) };
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith("$");
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split("*")
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
    .join(".*");
  return new RegExp(`^${body}${anchored ? "$" : ""}`);
}

export function isAllowed(robots: Robots, pathWithQuery: string): boolean {
  if (robots === "allow-all") return true;
  if (robots === "disallow-all") return false;
  let best: Rule | null = null;
  for (const r of robots.rules) {
    if (!r.pattern) continue;
    if (!patternToRegex(r.pattern).test(pathWithQuery)) continue;
    if (!best || r.pattern.length > best.pattern.length || (r.pattern.length === best.pattern.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}

/** Status → policy for a robots.txt fetch (RFC 9309 §2.3.1). */
export function robotsFromResponse(status: number, body: string): Robots {
  if (status >= 200 && status < 300) return parseRobots(body);
  if (status >= 400 && status < 500) return "allow-all"; // unavailable: crawl allowed
  return "disallow-all"; // 5xx / unreachable: assume complete disallow
}

/** `Sitemap:` lines (they apply to the whole file, not to a user-agent group). */
export function sitemapsFromRobots(txt: string): string[] {
  const out: string[] = [];
  for (const raw of txt.split(/\r?\n/)) {
    const m = raw.replace(/#.*$/, "").trim().match(/^sitemap\s*:\s*(\S+)$/i);
    if (m) out.push(m[1]);
  }
  return [...new Set(out)];
}
