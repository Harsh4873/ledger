import { readSize } from '../lib/units';
import type { PriceUnit } from '../types';

export interface Product {
  barcode: string;
  name: string;
  brand: string;
  size: string;
  quantity?: number;
  unit?: PriceUnit;
}

interface Raw {
  code?: string;
  product_name?: string;
  brands?: string;
  quantity?: string;
}

const FIELDS = 'code,product_name,brands,quantity';

function read(raw: Raw | undefined): Product[] {
  const name = raw?.product_name?.trim();
  if (!raw || !name) return [];
  const size = raw.quantity?.trim() ?? '';
  const known = readSize(size);
  return [{
    barcode: raw.code ?? '', name, brand: raw.brands?.split(',')[0].trim() ?? '', size, ...(known ? { quantity: known.quantity, unit: known.unit } : {}),
  }];
}

/** Look a product up by its barcode or its name in Open Food Facts, a free public database. Throws when it can't be reached. */
export async function findProducts(query: string): Promise<Product[]> {
  const text = query.trim();
  if (!text) return [];
  const code = text.replace(/[\s-]/g, '');
  const byCode = /^\d{8,14}$/.test(code);
  const url = byCode
    ? `https://world.openfoodfacts.org/api/v2/product/${code}.json?fields=${FIELDS}`
    : `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(text)}&search_simple=1&action=process&json=1&page_size=12&fields=${FIELDS}`;
  const response = await fetch(url);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error('Open Food Facts didn’t answer.');
  const body = await response.json() as { status?: number; product?: Raw; products?: Raw[] };
  return byCode ? read(body.product) : (body.products ?? []).flatMap(read).slice(0, 8);
}
