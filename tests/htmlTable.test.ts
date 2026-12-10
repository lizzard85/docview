import { describe, expect, it } from "vitest";
import { decodeEntities, rowsToTsv, tableFromClipboard, tableFromHtml } from "../src/htmlTable";
import { detectLanguage } from "../src/detect";
import { parseCsv } from "../src/csv";

const CHROME = `<html><body><!--StartFragment--><table class="wikitable"><thead><tr><th>Country</th><th>Capital</th><th>Population</th></tr></thead>
<tbody><tr><td><a href="/dk">Denmark</a></td><td>Copenhagen</td><td>5&nbsp;961&nbsp;249</td></tr>
<tr><td>Sweden</td><td>Stockholm</td><td>10,551,707</td></tr></tbody></table><!--EndFragment--></body></html>`;

describe("tableFromHtml", () => {
  it("reads a table copied from a web page", () => {
    expect(tableFromHtml(CHROME)).toEqual([
      ["Country", "Capital", "Population"],
      ["Denmark", "Copenhagen", "5 961 249"],
      ["Sweden", "Stockholm", "10,551,707"],
    ]);
  });

  it("joins line breaks and blocks inside a cell with a space and collapses whitespace", () => {
    const html = "<table><tr><td>a</td><td>b</td></tr><tr><td>line<br>two</td><td><p>one</p><p>two  \n three</p></td></tr></table>";
    expect(tableFromHtml(html)).toEqual([["a", "b"], ["line two", "one two three"]]);
  });

  it("handles rows and cells without end tags", () => {
    const html = "<table><tr><td>a<td>b<tr><td>1<td>2</table>";
    expect(tableFromHtml(html)).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("leaves cells covered by colspan and rowspan empty", () => {
    const html = `<table>
      <tr><th colspan="2">Name</th><th>Age</th></tr>
      <tr><td rowspan="2">Group</td><td>Ann</td><td>30</td></tr>
      <tr><td>Bo</td><td>40</td></tr></table>`;
    expect(tableFromHtml(html)).toEqual([["Name", "", "Age"], ["Group", "Ann", "30"], ["", "Bo", "40"]]);
  });

  it("skips scripts, styles, comments and hidden elements", () => {
    const html = `<style>td { color: red }</style><table><tr><td><span style="display:none">7000</span>x<!-- note --></td><td>y<script>alert(1)</script></td></tr>
      <tr><td>1</td><td><div hidden>secret</div>2</td></tr></table>`;
    expect(tableFromHtml(html)).toEqual([["x", "y"], ["1", "2"]]);
  });

  it("keeps a nested table as text of its cell", () => {
    const html = "<table><tr><td>a</td><td><table><tr><td>in1</td><td>in2</td></tr></table></td></tr><tr><td>1</td><td>2</td></tr></table>";
    expect(tableFromHtml(html)).toEqual([["a", "in1 in2"], ["1", "2"]]);
  });

  it("drops empty rows and columns (e.g. line numbers added with CSS)", () => {
    const html = `<table><tr><td data-line="1"></td><td>const a = 1;</td></tr><tr><td data-line="2"></td><td>const b = 2;</td></tr></table>`;
    // Only one column with text is left, so it is not a table.
    expect(tableFromHtml(html)).toBeNull();
    const withEmpty = "<table><tr><td>a</td><td></td><td>b</td></tr><tr><td></td><td></td><td></td></tr><tr><td>1</td><td>&nbsp;</td><td>2</td></tr></table>";
    expect(tableFromHtml(withEmpty)).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("reads rows copied from the middle of a table (Chromium wraps them in <table>)", () => {
    const html = `<table style="font-family: &quot;Times New Roman&quot;;"><tbody><tr><td>w 5</td><td>40</td><td>x4</td></tr>` +
      `<tr><td>Row 6</td><td>50</td><td>x5</td></tr><tr><td>Row 7</td><td>1</td></tr></tbody></table>`;
    expect(tableFromHtml(html)).toEqual([["w 5", "40", "x4"], ["Row 6", "50", "x5"], ["Row 7", "1", ""]]);
  });

  it("reads rows without a <table> around them", () => {
    const html = "<tbody><tr><td>Row 5</td><td>40</td></tr><tr><td>Row 6</td><td>50</td></tr></tbody>";
    expect(tableFromHtml(html)).toEqual([["Row 5", "40"], ["Row 6", "50"]]);
    expect(tableFromHtml("<tr><td>a</td><td>b</td></tr>\n<tr><td>1</td><td>2</td></tr>")).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("ignores a Windows HTML Format header", () => {
    const html = "Version:0.9\r\nStartHTML:0000000105\r\nEndHTML:0000000300\r\nStartFragment:0000000141\r\nEndFragment:0000000264\r\n" +
      "<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>";
    expect(tableFromHtml(html)).toEqual([["a", "b"], ["1", "2"]]);
  });

  it("returns null when the HTML is not mainly one table", () => {
    expect(tableFromHtml("<p>No table here</p>")).toBeNull();
    expect(tableFromHtml("<table><tr><td>a</td><td>b</td></tr></table>")).toBeNull(); // one row
    expect(tableFromHtml("<table><tr><td>a</td></tr><tr><td>b</td></tr></table>")).toBeNull(); // one column
    const two = "<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>";
    expect(tableFromHtml(two + "<p>and</p>" + two)).toBeNull();
    expect(tableFromHtml(`<p>${"A long article about something. ".repeat(5)}</p>${two}`)).toBeNull();
    const prices = "<table><tr><th>Item</th><th>Price</th></tr><tr><td>Apple</td><td>1.50</td></tr></table>";
    expect(tableFromHtml(`<h2>Prices</h2>${prices}`)).toEqual([["Item", "Price"], ["Apple", "1.50"]]);
  });
});

describe("decodeEntities", () => {
  it("decodes named and numeric references and keeps unknown ones", () => {
    expect(decodeEntities("a &amp; b &lt;c&gt; &#230;&#xF8;&aring; &AElig; &euro;5 &bogus; &")).toBe("a & b <c> æøå Æ €5 &bogus; &");
  });
});

describe("rowsToTsv", () => {
  it("writes TSV that parses back to the same rows", () => {
    const rows = [["a", "b\tc"], ['say "hi"', "x\ny"], ["1", ""]];
    const tsv = rowsToTsv(rows);
    expect(tsv).toBe('a\t"b\tc"\n"say ""hi"""\t"x\ny"\n1\t\n');
    expect(parseCsv(tsv, "\t").rows).toEqual(rows);
  });
});

describe("tableFromClipboard", () => {
  it("turns an HTML table into TSV that is detected as a table", () => {
    const plain = "Country\tCapital\tPopulation\nDenmark\tCopenhagen\n5 961 249\nSweden\tStockholm\t10,551,707";
    const tsv = tableFromClipboard(CHROME, plain)!;
    expect(tsv).toBe("Country\tCapital\tPopulation\nDenmark\tCopenhagen\t5 961 249\nSweden\tStockholm\t10,551,707\n");
    expect(detectLanguage(tsv).lang).toBe("csv");
  });

  it("handles what Chromium puts on the clipboard (plain text broken by <br> and the caption)", () => {
    const plain = "\nCap\nName\tScore[1]\nAnn\t1 234,5\nBo\nJr.\t7\n";
    const html = `<table border="1" style="font-family: &quot;Times New Roman&quot;; letter-spacing: normal;"><caption>Cap</caption><thead><tr><th>Name</th><th>Score<sup>[1]</sup></th></tr></thead><tbody><tr><td><a href="https://x.test/#">Ann</a></td><td>1&nbsp;234,5</td></tr><tr><td>Bo<br>Jr.</td><td>7</td></tr></tbody></table><br class="Apple-interchange-newline">`;
    expect(detectLanguage(plain).lang).not.toBe("csv");
    expect(tableFromClipboard(html, plain)).toBe("Name\tScore[1]\nAnn\t1 234,5\nBo Jr.\t7\n");
  });

  it("returns null without a table or when the plain text already is the same table", () => {
    expect(tableFromClipboard(undefined, "a\tb\n1\t2")).toBeNull();
    expect(tableFromClipboard("<b>bold</b>", "bold")).toBeNull();
    const excel = "<table><tr><td>a</td><td>b</td></tr><tr><td>1</td><td>2</td></tr></table>";
    expect(tableFromClipboard(excel, "a\tb\r\n1\t2\r\n")).toBeNull();
    expect(tableFromClipboard(excel, "a b 1 2")).toBe("a\tb\n1\t2\n");
  });
});
