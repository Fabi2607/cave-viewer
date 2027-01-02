// What to write into the scene: entrance names and survey titles, each with
// its place and a rank. Pure; drawn by renderer/nameLabels.js.

const STN_ENTRANCE = 0x04;

/**
 * Entrance station → the name to show for it. In order of preference:
 * the station's comment (Therion: `station 1 "Name" entrance`), the title of
 * the survey it belongs to, its station name without the prefix that all
 * stations of the file share.
 * @returns {Map<string, { text: string, named: boolean }>}  named: false for a bare station name
 */
export function entranceNames(stations, surveys = []) {
  const titles = new Map(surveys.map(s => [s.id, s.title]));
  const prefix = sharedPrefix(stations.keys());
  const out = new Map();
  for (const [name, st] of stations) {
    if (!(st.flags & STN_ENTRANCE)) continue;
    const given = st.comment?.trim() || titles.get(st.surveyId)?.trim();
    out.set(name, { text: given || name.slice(prefix.length), named: !!given });
  }
  return out;
}

/** The leading survey levels (with the dot) that all names have in common. */
function sharedPrefix(names) {
  let prefix = null;
  for (const name of names) {
    if (prefix === null) prefix = name.slice(0, name.lastIndexOf('.') + 1);
    while (prefix && !name.startsWith(prefix)) {
      prefix = prefix.slice(0, prefix.lastIndexOf('.', prefix.length - 2) + 1);
    }
    if (!prefix) break;
  }
  return prefix ?? '';
}

/**
 * Titled surveys, largest first, each placed at the station nearest to the
 * middle of its stations (including those of its sub-surveys), so that the
 * title lies on a passage. A root survey is left out when surveys below it
 * have titles: it names the whole file, which the info bar does already.
 * @returns {Array<{ text, x, y, z, count }>}
 */
export function surveyTitles(stations, surveys = []) {
  const byId = new Map(surveys.map(s => [s.id, s]));
  const members = new Map();       // survey id → its stations, with those below it
  const hasTitleBelow = new Set();

  // The survey and those above it; stops at a loop in a damaged file
  const lineage = (id) => {
    const ids = new Set();
    while (id && byId.has(id) && !ids.has(id)) { ids.add(id); id = byId.get(id).parent; }
    return [...ids];
  };

  const lines = new Map(surveys.map(s => [s.id, lineage(s.id)]));
  for (const s of surveys) {
    if (s.title?.trim()) for (const id of lines.get(s.id).slice(1)) hasTitleBelow.add(id);
  }
  for (const st of stations.values()) {
    for (const id of lines.get(st.surveyId) ?? []) {
      if (!members.has(id)) members.set(id, []);
      members.get(id).push(st);
    }
  }

  const out = [];
  for (const s of surveys) {
    const text = s.title?.trim();
    const own = members.get(s.id);
    if (!text || !own) continue;
    if (!s.parent && hasTitleBelow.has(s.id)) continue;
    const { x, y, z } = middleStation(own);
    out.push({ text, x, y, z, count: own.length });
  }
  return out.sort((a, b) => b.count - a.count);
}

function middleStation(list) {
  let mx = 0, my = 0, mz = 0;
  for (const st of list) { mx += st.x; my += st.y; mz += st.z; }
  mx /= list.length; my /= list.length; mz /= list.length;
  let best = list[0], bestD = Infinity;
  for (const st of list) {
    const d = (st.x - mx) ** 2 + (st.y - my) ** 2 + (st.z - mz) ** 2;
    if (d < bestD) { bestD = d; best = st; }
  }
  return best;
}
