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

    // Inside the Android app (editions/android, Capacitor) the page is
    // the same, but a few browser features are the app's job instead:
    // the back button, sending and saving files, and offline (the
    // files are inside the APK, so no service worker).
    var IN_APP = false;
    try {
        IN_APP = !!(window.Capacitor && window.Capacitor.isNativePlatform &&
            window.Capacitor.isNativePlatform());
    } catch (e) { /* ignore */ }
    function appPlugin (name) {
        return (IN_APP && window.Capacitor.Plugins) ? window.Capacitor.Plugins[name] : null;
    }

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

    // Write-ahead journal. An IndexedDB write commits some time after
    // it is issued, while the project row (localStorage) is written at
    // once. When the app is closed mid-save - Android's back gesture
    // used to close the home screen app, and leaving the paint editor
    // saves the drawing - the project could be stored pointing at a
    // drawing whose IndexedDB write never landed: a character with no
    // image ("error picture", teacher's report 2026-12-09). Every
    // media write is therefore copied synchronously into localStorage
    // first and dropped from there once IndexedDB has committed it;
    // mediaReady replays whatever is still in the journal.
    var JOURNAL_KEY = 'mirisejr.webmedia.journal';
    function journalSet (name, value) {
        try {
            var j = loadJSON(JOURNAL_KEY, {});
            j[name] = value;
            localStorage.setItem(JOURNAL_KEY, JSON.stringify(j));
        } catch (e) { /* full: IndexedDB alone, as before */ }
    }
    function journalDrop (name, value) {
        try {
            var j = loadJSON(JOURNAL_KEY, null);
            if (!j || j[name] !== value) { return; }
            delete j[name];
            if (Object.keys(j).length) { localStorage.setItem(JOURNAL_KEY, JSON.stringify(j)); }
            else { localStorage.removeItem(JOURNAL_KEY); }
        } catch (e) { /* ignore */ }
    }

    function idbPut (name, value) {
        return new Promise(function (resolve) {
            if (!mediaDB) { resolve(); return; }
            try {
                var tx = mediaDB.transaction('media', 'readwrite');
                tx.objectStore('media').put(value, name);
                tx.oncomplete = function () { journalDrop(name, value); resolve(); };
                tx.onerror = function () { storageErrorNotice(); resolve(); };
            } catch (e) { storageErrorNotice(); resolve(); }
        });
    }

    function persistMediaSet (name, value) {
        if (mediaDB) { journalSet(name, value); idbPut(name, value); } else { saveJSON(MEDIA_KEY, media); }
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
                // Writes that were cut off last time (see journalSet).
                var journal = loadJSON(JOURNAL_KEY, null);
                if (journal) {
                    Object.keys(journal).forEach(function (k) {
                        media[k] = journal[k];
                        idbPut(k, journal[k]);
                    });
                }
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
            return createZipForProject(params[0], params[1], params[2]);
        case 'sendSjrUsingShareDialog':
            return shareSheet(params[0]);
        default:
            // scratchjr_*feed/camera, analytics*, hideSplash,
            // askForPermission, setAnalytics*:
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

    // ---------------- long press ----------------
    // A long press on a picture (project thumbnails, characters) opens
    // the browser's own menu - copy / download / share image, open in
    // Chrome - in the Android home screen app (teacher's report,
    // 2026-12-09). The native apps have no such menu. Refuse the
    // context menu everywhere except in text fields, where it carries
    // paste, and stop pictures from being dragged out. The style is
    // marked data-mirise-keep so spa.js leaves it in place when it
    // swaps a screen's stylesheets.
    function editable (el) {
        if (!el || el.nodeType !== 1) { return false; }
        var tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || el.isContentEditable;
    }
    document.addEventListener('contextmenu', function (e) {
        if (!editable(e.target)) { e.preventDefault(); }
    }, true);
    document.addEventListener('dragstart', function (e) {
        if (e.target && e.target.tagName === 'IMG') { e.preventDefault(); }
    }, true);
    (function () {
        var st = document.createElement('style');
        st.setAttribute('data-mirise-keep', '1');
        st.textContent = 'img, svg, canvas { -webkit-touch-callout: none; -webkit-user-drag: none; ' +
            '-webkit-user-select: none; user-select: none; }' +
            // No browser scrollbars anywhere: the app draws its own
            // (the character list has a grey bar of its own). The CSS
            // only hid them with ::-webkit-scrollbar, which Android's
            // overlay scrollbars ignore, so the character list showed
            // two (teacher's report, 2026-12-09).
            '* { scrollbar-width: none; } ' +
            '*::-webkit-scrollbar { display: none; width: 0; height: 0; }';
        (document.head || document.documentElement).appendChild(st);
    })();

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
    if (!IN_APP && ('serviceWorker' in navigator)) {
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
            build: 17,
            inApp: IN_APP,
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
        // In the Android app the back button and gesture come to the
        // app first; with a listener registered Capacitor does nothing
        // else - no history back, no closing the app.
        var appBack = appPlugin('App');
        if (appBack && appBack.addListener) {
            try {
                appBack.addListener('backButton', function () { info.appBacks = (info.appBacks || 0) + 1; });
            } catch (e) { /* ignore */ }
        }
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
        // Android (Chrome 126+): a CloseWatcher receives the back
        // gesture / back button before history does. With one armed,
        // the gesture is used up here instead of closing the home
        // screen app - the history sentinels above did not stop that,
        // because Chrome skips entries pushed without a gesture
        // (teacher's report 2026-12-09: an edge swipe sent the app to
        // the home screen). Re-armed after every close; also on each
        // touch, which gives Chrome the user activation it wants
        // before it lets a page hold a watcher again.
        info.closeWatcher = typeof window.CloseWatcher === 'function';
        info.closeRequests = 0;
        if (info.closeWatcher) {
            var watcher = null;
            var arm = function () {
                if (watcher) { return; }
                try {
                    watcher = new window.CloseWatcher();
                    watcher.onclose = function () {
                        watcher = null;
                        info.closeRequests++;
                        arm();
                    };
                } catch (e) { watcher = null; }
            };
            arm();
            window.addEventListener('pointerdown', arm, true);
        }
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
    // ---------------- project files (.sjr) ----------------
    // The official apps share a project as a .sjr file: a zip with
    //   project/data.json            the project's database row
    //   project/thumbnails/<md5>     \
    //   project/characters/<md5>      | the media the project uses
    //   project/backgrounds/<md5>     | that is not in the library
    //   project/sounds/<name>        /
    // (ios/ScratchJr/src/IO.m createZipForProject / receiveProject,
    // android JavaScriptDirectInterface.createZipForProject). The
    // native side builds the zip and opens the share sheet; here the
    // same two calls are answered in the browser, and importSjr()
    // does what receiveProject does, so files go both ways between
    // this app and the official ones.
    var CRC_TABLE = null;
    function crc32 (bytes) {
        if (!CRC_TABLE) {
            CRC_TABLE = new Uint32Array(256);
            for (var n = 0; n < 256; n++) {
                var c = n;
                for (var k = 0; k < 8; k++) { c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1); }
                CRC_TABLE[n] = c >>> 0;
            }
        }
        var crc = 0xFFFFFFFF;
        for (var i = 0; i < bytes.length; i++) { crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8); }
        return (crc ^ 0xFFFFFFFF) >>> 0;
    }
    function utf8 (str) { return new TextEncoder().encode(str); }
    function b64ToBytes (b64) {
        var bin = atob(b64);
        var out = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) { out[i] = bin.charCodeAt(i); }
        return out;
    }
    function bytesToB64 (bytes) {
        var s = '';
        for (var i = 0; i < bytes.length; i += 0x8000) {
            s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        }
        return btoa(s);
    }

    // Stored (uncompressed) zip: the media is PNG or already small SVG
    // text, and every unzipper reads method 0.
    function makeZip (entries) {
        var now = new Date();
        var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
        var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
        var parts = [];
        var central = [];
        var offset = 0;
        entries.forEach(function (e) {
            var name = utf8(e.name);
            var data = e.data;
            var crc = crc32(data);
            var lh = new DataView(new ArrayBuffer(30));
            lh.setUint32(0, 0x04034b50, true);
            lh.setUint16(4, 20, true);
            lh.setUint16(6, 0x0800, true); // UTF-8 names
            lh.setUint16(8, 0, true);
            lh.setUint16(10, dosTime, true);
            lh.setUint16(12, dosDate, true);
            lh.setUint32(14, crc, true);
            lh.setUint32(18, data.length, true);
            lh.setUint32(22, data.length, true);
            lh.setUint16(26, name.length, true);
            lh.setUint16(28, 0, true);
            parts.push(lh.buffer, name, data);
            var ch = new DataView(new ArrayBuffer(46));
            ch.setUint32(0, 0x02014b50, true);
            ch.setUint16(4, 20, true);
            ch.setUint16(6, 20, true);
            ch.setUint16(8, 0x0800, true);
            ch.setUint16(10, 0, true);
            ch.setUint16(12, dosTime, true);
            ch.setUint16(14, dosDate, true);
            ch.setUint32(16, crc, true);
            ch.setUint32(20, data.length, true);
            ch.setUint32(24, data.length, true);
            ch.setUint16(28, name.length, true);
            ch.setUint32(42, offset, true);
            central.push(ch.buffer, name);
            offset += 30 + name.length + data.length;
        });
        var cdSize = 0;
        central.forEach(function (p) { cdSize += p.byteLength; });
        var end = new DataView(new ArrayBuffer(22));
        end.setUint32(0, 0x06054b50, true);
        end.setUint16(8, entries.length, true);
        end.setUint16(10, entries.length, true);
        end.setUint32(12, cdSize, true);
        end.setUint32(16, offset, true);
        return new Blob(parts.concat(central, [end.buffer]), {type: 'application/zip'});
    }

    // Reads stored and deflated entries (the official apps deflate).
    function readZip (buf) {
        var dv = new DataView(buf);
        var eocd = -1;
        for (var i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
            if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
        }
        if (eocd < 0) { return Promise.reject(new Error('not a zip')); }
        var count = dv.getUint16(eocd + 10, true);
        var p = dv.getUint32(eocd + 16, true);
        var jobs = [];
        for (var n = 0; n < count; n++) {
            if (dv.getUint32(p, true) !== 0x02014b50) { break; }
            var method = dv.getUint16(p + 10, true);
            var csize = dv.getUint32(p + 20, true);
            var nlen = dv.getUint16(p + 28, true);
            var xlen = dv.getUint16(p + 30, true);
            var clen = dv.getUint16(p + 32, true);
            var local = dv.getUint32(p + 42, true);
            var name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nlen));
            p += 46 + nlen + xlen + clen;
            if (/\/$/.test(name) || /(^|\/)(__MACOSX|\.)/.test(name)) { continue; }
            var start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
            var raw = new Uint8Array(buf, start, csize);
            jobs.push(inflateEntry(name, method, raw));
        }
        return Promise.all(jobs);
    }
    function inflateEntry (name, method, raw) {
        if (method === 0) { return Promise.resolve({name: name, data: raw.slice()}); }
        if (method !== 8 || typeof DecompressionStream === 'undefined') {
            return Promise.reject(new Error('unsupported zip (method ' + method + ')'));
        }
        var stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return new Response(stream).arrayBuffer().then(function (ab) {
            return {name: name, data: new Uint8Array(ab)};
        });
    }

    // ---- sending ----
    var sjrFiles = {};
    function mediaBytes (name) {
        if (media[name]) { return b64ToBytes(media[name]); }
        var f = files[name];
        if (f && f.indexOf('data:') === 0) { return b64ToBytes(f.split(',')[1]); }
        return null;
    }
    function createZipForProject (projectData, metadata, name) {
        return mediaReady.then(function () {
            if (typeof metadata === 'string') { metadata = JSON.parse(metadata); }
            var entries = [{name: 'project/data.json', data: utf8(projectData)}];
            Object.keys(metadata || {}).forEach(function (folder) {
                (metadata[folder] || []).forEach(function (file) {
                    var bytes = mediaBytes(file);
                    if (bytes) { entries.push({name: 'project/' + folder + '/' + file, data: bytes}); }
                });
            });
            var fullName = (name || 'project') + '.sjr';
            sjrFiles = {};
            sjrFiles[fullName] = makeZip(entries);
            return fullName;
        });
    }

    // The Android app: write the file with the Filesystem plugin, then
    // hand it to the system share sheet (Share plugin), or keep it in
    // Documents/MiriseJunior.
    function blobBase64 (blob) {
        return new Promise(function (resolve, reject) {
            var r = new FileReader();
            r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
            r.onerror = function () { reject(r.error); };
            r.readAsDataURL(blob);
        });
    }
    function appShare (fileName, blob) {
        var fs = appPlugin('Filesystem');
        var share = appPlugin('Share');
        return blobBase64(blob).then(function (data) {
            return fs.writeFile({path: fileName, data: data, directory: 'CACHE'});
        }).then(function (res) {
            return share.share({title: fileName, files: [res.uri], dialogTitle: 'さくひんを おくる'});
        });
    }
    function appSave (fileName, blob) {
        var fs = appPlugin('Filesystem');
        return blobBase64(blob).then(function (data) {
            return fs.writeFile({path: 'MiriseJunior/' + fileName, data: data,
                directory: 'DOCUMENTS', recursive: true});
        });
    }

    function shareSheet (fileName) {
        var blob = sjrFiles[fileName];
        if (!blob) { return 'error'; }
        var old = document.getElementById('mjshare');
        if (old) { old.remove(); }
        var file = null;
        try { file = new File([blob], fileName, {type: 'application/zip'}); } catch (e) { /* old browser */ }
        var inApp = !!(appPlugin('Filesystem') && appPlugin('Share'));
        var canShare = inApp || !!(file && navigator.share && navigator.canShare &&
            navigator.canShare({files: [file]}));
        var wrap = document.createElement('div');
        wrap.id = 'mjshare';
        wrap.style.cssText = 'position:fixed;inset:0;z-index:99990;background:rgba(0,0,0,0.45);' +
            'display:flex;align-items:center;justify-content:center;font-family:sans-serif';
        var box = document.createElement('div');
        box.style.cssText = 'background:#fff;border-radius:16px;padding:22px 26px;min-width:320px;' +
            'max-width:80vw;text-align:center;box-shadow:0 6px 24px rgba(0,0,0,0.35)';
        var title = document.createElement('div');
        title.textContent = 'さくひんを ファイルに しました';
        title.style.cssText = 'font-size:20px;font-weight:bold;color:#333';
        var fname = document.createElement('div');
        fname.textContent = fileName + '（' + Math.max(1, Math.round(blob.size / 1024)) + ' KB）';
        fname.style.cssText = 'font-size:14px;color:#666;margin:8px 0 18px;word-break:break-all';
        box.appendChild(title);
        box.appendChild(fname);
        function button (label, color, onclick) {
            var b = document.createElement('div');
            b.textContent = label;
            b.style.cssText = 'display:block;margin:10px auto 0;padding:12px 18px;border-radius:10px;' +
                'font-size:18px;color:#fff;cursor:pointer;user-select:none;background:' + color;
            b.onclick = onclick;
            box.appendChild(b);
            return b;
        }
        function close () { wrap.remove(); }
        if (inApp) {
            button('おくる（ドライブ・メール など）', '#28A5DA', function () {
                appShare(fileName, blob).then(close, function () { /* cancelled */ });
            });
            button('ファイルに ほぞん', '#4CAF50', function () {
                appSave(fileName, blob).then(function () {
                    fname.textContent = 'ほぞんしました：Documents／MiriseJunior／' + fileName;
                }, function (err) {
                    console.warn('save failed', err); // eslint-disable-line no-console
                    fname.textContent = 'ほぞんできませんでした。「おくる」から ドライブなどに ほぞんしてください。';
                });
            });
            button('とじる', '#9e9e9e', close);
            wrap.appendChild(box);
            wrap.onclick = function (e) { if (e.target === wrap) { close(); } };
            document.body.appendChild(wrap);
            return '1';
        }
        if (canShare) {
            button('おくる（AirDrop・ドライブ など）', '#28A5DA', function () {
                navigator.share({files: [file], title: fileName}).then(close, function () { /* cancelled */ });
            });
        }
        button('ファイルに ほぞん', '#4CAF50', function () {
            var url = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = url;
            a.download = fileName;
            document.body.appendChild(a);
            a.click();
            a.remove();
            nativeSetTimeout.call(window, function () { URL.revokeObjectURL(url); }, 60000);
        });
        button('とじる', '#9e9e9e', close);
        wrap.appendChild(box);
        wrap.onclick = function (e) { if (e.target === wrap) { close(); } };
        document.body.appendChild(wrap);
        return '1';
    }

    // ---- receiving ----
    var SOUND_TYPES = {wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', webm: 'audio/webm', ogg: 'audio/ogg'};
    function findByMD5 (table, md5name) {
        var rows = tableOf(table).rows;
        for (var i = 0; i < rows.length; i++) { if (rows[i].MD5 === md5name) { return true; } }
        return false;
    }
    function svgThumb (svgB64, w, h) {
        // Same box as IO.getThumbnail(svg, w, h, 120, 90): fit, centred.
        return new Promise(function (resolve) {
            var img = new Image();
            img.onload = function () {
                try {
                    var c = document.createElement('canvas');
                    c.width = 120;
                    c.height = 90;
                    var sw = Number(w) || img.width || 120;
                    var sh = Number(h) || img.height || 90;
                    var s = Math.min(120 / sw, 90 / sh);
                    var dw = sw * s;
                    var dh = sh * s;
                    c.getContext('2d').drawImage(img, (120 - dw) / 2, (90 - dh) / 2, dw, dh);
                    resolve(c.toDataURL('image/png').split(',')[1]);
                } catch (e) { resolve(null); }
            };
            img.onerror = function () { resolve(null); };
            img.src = 'data:image/svg+xml;base64,' + svgB64;
        });
    }
    function putMedia (name, b64) {
        if (media[name]) { return; }
        media[name] = b64;
        persistMediaSet(name, b64);
    }
    function asText (v) {
        return (v === undefined || v === null) ? null : (typeof v === 'string' ? v : JSON.stringify(v));
    }

    function importSjr (file) {
        return mediaReady.then(function () {
            return file.arrayBuffer();
        }).then(readZip).then(function (entries) {
            var dataEntry = null;
            entries.forEach(function (e) {
                if (/(^|\/)data\.json$/.test(e.name) && (!dataEntry || e.name.length < dataEntry.name.length)) { dataEntry = e; }
            });
            if (!dataEntry) { throw new Error('no project/data.json'); }
            var data = JSON.parse(new TextDecoder().decode(dataEntry.data));
            var json = typeof data.json === 'string' ? JSON.parse(data.json) : data.json;
            if (!json || !json.pages) { throw new Error('no pages in data.json'); }

            // Sprites by costume, for the character records.
            var sprites = {};
            json.pages.forEach(function (pg) {
                var page = json[pg] || {};
                (page.sprites || []).forEach(function (sid) {
                    var spr = page[sid];
                    if (spr && spr.md5) { sprites[spr.md5] = spr; }
                });
            });

            var version = (window.Settings && window.Settings.scratchJrVersion) || 'iOSv01';
            var thumbs = [];
            entries.forEach(function (e) {
                var parts = e.name.split('/');
                var fname = parts[parts.length - 1];
                var folder = parts.length > 1 ? parts[parts.length - 2] : '';
                var ext = (fname.split('.').pop() || '').toLowerCase();
                if (fname === 'data.json') { return; }
                if (folder === 'sounds' || SOUND_TYPES[ext] && folder !== 'characters' && folder !== 'backgrounds') {
                    if (!files[fname]) {
                        files[fname] = 'data:' + (SOUND_TYPES[ext] || 'audio/wav') + ';base64,' + bytesToB64(e.data);
                    }
                    return;
                }
                if (ext !== 'png' && ext !== 'svg' && ext !== 'jpg' && ext !== 'jpeg') { return; }
                var b64 = bytesToB64(e.data);
                putMedia(fname, b64);
                if (ext !== 'svg') { return; }
                var pngName = fname.replace(/\.svg$/i, '.png');
                if (folder === 'characters' && sprites[fname] && !findByMD5('usershapes', fname)) {
                    var spr = sprites[fname];
                    thumbs.push(svgThumb(b64, spr.w, spr.h).then(function (png) {
                        if (png) { putMedia(pngName, png); }
                        dbStmt(JSON.stringify({
                            stmt: 'insert into usershapes (scale, md5, altmd5, version, width, height, ext, name) values (?,?,?,?,?,?,?,?)',
                            values: [String(spr.scale), fname, pngName, version, String(spr.w), String(spr.h), 'svg',
                                String(spr.name || spr.id || '')]
                        }));
                    }));
                } else if (folder === 'backgrounds' && !findByMD5('userbkgs', fname)) {
                    thumbs.push(svgThumb(b64, 480, 360).then(function (png) {
                        if (png) { putMedia(pngName, png); }
                        dbStmt(JSON.stringify({
                            stmt: 'insert into userbkgs (md5, altmd5, version, width, height, ext) values (?,?,?,?,?,?)',
                            values: [fname, pngName, version, '480', '360', 'svg']
                        }));
                    }));
                }
            });
            saveJSON(FILES_KEY, files);
            return Promise.all(thumbs).then(function () {
                // Like receiveProject: a received project is a gift
                // (bow and ribbon on the home screen until opened).
                var id = dbStmt(JSON.stringify({
                    stmt: 'insert into projects (name, json, thumbnail, version, deleted, isgift, mtime) values (?,?,?,?,?,?,?)',
                    values: [String(data.name || 'project'), JSON.stringify(json), asText(data.thumbnail), version,
                        'NO', '1', String(Date.now())]
                }));
                return {id: id, name: String(data.name || '')};
            });
        });
    }

    // spa.js stops the previous screen's sounds and re-applies the
    // soundDone patch to each fresh ScratchAudio.
    // The app's own feedback sounds (ScratchAudio defaultSounds, served
    // from sounds/). A screen switch must let them finish: the button
    // that switches plays its tap and asks for the switch in the same
    // moment, and pausing it here cut it off after a few milliseconds -
    // heard or not depending on timing (teacher's report, 2026-12-09).
    var UI_SOUNDS = ['cut.wav', 'snap.wav', 'copy.wav', 'grab.wav', 'boing.wav', 'tap.wav',
        'keydown.wav', 'entertap.wav', 'exittap.wav', 'splash.wav'];
    function isUISound (k) {
        return UI_SOUNDS.indexOf(k) >= 0 && String(soundURLs[k] || '').indexOf('sounds/') === 0;
    }
    // Stops what the screen was playing (sound blocks, recordings);
    // feedback sounds are left to finish.
    function stopSounds () {
        Object.keys(soundEls).forEach(function (k) {
            if (isUISound(k)) { return; }
            try { soundEls[k].onended = null; soundEls[k].onerror = null; soundEls[k].pause(); } catch (e) { /* ignore */ }
        });
        if (rec && rec.playEl) { try { rec.playEl.pause(); } catch (e) { /* ignore */ } }
    }
    window.MiriseWebShim = {md5: md5, dbStmt: dbStmt, dbQuery: dbQuery, version: 1,
        patchSoundDone: patchSoundDone, stopSounds: stopSounds, importSjr: importSjr,
        inApp: IN_APP};
})();
