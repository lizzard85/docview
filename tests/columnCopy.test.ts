import { describe, expect, it } from "vitest";
import { allNumbers, columnValues, copyColumn, formatValues, isColumnFormat, prepareValues } from "../src/columnCopy";
import { readCsv } from "../src/csv";

describe("columnValues", () => {
  it("takes the column in the given row order and fills missing cells", () => {
    const rows = [["id", "name"], ["1", "Ann"], ["2"], ["3", "Bo"]];
    expect(columnValues(rows, [3, 1, 2], 1)).toEqual(["Bo", "Ann", ""]);
  });
});

describe("prepareValues", () => {
  const vals = [" a ", "", "b", "a", "  "];
  it("trims values and keeps everything by default", () => {
    expect(prepareValues(vals, { unique: false, skipEmpty: false })).toEqual(["a", "", "b", "a", ""]);
  });
  it("skips empty cells", () => {
    expect(prepareValues(vals, { unique: false, skipEmpty: true })).toEqual(["a", "b", "a"]);
  });
  it("removes duplicates, keeping the first occurrence", () => {
    expect(prepareValues(vals, { unique: true, skipEmpty: true })).toEqual(["a", "b"]);
  });
});

describe("formatValues", () => {
  const text = ["Ann", "O'Brien", 'Say "hi"'];
  it("one per line", () => {
    expect(formatValues(text, "lines")).toBe("Ann\nO'Brien\nSay \"hi\"");
  });
  it("comma-separated", () => {
    expect(formatValues(text, "comma")).toBe("Ann, O'Brien, Say \"hi\"");
  });
  it("SQL list quotes text and doubles single quotes", () => {
    expect(formatValues(text, "sql")).toBe("('Ann', 'O''Brien', 'Say \"hi\"')");
  });
  it("JSON array escapes strings", () => {
    expect(JSON.parse(formatValues(text, "json"))).toEqual(text);
  });
  it("leaves numbers unquoted when every value is a number", () => {
    expect(formatValues(["1", "-2", "3.5"], "sql")).toBe("(1, -2, 3.5)");
    expect(formatValues(["1", "-2", "3.5"], "json")).toBe("[1, -2, 3.5]");
    expect(formatValues(["1", "x"], "sql")).toBe("('1', 'x')");
  });
  it("empty list", () => {
    expect(formatValues([], "lines")).toBe("");
    expect(formatValues([], "sql")).toBe("()");
    expect(formatValues([], "json")).toBe("[]");
  });
});

describe("allNumbers", () => {
  it("keeps codes with leading zeros, decimal commas and empties as text", () => {
    expect(allNumbers(["007"])).toBe(false);
    expect(allNumbers(["1,5"])).toBe(false);
    expect(allNumbers(["1", ""])).toBe(false);
    expect(allNumbers(["0", "0.5", "10"])).toBe(true);
    expect(allNumbers([])).toBe(false);
  });
});

describe("copyColumn", () => {
  it("copies a CSV column without the header", () => {
    const data = readCsv("id;city\n1;Aarhus\n2;Odense\n3;Aarhus\n4;\n");
    const r = copyColumn(data.rows, [1, 2, 3, 4], 1, { format: "comma", unique: true, skipEmpty: true });
    expect(r).toEqual({ text: "Aarhus, Odense", count: 2 });
    expect(copyColumn(data.rows, [1, 2, 3, 4], 0, { format: "sql", unique: false, skipEmpty: false }).text).toBe("(1, 2, 3, 4)");
  });
});

describe("isColumnFormat", () => {
  it("accepts known formats only", () => {
    expect(isColumnFormat("json")).toBe(true);
    expect(isColumnFormat("xml")).toBe(false);
    expect(isColumnFormat(undefined)).toBe(false);
  });
});
