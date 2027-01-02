// Generated from src/public/shortcuts.ts by npm run build. Edit the TypeScript source.
// A binding is "Ctrl+Alt+Shift+Meta+<KeyboardEvent.code>" (code = the physical key, so layouts don't matter).
export const KB = [
    ['split-right', 'Split pane right', 'Ctrl+Alt+Backslash'], ['split-down', 'Split pane down', 'Ctrl+Alt+Minus'],
    ['close', 'Close pane', 'Ctrl+Alt+KeyW'], ['zoom', 'Zoom pane / show all', 'Ctrl+Alt+Enter'],
    ['next', 'Next pane', 'Ctrl+Alt+ArrowRight'], ['prev', 'Previous pane', 'Ctrl+Alt+ArrowLeft'],
    ['float', 'Open this in its own window', 'Ctrl+Alt+KeyO'],
    ['sidebar', 'Show / hide the sidebar', 'Ctrl+KeyB'], ['shortcuts', 'Keyboard shortcuts', 'Ctrl+Slash'],
    ['new-thread', 'New thread', 'Ctrl+Alt+KeyN'], ['next-chat', 'Next chat', 'Alt+ArrowDown'], ['prev-chat', 'Previous chat', 'Alt+ArrowUp'],
    ['settings', 'Settings', 'Ctrl+Comma'], ['search', 'Search messages', 'Ctrl+Shift+KeyF']
];
export const kbMine = () => { try {
    return JSON.parse(localStorage.keybinds || '{}');
}
catch {
    return {};
} };
export function kbGet(act) { const m = kbMine(); return act in m ? m[act] : KB.find((k) => k[0] === act)?.[2] || ''; }
export const comboOf = (e) => [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', e.code].filter(Boolean).join('+');
const KEYNAME = { Backslash: '\\', Minus: '-', Equal: '=', Slash: '/', Period: '.', Comma: ',', Semicolon: ';', Quote: "'", BracketLeft: '[', BracketRight: ']', Backquote: '`',
    ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Space: 'Space', Enter: 'Enter', Escape: 'Esc', Tab: 'Tab', Backspace: 'Backspace' };
export function kbLabel(c) {
    if (!c)
        return 'none';
    return c.split('+').map((p) => KEYNAME[p] || p.replace(/^Key|^Digit|^Numpad/, '').replace('Meta', /Mac/.test(navigator.platform) ? '⌘' : 'Win')).join('+');
}
