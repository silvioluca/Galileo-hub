// ── State ──────────────────────────────────────────────────────────
const state = {
  subject: 'all',
  category: null,
  topic: null,
  difficulty: 'all',
  search: '',
  // filtri "caratteristiche" a tre stati: 0 = off, 1 = includi, -1 = escludi
  feat: { image: 0, mc: 0, multi: 0 },
  selectMode: false,
  selected: new Set(),
  scores: new Map(), // id esercizio -> punti (override del default)
  greyEx: new Set(),     // id esercizio interamente escluso (PDP/PEI)
  greyItems: new Map(),  // id esercizio -> Set di indici di \item esclusi
  greyBlocks: new Map(), // id esercizio -> Set di indici di blocchi math (\[..\]/align) esclusi
};

// ── Theme ──────────────────────────────────────────────────────────
const savedTheme = localStorage.getItem('gh-theme') || 'dark';
if (savedTheme === 'light') document.documentElement.setAttribute('data-theme', 'light');

document.getElementById('theme-toggle').addEventListener('click', () => {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  document.documentElement.setAttribute('data-theme', isLight ? 'dark' : 'light');
  localStorage.setItem('gh-theme', isLight ? 'dark' : 'light');
});

// ── Sidebar toggle ─────────────────────────────────────────────────
document.getElementById('hamburger').addEventListener('click', () => {
  document.body.classList.toggle('sidebar-open');
});

// ── pgfplots / tikzpicture → SVG ───────────────────────────────────
const TIKZ_COLORS = {
  red: '#e74c3c', blue: '#3498db', green: '#27ae60', orange: '#e67e22',
  purple: '#9b59b6', black: 'currentColor', cyan: '#16a085', magenta: '#c0392b',
  teal: '#16a085', brown: '#8d6e63', gray: '#95a5a6',
};

// Compila l'espressione di un \addplot in una funzione JS f(x). null se non valida.
function compileTikzExpr(tex) {
  let s = (tex || '').trim();
  if (!s) return null;
  s = s.replace(/\^/g, '**')
       .replace(/\bdeg\s*\(/g, '(')          // pgfplots usa gradi; deg() annulla la conversione → radianti
       .replace(/\bln\s*\(/g, 'Math.log(')
       .replace(/\bexp\s*\(/g, 'Math.exp(')
       .replace(/\bsqrt\s*\(/g, 'Math.sqrt(')
       .replace(/\babs\s*\(/g, 'Math.abs(')
       .replace(/\bsin\s*\(/g, 'Math.sin(')
       .replace(/\bcos\s*\(/g, 'Math.cos(')
       .replace(/\btan\s*\(/g, 'Math.tan(')
       .replace(/\bpi\b/g, 'Math.PI')
       .replace(/\be\b/g, 'Math.E');
  try {
    const f = new Function('x', '"use strict"; return (' + s + ');');
    const t = f(1);
    if (typeof t !== 'number') return null;
    return f;
  } catch (e) { return null; }
}

function cleanTikzLabel(s) {
  return (s || '')
    .replace(/\\text(?:bf|it|rm)?\{([^}]*)\}/g, '$1')
    .replace(/\\[a-zA-Z]+/g, '')
    .replace(/\\[^a-zA-Z]/g, ' ')
    .replace(/[${}]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');   // sicuro anche dentro gli attributi
}

function tikzToSvg(inner) {
  const num = re => { const m = inner.match(re); return m ? parseFloat(m[1]) : null; };
  let xmin = num(/xmin\s*=\s*(-?[\d.]+)/);
  let xmax = num(/xmax\s*=\s*(-?[\d.]+)/);
  let ymin = num(/ymin\s*=\s*(-?[\d.]+)/);
  let ymax = num(/ymax\s*=\s*(-?[\d.]+)/);

  // \addplot[opzioni]{espressione}
  const plots = [];
  const reP = /\\addplot\s*(\[[^\]]*\])?\s*\{([^}]*)\}/g;
  let m;
  while ((m = reP.exec(inner))) {
    const opts = m[1] || '';
    const fn = compileTikzExpr(m[2]);
    if (!fn) continue;
    const dm = opts.match(/domain\s*=\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)/);
    const cm = opts.match(/\b(red|blue|green|orange|purple|black|cyan|magenta|teal|brown|gray)\b/);
    plots.push({
      fn,
      dlo: dm ? parseFloat(dm[1]) : null,
      dhi: dm ? parseFloat(dm[2]) : null,
      color: cm ? TIKZ_COLORS[cm[1]] : '#e74c3c',
    });
  }
  if (!plots.length) return '';   // niente da disegnare → rimuovi il blocco

  // Range x: dai limiti dell'asse o dai domini
  if (xmin == null || xmax == null) {
    let lo = Infinity, hi = -Infinity;
    plots.forEach(p => { if (p.dlo != null) { lo = Math.min(lo, p.dlo); hi = Math.max(hi, p.dhi); } });
    if (xmin == null) xmin = isFinite(lo) ? lo : -5;
    if (xmax == null) xmax = isFinite(hi) ? hi : 5;
  }
  // Range y: campiona le funzioni se non dato
  if (ymin == null || ymax == null) {
    let lo = Infinity, hi = -Infinity;
    plots.forEach(p => {
      const a = p.dlo != null ? Math.max(p.dlo, xmin) : xmin;
      const b = p.dhi != null ? Math.min(p.dhi, xmax) : xmax;
      for (let i = 0; i <= 80; i++) {
        const x = a + (b - a) * i / 80;
        let y; try { y = p.fn(x); } catch (e) { continue; }
        if (Number.isFinite(y)) { lo = Math.min(lo, y); hi = Math.max(hi, y); }
      }
    });
    if (!isFinite(lo)) { lo = -5; hi = 5; }
    const pad = (hi - lo) * 0.1 || 1;
    if (ymin == null) ymin = lo - pad;
    if (ymax == null) ymax = hi + pad;
  }
  if (xmax <= xmin) xmax = xmin + 1;
  if (ymax <= ymin) ymax = ymin + 1;

  // Dimensioni (aspetto dalla width/height in cm se presenti)
  const wm = inner.match(/width\s*=\s*([\d.]+)cm/);
  const hm = inner.match(/height\s*=\s*([\d.]+)cm/);
  let W = 240, H = 190;
  if (wm && hm) { W = 320; H = Math.round(320 * parseFloat(hm[1]) / parseFloat(wm[1])); }
  const pad = 26;
  const sx = x => pad + (x - xmin) / (xmax - xmin) * (W - 2 * pad);
  const sy = y => H - pad - (y - ymin) / (ymax - ymin) * (H - 2 * pad);

  const x0 = (xmin <= 0 && xmax >= 0) ? sx(0) : sx(xmin);
  const y0 = (ymin <= 0 && ymax >= 0) ? sy(0) : sy(ymin);

  let svg = `<svg viewBox="0 0 ${W} ${H}" class="tikz-svg" style="width:${W}px" preserveAspectRatio="xMidYMid meet" xmlns="http://www.w3.org/2000/svg">`;

  // Griglia leggera (~8 divisioni)
  const niceStep = (lo, hi) => {
    const raw = (hi - lo) / 8, mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const n = raw / mag;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
  };
  const stepX = niceStep(xmin, xmax), stepY = niceStep(ymin, ymax);
  for (let x = Math.ceil(xmin / stepX) * stepX; x <= xmax + 1e-9; x += stepX) {
    svg += `<line x1="${sx(x).toFixed(1)}" y1="${pad}" x2="${sx(x).toFixed(1)}" y2="${H - pad}" class="tikz-grid"/>`;
  }
  for (let y = Math.ceil(ymin / stepY) * stepY; y <= ymax + 1e-9; y += stepY) {
    svg += `<line x1="${pad}" y1="${sy(y).toFixed(1)}" x2="${W - pad}" y2="${sy(y).toFixed(1)}" class="tikz-grid"/>`;
  }

  // Assi
  svg += `<line x1="${pad}" y1="${y0.toFixed(1)}" x2="${W - pad}" y2="${y0.toFixed(1)}" class="tikz-axis"/>`;
  svg += `<line x1="${x0.toFixed(1)}" y1="${pad}" x2="${x0.toFixed(1)}" y2="${H - pad}" class="tikz-axis"/>`;

  // Curve
  plots.forEach(p => {
    const a = p.dlo != null ? Math.max(p.dlo, xmin) : xmin;
    const b = p.dhi != null ? Math.min(p.dhi, xmax) : xmax;
    const N = 160;
    let d = '', pen = false;
    for (let i = 0; i <= N; i++) {
      const x = a + (b - a) * i / N;
      let y; try { y = p.fn(x); } catch (e) { y = NaN; }
      if (!Number.isFinite(y) || y < ymin || y > ymax) { pen = false; continue; }
      d += (pen ? 'L' : 'M') + sx(x).toFixed(1) + ' ' + sy(y).toFixed(1) + ' ';
      pen = true;
    }
    if (d) svg += `<path d="${d}" fill="none" stroke="${p.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
  });

  // Etichette \node
  const reN = /\\node\s*(\[[^\]]*\])?\s*at\s*\(\s*axis cs:\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*\)\s*\{([^}]*)\}/g;
  while ((m = reN.exec(inner))) {
    const cm = (m[1] || '').match(/\b(red|blue|green|orange|purple|black|cyan|magenta|teal|brown|gray)\b/);
    const label = cleanTikzLabel(m[4]);
    if (!label) continue;
    svg += `<text x="${sx(parseFloat(m[2])).toFixed(1)}" y="${sy(parseFloat(m[3])).toFixed(1)}" class="tikz-text" fill="${cm ? TIKZ_COLORS[cm[1]] : 'currentColor'}">${escHtml(label)}</text>`;
  }

  // Etichette degli assi
  const grabLabel = re => { const mm = inner.match(re); return mm ? cleanTikzLabel(mm[1]) : ''; };
  const labelVal = '(\\{(?:[^{}]|\\{[^{}]*\\})*\\}|\\$[^$]*\\$|[^,\\]\\n]*)';
  const xl = grabLabel(new RegExp('xlabel\\s*=\\s*' + labelVal));
  const yl = grabLabel(new RegExp('ylabel\\s*=\\s*' + labelVal));
  if (xl) svg += `<text x="${(W - pad + 2).toFixed(1)}" y="${(y0 + 4).toFixed(1)}" class="tikz-axislabel" text-anchor="end">${escHtml(xl)}</text>`;
  if (yl) svg += `<text x="${(x0 + 5).toFixed(1)}" y="${(pad - 8).toFixed(1)}" class="tikz-axislabel">${escHtml(yl)}</text>`;

  svg += `</svg>`;
  return `<span class="tikz-plot">${svg}</span>`;
}

// ── LaTeX → HTML pre-processor ─────────────────────────────────────
function latexToHtml(tex) {
  if (!tex) return '';
  let s = tex;

  // -2. tikzpicture (pgfplots) → SVG inline
  s = s.replace(/\\begin\{tikzpicture\}([\s\S]*?)\\end\{tikzpicture\}/g, (_, body) => tikzToSvg(body));

  // -1. Normalise \cdotp → \cdot (same glyph; \cdotp may appear stray outside math)
  s = s.replace(/\\cdotp\b/g, '\\cdot');

  // -0.5. U+00B7 (·) inside \text{} is not in KaTeX text-mode fonts; pull it out
  //        into math mode: \text{kg·m} → \text{kg}\cdot\text{m}
  s = s.replace(/\\text\{([^}]*)\}/g, (_, inner) => {
    if (!inner.includes('·')) return `\\text{${inner}}`;
    return '\\text{' + inner.replace(/·/g, '}\\cdot\\text{') + '}';
  });

  // -0.2. Proteggi le regioni matematiche: le trasformazioni testuali che seguono
  //        (\\ → <br>, \underline → <u>, rimozione di \hspace, …) altrimenti
  //        corromperebbero il contenuto degli ambienti matematici come align*,
  //        impedendo a KaTeX di renderizzarli. Le sostituiamo con segnaposto e le
  //        ripristiniamo intatte alla fine, lasciandole gestire a KaTeX.
  const mathStore = [];
  const protectMath = re => {
    s = s.replace(re, mm => `\x01M${mathStore.push(mm) - 1}\x01`);
  };
  // (a) math già delimitato (cattura anche align*/cases già dentro \[...\] o $...$)
  protectMath(/\$\$[\s\S]*?\$\$/g);
  protectMath(/\\\[[\s\S]*?\\\]/g);
  protectMath(/\\\([\s\S]*?\\\)/g);
  protectMath(/\$[^$\n]*\$/g);
  // (b) ambienti matematici "nudi" (non dentro \[...\]): KaTeX via auto-render passa
  //      solo il contenuto interno, quindi li avvolgiamo in \[...\] con un ambiente
  //      che KaTeX sa renderizzare (aligned / gathered).
  const stashAs = body => `\x01M${mathStore.push(body) - 1}\x01`;
  s = s.replace(/\\begin\{(align\*|align)\}([\s\S]*?)\\end\{\1\}/g,
    (_, e, body) => stashAs(`\\[\\begin{aligned}${body}\\end{aligned}\\]`));
  s = s.replace(/\\begin\{(gather\*|gather)\}([\s\S]*?)\\end\{\1\}/g,
    (_, e, body) => stashAs(`\\[\\begin{gathered}${body}\\end{gathered}\\]`));
  s = s.replace(/\\begin\{(equation\*|equation|multline\*|multline)\}([\s\S]*?)\\end\{\1\}/g,
    (_, e, body) => stashAs(`\\[${body}\\]`));

  // 0. tabular / tabularx → HTML table
  s = s.replace(/\\begin\{tabularx?\*?\}([\s\S]*?)\\end\{tabularx?\*?\}/g, (_, inner) => {
    // Skip up to 2 balanced {arg} groups: {width} then {colspec}.
    // Uses brace-depth counting so nested {} (e.g. @{}) are handled correctly.
    let i = 0;
    for (let arg = 0; arg < 2; arg++) {
      while (i < inner.length && /\s/.test(inner[i])) i++;
      if (inner[i] !== '{') break;
      let depth = 1; i++;
      while (i < inner.length && depth > 0) {
        if (inner[i] === '{') depth++;
        else if (inner[i] === '}') depth--;
        i++;
      }
    }
    let content = inner.slice(i);
    const rows = content
      .replace(/\\hline\b/g, '').replace(/\\cline\{[^}]*\}/g, '')
      .split(/\\\\/)
      .map(r => r.trim()).filter(r => r);
    if (!rows.length) return '';
    const htmlRows = rows.map(row => {
      const cells = row.split('&').map(c => {
        const cell = c
          .replace(/\\multicolumn\{[^}]*\}\{[^}]*\}\{([^}]*)\}/g, '$1')
          .replace(/\\boxed\{([^}]*)\}/g, '[$1]')
          .replace(/\\hspace\{[^}]*\}/g, ' ')
          .trim();
        return `<td>${cell}</td>`;
      });
      return `<tr>${cells.join('')}</tr>`;
    });
    return `<table class="ex-table">${htmlRows.join('')}</table>`;
  });

  // 0.5. center → strip tags (content stays)
  s = s.replace(/\\begin\{center\}/g, '').replace(/\\end\{center\}/g, '');

  // 0.7. minipage → strip tags (content stays)
  s = s.replace(/\\begin\{minipage\}(?:\[[^\]]*\])?\{[^}]*\}/g, '');
  s = s.replace(/\\end\{minipage\}/g, '');

  // 0.8. multicols{N} → contenitore a N colonne CSS (l'enumerate/itemize interno
  //       viene poi convertito normalmente e fluisce nelle colonne)
  s = s.replace(/\\begin\{multicols\*?\}\s*\{(\d+)\}([\s\S]*?)\\end\{multicols\*?\}/g,
    (_, n, body) => `<div class="multicols" style="column-count:${n}">${body}</div>`);
  s = s.replace(/\\columnbreak\b/g, '');

  // 1. \begin{wrapfigure}...\end{wrapfigure} → <figure>
  s = s.replace(/\\begin\{wrapfigure\}[\s\S]*?\\end\{wrapfigure\}/g, match => {
    const m = match.match(/\\includegraphics(?:\[.*?\])?\{([^}]+)\}/);
    return m ? `<figure class="ex-figure"><img src="${m[1]}" alt="figura"/></figure>` : '';
  });

  // 2. \includegraphics[...]{path} standalone
  s = s.replace(/\\includegraphics(?:\[.*?\])?\{([^}]+)\}/g,
    (_, src) => `<figure class="ex-figure"><img src="${src}" alt="figura"/></figure>`);

  // 3. \begin{enumerate}...\end{enumerate} → <ol>
  //    Etichette a), b), c) di default; numeriche 1), 2) solo con label=\arabic*
  s = s.replace(/\\begin\{enumerate\}([\s\S]*?)\\end\{enumerate\}/g, (_, inner) => {
    const parts = inner.split(/\\item(?:\s*\[[^\]]*\])?/);
    const cls = /label\s*=\s*\\arabic/.test(parts[0]) ? 'ol-num' : 'ol-alpha';
    return `<ol class="${cls}">${parts.slice(1).map(i => `<li>${i.trim()}</li>`).join('')}</ol>`;
  });

  // 3.5. \begin{parts}...\end{parts} with \part → <ol>
  s = s.replace(/\\begin\{parts\}([\s\S]*?)\\end\{parts\}/g, (_, inner) => {
    const items = inner.split(/\\part\b(?:\s*\[[^\]]*\])?/).slice(1);
    return `<ol class="ol-alpha">${items.map(i => `<li>${i.trim()}</li>`).join('')}</ol>`;
  });

  // 4. \begin{itemize}...\end{itemize} → <ul>
  s = s.replace(/\\begin\{itemize\}([\s\S]*?)\\end\{itemize\}/g, (_, inner) => {
    const items = inner.split(/\\item(?:\s*\[[^\]]*\])?/).slice(1);
    return `<ul>${items.map(i => `<li>${i.trim()}</li>`).join('')}</ul>`;
  });

  // 5. Formattazione testo
  s = s.replace(/\\textbf\{([^}]*)\}/g, '<strong>$1</strong>');
  s = s.replace(/\\textit\{([^}]*)\}/g, '<em>$1</em>');
  s = s.replace(/\\emph\{([^}]*)\}/g,   '<em>$1</em>');
  s = s.replace(/\\underline\{([^}]*)\}/g, '<u>$1</u>');

  // 6. Comandi di layout → rimossi
  s = s.replace(/\\(vspace|hspace|noindent|centering|vfill|hfill|medskip|bigskip|smallskip|linewidth|textwidth|columnwidth)\b(\{[^}]*\})?/g, '');

  // 6.5. Comandi grafici residui → rimossi
  s = s.replace(/\\color\{[^}]*\}/g, '');
  s = s.replace(/\\rule\{[^}]*\}\{[^}]*\}/g, '');
  s = s.replace(/\\framebox\([^)]*\)\{[^}]*\}/g, '');
  s = s.replace(/\\framebox\([^)]*\)/g, '');
  s = s.replace(/\\hline\b/g, '').replace(/\\cline\{[^}]*\}/g, '');

  // 7. \newline / \\ non in math → <br>
  s = s.replace(/\\newline\b/g, '<br>');
  s = s.replace(/\\\\\s*\n/g, '<br>\n');

  // 7.5. Spaziature LaTeX in modalità testo (fuori dalle formule, già protette)
  s = s.replace(/\\qquad\b/g, '&emsp;&emsp;').replace(/\\quad\b/g, '&emsp;');
  s = s.replace(/(^|[^\\])\\[ ,;]/g, '$1 ');
  s = s.replace(/\\checkmark\b/g, '✓');
  s = s.replace(/\\l?dots\b/g, '…');

  // 8. Ripristina le regioni matematiche protette (intatte, per KaTeX).
  //    Escape HTML: altrimenti in $0<x<1$ il browser legge "<x" come un tag e
  //    la formula sparisce. KaTeX legge il testo già decodificato (& < >).
  const escMath = m => m.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  s = s.replace(/\x01M(\d+)\x01/g, (_, i) => escMath(mathStore[+i]));

  return s;
}

// Testo piano per le card preview (stripa tutto il LaTeX/HTML)
function latexToPreview(tex) {
  if (!tex) return '';
  return tex
    .replace(/\\begin\{[^}]+\}[\s\S]*?\\end\{[^}]+\}/g, '') // ambienti
    .replace(/\$\$[\s\S]*?\$\$/g, '')                        // display math
    .replace(/\$[^$\n]*\$/g, '')                             // inline math
    .replace(/\\\[[\s\S]*?\\\]/g, '')                        // \[...\]
    .replace(/\\\([\s\S]*?\\\)/g, '')                        // \(...\)
    .replace(/\\[a-zA-Z]+(?:\[[^\]]*\])*(?:\{[^}]*\})*/g, '') // comandi
    .replace(/[{}$\\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ── Routing ────────────────────────────────────────────────────────
// Schema:  #/                          → tutto
//          #/fisica                    → materia fisica
//          #/fisica/cinematica         → categoria Cinematica
//          #/fisica/cinematica/mru     → argomento MRU

function toSlug(str) {
  return str.toLowerCase()
    .replace(/[àá]/g, 'a').replace(/[èé]/g, 'e')
    .replace(/[ìí]/g, 'i').replace(/[òó]/g, 'o').replace(/[ùú]/g, 'u')
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '');
}

function fromSlug(slug) {
  if (!slug) return { subject: 'all', category: null, topic: null };
  const parts = slug.split('/').filter(Boolean);

  if (parts.length === 1) {
    if (parts[0] === 'fisica' || parts[0] === 'matematica')
      return { subject: parts[0], category: null, topic: null };
    return null;
  }
  if (parts.length >= 2) {
    const subj    = parts[0];
    const catSlug = parts[1];
    if (!TOPICS[subj]) return null;
    for (const cat of Object.keys(TOPICS[subj])) {
      if (toSlug(cat) === catSlug) {
        if (parts.length === 2)
          return { subject: subj, category: cat, topic: null };
        const topicSlug = parts[2];
        for (const t of TOPICS[subj][cat]) {
          if (toSlug(t) === topicSlug)
            return { subject: subj, category: cat, topic: t };
        }
      }
    }
  }
  return null;
}

function currentSlug() {
  return location.hash.replace(/^#\/?/, '');
}

function pushRoute(slug) {
  const newHash = slug ? `#/${slug}` : '#/';
  if (location.hash === newHash) return;
  location.hash = newHash;
}

function applyCurrentRoute() {
  const resolved = fromSlug(currentSlug());
  if (!resolved) return;
  state.subject  = resolved.subject;
  state.category = resolved.category;
  state.topic    = resolved.topic;
  document.querySelectorAll('.subject-btn').forEach(b =>
    b.classList.toggle('active', b.dataset.subject === state.subject)
  );
  document.querySelectorAll('#materia-pills [data-subject]').forEach(b =>
    b.classList.toggle('active', b.dataset.subject === state.subject)
  );
  buildTopicList();
  render();
}

window.addEventListener('hashchange', applyCurrentRoute);

// ── Sidebar topic list ─────────────────────────────────────────────
const collapsedCats = new Set();

function buildTopicList() {
  const list     = document.getElementById('topic-list');
  list.innerHTML = '';
  const subjects = state.subject === 'all'
    ? Object.keys(TOPICS)
    : [state.subject];

  subjects.forEach(subj => {
    const cats = TOPICS[subj];
    if (!cats) return;

    if (state.subject === 'all') {
      const label = document.createElement('div');
      label.className = 'topic-group-label';
      label.textContent = subj.charAt(0).toUpperCase() + subj.slice(1);
      list.appendChild(label);
    }

    Object.entries(cats).forEach(([cat, topicList]) => {
      const catKey   = `${subj}/${cat}`;
      const catCount = EXERCISES.filter(e => e.subject === subj && e.category === cat).length;
      const isActiveCat   = state.category === cat;
      const hasActiveTopic = state.topic && topicList.includes(state.topic);
      const collapsed = collapsedCats.has(catKey) && !hasActiveTopic;

      const block = document.createElement('div');
      block.className = 'topic-category' + (collapsed ? ' collapsed' : '');

      const header = document.createElement('div');
      header.className = 'topic-category-header' + (isActiveCat ? ' active-cat' : '');
      header.innerHTML = `
        <span class="cat-label">${cat}</span>
        <div class="cat-meta">
          <span class="topic-count">${catCount}</span>
          <svg class="cat-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="6 9 12 15 18 9"/>
          </svg>
        </div>`;

      // Chevron: toggle collapse
      header.querySelector('.cat-chevron').addEventListener('click', e => {
        e.stopPropagation();
        collapsedCats.has(catKey) ? collapsedCats.delete(catKey) : collapsedCats.add(catKey);
        block.classList.toggle('collapsed');
      });

      // Label: navigate to category
      header.addEventListener('click', () => {
        pushRoute(`${subj}/${toSlug(cat)}`);
      });

      const items = document.createElement('div');
      items.className = 'topic-items';

      topicList.forEach(topic => {
        const count = EXERCISES.filter(e => e.subject === subj && e.topic === topic).length;
        const item  = document.createElement('div');
        item.className = 'topic-item' + (state.topic === topic ? ' active' : '');
        item.innerHTML = `<span>${topic}</span><span class="topic-count">${count}</span>`;
        item.addEventListener('click', e => {
          e.stopPropagation();
          if (state.topic === topic) {
            pushRoute(`${subj}/${toSlug(cat)}`);
          } else {
            pushRoute(`${subj}/${toSlug(cat)}/${toSlug(topic)}`);
          }
        });
        items.appendChild(item);
      });

      block.appendChild(header);
      block.appendChild(items);
      list.appendChild(block);
    });
  });
  updateCollapseAllBtn();
}

// ── Comprimi / espandi tutte le categorie ──────────────────────────
function allCatKeys() {
  const subjects = state.subject === 'all' ? Object.keys(TOPICS) : [state.subject];
  const keys = [];
  subjects.forEach(subj => {
    const cats = TOPICS[subj];
    if (cats) Object.keys(cats).forEach(cat => keys.push(`${subj}/${cat}`));
  });
  return keys;
}

const COLLAPSE_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="7 4 12 9 17 4"/><polyline points="7 20 12 15 17 20"/></svg>';
const EXPAND_ICON   = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="7 9 12 4 17 9"/><polyline points="7 15 12 20 17 15"/></svg>';

function updateCollapseAllBtn() {
  const btn = document.getElementById('btn-collapse-all');
  if (!btn) return;
  const keys = allCatKeys();
  const allCollapsed = keys.length > 0 && keys.every(k => collapsedCats.has(k));
  btn.innerHTML = allCollapsed ? EXPAND_ICON : COLLAPSE_ICON;
  btn.title = allCollapsed ? 'Espandi tutte le categorie' : 'Comprimi tutte le categorie';
  btn.setAttribute('aria-label', allCollapsed ? 'Espandi tutto' : 'Comprimi tutto');
}

document.getElementById('btn-collapse-all')?.addEventListener('click', () => {
  const keys = allCatKeys();
  const allCollapsed = keys.length > 0 && keys.every(k => collapsedCats.has(k));
  if (allCollapsed) keys.forEach(k => collapsedCats.delete(k));
  else keys.forEach(k => collapsedCats.add(k));
  buildTopicList();
});

// ── Subject buttons ────────────────────────────────────────────────
document.querySelectorAll('.subject-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const s = btn.dataset.subject;
    pushRoute(s === 'all' ? '' : s);
  });
});

// ── Difficulty pills ───────────────────────────────────────────────
document.querySelectorAll('.diff-pill[data-diff]').forEach(pill => {
  pill.addEventListener('click', () => {
    state.difficulty = pill.dataset.diff;
    document.querySelectorAll('.diff-pill[data-diff]').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    render();
  });
});

// ── Materia (filtro in alto, sincronizzato con la sidebar/route) ────
document.querySelectorAll('#materia-pills [data-subject]').forEach(pill => {
  pill.addEventListener('click', () => {
    const s = pill.dataset.subject;
    pushRoute(s === 'all' ? '' : s);
  });
});

// ── Caratteristiche dell'esercizio ─────────────────────────────────
// Esercizio a risposta multipla: contiene opzioni \boxed{...}
function isMultipleChoice(ex) { return /\\boxed\{/.test(ex.text); }
function hasImageFeat(ex)     { return (ex.tags || []).includes('con immagine'); }
// "Più di una domanda": almeno due \item nel corpo (prima della soluzione)
function hasMultiQuestions(ex) {
  const body = (ex.text || '').split(/\\begin\{solution\}/)[0];
  return (body.match(/\\item\b/g) || []).length >= 2;
}

// pillole a tre stati: off → includi → escludi → off
document.querySelectorAll('.feat-pill[data-feat]').forEach(pill => {
  pill.addEventListener('click', () => {
    const k = pill.dataset.feat;
    state.feat[k] = state.feat[k] === 0 ? 1 : (state.feat[k] === 1 ? -1 : 0);
    syncFeatPills();
    render();
  });
});

function syncFeatPills() {
  document.querySelectorAll('.feat-pill[data-feat]').forEach(pill => {
    const v = state.feat[pill.dataset.feat];
    pill.classList.toggle('incl', v === 1);
    pill.classList.toggle('excl', v === -1);
  });
}

// vero se l'esercizio soddisfa un filtro a tre stati
function matchFeat(val, has) { return val === 0 || (val === 1 ? has : !has); }

// ── Search ─────────────────────────────────────────────────────────
document.getElementById('search-input').addEventListener('input', e => {
  state.search = e.target.value.toLowerCase().trim();
  render();
});

// ── Reset ──────────────────────────────────────────────────────────
document.getElementById('btn-reset-all').addEventListener('click', () => {
  state.difficulty = 'all';
  state.search     = '';
  state.feat       = { image: 0, mc: 0, multi: 0 };
  document.getElementById('search-input').value = '';
  document.querySelectorAll('.diff-pill[data-diff]').forEach(p =>
    p.classList.toggle('active', p.dataset.diff === 'all')
  );
  syncFeatPills();
  pushRoute('');
});

// ── Filter exercises ───────────────────────────────────────────────
function getFiltered() {
  return EXERCISES.filter(ex => {
    if (state.subject !== 'all' && ex.subject !== state.subject) return false;
    if (state.category && ex.category !== state.category) return false;
    if (state.topic && ex.topic !== state.topic) return false;
    if (state.difficulty !== 'all' && ex.difficulty !== +state.difficulty) return false;
    if (!matchFeat(state.feat.image, hasImageFeat(ex))) return false;
    if (!matchFeat(state.feat.mc, isMultipleChoice(ex))) return false;
    if (!matchFeat(state.feat.multi, hasMultiQuestions(ex))) return false;
    if (state.search) {
      const hay = [ex.code, ex.subtitle, ex.topic, ex.category, ex.subject, latexToPreview(ex.text)]
        .join(' ').toLowerCase();
      if (!hay.includes(state.search)) return false;
    }
    return true;
  });
}

// ── Difficulty dots HTML ───────────────────────────────────────────
function dotsHTML(difficulty) {
  return [1, 2, 3].map(i => {
    const cls = i <= difficulty ? `diff-dot on d${difficulty}` : 'diff-dot';
    return `<span class="${cls}"></span>`;
  }).join('');
}

function accentColor(ex) {
  return ex.subject === 'fisica' ? 'var(--accent-green)' : 'var(--accent-blue)';
}

// ── Render cards ───────────────────────────────────────────────────
function render() {
  const filtered  = getFiltered();
  const grid      = document.getElementById('ex-grid');
  const empty     = document.getElementById('empty-state');

  document.getElementById('ex-count').textContent = `${filtered.length} esercizi`;

  // Chips filtri attivi
  const af = document.getElementById('active-filters');
  af.innerHTML = '';
  if (state.subject !== 'all') {
    af.appendChild(makeChip(
      state.subject === 'fisica' ? 'Fisica' : 'Matematica',
      () => pushRoute('')
    ));
  }
  if (state.category) {
    af.appendChild(makeChip(state.category, () => pushRoute(state.subject)));
  }
  if (state.topic) {
    af.appendChild(makeChip(state.topic, () =>
      pushRoute(`${state.subject}/${toSlug(state.category)}`)
    ));
  }
  if (state.difficulty !== 'all') {
    const labels = { '1': 'Facile', '2': 'Media', '3': 'Difficile' };
    af.appendChild(makeChip(labels[state.difficulty], () => {
      state.difficulty = 'all';
      document.querySelectorAll('.diff-pill').forEach(p =>
        p.classList.toggle('active', p.dataset.diff === 'all')
      );
      render();
    }));
  }
  const featLabels = {
    image: { 1: 'Con immagine', '-1': 'Senza immagine' },
    mc:    { 1: 'Risposta multipla', '-1': 'Senza risposta multipla' },
    multi: { 1: 'Più domande', '-1': 'Domanda singola' },
  };
  Object.keys(featLabels).forEach(k => {
    const v = state.feat[k];
    if (v === 0) return;
    af.appendChild(makeChip(featLabels[k][v], () => {
      state.feat[k] = 0;
      syncFeatPills();
      render();
    }));
  });

  if (filtered.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  grid.innerHTML = filtered.map(ex => {
    const preview = latexToPreview(ex.text).slice(0, 160);
    const sel = state.selected.has(ex.id) ? ' selected' : '';
    return `
    <div class="ex-card${sel}" data-id="${ex.id}" style="--card-accent:${accentColor(ex)}">
      <div class="ex-card-meta">
        <div class="ex-card-tags">
          <span class="tag tag-${ex.subject}">${ex.subject === 'fisica' ? 'Fisica' : 'Matematica'}</span>
          <span class="tag tag-topic">${ex.topic}</span>
        </div>
        <div class="diff-dots" title="Difficoltà ${ex.difficulty}/3">${dotsHTML(ex.difficulty)}</div>
      </div>
      <div class="ex-card-code">${escHtml(ex.code)}${ex.edited ? ' <span class="ex-edited-chip" title="Testo modificato nell\'hub">modificato</span>' : ''}</div>
      <div class="ex-card-title">${escHtml(ex.subtitle)}</div>
      <div class="ex-card-preview">${preview}</div>
      <div class="ex-card-footer">
        <button class="btn-open">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>
          </svg>
          Apri
        </button>
      </div>
    </div>`;
  }).join('');

  grid.querySelectorAll('.ex-card').forEach(card => {
    card.addEventListener('click', (e) => {
      const id = +card.dataset.id;
      // "Apri" apre sempre l'anteprima, anche in modalità selezione
      if (state.selectMode && !e.target.closest('.btn-open')) {
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);
        card.classList.toggle('selected', state.selected.has(id));
        onSelectionChange();
      } else {
        openModal(id);
      }
    });
  });

  // Renderizza l'eventuale matematica ($…$) nei titoli delle card.
  // Se KaTeX non è ancora caricato, ci pensa renderMath() al suo onload.
  grid.querySelectorAll('.ex-card-title').forEach(el => renderMathIn(el));
}

function makeChip(label, onRemove) {
  const chip = document.createElement('button');
  chip.className = 'filter-chip';
  chip.innerHTML = `${label}<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  chip.addEventListener('click', onRemove);
  return chip;
}

// ── Modal ──────────────────────────────────────────────────────────
const overlay       = document.getElementById('modal-overlay');
let modalExId = null;   // esercizio mostrato nella finestra
const btnClose      = document.getElementById('modal-close');
const btnSolution   = document.getElementById('btn-show-solution');
const solutionBlock = document.getElementById('solution-block');
const btnExplain       = document.getElementById('btn-explain');
const explanationBlock = document.getElementById('explanation-block');

// ── Dimensione del font negli esercizi ─────────────────────────────
const FONT_MIN = 12, FONT_MAX = 24, FONT_DEFAULT = 14;
let fontSize = parseInt(localStorage.getItem('gh-font-size'), 10);
if (!Number.isFinite(fontSize)) fontSize = FONT_DEFAULT;
fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, fontSize));

function applyFontSize() {
  document.getElementById('modal-box').style.setProperty('--fz', `${fontSize}px`);
  localStorage.setItem('gh-font-size', fontSize);
  document.getElementById('font-dec').disabled = fontSize <= FONT_MIN;
  document.getElementById('font-inc').disabled = fontSize >= FONT_MAX;
}

function changeFontSize(delta) {
  fontSize = Math.min(FONT_MAX, Math.max(FONT_MIN, fontSize + delta));
  applyFontSize();
}

document.getElementById('font-dec').addEventListener('click', () => changeFontSize(-1));
document.getElementById('font-inc').addEventListener('click', () => changeFontSize(1));

function openModal(id) {
  const ex = EXERCISES.find(e => e.id === id);
  if (!ex) return;

  applyFontSize();

  document.getElementById('modal-subject').textContent = ex.subject === 'fisica' ? 'Fisica' : 'Matematica';
  document.getElementById('modal-subject').className   = `modal-subject ${ex.subject}`;
  document.getElementById('modal-topic').textContent   = ex.topic;
  document.getElementById('modal-code').textContent    = ex.code;
  document.getElementById('modal-edited').classList.toggle('hidden', !ex.edited);
  modalExId = ex.id;
  document.getElementById('modal-dots').innerHTML      = dotsHTML(ex.difficulty);
  const titleEl = document.getElementById('modal-title');
  titleEl.textContent = ex.subtitle;
  renderMathIn(titleEl);

  const textEl = document.getElementById('modal-text');
  textEl.innerHTML = latexToHtml(ex.text);
  renderMathIn(textEl);

  // Prepara soluzione (non renderizzata finché non richiesta)
  document.getElementById('solution-text').innerHTML = latexToHtml(ex.solution || '');

  solutionBlock.classList.add('hidden');
  btnSolution.classList.remove('revealed');

  const hasSolution = !!(ex.solution && ex.solution.trim());
  btnSolution.style.display = hasSolution ? '' : 'none';
  if (hasSolution) btnSolution.innerHTML = eyeIcon() + ' Mostra soluzione';

  // Spiegazione passo per passo (non renderizzata finché non richiesta)
  document.getElementById('explanation-text').innerHTML = latexToHtml(ex.explanation || '');
  explanationBlock.classList.add('hidden');
  btnExplain.classList.remove('revealed');
  const hasExplanation = !!(ex.explanation && ex.explanation.trim());
  btnExplain.style.display = hasExplanation ? '' : 'none';
  if (hasExplanation) btnExplain.innerHTML = bulbIcon() + ' Spiega';

  overlay.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
}

btnSolution.addEventListener('click', () => {
  const hidden = solutionBlock.classList.contains('hidden');
  if (hidden) {
    solutionBlock.classList.remove('hidden');
    renderMathIn(document.getElementById('solution-text'));
    btnSolution.classList.add('revealed');
    btnSolution.innerHTML = eyeOffIcon() + ' Nascondi soluzione';
  } else {
    solutionBlock.classList.add('hidden');
    btnSolution.classList.remove('revealed');
    btnSolution.innerHTML = eyeIcon() + ' Mostra soluzione';
  }
});

btnExplain.addEventListener('click', () => {
  const hidden = explanationBlock.classList.contains('hidden');
  explanationBlock.classList.toggle('hidden', !hidden);
  btnExplain.classList.toggle('revealed', hidden);
  if (hidden) renderMathIn(document.getElementById('explanation-text'));
  btnExplain.innerHTML = bulbIcon() + (hidden ? ' Nascondi spiegazione' : ' Spiega');
});

function bulbIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.3h6c0-1 .4-1.8 1-2.3A7 7 0 0 0 12 2z"/></svg>`;
}

function eyeIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>`;
}
function eyeOffIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>`;
}

// ── Modali di conferma e di avviso ─────────────────────────────────
// Sostituiscono alert() e confirm() del browser. Uno alla volta: se ne arriva un altro
// mentre il primo è aperto, aspetta. La promessa vale true (conferma) o false (annulla,
// Esc, clic fuori). I testi sono inseriti come testo semplice, mai come HTML.
const dlgEl = document.getElementById('gh-dialog');
let dlgQueue = Promise.resolve();
let dlgAnswer = null;   // risponde al modale aperto (null = nessun modale)

function askModal(opts) {
  const answer = dlgQueue.then(() => openDialog(opts));
  dlgQueue = answer.catch(() => {});
  return answer;
}
function infoModal(opts) { return askModal({ ok: 'Ho capito', cancel: '', ...opts }); }

function openDialog({ title, text = '', items = [], ok = 'Continua', cancel = 'Annulla', danger = false }) {
  return new Promise(resolve => {
    const okBtn = document.getElementById('gh-dialog-ok');
    const cancelBtn = document.getElementById('gh-dialog-cancel');
    const list = document.getElementById('gh-dialog-list');
    document.getElementById('gh-dialog-title').textContent = title;
    document.getElementById('gh-dialog-text').textContent = text;
    list.replaceChildren(...items.map(t => Object.assign(document.createElement('li'), { textContent: t })));
    list.classList.toggle('hidden', !items.length);
    okBtn.textContent = ok;
    okBtn.className = danger ? 'btn-danger' : 'btn-primary';
    cancelBtn.textContent = cancel;
    cancelBtn.classList.toggle('hidden', !cancel);
    dlgAnswer = value => {
      dlgAnswer = null;
      if (dlgEl.open) dlgEl.close();
      resolve(value);
    };
    dlgEl.showModal();
    // per le azioni che cancellano qualcosa Invio non deve bastare: il fuoco va su Annulla
    (danger && cancel ? cancelBtn : okBtn).focus();
  });
}

document.getElementById('gh-dialog-ok').addEventListener('click', () => dlgAnswer && dlgAnswer(true));
document.getElementById('gh-dialog-cancel').addEventListener('click', () => dlgAnswer && dlgAnswer(false));
dlgEl.addEventListener('cancel', e => { e.preventDefault(); if (dlgAnswer) dlgAnswer(false); });
dlgEl.addEventListener('close', () => { if (dlgAnswer) dlgAnswer(false); });
// clic fuori dal riquadro: conta solo se anche la pressione è iniziata fuori
let dlgPressOutside = false;
dlgEl.addEventListener('pointerdown', e => { dlgPressOutside = e.target === dlgEl; });
dlgEl.addEventListener('click', e => { if (e.target === dlgEl && dlgPressOutside && dlgAnswer) dlgAnswer(false); });
// Con un modale aperto Esc chiude solo il modale, non l'editor o l'esercizio che c'è sotto.
// I tasti tenuti premuti si ignorano: quello che ha aperto il modale non deve anche rispondere.
window.addEventListener('keydown', e => {
  if (!dlgAnswer || !['Escape', 'Enter', ' '].includes(e.key)) return;
  if (e.key !== 'Escape' && !e.repeat) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (!e.repeat) dlgAnswer(false);
}, true);

async function closeModal() {
  if (overlay.classList.contains('hidden')) return;
  // in modifica con cambiamenti non salvati si chiede conferma
  if (exEdit.active && !(await exEditStop())) return;
  overlay.classList.add('hidden');
  document.body.style.overflow = '';
  if (modalFs) {
    modalFs = false;
    overlay.classList.remove('modal-overlay-fs');
    document.getElementById('modal-box').classList.remove('modal-fs');
    document.getElementById('modal-fullscreen').innerHTML = expandIcon();
    document.getElementById('modal-fullscreen').title = 'Espandi';
  }
}
btnClose.addEventListener('click', closeModal);
overlay.addEventListener('click', e => { if (e.target === overlay) closeModal(); });
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || overlay.classList.contains('hidden')) return;
  e.preventDefault();   // altrimenti lo stesso Esc chiuderebbe anche il modale di conferma appena aperto
  closeModal();
});

// ── Modal fullscreen ───────────────────────────────────────────────
let modalFs = false;
const btnFullscreen = document.getElementById('modal-fullscreen');

function expandIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/></svg>`;
}
function collapseIcon() {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3m18 0h-3a2 2 0 0 1-2-2V3m0 18v-3a2 2 0 0 1 2-2h3M3 16h3a2 2 0 0 1 2 2v3"/></svg>`;
}

btnFullscreen.addEventListener('click', () => {
  modalFs = !modalFs;
  overlay.classList.toggle('modal-overlay-fs', modalFs);
  document.getElementById('modal-box').classList.toggle('modal-fs', modalFs);
  btnFullscreen.innerHTML = modalFs ? collapseIcon() : expandIcon();
  btnFullscreen.title = modalFs ? 'Riduci' : 'Espandi';
});

// ── Scroll to top ──────────────────────────────────────────────────
const btnScrollTop = document.getElementById('btn-scroll-top');
window.addEventListener('scroll', () => {
  btnScrollTop.classList.toggle('visible', window.scrollY > 300);
}, { passive: true });
btnScrollTop.addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// ── KaTeX rendering ────────────────────────────────────────────────
const KATEX_OPTIONS = {
  macros: {
    '\\cdotp': '\\cdot',
  },
  delimiters: [
    { left: '$$',   right: '$$',   display: true  },
    { left: '$',    right: '$',    display: false },
    { left: '\\[',  right: '\\]',  display: true  },
    { left: '\\(',  right: '\\)',  display: false },
    { left: '\\begin{align*}',     right: '\\end{align*}',     display: true },
    { left: '\\begin{align}',      right: '\\end{align}',      display: true },
    { left: '\\begin{equation*}',  right: '\\end{equation*}',  display: true },
    { left: '\\begin{equation}',   right: '\\end{equation}',   display: true },
    { left: '\\begin{gather*}',    right: '\\end{gather*}',    display: true },
  ],
  throwOnError: false,
  strict: false,
};

function renderMathIn(el) {
  if (typeof renderMathInElement === 'function') {
    renderMathInElement(el, KATEX_OPTIONS);
  }
}

window.renderMath = function() {
  window._appReady = true;
  // Ri-renderizza tutto il DOM visibile dopo il caricamento di KaTeX
  document.querySelectorAll('.modal-text, .solution-text, .ex-card-title, .modal-title').forEach(el => {
    renderMathInElement(el, KATEX_OPTIONS);
  });
};

// ── Crea verifica ──────────────────────────────────────────────────
const DICITURA = (tipo) =>
`Prova strutturata secondo le indicazioni presenti nel ${tipo} con applicazione delle misure compensative/dispensative in esso previste.
Previsto un numero ridotto degli esercizi proposti (non svolgere gli esercizi in grigio).
È consentito l'uso di calcolatrice e formulario.`;

// Font disponibili: pacchetto LaTeX + famiglia CSS per l'anteprima
const FONTS = {
  cm:       { label: 'Computer Modern', tex: '', css: "Georgia, 'Times New Roman', serif", sans: false },
  times:    { label: 'Times',           tex: '\\usepackage{mathptmx}\n', css: "'Times New Roman', Times, serif", sans: false },
  palatino: { label: 'Palatino',        tex: '\\usepackage{mathpazo}\n', css: "'Palatino Linotype', Palatino, Georgia, serif", sans: false },
  helvet:   { label: 'Helvetica',       tex: '\\usepackage{helvet}\n\\renewcommand{\\familydefault}{\\sfdefault}\n', css: "Helvetica, Arial, sans-serif", sans: true },
  lmsans:   { label: 'Sans (Latin Modern)', tex: '\\usepackage{lmodern}\n\\renewcommand{\\familydefault}{\\sfdefault}\n', css: "'DM Sans', Helvetica, sans-serif", sans: true },
};

const verPanel = document.getElementById('verifica-panel');

// Formattazione punti in stile italiano (virgola decimale)
function fmtPts(v) { return String(v).replace('.', ','); }

// ── Pannello ridimensionabile + layout selezionabile ───────────────
const VP_MIN = 320;
const VP_LAYOUTS = ['compact', 'left', 'right', 'full'];
// larghezza memorizzata per "bucket": compatto stretto, gli altri larghi
const VP_WIDTH_KEY = { compact: 'gh-vp-width', wide: 'gh-vp-wide-width' };
const vpWideDefault = () => Math.min(980, Math.round(window.innerWidth * 0.82));
const vpBucket = layout => (layout === 'compact' ? 'compact' : 'wide');

let vpLayout = localStorage.getItem('gh-vp-layout') || 'compact';
if (vpLayout === 'wide') vpLayout = 'left';          // compat. valore precedente
if (!VP_LAYOUTS.includes(vpLayout)) vpLayout = 'compact';

function vpStoredWidth(bucket) {
  const v = parseInt(localStorage.getItem(VP_WIDTH_KEY[bucket]), 10);
  if (Number.isFinite(v)) return v;
  return bucket === 'wide' ? vpWideDefault() : 440;
}

function applyVpLayout(layout) {
  vpLayout = layout;
  localStorage.setItem('gh-vp-layout', layout);
  const panel = document.getElementById('verifica-panel');
  if (panel) {
    VP_LAYOUTS.forEach(l => panel.classList.toggle('vp-layout-' + l, l === layout));
  }
  const btn = document.getElementById('vf-layout-btn');
  if (btn) btn.classList.toggle('active', layout !== 'compact');
  document.querySelectorAll('#vf-layout-pop [data-layout]').forEach(o =>
    o.classList.toggle('active', o.dataset.layout === layout));
  const max = Math.round(window.innerWidth * 0.92);
  document.documentElement.style.setProperty('--vp-width',
    Math.min(max, vpStoredWidth(vpBucket(layout))) + 'px');
}

applyVpLayout(vpLayout);

// Apertura del menu di scelta layout (pulsante accanto allo storico)
const vfLayoutBtn = document.getElementById('vf-layout-btn');
const vfLayoutPop = document.getElementById('vf-layout-pop');
if (vfLayoutBtn && vfLayoutPop) {
  vfLayoutBtn.addEventListener('click', e => {
    e.stopPropagation();
    document.getElementById('vf-history-pop')?.classList.add('hidden');
    vfLayoutPop.classList.toggle('hidden');
  });
  vfLayoutPop.querySelectorAll('[data-layout]').forEach(opt =>
    opt.addEventListener('click', () => {
      applyVpLayout(opt.dataset.layout);
      vfLayoutPop.classList.add('hidden');
    }));
  document.addEventListener('click', e => {
    if (!vfLayoutPop.classList.contains('hidden')
        && !vfLayoutPop.contains(e.target) && !vfLayoutBtn.contains(e.target)) {
      vfLayoutPop.classList.add('hidden');
    }
  });
}

// ── Zoom anteprima ─────────────────────────────────────────────────
const VP_ZOOM_MIN = 0.5, VP_ZOOM_MAX = 2.2;
let vpZoom = parseFloat(localStorage.getItem('gh-vp-zoom'));
if (!Number.isFinite(vpZoom)) vpZoom = 1;

function applyPreviewZoom() {
  vpZoom = Math.min(VP_ZOOM_MAX, Math.max(VP_ZOOM_MIN, Math.round(vpZoom * 100) / 100));
  const box = document.getElementById('vp-preview');
  if (box) box.style.setProperty('--vp-zoom', vpZoom);
  const val = document.getElementById('vf-zoom-reset');
  if (val) val.textContent = Math.round(vpZoom * 100) + '%';
  localStorage.setItem('gh-vp-zoom', vpZoom);
}
document.getElementById('vf-zoom-in')?.addEventListener('click', () => { vpZoom += 0.1; applyPreviewZoom(); });
document.getElementById('vf-zoom-out')?.addEventListener('click', () => { vpZoom -= 0.1; applyPreviewZoom(); });
document.getElementById('vf-zoom-reset')?.addEventListener('click', () => { vpZoom = 1; applyPreviewZoom(); });
applyPreviewZoom();

(function setupResize() {
  const handle = document.getElementById('vp-resize');
  let dragging = false;
  const onMove = e => {
    if (!dragging) return;
    const max = Math.round(window.innerWidth * 0.92);
    const w = Math.min(max, Math.max(VP_MIN, window.innerWidth - e.clientX));
    document.documentElement.style.setProperty('--vp-width', w + 'px');
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    document.body.classList.remove('vp-resizing');
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    const w = getComputedStyle(document.documentElement).getPropertyValue('--vp-width').trim();
    if (w) localStorage.setItem(VP_WIDTH_KEY[vpBucket(vpLayout)], parseInt(w, 10));
  };
  handle.addEventListener('mousedown', e => {
    e.preventDefault();
    dragging = true;
    document.body.classList.add('vp-resizing');
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
})();

function setSelectMode(on) {
  state.selectMode = on;
  document.body.classList.toggle('select-mode', on);
  document.body.classList.toggle('verifica-open', on);
  verPanel.classList.toggle('hidden', !on);
  if (!on) { state.selected.clear(); render(); }
  onSelectionChange();
}

function currentTipo() {
  const r = document.querySelector('input[name="vf-tipo"]:checked');
  return r ? r.value : 'Normodotazione';
}

// Aggiorna conteggio, stato del pulsante e anteprima live
function onSelectionChange() {
  const n = state.selected.size;
  document.getElementById('vf-count').textContent = n;
  document.getElementById('vf-generate').disabled = n === 0;
  document.getElementById('vf-overleaf').disabled = n === 0;
  document.getElementById('vf-editor').disabled = n === 0;
  renderVerificaPreview();
}

// HTML per l'anteprima: come latexToHtml, ma le tabelle di scelta multipla
// (opzioni \boxed{A}…) diventano un elenco inline, per non sproporzionare la card.
function previewHtml(tex) {
  let html = latexToHtml(tex);
  html = html.replace(/<table class="ex-table">([\s\S]*?)<\/table>/g, (full, inner) => {
    const cells = [...inner.matchAll(/<td>([\s\S]*?)<\/td>/g)].map(c => c[1].trim()).filter(Boolean);
    const boxed = cells.filter(c => /^\[[A-Za-z0-9]\]/.test(c)).length;
    if (cells.length && boxed >= Math.max(1, Math.ceil(cells.length / 2))) {
      return `<div class="vp-mc">${cells.map(c => `<span class="vp-mc-opt">${c}</span>`).join('')}</div>`;
    }
    return full; // tabella vera: lasciala com'è
  });
  return html;
}

function renderVerificaPreview() {
  const box = document.getElementById('vp-preview');
  if (!box) return;
  if (!state.selected.size) {
    box.innerHTML = '<div class="vp-empty">Clicca sugli esercizi per aggiungerli alla verifica.<br>Compariranno qui in anteprima.</div>';
    renderScoreList([]);
    return;
  }
  const title    = document.getElementById('vf-title').value.trim();
  const subtitle = document.getElementById('vf-subtitle').value.trim();
  const classe   = document.getElementById('vf-classe').value.trim();
  const tipo     = currentTipo();
  const chosen   = [...state.selected].map(id => EXERCISES.find(e => e.id === id)).filter(Boolean);

  const opt = readVerificaOptions();
  let doc = '';
  doc += `<div class="vp-doc-title">${title ? escHtml(title) : 'Verifica'}</div>`;
  if (subtitle) doc += `<div class="vp-doc-subtitle">${escHtml(subtitle)}</div>`;
  if (classe)   doc += `<div class="vp-doc-classe">Classe: ${escHtml(classe)}</div>`;
  if (tipo === 'PDP' || tipo === 'PEI') {
    doc += `<div class="vp-doc-dicitura">${escHtml(DICITURA(tipo))}</div>`;
  }
  doc += `<div class="vp-doc-fields">`
    + `<span>Nome e Cognome:</span><span class="vp-fill"></span>`
    + `<span>Classe:</span><span class="vp-fill vp-fill-sm"></span>`
    + `<span>Data:</span><span class="vp-fill vp-fill-sm"></span>`
    + `</div>`;
  const pdpei = (tipo === 'PDP' || tipo === 'PEI');
  chosen.forEach((ex, i) => {
    let tag = '';
    if (opt.showPoints && state.scores.has(ex.id)) {
      tag = `<span class="vp-ex-pts-tag">(${fmtPts(state.scores.get(ex.id))} punti)</span> `;
    }
    const whole = pdpei && state.greyEx.has(ex.id);
    const showBody = opt.solutions !== 'only';
    let bodyHtml = showBody ? previewHtml(ex.text) : '';
    if (pdpei && showBody) {
      const gset = state.greyItems.get(ex.id);
      let k = 0;
      bodyHtml = bodyHtml.replace(/<li>/g, () => {
        const idx = ++k;
        const g = gset && gset.has(idx);
        return `<li class="vp-li-target${g ? ' vp-line-grey' : ''}" data-ex="${ex.id}" data-idx="${idx}"><span class="vp-excl" title="Escludi questo elemento">✕</span>`;
      });
      const bset = state.greyBlocks.get(ex.id);
      let b = 0;
      bodyHtml = bodyHtml.replace(/(\\\[[\s\S]*?\\\])/g, (mm) => {
        const idx = ++b;
        const g = bset && bset.has(idx);
        return `<span class="vp-blk-target${g ? ' vp-line-grey' : ''}" data-ex="${ex.id}" data-bidx="${idx}"><span class="vp-excl" title="Escludi questo blocco">✕</span>${mm}</span>`;
      });
    }
    const solHtml = (opt.solutions !== 'none' && ex.solution && ex.solution.trim())
      ? `<div class="vp-ex-solution"><span class="vp-sol-label">Soluzione</span>${previewHtml(ex.solution)}</div>`
      : '';
    const exExcl = pdpei
      ? `<span class="vp-excl vp-excl-ex${whole ? ' on' : ''}" data-exclex="${ex.id}" title="Escludi l'intero esercizio">escludi</span> `
      : '';
    doc += `<div class="vp-ex${whole ? ' vp-ex-grey' : ''}${pdpei ? ' vp-ex-grayable' : ''}" data-id="${ex.id}">
      <button class="vp-ex-rm" data-rm="${ex.id}" title="Rimuovi dalla verifica">✕</button>
      <div class="vp-ex-body"><div class="vp-ex-label">${exExcl}<span class="vp-ex-num">Esercizio ${i + 1}.</span> ${tag}</div>${bodyHtml}${solHtml}</div>
    </div>`;
  });
  // Riflette i controlli avanzati nell'anteprima: corpo, spazio, margini, font, distanza item
  const m = opt.margins;
  const style = `font-size:${opt.fontSize}px; font-family:${opt.font.css};`
    + `--vp-gap:${Math.round(opt.spacing * 0.7 + 6)}px; --vp-itemgap:${Math.max(0, Math.round(opt.enumSep * 0.8))}px;`
    + `padding:${Math.round(m.top * 6)}px ${Math.round(m.right * 6)}px ${Math.round(m.bottom * 6)}px ${Math.round(m.left * 6)}px`;
  box.innerHTML = `<div class="vp-doc" style="${style}">${doc}</div>`;

  box.querySelectorAll('.vp-ex-rm').forEach(btn =>
    btn.addEventListener('click', () => {
      const id = +btn.dataset.rm;
      state.selected.delete(id);
      state.scores.delete(id);
      state.greyEx.delete(id);
      state.greyItems.delete(id);
      state.greyBlocks.delete(id);
      const card = document.querySelector(`.ex-card[data-id="${id}"]`);
      if (card) card.classList.remove('selected');
      onSelectionChange();
    }));

  // PDP/PEI: esclusione (intero esercizio, singolo item o blocco). Click sulla ✕/etichetta.
  const toggleInSet = (map, id, idx) => {
    let s = map.get(id);
    if (!s) { s = new Set(); map.set(id, s); }
    if (s.has(idx)) s.delete(idx); else s.add(idx);
  };
  box.querySelectorAll('.vp-excl-ex').forEach(b =>
    b.addEventListener('click', e => {
      e.stopPropagation();
      const id = +b.dataset.exclex;
      if (state.greyEx.has(id)) state.greyEx.delete(id); else state.greyEx.add(id);
      renderVerificaPreview();
    }));
  box.querySelectorAll('.vp-li-target > .vp-excl').forEach(x =>
    x.addEventListener('click', e => {
      e.stopPropagation();
      const li = x.parentElement;
      toggleInSet(state.greyItems, +li.dataset.ex, +li.dataset.idx);
      renderVerificaPreview();
    }));
  box.querySelectorAll('.vp-blk-target > .vp-excl').forEach(x =>
    x.addEventListener('click', e => {
      e.stopPropagation();
      const blk = x.parentElement;
      toggleInSet(state.greyBlocks, +blk.dataset.ex, +blk.dataset.bidx);
      renderVerificaPreview();
    }));

  renderMathIn(box);
  renderScoreList(chosen);
}

// Lista "Punti per esercizio" nell'accordion Valutazione
function renderScoreList(chosen) {
  const box = document.getElementById('vf-scores');
  if (!box) return;
  if (!chosen.length) {
    box.innerHTML = '<div class="vf-scores-empty">Nessun esercizio selezionato.</div>';
    return;
  }
  box.innerHTML = chosen.map((ex, i) => {
    const pv = state.scores.has(ex.id) ? state.scores.get(ex.id) : '';
    return `<div class="vf-score-row">
      <span class="vf-score-num">${i + 1}.</span>
      <span class="vf-score-sub" title="${escHtml(ex.code + ' — ' + ex.subtitle)}">${escHtml(ex.subtitle)}</span>
      <input class="vp-pts" type="number" min="0" step="0.5" data-id="${ex.id}" value="${pv}" placeholder="pt"/>
    </div>`;
  }).join('');
  box.querySelectorAll('.vp-pts').forEach(inp =>
    inp.addEventListener('input', () => {
      const id = +inp.dataset.id;
      const v = parseFloat(inp.value);
      if (Number.isFinite(v)) state.scores.set(id, v); else state.scores.delete(id);
    }));
}

// Applica la marcatura in grigio (solo PDP/PEI): intero esercizio o singoli \item
function greyTex(text, exId, tipo) {
  let body = text;
  if (tipo !== 'PDP' && tipo !== 'PEI') return body;
  if (state.greyEx.has(exId)) return `{\\color{gray}%\n${body}\n}`;
  const items = state.greyItems.get(exId);
  const blocks = state.greyBlocks.get(exId);
  if (items && items.size) {
    let k = 0;
    body = body.replace(/\\item\b(\s*\[[^\]]*\])?([\s\S]*?)(?=\\item\b|\\end\{)/g, (m, opt, content) => {
      k++;
      // avvolge tutto l'\item (anche il numero) nel colore grigio
      return items.has(k) ? `{\\color{gray}${m}}` : m;
    });
  }
  if (blocks && blocks.size) {
    let b = 0;
    body = body.replace(/(\\\[[\s\S]*?\\\]|\\begin\{(align\*?|gather\*?|equation\*?)\}[\s\S]*?\\end\{\2\})/g, (mm) => {
      b++;
      return blocks.has(b) ? `{\\color{gray}${mm}}` : mm;
    });
  }
  return body;
}

// Griglia di valutazione — LaTeX (struttura A/B/C per esercizio, punti da compilare a mano).
// La tabella non è scritta cella per cella: LaTeX la costruisce dalla variabile \punteggi,
// con un gruppo di colonne A/B/C per ogni voce. Basta modificare la lista per cambiare la griglia.
function gridTex(chosen) {
  const punteggi = chosen.map(e => {
    const p = state.scores.get(e.id);
    return Number.isFinite(p) ? fmtPts(p) : '';
  }).join('; ');
  return String.raw`% ── Punteggi degli esercizi ──────────────────────────────────────
% Una voce per esercizio, separate da punto e virgola (decimali con la virgola).
% La griglia ha tante colonne quante sono le voci: per aggiungere o togliere
% un esercizio basta aggiungere o togliere un punteggio. Una voce vuota, anche
% in fondo, crea la colonna senza stampare il punteggio: {2; ; 1,5} e {2; 3; }
% danno entrambe tre esercizi.
\def\punteggi{${punteggi}}

% ── Costruzione automatica della tabella (non serve modificarla) ──
\ExplSyntaxOn
\seq_clear_new:N \l__griglia_punti_seq
\tl_clear_new:N \l__griglia_spec_tl
\tl_clear_new:N \l__griglia_cline_tl
\tl_clear_new:N \l__griglia_corpo_tl
% ogni voce (anche vuota) è un esercizio
\seq_set_split:NnV \l__griglia_punti_seq { ; } \punteggi
\tl_set:Nx \l__griglia_spec_tl
  { |l| \prg_replicate:nn { \seq_count:N \l__griglia_punti_seq } { ccc| } c }
\tl_set:Nx \l__griglia_cline_tl
  { \exp_not:N \cline { 1 - \int_eval:n { 3 * \seq_count:N \l__griglia_punti_seq + 1 } } }
% riga "Esercizio": numeri 1, 2, 3, ...
\tl_set:Nn \l__griglia_corpo_tl { \l__griglia_cline_tl \textbf{Esercizio} }
\int_step_inline:nn { \seq_count:N \l__griglia_punti_seq }
  { \tl_put_right:Nn \l__griglia_corpo_tl { & \multicolumn{3}{c|}{\textbf{#1}} } }
\tl_put_right:Nn \l__griglia_corpo_tl { & \\ \l__griglia_cline_tl \textbf{Punti~esercizio} }
% riga "Punti esercizio": i valori di \punteggi
\seq_map_inline:Nn \l__griglia_punti_seq
  { \tl_put_right:Nn \l__griglia_corpo_tl { & \multicolumn{3}{c|}{\textbf{#1}} } }
\tl_put_right:Nn \l__griglia_corpo_tl { & \\ \l__griglia_cline_tl Indicatori~griglia }
% righe degli indicatori A/B/C, dei parziali e del totale
\seq_map_inline:Nn \l__griglia_punti_seq
  { \tl_put_right:Nn \l__griglia_corpo_tl { & \multicolumn{1}{c|}{A} & \multicolumn{1}{c|}{B} & C } }
\tl_put_right:Nn \l__griglia_corpo_tl { & \\ \hline Parziale~indicatori }
\seq_map_inline:Nn \l__griglia_punti_seq
  { \tl_put_right:Nn \l__griglia_corpo_tl { & \multicolumn{1}{c|}{} & \multicolumn{1}{c|}{} & } }
\tl_put_right:Nn \l__griglia_corpo_tl
  { & \multicolumn{1}{c|}{\textbf{TOT}} \\ \hline \textbf{Totale~esercizio} }
\seq_map_inline:Nn \l__griglia_punti_seq
  { \tl_put_right:Nn \l__griglia_corpo_tl { & \multicolumn{3}{l|}{} } }
\tl_put_right:Nn \l__griglia_corpo_tl { & \multicolumn{1}{c|}{} \\ \hline }
\cs_set_protected:Npn \__griglia_tabular:nn #1#2 { \begin{tabular}{#1} #2 \end{tabular} }
\cs_set_protected:Npn \tabellagriglia
  { \exp_args:NVV \__griglia_tabular:nn \l__griglia_spec_tl \l__griglia_corpo_tl }
\ExplSyntaxOff

\vfill
\begin{center}
\renewcommand{\arraystretch}{1.1}
% si adatta alla larghezza del foglio: riduce solo se la tabella è più larga
\resizebox{\ifdim\width>\linewidth \linewidth\else \width\fi}{!}{\tabellagriglia}
\end{center}`;
}

document.getElementById('btn-verifica').addEventListener('click', () => {
  setSelectMode(!state.selectMode);
});
document.getElementById('verifica-cancel').addEventListener('click', () => setSelectMode(false));
document.getElementById('verifica-close').addEventListener('click', () => setSelectMode(false));

// Opzioni avanzate. PDP/PEI forza Helvetica 12pt (font sans).
function readVerificaOptions() {
  const tipo = currentTipo();
  const pdpei = (tipo === 'PDP' || tipo === 'PEI');
  const fontSel = parseInt(document.getElementById('vf-fontsize').value, 10) || 11;
  const spacing = parseFloat(document.getElementById('vf-spacing').value);
  const enumSep = parseFloat(document.getElementById('vf-enumsep').value);
  const fontKey = pdpei ? 'helvet' : (document.getElementById('vf-font').value || 'cm');
  const font = FONTS[fontKey] || FONTS.cm;
  const m = id => { const v = parseFloat(document.getElementById(id).value); return Number.isFinite(v) ? v : 2.2; };
  return {
    tipo,
    font,
    sans: font.sans,
    fontSize: pdpei ? 12 : fontSel,
    spacing: Number.isFinite(spacing) ? spacing : 14,
    enumSep: Number.isFinite(enumSep) ? enumSep : 4,
    grid: document.getElementById('vf-grid').checked,
    showPoints: document.getElementById('vf-showpoints').checked,
    // 'none' = solo esercizi · 'both' = esercizi + soluzioni · 'only' = solo soluzioni
    solutions: document.getElementById('vf-solutions').dataset.state || 'none',
    margins: {
      top:    m('vf-margin-top'),
      bottom: m('vf-margin-bottom'),
      left:   m('vf-margin-left'),
      right:  m('vf-margin-right'),
    },
  };
}

// Quando PDP/PEI è attivo, corpo e font sono bloccati su Helvetica 12pt
function syncControls() {
  const pdpei = (currentTipo() !== 'Normodotazione');
  const fs = document.getElementById('vf-fontsize');
  const fn = document.getElementById('vf-font');
  fs.disabled = pdpei;
  fn.disabled = pdpei;
  fs.title = fn.title = pdpei ? 'Per PDP/PEI il testo è fissato a Helvetica 12pt' : '';
}

// aggiornamenti live dell'anteprima
['vf-title', 'vf-subtitle', 'vf-classe', 'vf-spacing',
 'vf-margin-top', 'vf-margin-bottom', 'vf-margin-left', 'vf-margin-right'].forEach(id =>
  document.getElementById(id).addEventListener('input', renderVerificaPreview));
document.getElementById('vf-fontsize').addEventListener('change', renderVerificaPreview);
document.getElementById('vf-enumsep').addEventListener('input', renderVerificaPreview);
document.getElementById('vf-font').addEventListener('change', renderVerificaPreview);
document.getElementById('vf-grid').addEventListener('change', renderVerificaPreview);
document.getElementById('vf-showpoints').addEventListener('change', renderVerificaPreview);

// ── Pulsante soluzioni a tre stati ─────────────────────────────────
const SOL_STATES = ['none', 'both', 'only'];
const SOL_ICONS = {
  none: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>',
  both: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
  only: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="5.5"/><path d="M14 11l7-7"/><path d="M16 9l3 3 3-3-3-3"/></svg>',
};
const SOL_META = {
  none: { label: 'Non mostrare soluzioni', cls: '' },
  both: { label: 'Esercizi + soluzioni', cls: 'sol-both' },
  only: { label: 'Solo soluzioni', cls: 'sol-only' },
};
function setSolutionsState(s) {
  if (!SOL_STATES.includes(s)) s = 'none';
  const btn = document.getElementById('vf-solutions');
  if (!btn) return;
  btn.dataset.state = s;
  const meta = SOL_META[s];
  btn.className = 'vf-solbtn' + (meta.cls ? ' ' + meta.cls : '');
  btn.innerHTML = `${SOL_ICONS[s]}<span>${meta.label}</span>`;
  btn.title = `Soluzioni: ${meta.label.toLowerCase()} — clic per cambiare`;
}
document.getElementById('vf-solutions').addEventListener('click', () => {
  const cur = document.getElementById('vf-solutions').dataset.state || 'none';
  setSolutionsState(SOL_STATES[(SOL_STATES.indexOf(cur) + 1) % SOL_STATES.length]);
  renderVerificaPreview();
});
setSolutionsState('none');
document.querySelectorAll('input[name="vf-tipo"]').forEach(r =>
  r.addEventListener('change', () => { syncControls(); renderVerificaPreview(); }));
syncControls();

// ── Generazione del .tex ───────────────────────────────────────────
function texEscapeText(s) {
  // Escapa solo i caratteri speciali nel testo libero (titolo/sottotitolo)
  return (s || '').replace(/([&%#_{}$])/g, '\\$1');
}

// Prepara i pezzi della verifica: classe del documento, preambolo, corpo e griglia.
// Vengono poi assemblati in un unico .tex (Overleaf) oppure in più file (download .zip).
// blank = file nuovo dell'editor: impostazioni del pannello, ma titolo generico e nessun esercizio
function buildVerificaParts(blank = false) {
  const opt      = readVerificaOptions();
  if (blank) opt.grid = false;
  const field    = id => blank ? '' : document.getElementById(id).value.trim();
  const title    = texEscapeText(field('vf-title') || 'Verifica');
  const subtitle = texEscapeText(field('vf-subtitle'));
  const classe   = texEscapeText(field('vf-classe'));
  const tipo     = opt.tipo;
  const ids      = blank ? [] : [...state.selected];
  const chosen   = ids.map(id => EXERCISES.find(e => e.id === id)).filter(Boolean);

  // Il documentclass accetta solo 10/11/12pt: per corpi maggiori si scala con extsizes
  const baseClass = [10, 11, 12].includes(opt.fontSize)
    ? `\\documentclass[${opt.fontSize}pt]{article}`
    : `\\documentclass[${opt.fontSize}pt]{extarticle}`;

  // Font della prova standard (quello scelto nel menu). Per PDP/PEI l'Helvetica
  // è attivata dall'opzione \tipoprova nel preambolo, così si può cambiare anche a mano.
  const baseFont = FONTS[document.getElementById('vf-font').value] || FONTS.cm;

  const pdpei = (tipo === 'PDP' || tipo === 'PEI');
  const body = chosen.map((ex, i) => {
    let tag = '';
    if (opt.showPoints && state.scores.has(ex.id)) {
      tag = `\\hfill{\\small(${fmtPts(state.scores.get(ex.id))} punti)}`;
    }
    // Numero e distanza sono gestiti da \esercizio (definito nel preambolo):
    // riordinando i blocchi nel .tex la numerazione si aggiorna da sola
    const label = `\\esercizio${tag ? `[${tag}]` : ''}`;
    const txt = ex.text.trim();
    const showBody = opt.solutions !== 'only';
    const sol = (opt.solutions !== 'none' && ex.solution && ex.solution.trim())
      ? `${showBody ? `\n\n\\par\\smallskip{\\color{teal}\\textbf{Soluzione.}}\\\\` : ''}\n${ex.solution.trim()}`
      : '';
    // Esercizio interamente escluso: grigio anche l'etichetta "Esercizio N."
    if (pdpei && state.greyEx.has(ex.id)) {
      return `{\\color{gray}%\n${label}\n${showBody ? txt : ''}${sol}\n}`;
    }
    return `${label}\n${showBody ? greyTex(txt, ex.id, tipo) : ''}${sol}`;
  }).join(`\n\n%---------------------------------------------%\n\n`) || (blank ? '\\esercizio\nScrivi qui il testo del primo esercizio.' : '');

  const preamble = `% ── Tipologia della prova ─────────────────────────────────────────
% Scrivi PDP o PEI per la prova personalizzata: testo in Helvetica e, sotto
% il titolo, la dicitura con le misure compensative/dispensative.
% Lascia vuoto, \\def\\tipoprova{}, per la prova standard.
\\def\\tipoprova{${pdpei ? tipo : ''}}
\\newif\\ifprovapersonalizzata
\\def\\tipoPDP{PDP}\\def\\tipoPEI{PEI}
\\ifx\\tipoprova\\tipoPDP \\provapersonalizzatatrue \\fi
\\ifx\\tipoprova\\tipoPEI \\provapersonalizzatatrue \\fi

\\usepackage[utf8]{inputenc}
\\usepackage[italian]{babel}
\\usepackage{amsmath,amssymb}
\\usepackage{graphicx}
\\usepackage{enumitem}
\\usepackage[a4paper,top=${opt.margins.top}cm,bottom=${opt.margins.bottom}cm,left=${opt.margins.left}cm,right=${opt.margins.right}cm]{geometry}
${baseFont.tex}% PDP/PEI: testo in Helvetica
\\ifprovapersonalizzata
  \\usepackage{helvet}
  \\renewcommand{\\familydefault}{\\sfdefault}
\\fi
\\usepackage{wrapfig}
\\usepackage{tabularx}
\\usepackage{multicol}
\\usepackage{xcolor}
\\usepackage{pgfplots}
\\pgfplotsset{compat=1.18}
\\usepackage{tikz}
${opt.grid ? '\\usepackage{expl3}   % costruzione automatica della griglia di valutazione\n' : ''}% Le immagini sono cercate nella cartella images/ del progetto
\\graphicspath{{images/}{excercises/}}
\\setlength{\\parindent}{0pt}
\\setlist{itemsep=${opt.enumSep}pt}
\\renewcommand{\\labelenumi}{\\theenumi) \\ }

% Distanza tra un esercizio e il successivo: basta cambiare questo valore
\\newlength{\\distesercizi}
\\setlength{\\distesercizi}{${opt.spacing}pt}

% \\esercizio stampa "Esercizio N." con numerazione automatica;
% l'argomento opzionale va a destra del titolo, es. \\esercizio[\\hfill(2 punti)]
\\newcounter{esercizio}
\\newcommand{\\esercizio}[1][]{%
  \\par\\ifnum\\value{esercizio}>0 \\vspace{\\distesercizi}\\fi
  \\refstepcounter{esercizio}%
  \\noindent\\textbf{Esercizio \\theesercizio.}#1\\par\\nobreak}
`;

  // La dicitura PDP/PEI compare solo se nel preambolo \tipoprova vale PDP o PEI
  const docBody = `\\begin{center}
{\\LARGE ${title}}${subtitle ? `\\\\[6pt]\n{\\large ${subtitle}}` : ''}${classe ? `\\\\[4pt]\n{\\normalsize Classe: ${classe}}` : ''}
\\end{center}
\\ifprovapersonalizzata
\\begin{center}\\small
Prova strutturata secondo le indicazioni presenti nel \\tipoprova{} con applicazione delle misure compensative/dispensative in esso previste.
\\end{center}

\\small Previsto un numero ridotto degli esercizi proposti (non svolgere gli esercizi in grigio).\\\\
\\small È consentito l'uso di calcolatrice e formulario.
\\normalsize
\\medskip
\\else
\\medskip
\\fi
\\bigskip

\\noindent
Nome e Cognome:~\\hrulefill\\hrulefill\\quad Classe:~\\hrulefill\\quad Data:~\\hrulefill
\\vspace{5mm}

${body}
`;

  return { docClass: baseClass, preamble, docBody, grid: opt.grid ? gridTex(chosen) : '' };
}

// File unico, usato per "Apri in Overleaf" (che accetta un solo documento)
function buildVerificaTex() {
  const p = buildVerificaParts();
  return `${p.docClass}
${p.preamble}
\\begin{document}

${p.docBody}${p.grid ? '\n\n' + p.grid + '\n' : ''}
\\end{document}
`;
}

// Più file: il principale include preambolo.tex e (se richiesta) griglia.tex con \input.
// Il \documentclass resta nel file principale, così editor e Overleaf lo riconoscono come radice.
function buildVerificaFiles(mainName = 'main.tex', blank = false) {
  const p = buildVerificaParts(blank);
  const files = [{
    name: mainName,
    content: `${p.docClass}
\\input{preambolo}   % pacchetti, margini, font e comando \\esercizio (preambolo.tex)

\\begin{document}

${p.docBody}${p.grid ? '\n\n\\input{griglia}   % griglia di valutazione (griglia.tex)\n' : ''}
\\end{document}
`,
  }, {
    name: 'preambolo.tex',
    content: `% Preambolo della verifica: incluso da ${mainName} con \\input{preambolo}
${p.preamble}`,
  }];
  if (p.grid) files.push({
    name: 'griglia.tex',
    content: `% Griglia di valutazione: inclusa da ${mainName} con \\input{griglia}
${p.grid}
`,
  });
  return files;
}

// ── Archivio .zip minimo (file non compressi), senza librerie esterne ──
const CRC32_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC32_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function makeZip(files) {
  const enc = new TextEncoder();
  const d = new Date();
  const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  const locals = [], centrals = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.name);
    // testo (.tex) oppure dati binari già pronti (immagini)
    const data = f.content instanceof Uint8Array ? f.content : enc.encode(f.content);
    const crc = crc32(data);
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true);   // intestazione locale
    loc.setUint16(4, 20, true);           // versione necessaria
    loc.setUint16(6, 0x0800, true);       // nomi in UTF-8
    loc.setUint16(8, 0, true);            // nessuna compressione
    loc.setUint16(10, dosTime, true);
    loc.setUint16(12, dosDate, true);
    loc.setUint32(14, crc, true);
    loc.setUint32(18, data.length, true);
    loc.setUint32(22, data.length, true);
    loc.setUint16(26, name.length, true);
    loc.setUint16(28, 0, true);
    locals.push(new Uint8Array(loc.buffer), name, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);   // voce della directory centrale
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true);
    cen.setUint16(12, dosTime, true);
    cen.setUint16(14, dosDate, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, name.length, true);
    cen.setUint32(42, offset, true);      // posizione dell'intestazione locale
    centrals.push(new Uint8Array(cen.buffer), name);
    offset += 30 + name.length + data.length;
  }
  const cdSize = centrals.reduce((s, a) => s + a.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);     // fine della directory centrale
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...locals, ...centrals, new Uint8Array(end.buffer)], { type: 'application/zip' });
}

// Compilazione reale online: invia il .tex a Overleaf (pdflatex con tutti i pacchetti)
// ── Storico verifiche (localStorage) ───────────────────────────────
const VF_HISTORY_KEY = 'gh-verifica-history';

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(VF_HISTORY_KEY)) || []; }
  catch (e) { return []; }
}
function saveHistory(arr) {
  localStorage.setItem(VF_HISTORY_KEY, JSON.stringify(arr.slice(0, 40)));
}

function snapshotVerifica() {
  const val = id => document.getElementById(id).value;
  return {
    ts: Date.now(),
    title:    val('vf-title'),
    subtitle: val('vf-subtitle'),
    classe:   val('vf-classe'),
    tipo:     currentTipo(),
    font:     val('vf-font'),
    fontSize: val('vf-fontsize'),
    spacing:  val('vf-spacing'),
    enumSep:  val('vf-enumsep'),
    margins: {
      top: val('vf-margin-top'), bottom: val('vf-margin-bottom'),
      left: val('vf-margin-left'), right: val('vf-margin-right'),
    },
    grid:       document.getElementById('vf-grid').checked,
    showPoints: document.getElementById('vf-showpoints').checked,
    solutions:  document.getElementById('vf-solutions').dataset.state || 'none',
    selected:   [...state.selected],
    scores:     [...state.scores.entries()],
    greyEx:     [...state.greyEx],
    greyItems:  [...state.greyItems.entries()].map(([k, v]) => [k, [...v]]),
    greyBlocks: [...state.greyBlocks.entries()].map(([k, v]) => [k, [...v]]),
  };
}

function saveCurrentToHistory() {
  if (!state.selected.size) return;
  const arr = loadHistory();
  arr.unshift(snapshotVerifica());
  saveHistory(arr);
  renderHistory();
}

function applySnapshot(s) {
  const set = (id, v) => { document.getElementById(id).value = v; };
  set('vf-title', s.title || '');
  set('vf-subtitle', s.subtitle || '');
  set('vf-classe', s.classe || '');
  document.querySelectorAll('input[name="vf-tipo"]').forEach(r => { r.checked = (r.value === s.tipo); });
  if (s.font) set('vf-font', s.font);
  if (s.fontSize) set('vf-fontsize', s.fontSize);
  if (s.spacing != null) set('vf-spacing', s.spacing);
  if (s.enumSep != null) set('vf-enumsep', s.enumSep);
  if (s.margins) {
    set('vf-margin-top', s.margins.top); set('vf-margin-bottom', s.margins.bottom);
    set('vf-margin-left', s.margins.left); set('vf-margin-right', s.margins.right);
  }
  document.getElementById('vf-grid').checked = !!s.grid;
  document.getElementById('vf-showpoints').checked = !!s.showPoints;
  // compatibilità: vecchi snapshot salvavano un booleano
  setSolutionsState(s.solutions === true ? 'both' : (s.solutions || 'none'));
  state.selected = new Set(s.selected || []);
  state.scores = new Map(s.scores || []);
  state.greyEx = new Set(s.greyEx || []);
  state.greyItems = new Map((s.greyItems || []).map(([k, v]) => [k, new Set(v)]));
  state.greyBlocks = new Map((s.greyBlocks || []).map(([k, v]) => [k, new Set(v)]));
  syncControls();
  render();              // riallinea le card selezionate nella griglia
  onSelectionChange();   // ricostruisce anteprima + lista punti
}

function renderHistory() {
  const box = document.getElementById('vf-history');
  if (!box) return;
  const arr = loadHistory();
  if (!arr.length) { box.innerHTML = '<div class="vf-history-empty">Nessuna verifica salvata.</div>'; return; }
  box.innerHTML = arr.map((s, i) => {
    const d = new Date(s.ts);
    const when = d.toLocaleDateString('it-IT') + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    const meta = `${(s.selected || []).length} esercizi${s.classe ? ' · ' + escHtml(s.classe) : ''} · ${when}`;
    return `<div class="vf-hist-item" data-i="${i}">
      <div class="vf-hist-main" data-load="${i}">
        <div class="vf-hist-title">${escHtml(s.title || 'Senza titolo')}</div>
        <div class="vf-hist-meta">${meta}</div>
      </div>
      <button class="vf-hist-load" data-load="${i}">Carica</button>
      <button class="vf-hist-del" data-del="${i}" title="Elimina">✕</button>
    </div>`;
  }).join('');
  box.querySelectorAll('[data-load]').forEach(el =>
    el.addEventListener('click', e => {
      e.stopPropagation();
      const s = loadHistory()[+el.dataset.load];
      if (s) { applySnapshot(s); document.getElementById('vf-history-pop').classList.add('hidden'); }
    }));
  box.querySelectorAll('[data-del]').forEach(el =>
    el.addEventListener('click', e => {
      e.stopPropagation();   // non chiudere il popover dopo l'eliminazione
      const arr2 = loadHistory();
      arr2.splice(+el.dataset.del, 1);
      saveHistory(arr2);
      renderHistory();
    }));
}

renderHistory();

// Apertura/chiusura del popover storico (pulsante orologio nell'header)
const vfHistBtn = document.getElementById('vf-history-btn');
const vfHistPop = document.getElementById('vf-history-pop');
vfHistBtn.addEventListener('click', e => {
  e.stopPropagation();
  const opening = vfHistPop.classList.contains('hidden');
  document.getElementById('vf-layout-pop')?.classList.add('hidden');
  vfHistPop.classList.toggle('hidden');
  if (opening) renderHistory();
});
document.addEventListener('click', e => {
  if (!vfHistPop.classList.contains('hidden')
      && !vfHistPop.contains(e.target) && !vfHistBtn.contains(e.target)) {
    vfHistPop.classList.add('hidden');
  }
});

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Invia campi a un servizio esterno con un form POST (nuova scheda o iframe di destinazione)
function postForm(action, target, fields, multipart = false) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = action;
  form.target = target;
  if (multipart) form.enctype = 'multipart/form-data';
  for (const [name, value] of fields) {
    const t = document.createElement('textarea');
    t.name = name; t.value = value; t.style.display = 'none';
    form.appendChild(t);
  }
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

// Overleaf usa il nome del file anche come nome del progetto: resta il titolo della verifica
function openInOverleaf(tex, title) {
  postForm('https://www.overleaf.com/docs', '_blank', [
    ['snip', tex],
    ['snip_name', (title || document.getElementById('vf-title').value.trim() || 'Verifica') + '.tex'],
    ['engine', 'pdflatex'],
  ]);
}

// ── Immagini delle verifiche ───────────────────────────────────────
// Le figure degli esercizi stanno nella cartella images/ del sito. Nello .zip vengono
// copiate così come sono; per la compilazione online (TeXLive.net accetta solo file di
// testo) ognuna viene convertita in un PDF fatto di soli caratteri ASCII.
const TEX_IMG_RE = /(\\includegraphics\s*(?:\[[^\]]*\])?\s*\{)([^}]+)(\})/g;
const IMG_DIRS = ['', 'images/', 'excercises/'];            // come \graphicspath nel preambolo
const IMG_EXTS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];
const imgCache = new Map();                                   // riferimento → Promise<immagine | null>

// Figure usate nei file, escluse quelle nelle righe commentate con % (ma non \%)
function texImageRefs(files) {
  const refs = new Set();
  for (const f of files) {
    const text = f.content.split('\n').map(l => l.replace(/(^|[^\\])%.*$/, '$1')).join('\n');
    for (const m of text.matchAll(TEX_IMG_RE)) refs.add(m[2].trim());
  }
  return [...refs];
}

// Cerca il file come farebbe LaTeX: nelle cartelle di \graphicspath, con o senza estensione
function fetchImage(ref) {
  if (!imgCache.has(ref)) {
    imgCache.set(ref, (async () => {
      const exts = /\.[a-z0-9]{2,4}$/i.test(ref) ? [''] : IMG_EXTS;
      for (const dir of IMG_DIRS) for (const ext of exts) {
        const path = dir + ref + ext;
        try {
          const res = await fetch(encodeURI(path));
          if (!res.ok) continue;
          const bytes = new Uint8Array(await res.arrayBuffer());
          return { ref, path, bytes, type: res.headers.get('content-type') || '' };
        } catch (e) { /* aperto come file o rete assente: si prova il prossimo */ }
      }
      return null;
    })());
  }
  return imgCache.get(ref);
}

// File del progetto + immagini usate (alla loro posizione, es. images/tubo_U.jpg).
// resolve: come trovare un'immagine (l'editor cerca prima tra quelle importate);
// extra: immagini importate da includere comunque, anche se non ancora usate nel codice.
async function filesWithImages(files, resolve = fetchImage, extra = []) {
  const refs = texImageRefs(files);
  const found = await Promise.all(refs.map(resolve));
  const missing = refs.filter((r, i) => !found[i]);
  const seen = new Set();
  // un'immagine importata citata con un'altra cartella va solo lì, non anche in images/
  const moved = new Set(found.filter(im => im && im.out && im.out !== im.path).map(im => im.path));
  const images = [...extra.filter(im => !moved.has(im.path)), ...found].map(im => im && { name: im.out || im.path, content: im.bytes })
    .filter(im => im && !seen.has(im.name) && seen.add(im.name));
  return { files: [...files, ...images], images: images.length, missing };
}

async function downloadZipWithImages(files, zipName, resolve = fetchImage, extra = []) {
  const r = await filesWithImages(files, resolve, extra);
  downloadBlob(makeZip(r.files), zipName);
  return r;
}

// Base64 (per salvare le immagini importate nel database) e lettura degli archivi .zip
function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// Legge uno .zip (file non compressi o compressi con deflate, come quelli di Overleaf)
async function readZip(buffer) {
  const b = new Uint8Array(buffer), dv = new DataView(buffer);
  let e = b.length - 22;
  while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('archivio .zip non valido');
  const count = dv.getUint16(e + 10, true);
  let p = dv.getUint32(e + 16, true);
  const dec = new TextDecoder();
  const out = [];
  for (let k = 0; k < count && dv.getUint32(p, true) === 0x02014b50; k++) {
    const method = dv.getUint16(p + 10, true);
    const size = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name.endsWith('/')) continue;   // cartella
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = b.subarray(start, start + size);
    let bytes;
    if (method === 0) bytes = raw.slice();
    else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(stream).arrayBuffer());
    } else continue;
    out.push({ name, bytes });
  }
  return out;
}

// ASCII85: 4 byte → 5 caratteri stampabili (il PDF lo decodifica con /ASCII85Decode)
function ascii85(bytes) {
  const out = [];
  const enc = (v, len) => {
    const c = new Array(5);
    for (let k = 4; k >= 0; k--) { c[k] = String.fromCharCode(33 + (v % 85)); v = Math.floor(v / 85); }
    return c.slice(0, len).join('');
  };
  let i = 0;
  for (; i + 4 <= bytes.length; i += 4) {
    const v = ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0;
    out.push(v === 0 ? 'z' : enc(v, 5));
  }
  const rem = bytes.length - i;
  if (rem) {
    let v = 0;
    for (let k = 0; k < 4; k++) v = v * 256 + (k < rem ? bytes[i + k] : 0);
    out.push(enc(v, rem + 1));
  }
  return out.join('').replace(/(.{76})/g, '$1\n') + '~>';
}

async function deflateBytes(bytes) {
  if (typeof CompressionStream === 'undefined') return null;
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
async function pdfStream(bytes) {
  const z = await deflateBytes(bytes);
  return z ? { data: ascii85(z), filter: '[/ASCII85Decode/FlateDecode]' } : { data: ascii85(bytes), filter: '/ASCII85Decode' };
}

// PDF di una pagina grande quanto l'immagine (1 pixel = 1 pt, come fa pdfLaTeX senza risoluzione)
// (pw × ph: dimensioni della pagina, se l'immagine è stata ridotta)
function asciiImagePdf(w, h, img, smask, pw = w, ph = h) {
  const content = `q ${pw} 0 0 ${ph} 0 0 cm /Im1 Do Q`;
  const objs = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${pw} ${ph}]/Resources<</XObject<</Im1 4 0 R>>>>/Contents 5 0 R>>`,
    `<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/${img.colorSpace}/BitsPerComponent 8${img.decode || ''}`
      + `/Filter${img.filter}${smask ? '/SMask 6 0 R' : ''}/Length ${img.data.length}>>\nstream\n${img.data}\nendstream`,
    `<</Length ${content.length}>>\nstream\n${content}\nendstream`,
  ];
  if (smask) objs.push(`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceGray/BitsPerComponent 8`
    + `/Filter${smask.filter}/Length ${smask.data.length}>>\nstream\n${smask.data}\nendstream`);
  let out = '%PDF-1.4\n';
  const offsets = objs.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`
    + offsets.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return out;
}

// Dimensioni e numero di canali di un JPEG (dal segmento SOF)
function jpegInfo(b) {
  if (b[0] !== 0xFF || b[1] !== 0xD8) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xFF) { i++; continue; }
    const m = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8], comps: b[i + 9] };
    }
    i += 2 + len;
  }
  return null;
}

const imgPdfCache = new Map();   // percorso + livello → Promise<PDF ASCII | null>

// Livelli di riduzione delle figure per la compilazione online: TeXLive.net rifiuta
// gli invii da circa 1 MB in su («Form data too large», che appare come pagina bianca).
const LX_FIG_LEVELS = [
  { side: 2400 }, { side: 1600 }, { side: 1600, jpeg: 0.9 }, { side: 1280, jpeg: 0.85 },
  { side: 1000, jpeg: 0.8 }, { side: 800, jpeg: 0.75 }, { side: 600, jpeg: 0.7 },
];
const LX_POST_BUDGET = 900 * 1024;   // margine sotto il limite del servizio

async function canvasJpeg(cv, quality) {
  const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', quality));
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

function imageToAsciiPdf(im, level = LX_FIG_LEVELS[0]) {
  // le immagini importate possono cambiare: la cache vale solo per quelle del sito
  const key = im.local ? null : `${im.path}|${level.side}|${level.jpeg || ''}`;
  if (!key || !imgPdfCache.has(key)) {
    const job = (async () => {
      // JPEG non troppo grande: i dati originali restano compressi (DCTDecode), solo ricodificati in ASCII85
      const jpg = jpegInfo(im.bytes);
      if (jpg && (jpg.comps === 4 || Math.max(jpg.w, jpg.h) <= level.side)) {
        const cs = jpg.comps === 1 ? 'DeviceGray' : jpg.comps === 4 ? 'DeviceCMYK' : 'DeviceRGB';
        return asciiImagePdf(jpg.w, jpg.h, {
          colorSpace: cs, filter: '[/ASCII85Decode/DCTDecode]', data: ascii85(im.bytes),
          decode: jpg.comps === 4 ? '/Decode[1 0 1 0 1 0 1 0]' : '',
        });
      }
      // PNG, GIF, WebP (e JPEG grandi): decodificati dal browser in pixel RGB (+ trasparenza)
      const bmp = await createImageBitmap(new Blob([im.bytes], { type: im.type || 'image/png' }));
      const W = bmp.width, H = bmp.height;
      const scale = Math.min(1, level.side / Math.max(W, H));
      const w = Math.max(1, Math.round(W * scale)), h = Math.max(1, Math.round(H * scale));
      const cv = document.createElement('canvas');
      cv.width = w; cv.height = h;
      const ctx = cv.getContext('2d');
      ctx.drawImage(bmp, 0, 0, w, h);
      const px = ctx.getImageData(0, 0, w, h).data;
      const rgb = new Uint8Array(w * h * 3), alpha = new Uint8Array(w * h);
      let hasAlpha = false;
      for (let p = 0, q = 0, a = 0; p < px.length; p += 4, q += 3, a++) {
        rgb[q] = px[p]; rgb[q + 1] = px[p + 1]; rgb[q + 2] = px[p + 2];
        alpha[a] = px[p + 3];
        if (px[p + 3] !== 255) hasAlpha = true;
      }
      // la pagina resta grande quanto l'originale: la figura occupa lo stesso spazio nel documento
      let img = { colorSpace: 'DeviceRGB', ...(await pdfStream(rgb)) };
      if ((level.jpeg && !hasAlpha) || jpg) {
        const bytes = await canvasJpeg(cv, level.jpeg || 0.9);
        const data = bytes && ascii85(bytes);
        if (data && (jpg || data.length < img.data.length)) img = { colorSpace: 'DeviceRGB', filter: '[/ASCII85Decode/DCTDecode]', data };
      }
      return asciiImagePdf(w, h, img, hasAlpha ? await pdfStream(alpha) : null, W, H);
    })().catch(() => null);
    if (!key) return job;
    imgPdfCache.set(key, job);
  }
  return imgPdfCache.get(key);
}

const byteSize = s => new Blob([s]).size;

// Copia dei file per la compilazione online: ogni figura diventa un PDF ASCII con nome
// semplice (il servizio non accetta sottocartelle); quelle non trovate diventano un riquadro.
// Se il totale supera il limite del servizio, le figure vengono ridotte un livello alla volta.
async function filesForOnlineCompile(files, resolve = fetchImage) {
  const refs = texImageRefs(files);
  const found = await Promise.all(refs.map(resolve));
  const textSize = files.reduce((s, f) => s + byteSize(f.content) + f.name.length, 0);
  let pdfs = [], reduced = false, size = 0;
  for (let l = 0; l < LX_FIG_LEVELS.length; l++) {
    pdfs = await Promise.all(found.map(f => f ? imageToAsciiPdf(f, LX_FIG_LEVELS[l]) : null));
    size = textSize + pdfs.reduce((s, p) => s + (p ? p.length + 20 : 0), 0);
    reduced = l > 0;
    if (size <= LX_POST_BUDGET || !found.some(Boolean)) break;
  }
  const map = new Map(), extra = [], missing = [];
  for (let i = 0; i < refs.length; i++) {
    if (pdfs[i]) {
      const name = `figura${map.size + 1}.pdf`;
      map.set(refs[i], name);
      extra.push({ name, content: pdfs[i] });
    } else missing.push(refs[i]);
  }
  const rewrite = text => text.replace(TEX_IMG_RE, (all, head, ref, tail) => {
    const name = map.get(ref.trim());
    return name ? head + name + tail
      : '\fbox{\parbox{3.5cm}{\centering\footnotesize figura non trovata}}';
  });
  return {
    files: [...files.map(f => ({ name: f.name, content: rewrite(f.content) })), ...extra],
    images: extra.length, missing, reduced, size, tooLarge: size > LX_POST_BUDGET,
  };
}

function overleafImagesNote(tex) {
  return /\\includegraphics/.test(tex)
    ? 'Overleaf riceve un solo file, senza le figure: per averle scarica lo .zip e caricalo su Overleaf (Nuovo progetto → Carica progetto).'
    : '';
}

document.getElementById('vf-overleaf').addEventListener('click', async () => {
  if (!state.selected.size) return;
  const tex = buildVerificaTex();
  const note = overleafImagesNote(tex);
  if (note && !(await askModal({ title: 'Aprire in Overleaf senza figure?', text: note, ok: 'Apri senza figure' }))) return;
  openInOverleaf(tex);
  try { saveCurrentToHistory(); } catch (err) { console.error('Storico non salvato:', err); }
});

document.getElementById('vf-generate').addEventListener('click', async () => {
  if (!state.selected.size) return;
  const btn = document.getElementById('vf-generate');
  btn.disabled = true;
  let missing = [];
  try {
    const r = await downloadZipWithImages(buildVerificaFiles(), safeFileName(document.getElementById('vf-title').value.trim()) + '.zip');
    missing = r.missing;
  } finally { btn.disabled = !state.selected.size; }
  try { saveCurrentToHistory(); } catch (err) { console.error('Storico non salvato:', err); }
  if (missing.length) {
    infoModal({
      title: missing.length === 1 ? 'Nello .zip manca una figura' : `Nello .zip mancano ${missing.length} figure`,
      text: 'Lo .zip è stato scaricato, ma nel sito non ci sono file con questi nomi:',
      items: missing,
    });
  }
});

// ── Editor LaTeX integrato ─────────────────────────────────────────
// Barra laterale con le verifiche salvate nel database Firebase (divise per argomento),
// codice al centro (CodeMirror, caricato solo alla prima apertura) e PDF a destra,
// compilato su TeXLive.net (pdfLaTeX, TeX Live completa, progetti con più file).
const CM_BASE = 'https://cdnjs.cloudflare.com/ajax/libs/codemirror/5.65.16/';
const LX_COMPILER = 'https://texlive.net/cgi-bin/latexcgi';
const FB_SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';
const FB_COLLECTION = 'verifiche';
const LX_LEGACY_KEY = 'gh-lx-verifiche'; // vecchio archivio nel browser: solo per l'importazione
const LX_NAV_KEY = 'gh-lx-nav';          // barra laterale aperta/chiusa
const LX_OTHER = 'Senza categoria';      // gruppo dei file salvati senza categoria
const LX_FOLDERS_KIND = 'categorie';     // documento con l'ordine delle categorie (anche vuote)
const lxEl = document.getElementById('lx-editor');
const lx = {
  files: [],          // [{ name, content }]: il primo è il file principale (main.tex)
  docs: [],           // un CodeMirror.Doc per file (conserva l'annulla/ripeti di ciascuno)
  edited: [],         // file modificati rispetto a quanto generato o caricato
  active: 0,
  cm: null,
  textarea: null,     // ripiego se CodeMirror non è disponibile (es. offline)
  cmLoading: null,
  compiling: false,
  currentId: null,    // id della verifica salvata aperta (null = non ancora salvata)
  meta: null,         // titolo, sottotitolo, classe, tipologia, argomento, n. esercizi
  dirty: false,       // modifiche non ancora salvate nel database
  savingId: null,     // verifica di cui è in corso il salvataggio
  version: 0,         // cresce a ogni modifica: dice se ci sono modifiche arrivate durante un salvataggio
  saveTimer: null,
  remote: [],         // verifiche lette dal database (aggiornate in tempo reale)
  duplicating: new Set(),   // verifiche di cui è in corso la duplicazione
  assets: [],         // immagini importate nella verifica: { name: 'images/x.png', bytes, type, dirty, saved }
  removedAssets: new Set(),  // immagini importate tolte, da eliminare anche dal database
  navFilter: '',
  collapsed: new Set(),   // categorie chiuse nella barra laterale
  folderList: [],         // ordine delle categorie salvato nel database
  dragging: null,         // trascinamento in corso: { type: 'doc', id } o { type: 'folder', key }
};

function lxIsOpen() { return !lxEl.classList.contains('hidden'); }
function lxHasDoc() { return lx.files.length > 0; }
function lxAnyEdited() { return lx.edited.some(Boolean); }
function lxMobile() { return window.matchMedia('(max-width: 860px)').matches; }
function hhmm(ts = Date.now()) { return new Date(ts).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); }

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = reject;
    document.head.appendChild(s);
  });
}
function lxLoadCodeMirror() {
  if (window.CodeMirror) return Promise.resolve(true);
  if (!lx.cmLoading) {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = CM_BASE + 'codemirror.min.css';
    document.head.appendChild(css);
    lx.cmLoading = loadScriptOnce(CM_BASE + 'codemirror.min.js')
      .then(() => Promise.all([
        'mode/stex/stex.min.js',
        'addon/edit/matchbrackets.min.js',
        'addon/edit/closebrackets.min.js',
        'addon/selection/active-line.min.js',
      ].map(p => loadScriptOnce(CM_BASE + p))))
      .then(() => true, () => false);
  }
  return lx.cmLoading;
}

function lxStatus(msg, kind = '') {
  const el = document.getElementById('lx-status-msg');
  el.textContent = msg;
  el.className = 'lx-status-msg' + (kind ? ' ' + kind : '');
}
function lxUpdatePos() {
  const pos = document.getElementById('lx-status-pos');
  if (lx.activeImage) return;   // con un'immagine aperta la barra mostra le sue dimensioni
  if (lx.cm && lxHasDoc()) {
    const c = lx.cm.getCursor();
    pos.textContent = `Riga ${c.line + 1}, colonna ${c.ch + 1}`;
  } else pos.textContent = '';
}

// ── Database: Firebase (login Google + Firestore) ──────────────────
// L'SDK si carica solo alla prima apertura dell'editor. Ogni verifica è un documento
// della raccolta "verifiche" con il campo owner = uid dell'account: le regole di
// sicurezza (firestore.rules) consentono l'accesso solo al proprietario.
// Stati: off → loading → signedout | ready | denied | error, oppure unconfigured / file.
const fb = { state: 'off', mods: null, app: null, auth: null, db: null, user: null, unsub: null, error: '' };

function fbConfigured() {
  const c = window.GH_FIREBASE_CONFIG || {};
  return !!(c.apiKey && c.projectId && c.appId);
}

async function fbInit() {
  if (fb.state !== 'off') return;
  if (!fbConfigured()) { fb.state = 'unconfigured'; lxRefreshView(); return; }
  // il login con Google non funziona aprendo index.html come file dal computer
  if (location.protocol === 'file:') { fb.state = 'file'; lxRefreshView(); return; }
  fb.state = 'loading';
  lxRefreshView();
  try {
    const [appMod, authMod, fsMod] = await Promise.all([
      import(FB_SDK + 'firebase-app.js'),
      import(FB_SDK + 'firebase-auth.js'),
      import(FB_SDK + 'firebase-firestore.js'),
    ]);
    fb.mods = { ...appMod, ...authMod, ...fsMod };
    fb.app = appMod.initializeApp(window.GH_FIREBASE_CONFIG);
    fb.auth = authMod.getAuth(fb.app);
    fb.db = fsMod.getFirestore(fb.app);
    // per le prove in locale con Firebase Emulator Suite: window.GH_FIREBASE_EMULATORS = true
    if (window.GH_FIREBASE_EMULATORS) {
      authMod.connectAuthEmulator(fb.auth, 'http://127.0.0.1:9099', { disableWarnings: true });
      fsMod.connectFirestoreEmulator(fb.db, '127.0.0.1', 8080);
    }
    authMod.onAuthStateChanged(fb.auth, fbOnUser);
  } catch (e) {
    fb.state = 'error';
    fb.error = e && e.message ? e.message : String(e);
    lxRefreshView();
  }
}

// Al login (o logout) si collega in tempo reale alle verifiche dell'account
function fbOnUser(user) {
  fb.user = user;
  if (fb.unsub) { fb.unsub(); fb.unsub = null; }
  if (fb.unsubEx) { fb.unsubEx(); fb.unsubEx = null; }
  lx.remote = [];
  lx.folderList = [];
  if (!user) { fb.state = 'signedout'; exApplyOverrides([]); lxRefreshView(); return; }
  fb.state = 'loading';
  lxRefreshView();
  const { collection, query, where, onSnapshot } = fb.mods;
  // modifiche agli esercizi fatte nell'hub (con regole vecchie la raccolta non è leggibile: si ignora)
  fb.unsubEx = onSnapshot(query(collection(fb.db, FB_EX_COLLECTION), where('owner', '==', user.uid)),
    snap => exApplyOverrides(snap.docs.map(d => d.data())),
    () => { /* regole non aggiornate: esercizi originali */ });
  const q = query(collection(fb.db, FB_COLLECTION), where('owner', '==', user.uid));
  fb.unsub = onSnapshot(q, snap => {
    const all = snap.docs.map(d => ({ ...d.data(), id: d.id }));
    const folders = all.find(d => d.kind === LX_FOLDERS_KIND);
    lx.folderList = folders && Array.isArray(folders.list) ? folders.list.filter(k => typeof k === 'string') : [];
    lx.remote = all.filter(d => d.kind !== LX_FOLDERS_KIND);
    fb.state = 'ready';
    lxRefreshView();
  }, err => {
    fb.state = err && err.code === 'permission-denied' ? 'denied' : 'error';
    fb.error = err && err.message ? err.message : String(err);
    lxRefreshView();
  });
}

async function fbSignIn() {
  if (!fb.mods) return;
  const { GoogleAuthProvider, signInWithPopup, signInWithRedirect } = fb.mods;
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(fb.auth, provider);
  } catch (e) {
    const code = e && e.code;
    if (code === 'auth/popup-blocked') { await signInWithRedirect(fb.auth, provider); return; }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
    if (code === 'auth/unauthorized-domain') {
      lxStatus(`Accesso non consentito da ${location.hostname}: aggiungi questo dominio in Firebase → Authentication → Impostazioni → Domini autorizzati.`, 'warn');
      return;
    }
    lxStatus('Accesso non riuscito: ' + (e && e.message ? e.message : e), 'warn');
  }
}

async function fbSignOut() {
  if (lx.currentId && lx.dirty) await lxSave(true);
  if (fb.mods) await fb.mods.signOut(fb.auth);
}

// Vecchie verifiche salvate nel browser (prima del collegamento al database)
function lxLegacyDocs() {
  try { return JSON.parse(localStorage.getItem(LX_LEGACY_KEY)) || []; }
  catch (e) { return []; }
}

async function lxImportLegacy() {
  const old = lxLegacyDocs();
  if (!old.length || fb.state !== 'ready') return;
  const { collection, doc, setDoc } = fb.mods;
  lxStatus(`Importazione di ${old.length} verifiche nel database…`);
  const restano = [...old];
  try {
    for (const d of old) {
      const { id, ...data } = d;
      const ref = doc(collection(fb.db, FB_COLLECTION));
      await setDoc(ref, fbClean({ ...data, owner: fb.user.uid }));
      // tolta dal browser subito dopo la copia: un'interruzione non crea doppioni
      restano.shift();
      if (restano.length) localStorage.setItem(LX_LEGACY_KEY, JSON.stringify(restano));
      else localStorage.removeItem(LX_LEGACY_KEY);
    }
    lxStatus(`Importate ${old.length} verifiche nel database; la copia nel browser è stata eliminata.`, 'ok');
  } catch (e) {
    lxStatus('Importazione interrotta: ' + (e && e.message ? e.message : e) + '. Le verifiche non importate restano nel browser.', 'warn');
  }
  lxRenderNav();
}

// Firestore non accetta valori undefined
function fbClean(obj) { return JSON.parse(JSON.stringify(obj)); }

// Argomento della verifica: quello con più esercizi (a parità, il primo selezionato)
function verificaArgomento(chosen) {
  const count = new Map();
  for (const e of chosen) count.set(e.topic, (count.get(e.topic) || 0) + 1);
  let best = null, n = 0;
  for (const [t, c] of count) if (c > n) { best = t; n = c; }
  const ex = chosen.find(e => e.topic === best);
  return ex ? { topic: ex.topic, category: ex.category, subject: ex.subject } : { topic: '', category: '', subject: '' };
}

// Titolo e sottotitolo letti da main.tex, così l'elenco segue anche le modifiche fatte a mano
function lxReadTitles(mainTex) {
  const clean = s => s.replace(/\\([&%#_{}$])/g, '$1').replace(/\s+/g, ' ').trim();
  const t = mainTex.match(/\{\\LARGE\s+([^{}]*)\}/);
  const s = mainTex.match(/\{\\large\s+([^{}]*)\}/);
  return { title: t ? clean(t[1]) : null, subtitle: s ? clean(s[1]) : '' };
}

// Perché non si può salvare in questo momento (null se si può)
function fbSaveBlocker() {
  switch (fb.state) {
    case 'ready': return null;
    case 'unconfigured': return 'Il database non è ancora collegato: compila il file firebase-config.js.';
    case 'file': return 'Per salvare nel database apri Galileo Hub da un indirizzo web (GitHub Pages o http://localhost), non come file.';
    case 'signedout': return 'Accedi con Google (barra a sinistra) per salvare la verifica nel database.';
    case 'denied': return 'Questo account non è autorizzato a salvare nel database.';
    case 'error': return 'Database non raggiungibile: ' + fb.error;
    default: return 'Collegamento al database in corso…';
  }
}

async function lxSave(silent = false) {
  if (!lxHasDoc()) return false;
  const blocker = fbSaveBlocker();
  if (blocker) {
    lxStatus(blocker, 'warn');
    if (!silent && lxEl.classList.contains('lx-nav-closed')) lxSetNav(true, false);
    return false;
  }
  clearTimeout(lx.saveTimer);
  const files = lxCurrentFiles();
  const titles = lxReadTitles(files[0].content);
  if (titles.title) lx.meta.title = titles.title;
  lx.meta.subtitle = titles.subtitle;
  const { collection, doc, setDoc } = fb.mods;
  const prevId = lx.currentId;
  const ref = prevId ? doc(fb.db, FB_COLLECTION, prevId) : doc(collection(fb.db, FB_COLLECTION));
  const old = lx.remote.find(d => d.id === ref.id);
  const now = Date.now();
  const data = fbClean({ ...lx.meta, owner: fb.user.uid, files, created: (old && old.created) || now, updated: now });
  delete data.id;
  const version = lx.version;
  // immagini da salvare o eliminare: lette subito, prima che si possa aprire un'altra verifica
  const assetsToSave = lx.assets.filter(a => a.dirty);
  const assetsToRemove = [...lx.removedAssets];
  lx.removedAssets.clear();
  lx.currentId = ref.id;      // da qui le modifiche successive si salvano da sole
  lx.savingId = ref.id;
  lxRenderSaveState();
  try {
    await setDoc(ref, data);
    await lxSyncAssets(ref.id, assetsToSave, assetsToRemove);
    if (lx.currentId === ref.id && lx.version === version) lx.dirty = false;
    if (!silent) lxStatus(`Verifica salvata nel database alle ${hhmm(now)}. Da ora le modifiche si salvano da sole.`, 'ok');
    return true;
  } catch (e) {
    for (const n of assetsToRemove) lx.removedAssets.add(n);   // si riproverà al prossimo salvataggio
    // conta solo se nel frattempo non è stata aperta un'altra verifica
    if (lx.currentId === ref.id) {
      if (!prevId) lx.currentId = null;   // la nuova verifica non è stata creata
      lx.dirty = true;
    }
    const denied = e && e.code === 'permission-denied' && (assetsToSave.length || assetsToRemove.length);
    lxStatus(denied
      ? 'Le immagini importate non sono state salvate: aggiorna le regole di Firestore con il nuovo file firestore.rules.'
      : 'Salvataggio non riuscito: ' + (e && e.message ? e.message : e), 'warn');
    return false;
  } finally {
    if (lx.savingId === ref.id) lx.savingId = null;
    lxRenderSaveState();
    lxRenderNav();
  }
}

// ── Immagini importate nella verifica ──────────────────────────────
// Ognuna è un documento della sottoraccolta verifiche/{id}/file (base64, max ~700 KB):
// Firestore non accetta documenti oltre 1 MB.
const LX_ASSET_MAX = 700 * 1024;
const fbAssetRef = (id, name) => fb.mods.doc(fb.db, FB_COLLECTION, id, 'file', encodeURIComponent(name));

async function lxSyncAssets(id, toSave, toRemove) {
  const { setDoc, deleteDoc } = fb.mods;
  for (const name of toRemove) await deleteDoc(fbAssetRef(id, name));
  for (const a of toSave) {
    await setDoc(fbAssetRef(id, a.name), {
      owner: fb.user.uid, name: a.name, type: a.type || '', size: a.bytes.length, data: bytesToBase64(a.bytes),
    });
    a.dirty = false;
    a.saved = true;
  }
}

async function lxLoadAssets(id) {
  try {
    if (fb.state !== 'ready') return;
    const { collection, query, where, getDocs } = fb.mods;
    const snap = await getDocs(query(collection(fb.db, FB_COLLECTION, id, 'file'), where('owner', '==', fb.user.uid)));
    if (lx.currentId !== id) return;   // nel frattempo è stata aperta un'altra verifica
    const loaded = snap.docs.map(d => {
      const x = d.data();
      return { name: x.name, type: x.type, bytes: base64ToBytes(x.data), dirty: false, saved: true };
    });
    // immagini importate mentre si leggeva il database: restano, e prevalgono su quelle salvate
    const added = lx.assets.filter(a => a.dirty);
    lx.assets = [...loaded.filter(a => !added.some(b => b.name === a.name)), ...added];
  } catch (e) {
    if (e && e.code === 'permission-denied') {
      lxStatus('Per leggere le immagini importate aggiorna le regole di Firestore con il nuovo file firestore.rules.', 'warn');
    }
  } finally {
    if (lx.assetsLoading === id) {
      lx.assetsLoading = null;
      lx.imagesKey = null;
      lxRefreshImages();
    }
  }
}

// Immagine importata che corrisponde a un riferimento di \includegraphics (come farebbe LaTeX).
// Le immagini importate stanno tutte in images/: se il codice le cita con un'altra cartella
// (es. figures/grafico.png, come nei progetti Overleaf) si cercano per nome.
// path = immagine importata; out = posizione citata nel codice, usata nello .zip scaricato.
function lxAssetFor(ref) {
  const exts = /\.[a-z0-9]{2,4}$/i.test(ref) ? [''] : IMG_EXTS;
  const base = ref.replace(/^\.\//, '').split('/').pop();
  const paths = IMG_DIRS.map(dir => dir + ref);
  if (base !== ref) paths.push('images/' + base);
  for (const p of paths) for (const ext of exts) {
    const a = lx.assets.find(x => x.name === p + ext);
    if (!a) continue;
    // nello .zip l'immagine va dove LaTeX la cerca: alla cartella citata o nella prima di \graphicspath
    const gp = lxGraphicsPath();
    const out = ref.includes('/') ? ref + ext
      : gp.length && !gp.includes('images/') ? gp[0] + ref + ext : a.name;
    return { ref, path: a.name, out, bytes: a.bytes, type: a.type, local: true };
  }
  return null;
}
// Cartelle di \graphicspath{{figures/}{img/}} nei file aperti (righe commentate escluse)
function lxGraphicsPath() {
  for (const f of lxCurrentFiles()) {   // con CodeMirror il testo aggiornato è nei documenti dell'editor
    const text = f.content.split('\n').map(l => l.replace(/(^|[^\\])%.*$/, '$1')).join('\n');
    const m = text.match(/\\graphicspath\s*\{((?:\s*\{[^{}]*\})+)\s*\}/);
    if (m) return [...m[1].matchAll(/\{([^{}]*)\}/g)].map(x => x[1].trim().replace(/^\.\//, '')).filter(Boolean)
      .map(d => d.endsWith('/') ? d : d + '/');
  }
  return [];
}
// Nell'editor un'immagine si cerca prima tra quelle importate, poi nella cartella del sito
function lxResolveImage(ref) { return Promise.resolve(lxAssetFor(ref) || fetchImage(ref)); }
function lxAssetImages() { return lx.assets.map(a => ({ ref: a.name, path: a.name, bytes: a.bytes, type: a.type, local: true })); }

// Riduce le immagini troppo grandi per il database (lato max 1800 px, JPEG se non trasparente)
async function lxFitImage(name, bytes, type) {
  if (bytes.length <= LX_ASSET_MAX) return { name, bytes, type };
  const bmp = await createImageBitmap(new Blob([bytes], { type }));
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  let alpha = false;
  for (let side = 1800; side >= 500; side = Math.round(side * 0.75)) {
    const s = Math.min(1, side / Math.max(bmp.width, bmp.height));
    cv.width = Math.round(bmp.width * s); cv.height = Math.round(bmp.height * s);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height);
    if (side === 1800) {
      const px = ctx.getImageData(0, 0, cv.width, cv.height).data;
      for (let i = 3; i < px.length; i += 4) if (px[i] !== 255) { alpha = true; break; }
    }
    const outType = alpha ? 'image/png' : 'image/jpeg';
    const blob = await new Promise(r => cv.toBlob(r, outType, 0.85));
    const out = new Uint8Array(await blob.arrayBuffer());
    if (out.length <= LX_ASSET_MAX) {
      // il formato decide l'estensione (pdfLaTeX riconosce il tipo dal nome del file)
      const newName = alpha ? name.replace(/\.[^.]+$/, '.png') : name.replace(/\.[^.]+$/, '.jpg');
      return { name: newName, bytes: out, type: outType, resized: true };
    }
  }
  return null;
}

const LX_TEXT_EXT = /\.(tex|sty|cls|bib|bst|txt|csv|dat)$/i;
const LX_IMG_EXT = /\.(png|jpe?g|gif|webp)$/i;

// Importa file nel progetto: .tex e simili diventano file del progetto, le immagini vanno
// in images/, uno .zip viene aperto. Senza verifica aperta, i file formano una verifica nuova.
// Durante l'importazione i file di testo entrano prima delle immagini: l'elenco delle
// immagini si aggiorna solo alla fine, quando ci sono tutte
async function lxImportFiles(list) {
  lx.importing = true;
  try {
    await lxImportFilesNow(list);
  } finally {
    lx.importing = false;
    lxRefreshImages();
  }
}

async function lxImportFilesNow(list) {
  const items = [];
  // nome per un file nuovo: quello dello .zip (o del .tex) importato
  const zip = [...list].find(f => /\.zip$/i.test(f.name));
  const srcName = (zip || [...list].find(f => /\.tex$/i.test(f.name)) || {}).name;
  try {
    for (const f of list) {
      const bytes = new Uint8Array(await f.arrayBuffer());
      if (/\.zip$/i.test(f.name)) items.push(...await readZip(bytes.buffer));
      else items.push({ name: f.name, bytes });
    }
  } catch (e) {
    lxStatus('Importazione non riuscita: ' + (e && e.message ? e.message : e), 'warn');
    return;
  }
  const dec = new TextDecoder();
  const texts = [], images = [], skipped = [];
  for (const it of items) {
    const base = it.name.split('/').pop();
    if (!base || it.name.startsWith('__MACOSX') || base.startsWith('.')) continue;
    if (LX_TEXT_EXT.test(base)) texts.push({ name: base, content: dec.decode(it.bytes) });
    else if (LX_IMG_EXT.test(base)) images.push({ base, bytes: it.bytes });
    else skipped.push(base);
  }
  if (!texts.length && !images.length) {
    lxStatus(skipped.length ? `Nessun file utilizzabile (ignorati: ${skipped.join(', ')}).` : 'Nessun file da importare.', 'warn');
    return;
  }

  // file appena creato con «Nuovo file» e non ancora toccato: il progetto importato prende il suo posto
  const fresh = lxHasDoc() && !!lx.currentId && lx.pristine === lx.currentId && texts.length > 0;
  if (!lxHasDoc() || fresh) {
    // verifica nuova: il file con \documentclass (meglio se main.tex) diventa il principale
    if (!texts.length) { lxStatus('Per creare una verifica nuova importa almeno un file .tex (o uno .zip di progetto).', 'warn'); return; }
    texts.sort((a, b) => {
      const score = f => (/\\documentclass/.test(f.content) ? 2 : 0) + (/^main\.tex$/i.test(f.name) ? 1 : 0);
      return score(b) - score(a);
    });
    const t = lxReadTitles(texts[0].content);
    const name = (srcName || texts[0].name).replace(/\.[^.]+$/, '').trim() || 'Progetto importato';
    const title = t.title || name;
    if (fresh) {
      // stessa categoria; il nome resta quello scelto, se non è ancora quello predefinito
      const id = lx.currentId;
      const keep = lx.meta.name && !/^Nuovo file( \d+)?$/.test(lx.meta.name);
      const newName = keep ? lx.meta.name : name;
      lxSetFiles(texts, { ...lx.meta, title, subtitle: t.subtitle, name: newName }, id);
      const d = lx.remote.find(x => x.id === id);
      if (d) d.name = newName;
      // se il nome si sta ancora scrivendo, la casella prende quello nuovo
      const box = document.querySelector(`.lx-nav-item[data-id="${id}"] .lx-nav-rename`);
      if (box && !keep) box.value = newName;
    } else lxSetFiles(texts, {
      name, title, subtitle: t.subtitle, classe: '',
      tipo: 'Normodotazione', exCount: 0, topic: '', category: '', subject: '',
    }, null);
    lxResetPdf();
  } else {
    const clash = texts.filter(t => lx.files.some(f => f.name === t.name)).map(t => t.name);
    const project = lx.files;   // lo stesso elenco finché non si apre un'altra verifica
    if (clash.length && !(await askModal({
      title: clash.length === 1 ? 'Sostituire il file già presente?' : 'Sostituire i file già presenti?',
      text: 'Nella verifica ci sono già file con lo stesso nome. Se li sostituisci, il loro contenuto attuale va perso.',
      items: clash, ok: 'Sostituisci', cancel: 'Mantieni gli attuali', danger: true,
    }))) {
      for (let i = texts.length - 1; i >= 0; i--) if (clash.includes(texts[i].name)) texts.splice(i, 1);
    }
    if (lx.files !== project) {
      lxStatus('Importazione annullata: nel frattempo la verifica aperta è cambiata.', 'warn');
      return;
    }
    if (!texts.length && !images.length) { lxStatus('Nessun file importato: quelli attuali non sono cambiati.'); return; }
    for (const t of texts) lxPutFile(t.name, t.content);
    // un documento completo importato in una verifica aperta: si chiede se diventa il principale
    const main = texts.find(t => /\\documentclass/.test(t.content));
    if (main && lx.files[0].name !== main.name && await askModal({
      title: `Usare ${main.name} come file principale?`,
      text: `${main.name} contiene \\documentclass: è il documento da compilare. Adesso il principale è ${lx.files[0].name}, che resta tra i file del progetto.`,
      ok: `Usa ${main.name}`, cancel: `Lascia ${lx.files[0].name}`,
    }) && lx.files === project) lxMakeMain(lx.files.findIndex(f => f.name === main.name));
  }

  const resized = [], tooBig = [], seenImg = new Set(), sameName = [];
  for (const im of images) {
    if (seenImg.has(im.base)) sameName.push(im.base);   // stesso nome in cartelle diverse: resta l'ultima
    seenImg.add(im.base);
    const type = /\.png$/i.test(im.base) ? 'image/png' : /\.gif$/i.test(im.base) ? 'image/gif'
      : /\.webp$/i.test(im.base) ? 'image/webp' : 'image/jpeg';
    let fit = null;
    try { fit = await lxFitImage('images/' + im.base, im.bytes, type); } catch (e) { fit = null; }
    if (!fit) { tooBig.push(im.base); continue; }
    if (fit.resized) resized.push(fit.name === 'images/' + im.base ? im.base : `${im.base} → ${fit.name.replace('images/', '')}`);
    const old = lx.assets.findIndex(a => a.name === fit.name);
    const asset = { name: fit.name, bytes: fit.bytes, type: fit.type, dirty: true, saved: old >= 0 && lx.assets[old].saved };
    if (old >= 0) lx.assets[old] = asset; else lx.assets.push(asset);
    lx.removedAssets.delete(fit.name);
  }

  lxMarkProjectChanged();
  const parts = [];
  if (texts.length) parts.push(texts.length === 1 ? '1 file di testo' : `${texts.length} file di testo`);
  const nImg = images.length - tooBig.length;
  if (nImg) parts.push(nImg === 1 ? '1 immagine' : `${nImg} immagini`);
  let msg = parts.length ? `Importati: ${parts.join(' e ')}.` : '';
  if (resized.length) msg += ` Immagini ridotte per stare nel database${resized.some(r => r.includes('→')) ? ' (dove il nome cambia, usa quello nuovo nel codice)' : ''}: ${resized.join(', ')}.`;
  if (tooBig.length) msg += ` Troppo grandi, non importate: ${tooBig.join(', ')}.`;
  if (sameName.length) msg += ` Immagini con lo stesso nome in cartelle diverse (è rimasta l'ultima): ${[...new Set(sameName)].join(', ')}.`;
  if (skipped.length) msg += ` Ignorati: ${skipped.join(', ')}.`;
  lxStatus(msg.trim(), tooBig.length || skipped.length || sameName.length ? 'warn' : 'ok');
}

// Porta il file i al primo posto: è quello che viene compilato
function lxMakeMain(i) {
  if (i <= 0) return;
  for (const arr of lx.cm ? [lx.files, lx.edited, lx.docs] : [lx.files, lx.edited]) arr.unshift(arr.splice(i, 1)[0]);
  if (lx.cm) lx.docs.forEach((d, k) => lxBindDoc(d, k));   // ogni scheda segna le modifiche del proprio file
  lx.edited[0] = true;
  lxShow(0);
}

// Aggiunge un file di testo al progetto (o ne sostituisce il contenuto)
function lxPutFile(name, content) {
  const i = lx.files.findIndex(f => f.name === name);
  if (i >= 0) {
    if (lx.cm) lx.docs[i].setValue(content); else lx.files[i].content = content;
    lx.edited[i] = true;
    return;
  }
  lx.files.push({ name, content });
  lx.edited.push(true);
  if (lx.cm) lx.docs.push(lxBindDoc(window.CodeMirror.Doc(content, 'stex'), lx.files.length - 1));
}

// Collega un documento di CodeMirror al file k (il gestore si può staccare se gli indici cambiano)
function lxBindDoc(doc, k) {
  if (doc._lxHandler) doc.off('change', doc._lxHandler);
  doc._lxHandler = () => lxOnChange(k);
  doc.on('change', doc._lxHandler);
  return doc;
}

// Dopo un'importazione o un'eliminazione: aggiorna elenco e salvataggio automatico
function lxMarkProjectChanged() {
  lx.pristine = null;
  lx.dirty = true;
  lx.version++;
  lx.imagesKey = null;
  lxRefreshView();
  lxRefreshImages();
  if (lx.currentId && fb.state === 'ready') {
    clearTimeout(lx.saveTimer);
    lx.saveTimer = setTimeout(() => lxSave(true), 600);
  }
}

async function lxDeleteFile(index) {
  const file = lx.files[index];
  if (index <= 0 || !file) return;
  if (!(await askModal({
    title: `Togliere ${file.name}?`,
    text: 'Il file viene tolto dalla verifica. Se è richiamato con \\input, la compilazione darà errore.',
    ok: 'Togli il file', danger: true,
  }))) return;
  const i = lx.files.indexOf(file);   // la posizione si ricalcola dopo la risposta
  if (i <= 0) return;
  lx.files.splice(i, 1);
  lx.edited.splice(i, 1);
  if (lx.cm) {
    lx.docs.splice(i, 1);
    // gli indici dei file successivi cambiano: si ricollegano i gestori delle modifiche
    lx.docs.forEach((d, k) => lxBindDoc(d, k));
  }
  lx.active = Math.min(lx.active, lx.files.length - 1);
  lxShow(lx.active);
  lxMarkProjectChanged();
}

async function lxDeleteAsset(name) {
  const project = lx.files;
  if (!(await askModal({
    title: `Togliere ${name.replace(/^images\//, '')}?`,
    text: 'L\'immagine viene tolta dalla verifica e, se era già salvata, anche dal database.',
    ok: 'Togli l\'immagine', danger: true,
  }))) return;
  const a = lx.assets.find(x => x.name === name);
  if (!a || lx.files !== project) return;
  lx.assets = lx.assets.filter(x => x.name !== name);
  if (a.saved) lx.removedAssets.add(name);
  if (lx.activeImage === name) lxShow(lx.active);
  lxMarkProjectChanged();
}

function lxRenderSaveState() {
  const b = document.getElementById('lx-modified');
  if (!lxHasDoc()) { b.classList.add('hidden'); return; }
  let txt, ok = false, tip;
  if (!lx.currentId) { txt = 'non salvata'; tip = 'Premi Salva per aggiungerla ai file salvati nel database'; }
  else if (lx.savingId === lx.currentId || (lx.dirty && fb.state === 'ready')) { txt = 'salvataggio…'; tip = 'Le modifiche vengono salvate automaticamente nel database'; }
  else if (lx.dirty) { txt = 'non salvata'; tip = fbSaveBlocker() || 'Modifiche non ancora salvate'; }
  else { txt = 'salvata'; ok = true; tip = 'Tutte le modifiche sono salvate nel database'; }
  b.textContent = txt;
  b.title = tip;
  b.className = 'lx-badge' + (ok ? ' ok' : '');
}

// ── Barra laterale: file salvati divisi in categorie ───────────────
const LX_CHEVRON = '<svg class="cat-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';
const LX_TRASH = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>';

const LX_GOOGLE = '<svg width="15" height="15" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34.1 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>';

// Piede della barra laterale: account collegato e pulsante per uscire
function lxRenderNavFoot() {
  const foot = document.getElementById('lx-nav-foot');
  const signedIn = !!fb.user && ['ready', 'denied', 'loading'].includes(fb.state);
  foot.classList.toggle('hidden', !signedIn);
  if (signedIn) {
    foot.innerHTML = `<span class="lx-nav-account" title="${escHtml(fb.user.email || '')}">${escHtml(fb.user.email || 'Account Google')}</span>
      <button class="lx-nav-link" id="lx-signout">Esci</button>`;
    document.getElementById('lx-signout').addEventListener('click', fbSignOut);
  } else {
    foot.innerHTML = '';
  }
}

// Messaggio al posto dell'elenco quando il database non è disponibile
function lxNavNotice(html, actions = '') {
  return `<div class="lx-nav-notice">${html}${actions ? `<div class="lx-nav-notice-actions">${actions}</div>` : ''}</div>`;
}

function lxRenderNav() {
  // rinomina o trascinamento in corso: si aggiorna quando è finito
  if (lx.renaming || lx.dragging) return;
  const list = document.getElementById('lx-nav-list');
  lxRenderNavFoot();
  const count = document.getElementById('lx-nav-count');
  count.textContent = fb.state === 'ready' ? lx.remote.length : '–';
  const searchBox = document.getElementById('lx-nav-search').parentElement;
  searchBox.classList.toggle('hidden', fb.state !== 'ready');
  document.getElementById('lx-nav-head-actions').classList.toggle('hidden', fb.state !== 'ready');

  if (fb.state !== 'ready') {
    let html;
    switch (fb.state) {
      case 'unconfigured':
        html = lxNavNotice('<b>Database non collegato.</b><br>Per salvare i file compila il file <code>firebase-config.js</code> con i dati del tuo progetto Firebase.');
        break;
      case 'file':
        html = lxNavNotice('<b>Apri il sito da un indirizzo web.</b><br>L\'accesso al database non funziona aprendo <code>index.html</code> come file: usa GitHub Pages oppure un server locale (<code>http://localhost</code>).');
        break;
      case 'signedout':
        html = lxNavNotice('I file salvati sono nel database, accessibile solo con il tuo account.',
          `<button class="lx-google-btn" id="lx-signin">${LX_GOOGLE}<span>Accedi con Google</span></button>`);
        break;
      case 'denied':
        html = lxNavNotice(`<b>Account non autorizzato.</b><br>${escHtml(fb.user && fb.user.email || 'Questo account')} non può leggere i file salvati: controlla l'indirizzo nelle regole di Firestore oppure accedi con un altro account.`);
        break;
      case 'error':
        html = lxNavNotice(`<b>Database non raggiungibile.</b><br>${escHtml(fb.error)}`,
          '<button class="lx-nav-link" id="lx-retry">Riprova</button>');
        break;
      default:
        html = lxNavNotice('<span class="lx-spinner"></span> Collegamento al database…');
    }
    list.innerHTML = html;
    const si = document.getElementById('lx-signin');
    if (si) si.addEventListener('click', fbSignIn);
    const rt = document.getElementById('lx-retry');
    if (rt) rt.addEventListener('click', () => { fb.state = 'off'; fbInit(); });
    return;
  }

  const legacy = lxLegacyDocs().length;
  const importBanner = legacy
    ? lxNavNotice(`${legacy === 1 ? 'C\'è 1 file salvato' : `Ci sono ${legacy} file salvati`} solo in questo browser.`,
        '<button class="lx-nav-link" id="lx-import">Importa nel database</button>')
    : '';
  const all = lx.remote;
  const order = lxFolderOrder();
  if (!all.length && !order.length) {
    list.innerHTML = importBanner + '<div class="lx-nav-empty">Nessun file salvato.<br>Premi <b>Salva</b> nell\'editor, oppure <b>+</b> qui sopra per creare un file o una categoria.</div>';
    lxBindImport();
    return;
  }
  const q = lx.navFilter.trim().toLowerCase();
  const docs = q
    ? all.filter(d => [d.name, d.title, d.subtitle, d.classe, d.topic, d.tipo, lxFolderOf(d)].join(' ').toLowerCase().includes(q))
    : all;
  if (q && !docs.length) { list.innerHTML = '<div class="lx-nav-empty">Nessun file corrisponde alla ricerca.</div>'; return; }

  // categorie nell'ordine scelto (anche quelle vuote), poi i file senza categoria
  const groups = new Map(order.map(k => [k, []]));
  for (const d of docs) {
    const k = lxFolderOf(d);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(d);
  }
  if (groups.has('')) { const g = groups.get(''); groups.delete(''); groups.set('', g); }
  const keys = [...groups.keys()].filter(k => !q || groups.get(k).length);

  list.innerHTML = importBanner + keys.map(k => {
    const items = groups.get(k).sort((a, b) => (b.updated || 0) - (a.updated || 0));
    const closed = lx.collapsed.has(k) && !q;
    const label = k || LX_OTHER;
    return `<div class="lx-nav-group${closed ? ' is-closed' : ''}" data-group="${escHtml(k)}">
      <div class="lx-nav-group-bar"${k ? ' draggable="true"' : ''}>
        <button class="lx-nav-group-head" aria-expanded="${!closed}">
          ${LX_CHEVRON}
          <span class="lx-nav-group-name" title="${escHtml(label)}">${escHtml(label)}</span>
          <span class="topic-count">${items.length}</span>
        </button>
        <button class="lx-nav-group-more" title="${k ? 'Azioni sulla categoria (puoi anche trascinarla)' : 'Azioni'}" aria-label="Azioni su ${escHtml(label)}" aria-haspopup="menu" aria-expanded="false">${LX_DOTS}</button>
      </div>
      <div class="lx-nav-items">${items.length ? items.map(lxNavItemHtml).join('')
        : '<div class="lx-nav-group-empty">Categoria vuota: trascina qui un file oppure usa <b>Sposta</b> sul file.</div>'}</div>
    </div>`;
  }).join('');

  list.querySelectorAll('.lx-nav-group').forEach(g => {
    const k = g.dataset.group;
    g.querySelector('.lx-nav-group-head').addEventListener('click', () => {
      if (lx.collapsed.has(k)) lx.collapsed.delete(k); else lx.collapsed.add(k);
      lxRenderNav();
    });
    g.querySelector('.lx-nav-group-more').addEventListener('click', e => {
      e.stopPropagation();
      lxFolderMenu(e.currentTarget, k);
    });
    if (k) g.querySelector('.lx-nav-group-name').addEventListener('dblclick', e => {
      e.stopPropagation();
      lxStartFolderRename(k);
    });
  });
  list.querySelectorAll('.lx-nav-item').forEach(it => {
    it.addEventListener('click', () => lxOpenDoc(it.dataset.id));
    // solo se Invio è premuto sulla voce: sui pulsanti interni deve agire soltanto il pulsante
    it.addEventListener('keydown', e => {
      if (e.key !== 'Enter' || e.target !== it) return;
      e.preventDefault();
      lxOpenDoc(it.dataset.id);
    });
    it.addEventListener('dragstart', e => {
      lx.dragging = { type: 'doc', id: it.dataset.id };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData(LX_DRAG_TYPE, it.dataset.id);   // niente testo: non deve finire nel codice
      it.classList.add('is-dragging');
      lxCloseMenu();
    });
  });
  list.querySelectorAll('.lx-nav-group-bar[draggable]').forEach(bar => bar.addEventListener('dragstart', e => {
    lx.dragging = { type: 'folder', key: bar.parentElement.dataset.group };
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(LX_DRAG_TYPE, 'categoria');
    bar.parentElement.classList.add('is-dragging');
    lxCloseMenu();
  }));
  list.querySelectorAll('.lx-nav-mv').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    lxMoveMenu(b, b.dataset.mv);
  }));
  list.querySelectorAll('.lx-nav-dup').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    lxDuplicateDoc(b.dataset.dup);
  }));
  list.querySelectorAll('.lx-nav-del').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    lxDeleteDoc(b.dataset.del);
  }));
  list.querySelectorAll('.lx-nav-ren').forEach(b => b.addEventListener('click', e => {
    e.stopPropagation();
    lxStartRename(b.dataset.ren);
  }));
  list.querySelectorAll('.lx-nav-item-title').forEach(t => t.addEventListener('dblclick', e => {
    e.stopPropagation();
    lxStartRename(t.closest('.lx-nav-item').dataset.id);
  }));
  lxBindImport();
}

function lxDocName(d) { return d.name || d.title || 'Senza titolo'; }

// Una voce dell'elenco dei file salvati
function lxNavItemHtml(d) {
  const meta = [
    d.subtitle,
    d.classe ? 'Classe ' + d.classe : '',
    d.tipo && d.tipo !== 'Normodotazione' ? d.tipo : '',
    new Date(d.updated || d.created).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' }),
  ].filter(Boolean).join(' · ');
  // il nome nell'elenco (se rinominato) è indipendente dal titolo stampato nella verifica
  const shown = lxDocName(d);
  const tip = d.name && d.title && d.name !== d.title ? `${d.name} — titolo nella verifica: ${d.title}` : shown;
  return `<div class="lx-nav-item${d.id === lx.currentId ? ' is-active' : ''}" data-id="${d.id}" role="button" tabindex="0" draggable="true">
    <div class="lx-nav-item-title" title="${escHtml(tip)}">${escHtml(shown)}</div>
    <div class="lx-nav-item-meta">${escHtml(meta)}</div>
    <div class="lx-nav-item-actions">
      <button class="lx-nav-act lx-nav-ren" data-ren="${d.id}" title="Rinomina (anche con doppio clic sul nome)" aria-label="Rinomina">${LX_PENCIL}</button>
      <button class="lx-nav-act lx-nav-mv" data-mv="${d.id}" title="Sposta in un'altra categoria (puoi anche trascinare il file)" aria-label="Sposta" aria-haspopup="menu" aria-expanded="false">${LX_MOVE}</button>
      <button class="lx-nav-act lx-nav-dup" data-dup="${d.id}" title="Duplica il file" aria-label="Duplica"${lx.duplicating.has(d.id) ? ' disabled' : ''}>${LX_COPY}</button>
      <button class="lx-nav-act lx-nav-del" data-del="${d.id}" title="Elimina il file" aria-label="Elimina">${LX_TRASH}</button>
    </div>
  </div>`;
}

const LX_DRAG_TYPE = 'application/x-galileo-nav';
const LX_DOTS = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.9"/><circle cx="12" cy="12" r="1.9"/><circle cx="19" cy="12" r="1.9"/></svg>';
const LX_FOLDER = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>';
const LX_MOVE = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M10 13h6"/><path d="M13.5 10.5 16 13l-2.5 2.5"/></svg>';
const LX_FOLDER_PLUS = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10v6M9 13h6"/></svg>';
const LX_FILE_PLUS = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 11v6M9 14h6"/></svg>';
const LX_UP = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';
const LX_DOWN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';

// ── Categorie dei file salvati ─────────────────────────────────────
// Ogni file ha il campo «cartella» (stringa vuota = senza categoria); se manca, vale
// l'argomento con cui la verifica è stata generata. L'ordine delle categorie, e quelle
// ancora vuote, sono in un documento a parte nella stessa raccolta (kind: 'categorie'),
// così le regole di Firestore restano quelle di prima.
function lxFolderOf(d) { return typeof d.cartella === 'string' ? d.cartella : (d.topic || ''); }
function lxFoldersRef() { return fb.mods.doc(fb.db, FB_COLLECTION, LX_FOLDERS_KIND + '_' + fb.user.uid); }

// Categorie nell'ordine mostrato: prima quelle salvate, poi le altre usate dai file (in ordine alfabetico)
function lxFolderOrder() {
  const list = lx.folderList.filter((k, i, a) => k && a.indexOf(k) === i);
  const extra = [...new Set(lx.remote.map(lxFolderOf))].filter(k => k && !list.includes(k))
    .sort((a, b) => a.localeCompare(b, 'it'));
  return [...list, ...extra];
}

function lxFolderNameError(name, except = null) {
  if (!name) return 'Scrivi un nome per la categoria.';
  if (name.length > 60) return 'Il nome della categoria è troppo lungo: al massimo 60 caratteri.';
  const low = name.toLocaleLowerCase('it');
  if (low === LX_OTHER.toLocaleLowerCase('it')) return `«${LX_OTHER}» raccoglie i file senza categoria: scegli un altro nome.`;
  if (lxFolderOrder().some(k => k !== except && k.toLocaleLowerCase('it') === low)) return `Esiste già una categoria «${name}».`;
  return null;
}

// Salva insieme l'ordine delle categorie (se list non è null) e la categoria dei file in moves
// ([id, categoria]). L'elenco si aggiorna subito; se il database rifiuta, torna com'era.
async function lxCommitFolders(list, moves, okMsg) {
  if (fb.state !== 'ready') { lxStatus(fbSaveBlocker(), 'warn'); lxRenderNav(); return false; }
  const { writeBatch, doc } = fb.mods;
  const prevList = lx.folderList;
  const changed = list && (list.length !== prevList.length || list.some((k, i) => k !== prevList[i]));
  const batch = writeBatch(fb.db);
  if (changed) {
    lx.folderList = list;
    batch.set(lxFoldersRef(), { owner: fb.user.uid, kind: LX_FOLDERS_KIND, list, updated: Date.now() });
  }
  const undo = [];
  for (const [id, k] of moves) {
    const d = lx.remote.find(x => x.id === id);
    if (!d) continue;
    undo.push([d, d.cartella]);
    d.cartella = k;
    if (id === lx.currentId && lx.meta) lx.meta.cartella = k;   // i salvataggi successivi la mantengono
    batch.update(doc(fb.db, FB_COLLECTION, id), { cartella: k });
  }
  lxRenderNav();
  if (!changed && !undo.length) return true;
  try {
    await batch.commit();
    if (okMsg) lxStatus(okMsg, 'ok');
    return true;
  } catch (e) {
    lx.folderList = prevList;
    for (const [d, old] of undo) {
      for (const o of d.id === lx.currentId && lx.meta ? [d, lx.meta] : [d]) {
        if (old === undefined) delete o.cartella; else o.cartella = old;
      }
    }
    lxRenderNav();
    lxStatus('Modifica non salvata: ' + (e && e.message ? e.message : e), 'warn');
    return false;
  }
}

function lxMoveDoc(id, k) {
  const d = lx.remote.find(x => x.id === id);
  if (!d || lxFolderOf(d) === k) return;
  lx.collapsed.delete(k);
  // l'ordine attuale viene salvato: la categoria di partenza resta anche se si svuota
  lxCommitFolders(lxFolderOrder(), [[id, k]], `«${lxDocName(d)}» spostato in «${k || LX_OTHER}».`);
}

function lxReorderFolder(k, to) {
  const order = lxFolderOrder();
  const i = order.indexOf(k);
  if (i < 0) return;
  order.splice(i, 1);
  order.splice(Math.max(0, Math.min(to, order.length)), 0, k);
  lxCommitFolders(order, [], null);
}

function lxRenameFolder(old, name) {
  const err = lxFolderNameError(name, old);
  if (err) { lxStatus(err, 'warn'); lxRenderNav(); return; }
  const list = lxFolderOrder().map(k => k === old ? name : k);
  const moves = lx.remote.filter(d => lxFolderOf(d) === old).map(d => [d.id, name]);
  if (lx.collapsed.delete(old)) lx.collapsed.add(name);
  lxCommitFolders(list, moves, `Categoria rinominata in «${name}».`);
}

// Eliminando una categoria i suoi file non si perdono: passano tra quelli senza categoria
async function lxDeleteFolder(k) {
  const n = lx.remote.filter(d => lxFolderOf(d) === k).length;
  if (n && !(await askModal({
    title: `Eliminare la categoria «${k}»?`,
    text: `${n === 1 ? 'Il file che contiene passa' : `I ${n} file che contiene passano`} in «${LX_OTHER}». Nessun file viene eliminato.`,
    ok: 'Elimina la categoria',
  }))) return;
  const moves = lx.remote.filter(d => lxFolderOf(d) === k).map(d => [d.id, '']);   // riletti dopo la risposta
  if (moves.length) lx.collapsed.delete('');
  lxCommitFolders(lxFolderOrder().filter(x => x !== k), moves, `Categoria «${k}» eliminata.`);
}

function lxClearSearch() {
  lx.navFilter = '';
  document.getElementById('lx-nav-search').value = '';
}

// Casella per scrivere il nome di una categoria: done(nome) con Invio o clic altrove, done(null) con Esc
function lxNameInput(host, value, label, done) {
  const input = document.createElement('input');
  input.className = 'lx-nav-rename';
  input.value = value;
  input.maxLength = 60;
  input.setAttribute('aria-label', label);
  host.appendChild(input);
  lx.renaming = 'categoria';   // finché si scrive, l'elenco non viene ridisegnato
  input.focus();
  input.select();
  let finished = false;
  const finish = save => {
    if (finished) return;
    finished = true;
    lx.renaming = null;
    done(save ? input.value.trim() : null);
  };
  input.addEventListener('keydown', e => {
    e.stopPropagation();   // Esc annulla senza chiudere l'editor
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', e => e.stopPropagation());
}

// Nuova categoria: la casella compare in fondo alle categorie. Con moveId ci finisce anche quel file.
function lxStartNewFolder(moveId = null) {
  if (fb.state !== 'ready' || lx.renaming) return;
  lxClearSearch();
  lxRenderNav();
  const list = document.getElementById('lx-nav-list');
  list.querySelectorAll(':scope > .lx-nav-empty').forEach(x => x.remove());
  const g = document.createElement('div');
  g.className = 'lx-nav-group is-new';
  g.innerHTML = `<div class="lx-nav-group-bar"><div class="lx-nav-group-head is-editing">${LX_FOLDER}</div></div>`;
  const tail = [...list.querySelectorAll('.lx-nav-group')].find(x => x.dataset.group === '');
  list.insertBefore(g, tail || null);
  g.scrollIntoView({ block: 'nearest' });
  lxNameInput(g.querySelector('.is-editing'), '', 'Nome della nuova categoria', name => {
    if (!name) { lxRenderNav(); return; }
    const err = lxFolderNameError(name);
    if (err) { lxStatus(err, 'warn'); lxRenderNav(); return; }
    const d = moveId && lx.remote.find(x => x.id === moveId);
    lx.collapsed.delete(name);
    lxCommitFolders([...lxFolderOrder(), name], d ? [[d.id, name]] : [],
      d ? `Creata la categoria «${name}» con «${lxDocName(d)}».` : `Creata la categoria «${name}».`);
  });
}

function lxStartFolderRename(k) {
  if (!k || fb.state !== 'ready' || lx.renaming) return;
  const g = [...document.querySelectorAll('#lx-nav-list .lx-nav-group')].find(x => x.dataset.group === k);
  if (!g) return;
  lxCloseMenu();
  const bar = g.querySelector('.lx-nav-group-bar');
  bar.removeAttribute('draggable');   // altrimenti col mouse non si seleziona il testo
  g.classList.add('is-renaming');
  const box = document.createElement('div');
  box.className = 'lx-nav-group-head is-editing';
  box.innerHTML = LX_FOLDER;
  bar.prepend(box);
  lxNameInput(box, k, 'Nuovo nome della categoria', name => {
    if (name && name !== k) lxRenameFolder(k, name); else lxRenderNav();
  });
}

// File nuovo con un main.tex vuoto, salvato subito
async function lxNewFile(folder = '') {
  if (fb.state !== 'ready') { lxStatus(fbSaveBlocker() || 'Il database non è pronto.', 'warn'); return; }
  if (!(await lxConfirmLeave())) return;
  if (fb.state !== 'ready') return;
  if (lx.currentId && lx.dirty) lxSave(true);   // il file aperto viene letto subito, prima di cambiarlo
  const { collection, doc, setDoc } = fb.mods;
  const taken = new Set(lx.remote.map(lxDocName));
  let name = 'Nuovo file';
  for (let n = 2; taken.has(name); n++) name = `Nuovo file ${n}`;
  const files = [{ name: 'main.tex', content: '' }];
  const meta = {
    title: '', subtitle: '', classe: '', tipo: '', exCount: 0,
    topic: '', category: '', subject: '', name, cartella: folder,
  };
  const ref = doc(collection(fb.db, FB_COLLECTION));
  const now = Date.now();
  const data = fbClean({ ...meta, owner: fb.user.uid, files, created: now, updated: now });
  const write = setDoc(ref, data);
  if (!lx.remote.some(x => x.id === ref.id)) lx.remote.push({ ...data, id: ref.id });
  lxClearSearch();
  lx.collapsed.delete(folder);
  lxSetFiles(files, meta, ref.id);
  lx.pristine = ref.id;   // se ora si importa un progetto (.zip o .tex), prende il posto del modello
  lxResetPdf();
  lxStatus(`Creato «${name}» in «${folder || LX_OTHER}»: scrivi il nome e premi Invio. Puoi anche importare un progetto .zip.`, 'ok');
  lxStartRename(ref.id);
  try {
    await write;
  } catch (e) {
    lx.remote = lx.remote.filter(x => x.id !== ref.id);
    if (lx.currentId === ref.id) { lx.currentId = null; lx.dirty = true; }
    lxRefreshView();
    lxStatus('File non creato nel database: ' + (e && e.message ? e.message : e), 'warn');
  }
}

// Prima di lasciare un file mai salvato con modifiche (o con file importati): conferma
async function lxConfirmLeave() {
  if (!(lxHasDoc() && !lx.currentId && (lx.dirty || lxAnyEdited()))) return true;
  return askModal({
    title: 'Lasciare il file senza salvarlo?',
    text: 'Il file che stai modificando non è ancora salvato nel database: se continui, le modifiche vanno perse.',
    ok: 'Continua senza salvare', cancel: 'Resta qui', danger: true,
  });
}

// ── Menu a comparsa della barra laterale ───────────────────────────
// items: { label, icon, action, disabled, note, danger } oppure { sep: true }
let lxMenuEl = null, lxMenuAnchor = null;

function lxCloseMenu(restoreFocus = false) {
  if (!lxMenuEl) return;
  lxMenuEl.remove();
  lxMenuEl = null;
  document.removeEventListener('pointerdown', lxMenuOutside, true);
  window.removeEventListener('resize', lxCloseMenuNow);
  document.getElementById('lx-nav-list').removeEventListener('scroll', lxCloseMenuNow);
  const a = lxMenuAnchor;
  lxMenuAnchor = null;
  if (a) a.setAttribute('aria-expanded', 'false');
  if (restoreFocus && a && a.isConnected) a.focus();
}
function lxCloseMenuNow() { lxCloseMenu(false); }
function lxMenuOutside(e) {
  if (lxMenuEl.contains(e.target) || (lxMenuAnchor && lxMenuAnchor.contains(e.target))) return;
  lxCloseMenu(false);
}

function lxOpenMenu(anchor, title, items) {
  const again = lxMenuAnchor === anchor;
  lxCloseMenu(false);
  if (again) return;   // secondo clic sullo stesso pulsante: chiude
  const m = document.createElement('div');
  m.className = 'lx-menu';
  m.setAttribute('role', 'menu');
  m.setAttribute('aria-label', title);
  const head = document.createElement('div');
  head.className = 'lx-menu-title';
  head.textContent = title;
  m.appendChild(head);
  for (const it of items) {
    if (it.sep) {
      const s = document.createElement('div');
      s.className = 'lx-menu-sep';
      s.setAttribute('role', 'separator');
      m.appendChild(s);
      continue;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lx-menu-item' + (it.danger ? ' danger' : '');
    b.setAttribute('role', 'menuitem');
    b.disabled = !!it.disabled;
    b.innerHTML = it.icon || '';   // icone fisse del codice; i nomi vanno sotto come testo
    const label = document.createElement('span');
    label.className = 'lx-menu-label';
    label.textContent = it.label;
    b.appendChild(label);
    if (it.note) {
      const note = document.createElement('span');
      note.className = 'lx-menu-note';
      note.textContent = it.note;
      b.appendChild(note);
    }
    b.addEventListener('click', () => { lxCloseMenu(false); it.action(); });
    m.appendChild(b);
  }
  m.addEventListener('keydown', e => {
    const btns = [...m.querySelectorAll('.lx-menu-item:not(:disabled)')];
    const i = btns.indexOf(document.activeElement);
    let next = null;
    if (e.key === 'ArrowDown') next = btns[(i + 1) % btns.length];
    else if (e.key === 'ArrowUp') next = btns[(i - 1 + btns.length) % btns.length];
    else if (e.key === 'Home') next = btns[0];
    else if (e.key === 'End') next = btns[btns.length - 1];
    else if (e.key === 'Tab') { e.preventDefault(); lxCloseMenu(true); return; }
    if (next) { e.preventDefault(); next.focus(); }
  });
  lxEl.appendChild(m);
  const r = anchor.getBoundingClientRect();
  const w = m.offsetWidth, h = m.offsetHeight;
  const left = Math.max(8, Math.min(r.right - w, window.innerWidth - w - 8));
  let top = r.bottom + 4;
  if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 4);
  m.style.left = left + 'px';
  m.style.top = top + 'px';
  lxMenuEl = m;
  lxMenuAnchor = anchor;
  anchor.setAttribute('aria-expanded', 'true');
  document.addEventListener('pointerdown', lxMenuOutside, true);
  window.addEventListener('resize', lxCloseMenuNow);
  document.getElementById('lx-nav-list').addEventListener('scroll', lxCloseMenuNow);
  const first = m.querySelector('.lx-menu-item:not(:disabled)');
  if (first) first.focus();
}

// Esc chiude solo il menu (prima del gestore che chiude l'editor)
window.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !lxMenuEl) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  lxCloseMenu(true);
}, true);

function lxMoveMenu(anchor, id) {
  const d = lx.remote.find(x => x.id === id);
  if (!d) return;
  const cur = lxFolderOf(d);
  const items = [...lxFolderOrder(), ''].map(k => ({
    label: k || LX_OTHER, icon: LX_FOLDER, disabled: k === cur, note: k === cur ? 'qui' : '',
    action: () => lxMoveDoc(id, k),
  }));
  items.push({ sep: true }, { label: 'Nuova categoria…', icon: LX_FOLDER_PLUS, action: () => lxStartNewFolder(id) });
  lxOpenMenu(anchor, `Sposta «${lxDocName(d)}» in`, items);
}

function lxFolderMenu(anchor, k) {
  const order = lxFolderOrder();
  const i = order.indexOf(k);
  const items = [{ label: 'Nuovo file qui', icon: LX_FILE_PLUS, action: () => lxNewFile(k) }];
  if (k) items.push(
    { label: 'Rinomina', icon: LX_PENCIL, action: () => lxStartFolderRename(k) },
    { label: 'Sposta su', icon: LX_UP, disabled: i <= 0, action: () => lxReorderFolder(k, i - 1) },
    { label: 'Sposta giù', icon: LX_DOWN, disabled: i < 0 || i >= order.length - 1, action: () => lxReorderFolder(k, i + 1) },
    { sep: true },
    { label: 'Elimina la categoria', icon: LX_TRASH, danger: true, action: () => lxDeleteFolder(k) },
  );
  lxOpenMenu(anchor, k || LX_OTHER, items);
}

// ── Trascinamento: file in un'altra categoria, categorie in un altro ordine ──
const lxNavList = document.getElementById('lx-nav-list');
function lxDropTarget(e) {
  const drag = lx.dragging;
  const g = drag && e.target.closest ? e.target.closest('.lx-nav-group:not(.is-new)') : null;
  if (!g) return null;
  const k = g.dataset.group;
  if (drag.type === 'doc') {
    const d = lx.remote.find(x => x.id === drag.id);
    return d && lxFolderOf(d) !== k ? { g, k } : null;
  }
  if (!k || k === drag.key) return null;
  const r = g.getBoundingClientRect();
  return { g, k, after: e.clientY > r.top + Math.min(r.height, 60) / 2 };
}
function lxClearDrop() {
  lxNavList.querySelectorAll('.is-drop, .drop-before, .drop-after')
    .forEach(x => x.classList.remove('is-drop', 'drop-before', 'drop-after'));
}
lxNavList.addEventListener('dragover', e => {
  const t = lxDropTarget(e);
  lxClearDrop();
  if (!t) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  t.g.classList.add(lx.dragging.type === 'doc' ? 'is-drop' : t.after ? 'drop-after' : 'drop-before');
});
lxNavList.addEventListener('dragleave', e => { if (!lxNavList.contains(e.relatedTarget)) lxClearDrop(); });
lxNavList.addEventListener('drop', e => {
  const t = lxDropTarget(e);
  lxClearDrop();
  const drag = lx.dragging;
  if (!t || !drag) return;
  e.preventDefault();
  lx.dragging = null;   // l'elenco si può ridisegnare di nuovo
  if (drag.type === 'doc') { lxMoveDoc(drag.id, t.k); return; }
  const order = lxFolderOrder().filter(x => x !== drag.key);
  order.splice(order.indexOf(t.k) + (t.after ? 1 : 0), 0, drag.key);
  lxCommitFolders(order, [], `Categoria «${drag.key}» spostata.`);
});
lxNavList.addEventListener('dragend', () => {
  if (!lx.dragging) return;
  lx.dragging = null;
  lxClearDrop();
  lxRenderNav();
});

const LX_COPY = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const LX_PENCIL = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';

// Rinomina nell'elenco: il nome si scrive direttamente al posto del titolo
function lxStartRename(id) {
  const d = lx.remote.find(x => x.id === id);
  const item = document.querySelector(`.lx-nav-item[data-id="${id}"]`);
  if (!d || !item || fb.state !== 'ready') return;
  const title = item.querySelector('.lx-nav-item-title');
  const input = document.createElement('input');
  input.className = 'lx-nav-rename';
  input.value = d.name || d.title || '';
  input.setAttribute('aria-label', 'Nuovo nome del file');
  title.replaceWith(input);
  item.classList.add('is-renaming');
  item.removeAttribute('draggable');   // altrimenti col mouse non si seleziona il testo
  lx.renaming = id;   // finché si scrive, l'elenco non viene ridisegnato
  input.focus();
  input.select();
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    lx.renaming = null;
    const val = input.value.trim();
    if (save && val && val !== (d.name || d.title)) lxRename(id, val);
    else lxRenderNav();
  };
  input.addEventListener('keydown', e => {
    e.stopPropagation();   // Esc annulla la rinomina senza chiudere l'editor
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', e => e.stopPropagation());
}

async function lxRename(id, name) {
  const d = lx.remote.find(x => x.id === id);
  if (d) d.name = name;                                   // subito nell'elenco
  if (id === lx.currentId && lx.meta) lx.meta.name = name; // i salvataggi successivi lo mantengono
  lxRenderNav();
  try {
    await fb.mods.setDoc(fb.mods.doc(fb.db, FB_COLLECTION, id), { name }, { merge: true });
    lxStatus(`File rinominato in «${name}».`, 'ok');
  } catch (e) {
    lxStatus('Rinomina non riuscita: ' + (e && e.message ? e.message : e), 'warn');
  }
}

function lxBindImport() {
  const b = document.getElementById('lx-import');
  if (b) b.addEventListener('click', () => { b.disabled = true; lxImportLegacy(); });
}

function lxSetNav(open, remember = true) {
  lxEl.classList.toggle('lx-nav-closed', !open);
  document.getElementById('lx-nav-toggle').classList.toggle('active', open);
  if (remember && !lxMobile()) { try { localStorage.setItem(LX_NAV_KEY, open ? 'open' : 'closed'); } catch (e) { /* ignora */ } }
  if (lx.cm) setTimeout(() => lx.cm.refresh(), 260);
}

// ── Editor di codice ───────────────────────────────────────────────
// Crea l'editor la prima volta (CodeMirror se disponibile, altrimenti una textarea)
function lxEnsureEditor(cmAvailable) {
  if (lx.cm || lx.textarea) return;
  const host = document.getElementById('lx-code');
  const keys = {
    'Ctrl-Enter': () => lxCompile(), 'Cmd-Enter': () => lxCompile(),
    'Ctrl-S': () => lxSave(), 'Cmd-S': () => lxSave(),
  };
  if (cmAvailable && window.CodeMirror) {
    lx.cm = window.CodeMirror(host, {
      mode: 'stex', theme: 'galileo',
      lineNumbers: true, lineWrapping: true,
      matchBrackets: true, autoCloseBrackets: true, styleActiveLine: true,
      indentUnit: 2, tabSize: 2, extraKeys: keys,
    });
    lx.cm.on('cursorActivity', lxUpdatePos);
  } else {
    const ta = document.createElement('textarea');
    ta.className = 'lx-textarea';
    ta.spellcheck = false;
    ta.addEventListener('input', () => {
      if (!lxHasDoc()) return;
      lx.files[lx.active].content = ta.value;
      lxOnChange(lx.active);
    });
    ta.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'Enter') { e.preventDefault(); lxCompile(); }
      if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); lxSave(); }
    });
    host.appendChild(ta);
    lx.textarea = ta;
    lxStatus('Editor semplice: l\'evidenziazione del codice non è disponibile senza connessione.', 'warn');
  }
}

// Ogni modifica: segna la scheda, e se la verifica è già salvata la salva dopo una breve pausa
function lxOnChange(i) {
  lx.pristine = null;
  if (!lx.edited[i]) { lx.edited[i] = true; lxRenderTabs(); }
  lx.dirty = true;
  lx.version++;
  lxRenderSaveState();
  if (lx.currentId && fb.state === 'ready') {
    clearTimeout(lx.saveTimer);
    lx.saveTimer = setTimeout(() => lxSave(true), 1200);
  }
  // un \includegraphics aggiunto o tolto aggiorna l'elenco delle immagini
  clearTimeout(lx.imagesTimer);
  lx.imagesTimer = setTimeout(lxRefreshImages, 700);
}

// Carica un insieme di file nell'editor (verifica generata o salvata)
function lxSetFiles(files, meta, id = null, assets = []) {
  lx.pristine = null;
  if (!id || id !== lx.assetsLoading) lx.assetsLoading = null;
  lx.files = files.map(f => ({ name: f.name, content: f.content }));
  lx.edited = lx.files.map(() => false);
  lx.meta = { ...meta };
  lx.currentId = id;
  lx.dirty = false;
  lx.images = [];
  lx.imagesKey = null;
  lx.activeImage = null;
  lx.assets = assets;
  lx.removedAssets = new Set();
  if (lx.cm) lx.docs = lx.files.map((f, i) => lxBindDoc(window.CodeMirror.Doc(f.content, 'stex'), i));
  lxRefreshView();
  lxShow(0);
  lxRefreshImages();
}

function lxClearDoc() {
  clearTimeout(lx.saveTimer);
  lx.pristine = null;
  lx.assetsLoading = null;
  lx.files = []; lx.docs = []; lx.edited = [];
  lx.currentId = null; lx.meta = null; lx.dirty = false;
  lx.images = []; lx.imagesKey = null; lx.activeImage = null;
  lx.assets = []; lx.removedAssets = new Set();
  document.getElementById('lx-img-view').classList.add('hidden');
  if (lx.cm) lx.cm.swapDoc(window.CodeMirror.Doc('', 'stex'));
  if (lx.textarea) lx.textarea.value = '';
  lxResetPdf();
  lxRefreshView();
}

// Aggiorna pulsanti, schede, stato di salvataggio e barra laterale
function lxRefreshView() {
  const has = lxHasDoc();
  lxEl.classList.toggle('lx-nodoc', !has);
  for (const id of ['lx-save', 'lx-download', 'lx-overleaf']) document.getElementById(id).disabled = !has;
  document.getElementById('lx-compile').disabled = !has || lx.compiling;
  document.getElementById('lx-regen').disabled = !state.selected.size;
  lxRenderSaveState();
  lxRenderTabs();
  lxRenderNav();
  lxUpdatePos();
  exEditRefreshFoot();   // lo stato del database vale anche per la modifica degli esercizi
}

// Genera i file dagli esercizi selezionati in "Crea verifica"
function lxGenerateFromSelection() {
  const chosen = [...state.selected].map(id => EXERCISES.find(e => e.id === id)).filter(Boolean);
  const meta = {
    title: document.getElementById('vf-title').value.trim() || 'Verifica',
    subtitle: document.getElementById('vf-subtitle').value.trim(),
    classe: document.getElementById('vf-classe').value.trim(),
    tipo: currentTipo(),
    exCount: chosen.length,
    ...verificaArgomento(chosen),
  };
  lxSetFiles(buildVerificaFiles(), meta, null);
  lxResetPdf();
  lxStatus('File generati dagli esercizi selezionati. Premi Salva per conservare la verifica nell\'elenco.');
}

// Clic sullo spazio vuoto dei file salvati: il file aperto si chiude (si salva prima, se serve)
async function lxCloseDoc() {
  if (!lxHasDoc() || !(await lxConfirmLeave())) return;
  if (lx.currentId && lx.dirty && fb.state === 'ready') lxSave(true);   // il contenuto viene letto subito
  lxClearDoc();
  lxStatus('Nessun file aperto: scegli un file salvato oppure creane uno nuovo.');
}
let lxNavBusy = false;   // al momento del clic era aperto un menu o si scriveva un nome
document.addEventListener('pointerdown', () => { lxNavBusy = !!(lxMenuEl || lx.renaming || lx.renamingFile); }, true);
document.querySelector('#lx-nav .lx-nav-saved').addEventListener('click', e => {
  if (lxNavBusy || e.target.closest('button, input, a, [role="button"], .lx-nav-item, .lx-nav-group-bar, .lx-nav-notice, .lx-nav-foot, .lx-nav-search, .lx-menu')) return;
  lxCloseDoc();
});

async function lxOpenDoc(id) {
  if (id === lx.currentId) { if (lxMobile()) lxSetNav(false, false); return; }
  if (!lx.remote.some(x => x.id === id)) return;
  if (!(await lxConfirmLeave())) return;
  const d = lx.remote.find(x => x.id === id);   // riletto dopo la risposta: può essere cambiato
  if (!d) { lxStatus('Questo file non è più nel database.', 'warn'); return; }
  if (lx.currentId && lx.dirty) lxSave(true);   // il contenuto viene letto subito, prima di cambiare verifica
  const { files, id: _id, created, updated, owner, ...meta } = d;
  lx.assetsLoading = d.id;   // finché le immagini importate non arrivano, non si cercano nel sito
  lxSetFiles(files, meta, d.id);
  lxResetPdf();
  lxStatus(`Aperta «${d.name || d.title || 'Senza titolo'}» (salvata il ${new Date(d.updated || d.created).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}).`);
  lx.assetsReady = lxLoadAssets(d.id);   // immagini importate, salvate a parte
  if (lxMobile()) lxSetNav(false, false);
}

// Nome della copia: «Copia di X», poi «Copia 2 di X»… senza accumulare «Copia di Copia di».
// «Copia» sta all'inizio perché nell'elenco la fine dei nomi lunghi viene tagliata.
function lxCopyName(name) {
  const base = name.replace(/^Copia(?: \d+)? di /, '');
  const taken = new Set(lx.remote.map(x => x.name || x.title));
  let copy = `Copia di ${base}`;
  for (let n = 2; taken.has(copy); n++) copy = `Copia ${n} di ${base}`;
  return copy;
}

// Duplica una verifica salvata, immagini importate comprese. Le immagini si copiano per prime
// e la verifica per ultima: nell'elenco compare solo quando la copia è completa.
async function lxDuplicateDoc(id) {
  if (fb.state !== 'ready' || lx.duplicating.has(id) || !lx.remote.some(x => x.id === id)) return;
  lx.duplicating.add(id);
  lxRenderNav();
  const { collection, doc, query, where, getDocsFromServer, setDoc, deleteDoc } = fb.mods;
  const uid = fb.user.uid;
  const copied = [];
  try {
    lxStatus('Duplicazione in corso…');
    // se un salvataggio di questa verifica è in corso si aspetta che finisca, immagini comprese
    while (lx.savingId === id) await new Promise(r => setTimeout(r, 100));
    // se è la verifica aperta, la copia parte dalle ultime modifiche
    if (id === lx.currentId && lx.dirty && !(await lxSave(true))) return;   // il motivo è già nella barra di stato
    const d = lx.remote.find(x => x.id === id);
    if (!d) { lxStatus('Questo file non è più nel database.', 'warn'); return; }
    let images = [], unreadable = false;
    try {
      // dal server: senza rete la memoria locale risponderebbe «nessuna immagine»
      images = (await getDocsFromServer(query(collection(fb.db, FB_COLLECTION, id, 'file'), where('owner', '==', uid)))).docs;
    } catch (e) {
      if (!e || e.code !== 'permission-denied') throw e;
      unreadable = true;   // regole non aggiornate
    }
    const ref = doc(collection(fb.db, FB_COLLECTION));
    for (const f of images) {
      const target = doc(fb.db, FB_COLLECTION, ref.id, 'file', f.id);
      await setDoc(target, f.data());
      copied.push(target);
    }
    const name = lxCopyName(d.name || d.title || 'Senza titolo');
    const { id: _id, ...data } = d;
    const now = Date.now();
    await setDoc(ref, fbClean({ ...data, owner: uid, name, created: now, updated: now }));
    copied.length = 0;   // la copia è completa: non c'è più niente da ripulire
    lx.collapsed.delete(lxFolderOf(d));
    lxStatus(`Creata la copia «${name}».` + (unreadable
      ? ' Eventuali immagini importate non sono state copiate: aggiorna le regole di Firestore con il file firestore.rules.' : ''),
      unreadable ? 'warn' : 'ok');
    lxRenderNav();
    const item = document.querySelector(`.lx-nav-item[data-id="${ref.id}"]`);
    if (item) item.scrollIntoView({ block: 'nearest' });
  } catch (e) {
    for (const target of copied) { try { await deleteDoc(target); } catch (err) { /* resta un'immagine non collegata */ } }
    lxStatus('Duplicazione non riuscita: ' + (e && e.message ? e.message : e), 'warn');
  } finally {
    lx.duplicating.delete(id);
    lxRenderNav();
  }
}

async function lxDeleteDoc(id) {
  const d = lx.remote.find(x => x.id === id);
  if (!d || fb.state !== 'ready') return;
  if (!(await askModal({
    title: 'Eliminare questo file?',
    text: `«${d.name || d.title || 'Senza titolo'}» viene eliminata dal database, immagini importate comprese. L'operazione non si può annullare.`,
    ok: 'Elimina', danger: true,
  }))) return;
  if (fb.state !== 'ready') { lxStatus(fbSaveBlocker(), 'warn'); return; }
  if (id === lx.currentId) lxClearDoc();
  try {
    // prima le immagini importate (Firestore non le elimina da solo insieme alla verifica)
    const { collection, query, where, getDocs, deleteDoc } = fb.mods;
    try {
      const snap = await getDocs(query(collection(fb.db, FB_COLLECTION, id, 'file'), where('owner', '==', fb.user.uid)));
      for (const f of snap.docs) await deleteDoc(f.ref);
    } catch (e) { /* regole non aggiornate: nessuna immagine leggibile da eliminare */ }
    await deleteDoc(fb.mods.doc(fb.db, FB_COLLECTION, id));
    lxStatus('Verifica eliminata dal database.');
  } catch (e) {
    lxStatus('Eliminazione non riuscita: ' + (e && e.message ? e.message : e), 'warn');
  }
}

const LX_IMG_ICON = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>';

const LX_DOC_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
const LX_FOLDER_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';

// Parte alta della barra laterale: i file della verifica aperta (.tex e immagini)
function lxRenderTabs() {
  const box = document.getElementById('lx-tabs');
  if (lx.renamingFile) return;   // si aggiorna quando la rinomina è finita
  const images = lx.images || [];
  document.getElementById('lx-files-count').textContent = lxHasDoc() ? lx.files.length + images.length : 0;
  if (!lxHasDoc()) {
    box.innerHTML = '<div class="lx-nav-empty">Nessun file aperto.</div>';
    document.getElementById('lx-pane-file').textContent = '';
    return;
  }
  const del = (attr, tip) => `<span class="lx-file-del" role="button" tabindex="0" ${attr} title="${tip}">${LX_TRASH}</span>`;
  const ren = '<span class="lx-file-ren" role="button" tabindex="0" data-ren-file title="Rinomina (anche con doppio clic sul nome)">' + LX_PENCIL + '</span>';
  const acts = inner => `<span class="lx-file-acts">${inner}</span>`;
  const texItems = lx.files.map((f, i) => {
    const active = !lx.activeImage && i === lx.active;
    const cls = ['lx-file', active ? 'is-active' : '', i === 0 ? 'is-main' : '', lx.edited[i] ? 'is-edited' : '']
      .filter(Boolean).join(' ');
    const tip = (i === 0 ? 'File principale' : 'Incluso dal file principale') + (lx.edited[i] ? ' · modificato' : '');
    return `<button class="${cls}" role="tab" aria-selected="${active}" data-i="${i}" title="${tip}">${LX_DOC_ICON}<span class="lx-file-name">${escHtml(f.name)}</span>${i === 0 ? '<span class="lx-file-tag">principale</span>' : ''}${acts(ren + (i === 0 ? '' : del(`data-del-file="${i}"`, 'Togli il file dalla verifica')))}<span class="lx-file-dot"></span></button>`;
  }).join('');
  // immagini: quelle importate nella verifica e quelle del sito usate nel codice (\includegraphics)
  const imgItems = images.map(im => {
    const active = lx.activeImage === im.ref;
    const name = (im.path || im.ref).replace(/^images\//, '');
    const tip = !im.path ? `Immagine non trovata: ${im.ref}` : im.local ? `Immagine importata ${im.path}` : `Immagine del sito ${im.path}`;
    const tag = !im.path ? '<span class="lx-file-tag">mancante</span>'
      : im.local ? (im.used ? '' : '<span class="lx-file-tag">non usata</span>') + acts(ren + del(`data-del-asset="${escHtml(im.path)}"`, 'Togli l\'immagine dalla verifica'))
      : '<span class="lx-file-tag">sito</span>';
    return `<button class="lx-file is-image is-sub${active ? ' is-active' : ''}${im.path ? '' : ' is-missing'}${im.local ? ' is-local' : ''}" role="tab" aria-selected="${active}" data-ref="${escHtml(im.ref)}" title="${escHtml(tip)}">${LX_IMG_ICON}<span class="lx-file-name">${escHtml(name)}</span>${tag}</button>`;
  }).join('');
  box.innerHTML = texItems + (imgItems ? `<div class="lx-file-folder">${LX_FOLDER_ICON}<span>images</span></div>` + imgItems : '');
  // un file già aperto non si ricarica (così anche il doppio clic per rinominare resta sulla stessa voce)
  box.querySelectorAll('.lx-file[data-i]').forEach(b => b.addEventListener('click', () => {
    if (lx.activeImage || +b.dataset.i !== lx.active) lxShow(+b.dataset.i);
    lxCloseNavOnMobile();
  }));
  box.querySelectorAll('.lx-file[data-ref]').forEach(b => b.addEventListener('click', () => {
    if (lx.activeImage !== b.dataset.ref) lxShowImage(b.dataset.ref);
    lxCloseNavOnMobile();
  }));
  box.querySelectorAll('[data-del-file]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); lxDeleteFile(+b.dataset.delFile); }));
  box.querySelectorAll('[data-del-asset]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); lxDeleteAsset(b.dataset.delAsset); }));
  // rinomina: matita, doppio clic sul nome oppure F2 sul file
  box.querySelectorAll('[data-ren-file]').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); lxStartFileRename(b.closest('.lx-file')); }));
  box.querySelectorAll('.lx-file[data-i], .lx-file.is-local').forEach(b => {
    b.addEventListener('dblclick', e => { e.preventDefault(); lxStartFileRename(b); });
    b.addEventListener('keydown', e => { if (e.key === 'F2') { e.preventDefault(); lxStartFileRename(b); } });
  });
  // Invio o spazio sui pulsanti interni (sono span, non button)
  box.querySelectorAll('.lx-file-acts [role="button"]').forEach(b => b.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); b.click(); }
  }));
  // nome del file aperto accanto all'etichetta "Codice"
  const cur = lx.activeImage ? (images.find(x => x.ref === lx.activeImage) || {}).path || lx.activeImage : (lx.files[lx.active] || {}).name;
  document.getElementById('lx-pane-file').textContent = cur ? ' · ' + cur : '';
}

// ── Rinomina dei file del progetto (.tex e immagini importate) ─────
// Il nome si scrive al posto di quello attuale; i riferimenti nel codice si aggiornano.
function lxStartFileRename(btn) {
  if (lx.renamingFile || !btn) return;
  // il primo clic di un doppio clic può aver ridisegnato l'elenco: si usa la voce attuale
  if (!btn.isConnected) {
    const sel = btn.dataset.ref != null ? `.lx-file[data-ref="${CSS.escape(btn.dataset.ref)}"]` : `.lx-file[data-i="${btn.dataset.i}"]`;
    btn = document.querySelector('#lx-tabs ' + sel);
    if (!btn) return;
  }
  const isImg = btn.dataset.ref != null;
  const old = isImg ? btn.dataset.ref : lx.files[+btn.dataset.i].name;
  const shown = isImg ? old.replace(/^images\//, '') : old;
  const project = lx.files;
  const box = document.createElement('div');
  box.className = 'lx-file-renaming' + (isImg ? ' is-sub' : '');
  box.innerHTML = (isImg ? LX_IMG_ICON : LX_DOC_ICON);
  const input = document.createElement('input');
  input.className = 'lx-nav-rename';
  input.value = shown;
  input.maxLength = 80;
  input.setAttribute('aria-label', 'Nuovo nome del file');
  box.appendChild(input);
  btn.replaceWith(box);
  lx.renamingFile = true;   // finché si scrive, l'elenco non viene ridisegnato
  input.focus();
  const dot = shown.lastIndexOf('.');
  input.setSelectionRange(0, dot > 0 ? dot : shown.length);   // selezionato il nome, senza estensione
  let done = false;
  const finish = save => {
    if (done) return;
    done = true;
    lx.renamingFile = false;
    const val = input.value.trim();
    if (save && val && val !== shown && lx.files === project) lxRenameProjectFile(isImg, old, val);
    else lxRenderTabs();
  };
  input.addEventListener('keydown', e => {
    e.stopPropagation();   // Esc annulla la rinomina senza chiudere l'editor
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', e => e.stopPropagation());
}

// Nome valido per LaTeX: senza accenti, spazi trasformati in _; l'estensione resta quella di prima
function lxCleanFileName(val, oldName) {
  const ext = (oldName.match(/\.[^./]+$/) || [''])[0];
  let base = val.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '_');
  if (ext && base.toLowerCase().endsWith(ext.toLowerCase())) base = base.slice(0, -ext.length);
  if (!base || !/^[A-Za-z0-9._-]+$/.test(base)) return { error: 'Nel nome usa solo lettere senza accenti, numeri, punto, trattino e trattino basso.' };
  return { name: base + ext, base, ext };
}

// Sostituisce nel file k i tratti trovati da re (dal fondo, così le posizioni restano valide)
function lxReplaceIn(k, re, fn) {
  const text = lx.cm ? lx.docs[k].getValue() : lx.files[k].content;
  const hits = [...text.matchAll(re)].map(m => ({ from: m.index, to: m.index + m[0].length, rep: fn(...m) })).filter(h => h.rep !== text.slice(h.from, h.to));
  if (!hits.length) return false;
  if (lx.cm) {
    const d = lx.docs[k];
    const run = () => { for (const h of hits.reverse()) d.replaceRange(h.rep, d.posFromIndex(h.from), d.posFromIndex(h.to)); };
    const ed = d.getEditor();
    if (ed) ed.operation(run); else run();
  } else {
    let out = text;
    for (const h of hits.reverse()) out = out.slice(0, h.from) + h.rep + out.slice(h.to);
    lx.files[k].content = out;
    if (k === lx.active && lx.textarea) lx.textarea.value = out;
  }
  lx.edited[k] = true;
  return true;
}

function lxRenameProjectFile(isImg, old, val) {
  const oldBase = old.split('/').pop();
  const c = lxCleanFileName(val, oldBase);
  if (c.error) { lxStatus(c.error, 'warn'); lxRenderTabs(); return; }
  const changed = [];
  if (isImg) {
    const a = lx.assets.find(x => x.name === old);
    if (!a) { lxRenderTabs(); return; }
    const name = 'images/' + c.name;
    if (lx.assets.some(x => x !== a && x.name.toLowerCase() === name.toLowerCase())) {
      lxStatus(`C'è già un'immagine chiamata ${c.name}.`, 'warn'); lxRenderTabs(); return;
    }
    // riferimenti nel codice che portano a questa immagine (decisi prima di rinominarla)
    const files = lxCurrentFiles();
    const hit = new Set();
    files.forEach((f, k) => {
      for (const m of f.content.matchAll(TEX_IMG_RE)) { const r = lxAssetFor(m[2].trim()); if (r && r.path === old) hit.add(k + '|' + m[2]); }
    });
    if (a.saved) lx.removedAssets.add(old);   // nel database: tolta col vecchio nome, salvata col nuovo
    lx.removedAssets.delete(name);
    a.name = name; a.dirty = true; a.saved = false;
    files.forEach((f, k) => {
      if (lxReplaceIn(k, TEX_IMG_RE, (all, head, ref, tail) => {
        if (!hit.has(k + '|' + ref)) return all;
        const r = ref.trim(), dir = r.includes('/') ? r.slice(0, r.lastIndexOf('/') + 1) : '';
        const withExt = /\.[a-z0-9]{2,4}$/i.test(r);
        return head + dir + (withExt ? c.name : c.base) + tail;
      })) changed.push(f.name);
    });
    if (lx.activeImage === old) lx.activeImage = name;
    lx.imagesKey = null;
  } else {
    const i = lx.files.findIndex(f => f.name === old);
    if (i < 0) { lxRenderTabs(); return; }
    if (lx.files.some((f, k) => k !== i && f.name.toLowerCase() === c.name.toLowerCase())) {
      lxStatus(`C'è già un file chiamato ${c.name}.`, 'warn'); lxRenderTabs(); return;
    }
    lx.files[i].name = c.name;
    lx.edited[i] = true;
    // \input{capitolo}, \usepackage{stile}, \bibliography{fonti}, \addbibresource{fonti.bib}…
    const oldStem = oldBase.replace(/\.[^.]+$/, '');
    const cmd = /(\\(?:input|include|includeonly|subfile|usepackage|RequirePackage|documentclass|LoadClass|bibliography|bibliographystyle|addbibresource|pgfplotstableread|csvautotabular|csvreader)\s*(?:\[[^\]]*\])?\s*\{)([^{}]*)(\})/g;
    lx.files.forEach((f, k) => {
      if (lxReplaceIn(k, cmd, (all, head, list, tail) => head + list.split(',').map(x => {
        const t = x.trim();
        return t === oldBase ? x.replace(t, c.name) : t === oldStem ? x.replace(t, c.base) : x;
      }).join(',') + tail)) changed.push(f.name);
    });
  }
  const shownOld = isImg ? oldBase : old;
  lxStatus(`Rinominato ${shownOld} in ${c.name}.` + (changed.length ? ` Aggiornati i riferimenti in ${[...new Set(changed)].join(', ')}.` : ''), 'ok');
  if (isImg) for (const im of lx.images || []) if (im.ref === old) { im.ref = 'images/' + c.name; im.path = im.ref; }
  lxMarkProjectChanged();
  if (isImg && lx.activeImage === 'images/' + c.name) lxShowImage(lx.activeImage);   // nome aggiornato anche nell'anteprima
}

function lxCloseNavOnMobile() { if (lxMobile()) lxSetNav(false, false); }

// Elenco delle immagini usate: si aggiorna quando cambiano gli \includegraphics nel codice
async function lxRefreshImages() {
  if (!lxHasDoc()) { lx.images = []; lxRenderTabs(); return; }
  // immagini importate non ancora pronte (lettura dal database o importazione in corso):
  // cercarle ora nel sito darebbe solo richieste inutili (404); l'elenco si aggiorna dopo
  if (lx.importing || (lx.assetsLoading && lx.assetsLoading === lx.currentId)) return;
  const refs = texImageRefs(lxCurrentFiles());
  const key = refs.join('\n') + '|' + lx.assets.map(a => a.name + ':' + a.bytes.length).join('\n');
  if (key === lx.imagesKey) return;
  lx.imagesKey = key;
  const found = await Promise.all(refs.map(lxResolveImage));
  if (key !== lx.imagesKey) return;   // nel frattempo il codice è cambiato di nuovo
  const used = new Set(found.filter(f => f && f.local).map(f => f.path));
  // prima le immagini importate (tutte), poi quelle del sito o mancanti citate nel codice
  lx.images = [
    ...lx.assets.map(a => ({ ref: a.name, path: a.name, size: a.bytes.length, local: true, used: used.has(a.name) })),
    ...refs.map((ref, i) => ({ ref, f: found[i] })).filter(x => !(x.f && x.f.local))
      .map(x => ({ ref: x.ref, path: x.f ? x.f.path : null, size: x.f ? x.f.bytes.length : 0, local: false })),
  ];
  if (lx.activeImage && !lx.images.some(x => x.ref === lx.activeImage)) { lxShow(lx.active); return; }
  lxRenderTabs();
}

function lxShowImage(ref) {
  const im = (lx.images || []).find(x => x.ref === ref);
  if (!im) return;
  lx.activeImage = ref;
  const view = document.getElementById('lx-img-view');
  const kb = im.size >= 1024 * 1024 ? (im.size / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(im.size / 1024)) + ' KB';
  if (im.path) {
    const code = `\\includegraphics[width=0.5\\linewidth]{${im.path}}`;
    // immagine importata: si mostra dai dati in memoria; immagine del sito: dal suo indirizzo
    if (lx.imgUrl) { URL.revokeObjectURL(lx.imgUrl); lx.imgUrl = null; }
    let src = encodeURI(im.path);
    if (im.local) {
      const a = lx.assets.find(x => x.name === im.path);
      lx.imgUrl = URL.createObjectURL(new Blob([a.bytes], { type: a.type || 'image/png' }));
      src = lx.imgUrl;
    }
    const where = im.local ? (im.used ? 'importata nella verifica' : 'importata, non ancora usata nel codice') : 'cartella del sito';
    view.innerHTML = `
      <div class="lx-img-stage"><img id="lx-img-el" src="${escHtml(src)}" alt="${escHtml(im.path)}"/></div>
      <div class="lx-img-info">
        <div class="lx-img-name">${escHtml(im.path)}</div>
        <div class="lx-img-meta"><span id="lx-img-dim">…</span> · ${kb} · ${where}${im.local ? '' : ` · nel codice: <code>${escHtml(im.ref)}</code>`}</div>
        <div class="lx-img-code">
          <code id="lx-img-snippet">${escHtml(code)}</code>
          <button class="lx-nav-link" id="lx-img-copy" title="Copia il comando da incollare nel codice">Copia</button>
        </div>
      </div>`;
    const img = document.getElementById('lx-img-el');
    const setDim = () => {
      document.getElementById('lx-img-dim').textContent = `${img.naturalWidth} × ${img.naturalHeight} px`;
      document.getElementById('lx-status-pos').textContent = `Immagine ${img.naturalWidth} × ${img.naturalHeight} px`;
    };
    if (img.complete && img.naturalWidth) setDim(); else img.addEventListener('load', setDim);
    document.getElementById('lx-img-copy').addEventListener('click', async e => {
      try { await navigator.clipboard.writeText(code); e.target.textContent = 'Copiato ✓'; }
      catch (err) { window.getSelection().selectAllChildren(document.getElementById('lx-img-snippet')); e.target.textContent = 'Premi Ctrl+C'; }
      setTimeout(() => { e.target.textContent = 'Copia'; }, 1600);
    });
  } else {
    view.innerHTML = `
      <div class="lx-code-empty lx-img-missing">
        ${LX_IMG_ICON.replace(/width="13" height="13"/, 'width="34" height="34"')}
        <h3>Immagine non trovata</h3>
        <p>Il codice usa <code>${escHtml(im.ref)}</code>, ma nella cartella <code>images/</code> del sito non c'è un file con questo nome. Aggiungi l'immagine nella cartella oppure correggi il nome nel codice.</p>
      </div>`;
    document.getElementById('lx-status-pos').textContent = '';
  }
  view.classList.remove('hidden');
  lxRenderTabs();
}

function lxShow(i) {
  if (!lxHasDoc()) return;
  lx.active = Math.min(i, lx.files.length - 1);
  lx.activeImage = null;
  document.getElementById('lx-img-view').classList.add('hidden');
  if (lx.cm) {
    lx.cm.swapDoc(lx.docs[lx.active]);
    lx.cm.refresh();
    lx.cm.focus();
  } else if (lx.textarea) {
    lx.textarea.value = lx.files[lx.active].content;
    lx.textarea.focus();
  }
  lxRenderTabs();
  lxUpdatePos();
}

// Contenuto attuale di tutti i file (comprese le modifiche fatte nell'editor)
function lxCurrentFiles() {
  return lx.files.map((f, i) => ({ name: f.name, content: lx.cm ? lx.docs[i].getValue() : f.content }));
}

// Un unico documento: gli \input dei file del progetto vengono sostituiti dal loro contenuto
function lxMerge(files) {
  let main = files[0].content;
  for (const f of files.slice(1)) {
    const base = f.name.replace(/\.tex$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    main = main.replace(new RegExp(`\\\\input\\{${base}(\\.tex)?\\}`, 'g'), () => f.content.trim());
  }
  return main;
}

// Apre l'editor. fromSelection = true quando si arriva dal pannello "Crea verifica"
async function openLatexEditor(fromSelection = false) {
  lxEl.classList.remove('hidden');
  document.body.classList.add('lx-open');
  document.getElementById('lx-back-label').textContent = state.selectMode ? 'Torna alla verifica' : 'Torna agli esercizi';
  try {
    const s = localStorage.getItem('gh-lx-split');
    if (s) lxEl.style.setProperty('--lx-split', s);
  } catch (e) { /* preferenza non disponibile */ }
  let navOpen = true;
  try { navOpen = localStorage.getItem(LX_NAV_KEY) !== 'closed'; } catch (e) { /* ignora */ }
  lxSetNav(lxMobile() ? (!fromSelection && !lxHasDoc()) : navOpen, false);

  lxStatus('Caricamento dell\'editor…');
  fbInit();   // collegamento al database in parallelo al caricamento dell'editor
  const ok = await lxLoadCodeMirror();
  lxEnsureEditor(ok);

  if (fromSelection && state.selected.size) {
    if (lxHasDoc() && !lx.currentId && lxAnyEdited()) {
      // verifica modificata ma non salvata: resta com'è finché non si preme "Rigenera"
      lxRefreshView();
      lxShow(lx.active);
      lxStatus('Riaperte le modifiche non salvate. Premi ⟳ per rigenerare dagli esercizi selezionati.', 'warn');
    } else {
      if (lx.currentId && lx.dirty) lxSave(true);
      lxGenerateFromSelection();
    }
    try { saveCurrentToHistory(); } catch (err) { console.error('Storico non salvato:', err); }
  } else {
    lxRefreshView();
    if (lxHasDoc()) {
      lxShow(lx.active);
      lxStatus(lx.currentId ? 'Verifica salvata aperta.' : 'Verifica non ancora salvata: premi Salva per conservarla.', lx.currentId ? '' : 'warn');
    } else {
      lxStatus(fb.state === 'ready' && lx.remote.length
        ? 'Scegli un file salvato nella barra a sinistra.'
        : (fbSaveBlocker() || 'Nessuna verifica salvata.'));
    }
  }
}

function closeLatexEditor() {
  if (lx.currentId && lx.dirty) lxSave(true);
  lxEl.classList.add('hidden');
  document.body.classList.remove('lx-open');
}

function safeFileName(s) {
  return (s || 'verifica').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'verifica';
}

// Le immagini importate del file appena aperto arrivano dal database un attimo dopo il codice
async function lxWaitAssets() {
  if (lx.assetsLoading && lx.assetsLoading === lx.currentId && lx.assetsReady) await lx.assetsReady;
}

async function lxDownload() {
  if (!lxHasDoc()) return;
  lxStatus('Preparazione dello .zip con le figure…');
  const id = lx.currentId;
  await lxWaitAssets();
  if (lx.currentId !== id) return;
  const r = await downloadZipWithImages(lxCurrentFiles(), safeFileName(lx.meta && (lx.meta.name || lx.meta.title)) + '.zip',
    lxResolveImage, lxAssetImages());
  if (r.missing.length) lxStatus(`Archivio .zip scaricato, ma mancano figure non trovate nel sito: ${r.missing.join(', ')}.`, 'warn');
  else lxStatus(`Archivio .zip scaricato${r.images ? ` con ${r.images === 1 ? '1 figura' : r.images + ' figure'} nella cartella images/` : ''}.`, 'ok');
}

function lxResetPdf() {
  lx.compiling = false;
  lx.posted = false;
  clearTimeout(lx.compileTimer);
  document.getElementById('lx-loading').classList.add('hidden');
  const fr = document.getElementById('lx-pdf-frame');
  fr.classList.add('hidden');
  fr.src = 'about:blank';
  document.getElementById('lx-pdf-empty').classList.remove('hidden');
  document.getElementById('lx-compile').disabled = !lxHasDoc();
}

async function lxCompile() {
  if (!lxHasDoc() || lx.compiling) return;
  lx.compiling = true;
  document.getElementById('lx-compile').disabled = true;
  document.getElementById('lx-pdf-empty').classList.add('hidden');
  document.getElementById('lx-loading').classList.remove('hidden');

  // Compilando si salva anche la verifica (se c'è il collegamento al database)
  lx.compileSaved = false;
  if (fb.state === 'ready' && (!lx.currentId || lx.dirty || lx.removedAssets.size || lx.assets.some(a => a.dirty))) {
    lx.compileSaved = true;
    lxSave(true);   // legge i file subito; il salvataggio prosegue insieme alla compilazione
  }

  // Le figure vengono inviate come PDF di solo testo (solo nella copia inviata, non nei file)
  let prepared;
  try {
    if (texImageRefs(lxCurrentFiles()).length) lxStatus('Preparazione delle figure…');
    await lxWaitAssets();
    prepared = await filesForOnlineCompile(lxCurrentFiles(), lxResolveImage);
  } catch (e) {
    prepared = { files: lxCurrentFiles(), images: 0, missing: [] };
  }
  if (!lx.compiling) return;   // nel frattempo è stata aperta un'altra verifica
  if (prepared.tooLarge) {
    // TeXLive.net risponderebbe «Form data too large» (pagina bianca): meglio non inviare
    lx.compiling = false;
    document.getElementById('lx-loading').classList.add('hidden');
    document.getElementById('lx-compile').disabled = !lxHasDoc();
    if (document.getElementById('lx-pdf-frame').classList.contains('hidden')) document.getElementById('lx-pdf-empty').classList.remove('hidden');
    lxStatus(`Documento troppo grande per la compilazione online (${(prepared.size / 1048576).toFixed(1).replace('.', ',')} MB anche con le figure ridotte; il limite è circa 0,9 MB). `
      + 'Riduci il numero o la dimensione delle immagini, oppure scarica il progetto (.zip) e compilalo con Overleaf o in locale.', 'warn');
    return;
  }
  const [main, ...rest] = prepared.files;
  const fields = [['filename[]', 'document.tex'], ['filecontents[]', main.content]];
  for (const f of rest) fields.push(['filename[]', f.name], ['filecontents[]', f.content]);
  fields.push(['engine', 'pdflatex'], ['return', 'pdfjs']);

  lx.compileMissing = prepared.missing;
  lx.compileReduced = prepared.reduced;
  document.getElementById('lx-pdf-frame').classList.remove('hidden');
  lxStatus('Compilazione in corso su TeXLive.net…');
  lx.posted = true;
  postForm(LX_COMPILER, 'lx-pdf-frame', fields, true);
  // se il servizio non risponde, riabilita comunque il pulsante
  clearTimeout(lx.compileTimer);
  lx.compileTimer = setTimeout(() => lxCompileDone(true), 60000);
}

function lxCompileDone(timedOut = false) {
  if (!lx.compiling || !lx.posted) return;
  lx.compiling = false;
  lx.posted = false;
  clearTimeout(lx.compileTimer);
  document.getElementById('lx-loading').classList.add('hidden');
  document.getElementById('lx-compile').disabled = !lxHasDoc();
  if (timedOut) { lxStatus('Il servizio di compilazione non ha risposto: riprova tra poco.', 'warn'); return; }
  const missing = lx.compileMissing || [];
  // salvataggio fatto insieme alla compilazione, oppure il motivo per cui non è possibile
  const notSaved = (!lx.currentId || lx.dirty) && fbSaveBlocker();
  lxStatus(`Compilato alle ${hhmm()}${lx.compileSaved ? ' e salvato nel database' : ''}. Se al posto del PDF compare il log, il documento contiene un errore.`
    + (lx.compileReduced ? ' Le figure sono state ridotte di risoluzione per rientrare nel limite del servizio online (i file originali non cambiano).' : '')
    + (missing.length ? ` Figure non trovate (al loro posto c'è un riquadro): ${missing.join(', ')}.` : '')
    + (notSaved ? ` Non salvata: ${notSaved}` : ''),
    missing.length || notSaved ? 'warn' : 'ok');
}

// il caricamento della pagina vuota (azzeramento) non conta: solo la risposta del servizio
document.getElementById('lx-pdf-frame').addEventListener('load', () => lxCompileDone());
document.getElementById('vf-editor').addEventListener('click', () => openLatexEditor(true));
document.getElementById('btn-editor').addEventListener('click', () => openLatexEditor(false));
document.getElementById('lx-close').addEventListener('click', closeLatexEditor);
document.getElementById('lx-compile').addEventListener('click', lxCompile);
document.getElementById('lx-save').addEventListener('click', () => lxSave());
document.getElementById('lx-download').addEventListener('click', lxDownload);
document.getElementById('lx-overleaf').addEventListener('click', () => {
  if (!lxHasDoc()) return;
  const tex = lxMerge(lxCurrentFiles());
  openInOverleaf(tex, lx.meta && (lx.meta.name || lx.meta.title));
  const note = overleafImagesNote(tex);
  if (note) lxStatus(note, 'warn');
});
document.getElementById('lx-nav-toggle').addEventListener('click', () =>
  lxSetNav(lxEl.classList.contains('lx-nav-closed')));
document.getElementById('lx-nav-search').addEventListener('input', e => {
  lx.navFilter = e.target.value;
  lxRenderNav();
});
// Importazione di file nel progetto: pulsante «Importa» o trascinamento sulla parte dei file
const lxFilesInput = document.getElementById('lx-files-input');
document.getElementById('lx-files-import').addEventListener('click', () => lxFilesInput.click());
lxFilesInput.addEventListener('change', async () => {
  const files = [...lxFilesInput.files];
  lxFilesInput.value = '';   // permette di reimportare lo stesso file
  if (files.length) await lxImportFiles(files);
});
document.getElementById('lx-new-file').addEventListener('click', () => lxNewFile(''));
document.getElementById('lx-new-folder').addEventListener('click', () => lxStartNewFolder());
const lxFilesSection = document.querySelector('.lx-nav-files');
lxFilesSection.addEventListener('dragover', e => {
  if (![...e.dataTransfer.types].includes('Files')) return;
  e.preventDefault();
  lxFilesSection.classList.add('is-drop');
});
lxFilesSection.addEventListener('dragleave', e => {
  if (!lxFilesSection.contains(e.relatedTarget)) lxFilesSection.classList.remove('is-drop');
});
lxFilesSection.addEventListener('drop', async e => {
  e.preventDefault();
  lxFilesSection.classList.remove('is-drop');
  const files = [...e.dataTransfer.files];
  if (files.length) await lxImportFiles(files);
});

document.getElementById('lx-regen').addEventListener('click', async () => {
  if (!state.selected.size) return;
  if (lxHasDoc() && (lx.currentId || lxAnyEdited())) {
    const project = lx.files;
    if (!(await askModal({
      title: 'Rigenerare la verifica?',
      text: lx.currentId
        ? `Il contenuto salvato di «${lx.meta.name || lx.meta.title}» viene sostituito con quello generato dagli esercizi selezionati in «Crea verifica».`
        : 'I file vengono rigenerati dagli esercizi selezionati in «Crea verifica». Le modifiche fatte nell\'editor vanno perse.',
      ok: 'Rigenera', danger: true,
    }))) return;
    if (lx.files !== project) return;   // nel frattempo la verifica aperta è cambiata
  }
  // restano l'identità della verifica salvata, il nome nell'elenco e le immagini importate
  const keepId = lx.currentId;
  const keepName = lx.meta && lx.meta.name;
  const keepAssets = lx.assets, keepRemoved = lx.removedAssets;
  lxGenerateFromSelection();
  lx.assets = keepAssets;
  lx.removedAssets = keepRemoved;
  if (keepName) lx.meta.name = keepName;
  lx.imagesKey = null;
  lxRefreshImages();
  if (keepId) { lx.currentId = keepId; lxSave(); }   // aggiorna la verifica salvata, senza crearne un'altra
});

// Divisore trascinabile fra codice e PDF
document.getElementById('lx-split').addEventListener('pointerdown', e => {
  e.preventDefault();
  const body = document.getElementById('lx-body');
  document.body.classList.add('lx-resizing');
  const move = ev => {
    const r = body.getBoundingClientRect();
    const pct = Math.min(80, Math.max(20, ((ev.clientX - r.left) / r.width) * 100));
    lxEl.style.setProperty('--lx-split', pct.toFixed(1) + '%');
  };
  const up = () => {
    document.body.classList.remove('lx-resizing');
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    try { localStorage.setItem('gh-lx-split', lxEl.style.getPropertyValue('--lx-split')); } catch (err) { /* ignora */ }
    if (lx.cm) lx.cm.refresh();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
});

// Esc chiude l'editor (prima degli altri gestori, che altrimenti chiuderebbero anche la verifica)
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && lxIsOpen()) {
    if (e.target.classList && e.target.classList.contains('lx-nav-rename')) return;   // Esc annulla solo la rinomina
    e.stopImmediatePropagation();
    closeLatexEditor();
  }
}, true);

// Chiudendo la pagina con modifiche non ancora arrivate al database: si avvia il salvataggio
// e il browser chiede conferma, così c'è il tempo di completarlo (o di salvare a mano)
window.addEventListener('beforeunload', e => {
  const pending = lx.currentId && (lx.dirty || lx.savingId);
  if (pending && fb.state === 'ready' && !lx.savingId) lxSave(true);
  if (pending || (lxHasDoc() && !lx.currentId && lxAnyEdited())) { e.preventDefault(); e.returnValue = ''; }
});

// Esc esce dalla modalità verifica (se aperta e nessuna modale sopra)
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && state.selectMode && overlay.classList.contains('hidden')) {
    setSelectMode(false);
  }
});

// ── Modifica degli esercizi nell'hub ───────────────────────────────
// La matita nella finestra dell'esercizio mostra il sorgente LaTeX di testo, soluzione e
// spiegazione con l'anteprima accanto. Le modifiche si salvano nel database (raccolta
// "esercizi", un documento per codice) e sostituiscono il testo dei file .tex in tutto l'hub:
// schede, finestra dell'esercizio e verifiche generate. I file .tex non vengono toccati.
const FB_EX_COLLECTION = 'esercizi';
const EX_FIELDS = ['text', 'solution', 'explanation'];
const exByCode = new Map(EXERCISES.map(e => [e.code, e]));
const exOverrides = new Map();   // codice → modifica salvata
const exEdit = { active: false, ex: null, field: 'text', docs: {}, cm: null, textarea: null, previewTimer: null };

function exEditValue(field) { return exEdit.cm ? exEdit.docs[field].getValue() : exEdit.docs[field]; }
function exEditDirty() {
  if (!exEdit.active) return false;
  const ex = exEdit.ex;
  return EX_FIELDS.some(f => exEditValue(f) !== (ex[f] || ''))
    || document.getElementById('ex-edit-subtitle').value.trim() !== (ex.subtitle || '');
}

function exEditMsg(msg, kind = '') {
  const el = document.getElementById('ex-edit-msg');
  el.innerHTML = msg;
  el.className = 'ex-edit-msg' + (kind ? ' ' + kind : '');
}

// Piede della modifica: avviso se non si può salvare (con l'accesso a portata di clic)
function exEditRefreshFoot() {
  if (!exEdit.active) return;
  document.getElementById('ex-edit-reset').classList.toggle('hidden', !exEdit.ex.edited);
  const blocker = fbSaveBlocker();
  if (fb.state === 'signedout') {
    exEditMsg(`Per salvare accedi al database. <button class="lx-nav-link" id="ex-edit-signin">Accedi con Google</button>`, 'warn');
    document.getElementById('ex-edit-signin').addEventListener('click', fbSignIn);
  } else if (blocker) {
    exEditMsg(escHtml(blocker), 'warn');
  } else if (!document.getElementById('ex-edit-msg').dataset.keep) {
    exEditMsg('Le modifiche si salvano nel database e valgono in tutto l\'hub (i file .tex non cambiano).');
  }
}

function exEditRenderTabs() {
  const ex = exEdit.ex;
  document.querySelectorAll('.ex-edit-tab').forEach(t => {
    const f = t.dataset.field;
    t.classList.toggle('is-active', f === exEdit.field);
    t.classList.toggle('is-changed', exEditValue(f) !== (ex[f] || ''));
  });
}

function exEditPreview() {
  const el = document.getElementById('ex-edit-preview');
  const src = exEditValue(exEdit.field);
  el.innerHTML = src.trim() ? latexToHtml(src) : '<p class="ex-edit-empty">(vuoto)</p>';
  renderMathIn(el);
}

function exEditChanged() {
  if (!exEdit.cm) exEdit.docs[exEdit.field] = exEdit.textarea.value;
  exEditRenderTabs();
  clearTimeout(exEdit.previewTimer);
  exEdit.previewTimer = setTimeout(exEditPreview, 250);
}

function exEditShow(field) {
  exEdit.field = field;
  if (exEdit.cm) {
    exEdit.cm.swapDoc(exEdit.docs[field]);
    setTimeout(() => { exEdit.cm.refresh(); exEdit.cm.focus(); }, 0);
  } else {
    exEdit.textarea.value = exEdit.docs[field];
    exEdit.textarea.focus();
  }
  exEditRenderTabs();
  exEditPreview();
}

async function exEditStart() {
  const ex = EXERCISES.find(e => e.id === modalExId);
  if (!ex) return;
  fbInit();   // per salvare serve il collegamento al database
  const cmOk = await lxLoadCodeMirror();
  exEdit.active = true;
  exEdit.ex = ex;
  delete document.getElementById('ex-edit-msg').dataset.keep;
  document.getElementById('modal-box').classList.add('is-editing');
  document.getElementById('modal-edit').classList.add('active');
  document.getElementById('modal-edit').title = 'Chiudi la modifica';
  document.getElementById('ex-edit').classList.remove('hidden');
  document.getElementById('ex-edit-subtitle').value = ex.subtitle || '';
  const host = document.getElementById('ex-edit-code');
  if (cmOk && window.CodeMirror) {
    if (!exEdit.cm) {
      exEdit.cm = window.CodeMirror(host, {
        mode: 'stex', theme: 'galileo', lineNumbers: true, lineWrapping: true,
        matchBrackets: true, autoCloseBrackets: true, styleActiveLine: true, indentUnit: 2, tabSize: 2,
        extraKeys: { 'Ctrl-S': () => exEditSave(), 'Cmd-S': () => exEditSave() },
      });
    }
    exEdit.docs = Object.fromEntries(EX_FIELDS.map(f => {
      const d = window.CodeMirror.Doc(ex[f] || '', 'stex');
      d.on('change', exEditChanged);
      return [f, d];
    }));
  } else {
    if (!exEdit.textarea) {
      const ta = document.createElement('textarea');
      ta.className = 'lx-textarea';
      ta.spellcheck = false;
      ta.addEventListener('input', exEditChanged);
      host.appendChild(ta);
      exEdit.textarea = ta;
    }
    exEdit.docs = Object.fromEntries(EX_FIELDS.map(f => [f, ex[f] || '']));
  }
  exEditShow('text');
  exEditRefreshFoot();
}

// Esce dalla modifica; con cambiamenti non salvati chiede conferma (false = l'utente resta)
async function exEditStop() {
  if (exEdit.active && exEditDirty() && !(await askModal({
    title: 'Uscire senza salvare?',
    text: 'Le modifiche fatte a questo esercizio non sono salvate e vanno perse.',
    ok: 'Esci senza salvare', cancel: 'Continua a modificare', danger: true,
  }))) return false;
  exEditClose();
  return true;
}

function exEditClose() {
  exEdit.active = false;
  document.getElementById('modal-box').classList.remove('is-editing');
  document.getElementById('modal-edit').classList.remove('active');
  document.getElementById('modal-edit').title = 'Modifica l\'esercizio (testo, soluzione e spiegazione in LaTeX)';
  document.getElementById('ex-edit').classList.add('hidden');
}

async function exEditSave() {
  if (!exEdit.active) return;
  const blocker = fbSaveBlocker();
  if (blocker) { exEditRefreshFoot(); return; }
  const ex = exEdit.ex;
  const data = {
    owner: fb.user.uid, code: ex.code,
    subtitle: document.getElementById('ex-edit-subtitle').value.trim() || (ex._orig || ex).subtitle,
    text: exEditValue('text'), solution: exEditValue('solution'), explanation: exEditValue('explanation'),
    updated: Date.now(),
  };
  const btn = document.getElementById('ex-edit-save');
  btn.disabled = true;
  exEditMsg('Salvataggio…');
  try {
    await fb.mods.setDoc(fb.mods.doc(fb.db, FB_EX_COLLECTION, ex.code), data);
    exOverrides.set(ex.code, data);
    exApplyOne(data);
    exEditClose();
    exRefreshUi();
  } catch (e) {
    const msg = e && e.code === 'permission-denied'
      ? 'Salvataggio non consentito: aggiorna le regole di Firestore con il nuovo file firestore.rules.'
      : 'Salvataggio non riuscito: ' + escHtml(e && e.message ? e.message : String(e));
    document.getElementById('ex-edit-msg').dataset.keep = '1';
    exEditMsg(msg, 'warn');
  } finally {
    btn.disabled = false;
  }
}

async function exEditReset() {
  const ex = exEdit.ex;
  if (!ex || !ex.edited) return;
  if (!(await askModal({
    title: 'Ripristinare il testo originale?',
    text: `Le modifiche salvate di ${ex.code} vengono eliminate dal database e l'esercizio torna al testo originale.`,
    ok: 'Ripristina', danger: true,
  }))) return;
  if (!exEdit.active || exEdit.ex !== ex || !ex.edited) return;
  if (fbSaveBlocker()) { exEditRefreshFoot(); return; }
  try {
    await fb.mods.deleteDoc(fb.mods.doc(fb.db, FB_EX_COLLECTION, ex.code));
    exOverrides.delete(ex.code);
    exRestore(ex.code);
    exEditClose();
    exRefreshUi();
  } catch (e) {
    document.getElementById('ex-edit-msg').dataset.keep = '1';
    exEditMsg('Ripristino non riuscito: ' + escHtml(e && e.message ? e.message : String(e)), 'warn');
  }
}

// Applica le modifiche salvate agli esercizi (il testo originale resta in ex._orig)
function exApplyOne(o) {
  const ex = exByCode.get(o.code);
  if (!ex) return;
  if (!ex._orig) ex._orig = { subtitle: ex.subtitle, text: ex.text, solution: ex.solution, explanation: ex.explanation };
  ex.subtitle = o.subtitle || ex._orig.subtitle;
  ex.text = o.text;
  ex.solution = o.solution;
  ex.explanation = o.explanation;
  ex.edited = true;
}
function exRestore(code) {
  const ex = exByCode.get(code);
  if (ex && ex._orig) { Object.assign(ex, ex._orig); delete ex._orig; ex.edited = false; }
}
function exApplyOverrides(list) {
  const codes = new Set(list.map(o => o.code));
  for (const code of [...exOverrides.keys()]) if (!codes.has(code)) exRestore(code);
  exOverrides.clear();
  for (const o of list) { exOverrides.set(o.code, o); exApplyOne(o); }
  exRefreshUi();
}
// Ridisegna schede, anteprima della verifica e finestra aperta con i testi aggiornati
function exRefreshUi() {
  render();
  if (state.selectMode) renderVerificaPreview();
  if (!overlay.classList.contains('hidden') && !exEdit.active && modalExId != null) openModal(modalExId);
}

document.getElementById('modal-edit').addEventListener('click', () => {
  if (exEdit.active) exEditStop(); else exEditStart();
});
document.querySelectorAll('.ex-edit-tab').forEach(t => t.addEventListener('click', () => exEditShow(t.dataset.field)));
document.getElementById('ex-edit-save').addEventListener('click', exEditSave);
document.getElementById('ex-edit-cancel').addEventListener('click', () => exEditStop());
document.getElementById('ex-edit-reset').addEventListener('click', exEditReset);
document.getElementById('ex-edit-subtitle').addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); exEditSave(); }
});

// ── Init ───────────────────────────────────────────────────────────
// collegamento al database già all'avvio: le modifiche agli esercizi si vedono subito
if (fbConfigured() && location.protocol !== 'file:') fbInit();
applyCurrentRoute();
window._appReady = true;
if (window._katexReady) renderMath();
