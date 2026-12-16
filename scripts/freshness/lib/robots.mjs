// robots.txt parsing and matching (RFC 9309). Pure; tested.

/** Parse robots.txt into groups: [{agents:[...], rules:[{allow, pattern}], crawlDelay}] */
export function parseRobots(text) {
  const groups = [];
  let cur = null;
  let lastWasAgent = false;
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) { cur = { agents: [], rules: [], crawlDelay: null }; groups.push(cur); }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' || key === 'disallow') {
      if (key === 'disallow' && val === '') continue; // "Disallow:" allows everything
      cur.rules.push({ allow: key === 'allow', pattern: val });
    } else if (key === 'crawl-delay') {
      const n = Number(val);
      if (Number.isFinite(n)) cur.crawlDelay = n;
    }
  }
  return groups;
}

/** The group that applies to `agent` (product token, e.g. "vitalityscoutbot"): the most
 *  specific matching agent line, else "*". Merges groups with the same agent. */
export function groupFor(groups, agent) {
  const a = agent.toLowerCase();
  let best = null;
  let bestLen = -1;
  for (const g of groups) {
    for (const ga of g.agents) {
      if (ga !== '*' && a.includes(ga) && ga.length > bestLen) { best = ga; bestLen = ga.length; }
    }
  }
  const key = best ?? '*';
  const matched = groups.filter((g) => g.agents.includes(key));
  if (!matched.length) return { rules: [], crawlDelay: null };
  return {
    rules: matched.flatMap((g) => g.rules),
    crawlDelay: matched.map((g) => g.crawlDelay).find((d) => d != null) ?? null,
  };
}

function patternToRegex(p) {
  let anchored = false;
  if (p.endsWith('$')) { anchored = true; p = p.slice(0, -1); }
  const re = p.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp('^' + re + (anchored ? '$' : ''));
}

/** Longest matching rule wins; on a tie, allow wins. No rule: allowed. */
export function isAllowed(group, pathAndQuery) {
  let verdict = true;
  let len = -1;
  for (const r of group.rules) {
    if (!r.pattern) continue;
    if (patternToRegex(r.pattern).test(pathAndQuery)) {
      const l = r.pattern.length;
      if (l > len || (l === len && r.allow)) { len = l; verdict = r.allow; }
    }
  }
  return verdict;
}
