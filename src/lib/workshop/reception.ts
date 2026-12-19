export function mergeReception<T extends Record<string,string>>(base: T, mine: T, latest: T): T {
  const result = { ...latest };
  for (const key in mine) if (mine[key] !== base[key]) result[key] = mine[key];
  return result;
}
