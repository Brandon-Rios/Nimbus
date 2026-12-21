// Generated from src/public/characters.ts by npm run build. Edit the TypeScript source.
// Stable storage IDs, display names, signature colors and expressions.
export const characters = {
    cloud: ['Cloud', '#d4efff', 'calm'],
    blob: ['Slime', '#a7f6cf', 'happy'],
    ghost: ['Ghost', '#dacaff', 'surprised'],
    box: ['Robot', '#ffe091', 'smile'],
    cat: ['Cat', '#ffab9d', 'wink'],
    mushroom: ['Mushroom', '#ff385c', 'smile'],
    frog: ['Frog', '#b9ef48', 'smile'],
    star: ['Star', '#ffda76', 'happy'],
    axolotl: ['Axolotl', '#ffbfd9', 'smile'],
    dragon: ['Dragon', '#62e5dc', 'smile'],
    squid: ['Squid', '#d595ff', 'smile'],
    bee: ['Bee', '#ffda68', 'happy'],
    fox: ['Fox', '#ff9038', 'cat'],
    penguin: ['Penguin', '#394e99', 'smile'],
    cactus: ['Cactus', '#94e957', 'happy']
};
// Stepped paths on a 28-unit canvas. The face and wearables are separate layers.
function characterBody(body, color, hat) {
    const c = /^#[a-f0-9]{6}$/i.test(color) ? color : characters[body][1];
    const ink = '#10163c', cream = '#fff2d9', white = '#fff', gold = '#ffdc74';
    const shade = '#221166', rose = '#ff4876';
    const path = (fill, d, opacity = 1) => `<path fill="${fill}" opacity="${opacity}" d="${d}"/>`;
    const pair = (svg) => svg + `<g transform="translate(28 0) scale(-1 1)">${svg}</g>`;
    const sides = (fill, d) => pair(path(fill, d));
    const shine = path(white, 'M8 8h3v1H9v2H7V9h1Z', .8);
    const round = 'M10 5h8v1h3v2h2v3h2v4h1v5h-2v2h-3v2H7v-2H4v-2H2v-5h1v-4h2V8h2V6h3Z';
    // Staggered copies make two bands of shadow without filters or shared SVG IDs.
    const puff = (d, tone = '#5031be', base = c) => `<g transform="translate(0 2)">${path(base, d)}${path(tone, d, .55)}</g>
     <g transform="translate(0 1)">${path(base, d)}${path(tone, d, .26)}</g>${path(base, d)}`;
    switch (body) {
        case 'cloud':
            return puff('M10 3h6v1h2v3h4v2h2v4h2v2h1v5h-2v2h-4v1h-4v1h-6v-1H7v-1H3v-2H1v-5h2v-2h2V9h2V6h2V4h1Z', '#005aff')
                + path('#579fff', 'M5 10h2v2h4v-1h1V8h-2v1H8V7h5v1h1v4h-2v1H7v-1H5ZM18 7h2v2h-1v1h-2V9h1Z')
                + path(ink, 'M5 10h2v1h4v-1h1V8H9v1h1v1H8V8h1V7h3v1h1v3h-2v1H7v-1H5Z');
        case 'blob': return puff(round, '#00a177') + shine;
        case 'ghost':
            return puff('M10 4h8v1h3v2h2v3h1v8h1v5h-3v-1h-2v2h-4v-2h-4v2H8v-2H6v1H3v-5h1v-8h1V7h2V5h3Z', '#7724f7')
                + path(white, 'M16 6h3v1h2v2h1v2h-1V9h-1V8h-2V7h-2Z', .8);
        case 'box':
            return sides('#ccd4ff', 'M1 12h4v7H1Z') + (hat === 'none' ? path(white, 'M13 3h2v5h-2Z') + path(rose, 'M12 1h4v4h-4Z') : '')
                + puff('M6 7h16v1h2v14h-2v1H6v-1H4V8h2Z', '#ff7800') + shine;
        case 'fox':
        case 'cat':
            return sides(c, 'M4 4h3v1h2v2h2v6H4Z') + sides(cream, 'M6 6h1v1h1v1h1v2H6Z')
                + (body === 'fox' ? sides(ink, 'M4 4h3v1h1v1H6v2H4Z') : '')
                + puff('M8 8h12v2h4v3h2v3h-2v2h3v2h-3v2h-5v2H9v-2H4v-2H1v-2h3v-2H2v-3h2v-3h4Z', '#ed344e')
                + sides('#cc4530', 'M11 8h2v3h-2Z')
                + path(cream, body === 'fox' ? 'M2 17h9v-1h6v1h9v3h-3v2h-5v2h-8v-2H5v-2H2Z' : 'M11 16h6v2h2v2h2v2h-4v1h-6v-1H7v-2h2v-2h2Z');
        case 'mushroom':
            return puff('M10 3h8v1h3v2h3v3h2v3h1v4H1v-4h1V9h2V6h3V4h3Z', '#99012d')
                + path(cream, 'M11 3h5v3h-5ZM5 7h3v3H5ZM18 8h4v3h-4Z')
                + puff('M6 13h16v2h2v6h-2v2h-4v1h-8v-1H6v-2H4v-6h2Z', '#e4a058', cream);
        case 'frog':
            return sides(c, 'M6 4h5v1h1v8H4V6h2Z') + sides('#fff', 'M6 5h5v5H6Z')
                + puff('M11 9h6v2h6v2h2v3h1v5h-2v2h-4v1H8v-1H4v-2H2v-5h1v-3h2v-2h6Z', '#509b00')
                + path(cream, 'M9 20h10v1h2v2H7v-2h2Z', .65);
        case 'star':
            return puff('M13 2h2v2h2v3h2v2h5v1h3v4h-2v2h-2v2h-1v3h1v4h-5v-1h-2v-1h-4v1h-2v1H5v-4h1v-3H5v-2H3v-2H1v-4h3V9h5V7h2V4h2Z', '#ff7700')
                + path(white, 'M13 5h2v1h-1v2h-2V6h1Z');
        case 'axolotl':
            return sides('#ff6381', 'M3 6h2v2h2v4H4v-2H2V7h1ZM0 12h3v1h3v3H2v-1H0ZM1 18h5v3H0v-2h1Z')
                + puff('M10 7h8v1h3v2h2v4h1v6h-2v2h-3v1H9v-1H6v-2H4v-6h1v-4h2V8h3Z', '#ec407c') + shine;
        case 'dragon':
            return sides(c, 'M1 8h3v1h4v6H4v-2H2v-2H1Z') + sides(gold, 'M6 3h2v2h2v2h1v3H7V8H6Z')
                + puff('M12 6h4v2h4v2h3v4h1v5h2v2h-3v2h-4v1H9v-1H5v-2H2v-2h2v-5h1v-4h3V8h4Z', '#006ebf')
                + path('#159cad', 'M13 3h2v2h1v4h-1v2h-2V9h-1V5h1Z') + sides(white, 'M11 19h1v2h-1Z');
        case 'squid':
            return sides(c, 'M6 19h2v5H6v1H2v-1H1v-3h3v1H3v1h3ZM10 20h2v5H9v-2h1ZM13 20h1v6h-1Z')
                + puff('M13 2h2v2h2v2h2v2h2v2h2v2h2v2h-4v6h-2v1H9v-1H7v-6H3v-2h2v-2h2V8h2V6h2V4h2Z', '#7222ce')
                + path(shade, 'M6 13h3v-1h10v1h3v1h-3v-1H9v1H6Z', .4);
        case 'bee':
            return sides('#a1e3ff', 'M2 7h4v2h2v11H1v-4h2v-2H1V9h1Z')
                + puff('M11 7h6v1h3v2h2v4h1v6h-2v2h-3v2h-8v-2H7v-2H5v-6h1v-4h2V8h3Z', '#ed8500')
                + sides('#343252', 'M7 4h3v2h2v3h-2V7H8V6H7Z') + sides(gold, 'M6 2h3v3H6Z')
                + path('#343252', 'M5 19h3v1h12v-1h3v2h-3v1H8v-1H5ZM10 23h8v2h-8Z');
        case 'penguin':
            return path(c, 'M13 6V3h2V2h2v2h-2v2Z') + puff(round, '#111840')
                + path('#f4f5ff', 'M8 10h4v1h1v1h2v-1h1v-1h4v2h2v3h1v5h-3v2H8v-2H5v-5h1v-3h2Z')
                + path('#ffac29', 'M12 17h4v2h-4Z');
        case 'cactus':
            return sides(c, 'M1 10h3v6h4v4H3v-1H1Z')
                + puff('M11 5h6v1h3v2h1v14h-2v2H9v-2H7V8h1V6h3Z', '#00854d')
                + sides('#168f4b', 'M9 9h1v3H9ZM10 20h1v3h-1Z')
                + (hat === 'none' ? path(rose, 'M13 2h2v1h2v3h-2v1h-2V6h-2V3h2Z') + path(gold, 'M13 4h2v1h-2Z') : '');
    }
}
// A bot's look is stored in `shape` as "hat/glasses/body/face/extra". Older bots only have
// "hat/glasses"; the missing parts fall back to the original cloud with a smile.
const HATS = ['none', 'cap', 'beanie', 'tophat', 'crown', 'party', 'headphones', 'halo', 'wizard', 'chef', 'cowboy', 'bow', 'flower', 'horns', 'antenna', 'santa', 'sprout', 'beret'];
const GLASSES = ['none', 'shades', 'specs', 'monocle', 'visor', '3d', 'round', 'heart', 'star', 'eyepatch', 'goggles', 'neon'];
const BODIES = Object.keys(characters);
const FACES = ['smile', 'happy', 'wink', 'surprised', 'sleepy', 'cat', 'tongue', 'mustache', 'grumpy', 'calm'];
const EXTRAS = ['none', 'bowtie', 'scarf', 'tie', 'sparkles', 'hearts', 'badge', 'music'];
export const LOOK_PARTS = [['body', BODIES, 'Character'], ['face', FACES, 'Face'], ['hat', HATS, 'Hat'], ['glasses', GLASSES, 'Glasses'], ['extra', EXTRAS, 'Extra']];
const px = (x, y, w, h, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${extra}/>`;
export function outfit(b) {
    const [hat, glasses, body, face, extra] = String(b?.shape || '').split('/');
    const pick = (v, list) => (list.includes(v) ? v : list[0]);
    return { hat: pick(hat, HATS), glasses: pick(glasses, GLASSES), body: pick(body, BODIES), face: pick(face, FACES), extra: pick(extra, EXTRAS) };
}
export const lookShape = (l) => [l.hat, l.glasses, l.body, l.face, l.extra].join('/');
export function critter(color, look = {}, overlay) {
    const { hat = 'none', glasses = 'none', body = 'cloud', face = 'smile', extra = 'none' } = look;
    const lightFace = /^#[a-f0-9]{6}$/i.test(color) && !['mushroom', 'penguin'].includes(body)
        && [1, 3, 5].reduce((t, i) => t + parseInt(color.slice(i, i + 2), 16), 0) < 300;
    const ink = lightFace ? '#fff' : '#10163c';
    const eyeInk = body === 'frog' ? '#10163c' : ink;
    const narrow = ['squid', 'cactus'].includes(body);
    let s = `<g transform="scale(.5)">${characterBody(body, color, hat)}</g>`;
    s += `<g transform="translate(${narrow ? '1.4 1' : '0 1'}) scale(${narrow ? '.8' : '1'} 1)">`;
    // Face: eyes, cheeks and mouth.
    const eye = (x) => px(x, 6, 1.3, 1.5, eyeInk, ' class="eye"') + px(x + 0.4, 6.2, 0.45, 0.45, '#fff', ' class="eye"');
    const closed = (x) => px(x - 0.1, 6.7, 1.5, 0.45, eyeInk);
    const arc = (x) => px(x - .25, 6.4, .55, .65, eyeInk) + px(x + .25, 6, .8, .55, eyeInk) + px(x + 1, 6.4, .55, .65, eyeInk);
    const blush = (x) => px(x, 7.7, 1.6, .55, '#ff6196') + px(x + .55, 7.2, .5, 1.55, '#ff6196');
    const cheeks = blush(2.1) + blush(10.3);
    const smile = body === 'frog' ? px(5, 7.5, 4, .6, ink) + px(4.5, 7, .6, .6, ink) + px(8.9, 7, .6, .6, ink) : px(6.1, 7.6, 0.4, 0.4, ink) + px(6.5, 8, 1, 0.4, ink) + px(7.5, 7.6, 0.4, 0.4, ink);
    const eyes = (svg) => body === 'frog' ? `<g transform="translate(0 -3.9)">${svg}</g>` : svg;
    s += cheeks + {
        calm: eyes(px(3.7, 6.5, 1.6, .5, eyeInk) + px(3.3, 6, .5, .6, eyeInk) + px(5.2, 6, .5, .6, eyeInk)
            + px(8.7, 6.5, 1.6, .5, eyeInk) + px(8.3, 6, .5, .6, eyeInk) + px(10.2, 6, .5, .6, eyeInk)) + smile,
        smile: eyes(eye(3.8) + eye(8.9)) + smile,
        happy: eyes(arc(3.8) + arc(8.9)) + px(5.9, 7.5, 2.2, 1, ink) + px(6.3, 8, 1.4, 0.65, '#e2475f'),
        wink: eyes(eye(3.8) + arc(8.9)) + smile,
        surprised: eyes(eye(3.8) + eye(8.9)) + px(6.4, 7.6, 1.2, 1.2, ink),
        sleepy: eyes(closed(3.8) + closed(8.9)) + px(6.5, 8, 1, 0.4, ink) + px(11.6, 3.2, 0.9, 0.3, ink) + px(12.2, 2.9, 0.3, 0.3, ink) + px(11.6, 2.6, 0.9, 0.3, ink),
        cat: eyes(eye(3.8) + eye(8.9)) + px(5.9, 7.7, 0.4, 0.4, ink) + px(6.3, 8.1, 0.6, 0.4, ink) + px(6.8, 7.7, 0.4, 0.4, ink) + px(7.1, 8.1, 0.6, 0.4, ink) + px(7.6, 7.7, 0.4, 0.4, ink),
        tongue: eyes(eye(3.8) + eye(8.9)) + smile + px(6.6, 8.3, 0.8, 0.7, '#e2475f'),
        mustache: eyes(eye(3.8) + eye(8.9)) + px(5.3, 7.6, 3.4, 0.6, '#5a3a22') + px(4.9, 7.9, 0.6, 0.5, '#5a3a22') + px(8.5, 7.9, 0.6, 0.5, '#5a3a22'),
        grumpy: eyes(eye(3.8) + eye(8.9) + px(3.6, 5.4, 1.5, 0.35, ink) + px(8.9, 5.4, 1.5, 0.35, ink)) + px(6.1, 8, 0.4, 0.4, ink) + px(6.5, 7.7, 1, 0.4, ink) + px(7.5, 8, 0.4, 0.4, ink)
    }[face];
    const E = 6, L = 3.3, R = 8.4;
    const heart = (x, y, f) => px(x, y, 0.8, 0.8, f) + px(x + 1.2, y, 0.8, 0.8, f) + px(x - 0.2, y + 0.5, 2.4, 0.8, f) + px(x + 0.3, y + 1.2, 1.4, 0.6, f) + px(x + 0.7, y + 1.7, 0.6, 0.4, f);
    const star = (x, y, f, k = 1) => px(x + 0.8 * k, y, 0.6 * k, 2.2 * k, f) + px(x, y + 0.8 * k, 2.2 * k, 0.6 * k, f) + px(x + 0.4 * k, y + 0.4 * k, 1.4 * k, 1.4 * k, f);
    s += eyes({
        none: '',
        shades: px(L, E - 0.2, 2.4, 1.8, '#111') + px(R, E - 0.2, 2.4, 1.8, '#111') + px(L + 2.4, E + 0.3, R - L - 2.4, 0.45, '#111') + px(L + 0.3, E + 0.1, 0.7, 0.35, '#fff', ' opacity=".55"') + px(R + 0.3, E + 0.1, 0.7, 0.35, '#fff', ' opacity=".55"'),
        specs: `<g fill="rgba(255,255,255,.25)" stroke="${ink}" stroke-width=".4">${px(L, E - 0.3, 2.4, 2, '')}${px(R, E - 0.3, 2.4, 2, '')}</g>` + px(L + 2.4, E + 0.4, R - L - 2.4, 0.4, ink),
        monocle: `<rect x="${R - 0.1}" y="${E - 0.4}" width="2.6" height="2.2" rx="1" fill="rgba(255,255,255,.25)" stroke="#f5c542" stroke-width=".4"/>` + px(R + 2.2, E + 1.8, 0.4, 2, '#f5c542'),
        visor: px(1.5, E - 0.4, 11, 2.1, '#48d6f0') + px(1.5, E - 0.4, 11, 0.55, '#b8f3ff') + px(3.8, E + 0.1, 1.3, 1.1, '#0b3a44', ' opacity=".55"') + px(8.9, E + 0.1, 1.3, 1.1, '#0b3a44', ' opacity=".55"'),
        '3d': `<g stroke="#f4f4f4" stroke-width=".4">${px(L, E - 0.3, 2.4, 2, '#e2475f')}${px(R, E - 0.3, 2.4, 2, '#3fb6e8')}</g>` + px(L + 2.4, E + 0.4, R - L - 2.4, 0.4, '#f4f4f4'),
        round: `<g fill="rgba(255,255,255,.2)" stroke="#b07a3b" stroke-width=".45"><circle cx="${L + 1.2}" cy="${E + 0.7}" r="1.35"/><circle cx="${R + 1.2}" cy="${E + 0.7}" r="1.35"/></g>` + px(L + 2.5, E + 0.5, R - L - 2.6, 0.35, '#b07a3b'),
        heart: heart(L + 0.2, E - 0.3, '#e84fa0') + heart(R + 0.2, E - 0.3, '#e84fa0') + px(L + 2.4, E + 0.3, R - L - 2.4, 0.4, '#e84fa0'),
        star: star(L + 0.1, E - 0.5, '#f5c542') + star(R + 0.1, E - 0.5, '#f5c542') + px(L + 2.3, E + 0.4, R - L - 2.2, 0.4, '#f5c542'),
        eyepatch: px(R - 0.1, E - 0.4, 2.6, 2.2, '#111') + px(1, E - 1.6, R - 1, 0.4, '#111') + px(R + 2.5, E - 0.4, 2, 0.4, '#111'),
        neon: px(2.8, 5.8, 8.4, 1.9, '#432477') + px(3, 6, 8, .5, '#55fcff') + px(4, 7, 6, .4, '#ff72d1'),
        goggles: px(1.2, E + 0.2, 11.6, 0.6, '#5a3a22') + `<g stroke="#8a8f98" stroke-width=".5" fill="#9be7c4" fill-opacity=".55">${px(L - 0.2, E - 0.5, 2.8, 2.4, '')}${px(R - 0.2, E - 0.5, 2.8, 2.4, '')}</g>`
    }[glasses] || '');
    if (overlay) {
        const base = /^#[a-f0-9]{6}$/i.test(color) ? color : characters[body][1];
        const muzzle = { mushroom: '#fff2d9', penguin: '#f4f5ff', cat: '#fff2d9', fox: '#fff2d9' };
        s += overlay(ink, ['mushroom', 'penguin'].includes(body) ? muzzle[body] : base, muzzle[body] || base, eyes);
    }
    s += '</g>';
    const X = 7, T = body === 'frog' ? 2 : ['box', 'fox', 'cat', 'axolotl', 'bee'].includes(body) ? 4 : 3;
    s += {
        beret: px(4, T - 1.6, 5.5, 1.5, '#ed4568') + px(5, T - .2, 5, .6, '#ac2141') + px(6, T - 2.2, .7, .7, '#ed4568'),
        none: '',
        cap: px(X - 2.5, T - 1.6, 5, 1.9, '#2f6fed') + px(X + 1.5, T - 0.2, 4, 0.9, '#2356c4') + px(X - 0.5, T - 2, 1, 0.5, '#2356c4'),
        beanie: px(X - 2.5, T - 2.2, 5, 1.8, '#1f9d6b') + px(X - 3, T - 0.6, 6, 1, '#167a52') + px(X - 0.5, T - 3.1, 1, 1, '#f4f4f4'),
        tophat: px(X - 1.8, T - 4, 3.6, 3.4, '#1b1b1b') + px(X - 1.8, T - 1.4, 3.6, 0.6, '#e2475f') + px(X - 2.9, T - 0.6, 5.8, 0.9, '#1b1b1b'),
        crown: px(X - 2.5, T - 1, 5, 1.1, '#f5c542') + px(X - 2.5, T - 2.1, 1, 1.1, '#f5c542') + px(X - 0.5, T - 2.5, 1, 1.5, '#f5c542') + px(X + 1.5, T - 2.1, 1, 1.1, '#f5c542') + px(X - 0.5, T - 0.8, 1, 0.7, '#e2475f'),
        party: px(X - 2, T - 0.8, 4, 1, '#e84fa0') + px(X - 1.5, T - 1.8, 3, 1, '#f5c542') + px(X - 1, T - 2.8, 2, 1, '#e84fa0') + px(X - 0.5, T - 3.8, 1, 1, '#3fb6e8'),
        headphones: px(2.2, T - 0.3, 9.6, 0.7, '#262626') + px(1.6, T + 0.2, 0.8, 2.5, '#262626') + px(11.6, T + 0.2, 0.8, 2.5, '#262626') + px(0.2, 5, 1.8, 2.6, '#262626') + px(12, 5, 1.8, 2.6, '#262626'),
        halo: `<ellipse cx="${X + 3}" cy="${T - 1.6}" rx="2.8" ry=".8" fill="none" stroke="#8b93f5" stroke-width=".55"/>`,
        wizard: px(X - 3, T - 0.6, 6.5, 0.9, '#5b3fc4') + px(X - 2, T - 1.6, 4.5, 1, '#6b4fe0') + px(X - 1.2, T - 2.6, 3, 1, '#6b4fe0') + px(X - 0.4, T - 3.6, 1.8, 1, '#6b4fe0') + px(X + 0.6, T - 4.3, 1.2, 0.8, '#6b4fe0') + px(X - 1, T - 1.4, 0.6, 0.6, '#f5c542') + px(X + 1.2, T - 2.4, 0.5, 0.5, '#f5c542'),
        chef: px(X - 2.2, T - 1.2, 4.4, 1.4, '#f4f4f4') + px(X - 2.6, T - 3, 1.9, 1.9, '#f4f4f4') + px(X - 1, T - 3.5, 2, 2.4, '#f4f4f4') + px(X + 0.7, T - 3, 1.9, 1.9, '#f4f4f4') + px(X - 2.2, T - 0.2, 4.4, 0.4, '#c9ccd4'),
        cowboy: px(X - 4, T - 0.4, 8, 0.9, '#8a5a2b') + px(X - 4.4, T - 0.9, 1, 0.7, '#8a5a2b') + px(X + 3.4, T - 0.9, 1, 0.7, '#8a5a2b') + px(X - 2, T - 2.6, 4, 2.3, '#a86d35') + px(X - 2, T - 1, 4, 0.5, '#5a3a22'),
        bow: px(X + 1.5, T - 1.2, 1.6, 1.8, '#e84fa0') + px(X + 4, T - 1.2, 1.6, 1.8, '#e84fa0') + px(X + 3, T - 0.8, 1.1, 1.1, '#c23a84'),
        flower: px(X + 2.6, T - 2.4, 1.1, 1.1, '#ff9fb5') + px(X + 1.5, T - 1.3, 1.1, 1.1, '#ff9fb5') + px(X + 3.7, T - 1.3, 1.1, 1.1, '#ff9fb5') + px(X + 2.6, T - 0.2, 1.1, 1.1, '#ff9fb5') + px(X + 2.6, T - 1.3, 1.1, 1.1, '#f5c542'),
        horns: px(2.2, T - 1, 1.2, 1.2, '#e2475f') + px(1.6, T - 2.2, 1, 1.4, '#e2475f') + px(10.6, T - 1, 1.2, 1.2, '#e2475f') + px(11.4, T - 2.2, 1, 1.4, '#e2475f'),
        antenna: px(X + 1.2, T - 3, 0.5, 3, ink) + px(X + 0.8, T - 4, 1.3, 1.3, '#48d6f0') + px(X + 1, T - 3.8, 0.4, 0.4, '#fff'),
        santa: px(X - 2.6, T - 0.6, 5.6, 1.1, '#f4f4f4') + px(X - 2, T - 2, 4.4, 1.5, '#e2475f') + px(X - 0.6, T - 3, 3, 1.1, '#e2475f') + px(X + 2, T - 2.6, 1.1, 1.1, '#e2475f') + px(X + 2.8, T - 2.2, 1.1, 1.1, '#f4f4f4'),
        sprout: px(X + 1.3, T - 2, 0.45, 2, '#1f9d6b') + px(X - 0.2, T - 2.8, 1.5, 0.9, '#3ccf8e') + px(X + 1.7, T - 3.3, 1.7, 1, '#3ccf8e')
    }[hat] || '';
    const collar = ['tie', 'bowtie', 'scarf', 'badge'].includes(extra);
    if (collar)
        s += '<g transform="translate(0 1.2)">';
    s += {
        none: '',
        music: px(11, 1, 2.5, .6, '#ff80cb') + px(11, 1, .5, 2, '#ff80cb') + px(13, 1, .5, 2, '#ff80cb') + px(10, 3, 1.5, 1, '#ff80cb') + px(12, 3, 1.5, 1, '#ff80cb'),
        bowtie: px(5.2, 8.9, 1.5, 1.2, '#e2475f') + px(7.3, 8.9, 1.5, 1.2, '#e2475f') + px(6.6, 9.1, 0.8, 0.8, '#b8324a'),
        scarf: px(1.5, 8.6, 11, 1, '#f08a3c') + px(9, 9.4, 1.4, 2, '#f08a3c') + px(9, 10.9, 1.4, 0.4, '#c96a26') + px(3, 8.6, 0.5, 1, '#c96a26', ' opacity=".6"') + px(6, 8.6, 0.5, 1, '#c96a26', ' opacity=".6"'),
        tie: px(6.4, 8.7, 1.2, 0.8, '#2f6fed') + px(6.2, 9.4, 1.6, 1.6, '#2f6fed') + px(6.6, 10.9, 0.8, 0.5, '#2f6fed'),
        sparkles: star(11.2, 0.6, '#f5c542', 0.8) + star(0.4, 2.6, '#f5c542', 0.6) + px(12.6, 4.4, 0.5, 0.5, '#f5c542'),
        hearts: heart(11.3, 1, '#e84fa0') + heart(0.5, 2.8, '#ff9fb5'),
        badge: `<circle cx="10.2" cy="9.3" r="1.1" fill="#f5c542" stroke="${ink}" stroke-width=".3"/>` + px(9.9, 9, 0.6, 0.6, '#e2475f')
    }[extra] || '';
    if (collar)
        s += '</g>';
    const top = { wizard: 4.3, chef: 3.5, party: 3.8, tophat: 4, antenna: 4, sprout: 3.3, beanie: 3.1, beret: 2.2, crown: 2.5, halo: 2.7, cowboy: 2.6, santa: 3 };
    const lift = Math.max(0, (top[hat] || 0) - T);
    const scale = 14 / (14 + lift);
    return lift ? `<g transform="translate(${7 * (1 - scale)} ${lift * scale}) scale(${scale})">${s}</g>` : s;
}
