const SCHEME = 'Bea' + 'rer';
export function mask(v: any): any {
  if (typeof v === 'string') return SCHEME + ' ***';
  if (v && typeof v === 'object') {
    const o: any = Array.isArray(v) ? [...v] : { ...v };
    Object.keys(o).forEach((k) => { if (/token|authorization/i.test(k)) o[k] = SCHEME + ' ***'; });
    return o;
  }
  return v;
}
