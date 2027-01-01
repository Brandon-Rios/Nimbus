// Generated from src/catalog.ts by npm run build. Edit the TypeScript source.
// Marketplace catalog: ready-made bots (templates) and plugins (MCP connectors).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STUDIO_APPS } from './studioapps.js';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASK = ['Bash(git push*)', 'Bash(rm -rf*)', 'Bash(*gh pr merge*)', 'mcp__*send*', 'mcp__*delete*', 'mcp__*pay*', 'mcp__*create_event*'];
// shape: the avatar look as "hat/glasses[/body/face/extra]" (see HATS, GLASSES, BODIES, FACES, EXTRAS in public/app.js)
export const TEMPLATES = [];
for (const t of TEMPLATES)
    t.approval_rules = t.approval_rules || ASK;
// Chrome DevTools works in a browser that may hold sign-ins, on the server itself: no file: pages, no cookies or tokens in
// network output, and nothing reported to Google (usage statistics, traced page addresses).
export const DEVTOOLS = ['-y', 'chrome-devtools-mcp@latest', '--no-file-navigations', '--redact-network-headers', '--no-usage-statistics', '--no-performance-crux'];
// Plugins are MCP servers attached to a bot's runs.
// kind 'mcp': Nimbus launches it; `fields` are secrets the user fills in once.
// kind 'claude': a claude.ai connector, connected in Claude's settings and available to every bot.
export const PLUGINS = [
    { id: 'gmail', name: 'Gmail', category: 'Featured', kind: 'claude', icon: 'M', color: '#ea4335', desc: 'Search, read, draft, and manage email.', connectUrl: 'https://claude.ai/settings/connectors' },
    { id: 'google-calendar', name: 'Google Calendar', category: 'Featured', kind: 'claude', icon: '31', color: '#4285f4', desc: 'Search events and schedule meetings.', connectUrl: 'https://claude.ai/settings/connectors' },
    { id: 'google-drive', name: 'Google Drive', category: 'Featured', kind: 'claude', icon: 'D', color: '#0f9d58', desc: 'Search, read, create, and share files.', connectUrl: 'https://claude.ai/settings/connectors' },
    {
        id: 'github', name: 'GitHub', category: 'Featured', kind: 'mcp', icon: 'GH', color: '#24292f', desc: 'Issues, pull requests, code search and reviews.',
        fields: [{ key: 'GITHUB_TOKEN', label: 'Personal access token', help: 'github.com/settings/tokens' }],
        server: (s) => ({ type: 'http', url: 'https://api.githubcopilot.com/mcp/', headers: { Authorization: `Bearer ${s.GITHUB_TOKEN}` } })
    },
    {
        id: 'browser', name: 'Browser', category: 'Productivity', kind: 'mcp', icon: '◎', color: '#2d9cdb', desc: 'Open websites, search, click, type and take screenshots (Playwright). Watch it live in the chat’s Browser pane, or in Computer if the bot has its own.',
        fields: [], server: () => ({ command: process.execPath, args: [path.join(HERE, 'bin', 'browser-mcp.mjs')] })
    },
    {
        id: 'devtools', name: 'Chrome DevTools', category: 'Development', kind: 'mcp', icon: 'DT', color: '#1a73e8', desc: 'Debug web pages: console errors, network requests, performance traces and page audits. Uses the bot’s own browser, the one in the Browser pane.',
        fields: [], server: () => ({ command: process.execPath, args: [path.join(HERE, 'bin', 'browser-mcp.mjs'), ...DEVTOOLS] })
    },
    {
        id: 'deepwiki', name: 'DeepWiki', category: 'Development', kind: 'mcp', icon: 'DW', color: '#0ea5e9', desc: 'Ask how any public GitHub repository works. Questions go to DeepWiki (by Devin); no account needed.',
        fields: [], server: () => ({ type: 'http', url: 'https://mcp.deepwiki.com/mcp' })
    },
    {
        id: 'notion', name: 'Notion', category: 'Productivity', kind: 'mcp', icon: 'N', color: '#111111', desc: 'Search, read and update pages and databases.',
        fields: [{ key: 'NOTION_TOKEN', label: 'Integration token', help: 'notion.so/profile/integrations' }],
        server: (s) => ({ command: 'npx', args: ['-y', '@notionhq/notion-mcp-server'], env: { NOTION_TOKEN: s.NOTION_TOKEN } })
    },
    // Slack's own MCP server needs an OAuth sign-in, so it goes through claude.ai (the bot-token npm server is deprecated).
    { id: 'slack', name: 'Slack', category: 'Productivity', kind: 'claude', icon: '#', color: '#4a154b', desc: 'Read channels, post messages and reply in threads.', connectUrl: 'https://claude.ai/settings/connectors' },
    {
        id: 'airtable', name: 'Airtable', category: 'Productivity', kind: 'mcp', icon: 'A', color: '#fcb400', desc: 'Read and update bases, tables and records.',
        fields: [{ key: 'AIRTABLE_API_KEY', label: 'Personal access token', help: 'airtable.com/create/tokens' }],
        server: (s) => ({ command: 'npx', args: ['-y', 'airtable-mcp-server'], env: { AIRTABLE_API_KEY: s.AIRTABLE_API_KEY } })
    },
    {
        id: 'brave-search', name: 'Brave Search', category: 'Research', kind: 'mcp', icon: 'B', color: '#fb542b', desc: 'Web, news and local search with fresh results.',
        fields: [{ key: 'BRAVE_API_KEY', label: 'API key', help: 'brave.com/search/api' }],
        server: (s) => ({ command: 'npx', args: ['-y', '@brave/brave-search-mcp-server'], env: { BRAVE_API_KEY: s.BRAVE_API_KEY } })
    },
    {
        id: 'context7', name: 'Context7', category: 'Research', kind: 'mcp', icon: 'C7', color: '#10b981', desc: 'Up-to-date library and framework docs for coding bots.',
        fields: [], server: () => ({ type: 'http', url: 'https://mcp.context7.com/mcp' })
    },
    // 3D apps on your PC, through the PC link (pcapps.js). Needs the app allowed on the PC and the bot under Settings → Your PC.
    ...STUDIO_APPS.map(({ heavy: _h, ...a }) => ({ ...a, category: a.craft ? 'ArtCraft' : '3D studio', kind: 'mcp', fields: [], server: () => ({ command: process.execPath, args: [path.join(HERE, 'bin', 'pc-mcp.mjs'), a.id] }) }))
];
export const publicPlugin = ({ server = undefined, ...p }) => ({ ...p, fields: (p.fields || []).map(({ key, label, help }) => ({ key, label, help })) });
