// Sending a kitchen ticket, and finding the printer again when its IP changed.
// The why is in lib/printer-mac.ts.
//
// On a ticket that printed: note the printer's MAC (from the ARP table, which
// has it once we have talked to it), at most every ten minutes per IP.
// On a ticket that did not: if this IP's MAC is known, knock on every address
// (printer-scan.ts, which fills the ARP table), find the one address with that
// MAC that answers on the printer port, print there, and tell the page so it
// saves the new IP for admin and the other tills. At most one search a minute
// per IP, so a printer that is switched off does not cost a search per ticket.
//
// Nothing changes for a printer that answers: the first send is the same as
// before. Kept on the disk, so a restart in the morning after the router's
// does not forget yesterday's MACs.

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { sendToPrinter } from '../lib/tcp-print';
import { due, LEARN_EVERY_MS, newAddress, parseArpTable, SEARCH_EVERY_MS } from '../lib/printer-mac';
import { scanPrinters } from './printer-scan';

let file = '';
let macs: Record<string, string> = {};
const learntAt = new Map<string, number>();
const searchedAt = new Map<string, number>();
// This run's answer to "the printer that was at X": where it was found.
const movedTo = new Map<string, string>();

export function openPrinterMacs(dir: string): void {
  file = path.join(dir, 'printer-macs.json');
  try {
    const saved = JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
    if (saved && typeof saved === 'object') macs = saved as Record<string, string>;
  } catch {
    // Nothing learnt yet.
  }
}

function save(): void {
  if (!file) return;
  try { fs.writeFileSync(file, JSON.stringify(macs)); } catch { /* next time */ }
}

function arpTable(): Promise<Map<string, string>> {
  // -n on macOS/Linux: no name lookups, which take seconds per entry.
  const args = process.platform === 'win32' ? ['-a'] : ['-an'];
  return new Promise(resolve => {
    execFile('arp', args, { timeout: 5_000, windowsHide: true }, (err, stdout) => {
      resolve(err ? new Map() : parseArpTable(String(stdout)));
    });
  });
}

async function learn(ip: string): Promise<void> {
  const now = Date.now();
  if (!due(learntAt.get(ip), now, LEARN_EVERY_MS)) return;
  learntAt.set(ip, now);
  const mac = (await arpTable()).get(ip);
  if (mac && macs[ip] !== mac) {
    // One IP per MAC: the printer's old address must not still claim it.
    for (const [k, v] of Object.entries(macs)) if (v === mac) delete macs[k];
    macs[ip] = mac;
    save();
  }
}

async function find(ip: string, others: string[]): Promise<string | null> {
  const mac = macs[ip];
  if (!mac) return null;
  const now = Date.now();
  if (!due(searchedAt.get(ip), now, SEARCH_EVERY_MS)) return null;
  searchedAt.set(ip, now);
  const answering = await scanPrinters();
  return newAddress(await arpTable(), mac, answering, ip, others);
}

/**
 * Print, and on failure look for the same printer at a new IP. `moved` is told
 * when it was found somewhere else, after the ticket printed there.
 */
export async function sendFinding(
  ip: string,
  port: number,
  bytes: Uint8Array,
  wait: number | undefined,
  moved: (from: string, to: string) => void,
  others: string[] = [],
): Promise<void> {
  const known = movedTo.get(ip);
  if (known) {
    try {
      await sendToPrinter(known, port, bytes, wait);
      return;
    } catch {
      // Gone from there too: try the address the sex really has.
      movedTo.delete(ip);
    }
  }
  try {
    await sendToPrinter(ip, port, bytes, wait);
    void learn(ip);
    return;
  } catch (err) {
    // A waiter is standing at the till for this answer (printKitchenNow's short
    // wait): no search, which takes seconds. The queue's try a moment later
    // searches, with no one waiting on it.
    if (wait !== undefined) throw err;
    const to = await find(ip, others).catch(() => null);
    if (!to) throw err;
    await sendToPrinter(to, port, bytes, wait);
    movedTo.set(ip, to);
    macs[to] = macs[ip];
    delete macs[ip];
    save();
    console.log(`[print] printer at ${ip} found at ${to}`);
    moved(ip, to);
  }
}
