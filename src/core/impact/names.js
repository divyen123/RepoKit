export const camelCase = (name) => name.replace(/_+([a-z0-9])/g, (_, char) => char.toUpperCase());
/** `masked_preview` rarely means anything else, while `name` or `id` could belong to anything. */
export const isDistinctive = (name) => /[a-z0-9](?:_|[A-Z])[a-zA-Z0-9]/.test(name);
