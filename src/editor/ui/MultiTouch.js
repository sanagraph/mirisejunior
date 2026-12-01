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
 * Stage 1: contexts are per-pointer, but only one pickup (lifted stack)
 * is active at a time — Scripts.dragList and the insertion caret are
 * still per-pane singletons. Simultaneous pickups arrive in stage 2.
 */

import ScratchJr from '../ScratchJr';
import ScriptsPane from './ScriptsPane';
import {gn, localx, localy, scaleMultiplier, hit3DRect} from '../../utils/lib';

const contexts = new Map(); // pointerId -> drag context
let installed = false;

function activePickup () {
    for (const ctx of contexts.values()) {
        if (ctx.picked) {
            return ctx;
        }
    }
    return null;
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
        var pt = {
            x: localx(scEl, e.clientX),
            y: localy(scEl, e.clientY)
        };
        for (var i = scEl.childElementCount - 1; i > -1; i--) {
            var ths = scEl.childNodes[i];
            if (!ths.owner || ths.owner.isCaret) {
                continue;
            }
            if (!hit3DRect(ths, pt)) {
                continue;
            }
            contexts.set(e.pointerId, {
                multiTouch: true,
                pointerId: e.pointerId,
                thumbnail: ths,
                canvas: null,
                dragList: null,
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

    static onMove (e) {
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
            var other = activePickup();
            if (other && other !== ctx) {
                // Stage 1: one pickup at a time. This pointer stays a
                // pending tap until the other drag drops.
                return;
            }
            ScriptsPane.prepareToDrag(e, ctx);
            if (!ctx.canvas) {
                return;
            }
            ctx.picked = true;
        }
        ScriptsPane.draggingBlock(e, ctx);
        ctx.mousex = e.clientX;
        ctx.mousey = e.clientY;
    }

    static onUp (e) {
        var ctx = contexts.get(e.pointerId);
        if (!ctx) {
            return;
        }
        contexts.delete(e.pointerId);
        if (!ctx.picked) {
            // A tap on a block runs its strip (legacy click behaviour).
            if (e.type === 'pointerup') {
                ScriptsPane.runBlock(e, ctx.thumbnail);
            }
            return;
        }
        ScriptsPane.dropBlock(e, ctx.canvas, ctx);
    }
}
