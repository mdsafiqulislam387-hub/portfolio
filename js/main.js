/* ============================================================
   MD Safiqul Islam — portfolio interactions
   No dependencies. Progressive enhancement throughout.
   ============================================================ */

(() => {
  'use strict';

  /* ---------------------------------------------------------
     ✏️ EDIT ME — the few values that are easier in one place
     --------------------------------------------------------- */
  const CONFIG = {
    email: 'mdsafiqulislam387@gmail.com',
    // Paste a Formspree / Basin / Getform endpoint here to receive
    // submissions without opening an email app. Leave '' for mailto.
    formEndpoint: '',
    timeZone: 'Asia/Dhaka',
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(pointer: fine)');

  /* ---------------------------------------------------------
     1. Scroll-driven 300-frame portrait background
     Priority decode queue + cached scroll metrics so mobile
     stays buttery smooth scrolling both down and back up.
     --------------------------------------------------------- */
  const scrollPortrait = (() => {
    const canvas = $('#scroll-stage');
    const readout = $('#frame-readout');
    if (!canvas) return { start() {}, sync() {}, refreshMetrics() {} };
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return { start() {}, sync() {}, refreshMetrics() {} };

    const FRAME_COUNT = 300;
    const isTouch = !finePointer.matches;
    const ANCHOR_STEP = isTouch ? 5 : 6;
    const MAX_DECODED = isTouch ? 78 : 260;
    const WINDOW_RADIUS = isTouch ? 9 : 22;
    const MAX_DECODE_CONCURRENCY = isTouch ? 2 : 4;
    const MAX_FETCH_CONCURRENCY = isTouch ? 3 : 6;
    const LERP_SPEED = isTouch ? 11 : 15;

    const blobs = new Array(FRAME_COUNT).fill(null);
    const bitmaps = new Array(FRAME_COUNT).fill(null);
    const fetchFailedAt = new Array(FRAME_COUNT).fill(0);
    const fetching = new Array(FRAME_COUNT).fill(false);
    const decoding = new Array(FRAME_COUNT).fill(false);
    let decodedCount = 0;
    let activeDecodes = 0;
    let activeFetches = 0;
    let pendingDecode = new Set();

    let W = 0;
    let H = 0;
    let dpr = 1;
    let lastResizeW = 0;
    let lastResizeH = 0;
    let cachedMaxScroll = 1;

    let targetProgress = 0;
    let currentProgress = 0;
    let lastCenterIdx = 0;
    let raf = 0;
    let lastTime = 0;
    let lastDrawnKey = '';
    let lastReadoutFrame = -1;

    function frameUrl(index) {
      return `frames/ezgif-frame-${String(index + 1).padStart(3, '0')}.jpg`;
    }

    function isAnchor(index) {
      return index % ANCHOR_STEP === 0 || index === FRAME_COUNT - 1;
    }

    function refreshMetrics() {
      cachedMaxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    }

    function getScrollProgress() {
      if (cachedMaxScroll <= 0) return 0;
      return Math.min(1, Math.max(0, window.scrollY / cachedMaxScroll));
    }

    function resize(force) {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      if (!force && nextW === lastResizeW && Math.abs(nextH - lastResizeH) < 150) {
        refreshMetrics();
        return;
      }
      lastResizeW = nextW;
      lastResizeH = nextH;

      dpr = Math.min(window.devicePixelRatio || 1, isTouch ? 1.0 : 1.5);
      W = nextW;
      H = nextH;
      canvas.width = Math.max(1, Math.round(W * dpr));
      canvas.height = Math.max(1, Math.round(H * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = isTouch ? 'low' : 'high';
      refreshMetrics();
      lastDrawnKey = '';
      ensureTick();
    }

    function evictDistant(centerIdx) {
      while (decodedCount > MAX_DECODED) {
        let worstIdx = -1;
        let worstDist = -1;
        for (let i = 0; i < FRAME_COUNT; i++) {
          if (!bitmaps[i] || isAnchor(i)) continue;
          const dist = Math.abs(i - centerIdx);
          if (dist > WINDOW_RADIUS && dist > worstDist) {
            worstDist = dist;
            worstIdx = i;
          }
        }
        if (worstIdx === -1) break;
        if (typeof bitmaps[worstIdx].close === 'function') bitmaps[worstIdx].close();
        bitmaps[worstIdx] = null;
        decodedCount--;
      }
    }

    async function fetchBlob(index) {
      if (blobs[index] || fetching[index]) return blobs[index];
      if (fetchFailedAt[index] && performance.now() - fetchFailedAt[index] < 4000) return null;
      fetching[index] = true;
      activeFetches++;
      try {
        const res = await fetch(frameUrl(index));
        if (res.ok) {
          blobs[index] = await res.blob();
          fetchFailedAt[index] = 0;
        } else {
          fetchFailedAt[index] = performance.now();
        }
      } catch (_) {
        fetchFailedAt[index] = performance.now();
      } finally {
        fetching[index] = false;
        activeFetches--;
      }
      return blobs[index];
    }

    function enqueueDecode(index) {
      if (index < 0 || index >= FRAME_COUNT) return;
      if (bitmaps[index] || decoding[index]) return;
      pendingDecode.add(index);
      pumpDecodeQueue();
    }

    function pickBestPending(centerIdx) {
      let best = -1;
      let bestScore = Infinity;
      for (const idx of pendingDecode) {
        if (bitmaps[idx] || decoding[idx]) {
          pendingDecode.delete(idx);
          continue;
        }
        const dist = Math.abs(idx - centerIdx);
        // Strongly prioritize exact nearby frames, then anchors
        const score = dist <= WINDOW_RADIUS ? dist : dist + (isAnchor(idx) ? 0 : 120);
        if (score < bestScore) {
          bestScore = score;
          best = idx;
        }
      }
      return best;
    }

    function pumpDecodeQueue() {
      while (activeDecodes < MAX_DECODE_CONCURRENCY && pendingDecode.size > 0) {
        const idx = pickBestPending(lastCenterIdx);
        if (idx === -1) break;
        pendingDecode.delete(idx);
        decodeFrame(idx);
      }
    }

    async function decodeFrame(index) {
      if (index < 0 || index >= FRAME_COUNT || bitmaps[index] || decoding[index]) return;
      decoding[index] = true;
      activeDecodes++;
      try {
        const blob = blobs[index] || (await fetchBlob(index));
        if (!blob) return;

        let bmp = null;
        if (typeof createImageBitmap === 'function') {
          if (isTouch) {
            try {
              const targetW = Math.min(440, Math.max(320, Math.round(W * 0.95)));
              bmp = await createImageBitmap(blob, { resizeWidth: targetW, resizeQuality: 'low' });
            } catch (_) {
              bmp = await createImageBitmap(blob);
            }
          } else {
            bmp = await createImageBitmap(blob);
          }
        } else {
          const img = new Image();
          const url = URL.createObjectURL(blob);
          img.src = url;
          await img.decode();
          URL.revokeObjectURL(url);
          bmp = img;
        }

        if (!bitmaps[index]) {
          bitmaps[index] = bmp;
          decodedCount++;
          evictDistant(lastCenterIdx);
        } else if (typeof bmp.close === 'function') {
          bmp.close();
        }

        if (Math.abs(index - lastCenterIdx) <= 3) {
          lastDrawnKey = '';
          ensureTick();
        }
      } catch (_) {
        // Retry allowed later
      } finally {
        decoding[index] = false;
        activeDecodes--;
        pumpDecodeQueue();
      }
    }

    function warmWindow(centerIdx) {
      const start = Math.max(0, centerIdx - WINDOW_RADIUS);
      const end = Math.min(FRAME_COUNT - 1, centerIdx + WINDOW_RADIUS);
      for (let offset = 0; offset <= WINDOW_RADIUS; offset++) {
        const ahead = centerIdx + offset;
        const behind = centerIdx - offset;
        if (ahead <= end && !bitmaps[ahead] && (blobs[ahead] || offset <= 3)) {
          enqueueDecode(ahead);
        }
        if (behind >= start && !bitmaps[behind] && (blobs[behind] || offset <= 3)) {
          enqueueDecode(behind);
        }
      }
    }

    function findNearestLoaded(index) {
      if (bitmaps[index]) return index;
      for (let offset = 1; offset < FRAME_COUNT; offset++) {
        if (index - offset >= 0 && bitmaps[index - offset]) return index - offset;
        if (index + offset < FRAME_COUNT && bitmaps[index + offset]) return index + offset;
      }
      return -1;
    }

    function drawBitmap(bmp, alpha) {
      const imgW = bmp.width;
      const imgH = bmp.height;
      const isPortraitViewport = H >= W;
      const scale = isPortraitViewport
        ? Math.max(W / imgW, H / imgH)
        : Math.min(W / imgW, (H / imgH) * 1.02);

      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const dx = (W - drawW) * 0.5;
      const dy = (H - drawH) * 0.5;

      ctx.globalAlpha = alpha;
      ctx.drawImage(bmp, dx, dy, drawW, drawH);

      return { dx, drawW };
    }

    function renderFrame(progress) {
      const exact = progress * (FRAME_COUNT - 1);
      const baseIdx = Math.floor(exact);
      const nextIdx = Math.min(FRAME_COUNT - 1, baseIdx + 1);
      const frac = exact - baseIdx;

      const displayFrame = Math.min(FRAME_COUNT, Math.max(1, Math.round(exact) + 1));
      if (readout && displayFrame !== lastReadoutFrame) {
        lastReadoutFrame = displayFrame;
        readout.textContent = `${String(displayFrame).padStart(3, '0')} / ${FRAME_COUNT}`;
      }

      const readyBase = findNearestLoaded(baseIdx);
      if (readyBase === -1) return;

      const key = isTouch
        ? `${readyBase}`
        : `${readyBase}:${nextIdx}:${Math.round(frac * 32)}`;
      if (key === lastDrawnKey) return;
      lastDrawnKey = key;

      ctx.globalAlpha = 1;
      ctx.fillStyle = '#140611';
      ctx.fillRect(0, 0, W, H);

      const placement = drawBitmap(bitmaps[readyBase], 1);

      if (
        !isTouch &&
        readyBase === baseIdx &&
        nextIdx !== baseIdx &&
        bitmaps[nextIdx] &&
        frac > 0.05 &&
        frac < 0.95
      ) {
        drawBitmap(bitmaps[nextIdx], frac);
        ctx.globalAlpha = 1;
      }

      // Soft horizontal edge fade on wide landscape screens so the 9:16 portrait melts into #140611
      if (W > H && placement.dx > 0) {
        const edgeW = Math.min(200, placement.drawW * 0.3);
        const leftGrad = ctx.createLinearGradient(placement.dx, 0, placement.dx + edgeW, 0);
        leftGrad.addColorStop(0, '#140611');
        leftGrad.addColorStop(1, 'rgba(20, 6, 17, 0)');
        ctx.fillStyle = leftGrad;
        ctx.fillRect(placement.dx - 2, 0, edgeW + 2, H);

        const rightEdge = placement.dx + placement.drawW;
        const rightGrad = ctx.createLinearGradient(rightEdge - edgeW, 0, rightEdge, 0);
        rightGrad.addColorStop(0, 'rgba(20, 6, 17, 0)');
        rightGrad.addColorStop(1, '#140611');
        ctx.fillStyle = rightGrad;
        ctx.fillRect(rightEdge - edgeW, 0, edgeW + 2, H);
      }
    }

    function tick(now) {
      raf = 0;
      const dt = lastTime ? Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000)) : 0.016;
      lastTime = now;

      targetProgress = getScrollProgress();
      const diff = targetProgress - currentProgress;
      const settling = Math.abs(diff) >= 0.00025;

      if (settling) {
        currentProgress += diff * (1 - Math.exp(-LERP_SPEED * dt));
      } else {
        currentProgress = targetProgress;
      }

      const centerIdx = Math.round(currentProgress * (FRAME_COUNT - 1));
      lastCenterIdx = centerIdx;
      warmWindow(centerIdx);
      renderFrame(currentProgress);

      if (settling) {
        raf = requestAnimationFrame(tick);
      } else {
        lastTime = 0;
      }
    }

    function ensureTick() {
      if (!raf) raf = requestAnimationFrame(tick);
    }

    function sync(progress) {
      targetProgress = typeof progress === 'number' ? progress : getScrollProgress();
      lastCenterIdx = Math.round(targetProgress * (FRAME_COUNT - 1));
      ensureTick();
    }

    function startPreload() {
      // Phase 1: all anchors first (instant full-range smooth scrub)
      // Phase 2: fill in-between frames gently
      const anchors = [];
      const rest = [];
      for (let i = 0; i < FRAME_COUNT; i++) {
        if (isAnchor(i)) anchors.push(i);
        else rest.push(i);
      }
      const order = [...anchors, ...rest];
      let cursor = 0;

      async function worker() {
        while (cursor < order.length) {
          const idx = order[cursor++];
          if (blobs[idx]) continue;
          await fetchBlob(idx);
          if (isAnchor(idx) || Math.abs(idx - lastCenterIdx) <= WINDOW_RADIUS) {
            enqueueDecode(idx);
          }
          // Yield briefly so mobile scrolling stays silky smooth
          if (isTouch) await new Promise((r) => setTimeout(r, 14));
        }
      }

      const initialIdx = Math.round(currentProgress * (FRAME_COUNT - 1));
      lastCenterIdx = initialIdx;
      decodeFrame(initialIdx).then(() => {
        if (initialIdx !== 0) enqueueDecode(0);
        for (let i = 0; i < MAX_FETCH_CONCURRENCY; i++) worker();
      });
    }

    function start() {
      resize(true);
      targetProgress = getScrollProgress();
      currentProgress = targetProgress;
      lastCenterIdx = Math.round(currentProgress * (FRAME_COUNT - 1));

      if (reduceMotion.matches) {
        decodeFrame(FRAME_COUNT - 1).then(() => {
          currentProgress = 1;
          renderFrame(1);
        });
        return;
      }

      startPreload();
      ensureTick();
    }

    window.addEventListener('resize', () => resize(false), { passive: true });
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => refreshMetrics());
      ro.observe(document.documentElement);
    }
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) ensureTick();
    });

    return { start, sync, refreshMetrics };
  })();

  /* ---------------------------------------------------------
     2. Cursor glow (desktop only)
     --------------------------------------------------------- */
  const cursorGlow = (() => {
    const el = $('.cursor-glow');
    if (!el || !finePointer.matches || reduceMotion.matches) return { start() {} };

    let x = -400;
    let y = -400;
    let tx = x;
    let ty = y;
    let raf = 0;

    function frame() {
      x += (tx - x) * 0.12;
      y += (ty - y) * 0.12;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      raf = requestAnimationFrame(frame);
    }

    window.addEventListener('pointermove', (e) => {
      tx = e.clientX;
      ty = e.clientY;
      if (!el.classList.contains('is-on')) {
        el.classList.add('is-on');
        x = tx;
        y = ty;
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      }
    }, { passive: true });

    return { start() {} };
  })();

  /* ---------------------------------------------------------
     3. Header state + scroll progress (cached maxScroll)
     --------------------------------------------------------- */
  const header = $('#site-header');
  const progressBar = $('#progress-bar');
  let cachedDocMax = 1;

  function updateDocMax() {
    cachedDocMax = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }

  function onScroll() {
    const y = window.scrollY;
    const pct = Math.min(1, Math.max(0, y / cachedDocMax));

    if (header) header.classList.toggle('is-scrolled', y > 8);
    if (progressBar) progressBar.style.width = `${(pct * 100).toFixed(2)}%`;
    scrollPortrait.sync(pct);
  }

  window.addEventListener('resize', () => {
    updateDocMax();
    onScroll();
  }, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });

  // Smooth scroll only for in-page anchor clicks (doesn't hurt touch scroll!)
  $$('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener('click', (e) => {
      const id = anchor.getAttribute('href');
      if (!id || id === '#') return;
      const target = id === '#top' ? document.body : document.querySelector(id);
      if (!target) return;
      e.preventDefault();
      if (id === '#top') {
        window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
      } else {
        target.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
      }
    });
  });

  /* ---------------------------------------------------------
     4. Scroll spy for nav links
     --------------------------------------------------------- */
  (() => {
    const links = $$('.nav__links a');
    if (!links.length || !('IntersectionObserver' in window)) return;

    const map = new Map();
    links.forEach((link) => {
      const target = document.querySelector(link.getAttribute('href'));
      if (target) map.set(target, link);
    });

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((l) => l.classList.remove('is-active'));
        const link = map.get(entry.target);
        if (link) link.classList.add('is-active');
      });
    }, { rootMargin: '-45% 0px -50% 0px', threshold: 0 });

    map.forEach((_, section) => observer.observe(section));
  })();

  /* ---------------------------------------------------------
     5. Mobile menu
     --------------------------------------------------------- */
  (function mobileMenu() {
    const toggle = $('#menu-toggle');
    const menu = $('#mobile-menu');
    if (!toggle || !menu) return;

    const links = $$('a', menu);
    let focusTimer = 0;

    function setOpen(open, restoreFocus = true) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
      menu.classList.toggle('is-open', open);
      menu.toggleAttribute('inert', !open);
      menu.setAttribute('aria-hidden', String(!open));
      document.body.classList.toggle('is-locked', open);
      clearTimeout(focusTimer);
      if (open) {
        const first = links[0];
        if (first) focusTimer = setTimeout(() => first.focus(), 220);
      } else if (restoreFocus) {
        toggle.focus({ preventScroll: true });
      }
    }

    toggle.addEventListener('click', () => {
      setOpen(toggle.getAttribute('aria-expanded') !== 'true');
    });

    links.forEach((link) => link.addEventListener('click', () => setOpen(false, false)));

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && menu.classList.contains('is-open')) setOpen(false);
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 860 && menu.classList.contains('is-open')) setOpen(false, false);
    }, { passive: true });
  })();

  /* ---------------------------------------------------------
     6. Reveal on scroll
     --------------------------------------------------------- */
  (function reveals() {
    const items = $$('[data-reveal]');
    if (!items.length) return;

    if (reduceMotion.matches || !('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-in'));
      return;
    }

    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        entry.target.classList.add('is-in');
        observer.unobserve(entry.target);
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });

    items.forEach((el) => observer.observe(el));
  })();

  /* ---------------------------------------------------------
     7. Portrait — auto-loads assets/portrait.jpg
     If the file exists it fades in over the monogram and gets a
     slow Ken Burns drift. No markup changes needed.
     --------------------------------------------------------- */
  (function portrait() {
    const frame = $('.about__portrait');
    if (!frame || frame.querySelector('.about__photo')) return;

    const img = new Image();
    img.className = 'about__photo';
    img.alt = 'Portrait of MD Safiqul Islam';
    img.decoding = 'async';

    img.addEventListener('load', () => {
      frame.insertBefore(img, frame.firstChild);
      frame.classList.add('has-photo');
      const caption = $('.about__caption');
      if (caption) {
        caption.textContent = 'That’s me — building from Bangladesh, working worldwide.';
      }
    }, { once: true });

    img.src = 'assets/portrait.jpg?v=2';
  })();

  /* ---------------------------------------------------------
     8. Count-up stats
     --------------------------------------------------------- */
  (function counters() {
    const stats = $('.stats');
    if (!stats) return;

    const nums = $$('[data-count]', stats);
    if (!nums.length) return;

    if (reduceMotion.matches || !('IntersectionObserver' in window)) return;

    let done = false;

    function run() {
      if (done) return;
      done = true;
      const start = performance.now();
      const duration = 1400;

      function step(now) {
        const p = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - p, 3);
        nums.forEach((el) => {
          const target = Number(el.dataset.count) || 0;
          el.textContent = String(Math.round(target * eased));
        });
        if (p < 1) requestAnimationFrame(step);
      }

      requestAnimationFrame(step);
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        run();
        observer.disconnect();
      }
    }, { threshold: 0.4 });

    observer.observe(stats);
  })();

  /* ---------------------------------------------------------
     9. Local clock
     --------------------------------------------------------- */
  (function clock() {
    const els = $$('[data-clock]');
    if (!els.length) return;

    let formatter;
    try {
      formatter = new Intl.DateTimeFormat('en-GB', {
        timeZone: CONFIG.timeZone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
    } catch (_) {
      formatter = null;
    }
    if (!formatter) return;

    function tick() {
      const time = formatter.format(new Date());
      els.forEach((el) => { el.textContent = time; });
    }

    tick();
    setInterval(tick, 30000);
  })();

  /* ---------------------------------------------------------
     10. Magnetic buttons (subtle, desktop only)
     --------------------------------------------------------- */
  (function magnetic() {
    if (!finePointer.matches || reduceMotion.matches) return;
    const items = $$('[data-magnetic]');

    items.forEach((el) => {
      let raf = 0;
      let leaveTimer = 0;
      let targetX = 0;
      let targetY = 0;
      let x = 0;
      let y = 0;

      function frame() {
        x += (targetX - x) * 0.2;
        y += (targetY - y) * 0.2;
        el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        raf = requestAnimationFrame(frame);
      }

      el.addEventListener('pointermove', (e) => {
        const rect = el.getBoundingClientRect();
        targetX = ((e.clientX - rect.left) / rect.width - 0.5) * 10;
        targetY = ((e.clientY - rect.top) / rect.height - 0.5) * 8;
      });

      el.addEventListener('pointerenter', () => {
        clearTimeout(leaveTimer);
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(frame);
      });

      el.addEventListener('pointerleave', () => {
        targetX = 0;
        targetY = 0;
        clearTimeout(leaveTimer);
        leaveTimer = setTimeout(() => {
          cancelAnimationFrame(raf);
          el.style.transform = '';
          x = 0;
          y = 0;
        }, 220);
      });
    });
  })();

  /* ---------------------------------------------------------
     11. Toast + copy email
     --------------------------------------------------------- */
  const toast = (() => {
    const el = $('#toast');
    if (!el) return () => {};
    let timer = 0;

    return (message) => {
      el.textContent = message;
      el.classList.add('is-visible');
      clearTimeout(timer);
      timer = setTimeout(() => el.classList.remove('is-visible'), 2400);
    };
  })();

  (function copyEmail() {
    const btn = $('#copy-email');
    if (!btn) return;

    btn.addEventListener('click', async () => {
      const email = btn.dataset.email || CONFIG.email;
      try {
        await navigator.clipboard.writeText(email);
        toast('Email copied to clipboard');
      } catch (_) {
        const input = document.createElement('textarea');
        input.value = email;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        try {
          document.execCommand('copy');
          toast('Email copied to clipboard');
        } catch (err) {
          toast(`Email: ${email}`);
        }
        document.body.removeChild(input);
      }
    });
  })();

  /* ---------------------------------------------------------
     12. Contact form
     --------------------------------------------------------- */
  (function contactForm() {
    const form = $('#contact-form');
    if (!form) return;

    const note = $('#form-note');
    const submit = $('button[type="submit"]', form);

    const fields = {
      name: {
        input: $('#name'),
        error: $('#error-name'),
        valid: (v) => v.trim().length >= 2,
      },
      email: {
        input: $('#email'),
        error: $('#error-email'),
        valid: (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()),
      },
      message: {
        input: $('#message'),
        error: $('#error-message'),
        valid: (v) => v.trim().length >= 10,
      },
    };

    function setState(field, ok) {
      if (!field.input) return;
      field.input.setAttribute('aria-invalid', String(!ok));
      if (field.error) field.error.hidden = ok;
    }

    function validate() {
      let ok = true;
      Object.values(fields).forEach((field) => {
        if (!field.input) return;
        const valid = field.valid(field.input.value);
        setState(field, valid);
        if (!valid) ok = false;
      });
      return ok;
    }

    Object.values(fields).forEach((field) => {
      if (!field.input) return;
      field.input.addEventListener('blur', () => {
        if (!field.input.value) return;
        setState(field, field.valid(field.input.value));
      });
      field.input.addEventListener('input', () => {
        if (field.input.getAttribute('aria-invalid') === 'true' && field.valid(field.input.value)) {
          setState(field, true);
        }
      });
    });

    function setNote(text, state) {
      if (!note) return;
      note.textContent = text;
      note.classList.remove('is-success', 'is-error');
      if (state) note.classList.add(state);
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();

      // Honeypot: pretend everything is fine.
      const honey = form.querySelector('[name="company"]');
      if (honey && honey.value) return;

      if (!validate()) {
        const firstInvalid = Object.values(fields).find((f) => f.input && f.input.getAttribute('aria-invalid') === 'true');
        if (firstInvalid) firstInvalid.input.focus();
        setNote('Please check the highlighted fields.', 'is-error');
        return;
      }

      const data = new FormData(form);
      const name = String(data.get('name') || '').trim();
      const email = String(data.get('email') || '').trim();
      const type = String(data.get('type') || '');
      const budget = String(data.get('budget') || '');
      const message = String(data.get('message') || '').trim();

      const originalLabel = submit ? submit.innerHTML : '';
      if (submit) {
        submit.disabled = true;
        submit.textContent = 'Sending…';
      }
      setNote('Sending…', null);

      try {
        if (CONFIG.formEndpoint) {
          const response = await fetch(CONFIG.formEndpoint, {
            method: 'POST',
            headers: { Accept: 'application/json' },
            body: data,
          });
          if (!response.ok) throw new Error('Request failed');

          form.reset();
          Object.values(fields).forEach((f) => setState(f, true));
          setNote('Thank you — your message is in. I reply within a day.', 'is-success');
          toast('Message sent');
        } else {
          const subject = encodeURIComponent(`New project — ${type} (${budget})`);
          const bodyText = encodeURIComponent(
            `Name: ${name}\nEmail: ${email}\nProject: ${type}\nBudget: ${budget}\n\n${message}`
          );
          window.location.href = `mailto:${CONFIG.email}?subject=${subject}&body=${bodyText}`;
          setNote('Your email app should open with the details ready to send.', 'is-success');
          toast('Opening your email app…');
        }
      } catch (_) {
        setNote('Something went wrong. Please email me directly at ' + CONFIG.email, 'is-error');
        toast('Could not send — try email instead');
      } finally {
        if (submit) {
          submit.disabled = false;
          submit.innerHTML = originalLabel;
        }
      }
    });
  })();

  /* ---------------------------------------------------------
     13. Footer year + boot
     --------------------------------------------------------- */
  (function boot() {
    const year = $('#year');
    if (year) year.textContent = String(new Date().getFullYear());

    updateDocMax();
    onScroll();
    scrollPortrait.start();
    cursorGlow.start();

    // Tells the inline fail-safe in index.html that boot completed, so
    // content is only force-revealed if something went wrong.
    document.documentElement.dataset.enhanced = '1';

    window.addEventListener('load', () => {
      updateDocMax();
      scrollPortrait.refreshMetrics();
      onScroll();
    }, { once: true });
  })();
})();