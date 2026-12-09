// A "Download CSV" button for the rows behind a table or chart.
//
//   display(Inputs.table(shown, {columns, header}));
//   display(downloadButton(shown, {filename: "views-by-country", columns, header}));
//
// The file holds exactly the rows the page passes, so a page passes the rows it shows (after
// its filters, and with any hidden values already blanked). Nothing here knows about the
// page's rules; it writes what it is given.

/**
 * Rows as CSV text: one header line, then one line per row, lines ending in CRLF.
 *
 * @param rows     an array or other iterable of plain objects or Arrow rows (DuckDB results)
 * @param columns  the keys to write, in order; default: the first row's keys
 * @param header   {key: label} column headings; a key not named keeps its key
 * @param format   {key: (value, row) => value} applied before writing, as in Inputs.table
 * @returns the CSV text, without a byte order mark; empty when there are no columns
 */
export function toCSV(rows, {columns, header = {}, format = {}} = {}) {
  rows = Array.from(rows ?? []);
  columns ??= rows.length ? keysOf(rows[0]) : [];
  if (!columns.length) return "";
  const lines = [columns.map((c) => field(header[c] ?? c))];
  for (const row of rows) {
    lines.push(columns.map((c) => {
      const v = row?.[c];
      return field(format[c] && v != null ? format[c](v, row) : v);
    }));
  }
  return lines.map((cells) => cells.join(",")).join("\r\n") + "\r\n";
}

/**
 * A button that saves the rows as a CSV file.
 *
 * @param rows      the rows to write; read when clicked, so the array may be filled later
 * @param filename  the file's name; ".csv" is added when missing
 * @param columns   see toCSV
 * @param header    see toCSV
 * @param format    see toCSV
 * @param label     the button's text
 * @param bom       start the file with a UTF-8 byte order mark, so Excel reads accented
 *                  names correctly
 * @returns a <button> element
 */
export function downloadButton(rows, {filename = "data", columns, header, format, label = "Download CSV", bom = true} = {}) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "observatory-download";
  button.textContent = label;
  button.addEventListener("click", () => {
    const text = toCSV(rows, {columns, header, format});
    const blob = new Blob([bom ? "﻿" : "", text], {type: "text/csv;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = /\.csv$/i.test(filename) ? filename : `${filename}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  });
  return button;
}

// An Arrow row is a proxy whose own keys may not be its fields; its toJSON() has them.
function keysOf(row) {
  if (row == null) return [];
  return Object.keys(typeof row.toJSON === "function" ? row.toJSON() : row);
}

function field(v) {
  if (v == null || (typeof v === "number" && Number.isNaN(v))) return "";
  const s = v instanceof Date ? date(v) : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// ISO 8601: the day alone at UTC midnight, otherwise the full time in UTC.
function date(d) {
  if (Number.isNaN(+d)) return "";
  const iso = d.toISOString();
  return iso.endsWith("T00:00:00.000Z") ? iso.slice(0, 10) : iso;
}
