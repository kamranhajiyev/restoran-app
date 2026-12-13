// The "Yapışdır" button: the clipboard's text, wherever the till runs.
//
// The exe asks its own shell (electron/main.ts, 'clipboard:read'), because its
// page is not allowed to read the clipboard itself. A browser or the APK asks
// the browser, which may say no. null means "could not read it": the box is
// still there for Ctrl+V or a long press.

/** What to tell someone when the button could not read the clipboard: a
 *  phone has no Ctrl+V, there the box takes a long press. */
export function pasteHint(): string {
  // The APK calls itself isDesktop for printing, but it is a phone: it said
  // Ctrl+V on a tablet with no keyboard (review, 2026-12-12).
  const touch = typeof window !== 'undefined'
    && (!window.posNative?.isDesktop || 'PosAndroid' in window)
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(pointer: coarse)').matches;
  return touch
    ? 'Kopyalanmış keçid tapılmadı. Xanaya uzun basıb "Yapışdır" seçin.'
    : 'Kopyalanmış keçid tapılmadı. Ctrl+V ilə yapışdırın.';
}

export async function readPasted(): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  try {
    const native = window.posNative?.readClipboard;
    const text = native ? await native() : await navigator.clipboard?.readText?.();
    return typeof text === 'string' && text.trim() ? text.trim() : null;
  } catch {
    return null;
  }
}
