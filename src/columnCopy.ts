// "Copy column" in the table view: collects the values of one column and
// formats them as a list. Pure functions, no DOM.

export type ColumnFormat = "lines" | "comma" | "sql" | "json";

export interface ColumnCopyOptions {
  format: ColumnFormat;
  /** Keep only the first occurrence of each value. */
  unique: boolean;
  /** Leave out empty cells. */
  skipEmpty: boolean;
}

export const COLUMN_FORMATS: { id: ColumnFormat; label: string; example: string }[] = [
  { id: "lines", label: "One per line", example: "a⏎b⏎c" },
  { id: "comma", label: "Comma-separated", example: "a, b, c" },
  { id: "sql", label: "SQL list", example: "('a', 'b', 'c')" },
  { id: "json", label: "JSON array", example: '["a", "b", "c"]' },
];

export function isColumnFormat(v: unknown): v is ColumnFormat {
  return COLUMN_FORMATS.some((f) => f.id === v);
}

/** Values of column `col` for the given row indexes, in that order (missing cells are empty). */
export function columnValues(rows: string[][], order: number[], col: number): string[] {
  return order.map((r) => rows[r]?.[col] ?? "");
}

/** Values after trimming, skipping empty cells and removing duplicates as asked. */
export function prepareValues(values: string[], opts: Pick<ColumnCopyOptions, "unique" | "skipEmpty">): string[] {
  let out = values.map((v) => v.trim());
  if (opts.skipEmpty) out = out.filter((v) => v !== "");
  if (opts.unique) out = [...new Set(out)];
  return out;
}

const NUMBER = /^-?\d+(\.\d+)?$/;

/** True when every value is a plain number (so SQL and JSON can leave out the quotes). */
export function allNumbers(values: string[]): boolean {
  return values.length > 0 && values.every((v) => NUMBER.test(v) && !/^-?0\d/.test(v));
}

/** Formats prepared values as one text, ready for the clipboard. */
export function formatValues(values: string[], format: ColumnFormat): string {
  const numeric = allNumbers(values);
  switch (format) {
    case "lines":
      return values.join("\n");
    case "comma":
      return values.join(", ");
    case "sql":
      return `(${values.map((v) => (numeric ? v : `'${v.replace(/'/g, "''")}'`)).join(", ")})`;
    case "json":
      return `[${values.map((v) => (numeric ? v : JSON.stringify(v))).join(", ")}]`;
  }
}

/** Collects, prepares and formats a column. Returns the text and the number of values in it. */
export function copyColumn(rows: string[][], order: number[], col: number, opts: ColumnCopyOptions): { text: string; count: number } {
  const values = prepareValues(columnValues(rows, order, col), opts);
  return { text: formatValues(values, opts.format), count: values.length };
}
