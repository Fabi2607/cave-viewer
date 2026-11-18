// ---------------------------------------------------------------------------
// Station search
// ---------------------------------------------------------------------------

const SEARCH_MAX_RESULTS = 20;

export function createSearchBox(getStations, clickRef, onHighlight) {
  const el = document.createElement('div');
  el.id = 'search-box';

  const input = document.createElement('input');
  input.id = 'search-input';
  input.type = 'text';
  input.placeholder = 'Search stations…';
  input.autocomplete = 'off';
  input.spellcheck = false;

  const list = document.createElement('div');
  list.id = 'search-results';

  el.append(input, list);

  let matches = [];

  function collectStations() {
    const group = getStations();
    if (!group) return [];
    const all = [];
    group.traverse(obj => {
      if (obj.isPoints && obj.userData.stations) all.push(...obj.userData.stations);
    });
    return all;
  }

  function render() {
    list.innerHTML = '';
    if (matches.length === 0) {
      list.style.display = 'none';
      return;
    }
    const shown = matches.slice(0, SEARCH_MAX_RESULTS);
    for (const st of shown) {
      const item = document.createElement('div');
      item.className = 'search-item';
      item.title = st.name;
      const nameEl = document.createElement('span');
      nameEl.className = 'search-name';
      nameEl.textContent = '\u200e' + st.name + '\u200e'; // LRM keeps punctuation in place under rtl (which ellipsizes the prefix)
      const depthEl = document.createElement('span');
      depthEl.className = 'search-depth';
      depthEl.textContent = `−${st.depth.toFixed(0)} m`;
      item.append(nameEl, depthEl);
      item.addEventListener('mousedown', (e) => {
        e.preventDefault();
        select(st);
      });
      list.appendChild(item);
    }
    if (matches.length > SEARCH_MAX_RESULTS) {
      const more = document.createElement('div');
      more.className = 'search-more';
      more.textContent = `…and ${matches.length - SEARCH_MAX_RESULTS} more`;
      list.appendChild(more);
    }
    list.style.display = 'block';
  }

  function runQuery() {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      matches = [];
      render();
      if (onHighlight) onHighlight([]);
      return;
    }
    const all = collectStations();
    matches = all.filter(s => s.name.toLowerCase().includes(q));
    render();
    if (onHighlight) onHighlight(matches.map(s => s.name));
  }

  function select(st) {
    if (clickRef.fn) clickRef.fn(st);
    if (onHighlight) onHighlight([]);
    matches = [];
    list.style.display = 'none';
    input.value = st.name;
    input.blur();
  }

  input.addEventListener('input', runQuery);
  input.addEventListener('focus', () => {
    if (matches.length) list.style.display = 'block';
  });
  input.addEventListener('blur', () => {
    setTimeout(() => { list.style.display = 'none'; }, 150);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      if (matches.length > 0) select(matches[0]);
    } else if (e.key === 'Escape') {
      input.value = '';
      matches = [];
      render();
      if (onHighlight) onHighlight([]);
      input.blur();
    }
  });

  return {
    el,
    reset() {
      input.value = '';
      matches = [];
      list.innerHTML = '';
      list.style.display = 'none';
    },
  };
}
