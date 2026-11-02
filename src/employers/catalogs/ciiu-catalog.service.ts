import { Injectable } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

export type CiiuCatalogItem = {
  code: string;
  description: string;
};

@Injectable()
export class CiiuCatalogService {
  private readonly items: CiiuCatalogItem[];

  constructor() {
    this.items = this.loadCatalog();
  }

  search(params: { q?: string; limit?: number }) {
    const qRaw = params.q?.trim() ?? '';
    if (qRaw.length < 2) return [];

    const normalizedQuery = normalizeSearchValue(qRaw);
    const limit = Math.min(Math.max(params.limit ?? 30, 1), 50);

    return this.items
      .filter((item) => {
        return (
          item.code.toLowerCase().includes(qRaw.toLowerCase()) ||
          normalizeSearchValue(item.description).includes(normalizedQuery)
        );
      })
      .slice(0, limit);
  }

  private loadCatalog() {
    const filePath = resolveCatalogPath();
    const raw = readFileSync(filePath, 'utf8');
    const lines = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    return lines.slice(1).map(parseCatalogLine);
  }
}

function resolveCatalogPath() {
  const candidates = [
    join(process.cwd(), 'src', 'employers', 'catalogs', 'ciiu_clase_descripcion.csv'),
    join(__dirname, 'catalogs', 'ciiu_clase_descripcion.csv'),
  ];

  const filePath = candidates.find((candidate) => existsSync(candidate));
  if (!filePath) {
    throw new Error('CIIU catalog file not found');
  }

  return filePath;
}

function parseCatalogLine(line: string): CiiuCatalogItem {
  const values: string[] = [];
  let current = '';
  let insideQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    const next = line[i + 1];

    if (char === '"') {
      if (insideQuotes && next === '"') {
        current += '"';
        i += 1;
        continue;
      }
      insideQuotes = !insideQuotes;
      continue;
    }

    if (char === ',' && !insideQuotes) {
      values.push(current);
      current = '';
      continue;
    }

    current += char;
  }

  values.push(current);

  return {
    code: values[0]?.trim() ?? '',
    description: values[1]?.trim() ?? '',
  };
}

function normalizeSearchValue(value: string) {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}
