/*
 * Mirise Junior - Web debug mode (Phase 2).
 *
 * Independent module, loaded after webshim.js. Nothing here changes app
 * behaviour while debug mode is off.
 *
 * Toggle: click/tap the bottom-right corner of the screen 10 times in a
 * row (each within 1.5s of the previous one). The on/off state persists
 * in localStorage across the app's separate HTML pages.
 *
 * Panel shows: FPS, last pointer position (client + paint-editor SVG
 * coordinates), the paint editor zoom metrics used by
 * PaintAction.zoomPt, the sprite count, and a small log ring buffer
 * (console.warn/error are mirrored into it). "Copy info" copies a JSON
 * snapshot that also includes every character (sprite) on the current
 * page with its position/angle/scale and its scripts in readable form.
 * window.MiriseDebug.log(msg) adds entries.
 *
 * While debug mode is on, pointer and touch event arrivals are also
 * recorded (down/up/cancel, with pointer ids and touch counts; moves
 * are not recorded) into the log and into the snapshot's "touches"
 * list, to diagnose multi-touch gestures on real devices — e.g.
 * whether a second finger's press/release actually arrives.
 */
(function () {
    'use strict';
    var STORE_KEY = 'mirisejr.debug.enabled';
    // The panel outlives screen changes (spa.js swaps the body around
    // it and stops the timers each screen started), so it keeps the
    // browser's own animation-frame functions.
    var raf = window.requestAnimationFrame.bind(window);
    var caf = window.cancelAnimationFrame.bind(window);
    var CORNER = 140; // px square at the bottom-right that counts clicks
    var NEED = 10; // clicks needed to toggle
    var MAX_GAP = 1500; // ms allowed between clicks

    var enabled = false;
    try { enabled = localStorage.getItem(STORE_KEY) === '1'; } catch (e) { /* ignore */ }

    var panel = null;
    var els = {};
    var fps = 0;
    var lastPointer = null;
    var logs = [];
    var touches = [];
    var clicks = [];

    function recordTouch(text) {
        touches.push(text);
        if (touches.length > 60) { touches.shift(); }
        logLine('TOUCH', text);
    }

    function logLine(kind, text) {
        logs.push(kind + ' ' + text);
        if (logs.length > 40) { logs.shift(); }
        if (els.log) {
            els.log.textContent = logs.slice(-8).join('\n');
        }
    }

    // Mirror warnings/errors into the panel buffer (originals still run).
    ['warn', 'error'].forEach(function (kind) {
        var orig = console[kind];
        if (!orig) { return; }
        console[kind] = function () {
            var text = Array.prototype.map.call(arguments, function (a) {
                try { return typeof a === 'string' ? a : JSON.stringify(a); } catch (e) { return String(a); }
            }).join(' ');
            logLine(kind.toUpperCase(), text.slice(0, 160));
            return orig.apply(console, arguments);
        };
    });

    function paintMetrics() {
        var mc = document.getElementById('maincanvas');
        var svg = mc ? mc.querySelector('svg') : null;
        if (!mc || !svg || !svg.getScreenCTM) { return null; }
        var ctm = svg.getScreenCTM();
        if (!ctm) { return null; }
        var zoom = null;
        var m = /matrix\(([^)]+)\)/.exec(getComputedStyle(mc).transform || '');
        if (m) { zoom = parseFloat(m[1].split(',')[0]); }
        var layoutScale = mc.offsetWidth / Number(svg.getAttribute('width'));
        var decision = 'n/a';
        if (zoom) {
            var withZoom = Math.abs(ctm.a - (layoutScale * zoom));
            var withoutZoom = Math.abs(ctm.a - layoutScale);
            decision = (withoutZoom < withZoom) ? 'legacy divide applies' : 'CTM includes zoom (no divide)';
        }
        var svgPt = null;
        if (lastPointer) {
            var pt = svg.createSVGPoint();
            pt.x = lastPointer.x; pt.y = lastPointer.y;
            var p = pt.matrixTransform(ctm.inverse());
            svgPt = p.x.toFixed(1) + ', ' + p.y.toFixed(1);
        }
        return {
            ctmA: ctm.a.toFixed(6),
            zoom: zoom ? zoom.toFixed(6) : 'n/a',
            layoutScale: layoutScale.toFixed(4),
            decision: decision,
            svgPt: svgPt
        };
    }

    // Format one encoded strip (Project.encodeStrip output) as a readable
    // chain like "onflag > forward(4) > repeat(2) > [ up(1) ]".
    function fmtStrip(strip) {
        if (!Array.isArray(strip)) { return String(strip); }
        var parts = [];
        for (var i = 0; i < strip.length; i++) {
            var e = strip[i];
            if (Array.isArray(e) && e.length && Array.isArray(e[0])) {
                parts.push('[ ' + fmtStrip(e) + ' ]');
            } else if (Array.isArray(e)) {
                var arg = e[1];
                parts.push((arg === null || arg === undefined || arg === 'null') ?
                    String(e[0]) : String(e[0]) + '(' + arg + ')');
            }
        }
        return parts.join(' > ');
    }

    // Character (sprite) + script information from the live editor state.
    // Uses Sprite.getData(), the same serialization the save path uses.
    function collectProject() {
        var SJ = window.ScratchJr;
        if (!SJ || !SJ.stage || !SJ.stage.currentPage) { return null; }
        var page = SJ.stage.currentPage;
        var ids = [];
        try { ids = JSON.parse(page.sprites || '[]'); } catch (e) { /* ignore */ }
        var sprites = [];
        for (var i = 0; i < ids.length && sprites.length < 30; i++) {
            var el = document.getElementById(ids[i]);
            var spr = el && el.owner;
            if (!spr || typeof spr.getData !== 'function') { continue; }
            try {
                var d = spr.getData();
                var item = {
                    name: d.name,
                    id: d.id,
                    type: d.type,
                    md5: d.md5,
                    shown: d.shown,
                    flip: d.flip,
                    pos: [Math.round(d.xcoor), Math.round(d.ycoor)],
                    angle: d.angle,
                    scale: (typeof d.scale === 'number') ? Math.round(d.scale * 100) / 100 : d.scale,
                    speed: d.speed,
                    scripts: (d.scripts || []).map(function (s) {
                        var str = fmtStrip(s);
                        return str.length > 300 ? str.slice(0, 300) + '...' : str;
                    })
                };
                if (d.type === 'text') { item.text = d.str; }
                sprites.push(item);
            } catch (err) {
                sprites.push({ id: ids[i], error: String((err && err.message) || err) });
            }
        }
        return {
            currentSprite: page.currentSpriteName || null,
            sprites: sprites
        };
    }

    function projectLite() {
        var SJ = window.ScratchJr;
        if (!SJ || !SJ.stage || !SJ.stage.currentPage) { return null; }
        var page = SJ.stage.currentPage;
        var count = 0;
        try { count = JSON.parse(page.sprites || '[]').length; } catch (e) { /* ignore */ }
        return { count: count, current: page.currentSpriteName || null };
    }

    // Which build is actually running, and what the back guard has seen.
    // A report is worth little without this: the HTTP cache holds
    // webshim.js for 600 seconds, so a device can easily be running an
    // older shim than the one that was just published.
    function shimInfo() {
        var out = {};
        try {
            var s = window.MiriseShim;
            if (s) {
                out.build = s.build;
                out.backGuard = s.backGuard;
                out.pushes = s.pushes;
                out.gesturePushes = s.gesturePushes;
                out.pops = s.pops;
                out.closeWatcher = s.closeWatcher;
                out.closeRequests = s.closeRequests;
                out.lastPop = s.lastPop;
                out.standalone = s.standalone;
            } else {
                out.build = 'none (old shim)';
            }
            var spa = window.MiriseSPA;
            if (spa) {
                out.spa = {build: spa.info.build, page: spa.info.page, switches: spa.info.switches,
                    generation: spa.generation(), lastSwitchMs: spa.info.lastSwitchMs,
                    lastError: spa.info.lastError};
            }
            out.historyLength = history.length;
            out.historyState = history.state && history.state.mirise ? 'sentinel' : String(history.state);
            out.lastUnload = sessionStorage.getItem('mirise.lastUnload') || null;
        } catch (e) { out.error = String(e); }
        return out;
    }

    function snapshot(full) {
        var info = {
            page: location.pathname.split('/').pop(),
            ua: navigator.userAgent,
            dpr: window.devicePixelRatio,
            inner: [window.innerWidth, window.innerHeight],
            fps: Math.round(fps),
            pointer: lastPointer,
            paint: paintMetrics(),
            // Full-screen veils: if the screen ever sits gray and
            // dead, the next snapshot names which cover is up
            // (the load curtain, the record dialog's backdrop,
            // or the paint frame) instead of guessing.
            veil: (function () {
                var bd = document.getElementById('backdrop');
                var rd = document.getElementById('recorddialog');
                var pf = document.getElementById('paintframe');
                return {
                    backdrop: bd ? bd.className + ' | ' + bd.style.display : null,
                    record: rd ? rd.className : null,
                    paintframe: pf ? pf.className : null
                };
            })(),
            logs: logs.slice(-8),
            touches: touches.slice(-30),
            shim: shimInfo()
        };
        if (full) { info.project = collectProject(); }
        return info;
    }

    function refresh() {
        if (!panel) { return; }
        var info = snapshot();
        els.fps.textContent = 'FPS: ' + info.fps;
        els.pointer.textContent = 'pointer: ' + (lastPointer ?
            lastPointer.x + ', ' + lastPointer.y + ' on ' + lastPointer.target : '—');
        if (info.paint) {
            els.paint.textContent = 'paint CTM a=' + info.paint.ctmA + ' zoom=' + info.paint.zoom +
                '\nlayoutScale=' + info.paint.layoutScale + ' -> ' + info.paint.decision +
                (info.paint.svgPt ? '\nsvg point: ' + info.paint.svgPt : '');
            els.paint.style.display = 'block';
        } else {
            els.paint.style.display = 'none';
        }
        var lite = projectLite();
        if (lite) {
            els.proj.textContent = 'sprites: ' + lite.count +
                (lite.current ? ' (editing: ' + lite.current + ')' : '');
            els.proj.style.display = 'block';
        } else {
            els.proj.style.display = 'none';
        }
    }

    var rafId = null;
    function fpsLoop() {
        var frames = 0;
        var last = performance.now();
        function tick(now) {
            frames++;
            if (now - last >= 500) {
                fps = frames * 1000 / (now - last);
                frames = 0;
                last = now;
                refresh();
            }
            rafId = raf(tick);
        }
        rafId = raf(tick);
    }

    function buildPanel() {
        panel = document.createElement('div');
        panel.id = 'mirise-debug';
        panel.style.cssText = 'position:fixed;left:8px;top:8px;z-index:99999;' +
            'background:rgba(20,20,30,0.88);color:#d7f0d7;font:11px/1.5 monospace;' +
            'padding:8px 10px;border-radius:8px;max-width:46vw;white-space:pre-wrap;' +
            'pointer-events:auto;box-shadow:0 2px 10px rgba(0,0,0,0.4)';
        var title = document.createElement('div');
        title.textContent = 'Mirise Debug';
        title.style.cssText = 'font-weight:bold;color:#fff;display:inline-block;margin-right:8px';
        panel.appendChild(title);
        var copyBtn = document.createElement('button');
        copyBtn.textContent = 'Copy info';
        copyBtn.onclick = function () {
            var text = JSON.stringify(snapshot(true), null, 1);
            if (navigator.clipboard && navigator.clipboard.writeText) {
                navigator.clipboard.writeText(text);
            }
            logLine('INFO', 'snapshot copied');
        };
        panel.appendChild(copyBtn);
        var closeBtn = document.createElement('button');
        closeBtn.textContent = 'Close';
        closeBtn.onclick = function () { setEnabled(false); };
        panel.appendChild(closeBtn);
        ['fps', 'pointer', 'paint', 'proj', 'log'].forEach(function (key) {
            var div = document.createElement('div');
            panel.appendChild(div);
            els[key] = div;
        });
        els.log.style.color = '#f0d7d7';
        document.body.appendChild(panel);
        refresh();
        fpsLoop();
        logLine('INFO', 'debug on: ' + location.pathname.split('/').pop());
    }

    function removePanel() {
        if (rafId) { caf(rafId); rafId = null; }
        if (panel) { panel.remove(); panel = null; els = {}; }
    }

    function setEnabled(on) {
        enabled = on;
        try { localStorage.setItem(STORE_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
        // Idempotent: enabling when already on (auto-enabled at
        // load, then on() called again) must not stack a second
        // panel - the orphan would survive off() and keep covering
        // the top-left corner of the app.
        if (on && document.body && !panel) { buildPanel(); }
        if (!on) { removePanel(); }
    }

    document.addEventListener('pointerdown', function (e) {
        lastPointer = {
            x: Math.round(e.clientX),
            y: Math.round(e.clientY),
            target: (e.target && (e.target.id || e.target.className)) || '?'
        };
        if (enabled && !(panel && e.target && panel.contains(e.target))) {
            recordTouch('pev down #' + e.pointerId + ' ' + e.pointerType +
                ' @' + Math.round(e.clientX) + ',' + Math.round(e.clientY));
        }
        if (panel && e.target && panel.contains(e.target)) { return; }
        var inCorner = e.clientX >= window.innerWidth - CORNER &&
            e.clientY >= window.innerHeight - CORNER;
        var now = performance.now();
        if (inCorner) {
            if (clicks.length && now - clicks[clicks.length - 1] > MAX_GAP) { clicks = []; }
            clicks.push(now);
            if (clicks.length >= NEED) {
                clicks = [];
                setEnabled(!enabled);
            }
        } else {
            clicks = [];
        }
        if (enabled) { refresh(); }
    }, true);

    ['pointerup', 'pointercancel'].forEach(function (type) {
        document.addEventListener(type, function (e) {
            if (!enabled || (panel && e.target && panel.contains(e.target))) { return; }
            recordTouch('pev ' + (type === 'pointerup' ? 'up' : 'cancel') +
                ' #' + e.pointerId + ' ' + e.pointerType +
                ' @' + Math.round(e.clientX) + ',' + Math.round(e.clientY));
        }, true);
    });

    ['touchstart', 'touchend', 'touchcancel'].forEach(function (type) {
        document.addEventListener(type, function (e) {
            if (!enabled || (panel && e.target && panel.contains(e.target))) { return; }
            var ids = [];
            for (var i = 0; i < e.changedTouches.length; i++) {
                ids.push(e.changedTouches[i].identifier);
            }
            recordTouch('tev ' + type.slice(5) + ' n=' + e.touches.length +
                ' changed=' + ids.join(','));
        }, {capture: true, passive: true});
    });

    window.MiriseDebug = {
        log: function (msg) { logLine('LOG', String(msg)); },
        on: function () { setEnabled(true); },
        off: function () { setEnabled(false); },
        toggle: function () { setEnabled(!enabled); },
        snapshot: function () { return snapshot(true); }
    };

    if (enabled) {
        if (document.body) { buildPanel(); }
        else { document.addEventListener('DOMContentLoaded', buildPanel); }
    }
})();
