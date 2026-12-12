// ==UserScript==
// @name         Google Calendar Timetable
// @namespace    http://tampermonkey.net/
// @version      1.4
// @description  Shows a weekly timetable of Subjects as colored backgrounds on the hour cells of the Day, Week and custom-day (e.g. 4 days) views. 'T' (Shift+t) opens a dialog to create, edit and delete Subjects, each with a name, weekdays, start/end time and color, plus a tint opacity setting for all of them (never in input fields)
// @match        https://calendar.google.com/*
// @icon         https://www.google.com/s2/favicons?sz=64&domain=google.com
// @grant        none
// ==/UserScript==

(function () {
  'use strict';

  const DEBUG = false;
  const LOG_PREFIX = '[GCal Timetable]';
  const log = (...args) => DEBUG && console.log(LOG_PREFIX, ...args);

  const STORAGE_KEY = 'gctt-subjects';
  const LAYER_CLASS = 'gctt-layer';
  const SETTINGS_KEY = 'gctt-settings';
  // Tint opacity in percent, shared by all subjects.
  const DEFAULT_OPACITY = 28;
  const MIN_OPACITY = 5;
  const MAX_OPACITY = 100;
  const DEFAULT_COLOR = '#4285f4';
  // Mon..Sun, as JS getDay() numbers.
  const WEEKDAYS = [
    { dow: 1, label: 'Mon' },
    { dow: 2, label: 'Tue' },
    { dow: 3, label: 'Wed' },
    { dow: 4, label: 'Thu' },
    { dow: 5, label: 'Fri' },
    { dow: 6, label: 'Sat' },
    { dow: 0, label: 'Sun' },
  ];

  // --- Storage ---
  // A subject: { id, name, days: [getDay() numbers], start: 'HH:MM', end: 'HH:MM', color: '#rrggbb' }.
  // An end of '00:00' means midnight at the end of the day.

  function loadSubjects() {
    try {
      const list = JSON.parse(localStorage.getItem(STORAGE_KEY));
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  function saveSubjects(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    } catch {}
    scheduleRender('save');
  }

  function loadOpacity() {
    try {
      const value = Number(JSON.parse(localStorage.getItem(SETTINGS_KEY))?.opacity);
      if (Number.isFinite(value)) return Math.min(MAX_OPACITY, Math.max(MIN_OPACITY, value));
    } catch {}
    return DEFAULT_OPACITY;
  }

  function saveOpacity(opacity) {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify({ opacity }));
    } catch {}
    scheduleRender('opacity');
  }

  const toMinutes = (hhmm) => {
    const [h, m] = String(hhmm).split(':').map(Number);
    return h * 60 + m;
  };
  const endMinutes = (hhmm) => toMinutes(hhmm) || 24 * 60;

  function hexToRgba(hex, alpha) {
    const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    const n = parseInt(m ? m[1] : DEFAULT_COLOR.slice(1), 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  // --- Calendar grid ---
  // Time-grid columns are [data-datekey] cells about 24h tall (all-day / header cells
  // and Month view cells also carry data-datekey but are much shorter). data-datekey
  // encodes the date as ((year - 1970) * 16 + month) * 32 + day.
  // While drag-creating an event Google briefly mounts a detached-looking copy of the
  // columns, shorter than the real ones and outside the [role=grid] container; painting
  // there would show a ghost timetable shifted up off the hour lines, so only
  // columns inside the grid count.
  const MIN_TIME_COLUMN_HEIGHT = 480;
  const NON_TIME_GRID_VIEW_RE = /\/r\/(month|year|agenda|schedule)/;

  function decodeDateKey(attrValue) {
    const key = parseInt(attrValue, 10);
    if (!Number.isFinite(key)) return null;
    const day = key % 32;
    const month = Math.floor(key / 32) % 16;
    const year = 1970 + Math.floor(key / 512);
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return new Date(year, month - 1, day);
  }

  function findTimeColumns() {
    if (NON_TIME_GRID_VIEW_RE.test(location.pathname)) return [];
    return Array.from(document.querySelectorAll('[data-datekey]')).filter(
      (cell) =>
        cell.offsetHeight >= MIN_TIME_COLUMN_HEIGHT && cell.offsetWidth > 0 && cell.closest('[role="grid"]')
    );
  }

  // Each column holds a full-bleed background layer followed by the events layer, so
  // blocks placed inside the background layer always render behind events. Found by
  // computed style since Google's class names change across deploys.
  function findBackgroundLayer(column) {
    return (
      Array.from(column.children).find((el) => {
        if (el.tagName !== 'DIV' || el.offsetHeight < MIN_TIME_COLUMN_HEIGHT) return false;
        const s = getComputedStyle(el);
        return s.position === 'absolute' && s.top === '0px' && s.left === '0px';
      }) || column
    );
  }

  function blocksFor(date, subjects) {
    const dow = date.getDay();
    return subjects
      .filter((s) => Array.isArray(s.days) && s.days.includes(dow))
      .map((s) => ({ ...s, from: toMinutes(s.start), to: endMinutes(s.end) }))
      .filter((b) => b.to > b.from);
  }

  function renderColumn(column, subjects, alpha) {
    const date = decodeDateKey(column.getAttribute('data-datekey'));
    const host = findBackgroundLayer(column);
    let layer = host.querySelector(`:scope > .${LAYER_CLASS}`);
    const blocks = date ? blocksFor(date, subjects) : [];
    // Columns are 24 whole-pixel hours plus a 1px bottom gridline (e.g. 24 * 48 + 1).
    const hour = Math.floor(column.offsetHeight / 24);
    const signature = JSON.stringify([hour, alpha, blocks.map((b) => [b.name, b.color, b.from, b.to])]);

    if (!blocks.length) {
      layer?.remove();
      return;
    }
    if (layer && layer.dataset.signature === signature) return;
    if (!layer) {
      if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
      layer = document.createElement('div');
      layer.className = LAYER_CLASS;
      Object.assign(layer.style, { position: 'absolute', inset: '0', pointerEvents: 'none', zIndex: '0' });
      host.prepend(layer);
    }
    layer.dataset.signature = signature;
    layer.replaceChildren(
      ...blocks.map((b) => {
        const block = document.createElement('div');
        Object.assign(block.style, {
          position: 'absolute',
          left: '0',
          right: '0',
          top: `${(b.from / 60) * hour}px`,
          height: `${((b.to - b.from) / 60) * hour}px`,
          backgroundColor: hexToRgba(b.color, alpha),
          overflow: 'hidden',
          boxSizing: 'border-box',
          padding: '1px 4px',
          font: '500 10px/14px Roboto, Arial, sans-serif',
          color: hexToRgba(b.color, 0.9),
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
        });
        block.textContent = b.name;
        return block;
      })
    );
  }

  function render() {
    const subjects = loadSubjects();
    const alpha = loadOpacity() / 100;
    const columns = findTimeColumns();
    const live = new Set();
    columns.forEach((column) => {
      renderColumn(column, subjects, alpha);
      const layer = findBackgroundLayer(column).querySelector(`:scope > .${LAYER_CLASS}`);
      if (layer) live.add(layer);
    });
    document.querySelectorAll(`.${LAYER_CLASS}`).forEach((el) => live.has(el) || el.remove());
    log(`rendered ${columns.length} column(s), ${subjects.length} subject(s)`);
  }

  let scheduled = false;
  function scheduleRender(reason) {
    if (scheduled) return;
    scheduled = true;
    log('scheduling render, reason:', reason);
    requestAnimationFrame(() => {
      scheduled = false;
      render();
    });
  }

  // Our own layer insertions trigger the observer once more, but the signature check
  // makes that pass a no-op, so there's no loop.
  new MutationObserver(() => scheduleRender('mutation')).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['data-datekey'],
  });
  window.addEventListener('resize', () => scheduleRender('resize'));
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY && e.key !== SETTINGS_KEY) return;
    scheduleRender('storage');
    if (modal && !modal.editing) renderList();
  });
  scheduleRender('init');

  // --- Subjects dialog ---

  const STYLE = `
    .gctt-backdrop { position: fixed; inset: 0; z-index: 10000; background: rgba(32, 33, 36, 0.4);
      display: flex; align-items: center; justify-content: center; }
    .gctt-modal { background: #fff; color: #3c4043; border-radius: 8px; width: 480px; max-width: calc(100vw - 32px);
      max-height: calc(100vh - 64px); overflow: auto; padding: 20px 24px;
      box-shadow: 0 24px 38px 3px rgba(0,0,0,.14), 0 9px 46px 8px rgba(0,0,0,.12), 0 11px 15px -7px rgba(0,0,0,.2);
      font: 14px/20px Roboto, Arial, sans-serif; }
    .gctt-header { display: flex; align-items: center; justify-content: space-between; margin: 0 -8px 12px 0; }
    .gctt-modal h2 { margin: 0; font: 400 22px/28px 'Google Sans', Roboto, Arial, sans-serif; color: #202124; }
    .gctt-empty { color: #70757a; padding: 8px 0; }
    .gctt-row { display: flex; align-items: center; gap: 12px; padding: 6px 8px; margin: 0 -8px; border-radius: 4px;
      cursor: pointer; }
    .gctt-row:hover { background: #f1f3f4; }
    .gctt-row:focus-visible { outline: 2px solid #1a73e8; outline-offset: -2px; }
    .gctt-swatch { width: 16px; height: 16px; border-radius: 4px; flex: none; }
    .gctt-info { flex: 1; min-width: 0; }
    .gctt-name { font-weight: 500; color: #202124; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .gctt-meta { color: #70757a; font-size: 12px; }
    .gctt-btn { border: 1px solid #dadce0; background: #fff; color: #1a73e8; border-radius: 4px; padding: 5px 12px;
      font: 500 13px/20px 'Google Sans', Roboto, Arial, sans-serif; cursor: pointer; }
    .gctt-btn:hover { background: #f1f3f4; }
    .gctt-btn.gctt-primary { background: #1a73e8; border-color: #1a73e8; color: #fff; }
    .gctt-btn.gctt-primary:hover { background: #1765cc; }
    .gctt-icon-btn { flex: none; width: 36px; height: 36px; border: none; border-radius: 50%; background: none;
      color: #5f6368; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; }
    .gctt-icon-btn svg { width: 20px; height: 20px; fill: currentColor; }
    .gctt-icon-btn:hover { background: rgba(60, 64, 67, 0.08); color: #202124; }
    .gctt-icon-btn.gctt-delete:hover { color: #d93025; }
    .gctt-icon-btn.gctt-confirm, .gctt-icon-btn.gctt-confirm:hover { background: #d93025; color: #fff; }
    .gctt-icon-btn.gctt-add { display: flex; margin: 4px 0 0 -6px; color: #1a73e8; }
    .gctt-icon-btn.gctt-add:hover { background: rgba(26, 115, 232, 0.08); color: #1765cc; }
    .gctt-icon-btn.gctt-add svg { width: 24px; height: 24px; }
    .gctt-actions { display: flex; justify-content: flex-end; align-items: center; gap: 8px; margin-top: 16px; }
    .gctt-field { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; }
    .gctt-field > label:first-child { width: 72px; flex: none; color: #5f6368; }
    .gctt-field input[type=text] { flex: 1; border: 1px solid #dadce0; border-radius: 4px; padding: 6px 8px; font: inherit; }
    .gctt-field input[type=time] { border: 1px solid #dadce0; border-radius: 4px; padding: 4px 6px; font: inherit; }
    .gctt-field input[type=color] { width: 40px; height: 28px; border: none; padding: 0; background: none; cursor: pointer; }
    .gctt-days { display: flex; gap: 4px; flex-wrap: wrap; }
    .gctt-day { border: 1px solid #dadce0; border-radius: 14px; padding: 2px 10px; cursor: pointer; user-select: none;
      font-size: 13px; color: #3c4043; background: #fff; }
    .gctt-day[aria-pressed=true] { background: #e8f0fe; border-color: #1a73e8; color: #1967d2; }
    .gctt-setting { display: flex; align-items: center; gap: 12px; margin-top: 16px; padding-top: 12px;
      border-top: 1px solid #e8eaed; color: #5f6368; }
    .gctt-setting input[type=range] { flex: 1; accent-color: #1a73e8; cursor: pointer; }
    .gctt-setting output { width: 40px; text-align: right; color: #3c4043; font-variant-numeric: tabular-nums; }
    .gctt-error { color: #d93025; font-size: 12px; min-height: 16px; }
  `;

  let modal = null; // { backdrop, body, editing }
  let previousFocus = null;

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else if (k in node) node[k] = v;
      else node.setAttribute(k, v);
    });
    node.append(...children);
    return node;
  }

  // Material icons, built as DOM nodes (the page enforces Trusted Types, so no innerHTML).
  const ICONS = {
    close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
    delete: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
    add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  };

  function iconButton(name, label, className = '') {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.append(path);
    return el('button', { class: `gctt-icon-btn ${className}`.trim(), type: 'button', title: label, 'aria-label': label }, [svg]);
  }

  function ensureStyle() {
    if (document.getElementById('gctt-style')) return;
    document.head.append(el('style', { id: 'gctt-style', textContent: STYLE }));
  }

  function describeDays(days) {
    const set = new Set(days);
    const labels = WEEKDAYS.filter((d) => set.has(d.dow)).map((d) => d.label);
    if (labels.length === 7) return 'Every day';
    if (labels.join() === 'Mon,Tue,Wed,Thu,Fri') return 'Weekdays';
    return labels.join(', ') || 'No days';
  }

  function openModal() {
    if (modal) return;
    ensureStyle();
    previousFocus = document.activeElement;
    const body = el('div');
    const close = iconButton('close', 'Close');
    close.addEventListener('click', closeModal);
    const dialog = el('div', { class: 'gctt-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Timetable' }, [
      el('div', { class: 'gctt-header' }, [
        el('h2', { textContent: 'Timetable' }),
        close,
      ]),
      body,
    ]);
    const backdrop = el('div', { class: 'gctt-backdrop' }, [dialog]);
    backdrop.addEventListener('mousedown', (e) => e.target === backdrop && closeModal());
    document.body.append(backdrop);
    modal = { backdrop, body, editing: null };
    renderList();
  }

  function closeModal() {
    if (!modal) return;
    modal.backdrop.remove();
    modal = null;
    if (previousFocus && document.contains(previousFocus)) previousFocus.focus?.();
  }

  function renderList() {
    if (!modal) return;
    modal.editing = null;
    const subjects = loadSubjects();
    const rows = subjects.map((s) => {
      const del = iconButton('delete', 'Delete', 'gctt-delete');
      // Two-step delete: the first click arms the button for a few seconds.
      let armed = null;
      const disarm = () => {
        armed = null;
        del.classList.remove('gctt-confirm');
        del.title = 'Delete';
        del.setAttribute('aria-label', 'Delete');
      };
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        if (armed) {
          clearTimeout(armed);
          saveSubjects(loadSubjects().filter((x) => x.id !== s.id));
          renderList();
          return;
        }
        del.classList.add('gctt-confirm');
        del.title = 'Click again to delete';
        del.setAttribute('aria-label', `Click again to delete ${s.name}`);
        armed = setTimeout(disarm, 3000);
      });
      return el(
        'div',
        {
          class: 'gctt-row',
          role: 'button',
          tabIndex: 0,
          title: 'Edit',
          'aria-label': `Edit ${s.name}, ${describeDays(s.days)}, ${s.start} to ${s.end}`,
          onclick: () => renderForm(s),
        },
        [
          el('div', { class: 'gctt-swatch', style: `background:${s.color}` }),
          el('div', { class: 'gctt-info' }, [
            el('div', { class: 'gctt-name', textContent: s.name }),
            el('div', { class: 'gctt-meta', textContent: `${describeDays(s.days)} · ${s.start}–${s.end}` }),
          ]),
          del,
        ]
      );
    });
    const addButton = iconButton('add', 'Add subject', 'gctt-add');
    addButton.addEventListener('click', () => renderForm(null));
    // Applies to every subject; the grid updates live while dragging, and the value is
    // saved as it changes.
    const opacity = el('input', {
      type: 'range',
      min: MIN_OPACITY,
      max: MAX_OPACITY,
      step: 1,
      value: loadOpacity(),
      'aria-label': 'Tint opacity',
    });
    const opacityValue = el('output', { textContent: `${opacity.value}%` });
    opacity.addEventListener('input', () => {
      opacityValue.textContent = `${opacity.value}%`;
      saveOpacity(Number(opacity.value));
    });
    modal.body.replaceChildren(
      ...(rows.length ? rows : [el('div', { class: 'gctt-empty', textContent: 'No subjects yet.' })]),
      addButton,
      el('label', { class: 'gctt-setting' }, [el('span', { textContent: 'Tint opacity' }), opacity, opacityValue]),
      el('div', { class: 'gctt-actions' }, [
        el('button', { class: 'gctt-btn gctt-primary', type: 'button', textContent: 'Done', onclick: closeModal }),
      ])
    );
    addButton.focus();
  }

  function renderForm(subject) {
    if (!modal) return;
    const draft = subject
      ? { ...subject, days: [...subject.days] }
      : { id: null, name: '', days: [1, 2, 3, 4, 5], start: '09:00', end: '10:00', color: DEFAULT_COLOR };
    modal.editing = draft;

    const name = el('input', { type: 'text', value: draft.name, placeholder: 'e.g. Math' });
    const start = el('input', { type: 'time', value: draft.start, step: 300 });
    const end = el('input', { type: 'time', value: draft.end, step: 300 });
    const color = el('input', { type: 'color', value: draft.color });
    const error = el('div', { class: 'gctt-error' });
    const days = WEEKDAYS.map((d) => {
      const chip = el('span', {
        class: 'gctt-day',
        role: 'button',
        tabIndex: 0,
        textContent: d.label,
        'aria-pressed': String(draft.days.includes(d.dow)),
      });
      const toggle = () => {
        const on = chip.getAttribute('aria-pressed') !== 'true';
        chip.setAttribute('aria-pressed', String(on));
      };
      chip.addEventListener('click', toggle);
      chip.dataset.dow = d.dow;
      return chip;
    });

    const save = () => {
      const result = {
        id: draft.id || `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        name: name.value.trim(),
        days: days.filter((c) => c.getAttribute('aria-pressed') === 'true').map((c) => Number(c.dataset.dow)),
        start: start.value,
        end: end.value,
        color: color.value,
      };
      if (!result.name) return (error.textContent = 'Enter a name.');
      if (!result.days.length) return (error.textContent = 'Pick at least one weekday.');
      if (!result.start || !result.end) return (error.textContent = 'Enter a start and end time.');
      if (endMinutes(result.end) <= toMinutes(result.start)) {
        return (error.textContent = 'The end time must be after the start time.');
      }
      const list = loadSubjects();
      const index = list.findIndex((x) => x.id === result.id);
      if (index >= 0) list[index] = result;
      else list.push(result);
      saveSubjects(list);
      renderList();
    };
    modal.save = save;

    modal.body.replaceChildren(
      el('div', { class: 'gctt-field' }, [el('label', { textContent: 'Name' }), name]),
      el('div', { class: 'gctt-field' }, [el('label', { textContent: 'Days' }), el('div', { class: 'gctt-days' }, days)]),
      el('div', { class: 'gctt-field' }, [
        el('label', { textContent: 'Time' }),
        start,
        el('span', { textContent: 'to' }),
        end,
      ]),
      el('div', { class: 'gctt-field' }, [el('label', { textContent: 'Color' }), color]),
      error,
      el('div', { class: 'gctt-actions' }, [
        el('button', { class: 'gctt-btn', type: 'button', textContent: 'Cancel', onclick: renderList }),
        el('button', { class: 'gctt-btn gctt-primary', type: 'button', textContent: 'Save', onclick: save }),
      ])
    );
    name.focus();
  }

  // --- Keyboard ---

  function isTypingInEditable(e) {
    const target = e.target;
    const tag = target.tagName && target.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
    if (target.isContentEditable) return true;
    return !!(target.getAttribute && target.getAttribute('role') === 'textbox');
  }

  // While the dialog is open, keys are kept away from Google Calendar so its
  // shortcuts don't fire behind it. Escape goes back from the form to the list, or
  // closes the dialog; Enter in a text/time field saves the form; Space / Enter
  // toggles a focused weekday or opens a focused subject row. Default actions (typing into inputs, Tab focus) are left alone.
  function onKeydownWhileOpen(e) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      if (modal.editing) renderList();
      else closeModal();
    } else if ((e.key === ' ' || e.key === 'Enter') && e.target.matches?.('.gctt-day, .gctt-row')) {
      e.preventDefault();
      e.target.click();
    } else if (e.key === 'Enter' && modal.editing && e.target.tagName === 'INPUT') {
      e.preventDefault();
      modal.save();
    } else if (e.key === 'Tab') {
      const focusables = Array.from(modal.backdrop.querySelectorAll('input, button, [tabindex="0"]'));
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (!modal.backdrop.contains(document.activeElement)) {
        e.preventDefault();
        first?.focus();
      } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const stopWhileOpen = (e) => modal && e.stopPropagation();

  window.addEventListener(
    'keydown',
    (e) => {
      if (modal) return onKeydownWhileOpen(e);
      const isT = e.key === 'T' || (e.key === 't' && e.shiftKey);
      if (!isT || e.ctrlKey || e.metaKey || e.altKey || isTypingInEditable(e)) return;
      const dialogs = document.querySelectorAll('[role="dialog"], [role="alertdialog"]');
      if (Array.from(dialogs).some((d) => d.getClientRects().length)) return;
      e.preventDefault();
      e.stopPropagation();
      openModal();
    },
    true
  );
  window.addEventListener('keyup', stopWhileOpen, true);
  window.addEventListener('keypress', stopWhileOpen, true);
})();
