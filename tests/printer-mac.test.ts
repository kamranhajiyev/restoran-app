// A kitchen printer found again after the router gave it a new IP
// (lib/printer-mac.ts, electron/printer-find.ts). 2026-12-01: a LAN printer
// that got a new IP stopped every ticket until someone typed the new one in.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { due, newAddress, normalizeMac, parseArpTable, SEARCH_EVERY_MS, stationIdsAt, whereIsNow } from '@/lib/printer-mac';

const WINDOWS = `
Interface: 192.168.1.20 --- 0x7
  Internet Address      Physical Address      Type
  192.168.1.1           a4-2b-b0-11-22-33     dynamic
  192.168.1.57          00-1a-2b-3c-4d-5e     dynamic
  192.168.1.255         ff-ff-ff-ff-ff-ff     static
  224.0.0.22            01-00-5e-00-00-16     static
`;
const MAC = `? (192.168.1.1) at a4:2b:b0:11:22:33 on en0 ifscope [ethernet]
? (192.168.1.57) at 0:1a:2b:3c:4d:5e on en0 ifscope [ethernet]
? (192.168.1.80) at (incomplete) on en0 ifscope [ethernet]`;

describe('reading the ARP table', () => {
  it('reads Windows and macOS alike, dropped zeros included', () => {
    for (const out of [WINDOWS, MAC]) {
      const t = parseArpTable(out);
      expect(t.get('192.168.1.57')).toBe('001A2B3C4D5E');
      expect(t.get('192.168.1.1')).toBe('A42BB0112233');
    }
  });

  it('skips broadcast, multicast and unanswered entries', () => {
    expect([...parseArpTable(WINDOWS).keys()]).toEqual(['192.168.1.1', '192.168.1.57']);
    expect(parseArpTable(MAC).has('192.168.1.80')).toBe(false);
    expect(normalizeMac('00-00-00-00-00-00')).toBeNull();
  });
});

describe('finding the printer again', () => {
  const table = new Map([['192.168.1.57', 'P1'], ['192.168.1.60', 'P2'], ['192.168.1.70', 'P1']]);

  it('finds it at the one address that has its MAC and answers on 9100', () => {
    expect(whereIsNow(table, 'P2', ['192.168.1.57', '192.168.1.60'])).toBe('192.168.1.60');
  });

  it('never picks an address that does not answer as a printer', () => {
    expect(whereIsNow(table, 'P2', ['192.168.1.57'])).toBeNull();
  });

  it('refuses to guess when two addresses claim the same MAC', () => {
    expect(whereIsNow(table, 'P1', ['192.168.1.57', '192.168.1.70'])).toBeNull();
  });

  it('searches at most once a minute, so a switched-off printer costs one search', () => {
    expect(due(undefined, 0, SEARCH_EVERY_MS)).toBe(true);
    expect(due(1_000, 30_000, SEARCH_EVERY_MS)).toBe(false);
    expect(due(1_000, 61_000, SEARCH_EVERY_MS)).toBe(true);
  });

  it('moves every sex that printed at the old address', () => {
    const rows = [
      { id: 'kitchen', printerIp: '192.168.1.57' },
      { id: 'bar', printerIp: '192.168.1.60' },
      { id: 'grill', printerIp: '192.168.1.57' },
    ];
    expect(stationIdsAt(rows, '192.168.1.57')).toEqual(['kitchen', 'grill']);
  });
});

describe('the exe uses it', () => {
  const main = readFileSync('electron/main.ts', 'utf8');
  const find = readFileSync('electron/printer-find.ts', 'utf8');

  it('prints kitchen tickets through the finder', () => {
    expect(main).toMatch(/await sendFinding\(ip, port, bytes, wait,/);
    expect(main).not.toMatch(/await sendToPrinter\(/);
    expect(main).toMatch(/openPrinterMacs\(app\.getPath\('userData'\)\)/);
  });

  it('tries the saved address first, and searches only after it failed', () => {
    const body = find.slice(find.indexOf('export async function sendFinding'));
    expect(body.indexOf('await sendToPrinter(ip,')).toBeLessThan(body.indexOf('await find(ip, others)'));
  });

  it('the page saves the new address', () => {
    expect(readFileSync('lib/desktopPrint.ts', 'utf8')).toMatch(/onPrinterMoved\?\.\(m => void savePrinterMove\(auth, m\)\)/);
  });
});

describe('where a moved printer may be printed to (review, 2026-12-01)', () => {
  const table = new Map([['192.168.1.50', 'AABBCCDDEEFF'], ['192.168.1.57', 'AABBCCDDEEFF']]);

  it("never another sex's printer: two printers behind one extender share its MAC", () => {
    // Bar (.51) is off; the only answer with that MAC is the kitchen's .50.
    const one = new Map([['192.168.1.50', 'AABBCCDDEEFF']]);
    expect(newAddress(one, 'AABBCCDDEEFF', ['192.168.1.50'], '192.168.1.51', ['192.168.1.50'])).toBeNull();
  });

  it('takes the one new address that is nobody else\'s', () => {
    const one = new Map([['192.168.1.57', 'AABBCCDDEEFF']]);
    expect(newAddress(one, 'AABBCCDDEEFF', ['192.168.1.57'], '192.168.1.51', ['192.168.1.50'])).toBe('192.168.1.57');
  });

  it('not two at once, and not the address that just failed', () => {
    expect(newAddress(table, 'AABBCCDDEEFF', ['192.168.1.50', '192.168.1.57'], '192.168.1.51', [])).toBeNull();
    const same = new Map([['192.168.1.51', 'AABBCCDDEEFF']]);
    expect(newAddress(same, 'AABBCCDDEEFF', ['192.168.1.51'], '192.168.1.51', [])).toBeNull();
  });

  it('the exe passes the other sexes\' IPs, and never searches while a waiter waits', () => {
    const find = readFileSync('electron/printer-find.ts', 'utf8');
    expect(find).toMatch(/newAddress\(await arpTable\(\), mac, answering, ip, others\)/);
    expect(find).toMatch(/if \(wait !== undefined\) throw err;\s*const to = await find/);
    expect(readFileSync('electron/main.ts', 'utf8')).toMatch(/\}, others\);/);
    expect(readFileSync('lib/desktopPrint.ts', 'utf8')).toMatch(/undefined, others\);/);
  });
});
