/** Hands a scanned barcode from the scanner screen back to the screen that opened it. */
type Handler = (code: string) => void;
let handler: Handler | null = null;

export function onNextScan(h: Handler) {
  handler = h;
}

export function deliverScan(code: string): boolean {
  const h = handler;
  handler = null;
  if (!h) return false;
  h(code);
  return true;
}
