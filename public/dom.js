// Generated from src/public/dom.ts by npm run build. Edit the TypeScript source.
// Event delegation also sees clicks on nested SVG icons and non-element targets.
export function closestHtml(target, selector) {
    if (!(target instanceof Element))
        return null;
    const match = target.closest(selector);
    return match instanceof HTMLElement ? match : null;
}
export function formControl(form, name) {
    const item = form.elements.namedItem(name);
    if (item instanceof HTMLInputElement || item instanceof HTMLTextAreaElement || item instanceof HTMLSelectElement)
        return item;
    throw new Error('Missing form field ' + name);
}
export function checkBox(input, checked) {
    if (!(input instanceof HTMLInputElement) || input.type !== 'checkbox')
        throw new Error('Expected checkbox');
    input.checked = checked;
}
