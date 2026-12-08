/** where the evidence files live (the same address the docs give) */
export const FILES = "https://files.embr.s0nderlabs.com/evidence";

/**
 * The page of ours that reads a day's file out (/evidence/2026-12-06/B200), for a file that lives
 * where that page reads from. Any other address (another host, another shape) is returned as it
 * is: the page could only show a different file, or none.
 */
export function evidencePage(url: string): string {
  const m = url.startsWith(`${FILES}/`) ? /^(\d{4}-\d{2}-\d{2})\/([A-Za-z0-9]+)\.json$/.exec(url.slice(FILES.length + 1)) : null;
  return m ? `/evidence/${m[1]}/${m[2]}` : url;
}
