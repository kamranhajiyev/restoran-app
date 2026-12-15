// The menu extension's popup. Reads the page open in the current tab (the
// person has already passed any bot check, as a normal visitor) and turns it
// into the import file with the same code as `npm run convert`.
import * as XLSX from 'xlsx';
import { parseMenuFile } from '@/lib/excel';
import { convertMenuPage, type ConvertResult } from '@/lib/menu-convert';
import { menuPageUrl, parseMenuPage } from '@/lib/menu-images';
import { menuTextWorkbook, rowsToMenuText } from '@/lib/menu-text';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
declare const chrome: any;

const $ = (id: string) => document.getElementById(id)!;
const status = (text: string, error = false) => { $('status').textContent = text; $('status').className = error ? 'error' : ''; };

async function main() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/.test(tab.url ?? '')) { status('Əvvəlcə menyu səhifəsini açın.', true); return; }

  const [{ result: html }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: () => document.documentElement.outerHTML,
  });

  const url: string = tab.url;
  let result: ConvertResult;
  try {
    result = convertMenuPage(html, url, { name: new URL(url).hostname });
  } catch {
    const products = menuPageUrl(url);
    status(products !== url
      ? `Menyu tapılmadı. Bu linki açıb yenidən basın:\n${products}`
      : 'Bu səhifədə menyu tapılmadı (Clopos, monyo.az, menu.ps.me, qrmenyu.az).', true);
    return;
  }

  const xlsx = XLSX.write(menuTextWorkbook(result), { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  // The admin page's own reader: what it says here is what the owner will see on import.
  const check = await parseMenuFile(new File([xlsx], 'menu.xlsx'), [], []);
  if (check.errors.length) { status(check.errors.join('\n'), true); return; }

  status(`${check.newItems.length} məhsul, ${check.newCategories.length} kateqoriya tapıldı.`);
  $('notes').textContent = result.notes.join('\n\n');

  const base = `${new URL(url).hostname.split('.')[0]}-${new Date().toISOString().slice(0, 10)}`;
  const save = (data: BlobPart, type: string, name: string) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name;
    a.click();
  };
  const excel = $('excel') as HTMLButtonElement;
  excel.disabled = false;
  excel.onclick = () => save(xlsx, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${base}.xlsx`);

  // For `npm run menu-images -- --pictures <file>`: the script cannot open a page that turns it away.
  const pictures = parseMenuPage(html, url);
  const withPicture = pictures.filter(p => p.imageUrl).length;
  const picButton = $('pictures') as HTMLButtonElement;
  picButton.textContent = `Şəkil siyahısı yüklə (${withPicture} şəkil)`;
  picButton.disabled = withPicture === 0;
  picButton.onclick = () => save(JSON.stringify(pictures, null, 1), 'application/json', `${base.replace(/-(\d{4})/, '-pictures-$1')}.json`);

  const copy = $('copy') as HTMLButtonElement;
  copy.disabled = false;
  copy.onclick = async () => {
    await navigator.clipboard.writeText(rowsToMenuText(result.rows));
    copy.textContent = 'Kopyalandı ✓';
  };
}

main().catch(e => status(String(e?.message ?? e), true));
