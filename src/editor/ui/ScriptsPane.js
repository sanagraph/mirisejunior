
import ScratchJr from '../ScratchJr';
import Project from './Project';
import Thumbs from './Thumbs';
import Palette from './Palette';
import Undo from './Undo';
import Events from '../../utils/Events';
import Scroll from './Scroll';
import Menu from '../blocks/Menu';
import ScratchAudio from '../../utils/ScratchAudio';
import MultiTouch from './MultiTouch';
import ScriptsZoom from './ScriptsZoom';
import {gn, localx, localy, newHTML, isTablet, elementScale,
    globalx, globaly, setCanvasSize, getDocumentHeight, frame} from '../../utils/lib';

let scroll = undefined;
let watermark;

export default class ScriptsPane {
    static get scroll () {
        return scroll;
    }

    static get watermark () {
        return watermark;
    }

    static createScripts (parent) {
        var div = newHTML('div', 'scripts', parent);
        div.setAttribute('id', 'scripts');
        watermark = newHTML('div', 'watermark', div);
        var h = Math.max(getDocumentHeight(), frame.offsetHeight);
        setCanvasSize(div, div.offsetWidth, h - div.offsetTop);
        scroll = new Scroll(div, 'scriptscontainer', div.offsetWidth,
            h - div.offsetTop, ScratchJr.getActiveScript, ScratchJr.getBlocks);
        MultiTouch.install(); // Mirise Junior: multi-touch scripts pane
    }

    static setActiveScript (sprname) {
        var currentsc = gn(sprname + '_scripts');
        if (!currentsc) {
            // Sprite not found
            return;
        }
        ScratchJr.stage.currentPage.setCurrentSprite(gn(sprname).owner);
        currentsc.owner.activate();
        currentsc.parentNode.ontouchstart = function (evt) {
            currentsc.owner.scriptsMouseDown(evt);
        };
        currentsc.parentNode.onmousedown = function (evt) {
            currentsc.owner.scriptsMouseDown(evt);
        };
        scroll.update();
    }

    static runBlock (e, div) {
        e.preventDefault();
        e.stopPropagation();
        var b = div.owner.findFirst();
        //	if (b.aStart) b = b.next;
        if (!b) {
            return;
        }
        ScratchJr.runtime.addRunScript(ScratchJr.getSprite(), b);
        ScratchJr.startCurrentPageStrips(['ontouch']);
        ScratchJr.userStart = true;
    }

    static prepareToDrag (e, ctx) {
        e.preventDefault();
        var pt = Events.getTargetPoint(e);
        ScriptsPane.pickBlock(pt.x, pt.y, e, ctx);
    }

    // ctx is a Mirise Junior MultiTouch drag context; when it is absent
    // the legacy Events globals are used, exactly as before.
    static pickBlock (x, y, e, ctx) {
        ctx = (ctx && ctx.multiTouch) ? ctx : null;
        if (!ScratchJr.runtime.inactive()) {
            ScratchJr.stopStrips();
        }
        ScriptsPane.cleanCarets();
        ScratchJr.unfocus(e);
        var sc = ScratchJr.getActiveScript().owner;
        var thumbnail = ctx ? ctx.thumbnail : Events.dragthumbnail;
        sc.dragList = sc.findGroup(thumbnail.owner);
        if (ctx) {
            ctx.dragList = sc.dragList;
        }
        sc.flowCaret = null;
        var sy = thumbnail.parentNode.scrollTop;
        var sx = thumbnail.parentNode.scrollLeft;
        if (ctx) {
            ctx.mousex = x;
            ctx.mousey = y;
        } else {
            Events.dragmousex = x;
            Events.dragmousey = y;
        }
        var lpt = {
            x: localx(thumbnail.parentNode, x),
            y: localy(thumbnail.parentNode, y)
        };
        // The grab offset (pointer minus block origin) is in the
        // pane's local units; on screen it is multiplied by the
        // pane's zoom, so scale it before mixing it with the
        // pointer's client coordinates. At zoom 1 this is the
        // original formula.
        var zs = elementScale(thumbnail.parentNode);
        var mx = (ctx ? ctx.mousex : Events.dragmousex) - globalx(Events.dragDiv) - ((lpt.x - thumbnail.left) * zs);
        var my = (ctx ? ctx.mousey : Events.dragmousey) - globaly(Events.dragDiv) - ((lpt.y - thumbnail.top) * zs);
        var mtx = new WebKitCSSMatrix(window.getComputedStyle(thumbnail).webkitTransform);
        my -= sy;
        mx -= sx;
        var canvas = thumbnail;
        if (ctx) {
            ctx.canvas = canvas;
        } else {
            Events.dragcanvas = canvas;
        }
        canvas.origin = 'scripts';
        canvas.startx = mtx.m41;
        canvas.starty = mtx.m42;
        if (!canvas.isReporter && canvas.parentNode) {
            canvas.parentNode.removeChild(canvas);
        }
        canvas.dragScale = (zs !== 1) ? zs : undefined;
        canvas.style.transformOrigin = '0 0';
        Events.move3D(canvas, mx, my);
        canvas.style.zIndex = ScratchJr.dragginLayer;
        Events.dragDiv.appendChild(canvas);
        var b = canvas.owner;
        b.detachBlock();
        //	b.lift();
        if (canvas.isReporter) {
            return;
        }
        ScratchJr.getActiveScript().owner.prepareCaret(b);
        if (ctx) {
            ctx.caret = sc.flowCaret;
        }
        for (var i = 1; i < sc.dragList.length; i++) {
            b = sc.dragList[i];
            var pos = new WebKitCSSMatrix(window.getComputedStyle(b.div).webkitTransform);
            var dx = pos.m41 - mtx.m41;
            var dy = pos.m42 - mtx.m42;
            b.moveBlock(dx, dy);
            //   b.lift();
            canvas.appendChild(b.div);
        }
    }

    // Mirise Junior stage 3: pick up the tail of a stack another drag
    // is holding, starting at ctx.splitBlock (ctx.heldCtx holds the
    // rest). The blocks already float in the drag layer as flat
    // children of the held canvas, positioned relative to it; rebase
    // them onto the drag layer (head) and the new canvas (followers)
    // so nothing moves on screen, and cut the chain at the split.
    static pickSplitBlock (e, ctx) {
        if (!ScratchJr.runtime.inactive()) {
            ScratchJr.stopStrips();
        }
        ScriptsPane.cleanCarets();
        ScratchJr.unfocus(e);
        var sc = ScratchJr.getActiveScript().owner;
        var held = ctx.heldCtx;
        var b = ctx.splitBlock;
        var list = sc.findGroup(b);
        held.dragList = held.dragList.slice(0, ctx.splitIndex);
        held.caretStale = true;
        ctx.dragList = list;
        sc.dragList = list;
        ctx.mousex = e.clientX;
        ctx.mousey = e.clientY;
        var canvas = b.div;
        ctx.canvas = canvas;
        canvas.origin = 'scripts';
        var hm = new WebKitCSSMatrix(window.getComputedStyle(held.canvas).webkitTransform);
        var bm = new WebKitCSSMatrix(window.getComputedStyle(canvas).webkitTransform);
        // The held stack is drawn at the pane's zoom (dragScale), so
        // the piece's offset inside it is scaled on screen.
        var hs = held.canvas.dragScale || 1;
        var hx = hm.m41 + (bm.m41 * hs);
        var hy = hm.m42 + (bm.m42 * hs);
        b.detachBlock();
        if (canvas.parentNode) {
            canvas.parentNode.removeChild(canvas);
        }
        Events.dragDiv.appendChild(canvas);
        canvas.left = hx;
        canvas.top = hy;
        Events.setDragScale(canvas, hs);
        canvas.startx = hx;
        canvas.starty = hy;
        canvas.style.zIndex = ScratchJr.dragginLayer;
        for (var i = 1; i < list.length; i++) {
            var f = list[i].div;
            var fm = new WebKitCSSMatrix(window.getComputedStyle(f).webkitTransform);
            var fx = fm.m41 - bm.m41;
            var fy = fm.m42 - bm.m42;
            if (f.parentNode) {
                f.parentNode.removeChild(f);
            }
            canvas.appendChild(f);
            f.style.webkitTransform = 'translate3d(' + fx + 'px,' + fy + 'px, 0)';
            f.left = fx;
            f.top = fy;
        }
        sc.prepareCaret(b);
        ctx.caret = sc.flowCaret;
        ctx.picked = true;
    }

    ////////////////////////////////////////////////
    //  Events MouseMove
    ////////////////////////////////////////////////

    // Note: the legacy Events path calls draggingBlock(e, dragcanvas) —
    // the second argument there is the dragged element, not a context.
    // Only an object marked multiTouch counts as a MultiTouch context.
    static draggingBlock (e, ctx) {
        e.preventDefault();
        var mt = (ctx && ctx.multiTouch) ? ctx : null;
        var pt = mt ? {x: e.clientX, y: e.clientY} : Events.getTargetPoint(e);
        var canvas = mt ? mt.canvas : Events.dragcanvas;
        var dx = pt.x - (mt ? mt.mousex : Events.dragmousex);
        var dy = pt.y - (mt ? mt.mousey : Events.dragmousey);
        Events.move3D(canvas, dx, dy);
        ScriptsPane.blockFeedback(canvas.left, canvas.top, e, mt);
    }

    static blockFeedback (dx, dy, e, ctx) {
        var mt = (ctx && ctx.multiTouch) ? ctx : null;
        var script = ScratchJr.getActiveScript().owner;
        if (mt) {
            if (mt.caretStale) {
                // This drag's stack changed under it (a split took its
                // tail): rebuild its caret for the new last block.
                // prepareCaret reads the Scripts dragList, so point it
                // at this drag's list first.
                script.removeCaret();
                script.dragList = mt.dragList;
                script.prepareCaret(mt.dragList[0]);
                mt.caret = script.flowCaret;
                mt.caretStale = false;
            }
            // The pane has a single active caret; it belongs to the
            // drag that moved most recently. Swap in this drag's caret
            // (created at pickup) when another drag used the pane last.
            if (script.flowCaret !== mt.caret) {
                script.removeCaret();
                script.flowCaret = mt.caret || null;
                if (mt.caret && !mt.caret.div.parentNode) {
                    script.sc.appendChild(mt.caret.div);
                }
            }
        }
        var dragList = mt ? mt.dragList : script.dragList;
        var limit = gn('palette').parentNode.offsetTop + gn('palette').parentNode.offsetHeight;
        var held = mt ? mt.canvas : Events.dragcanvas;
        var ycor = dy + (held.offsetHeight * (held.dragScale || 1));
        if (ycor < limit) {
            script.removeCaret();
        } else {
            script.removeCaret();
            script.insertCaret(dx, dy, mt ? mt.dragList : null);
        }
        var thumb;
        switch (Palette.getLandingPlace(dragList[0].div, e)) {
        case 'library':
            thumb = Palette.getHittedThumb(dragList[0].div, gn('spritecc'));
            if (thumb && (gn(thumb.owner).owner.type == ScratchJr.getSprite().type)) {
                Thumbs.quickHighlight(thumb);
            } else {
                thumb = undefined;
            }
            for (var i = 0; i < gn('spritecc').childElementCount; i++) {
                var spr = gn('spritecc').childNodes[i];
                if (spr.nodeName == 'FORM') {
                    continue;
                }
                if (thumb && (thumb.id != spr.id)) {
                    Thumbs.quickRestore(spr);
                }
            }
            break;
        default:
            ScriptsPane.removeLibCaret();
            break;
        }
    }


    ////////////////////////////////////////////////
    //  Events MouseUP
    ////////////////////////////////////////////////

    // Mirise Junior: a touch drag out of the palette, one per finger
    // (MultiTouch context, kind 'palette'). Palette.prepareForDrag
    // does the same for the single legacy drag. The new block takes
    // the pane's zoom at once; the grab point is scaled with it.
    static pickPaletteBlock (e, ctx) {
        var ths = ctx.thumbnail;
        if (!ths || !ths.owner) {
            return;
        }
        if (!ths.parentNode) { // the palette was redrawn meanwhile
            ths = Palette.getBlockNamed(ths.owner.blocktype);
            if (!ths) {
                return;
            }
        }
        if (!ScratchJr.runtime.inactive()) {
            ScratchJr.stopStrips();
        }
        ScratchAudio.sndFX('grab.wav');
        ScriptsPane.cleanCarets();
        var sc = ScratchJr.getActiveScript().owner;
        sc.flowCaret = null;
        var zs = ScriptsZoom.scale();
        var mx = ctx.startx - frame.offsetLeft - (localx(ths, ctx.startx) * zs);
        var my = ctx.starty - frame.offsetTop - (localy(ths, ctx.starty) * zs);
        var canvas = ths.owner.duplicateBlock(mx, my, sc.spr).div;
        Events.setDragScale(canvas, zs);
        canvas.style.zIndex = ScratchJr.dragginLayer;
        Events.dragDiv.appendChild(canvas);
        ctx.canvas = canvas;
        ctx.dragList = [canvas.owner];
        sc.dragList = ctx.dragList;
        sc.prepareCaret(canvas.owner);
        ctx.caret = sc.flowCaret;
        ctx.mousex = ctx.startx;
        ctx.mousey = ctx.starty;
        ctx.picked = true;
    }

    // The drop of a palette context (Palette.dropBlockFromPalette for
    // a MultiTouch drag): into the scripts, or gone.
    static dropPaletteBlock (e, ctx) {
        var el = ctx.canvas;
        var sc = ScratchJr.getActiveScript();
        sc.owner.dragList = ctx.dragList;
        if (Palette.getLandingPlace(el, e) == 'scripts') {
            ScriptsPane.blockDropped(sc, localx(sc, el.left), localy(sc, el.top), el);
            var spr = sc.owner.spr;
            Undo.record({
                action: 'scripts',
                where: spr.div.parentNode.owner.id,
                who: spr.id
            });
            ScratchJr.storyStart('Palette.dropBlockFromPalette');
        } else {
            sc.owner.deleteBlocks();
        }
        sc.owner.dragList = [];
    }

    // Put a held stack back into the pane exactly where it floats,
    // docked to nothing. Its finger is still down; liftHeld picks it
    // up again. Used to let another drag join it with the ordinary
    // docking rules (MultiTouch.joinHeld).
    static settleHeld (held) {
        var scEl = ScratchJr.getActiveScript();
        var head = held.canvas;
        var hx = localx(scEl, head.left);
        var hy = localy(scEl, head.top);
        if (head.parentNode) {
            head.parentNode.removeChild(head);
        }
        head.dragScale = undefined;
        head.style.zIndex = '';
        scEl.appendChild(head);
        head.owner.moveBlock(hx, hy);
        var list = held.dragList;
        for (var i = 1; i < list.length; i++) {
            var d = list[i].div;
            var fx = hx + (d.left || 0); // followers sit relative to the head
            var fy = hy + (d.top || 0);
            if (d.parentNode) {
                d.parentNode.removeChild(d);
            }
            scEl.appendChild(d);
            list[i].moveBlock(fx, fy);
        }
    }

    // Pick the strip that block b belongs to back up into a held
    // context, without moving it on screen (pickBlock, minus the
    // pointer).
    static liftHeld (held, b) {
        var scEl = ScratchJr.getActiveScript();
        var sc = scEl.owner;
        b = b.findFirst();
        var list = sc.findGroup(b);
        var head = b.div;
        var zs = elementScale(scEl);
        var hl = head.left;
        var ht = head.top;
        var rect = scEl.getBoundingClientRect();
        var dr = Events.dragDiv.getBoundingClientRect();
        head.startx = hl;
        head.starty = ht;
        head.origin = 'scripts';
        if (head.parentNode) {
            head.parentNode.removeChild(head);
        }
        Events.dragDiv.appendChild(head);
        head.left = rect.left + (scEl.clientLeft * zs) + (hl * zs) - dr.left;
        head.top = rect.top + (scEl.clientTop * zs) + (ht * zs) - dr.top;
        Events.setDragScale(head, zs);
        head.style.zIndex = ScratchJr.dragginLayer;
        for (var i = 1; i < list.length; i++) {
            var d = list[i].div;
            list[i].moveBlock(d.left - hl, d.top - ht);
            head.appendChild(d);
        }
        held.canvas = head;
        held.thumbnail = head;
        held.dragList = list;
        ScriptsPane.cleanCarets();
        sc.flowCaret = null;
        sc.dragList = list;
        sc.prepareCaret(b);
        held.caret = sc.flowCaret;
        held.caretStale = false;
    }

    static dropBlock (e, el, ctx) {
        ctx = (ctx && ctx.multiTouch) ? ctx : null;
        e.preventDefault();
        var sc = ScratchJr.getActiveScript();
        if (ctx) {
            // The pane-level drop helpers read the Scripts dragList;
            // point it at the stack that is actually dropping.
            sc.owner.dragList = ctx.dragList;
        }
        var spr = sc.owner.spr.id;
        var page = ScratchJr.stage.currentPage;
        switch (Palette.getLandingPlace(el, e)) {
        case 'scripts':
            var dx = localx(sc, el.left);
            var dy = localy(sc, el.top);
            ScriptsPane.blockDropped(sc, dx, dy, ctx ? ctx.canvas : undefined);
            break;
        case 'library':
            var thumb = Palette.getHittedThumb(el, gn('spritecc'));
            ScriptsPane.blockDropped(ScratchJr.getActiveScript(), el.startx, el.starty, ctx ? ctx.canvas : undefined);
            if (thumb && (gn(thumb.owner).owner.type == gn(page.currentSpriteName).owner.type)) {
                ScratchJr.storyStart('ScriptsPane.dropBlock:library');
                ScratchAudio.sndFX('copy.wav');
                Thumbs.quickHighlight(thumb);
                setTimeout(function () {
                    Thumbs.quickRestore(thumb);
                }, 300);
                sc = gn(thumb.owner + '_scripts').owner;
                var strip = Project.encodeStrip(el.owner);
                var firstblock = strip[0];
                var delta = sc.gettopblocks().length * 3;
                firstblock[2] = firstblock[2] + delta;
                firstblock[3] = firstblock[3] + delta;
                sc.recreateStrip(strip);
                spr = thumb.owner;
            }
            break;
        default:
            ScratchJr.getActiveScript().owner.deleteBlocks();
            scroll.adjustCanvas();
            scroll.refresh();
            scroll.fitToScreen();
            break;
        }
        Undo.record({
            action: 'scripts',
            where: page.id,
            who: spr
        });
        ScratchJr.getActiveScript().owner.dragList = [];
        if (ctx) {
            ctx.dragList = [];
        }
    }

    static blockDropped (sc, dx, dy, canvas) {
        var cv = canvas || Events.dragcanvas;
        cv.style.zIndex = '';
        var script = ScratchJr.getActiveScript().owner;
        ScriptsPane.cleanCarets();
        script.addBlockToScripts(cv, dx, dy);
        script.layout(cv.owner);
        if (sc.id == ScratchJr.getActiveScript().id) {
            scroll.adjustCanvas();
            scroll.refresh();
            scroll.bounceBack();
        }
    }

    static cleanCarets () {
        ScratchJr.getActiveScript().owner.removeCaret();
        ScriptsPane.removeLibCaret();
    }

    static removeLibCaret () {
        for (var i = 0; i < gn('spritecc').childElementCount; i++) {
            var spr = gn('spritecc').childNodes[i];
            if (spr.nodeName == 'FORM') {
                continue;
            }
            Thumbs.quickRestore(spr);
        }
    }

    //----------------------------------
    //  Drag Script Background
    //----------------------------------

    static dragBackground (e) {
        if (Menu.openMenu) {
            return;
        }
        if (isTablet && e.touches && (e.touches.length > 1)) {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
        var sc = ScratchJr.getActiveScript();
        sc.top = sc.offsetTop;
        sc.left = sc.offsetLeft;
        var pt = Events.getTargetPoint(e);
        Events.dragmousex = pt.x;
        Events.dragmousey = pt.y;
        Events.dragged = false;
        ScriptsPane.setDragBackgroundEvents(ScriptsPane.dragMove, ScriptsPane.dragEnd);
    }

    static setDragBackgroundEvents (fcnmove, fcnup) {
        if (isTablet) { // setDragBackgroundEvents
            window.ontouchmove = function (evt) {
                fcnmove(evt);
            };
            window.ontouchend = function (evt) {
                fcnup(evt);
            };
        } else {
            window.onmousemove = function (evt) {
                fcnmove(evt);
            };
            window.onmouseup = function (evt) {
                fcnup(evt);
            };
        }
    }

    static dragMove (e) {
        var pt = Events.getTargetPoint(e);
        if (!Events.dragged && (Events.distance(Events.dragmousex - pt.x, Events.dragmousey - pt.y) < 5)) {
            return;
        }
        Events.dragged = true;
        // Client deltas become pane-local deltas: divide by the
        // pane zoom so the content tracks the finger at any scale.
        var zs = elementScale(gn('scriptscontainer'));
        var dx = (pt.x - Events.dragmousex) / zs;
        var dy = (pt.y - Events.dragmousey) / zs;
        Events.dragmousex = pt.x;
        Events.dragmousey = pt.y;
        Events.move3D(ScratchJr.getActiveScript(), dx, dy);
        scroll.refresh();
        e.preventDefault();
    }

    static dragEnd (e) {
        Events.dragged = false;
        e.preventDefault();
        Events.clearEvents();
        scroll.bounceBack();
    }

    //////////////////////
    //
    //////////////////////

    static updateScriptsPageBlocks (list) {
        for (var j = 0; j < list.length; j++) {
            if (!gn(list[j] + '_scripts')) {
                continue;
            }
            var sc = gn(list[j] + '_scripts').owner;
            if (!sc) {
                continue;
            }
            var allblocks = sc.getBlocks();
            for (var i = 0; i < allblocks.length; i++) {
                allblocks[i].updateBlock();
            }
        }
    }
}
