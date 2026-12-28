// Trims finding evidence before it is saved, so each report takes as little
// database space as possible while keeping everything the report pages read.

const MAX_ARRAY_ITEMS = 10;
const MAX_STRING_LENGTH = 400;
const MAX_TEXT_LENGTH = 1200;
const MAX_DEPTH = 4;

export function compactEvidence(value: unknown, depth = 0): unknown {
  if (value === null || value === undefined || value === "") {
    return undefined;
  }

  if (typeof value === "string") {
    return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH - 1)}…` : value;
  }

  if (typeof value === "number") {
    return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : undefined;
  }

  if (typeof value === "boolean") {
    return value;
  }

  if (depth >= MAX_DEPTH) {
    return undefined;
  }

  if (Array.isArray(value)) {
    const items = value
      .slice(0, MAX_ARRAY_ITEMS)
      .map((item) => compactEvidence(item, depth + 1))
      .filter((item) => item !== undefined);

    return items.length > 0 ? items : undefined;
  }

  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => [key, compactEvidence(item, depth + 1)] as const)
      .filter(([, item]) => item !== undefined);

    return entries.length > 0 ? Object.fromEntries(entries) : undefined;
  }

  return undefined;
}

export function clipText(value: string | null | undefined) {
  if (!value) {
    return undefined;
  }

  return value.length > MAX_TEXT_LENGTH ? `${value.slice(0, MAX_TEXT_LENGTH - 1)}…` : value;
}
