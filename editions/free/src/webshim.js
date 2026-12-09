//////////////////////////////////////////////////
// Mirise Junior - Web interface shim
//
// Implements window.tablet, the object the official ScratchJr code
// expects a native shell to inject (see src/tablet/iOS.js). With this
// shim the unmodified official code runs in a plain browser:
//   JS  -> window.tablet.postMessage({id, method, params})
//   Web -> window.iOS.resolve(id, result)
// Database/media semantics follow the iOS native implementation
// (ios/ScratchJr/src/Database.m and IO.m). Storage is localStorage.
// This file is a Mirise Junior addition; no official file depends on
// it, and removing the <script> tag restores the original behavior.
//////////////////////////////////////////////////

(function () {
    'use strict';

    // spa.js (loaded after this file) records every timer against the
    // screen that started it and stops them all on a screen change.
    // This file lives for the whole session, so it keeps the browser's
    // own timer.
    var nativeSetTimeout = window.setTimeout;

    // ---------------- MD5 (RFC 1321) ----------------
    function md5cycle (x, k) {
        var a = x[0], b = x[1], c = x[2], d = x[3];
        function ff (a, b, c, d, x, s, t) {
            a = (a + ((b & c) | (~b & d)) + x + t) | 0;
            return ((a << s) | (a >>> (32 - s))) + b | 0;
        }
        function gg (a, b, c, d, x, s, t) {
            a = (a + ((b & d) | (c & ~d)) + x + t) | 0;
            return ((a << s) | (a >>> (32 - s))) + b | 0;
        }
        function hh (a, b, c, d, x, s, t) {
            a = (a + (b ^ c ^ d) + x + t) | 0;
            return ((a << s) | (a >>> (32 - s))) + b | 0;
        }
        function ii (a, b, c, d, x, s, t) {
            a = (a + (c ^ (b | ~d)) + x + t) | 0;
            return ((a << s) | (a >>> (32 - s))) + b | 0;
        }
        var S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21];
        var F = [ff, gg, hh, ii];
        for (var r = 0; r < 4; r++) {
            for (var i = 0; i < 16; i++) {
                var idx = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
                var t = Math.floor(Math.abs(Math.sin(r * 16 + i + 1)) * 4294967296);
                var args = [a, b, c, d];
                var res = F[r](args[0], args[1], args[2], args[3], k[idx], S[r * 4 + (i % 4)], t);
                a = d; d = c; c = b; b = res;
            }
        }
        x[0] = (x[0] + a) | 0; x[1] = (x[1] + b) | 0;
        x[2] = (x[2] + c) | 0; x[3] = (x[3] + d) | 0;
    }
    function md5 (input) {
        // UTF-8 encode, then pad per RFC 1321.
        var str = unescape(encodeURIComponent(input));
        var n = str.length;
        var words = [];
        for (var i = 0; i < n; i++) {
            words[i >> 2] = (words[i >> 2] || 0) | (str.charCodeAt(i) << ((i % 4) * 8));
        }
        var bitLen = n * 8;
        words[bitLen >> 5] = (words[bitLen >> 5] || 0) | (0x80 << (bitLen % 32));
        var totalBits = (((n + 8) >> 6) + 1) * 512;
        var hi = Math.floor(bitLen / 4294967296);
        words[(totalBits >> 5) - 2] = bitLen >>> 0;
        words[(totalBits >> 5) - 1] = hi;
        var state = [1732584193, -271733879, -1732584194, 271733878];
        for (var block = 0; block * 16 < words.length; block++) {
            var k = [];
            for (var j = 0; j < 16; j++) {
                k[j] = words[block * 16 + j] || 0;
            }
            md5cycle(state, k);
        }
        var hex = '';
        for (var w = 0; w < 4; w++) {
            for (var b = 0; b < 4; b++) {
                var byte = (state[w] >> (b * 8)) & 0xff;
                hex += (byte < 16 ? '0' : '') + byte.toString(16);
            }
        }
        return hex;
    }

    // ---------------- storage helpers ----------------
    function loadJSON (key, fallback) {
        try {
            var raw = localStorage.getItem(key);
            return raw ? JSON.parse(raw) : fallback;
        } catch (e) {
            return fallback;
        }
    }
    function saveJSON (key, obj) {
        try {
            localStorage.setItem(key, JSON.stringify(obj));
        } catch (e) {
            console.log('webshim: storage full or unavailable', e);
            storageErrorNotice();
        }
    }

    // A failed save must not be silent: the work would just be gone.
    // Show a short notice so a teacher can act (free space / export).
    function storageErrorNotice () {
        if (!document.body || document.getElementById('mirise-storage-error')) { return; }
        var div = document.createElement('div');
        div.id = 'mirise-storage-error';
        div.textContent = 'ほぞんできませんでした（ようりょうが いっぱいかもしれません）';
        div.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);' +
            'z-index:99998;background:#b03030;color:#fff;font-family:sans-serif;font-size:16px;' +
            'padding:10px 18px;border-radius:8px;box-shadow:0 2px 10px rgba(0,0,0,0.4)';
        document.body.appendChild(div);
        nativeSetTimeout.call(window, function () { div.remove(); }, 6000);
    }

    // Ask the browser to keep this app's storage (projects, media)
    // instead of evicting it under storage pressure. Granted readily
    // once the app is installed; harmless when refused.
    if (navigator.storage && navigator.storage.persist) {
        try { navigator.storage.persist(); } catch (e) {}
    }

    // ---------------- database ----------------
    // Mirrors ios/ScratchJr/src/Database.m: three tables, all values are
    // text, stmt returns last_insert_rowid, query returns row objects
    // with UPPERCASE keys and NULL columns omitted.
    var DB_KEY = 'mirisejr.webdb.v1';
    var TABLES = ['projects', 'usershapes', 'userbkgs'];
    var db = loadJSON(DB_KEY, null);
    if (!db) {
        db = {};
        TABLES.forEach(function (t) {
            db[t] = {nextId: 1, rows: []};
        });
    }
    var lastInsertId = 0;

    function nowStamp () {
        var d = new Date();
        function p (v) {
            return (v < 10 ? '0' : '') + v;
        }
        return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) +
            ' ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
    }
    function tableOf (name) {
        return db[name.toLowerCase()];
    }
    function findRow (table, id) {
        for (var i = 0; i < table.rows.length; i++) {
            if (String(table.rows[i].ID) === String(id)) {
                return table.rows[i];
            }
        }
        return null;
    }

    function dbStmt (jsonStr) {
        var json = JSON.parse(jsonStr);
        var stmt = json.stmt.replace(/\s+/g, ' ').trim();
        var values = json.values || [];
        var m;
        if ((m = stmt.match(/^insert into (\w+) \((.+)\) values \((.+)\)$/i))) {
            var table = tableOf(m[1]);
            var cols = m[2].split(',').map(function (s) {
                return s.trim().toUpperCase();
            });
            var row = {ID: table.nextId++, CTIME: nowStamp()};
            cols.forEach(function (col, i) {
                row[col] = values[i] === undefined ? null : String(values[i]);
            });
            table.rows.push(row);
            lastInsertId = row.ID;
            saveJSON(DB_KEY, db);
            return String(lastInsertId);
        }
        if ((m = stmt.match(/^update (\w+) set (.+) where id = (\d+)$/i))) {
            var utable = tableOf(m[1]);
            var urow = findRow(utable, m[3]);
            if (urow) {
                var sets = m[2].split(',').map(function (s) {
                    return s.trim();
                });
                sets.forEach(function (pair, i) {
                    var col = pair.split('=')[0].trim().toUpperCase();
                    urow[col] = values[i] === undefined ? null : String(values[i]);
                });
                saveJSON(DB_KEY, db);
            }
            return String(lastInsertId);
        }
        if ((m = stmt.match(/^delete from (\w+) where id = \?$/i))) {
            var dtable = tableOf(m[1]);
            dtable.rows = dtable.rows.filter(function (r) {
                return String(r.ID) !== String(values[0]);
            });
            saveJSON(DB_KEY, db);
            return String(lastInsertId);
        }
        console.log('webshim: unsupported stmt', stmt);
        return String(lastInsertId);
    }

    function dbQuery (jsonStr) {
        var json = JSON.parse(jsonStr);
        var stmt = json.stmt.replace(/\s+/g, ' ').trim();
        var values = (json.values || []).slice();
        var m = stmt.match(/^select (.+) from (\w+) where (.+?)( order by (\w+) (asc|desc))?$/i);
        if (!m) {
            console.log('webshim: unsupported query', stmt);
            return [];
        }
        var items = m[1].split(',').map(function (s) {
            return s.trim().toUpperCase();
        });
        var table = tableOf(m[2]);
        var conds = m[3].split(/ AND /i).map(function (s) {
            return s.trim();
        });
        var vi = 0;
        var tests = conds.map(function (cond) {
            var cm;
            if ((cm = cond.match(/^(\w+) = \?$/))) {
                var col = cm[1].toUpperCase();
                var val = values[vi++];
                return function (row) {
                    return row[col] !== undefined && row[col] !== null && String(row[col]) === String(val);
                };
            }
            if ((cm = cond.match(/^(\w+) IS NULL$/i))) {
                var ncol = cm[1].toUpperCase();
                return function (row) {
                    return row[ncol] === undefined || row[ncol] === null;
                };
            }
            if ((cm = cond.match(/^(\w+) IS NOT NULL$/i))) {
                var nncol = cm[1].toUpperCase();
                return function (row) {
                    return row[nncol] !== undefined && row[nncol] !== null;
                };
            }
            console.log('webshim: unsupported condition', cond);
            return function () {
                return true;
            };
        });
        var rows = table.rows.filter(function (row) {
            return tests.every(function (t) {
                return t(row);
            });
        });
        if (m[5]) {
            var ocol = m[5].toUpperCase();
            var dir = m[6].toLowerCase() === 'desc' ? -1 : 1;
            rows = rows.slice().sort(function (a, b) {
                var av = a[ocol] || '', bv = b[ocol] || '';
                return (av < bv ? -1 : av > bv ? 1 : 0) * dir;
            });
        }
        return rows.map(function (row) {
            var out = {};
            var cols = items[0] === '*' ? Object.keys(row) : items;
            cols.forEach(function (col) {
                if (row[col] !== undefined && row[col] !== null) {
                    out[col] = String(row[col]);
                }
            });
            return out;
        });
    }

    // ---------------- media & files ----------------
    // Media (drawn characters/backgrounds, thumbnails — the bulk of
    // the data) lives in IndexedDB, whose quota is far larger than
    // localStorage's ~5 MB. The in-memory object stays the working
    // cache; every media handler waits for mediaReady, which hydrates
    // it and performs the one-time migration of the old localStorage
    // store (mirisejr.webmedia.v1). Without IndexedDB the shim falls
    // back to that localStorage store, exactly as before. Files
    // (project data, recorded sounds) stay in localStorage.
    var MEDIA_KEY = 'mirisejr.webmedia.v1';
    var FILES_KEY = 'mirisejr.webfiles.v1';
    var media = {};
    var mediaSessions = {};
    var mediaDB = null;
    var files = loadJSON(FILES_KEY, {});

    function idbPut (name, value) {
        return new Promise(function (resolve) {
            if (!mediaDB) { resolve(); return; }
            try {
                var tx = mediaDB.transaction('media', 'readwrite');
                tx.objectStore('media').put(value, name);
                tx.oncomplete = function () { resolve(); };
                tx.onerror = function () { storageErrorNotice(); resolve(); };
            } catch (e) { storageErrorNotice(); resolve(); }
        });
    }

    function persistMediaSet (name, value) {
        if (mediaDB) { idbPut(name, value); } else { saveJSON(MEDIA_KEY, media); }
    }

    function persistMediaDelete (name) {
        if (mediaDB) {
            try {
                var tx = mediaDB.transaction('media', 'readwrite');
                tx.objectStore('media').delete(name);
                tx.onerror = function () { storageErrorNotice(); };
            } catch (e) { storageErrorNotice(); }
        } else {
            saveJSON(MEDIA_KEY, media);
        }
    }

    var mediaReady = (function () {
        function openDB () {
            return new Promise(function (resolve) {
                if (!window.indexedDB) { resolve(null); return; }
                var req;
                try { req = indexedDB.open('mirisejr-media', 1); } catch (e) { resolve(null); return; }
                req.onupgradeneeded = function () {
                    req.result.createObjectStore('media');
                };
                req.onsuccess = function () { resolve(req.result); };
                req.onerror = function () { resolve(null); };
            });
        }
        return openDB().then(function (db) {
            mediaDB = db;
            if (!db) {
                media = loadJSON(MEDIA_KEY, {});
                return null;
            }
            return new Promise(function (resolve) {
                var out = {};
                try {
                    var store = db.transaction('media', 'readonly').objectStore('media');
                    var cursorReq = store.openCursor();
                    cursorReq.onsuccess = function () {
                        var cursor = cursorReq.result;
                        if (cursor) {
                            out[cursor.key] = cursor.value;
                            cursor.continue();
                        } else {
                            resolve(out);
                        }
                    };
                    cursorReq.onerror = function () { resolve(out); };
                } catch (e) { resolve(out); }
            }).then(function (fromDB) {
                media = fromDB;
                var legacy = loadJSON(MEDIA_KEY, null);
                if (!legacy) { return null; }
                // One-time migration: the localStorage copy was the
                // live store until now, so it wins on conflicts.
                var puts = Object.keys(legacy).map(function (k) {
                    media[k] = legacy[k];
                    return idbPut(k, legacy[k]);
                });
                return Promise.all(puts).then(function () {
                    try { localStorage.removeItem(MEDIA_KEY); } catch (e) {}
                });
            });
        }).catch(function () {});
    })();

    function setMedia (base64, ext) {
        var name = md5(base64) + '.' + ext;
        media[name] = base64;
        persistMediaSet(name, base64);
        return name;
    }

    // ---------------- sound ----------------
    var soundURLs = {};
    var soundEls = {};
    function registerSound (dir, name) {
        var url = dir + name;
        if (url.indexOf('HTML5/') === 0) {
            url = url.substring('HTML5/'.length);
        }
        if (files[name] && files[name].indexOf('data:') === 0) {
            url = files[name]; // a recorded sound, stored as a data URL
        }
        soundURLs[name] = url;
        return name + ',1';
    }
    function playSound (name) {
        var url = soundURLs[name] || name;
        // The engine waits for soundDone before it moves past a sound
        // block, so every failure path must report it too — otherwise
        // a rejected play() (autoplay policy, bad data) hangs the
        // strip forever.
        var done = function () {
            if (window.ScratchAudio) {
                window.ScratchAudio.soundDone(name);
            }
        };
        try {
            var el = soundEls[name] || new Audio(url);
            soundEls[name] = el;
            el.currentTime = 0;
            el.onended = done;
            el.onerror = done;
            var p = el.play();
            if (p && p.catch) {
                p.catch(done);
            }
        } catch (e) {
            done();
        }
        return 'ok';
    }

    // ---------------- sound recording ----------------
    // The recordsound_* tablet protocol, implemented with getUserMedia
    // + MediaRecorder. recordstart hands out a file name; at recordstop
    // the audio is stored in the files store as a data URL under that
    // name, so a saved project keeps its sounds across sessions and
    // registerSound can resolve them again when the project reopens.
    // recordclose('NO') discards the stored audio. A '-1' result is
    // the protocol's error signal (the app closes the dialog cleanly).
    var rec = null;
    function recCleanup () {
        if (!rec) { return; }
        if (rec.stream) {
            rec.stream.getTracks().forEach(function (t) { t.stop(); });
        }
        if (rec.playEl) { try { rec.playEl.pause(); } catch (e) {} }
        if (rec.ctx) { try { rec.ctx.close(); } catch (e) {} }
        rec = null;
    }
    function recStart () {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia ||
            typeof MediaRecorder === 'undefined') {
            return Promise.resolve('-1');
        }
        recCleanup();
        var mime = '';
        ['audio/webm', 'audio/mp4', 'audio/ogg'].forEach(function (m) {
            if (!mime && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) { mime = m; }
        });
        var ext = mime === 'audio/mp4' ? 'm4a' : (mime === 'audio/ogg' ? 'ogg' : 'webm');
        var name = String(Date.now()) + '.' + ext;
        return navigator.mediaDevices.getUserMedia({audio: true}).then(function (stream) {
            var session = {
                name: name, stream: stream, chunks: [], duration: 0,
                playEl: null, dataUrl: null, startedAt: Date.now()
            };
            try {
                var AC = window.AudioContext || window.webkitAudioContext;
                if (AC) {
                    session.ctx = new AC();
                    session.analyser = session.ctx.createAnalyser();
                    session.ctx.createMediaStreamSource(stream).connect(session.analyser);
                }
            } catch (e) { /* the volume meter just stays at 0 */ }
            session.recorder = new MediaRecorder(stream, mime ? {mimeType: mime} : undefined);
            session.recorder.ondataavailable = function (ev) {
                if (ev.data && ev.data.size) { session.chunks.push(ev.data); }
            };
            rec = session;
            session.recorder.start(250);
            return name;
        }).catch(function () {
            return '-1';
        });
    }
    function recStop () {
        if (!rec || !rec.recorder) { return Promise.resolve('ok'); }
        var session = rec;
        session.duration = Math.max(0.1, (Date.now() - session.startedAt) / 1000);
        return new Promise(function (resolve) {
            session.recorder.onstop = function () {
                var blob = new Blob(session.chunks, {type: session.recorder.mimeType || 'audio/webm'});
                var reader = new FileReader();
                reader.onload = function () {
                    session.dataUrl = String(reader.result);
                    files[session.name] = session.dataUrl;
                    saveJSON(FILES_KEY, files);
                    resolve('ok');
                };
                reader.onerror = function () { resolve('ok'); };
                reader.readAsDataURL(blob);
            };
            try { session.recorder.stop(); } catch (e) { resolve('ok'); }
            if (session.stream) {
                session.stream.getTracks().forEach(function (t) { t.stop(); });
            }
        });
    }
    function recVolume () {
        if (!rec || !rec.analyser) { return 0; }
        var buf = new Uint8Array(rec.analyser.fftSize);
        rec.analyser.getByteTimeDomainData(buf);
        var sum = 0;
        for (var i = 0; i < buf.length; i++) {
            var v = (buf[i] - 128) / 128;
            sum += v * v;
        }
        return Math.min(1, Math.sqrt(sum / buf.length) * 3);
    }
    function recPlay () {
        if (!rec || !rec.dataUrl) { return Promise.resolve(-1); }
        if (!rec.playEl) { rec.playEl = new Audio(rec.dataUrl); }
        rec.playEl.currentTime = 0;
        var p = rec.playEl.play();
        if (p && p.catch) { p.catch(function () {}); }
        return Promise.resolve(rec.duration || 0.1);
    }

    // ---------------- method dispatch ----------------
    function handle (method, params) {
        switch (method) {
        case 'database_stmt':
            return dbStmt(params[0]);
        case 'database_query':
            return dbQuery(params[0]);
        case 'io_getsettings':
            // path, path-flag, microphone available, camera available
            return 'web,1,YES,NO';
        case 'io_getmd5':
            return md5(params[0]);
        case 'io_setmedia':
            return mediaReady.then(function () {
                return setMedia(params[0], params[1]);
            });
        case 'io_setmedianame':
            return mediaReady.then(function () {
                var key = params[1] + '.' + params[2];
                media[key] = params[0];
                persistMediaSet(key, params[0]);
                return key;
            });
        case 'io_getmedialen':
            return mediaReady.then(function () {
                var data = media[params[0]] || '';
                mediaSessions[params[1]] = data;
                return String(data.length);
            });
        case 'io_getmediadata': {
            var all = mediaSessions[params[0]] || '';
            return all.substr(params[1], params[2]);
        }
        case 'io_getmediadone':
            delete mediaSessions[params[0]];
            return 'ok';
        case 'io_setfile':
            files[params[0]] = params[1];
            saveJSON(FILES_KEY, files);
            return params[0];
        case 'io_getfile':
            return files[params[0]] || '';
        case 'io_remove':
            return mediaReady.then(function () {
                delete media[params[0]];
                persistMediaDelete(params[0]);
                delete files[params[0]];
                saveJSON(FILES_KEY, files);
                return 'ok';
            });
        case 'io_cleanassets':
            return 'ok';
        case 'io_registersound':
            return registerSound(params[0], params[1]);
        case 'io_playsound':
            return playSound(params[0]);
        case 'io_stopsound':
            if (soundEls[params[0]]) {
                soundEls[params[0]].pause();
            }
            return 'ok';
        case 'recordsound_recordstart':
            return recStart();
        case 'recordsound_recordstop':
            return recStop();
        case 'recordsound_volume':
            return recVolume();
        case 'recordsound_startplay':
            return recPlay();
        case 'recordsound_stopplay':
            if (rec && rec.playEl) {
                try { rec.playEl.pause(); rec.playEl.currentTime = 0; } catch (e) {}
            }
            return 'ok';
        case 'recordsound_recordclose':
            if (params[0] === 'NO' && rec && rec.name && files[rec.name]) {
                delete files[rec.name];
                saveJSON(FILES_KEY, files);
            }
            recCleanup();
            return 'ok';
        case 'scratchjr_cameracheck':
            return 0;
        case 'deviceName':
            return 'Web';
        case 'createZipForProject':
            return params[2];
        default:
            // scratchjr_*feed/camera, analytics*, hideSplash,
            // askForPermission, sendSjrUsingShareDialog, setAnalytics*:
            // safe no-ops for the Web edition.
            return 'ok';
        }
    }

    window.tablet = {
        postMessage: function (msg) {
            var result;
            try {
                result = handle(msg.method, msg.params || []);
            } catch (e) {
                console.log('webshim error', msg.method, e);
                result = '';
            }
            // Most commands answer synchronously; a few (recording)
            // return a Promise and resolve when the work finishes,
            // exactly like the native side does.
            var resolve = function (value) {
                if (window.iOS && window.iOS.resolve) {
                    window.iOS.resolve(msg.id, value);
                }
            };
            if (result && typeof result.then === 'function') {
                result.then(resolve, function () { resolve(''); });
            } else {
                resolve(result);
            }
        }
    };

    // ---------------- portrait notice ----------------
    // The editor layout is landscape-only (upstream design) and breaks
    // up in portrait. Instead of the broken layout, cover the screen
    // with a "rotate, please" notice while the device is portrait.
    var portraitMq = window.matchMedia ? window.matchMedia('(orientation: portrait)') : null;
    function portraitCheck () {
        var portrait = portraitMq ? portraitMq.matches : (window.innerHeight > window.innerWidth);
        var el = document.getElementById('mirise-portrait-note');
        if (portrait && !el && document.body) {
            el = document.createElement('div');
            el.id = 'mirise-portrait-note';
            el.style.cssText = 'position:fixed;inset:0;z-index:99998;background:#2b2b3a;color:#fff;' +
                'display:flex;flex-direction:column;align-items:center;justify-content:center;' +
                'font-family:sans-serif;text-align:center;padding:24px';
            el.innerHTML = '<div style="font-size:64px;line-height:1">&#10227;</div>' +
                '<div style="font-size:28px;margin-top:16px">よこむきに してね</div>';
            document.body.appendChild(el);
        } else if (!portrait && el) {
            el.remove();
        }
    }
    if (portraitMq && portraitMq.addEventListener) { portraitMq.addEventListener('change', portraitCheck); }
    window.addEventListener('resize', portraitCheck);
    if (document.body) { portraitCheck(); } else { document.addEventListener('DOMContentLoaded', portraitCheck); }

    // ---------------- offline (service worker) ----------------
    // Network-first; the cache is only an offline fallback. sw.js sits
    // next to this file, so its scope is this app's folder only —
    // never the origin root (other apps share this origin).
    if ('serviceWorker' in navigator) {
        try {
            var swBase = document.currentScript ? document.currentScript.src : window.location.href;
            navigator.serviceWorker.register(new URL('sw.js', swBase).toString()).catch(function () {});
        } catch (e) { /* ignore */ }
    }

    // ---------------- back gesture ----------------
    // A swipe runs the browser's history back on both platforms: from
    // the screen edge in a home screen app on iPadOS, and system-wide
    // under Android 10's gesture navigation. The app is three real
    // pages (index -> home -> editor), so there is always somewhere to
    // go back to, and a child brushing an edge lands on another screen
    // or leaves the app altogether.
    //
    // The gesture itself cannot be blocked, but the navigation it asks
    // for can be refused: keep one sentinel entry on the stack and put
    // it back whenever it is popped. Safe here because the app never
    // uses the history API - every screen change is a location.href
    // assignment, the "Back" link included - so nothing depends on the
    // browser's back. Verified in the browser: three history.back()
    // calls in a row left the page where it was.
    // One sentinel is not enough. Each back() is queued and popstate
    // runs asynchronously, so a burst walks past a single sentinel
    // before the handler can replace it - measured: five back() calls
    // with no pause left the app, four spaced 500ms apart did not. A
    // buffer of ten absorbed the same burst and the page stayed put,
    // and it heals itself because every pop pushes one back. A real
    // swipe takes a couple of hundred milliseconds, so ten is far more
    // than a child can outrun.
    // window.MiriseShim carries the build number and the counters, and
    // the debug panel puts it in every snapshot. Twice now a report of
    // "still happening" turned out to be a stale webshim.js served from
    // the 600 second HTTP cache, so a snapshot has to say which build
    // produced it.
    (function () {
        if (window.__miriseBackGuard) { return; }
        window.__miriseBackGuard = true;
        var DEPTH = 10;
        var info = window.MiriseShim = {
            build: 12,
            backGuard: true,
            pushes: 0,
            pops: 0,
            lastPop: null,
            standalone: false
        };
        try {
            info.standalone = (window.matchMedia &&
                (window.matchMedia('(display-mode: standalone)').matches ||
                 window.matchMedia('(display-mode: fullscreen)').matches)) ||
                window.navigator.standalone === true;
        } catch (e) { /* ignore */ }
        function keepPut () {
            try { history.pushState({mirise: 1}, '', location.href); info.pushes++; } catch (e) { /* ignore */ }
        }
        for (var i = 0; i < DEPTH; i++) { keepPut(); }

        // The entries above are pushed at load, with no user gesture
        // behind them, and Chrome skips exactly those when a back
        // gesture runs - the history manipulation intervention, aimed
        // at traps like this one. An Android tablet proved it: ten
        // sentinels on the page, one popstate, and the page was gone.
        //
        // An entry pushed while the user is touching the screen is
        // backed by a gesture and is not skipped. The children here
        // touch the screen constantly, so top the buffer up from their
        // taps: at most one per 400ms, and only while fewer than FLOOR
        // gesture-backed entries are believed to be ahead.
        var FLOOR = 5;
        var lastTopUp = 0;
        info.gesturePushes = 0;
        window.addEventListener('pointerdown', function () {
            var now = Date.now();
            if (now - lastTopUp < 400) { return; }
            if (info.gesturePushes - info.pops >= FLOOR) { return; }
            lastTopUp = now;
            keepPut();
            info.gesturePushes++;
        }, true);
        window.addEventListener('popstate', function (e) {
            info.pops++;
            info.lastPop = Math.round(performance.now()) + 'ms state=' +
                (e.state && e.state.mirise ? 'sentinel' : String(e.state));
            // With spa.js the screens share one document and only the
            // address changes (replaceState). The entry just popped to
            // may carry the address of an older screen; put back the
            // one on show, so the sentinel pushed next and a reload
            // both point at it.
            try {
                var spa = window.MiriseSPA;
                var cur = spa && spa.currentUrl && spa.currentUrl();
                if (cur && cur !== location.href) {
                    history.replaceState(history.state, '', cur);
                }
            } catch (err) { /* ignore */ }
            keepPut();
        });
        // A gesture that leaves the page unloads it. Record that too, so
        // a snapshot taken on the page we landed on still shows it.
        window.addEventListener('pagehide', function () {
            try { sessionStorage.setItem('mirise.lastUnload',
                location.pathname + ' pops=' + info.pops + ' len=' + history.length); } catch (e) { /* ignore */ }
        });
    })();

    // ---------------- canvas read-back ----------------
    // Every "when bumped" check composites two 480x360 canvases and then
    // reads the pixels back (Sprite.verifyHit: source-in drawImage, then
    // getImageData over the overlap). Chrome keeps a canvas that size on
    // the GPU, so each composite-then-read pays for a readback.
    //
    // Measured on the published build, on the real working canvas:
    //   source-in composite   334.4 us  ->  27.1 us
    //   getImageData 75x75      5.4 us  ->   1.6 us
    // with the context created as willReadFrequently. verifyHit itself
    // was 1.17 ms a call, which is why four bumping characters dropped
    // an Android tablet to 12 fps.
    //
    // The flag has to be asked for on the very first getContext('2d'),
    // because a canvas hands back the same context afterwards whatever
    // attributes are passed. At that moment the working canvas is still
    // at its default 300x150 - touchingAny resizes it later - so the
    // size cannot be used to pick it out. Every 2d context that asks for
    // no attributes gets CPU backing instead. That is the right default
    // here: this app reads canvases far more than it animates them, and
    // it never draws to one every frame (characters and the stage are
    // DOM, blocks are drawn once per layout).
    (function () {
        var proto = window.HTMLCanvasElement && window.HTMLCanvasElement.prototype;
        if (!proto || !proto.getContext || proto.__miriseReadBackPatched) { return; }
        var origGetContext = proto.getContext;
        proto.getContext = function (type, attrs) {
            if (type === '2d' && !attrs) {
                return origGetContext.call(this, type, {willReadFrequently: true});
            }
            return origGetContext.apply(this, arguments);
        };
        proto.__miriseReadBackPatched = true;
    })();

    // ---------------- UI sound feedback ----------------
    // Upstream bug: ScratchAudio.soundDone() clears the playing flag only
    // for project sounds, never for the UI sounds (tap, snap, grab ...).
    // So after the very first tap the flag stays true for good, and every
    // later tap runs stop() -> play() on the same <audio>; the pause
    // interrupts the play() promise, playSound() swallows the rejection,
    // and the tap is silent - at random. Measured on the published build
    // 2026-12-01. Clearing the flag here keeps src/ untouched.
    function patchSoundDone () {
        var SA = window.ScratchAudio;
        if (!SA || SA.__miriseSoundDonePatched) { return !!SA; }
        var orig = SA.soundDone;
        SA.soundDone = function (name) {
            try { orig.call(SA, name); } catch (e) { /* ignore */ }
            try {
                var ui = SA.uiSounds;
                if (ui && ui[name]) { ui[name].playing = false; }
            } catch (e) { /* ignore */ }
        };
        SA.__miriseSoundDonePatched = true;
        return true;
    }
    if (!patchSoundDone()) {
        document.addEventListener('DOMContentLoaded', patchSoundDone);
        window.addEventListener('load', patchSoundDone);
    }

    // Exposed for unit tests and debugging.
    // spa.js stops the previous screen's sounds and re-applies the
    // soundDone patch to each fresh ScratchAudio.
    function stopSounds () {
        Object.keys(soundEls).forEach(function (k) {
            try { soundEls[k].onended = null; soundEls[k].onerror = null; soundEls[k].pause(); } catch (e) { /* ignore */ }
        });
        if (rec && rec.playEl) { try { rec.playEl.pause(); } catch (e) { /* ignore */ } }
    }
    window.MiriseWebShim = {md5: md5, dbStmt: dbStmt, dbQuery: dbQuery, version: 1,
        patchSoundDone: patchSoundDone, stopSounds: stopSounds};
})();
