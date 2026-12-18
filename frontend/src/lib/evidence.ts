import type { DatasetInput } from '../api';

/** References are opaque and can contain colons. Positions are one-based. */
export function resolveEvidence(dataset: DatasetInput, id: string) {
  const end = id.lastIndexOf(':');
  const position = Number(id.slice(end + 1));
  if (end < 1 || !Number.isSafeInteger(position) || position < 1 ||
      String(position) !== id.slice(end + 1)) return;
  const reference = dataset.references.find((r) => r.id === id.slice(0, end));
  const step = reference?.steps[position - 1];
  if (reference && step) return { reference, position, step };
}

export function evidencePath(datasetId: string, id: string) {
  return `/datasets/${encodeURIComponent(datasetId)}?${new URLSearchParams({ evidence: id })}`;
}

/** Compare JSON values, ignoring object key order but preserving array order. */
export function sameOutput(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameOutput(a[key], b[key]));
}
