export function listStep(event: KeyboardEvent): -1 | 0 | 1 {
  const ctrlItself = event.ctrlKey && !event.metaKey && !event.altKey;
  if (event.key === "ArrowDown" || (ctrlItself && event.code === "KeyN")) return 1;
  if (event.key === "ArrowUp" || (ctrlItself && event.code === "KeyP")) return -1;
  return 0;
}
