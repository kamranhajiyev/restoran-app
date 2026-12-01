// Finding a kitchen printer again after the router gave it a new IP.
//
// A network printer's IP comes from the router and can change when either is
// restarted; the sex then points at an address where nothing answers, and
// tickets stop until someone types the new one in. Its MAC never changes.
// Poster's exe keys its printers by MAC for this reason. So the exe notes the
// MAC behind an IP that printed, and when that IP stops answering it looks
// for the same MAC on the network (electron/printer-find.ts).
//
// The parts here are plain text handling, so they are tested without a
// network. Only the exe can use them: Android hides other devices' MACs.

/** A MAC as 12 upper-case hex digits, or null when it is not a real one. */
export function normalizeMac(raw: string): string | null {
  const parts = raw.trim().split(/[:-]/);
  // macOS prints "0:1a:2b:3c:4d:5e", dropping leading zeros.
  const hex = parts.length === 6 ? parts.map(p => p.padStart(2, '0')).join('') : raw.replace(/[:-]/g, '');
  const mac = hex.toUpperCase();
  if (!/^[0-9A-F]{12}$/.test(mac)) return null;
  if (mac === '000000000000' || mac === 'FFFFFFFFFFFF') return null;
  // A multicast address (01-00-5E-…) is a group, never one printer.
  if (parseInt(mac.slice(0, 2), 16) & 1) return null;
  return mac;
}

/**
 * The IP → MAC pairs in `arp -a` output, Windows or macOS:
 *   Windows: "  192.168.1.50          00-1a-2b-3c-4d-5e     dynamic"
 *   macOS:   "? (192.168.1.50) at 0:1a:2b:3c:4d:5e on en0 ifscope [ethernet]"
 */
export function parseArpTable(output: string): Map<string, string> {
  const table = new Map<string, string>();
  for (const line of output.split(/\r?\n/)) {
    const ip = line.match(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/)?.[1];
    const raw = line.match(/\b([0-9a-f]{1,2}(?:[:-][0-9a-f]{1,2}){5})\b/i)?.[1];
    if (!ip || !raw) continue;
    const mac = normalizeMac(raw);
    if (mac) table.set(ip, mac);
  }
  return table;
}

/**
 * Where the printer with this MAC is now: an address that has it in the ARP
 * table AND answered on the printer port just now. Null when it is nowhere,
 * or when two addresses claim it (better to fail than to guess).
 */
export function whereIsNow(table: Map<string, string>, mac: string, answering: string[]): string | null {
  const hits = answering.filter(ip => table.get(ip) === mac);
  return hits.length === 1 ? hits[0] : null;
}

/**
 * The new address to print at, or null. Not the address that just failed, and
 * never another sex's printer: two printers behind one Wi-Fi extender show the
 * extender's MAC, and with the bar printer off the search found the kitchen's,
 * printed bar tickets there and moved the bar's IP onto it (review, 2026-12-01).
 */
export function newAddress(
  table: Map<string, string>, mac: string, answering: string[], from: string, others: string[],
): string | null {
  const found = whereIsNow(table, mac, answering);
  if (!found || found === from || others.includes(found)) return null;
  return found;
}

/** How long after one search the next may run: a printer that is simply
 *  switched off must not have the network searched for every ticket. */
export const SEARCH_EVERY_MS = 60_000;

/** How long a learnt MAC is trusted before it is looked up again. */
export const LEARN_EVERY_MS = 10 * 60_000;

export function due(lastAt: number | undefined, now: number, every: number): boolean {
  return lastAt === undefined || now - lastAt >= every;
}

/** The sexes whose printer was at this IP. */
export function stationIdsAt(rows: { id: string; printerIp: string | null }[], ip: string): string[] {
  return rows.filter(r => r.printerIp === ip).map(r => r.id);
}
