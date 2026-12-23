import * as XLSX from 'xlsx';
import { Response } from 'express';

export function sendSpreadsheet(
  res: Response,
  rows: Record<string, unknown>[],
  filenameBase: string,
  format: string = 'xlsx',
  sheetName: string = 'Data'
): void {
  const safeFormat = format.toLowerCase() === 'csv' ? 'csv' : 'xlsx';
  const worksheet = XLSX.utils.json_to_sheet(rows.length > 0 ? rows : [{}]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName.slice(0, 31));

  if (safeFormat === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(worksheet);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.csv"`);
    res.send(csv);
    return;
  }

  const buffer = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  res.setHeader(
    'Content-Type',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
  res.setHeader('Content-Disposition', `attachment; filename="${filenameBase}.xlsx"`);
  res.send(buffer);
}

export function parseSpreadsheetBuffer(buffer: Buffer): Record<string, unknown>[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const firstSheet = workbook.SheetNames[0];
  if (!firstSheet) return [];
  const sheet = workbook.Sheets[firstSheet];
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
}

export function normalizeColumnKey(row: Record<string, unknown>, candidates: string[]): unknown {
  const keys = Object.keys(row);
  for (const candidate of candidates) {
    const normCandidate = candidate.toLowerCase().replace(/[^a-z0-9]/g, '');
    const found = keys.find(
      (k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === normCandidate
    );
    if (found !== undefined && row[found] !== undefined && row[found] !== '') {
      return row[found];
    }
  }
  return undefined;
}
