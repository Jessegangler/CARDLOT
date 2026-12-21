/** Times from the API are UTC, but SQLite drops the offset ("2026-12-21T20:04:03"), which a browser reads as local. */
export function serverTime(iso: string): Date {
  return new Date(/(Z|[+-]\d\d:\d\d)$/.test(iso) ? iso : `${iso}Z`);
}
