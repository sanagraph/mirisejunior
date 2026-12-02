/*
 * Mirise Junior — multi-touch drags for the scripts pane (Phase 3).
 *
 * Independent module. Touch/pen pointers that land on a block in the
 * active sprite's scripts pane are routed here, one drag context per
 * pointerId, instead of the legacy single-drag path (Events.startDrag).
 * Mouse input, the palette, thumbnails and every other area keep the
 * legacy path untouched; Scripts.scriptsMouseDown checks
 * MultiTouch.touchActive() and stays out of claimed touches.
 *
 * The context mirrors the Events drag contract: a drag starts after the
 * pointer moves past a threshold, then ScriptsPane.pickBlock /
 * draggingBlock / dropBlock run with this context instead of the
 * Events globals. A tap (no drag) runs the strip, as before.
 *
 * Stage 2: several stacks can be held and moved at once. The pane
 * still owns a single insertion caret and dragList slot; both follow
 * whichever drag is being processed (the caret is swapped per drag in
 * ScriptsPane.blockFeedback, and a dropping drag refreshes its caret
 * and dragList before ScriptsPane.dropBlock runs).
 *
 * Stage 3: while a stack is held, a second finger works on it, as in
 * Antmarch. Pressing a held block and moving splits the stack there
 * (ScriptsPane.pickSplitBlock); tapping a held block drops the tail
 * from that block in place (head tap drops the whole stack); tapping
 * a block of another strip attaches the held stack right after it;
 * tapping empty space near a seam attaches the held stack there.
 *
 * Stage 4: two fingers on empty pane space pinch-zoom the pane
 * (ScriptsZoom), Antmarch's rule - a finger on a block is always a
 * block drag, and while a stack is held the second finger belongs
 * to stage 3, never to the pinch. Both pinch fingers are inert for
 * dragging until they lift; when one lifts, the other stays inert
 * too (the pane's one-finger pan is the legacy background drag,
 * which the pinch cancels when it starts). "Pane space" is the
 * whole scripts frame (#scripts), not the zoom container: zoomed
 * out, the container shrinks inside the frame, and a pinch that
 * starts on the frame outside it must still count. A double-tap
 * on empty pane space is the one-gesture way back to 100%
 * (ScriptsZoom.reset).
 */

import ScratchJr from '../ScratchJr';
import ScriptsPane from './ScriptsPane';
import ScriptsZoom from './ScriptsZoom';
import Events from '../../utils/Events';
import {gn, localx, localy, scaleMultiplier, hit3DRect} from '../../utils/lib';

const contexts = new Map(); // pointerId -> drag context
const panePointers = new Map(); // pointerId -> {x, y}: touches down in the pane
let pinch = null; // {pointers: Map, startDist, startZ} while pinching
let lastEmptyTap = null; // {time, x, y}: for the double-tap reset
let installed = false;

function firstPicked () {
    for (const ctx of contexts.values()) {
        if (ctx.picked) {
            return ctx;
        }
    }
    return null;
}

function rectHit (el, x, y) {
    var r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

// Which held stack's block is at this point, if any (topmost first).
function ghostHit (x, y) {
    var picked = [];
    for (const ctx of contexts.values()) {
        if (ctx.picked) {
            picked.push(ctx);
        }
    }
    for (var c = picked.length - 1; c >= 0; c--) {
        var list = picked[c].dragList || [];
        for (var i = list.length - 1; i >= 0; i--) {
            if (list[i].div && rectHit(list[i].div, x, y)) {
                return {ctx: picked[c], block: list[i], index: i};
            }
        }
    }
    return null;
}

// The topmost strip div at this pointer, or null when the pointer
// is on empty pane space (or outside the active script).
function blockHit (e) {
    var scEl = ScratchJr.getActiveScript();
    if (!scEl || !scEl.owner || !e.target || !scEl.contains(e.target)) {
        return null;
    }
    var pt = {
        x: localx(scEl, e.clientX),
        y: localy(scEl, e.clientY)
    };
    for (var i = scEl.childElementCount - 1; i > -1; i--) {
        var ths = scEl.childNodes[i];
        if (!ths.owner || ths.owner.isCaret) {
            continue;
        }
        if (hit3DRect(ths, pt)) {
            return ths;
        }
    }
    return null;
}

function fakeEvent (x, y) {
    return {
        clientX: x,
        clientY: y,
        preventDefault: function () {}
    };
}

// A held drag finished programmatically (tap actions): its pointer
// is still down, but from here on it must be inert.
function consume (ctx) {
    contexts.delete(ctx.pointerId);
    ctx.picked = false;
    ctx.consumed = true;
}

export default class MultiTouch {
    static install () {
        if (installed) {
            return;
        }
        installed = true;
        window.addEventListener('pointerdown', MultiTouch.onDown, true);
        window.addEventListener('pointermove', MultiTouch.onMove, true);
        window.addEventListener('pointerup', MultiTouch.onUp, true);
        window.addEventListener('pointercancel', MultiTouch.onUp, true);
        // Pointer Events need touch-action: none or the browser takes
        // the gesture over (scroll/zoom) and cancels the pointer.
        var container = gn('scriptscontainer');
        if (container) {
            container.style.touchAction = 'none';
        }
        var frame = gn('scripts');
        if (frame) {
            frame.style.touchAction = 'none';
        }
    }

    // True while any touch/pen pointer is claimed by this layer. The
    // legacy scriptsMouseDown must not also start a drag for it.
    static touchActive () {
        return contexts.size > 0;
    }

    static onDown (e) {
        if (e.pointerType === 'mouse' || contexts.has(e.pointerId)) {
            return;
        }
        if (ScratchJr.onHold) {
            return;
        }
        // The pane region is the scripts frame, not the zoom
        // container: the container is what the zoom shrinks, so at
        // 0.6 most of the visible pane is frame, not container.
        var frame = gn('scripts');
        if (frame && e.target && frame.contains(e.target)) {
            panePointers.set(e.pointerId, {x: e.clientX, y: e.clientY});
        }
        if (pinch) {
            // A third finger during a pinch does nothing.
            e.preventDefault();
            return;
        }
        var held = firstPicked();
        if (!held && panePointers.size === 1 && panePointers.has(e.pointerId) &&
            !blockHit(e)) {
            // A tap on empty pane space: a second one close in time
            // and place is the way back to 100%.
            var now = Date.now();
            if (lastEmptyTap && now - lastEmptyTap.time < 400 &&
                Math.hypot(e.clientX - lastEmptyTap.x, e.clientY - lastEmptyTap.y) < 48) {
                lastEmptyTap = null;
                if (ScriptsZoom.scale() !== 1) {
                    ScriptsZoom.reset();
                    e.preventDefault();
                    return;
                }
            } else {
                lastEmptyTap = {time: now, x: e.clientX, y: e.clientY};
            }
        }
        if (!held && panePointers.size === 2) {
            // Pinch-zoom (stage 4) starts only when BOTH fingers
            // are on empty pane space, Antmarch's rule: a finger on
            // a block is a block drag (two of those are stage 2's
            // simultaneous drags), and during a held drag the
            // second finger belongs to stage 3. The first finger
            // has no context when it is on empty space; the legacy
            // background pan it may have started is stopped, and
            // both fingers stay inert for dragging until they lift.
            var otherId = null;
            for (const id of panePointers.keys()) {
                if (id !== e.pointerId) {
                    otherId = id;
                }
            }
            if (!contexts.has(otherId) && !blockHit(e)) {
                Events.clearEvents();
                var a = panePointers.get(otherId);
                var b = panePointers.get(e.pointerId);
                pinch = {
                    pointers: new Map([[otherId, a], [e.pointerId, b]]),
                    startDist: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)),
                    startZ: ScriptsZoom.scale()
                };
                e.preventDefault();
                return;
            }
        }
        if (held) {
            // A press on a held stack: split / tap-detach candidate.
            var g = ghostHit(e.clientX, e.clientY);
            if (g) {
                contexts.set(e.pointerId, {
                    multiTouch: true,
                    pointerId: e.pointerId,
                    kind: 'ghost',
                    heldCtx: g.ctx,
                    splitBlock: g.block,
                    splitIndex: g.index,
                    thumbnail: null,
                    canvas: null,
                    dragList: null,
                    caret: null,
                    picked: false,
                    startx: e.clientX,
                    starty: e.clientY,
                    mousex: e.clientX,
                    mousey: e.clientY
                });
                e.preventDefault();
                return;
            }
        }
        var scEl = ScratchJr.getActiveScript();
        if (!scEl || !scEl.owner || !e.target || !scEl.contains(e.target)) {
            return;
        }
        // Taps on a block argument (the H3 field) edit the argument;
        // leave them to the legacy path, as scriptsMouseDown does.
        var t = e.target;
        if (t.nodeName === 'H3' || (t.firstChild && t.firstChild.nodeName === 'H3')) {
            return;
        }
        ScratchJr.clearSelection();
        ScratchJr.unfocus(e);
        var ths = blockHit(e);
        if (ths) {
            contexts.set(e.pointerId, {
                multiTouch: true,
                pointerId: e.pointerId,
                thumbnail: ths,
                attachHeld: held || null,
                canvas: null,
                dragList: null,
                caret: null,
                picked: false,
                startx: e.clientX,
                starty: e.clientY,
                mousex: e.clientX,
                mousey: e.clientY
            });
            e.preventDefault();
            return;
        }
        if (held) {
            // Empty space in the pane while holding: tap-attach candidate.
            contexts.set(e.pointerId, {
                multiTouch: true,
                pointerId: e.pointerId,
                kind: 'empty',
                attachHeld: held,
                thumbnail: null,
                canvas: null,
                dragList: null,
                caret: null,
                picked: false,
                startx: e.clientX,
                starty: e.clientY,
                mousex: e.clientX,
                mousey: e.clientY
            });
            e.preventDefault();
        }
    }

    static onMove (e) {
        if (pinch && pinch.pointers.has(e.pointerId)) {
            e.preventDefault();
            var pt = pinch.pointers.get(e.pointerId);
            pt.x = e.clientX;
            pt.y = e.clientY;
            var pts = [...pinch.pointers.values()];
            var dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
            ScriptsZoom.apply(pinch.startZ * dist / pinch.startDist,
                (pts[0].x + pts[1].x) / 2, (pts[0].y + pts[1].y) / 2);
            return;
        }
        var ctx = contexts.get(e.pointerId);
        if (!ctx) {
            return;
        }
        e.preventDefault();
        if (!ctx.picked) {
            var dx = e.clientX - ctx.startx;
            var dy = e.clientY - ctx.starty;
            if (Math.sqrt(dx * dx + dy * dy) < 10 * scaleMultiplier) {
                return;
            }
            if (ctx.kind === 'empty') {
                // Moved without a target: the tap candidate is void.
                contexts.delete(e.pointerId);
                return;
            }
            if (ctx.kind === 'ghost') {
                // Split the held stack at the pressed block. Revalidate
                // the index: the held list may have changed meanwhile.
                var k = (ctx.heldCtx.picked && ctx.heldCtx.dragList) ?
                    ctx.heldCtx.dragList.indexOf(ctx.splitBlock) : -1;
                if (k <= 0) {
                    contexts.delete(e.pointerId);
                    return;
                }
                ctx.splitIndex = k;
                ScriptsPane.pickSplitBlock(e, ctx);
                if (!ctx.picked) {
                    return;
                }
            } else {
                ScriptsPane.prepareToDrag(e, ctx);
                if (!ctx.canvas) {
                    return;
                }
                ctx.picked = true;
            }
        }
        ScriptsPane.draggingBlock(e, ctx);
        ctx.mousex = e.clientX;
        ctx.mousey = e.clientY;
    }

    static onUp (e) {
        panePointers.delete(e.pointerId);
        if (pinch && pinch.pointers.has(e.pointerId)) {
            // The pinch ends; the remaining finger stays inert
            // until it lifts (its drag context was cancelled when
            // the pinch began).
            pinch = null;
            return;
        }
        var ctx = contexts.get(e.pointerId);
        if (!ctx) {
            return;
        }
        contexts.delete(e.pointerId);
        if (!ctx.picked) {
            if (e.type !== 'pointerup') {
                return;
            }
            if (ctx.kind === 'ghost') {
                MultiTouch.tapDetach(ctx, e);
                return;
            }
            if (ctx.kind === 'empty') {
                if (ctx.attachHeld && ctx.attachHeld.picked) {
                    MultiTouch.tapAttachAt(ctx.attachHeld, ctx.startx, ctx.starty);
                }
                return;
            }
            if (ctx.attachHeld && ctx.attachHeld.picked && ctx.thumbnail) {
                // A tap on another strip while holding: attach to it.
                MultiTouch.tapAttach(ctx.attachHeld, ctx.thumbnail.owner);
                return;
            }
            // A tap on a block runs its strip (legacy click behaviour).
            if (ctx.thumbnail) {
                ScriptsPane.runBlock(e, ctx.thumbnail);
            }
            return;
        }
        // Another drag may have used the pane's caret last; refresh this
        // drag's insertion point at the drop position before dropping.
        ScriptsPane.blockFeedback(ctx.canvas.left, ctx.canvas.top, e, ctx);
        ScriptsPane.dropBlock(e, ctx.canvas, ctx);
    }

    // Drop a held stack where it floats now (its own pointer stays
    // down but becomes inert).
    static finishHeld (held, e) {
        ScriptsPane.blockFeedback(held.canvas.left, held.canvas.top, e, held);
        ScriptsPane.dropBlock(e, held.canvas, held);
        consume(held);
    }

    // Second-finger tap on the held stack itself: the head tap drops
    // the whole stack in place; a later block drops the tail from
    // that block in place, and the rest stays held.
    static tapDetach (ctx, e) {
        var held = ctx.heldCtx;
        if (!held || !held.picked || !held.dragList) {
            return;
        }
        var k = held.dragList.indexOf(ctx.splitBlock);
        if (k < 0) {
            return;
        }
        if (k === 0) {
            MultiTouch.finishHeld(held, e);
            return;
        }
        var seg = {
            multiTouch: true,
            pointerId: -1,
            kind: 'ghost',
            heldCtx: held,
            splitBlock: ctx.splitBlock,
            splitIndex: k,
            thumbnail: null,
            canvas: null,
            dragList: null,
            caret: null,
            picked: false,
            startx: e.clientX,
            starty: e.clientY,
            mousex: e.clientX,
            mousey: e.clientY
        };
        ScriptsPane.pickSplitBlock(e, seg);
        if (!seg.picked) {
            return;
        }
        ScriptsPane.blockFeedback(seg.canvas.left, seg.canvas.top, e, seg);
        ScriptsPane.dropBlock(e, seg.canvas, seg);
    }

    // Second-finger tap on a block of another strip: attach the held
    // stack right after that block. Hat and end blocks take no attach
    // (Antmarch rule). The stack is moved to the insertion point and
    // dropped through the normal path, but only when the insertion
    // caret really lands after the tapped block; otherwise the stack
    // is put back and stays held.
    static tapAttach (held, b) {
        if (!held || !held.picked || !b || b.aStart || b.anEnd) {
            return;
        }
        var canvas = held.canvas;
        var dr = Events.dragDiv.getBoundingClientRect();
        var r = b.div.getBoundingClientRect();
        var ox = canvas.left;
        var oy = canvas.top;
        Events.move3D(canvas, (r.right - dr.left - 6) - ox, (r.top - dr.top) - oy);
        var fe = fakeEvent(r.left + r.width / 2, r.top + r.height / 2);
        ScriptsPane.blockFeedback(canvas.left, canvas.top, fe, held);
        var sc = ScratchJr.getActiveScript().owner;
        if (sc.flowCaret && sc.flowCaret.prev === b) {
            ScriptsPane.dropBlock(fe, canvas, held);
            consume(held);
        } else {
            Events.move3D(canvas, ox - canvas.left, oy - canvas.top);
        }
    }

    // Second-finger tap on empty space: attach the held stack at the
    // seam nearest the tap, if any; otherwise leave it held.
    static tapAttachAt (held, x, y) {
        if (!held || !held.picked) {
            return;
        }
        var canvas = held.canvas;
        var dr = Events.dragDiv.getBoundingClientRect();
        var ox = canvas.left;
        var oy = canvas.top;
        Events.move3D(canvas, (x - dr.left) - ox, (y - dr.top) - oy);
        var fe = fakeEvent(x, y);
        ScriptsPane.blockFeedback(canvas.left, canvas.top, fe, held);
        var sc = ScratchJr.getActiveScript().owner;
        var caret = sc.flowCaret;
        if (caret && (caret.prev || caret.next || caret.inside)) {
            ScriptsPane.dropBlock(fe, canvas, held);
            consume(held);
        } else {
            Events.move3D(canvas, ox - canvas.left, oy - canvas.top);
        }
    }
}
