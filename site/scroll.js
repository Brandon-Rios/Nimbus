// Scroll effects: the sky turns from night to sunrise, clouds drift past, bots hop in and screens tilt flat.
{
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const $ = (s) => [...document.querySelectorAll(s)];
  const clamp = (n) => Math.min(1, Math.max(0, n));

  const start = () => {
    const root = document.documentElement;
    const sky = document.createElement('div');
    sky.id = 'sky';
    sky.setAttribute('aria-hidden', 'true');
    const cloud = 'M4 6h2V4h3V2h5v2h3v2h4v2h3v3H0V8h4z';
    // left %, top in screens, width px, speed (how far it moves per pixel scrolled), opacity
    const puffs = [[-3, .3, 260, .10, .16], [82, .7, 300, .14, .18], [6, 1.25, 190, .2, .22], [70, 1.6, 230, .26, .2], [-6, 2.1, 360, .34, .22], [86, 2.5, 260, .3, .24], [20, 3, 200, .24, .16], [62, 3.3, 340, .4, .2]];
    sky.innerHTML = '<div class="night"></div><div class="dusk"></div><div class="dawn"></div>'
      + '<svg class="twinkle" width="100%" height="140%"><defs>' + document.getElementById('st').outerHTML.replace('id="st"', 'id="st2"') + '</defs><rect width="100%" height="100%" fill="url(#st2)"/></svg>'
      + '<svg class="sun" viewBox="0 0 20 20" shape-rendering="crispEdges"><path fill="#ffdca6" opacity=".35" d="M6 0h8v2h3v1h1v3h2v8h-2v3h-1v1h-3v2H6v-2H3v-1H2v-3H0V6h2V3h1V2h3z"/><path fill="#ffe091" d="M7 3h6v1h2v1h1v2h1v6h-1v2h-1v1h-2v1H7v-1H5v-1H4v-2H3V7h1V5h1V4h2z"/></svg>'
      + puffs.map(([x, , w, , o]) => `<svg class="puff" viewBox="0 0 24 11" shape-rendering="crispEdges" style="left:${x}%;top:0;width:min(${w}px,48vw);opacity:${o}"><path fill="#cdd6ff" d="${cloud}"/></svg>`).join('');
    document.body.prepend(sky);

    // Nimbus flies down the margin beside you, on screens wide enough to have one.
    const pilot = document.createElement('img');
    pilot.id = 'pilot'; pilot.src = 'img/icon-192.png'; pilot.alt = '';
    document.body.append(pilot);
    root.classList.add('fx');

    const [night, dusk, dawn, stars, sun, ...clouds] = sky.children;
    const shots = $('.shot'), bots = $('.bots li'), h1 = document.querySelector('h1'), player = document.querySelector('.player'), chips = $('.chips li');
    let H, W, end, feat, get, tops, row, foot, film, chipTop, speed = 0, at = scrollY, raf = 0;

    // Positions are measured only when the layout changes, never while scrolling.
    const measure = () => {
      H = innerHeight; W = innerWidth; end = root.scrollHeight - H;
      const y = (e) => { let t = 0; for (; e; e = e.offsetParent) t += e.offsetTop; return t; };
      feat = y(document.getElementById('features'));
      get = y(document.getElementById('get'));
      tops = shots.map((s) => [y(s), s.offsetHeight, s.closest('article:nth-child(even)') ? 1 : -1]);
      row = y(document.querySelector('.bots'));
      film = [y(player), player.offsetHeight];
      chipTop = y(document.querySelector('.two'));
      foot = document.querySelector('footer').offsetHeight;
      sun.style.bottom = foot + 'px';
      at = scrollY;
      draw();
    };

    const draw = () => {
      const late = clamp((at - feat + H * .6) / (get - feat - H));
      const morning = clamp((at + H * .75 - get) / Math.max(1, Math.min(H * .7, end + H * .75 - get)));
      dusk.style.opacity = late;
      dawn.style.opacity = morning;
      stars.style.opacity = .9 - late * .5 - morning * .4;
      stars.style.transform = `translate3d(0,${(-at * .02) % (H * .18)}px,0) scaleY(${1 + Math.min(1.6, Math.abs(speed) / 45)})`;
      sun.style.transform = `translate3d(0,calc(${105 - morning * 58}% + ${(1 - morning) * foot}px),0)`;
      const loop = H * 3.8;
      clouds.forEach((c, i) => {
        const y = (((puffs[i][1] * H - at * puffs[i][3] + H * .5) % loop) + loop) % loop - H * .5;
        c.style.transform = `translate3d(${Math.sin(at / 900 + i) * 90}px,${y}px,0)`;
      });
      // Hero bots float up into line at their own pace, and never past it, so they can't cover the text above.
      const below = 1 - clamp((at + H - row) / (H * .55));
      if (at < row + H) bots.forEach((b, i) => { b.style.transform = `translate3d(0,${below * (W > 560 ? [90, 30, 130, 60, 110, 20][i] : [30, 0, 45][i % 3])}px,0)`; });
      // The headline flies up past you, and the film swings up to fill its frame.
      if (at < H) { const p = clamp(at / (H * .55)); h1.style.transform = `translate3d(0,${-at * .18}px,0) scale(${1 + p * .35})`; h1.style.opacity = 1 - p * p; }
      if (at + H > film[0] - H * .3 && at < film[0] + film[1]) { const p = 1 - clamp((at + H - film[0]) / (H * .8)); player.style.transform = `perspective(1200px) rotateX(${p * 38}deg) scale(${1 - p * .35})`; }

      // Model names fly in from all over and land in their rows.
      if (at + H > chipTop - H * .2 && at < chipTop + H) {
        chips.forEach((c, i) => {
          const p = (1 - clamp((at + H - chipTop - i * 14) / (H * .42))) ** 2;
          c.style.transform = `translate3d(${(i % 2 ? 1 : -1) * p * (W > 820 ? 320 : 90)}px,${p * (120 + i * 30)}px,0) rotate(${(i % 2 ? 1 : -1) * p * 70}deg)`;
        });
      }
      if (W >= 1360) pilot.style.transform = `translate3d(${Math.sin(at / 260) * 14}px,${H * .14 + at / Math.max(1, end) * H * .62}px,0) rotate(${Math.max(-28, Math.min(28, speed * .5))}deg)`;

      // Screens start tipped back and settle flat by the time they are centred.
      shots.forEach((s, i) => {
        const [top, h, side] = tops[i];
        if (top > at + H * 1.3 || top + h < at - H * .3) return;
        const k = 1 - clamp((at + H - top) / (H * .4 + h * .5));
        const amount = W > 820 ? 1 : .5;
        s.style.transform = `perspective(1200px) translate3d(${-side * k * 130 * (amount === 1 ? 1 : 0)}px,${k * 90}px,0) rotateX(${k * 42 * amount}deg) rotateY(${side * k * 34 * amount}deg) scale(${1 - k * .2})`;
      });
    };

    // Ease towards the real scroll position, and stop as soon as it is reached.
    const tick = () => {
      const gap = scrollY - at;
      speed += (gap * .22 - speed) * .3;
      const from = at;
      at = Math.abs(gap) < .5 || Math.abs(gap) > H * 3 ? scrollY : at + gap * .22;
      if (Math.abs(at - from) > H) speed = 0;
      if (at === scrollY && Math.abs(speed) < .1) speed = 0;
      draw();
      raf = at === scrollY && !speed ? 0 : requestAnimationFrame(tick);
    };
    const wake = () => { raf ||= requestAnimationFrame(tick); };
    addEventListener('scroll', wake, { passive: true });
    const sized = new ResizeObserver(measure);
    sized.observe(document.body);
    addEventListener('resize', measure);

    // Entrances play once, the first time something comes on screen.
    const seen = new IntersectionObserver((list) => {
      for (const e of list) if (e.isIntersecting) {
        e.target.classList.remove('wait');
        e.target.classList.add('go');
        seen.unobserve(e.target);
      }
    }, { rootMargin: '0px 0px -8% 0px' });
    const enter = (els, gap) => els.forEach((e, i) => { e.style.setProperty('--d', i * gap + 's'); e.classList.add('wait'); seen.observe(e); });
    enter($('.bots img'), .09);
    $('.say, .models, .phone>div').forEach((box) => enter([...box.children].filter((c) => c.matches('img,h2,p')), .08));
    enter($('.cards>div'), .1);
    measure();

    still.addEventListener('change', () => {
      if (!still.matches) return;
      removeEventListener('scroll', wake); removeEventListener('resize', measure);
      sized.disconnect(); seen.disconnect(); cancelAnimationFrame(raf);
      root.classList.remove('fx'); sky.remove(); pilot.remove();
      h1.style.opacity = '';
      [...shots, ...bots, ...chips, h1, player].forEach((e) => { e.style.transform = ''; });
    });
  };
  if (!still.matches && 'IntersectionObserver' in window) start();
}
