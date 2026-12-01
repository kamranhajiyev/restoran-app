// Kitabçı, 2026-12-01: the exe offered to put an Epson office printer on WinUSB,
// and after "Bəli" Windows could no longer print to it. Only receipt printers
// may get their driver swapped.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { declaresPrinterClass, isReceiptPrinterUsb } from '@/lib/usb-receipt-printer';

const printer = (vid: number, pid = 0x1234) => ({ vid, pid, printerClass: true });

describe('which USB printers the exe treats as receipt printers', () => {
  it('leaves office printers alone, whatever the brand', () => {
    for (const vid of [
      0x04b8, // Epson (office / inkjet)
      0x232b, // Pantum
      0x043d, // Lexmark
      0x132b, // Konica Minolta
      0x06bc, // OKI
      0x04dd, // Sharp
      0x03f0, // HP
      0x04a9, // Canon
      0x04f9, // Brother
    ]) expect(isReceiptPrinterUsb(printer(vid)), vid.toString(16)).toBe(false);
  });

  it('takes the receipt printers the tills run on', () => {
    expect(isReceiptPrinterUsb({ vid: 0x1fc9, pid: 0x2016, printerClass: false })).toBe(true); // Xprinter
    expect(isReceiptPrinterUsb(printer(0x0416, 0x5011))).toBe(true); // POS-80 clone
    expect(isReceiptPrinterUsb(printer(0x0483, 0x5743))).toBe(true);
    expect(isReceiptPrinterUsb(printer(0x28e9, 0x0289))).toBe(true);
    expect(isReceiptPrinterUsb({ vid: 0x04b8, pid: 0x0202, printerClass: true })).toBe(true); // Epson TM
  });

  it('takes the other receipt makers too, not only Xprinter chips (review, 2026-12-01)', () => {
    for (const vid of [0x0519, 0x1d90, 0x1504, 0x154f, 0x20d1, 0x1a86]) {
      expect(isReceiptPrinterUsb(printer(vid)), vid.toString(16)).toBe(true);
    }
    // A CH340 that is not a printer (an Arduino, a scale's serial cable) stays alone.
    expect(isReceiptPrinterUsb({ vid: 0x1a86, pid: 0x7523, printerClass: false })).toBe(false);
  });

  it('never by vendor alone: a scale on a receipt chip is not a printer', () => {
    expect(isReceiptPrinterUsb({ vid: 0x0483, pid: 0x5740, printerClass: false })).toBe(false);
  });

  it('reads the printer class off the compatible ID', () => {
    expect(declaresPrinterClass('USB\\COMPAT_VID_1FC9&Class_07&SubClass_01&Prot_02')).toBe(true);
    expect(declaresPrinterClass('USB\\Class_07&SubClass_01')).toBe(true);
    expect(declaresPrinterClass('USB\\Class_03&SubClass_01')).toBe(false);
  });

  it('the exe decides with this rule, not a list of brands to skip', () => {
    const src = readFileSync(new URL('../electron/printer-driver.ts', import.meta.url), 'utf8');
    expect(src).toContain('isReceiptPrinterUsb(');
    expect(src).not.toContain('OFFICE_VENDORS');
    // Only printers on the receipt list are ever swapped.
    expect(src).toMatch(/targets = printers\(\)/);
  });
});
