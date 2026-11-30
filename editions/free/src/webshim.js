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
        }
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
    var MEDIA_KEY = 'mirisejr.webmedia.v1';
    var FILES_KEY = 'mirisejr.webfiles.v1';
    var media = loadJSON(MEDIA_KEY, {});
    var mediaSessions = {};
    var files = loadJSON(FILES_KEY, {});

    function setMedia (base64, ext) {
        var name = md5(base64) + '.' + ext;
        media[name] = base64;
        saveJSON(MEDIA_KEY, media);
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
        soundURLs[name] = url;
        return name + ',1';
    }
    function playSound (name) {
        var url = soundURLs[name] || name;
        try {
            var el = soundEls[name] || new Audio(url);
            soundEls[name] = el;
            el.currentTime = 0;
            el.onended = function () {
                if (window.ScratchAudio) {
                    window.ScratchAudio.soundDone(name);
                }
            };
            var p = el.play();
            if (p && p.catch) {
                p.catch(function () {});
            }
        } catch (e) {}
        return 'ok';
    }

    // ---------------- method dispatch ----------------
    function handle (method, params) {
        switch (method) {
        case 'database_stmt':
            return dbStmt(params[0]);
        case 'database_query':
            return dbQuery(params[0]);
        case 'io_getsettings':
            return 'web,1,0,0';
        case 'io_getmd5':
            return md5(params[0]);
        case 'io_setmedia':
            return setMedia(params[0], params[1]);
        case 'io_setmedianame':
            media[params[1] + '.' + params[2]] = params[0];
            saveJSON(MEDIA_KEY, media);
            return params[1] + '.' + params[2];
        case 'io_getmedialen': {
            var data = media[params[0]] || '';
            mediaSessions[params[1]] = data;
            return String(data.length);
        }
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
            delete media[params[0]];
            delete files[params[0]];
            saveJSON(MEDIA_KEY, media);
            saveJSON(FILES_KEY, files);
            return 'ok';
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
        case 'scratchjr_cameracheck':
            return 0;
        case 'deviceName':
            return 'Web';
        case 'createZipForProject':
            return params[2];
        default:
            // recordsound_*, scratchjr_*feed/camera, analytics*, hideSplash,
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
            if (window.iOS && window.iOS.resolve) {
                window.iOS.resolve(msg.id, result);
            }
        }
    };

    // Exposed for unit tests and debugging.
    window.MiriseWebShim = {md5: md5, dbStmt: dbStmt, dbQuery: dbQuery, version: 1};
})();
