export function copyText(text: string): void {
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(() => copyWithTextarea(text));
  else copyWithTextarea(text);
}

function copyWithTextarea(text: string): void {
  const area = Object.assign(document.createElement("textarea"), { value: text, className: CLIPBOARD_BUFFER });
  area.style.cssText = "position:fixed;opacity:0";
  const putTextUnchanged = (event: ClipboardEvent) => {
    if (!event.clipboardData) return;
    event.clipboardData.setData("text/plain", text);
    event.preventDefault();
  };
  document.body.append(area);
  area.select();
  document.addEventListener("copy", putTextUnchanged);
  document.execCommand("copy");
  document.removeEventListener("copy", putTextUnchanged);
  area.remove();
}

export const CLIPBOARD_BUFFER = "clipboard-buffer";
