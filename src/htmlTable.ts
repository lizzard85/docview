// Tables copied from web pages, Word, Excel etc.: browsers put the table on
// the clipboard as HTML (`text/html`) next to a plain-text version. This module
// reads the HTML table into rows and turns it into TSV, so it is shown in the
// CSV/TSV table view. Pure functions, no DOM.

import { detectDelimiter, parseCsv } from "./csv";

/** HTML larger than this is not inspected. */
const MAX_HTML_CHARS = 10 * 1024 * 1024;
/** Upper limit for colspan / rowspan (broken values must not blow up the grid). */
const MAX_SPAN = 1000;

/** Elements whose content is never shown. */
const SKIP_CONTENT = new Set(["script", "style", "head", "title", "template", "noscript", "caption"]);
/** Elements without a closing tag. */
const VOID = new Set(["br", "hr", "img", "input", "meta", "link", "col", "area", "base", "wbr", "source", "embed", "param", "track"]);

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", shy: "",
  ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", sbquo: "‚", ldquo: "“", rdquo: "”", bdquo: "„",
  laquo: "«", raquo: "»", bull: "•", middot: "·", copy: "©", reg: "®", trade: "™", deg: "°",
  plusmn: "±", times: "×", divide: "÷", minus: "−", euro: "€", pound: "£", yen: "¥", cent: "¢",
  sect: "§", para: "¶", frac12: "½", frac14: "¼", frac34: "¾", sup2: "²", sup3: "³", micro: "µ",
  aelig: "æ", AElig: "Æ", oslash: "ø", Oslash: "Ø", aring: "å", Aring: "Å",
  auml: "ä", Auml: "Ä", ouml: "ö", Ouml: "Ö", uuml: "ü", Uuml: "Ü", szlig: "ß",
  eacute: "é", Eacute: "É", egrave: "è", agrave: "à", aacute: "á", oacute: "ó", iacute: "í", uacute: "ú", ntilde: "ñ", ccedil: "ç",
  larr: "←", rarr: "→", uarr: "↑", darr: "↓", check: "✓", ensp: " ", emsp: " ", thinsp: " ", zwnj: "", zwj: "",
};

/** Decodes HTML character references; unknown names are kept as written. */
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);?/gi, (m, ref: string) => {
    if (ref[0] === "#") {
      const code = ref[1] === "x" || ref[1] === "X" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[ref] ?? ENTITIES[ref.toLowerCase()] ?? m;
  });
}

function attr(attrs: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(attrs);
  return m ? (m[1] ?? m[2] ?? m[3]) : null;
}

function span(attrs: string, name: string): number {
  const n = parseInt(attr(attrs, name) ?? "1", 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, MAX_SPAN) : 1;
}

function hidden(attrs: string): boolean {
  if (/(?:^|\s)hidden(?:\s|=|$)/i.test(attrs)) return true;
  const style = attr(attrs, "style");
  return !!style && /display\s*:\s*none/i.test(style);
}

interface RawCell { text: string; colspan: number; rowspan: number }

interface ParsedHtml {
  /** Top-level tables, as rows of cells (before colspan/rowspan are applied). */
  tables: RawCell[][][];
  /** Visible text outside the tables. */
  outside: string;
}

/** Reads the top-level tables out of HTML. Nested tables become text of the cell they are in. */
function parseHtml(html: string): ParsedHtml {
  const tables: RawCell[][][] = [];
  let outside = "";
  let depth = 0;
  let rows: RawCell[][] = [];
  let row: RawCell[] | null = null;
  let cell: RawCell | null = null;

  const closeCell = () => { if (cell && row) row.push(cell); cell = null; };
  const closeRow = () => { closeCell(); if (row) rows.push(row); row = null; };
  const text = (s: string) => {
    if (depth === 0) outside += s;
    else if (cell) cell.text += s;
  };

  const re = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<[!?][^>]*>|<(\/?)([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>|[^<]+|</g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const [token, close, rawName, attrs = ""] = m;
    if (!rawName) {
      if (token[0] !== "<" || token === "<") text(decodeEntities(token));
      continue;
    }
    const name = rawName.toLowerCase();
    const selfClosing = /\/\s*$/.test(attrs);
    if (!close && (SKIP_CONTENT.has(name) || hidden(attrs)) && !VOID.has(name) && !selfClosing) {
      // Skip to the matching end tag (same-name elements may be nested).
      const tag = new RegExp(`<(/?)${name}\\b[^>]*>`, "gi");
      tag.lastIndex = re.lastIndex;
      let level = 1, t: RegExpExecArray | null;
      while (level > 0 && (t = tag.exec(html))) level += t[1] ? -1 : /\/\s*>$/.test(t[0]) ? 0 : 1;
      re.lastIndex = level > 0 ? html.length : tag.lastIndex;
      continue;
    }
    if (name === "table") {
      if (!close) {
        if (depth === 0) { rows = []; row = null; cell = null; } else text(" ");
        depth++;
      } else if (depth > 0) {
        depth--;
        if (depth === 0) { closeRow(); tables.push(rows); } else text(" ");
      }
      continue;
    }
    if (depth === 1 && (name === "tr" || name === "td" || name === "th")) {
      if (name === "tr") {
        closeRow();
        if (!close) row = [];
      } else if (close) {
        closeCell();
      } else {
        closeCell();
        if (!row) row = [];
        cell = { text: "", colspan: span(attrs, "colspan"), rowspan: span(attrs, "rowspan") };
      }
      continue;
    }
    if (depth === 1 && !close && (name === "thead" || name === "tbody" || name === "tfoot")) { closeRow(); continue; }
    // Line breaks and block boundaries separate words.
    if (!VOID.has(name) || name === "br" || name === "hr") text(name === "br" || name === "hr" || isBlock(name) ? " " : "");
  }
  if (depth > 0) { closeRow(); tables.push(rows); }
  return { tables, outside };
}

const BLOCKS = new Set(["p", "div", "li", "ul", "ol", "dl", "dt", "dd", "h1", "h2", "h3", "h4", "h5", "h6", "pre", "blockquote", "section", "article", "header", "footer", "td", "th", "tr"]);
function isBlock(name: string): boolean { return BLOCKS.has(name); }

const clean = (s: string) => s.replace(/[\s ]+/g, " ").trim();

/** Places cells in a grid: colspan and rowspan leave the covered cells empty. Empty rows and columns are dropped. */
function toGrid(raw: RawCell[][]): string[][] {
  const grid: string[][] = [];
  const taken: boolean[][] = [];
  raw.forEach((cells, r) => {
    grid[r] ??= [];
    taken[r] ??= [];
    let c = 0;
    for (const cell of cells) {
      while (taken[r][c]) c++;
      for (let dr = 0; dr < cell.rowspan && r + dr < raw.length; dr++) {
        grid[r + dr] ??= [];
        taken[r + dr] ??= [];
        for (let dc = 0; dc < cell.colspan; dc++) {
          taken[r + dr][c + dc] = true;
          grid[r + dr][c + dc] = dr === 0 && dc === 0 ? clean(cell.text) : "";
        }
      }
      c += cell.colspan;
    }
  });
  const width = Math.max(0, ...grid.map((r) => r.length));
  let rows = grid.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));
  rows = rows.filter((r) => r.some((v) => v !== ""));
  const keep = Array.from({ length: width }, (_, i) => rows.some((r) => r[i] !== ""));
  return rows.map((r) => r.filter((_, i) => keep[i]));
}

/**
 * The table in HTML from the clipboard, as rows of cell texts, or null when
 * the HTML is not mainly one table: exactly one top-level table with at least
 * 2 rows and 2 columns (after dropping empty rows and columns), and less text
 * outside the table than inside it.
 */
export function tableFromHtml(html: string): string[][] | null {
  if (!html || html.length > MAX_HTML_CHARS) return null;
  // Windows "HTML Format" starts with a header (Version:…, StartHTML:…).
  html = html.replace(/^Version:[^<]*/, "");
  if (!/<table\b/i.test(html)) {
    // Rows copied out of a table without the <table> around them.
    if (!/<tr\b/i.test(html)) return null;
    html = `<table>${html}</table>`;
  }
  const { tables, outside } = parseHtml(html);
  const grids = tables.map(toGrid).filter((g) => g.length > 0);
  if (grids.length !== 1) return null;
  const rows = grids[0];
  if (rows.length < 2 || rows[0].length < 2) return null;
  const inside = rows.reduce((n, r) => n + r.reduce((m, v) => m + v.length, 0), 0);
  if (clean(outside).length >= inside) return null;
  return rows;
}

/** Tab-separated text; fields with tabs, line breaks or quotes are quoted (RFC 4180 style). */
export function rowsToTsv(rows: string[][]): string {
  const field = (v: string) => (/[\t\r\n"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map(field).join("\t")).join("\n") + "\n";
}

/**
 * TSV for a table pasted as HTML, or null when the HTML holds no table or the
 * plain text already is the same table (e.g. copied from Excel).
 */
export function tableFromClipboard(html: string | undefined | null, text: string): string | null {
  const rows = html ? tableFromHtml(html) : null;
  if (!rows) return null;
  if (detectDelimiter(text) === "\t") {
    const plain = parseCsv(text, "\t").rows.map((r) => r.map(clean)).filter((r) => r.some((v) => v));
    if (JSON.stringify(plain) === JSON.stringify(rows)) return null;
  }
  return rowsToTsv(rows);
}
