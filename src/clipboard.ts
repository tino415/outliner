export function copyText(text: string): void {
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(() => copyWithTextarea(text));
  else copyWithTextarea(text);
}

function copyWithTextarea(text: string): void {
  const area = Object.assign(document.createElement("textarea"), { value: text, className: CLIPBOARD_BUFFER });
  area.style.cssText = "position:fixed;opacity:0";
  document.body.append(area);
  area.select();
  document.execCommand("copy");
  area.remove();
}

export const CLIPBOARD_BUFFER = "clipboard-buffer";
