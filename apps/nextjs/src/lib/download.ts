export function downloadCSV(filename: string, rows: (string | number)[][]) {
  const data = rows
    .map((row) =>
      row
        .map((value) => {
          let cell = String(value);
          // Spreadsheet programs interpret untrusted player names/answers as formulas.
          if (typeof value === "string" && /^\s*[=+\-@]/.test(cell))
            cell = "'" + cell;
          return '"' + cell.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n");
  downloadFile(
    filename,
    new Blob(["\uFEFF", data], { type: "text/csv;charset=utf-8" }),
  );
}

export function downloadFile(filename: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
