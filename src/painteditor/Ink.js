import ClipperLib from './clipper-lib';
import {gn, getIdFor} from '../utils/lib';

/*
 * Ink: freehand strokes as filled outline shapes (PLAN_paint_ink_20261202).
 *
 * A stroke drawn with the path tool becomes a closed outline <path> with
 * fill = the pen colour, no stroke, and data-ink="line". Same-colour ink
 * shapes that touch are unioned into one, unless another colour lies on
 * top of the older shape (then the z-order would change, so they are
 * left alone). The geometry is ported from the paint-lab prototype,
 * which was written for this app and measured on a real Android tablet;
 * Clipper does the polygon work (see clipper-lib.js, Boost license).
 *
 * Coordinates: layer1 user units in the DOM, integer units of 1/100
 * inside Clipper. Path data written by this module uses only M/L/z so
 * SVG2Canvas (stage rendering, thumbnails, hit tests) reads it back
 * exactly; holes are opposite-wound subpaths, which the canvas fills
 * correctly with the default nonzero rule, so no fill-rule is set.
 */

const C = ClipperLib;
const S = 100;
const CT = C.ClipType;
const NZ = C.PolyFillType.pftNonZero;
const SVGNS = 'http://www.w3.org/2000/svg';

const sub = (a, b) => ({x: a.x - b.x, y: a.y - b.y});
const add = (a, b) => ({x: a.x + b.x, y: a.y + b.y});
const mul = (a, k) => ({x: a.x * k, y: a.y * k});
const len = (a) => Math.hypot(a.x, a.y);
const dot = (a, b) => a.x * b.x + a.y * b.y;
const unit = (a) => {
    const l = len(a);
    return l ? mul(a, 1 / l) : {x: 0, y: 0};
};

export default class Ink {
    /* Eraser stroke width (workspace units), the value the
       prototype was tested with. It does not follow the pen size
       selector: an eraser should stay chunky. */
    static get eraserWidth () {
        return 16;
    }

    /* ---------------- Clipper helpers (from the prototype) ---------------- */

    static bool (op, a, b) {
        const c = new C.Clipper();
        const r = new C.Paths();
        c.AddPaths(a, C.PolyType.ptSubject, true);
        if (b && b.length) {
            c.AddPaths(b, C.PolyType.ptClip, true);
        }
        c.Execute(op, r, NZ, NZ);
        return r;
    }

    static tidy (p) {
        return C.Clipper.CleanPolygons(p, 2).filter(q => q.length > 2);
    }

    static box (p) {
        let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
        for (const q of p) {
            for (const v of q) {
                if (v.X < a) a = v.X;
                if (v.Y < b) b = v.Y;
                if (v.X > c) c = v.X;
                if (v.Y > d) d = v.Y;
            }
        }
        return [a, b, c, d];
    }

    static near (a, b) {
        return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
    }

    static hits (a, b) {
        return Ink.near(Ink.box(a), Ink.box(b)) &&
            Ink.bool(CT.ctIntersection, a, b).length > 0;
    }

    static tree (op, a, b) {
        const c = new C.Clipper();
        const t = new C.PolyTree();
        c.AddPaths(a, C.PolyType.ptSubject, true);
        if (b && b.length) {
            c.AddPaths(b, C.PolyType.ptClip, true);
        }
        c.Execute(op, t, NZ, NZ);
        return t;
    }

    static area (p) {
        return Math.abs(p.reduce((s, q) => s + C.Clipper.Area(q), 0)) / S / S;
    }

    /* Is the integer point v inside the polygon list? A point on the
       boundary counts as inside; holes toggle, as Clipper reports
       each contour separately. */
    static inside (p, v) {
        let n = 0;
        for (const q of p) {
            const r = C.Clipper.PointInPolygon(v, q);
            if (r < 0) {
                return true;
            }
            n += r;
        }
        return n % 2 === 1;
    }

    static grow (p, d) {
        const o = new C.ClipperOffset(2, 5);
        const r = new C.Paths();
        o.AddPaths(p, C.JoinType.jtRound, C.EndType.etClosedPolygon);
        o.Execute(r, d * S);
        return r;
    }

    static outline (line, w) {
        const o = new C.ClipperOffset(2, 5);
        const r = new C.Paths();
        o.AddPath(line.map(p => new C.IntPoint(Math.round(p.x * S), Math.round(p.y * S))),
            C.JoinType.jtRound, C.EndType.etOpenRound);
        o.Execute(r, w / 2 * S);
        return Ink.tidy(r);
    }

    /* Path data for a polygon list. Lowercase z only: SVG2Canvas
       isCloseDPath recognises nothing else. Numbers are rounded to
       2 decimals by toFixed and never use exponent notation. */
    static dAttr (p) {
        return p.map(q => 'M' + q.map(v =>
            +(v.X / S).toFixed(2) + ' ' + +(v.Y / S).toFixed(2)).join('L') + 'z').join('');
    }

    /* ---------------- line correction: "as the finger drew it" ---------------- */

    /* Light touch: average neighbours only, and leave real corners alone.
       Ported verbatim from the prototype's fitLight. */
    static fitLight (src, gap, times) {
        let p = [src[0]];
        for (const v of src) {
            if (len(sub(v, p[p.length - 1])) >= gap) {
                p.push(v);
            }
        }
        const end = src[src.length - 1];
        if (len(sub(end, p[p.length - 1])) > .01) {
            p.push(end);
        }
        if (p.length < 3) {
            return p;
        }
        const keep = p.map((v, i) => {
            if (!i || i === p.length - 1) {
                return true;
            }
            let a = i, b = i;
            while (a > 0 && len(sub(p[a], v)) < 5) a--;
            while (b < p.length - 1 && len(sub(p[b], v)) < 5) b++;
            return dot(unit(sub(p[a], v)), unit(sub(p[b], v))) > -.35;
        });
        for (let t = 0; t < times; t++) {
            p = p.map((v, i) => keep[i] ? v : mul(add(add(p[i - 1], mul(v, 2)), p[i + 1]), .25));
        }
        const out = [p[0]];
        for (let i = 0; i < p.length - 1; i++) {
            const a = p[i], b = p[i + 1];
            const pre = keep[i] ? a : p[i - 1];
            const post = keep[i + 1] ? b : p[i + 2] || b;
            const d = len(sub(b, a));
            const n = Math.min(12, Math.max(1, Math.ceil(d / 1.5)));
            for (let k = 1; k <= n; k++) {
                const t = k / n, t2 = t * t, t3 = t2 * t;
                const m1 = mul(sub(b, pre), .5), m2 = mul(sub(post, a), .5);
                out.push(add(add(mul(a, 2 * t3 - 3 * t2 + 1), mul(m1, t3 - 2 * t2 + t)),
                    add(mul(b, -2 * t3 + 3 * t2), mul(m2, t3 - t2))));
            }
        }
        return out;
    }

    /* ---------------- reading existing ink elements ---------------- */

    /* Parse an M/L/z-only path into subpaths of {x, y}. Returns null for
       anything else (curves etc.), which this module never produces;
       such an element is simply left out of merging. */
    static subpaths (d) {
        if (!d || /[^0-9eE.\-+,\sMLZmlz]/.test(d)) {
            // a command letter other than M, L or Z is present
            return null;
        }
        const out = [];
        const chunks = d.split(/M/);
        for (let i = 0; i < chunks.length; i++) {
            const nums = chunks[i].replace(/z/gi, ' ').split(/[L,\s]+/)
                .filter(t => t.length > 0).map(Number);
            if (nums.length < 4 || nums.some(isNaN)) {
                continue;
            }
            const pts = [];
            for (let j = 0; j + 1 < nums.length; j += 2) {
                pts.push({x: nums[j], y: nums[j + 1]});
            }
            if (pts.length > 2) {
                out.push(pts);
            }
        }
        return out.length ? out : null;
    }

    /* An element's polygons in layer1 coordinates (its own transform,
       e.g. from being moved, is applied). Null when unreadable. */
    static polygonsOf (el) {
        const subs = Ink.subpaths(el.getAttribute('d'));
        if (!subs) {
            return null;
        }
        let m = null;
        try {
            // getTransformToElement is gone from current browsers;
            // compose the same matrix from the two CTMs (both are
            // relative to the shared SVG viewport, so the layer's
            // inverse brings the element's into layer coordinates).
            const elCtm = el.getCTM();
            const layerCtm = gn('layer1').getCTM();
            if (elCtm && layerCtm) {
                m = layerCtm.inverse().multiply(elCtm);
            }
        } catch (e) {
            m = null;
        }
        return subs.map(pts => pts.map(p => {
            let x = p.x, y = p.y;
            if (m) {
                x = m.a * p.x + m.c * p.y + m.e;
                y = m.b * p.x + m.d * p.y + m.f;
            }
            return new C.IntPoint(Math.round(x * S), Math.round(y * S));
        }));
    }

    /* Would unioning the shape at kids[idx] change what is seen?
       Joining lifts the merged shape to the front of layer1, so it is
       allowed only when nothing else lies over the older shape. */
    static covered (kids, idx, ep, color) {
        for (let j = idx + 1; j < kids.length; j++) {
            const o = kids[j];
            if (o.getAttribute('data-ink') == 'line' &&
                (o.getAttribute('fill') || '').toLowerCase() == color.toLowerCase()) {
                continue; // a same-colour ink line: a merge candidate itself
            }
            const op = (o.getAttribute('data-ink')) ? Ink.polygonsOf(o) : null;
            if (op) {
                if (Ink.hits(ep, op)) {
                    return true;
                }
            } else {
                let r = null;
                try {
                    r = o.getBBox();
                } catch (e) {
                    r = null;
                }
                if (r && Ink.near(Ink.box(ep),
                    [r.x * S, r.y * S, (r.x + r.width) * S, (r.y + r.height) * S])) {
                    return true;
                }
            }
        }
        return false;
    }

    /* ---------------- finishing a stroke ---------------- */

    /* Turn the in-progress polyline into an ink path: fit the points,
       outline them at the pen width, union with same-colour ink lines
       that are not covered, and put the result on top of layer1.
       The polyline is always removed. Returns the new element, or
       null when the stroke left nothing drawable. */
    static finishStroke (shape) {
        const pts = [];
        const list = shape.points;
        for (let i = 0; i < list.numberOfItems; i++) {
            const p = list.getItem(i);
            pts.push({x: p.x, y: p.y});
        }
        const color = shape.getAttribute('stroke');
        const width = parseFloat(shape.getAttribute('stroke-width')) || 0;
        if (shape.parentNode) {
            shape.parentNode.removeChild(shape);
        }
        if (pts.length < 2 || !color || !(width > 0)) {
            return null;
        }
        const poly = Ink.outline(Ink.fitLight(pts, 0.6, 1), width);
        if (!poly.length) {
            return null;
        }
        return Ink.commit(poly, color);
    }

    /* A tap with the pen (no drag) leaves a round dot of the pen's
       width at the tap point. The in-progress polyline is removed;
       the dot goes through the same union as a stroke, so a dot on
       the end of a same-colour line joins it. Returns the element,
       or null when nothing could be drawn. */
    static tapDot (shape) {
        const list = shape.points;
        const color = shape.getAttribute('stroke');
        const width = parseFloat(shape.getAttribute('stroke-width')) || 0;
        const p0 = (list && list.numberOfItems > 0) ? list.getItem(0) : null;
        if (shape.parentNode) {
            shape.parentNode.removeChild(shape);
        }
        if (!p0 || !color || !(width > 0)) {
            return null;
        }
        const poly = Ink.disc(p0.x, p0.y, width / 2);
        if (!poly.length) {
            return null;
        }
        return Ink.commit(poly, color);
    }

    /* A disc as one tidy polygon set, centred at (cx, cy). */
    static disc (cx, cy, r) {
        const seg = 20;
        const pts = [];
        for (let k = 0; k < seg; k++) {
            const a = (k / seg) * Math.PI * 2;
            pts.push(new C.IntPoint(
                Math.round((cx + r * Math.cos(a)) * S),
                Math.round((cy + r * Math.sin(a)) * S)));
        }
        return Ink.tidy([pts]);
    }

    /* ---------------- eraser ---------------- */

    /* The separate pieces of a boolean result tree: each top-level
       node is one island (its contour plus its holes); islands
       nested inside a hole come out as their own pieces too.
       Slivers of 0.5 square units or less are dropped. */
    static islands (t) {
        const out = [];
        const walk = (n) => {
            n.Childs().forEach((k) => {
                const g = [k.Contour()];
                k.Childs().forEach((h) => {
                    g.push(h.Contour());
                    walk(h);
                });
                out.push(g);
            });
        };
        walk(t);
        return out.map((g) => Ink.tidy(g)).filter((g) => g.length && (Ink.area(g) > 0.5));
    }

    /* Erase with the stroke drawn as a preview polyline (shape is
       always removed). The stroke - a disc for a tap - is
       subtracted from the ink lines and fills that are direct
       children of layer1; a shape cut in two becomes two elements
       in its place. Nothing else is touched: not the background,
       not fixed artwork, not grouped shapes, not legacy stroked
       lines. Returns true when at least one shape changed. */
    static eraseStroke (shape) {
        if (!shape) {
            return false;
        }
        const list = shape.points;
        const width = parseFloat(shape.getAttribute('stroke-width')) || Ink.eraserWidth;
        const pts = [];
        if (list) {
            for (let i = 0; i < list.numberOfItems; i++) {
                const p = list.getItem(i);
                pts.push({x: p.x, y: p.y});
            }
        }
        if (shape.parentNode) {
            shape.parentNode.removeChild(shape);
        }
        if (!pts.length) {
            return false;
        }
        const poly = (pts.length < 2) ?
            Ink.disc(pts[0].x, pts[0].y, width / 2) :
            Ink.outline(Ink.fitLight(pts, 1, 1), width);
        if (!poly.length) {
            return false;
        }
        const layer = gn('layer1');
        const kids = [];
        for (let i = 0; i < layer.childNodes.length; i++) {
            kids.push(layer.childNodes[i]);
        }
        let changed = false;
        kids.forEach((el) => {
            const kind = el.getAttribute && el.getAttribute('data-ink');
            if ((kind != 'line') && (kind != 'fill')) {
                return;
            }
            const ep = Ink.polygonsOf(el);
            if (!ep || !Ink.hits(ep, poly)) {
                return;
            }
            const fill = el.getAttribute('fill');
            Ink.islands(Ink.tree(CT.ctDifference, ep, poly)).forEach((g) => {
                const p = document.createElementNS(SVGNS, 'path');
                p.setAttribute('d', Ink.dAttr(g));
                p.setAttribute('fill', fill);
                p.setAttribute('data-ink', kind);
                p.setAttribute('id', getIdFor('path'));
                layer.insertBefore(p, el);
            });
            layer.removeChild(el);
            changed = true;
        });
        return changed;
    }

    /* Union a finished polygon with the same-colour ink lines it
       touches (unless covered), then add it on top of layer1 as a
       data-ink="line" path. Returns the new element, or null when
       the union left nothing. */
    static commit (poly, color) {
        const layer = gn('layer1');
        let again = true;
        while (again) {
            again = false;
            const kids = [];
            for (let i = 0; i < layer.childElementCount; i++) {
                kids.push(layer.childNodes[i]);
            }
            for (let k = kids.length - 1; k >= 0; k--) {
                const el = kids[k];
                if (el.getAttribute('data-ink') != 'line') {
                    continue;
                }
                if ((el.getAttribute('fill') || '').toLowerCase() != color.toLowerCase()) {
                    continue;
                }
                const ep = Ink.polygonsOf(el);
                if (!ep || !Ink.hits(ep, poly)) {
                    continue;
                }
                if (Ink.covered(kids, k, ep, color)) {
                    continue;
                }
                poly = Ink.tidy(Ink.bool(CT.ctUnion, ep, poly));
                layer.removeChild(el);
                again = true;
                break;
            }
        }
        if (!poly.length) {
            return null;
        }
        const path = document.createElementNS(SVGNS, 'path');
        path.setAttribute('d', Ink.dAttr(poly));
        path.setAttribute('fill', color);
        path.setAttribute('data-ink', 'line');
        path.setAttribute('id', getIdFor('path'));
        layer.appendChild(path);
        return path;
    }

    /* ---------------- hole fill (the paint bucket on empty space) ---------------- */

    /* Fill the smallest area enclosed by ink lines around the tap
       point pt (layer1 coordinates) with the given colour, as a
       data-ink="fill" path widened a little (0.4) so its rim tucks
       under the lines. The fill is placed above anything that
       already surrounds the hole completely and below the inner
       artwork, so details drawn inside stay visible. When the hole
       is already filled, that fill is recoloured instead. Returns
       true when the tap was handled; false means the caller should
       fall back to the ordinary bucket behaviour. Ported from the
       prototype's fillOn. */
    static bucketFill (pt, color) {
        const layer = gn('layer1');
        const v = new C.IntPoint(Math.round(pt.x * S), Math.round(pt.y * S));
        const items = [];
        for (let i = 0; i < layer.childElementCount; i++) {
            const el = layer.childNodes[i];
            const kind = el.getAttribute('data-ink');
            if (kind != 'line' && kind != 'fill') {
                continue;
            }
            const p = Ink.polygonsOf(el);
            if (p) {
                items.push({el: el, kind: kind, p: p});
            }
        }
        const lines = items.filter(s => s.kind == 'line');
        for (let i = 0; i < lines.length; i++) {
            if (Ink.inside(lines[i].p, v)) {
                return false; // the tap is on a line, not in a hole
            }
        }
        const inkP = [];
        lines.forEach(s => {
            for (let i = 0; i < s.p.length; i++) {
                inkP.push(s.p[i]);
            }
        });
        let hole = null;
        if (inkP.length) {
            const walk = (n) => {
                for (const k of n.Childs()) {
                    if (k.IsHole() && C.Clipper.PointInPolygon(v, k.Contour()) !== 0) {
                        const h = [k.Contour().slice().reverse()];
                        if (!hole || Ink.area(h) < Ink.area(hole)) {
                            hole = h;
                        }
                    }
                    walk(k);
                }
            };
            walk(Ink.tree(CT.ctUnion, inkP));
        }
        if (!hole) {
            return false;
        }
        const p = Ink.tidy(Ink.grow(hole, 0.4));
        if (!p.length) {
            return false;
        }
        let topFill = null;
        items.forEach(s => {
            if (s.kind == 'fill' && Ink.inside(s.p, v)) {
                topFill = s;
            }
        });
        if (topFill && Math.abs(Ink.area(topFill.p) - Ink.area(p)) < Ink.area(p) * 0.05) {
            topFill.el.setAttribute('fill', color); // same hole: recolour
            return true;
        }
        let at = 0;
        items.forEach((s, i) => {
            if (s.kind == 'fill' &&
                Ink.area(Ink.bool(CT.ctDifference, hole, s.p)) < Ink.area(hole) * 0.02) {
                at = i + 1; // above fills that surround the hole completely
            }
        });
        if (!at) {
            at = items.findIndex(s => Ink.hits(s.p, p));
            if (at < 0) {
                at = items.length;
            }
        }
        const path = document.createElementNS(SVGNS, 'path');
        path.setAttribute('d', Ink.dAttr(p));
        path.setAttribute('fill', color);
        path.setAttribute('data-ink', 'fill');
        path.setAttribute('id', getIdFor('path'));
        if (at >= items.length) {
            layer.appendChild(path);
        } else {
            layer.insertBefore(path, items[at].el);
        }
        return true;
    }

    /* The bucket tapped an ink fill that ink lines cut into parts:
       overlay just the tapped part with the new colour (the
       prototype's fillOn behaviour) instead of recolouring the
       whole fill. The overlay is a new data-ink="fill" placed right
       above the tapped fill, widened 0.4 like bucketFill so its rim
       tucks under the dividing lines. Returns true when handled;
       false (the fill is not really divided, or is unreadable)
       means the caller recolours the whole fill as before. */
    static bucketDivide (fillEl, pt, color) {
        const layer = gn('layer1');
        const v = new C.IntPoint(Math.round(pt.x * S), Math.round(pt.y * S));
        const fp = Ink.polygonsOf(fillEl);
        if (!fp || !Ink.inside(fp, v)) {
            return false;
        }
        const lineP = [];
        for (let i = 0; i < layer.childElementCount; i++) {
            const el = layer.childNodes[i];
            if (el === fillEl || el.getAttribute('data-ink') != 'line') {
                continue;
            }
            const p = Ink.polygonsOf(el);
            if (p) {
                for (let j = 0; j < p.length; j++) {
                    lineP.push(p[j]);
                }
            }
        }
        if (!lineP.length) {
            return false;
        }
        const parts = Ink.islands(Ink.tree(CT.ctDifference, fp, lineP));
        if (parts.length < 2) {
            return false;
        }
        let mine = null;
        for (let i = 0; i < parts.length; i++) {
            if (Ink.inside(parts[i], v)) {
                mine = parts[i];
                break;
            }
        }
        if (!mine) {
            return false;
        }
        const p = Ink.tidy(Ink.grow(mine, 0.4));
        if (!p.length) {
            return false;
        }
        const path = document.createElementNS(SVGNS, 'path');
        path.setAttribute('d', Ink.dAttr(p));
        path.setAttribute('fill', color);
        path.setAttribute('data-ink', 'fill');
        path.setAttribute('id', getIdFor('path'));
        layer.insertBefore(path, fillEl.nextSibling);
        return true;
    }
}
