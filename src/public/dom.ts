// Event delegation also sees clicks on nested SVG icons and non-element targets.
export function closestHtml(target: EventTarget | null, selector: string): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  const match = target.closest(selector);
  return match instanceof HTMLElement ? match : null;
}

export function formControl(form: HTMLFormElement, name: string) {
  const item = form.elements.namedItem(name);
  if (item instanceof HTMLInputElement || item instanceof HTMLTextAreaElement || item instanceof HTMLSelectElement) return item;
  throw new Error('Missing form field ' + name);
}

export function checkBox(input: Element, checked: boolean) {
  if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox') throw new Error('Expected checkbox');
  input.checked = checked;
}
