/*
 * Mirise Junior - one document for the whole app.
 *
 * Upstream ScratchJr is four HTML pages (index, home, editor,
 * gettingstarted) and changes screen with location.href. In a browser
 * every one of those is a real navigation, and most of the web build's
 * trouble came from that: the back swipe walking into another screen or
 * out of the app, the history guard fighting Chrome's intervention, a
 * blank flash and a full reload of everything on each change, audio
 * having to be unlocked again, work lost when a page unloaded halfway.
 *
 * Here the document never changes. MiriseSPA.go(url) does what loading
 * that page would have done, inside the current document:
 *   1. stop everything the previous screen started (timers, intervals,
 *      animation frames, window/document listeners, on* handlers,
 *      requests still in flight, playing media);
 *   2. drop its stylesheets and put the new page's <body> in place;
 *   3. point the address at the new page (history.replaceState - no new
 *      history entry, so there is nothing for a back swipe to reach);
 *   4. run app.bundle.js again and call its window.onload.
 * Running the bundle again gives every module fresh state, exactly as a
 * page load did, so the app code needs no teardown of its own - it only
 * calls MiriseSPA.go instead of assigning location.href (lib.gotoPage).
 *
 * webshim.js and debug.js load before this file and stay alive for the
 * whole session (storage, sound cache, back guard, debug panel). Body
 * children whose id starts with "mirise-" belong to them and survive a
 * screen change.
 *
 * Without this file the app behaves as before: lib.gotoPage falls back
 * to location.href, and every page still loads on its own (a reload of
 * editor.html?pmd5=... still opens that project).
 */
(function () {
    'use strict';
    if (window.MiriseSPA) { return; }
    var W = window;
    var D = document;
    var PAGES = {
        'index.html': 'index',
        'home.html': 'home',
        'editor.html': 'editor',
        'gettingstarted.html': 'gettingStarted'
    };
    var BUNDLE = 'app.bundle.js';

    var nat = {
        setTimeout: W.setTimeout,
        clearTimeout: W.clearTimeout,
        setInterval: W.setInterval,
        clearInterval: W.clearInterval,
        raf: W.requestAnimationFrame,
        caf: W.cancelAnimationFrame,
        add: EventTarget.prototype.addEventListener,
        remove: EventTarget.prototype.removeEventListener,
        send: XMLHttpRequest.prototype.send
    };

    // ------------------------------------------------------------
    // Generations: everything a screen starts is recorded against the
    // generation that was current when it started.
    var genCount = 0;
    function newGen () {
        genCount++;
        return {
            n: genCount,
            dead: false,
            timeouts: new Set(),
            intervals: new Set(),
            rafs: new Set(),
            listeners: [],
            xhrs: new Set()
        };
    }
    var cur = newGen();

    W.setTimeout = function (fn, ms) {
        var g = cur;
        var extra = Array.prototype.slice.call(arguments, 2);
        var id = nat.setTimeout.call(W, function () {
            g.timeouts.delete(id);
            if (g.dead) { return; }
            if (typeof fn === 'function') { fn.apply(W, extra); }
        }, ms);
        g.timeouts.add(id);
        return id;
    };
    W.clearTimeout = function (id) {
        cur.timeouts.delete(id);
        nat.clearTimeout.call(W, id);
    };
    W.setInterval = function (fn, ms) {
        var g = cur;
        var extra = Array.prototype.slice.call(arguments, 2);
        var id = nat.setInterval.call(W, function () {
            if (g.dead) { nat.clearInterval.call(W, id); return; }
            if (typeof fn === 'function') { fn.apply(W, extra); }
        }, ms);
        g.intervals.add(id);
        return id;
    };
    W.clearInterval = function (id) {
        cur.intervals.delete(id);
        nat.clearInterval.call(W, id);
    };
    if (nat.raf) {
        W.requestAnimationFrame = function (fn) {
            var g = cur;
            var id = nat.raf.call(W, function (t) {
                g.rafs.delete(id);
                if (!g.dead) { fn(t); }
            });
            g.rafs.add(id);
            return id;
        };
        W.cancelAnimationFrame = function (id) {
            cur.rafs.delete(id);
            nat.caf.call(W, id);
        };
    }

    // Only listeners on window and document outlive a body swap; the
    // ones on elements go away with the elements.
    EventTarget.prototype.addEventListener = function (type, fn, opts) {
        if ((this === W || this === D) && fn) {
            cur.listeners.push([this, type, fn, opts]);
        }
        return nat.add.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function () {
        var g = cur;
        var xhr = this;
        g.xhrs.add(xhr);
        nat.add.call(xhr, 'loadend', function () { g.xhrs.delete(xhr); });
        return nat.send.apply(this, arguments);
    };

    // on* handler properties of window/document that were set before
    // the app started (by webshim/debug or the browser) are kept.
    function onProps (obj) {
        var out = [];
        for (var k in obj) {
            if (k.length > 2 && k.charCodeAt(0) === 111 && k.charCodeAt(1) === 110) { out.push(k); }
        }
        return out;
    }
    var keepOn = {win: {}, doc: {}};
    function snapshotOn () {
        onProps(W).forEach(function (k) {
            try { if (W[k]) { keepOn.win[k] = W[k]; } } catch (e) { /* ignore */ }
        });
        onProps(D).forEach(function (k) {
            try { if (D[k]) { keepOn.doc[k] = D[k]; } } catch (e) { /* ignore */ }
        });
    }
    snapshotOn();

    function teardown (g) {
        g.dead = true;
        g.timeouts.forEach(function (id) { nat.clearTimeout.call(W, id); });
        g.intervals.forEach(function (id) { nat.clearInterval.call(W, id); });
        g.rafs.forEach(function (id) { nat.caf.call(W, id); });
        g.listeners.forEach(function (l) {
            try { nat.remove.call(l[0], l[1], l[2], l[3]); } catch (e) { /* ignore */ }
        });
        g.xhrs.forEach(function (x) {
            try {
                x.onreadystatechange = null;
                x.onload = null;
                x.onerror = null;
                x.abort();
            } catch (e) { /* ignore */ }
        });
        [[W, keepOn.win], [D, keepOn.doc]].forEach(function (pair) {
            var obj = pair[0];
            var keep = pair[1];
            onProps(obj).forEach(function (k) {
                try {
                    if (obj[k] && obj[k] !== keep[k]) { obj[k] = null; }
                } catch (e) { /* ignore */ }
            });
        });
        var media = D.querySelectorAll('video, audio');
        for (var i = 0; i < media.length; i++) {
            try { media[i].pause(); } catch (e) { /* ignore */ }
        }
        try {
            if (W.MiriseWebShim && W.MiriseWebShim.stopSounds) { W.MiriseWebShim.stopSounds(); }
        } catch (e) { /* ignore */ }
    }

    // ------------------------------------------------------------
    // Page sources, parsed once.
    var pageCache = {};
    function pageName (url) {
        var u;
        try { u = new URL(url, location.href); } catch (e) { return null; }
        if (u.origin !== location.origin) { return null; }
        var dir = location.pathname.replace(/[^/]*$/, '');
        if (u.pathname.indexOf(dir) !== 0) { return null; }
        var file = u.pathname.slice(dir.length) || 'index.html';
        return PAGES.hasOwnProperty(file) ? {file: file, url: u.href} : null;
    }
    function loadPage (file) {
        if (pageCache[file]) { return Promise.resolve(pageCache[file]); }
        return fetch(file, {credentials: 'same-origin'}).then(function (res) {
            if (!res.ok) { throw new Error('HTTP ' + res.status); }
            return res.text();
        }).then(function (html) {
            var doc = new DOMParser().parseFromString(html, 'text/html');
            var bg = /html\s*\{[^}]*background\s*:\s*([^;}]+)/.exec(html);
            var page = /scratchJrPage\s*=\s*'([^']+)'/.exec(html);
            var parsed = {
                body: doc.body,
                bg: bg ? bg[1].trim() : '',
                page: page ? page[1] : PAGES[file]
            };
            pageCache[file] = parsed;
            return parsed;
        });
    }

    function isKept (node) {
        return node.nodeType === 1 && node.id && node.id.indexOf('mirise-') === 0;
    }

    function swapBody (src) {
        var body = D.body;
        var i;
        for (i = body.attributes.length - 1; i >= 0; i--) {
            body.removeAttribute(body.attributes[i].name);
        }
        for (i = 0; i < src.attributes.length; i++) {
            body.setAttribute(src.attributes[i].name, src.attributes[i].value);
        }
        var kept = [];
        while (body.firstChild) {
            var c = body.firstChild;
            body.removeChild(c);
            if (isKept(c)) { kept.push(c); }
        }
        for (i = 0; i < src.childNodes.length; i++) {
            body.appendChild(D.importNode(src.childNodes[i], true));
        }
        kept.forEach(function (k) { body.appendChild(k); });
        body.scrollTop = 0;
        D.documentElement.scrollTop = 0;
    }

    function dropStyles () {
        var head = D.head;
        var list = head.querySelectorAll('style:not([data-mirise-keep]), script[data-mirise-bundle]');
        for (var i = 0; i < list.length; i++) { head.removeChild(list[i]); }
        // The bundle loaded by the page itself.
        var scripts = head.querySelectorAll('script[src]');
        for (var j = 0; j < scripts.length; j++) {
            if (/(^|\/)app\.bundle\.js(\?|$)/.test(scripts[j].getAttribute('src'))) {
                head.removeChild(scripts[j]);
            }
        }
    }

    // Same rule as the pages' own inline script: show the screen once
    // its stylesheets are in, or after 3 seconds whatever happens.
    function revealWhenStyled () {
        var start = Date.now();
        (function tick () {
            var styled = false;
            for (var i = 0; i < D.styleSheets.length; i++) {
                try {
                    if (D.styleSheets[i].cssRules.length > 5) { styled = true; break; }
                } catch (e) { /* ignore */ }
            }
            if (styled || Date.now() - start > 3000) {
                D.documentElement.style.visibility = 'visible';
                return;
            }
            nat.raf.call(W, tick);
        })();
    }

    // ------------------------------------------------------------
    var busy = false;
    var queued = null;
    var info = {
        build: 1,
        url: location.href,
        page: W.scratchJrPage || null,
        switches: 0,
        lastSwitchMs: null,
        lastError: null
    };

    function hardGo (url) {
        busy = false;
        location.href = url;
    }

    function doSwitch (target) {
        busy = true;
        var t0 = performance.now();
        D.documentElement.style.visibility = 'hidden';
        teardown(cur);
        loadPage(target.file).then(function (page) {
            dropStyles();
            try { history.replaceState(history.state, '', target.url); } catch (e) { /* ignore */ }
            info.url = location.href;
            info.page = page.page;
            D.documentElement.style.background = page.bg || '';
            W.scratchJrPage = page.page;
            swapBody(page.body);
            cur = newGen();
            var s = D.createElement('script');
            s.setAttribute('data-mirise-bundle', '1');
            // The bundle carries @babel/polyfill, which warns when it
            // finds itself already loaded. Running it again is the point
            // here (and it only fills in what the browser lacks).
            try { delete W._babelPolyfill; } catch (e) { W._babelPolyfill = undefined; }
            s.onload = function () {
                try {
                    if (W.MiriseWebShim && W.MiriseWebShim.patchSoundDone) { W.MiriseWebShim.patchSoundDone(); }
                } catch (e) { /* ignore */ }
                var entry = W.onload;
                busy = false;
                info.switches++;
                if (typeof entry === 'function') { entry.call(W, new Event('load')); }
                revealWhenStyled();
                info.lastSwitchMs = Math.round(performance.now() - t0);
                if (queued) {
                    var q = queued;
                    queued = null;
                    go(q);
                }
            };
            s.onerror = function () {
                info.lastError = 'bundle load failed';
                hardGo(target.url);
            };
            s.src = BUNDLE;
            D.head.appendChild(s);
        }).catch(function (e) {
            info.lastError = String(e && e.message || e);
            hardGo(target.url);
        });
    }

    // Returns true when the switch is handled here; false means "not a
    // screen of this app - navigate normally".
    function go (url) {
        var target = pageName(url);
        if (!target) { return false; }
        if (busy) {
            queued = url;
            return true;
        }
        busy = true;
        // Let the caller's stack finish first: it belongs to the
        // generation that is about to be stopped.
        nat.setTimeout.call(W, function () { doSwitch(target); }, 0);
        return true;
    }

    W.MiriseSPA = {
        go: go,
        info: info,
        generation: function () { return cur.n; },
        // What the screen on show has running (for the debug panel
        // and for checking that a switch leaves nothing behind).
        stats: function () {
            return {
                generation: cur.n,
                timeouts: cur.timeouts.size,
                intervals: cur.intervals.size,
                rafs: cur.rafs.size,
                listeners: cur.listeners.length,
                xhrs: cur.xhrs.size,
                styles: D.head.querySelectorAll('style').length,
                bodyChildren: D.body ? D.body.children.length : 0
            };
        },
        // The address of the screen on show. A popped history entry
        // can leave location.href pointing at an older screen; the back
        // guard in webshim.js puts this one back.
        currentUrl: function () { return info.url; }
    };

    // Warm the page cache so the first switch needs no network.
    nat.setTimeout.call(W, function () {
        Object.keys(PAGES).forEach(function (file) {
            loadPage(file).catch(function () { /* fetched again on use */ });
        });
    }, 1500);
})();
