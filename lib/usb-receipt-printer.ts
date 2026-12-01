// Which USB printers the exe treats as the till's receipt printer — the ones it
// may move onto WinUSB, and the ones the page may open.
//
// Kitabçı, 2026-12-01: they sell books and print for students on office
// printers. The old rule took every USB printer except a list of office brands;
// Epson (and Pantum, Lexmark, Konica, OKI, Sharp…) were not on that list, so the
// exe offered to swap their driver, and after "Bəli" Windows could no longer
// print to them. A list of brands to skip is never complete. So it is turned
// round: only the chips cheap ESC/POS printers are built on (Xprinter, POS-58/80
// clones) and Epson's TM receipt interface count. An office printer is never one
// of them, whatever its brand.

/** Chip makers whose USB IDs receipt-printer boards ship with. No office printer uses these. */
export const RECEIPT_CHIP_VENDORS: ReadonlySet<number> = new Set([
  0x1fc9, // NXP — Xprinter XP-Q806K, XP-S200M
  0x0483, // STMicro — many Xprinter models
  0x0416, // Winbond — Xprinter / generic POS-58, POS-80
  0x28e9, // GigaDevice — newer Xprinter boards
  0x0fe6, // ICS — generic POS-58 / POS-80
  0x6868, // Gainscha / generic POS
  // Added 2026-12-01 after review: receipt printers that the first list left
  // without the driver prompt. Makers that build only POS/label printers, and
  // the CH340 chip cheap ones use — still only when they declare a printer.
  0x0519, // Star Micronics
  0x1d90, // Citizen
  0x1504, // Bixolon
  0x154f, // SNBC
  0x20d1, // HPRT / Rongta boards
  0x1a86, // WCH CH340/CH34x — cheap POS-58 / POS-80
]);

/** Epson makes office printers too, so only its TM receipt interface (UB-U05: TM-T20/T70/T88) counts. */
const EPSON_TM = { vid: 0x04b8, pid: 0x0202 };

/** Xprinter XP-Q806K and XP-S200M. Known to work, so it counts whatever class it declares. */
const XPRINTER = { vid: 0x1fc9, pid: 0x2016 };

export interface UsbPrinterInfo {
  vid: number;
  pid: number;
  /** Declares the USB printer class (07) on the device or the interface. */
  printerClass: boolean;
}

/**
 * Whether the exe may swap this device's driver to WinUSB.
 *
 * Never by vendor alone: a scale on an STMicro chip is not a printer, and a scale
 * on WinUSB stops weighing. A receipt-chip vendor must also declare itself a printer.
 */
export function isReceiptPrinterUsb(d: UsbPrinterInfo): boolean {
  if (d.vid === XPRINTER.vid && d.pid === XPRINTER.pid) return true;
  if (d.vid === EPSON_TM.vid && d.pid === EPSON_TM.pid) return true;
  return d.printerClass && RECEIPT_CHIP_VENDORS.has(d.vid);
}

/** Matches libwdi's first compatible ID, e.g. USB\COMPAT_VID_1FC9&Class_07&SubClass_01&Prot_02. */
export function declaresPrinterClass(compatibleId: string): boolean {
  return /[\\&]Class_07(&|$)/i.test(compatibleId);
}
