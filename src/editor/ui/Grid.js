///////////////////////////////
// Stage grid
//////////////////////////////

import ScratchJr from '../ScratchJr';
import Events from '../../utils/Events';
import Localization from '../../utils/Localization';
import {gn, scaleMultiplier, isTablet, newDiv, setProps, newP, newCanvas} from '../../utils/lib';

let width = 482;
let height = 362;
let size = 24;
let hidden = true;
// Mirise Junior: in relative mode the numbering counts cells from
// the active sprite (its cell is 0, no signs, both directions).
let relative = false;
let lastRelCell = '';
// After a run the circles keep showing how far it went for a moment
// before the numbering moves to the new cell.
const REL_HOLD_MS = 1000;
let relRan = false;
let relStoppedAt = 0;

export default class Grid {
    static get size () {
        return size;
    }

    static get hidden () {
        return hidden;
    }

    static get relative () {
        return relative;
    }

    // The grid button cycles: show absolute -> show relative -> hide.
    static cycle () {
        if (hidden) {
            relative = false;
            Grid.hide(false);
            Grid.renumber();
            Grid.updateCursor();
        } else if (!relative) {
            relative = true;
            Grid.renumber();
            Grid.updateCursor();
        } else {
            relative = false;
            Grid.renumber();
            Grid.hide(true);
        }
    }

    // The active sprite's cell: x is 0-based from the left (0..19),
    // y is 0-based from the bottom (0..14). Null without a sprite.
    static spriteCell () {
        if (!ScratchJr.stage.currentPage || !ScratchJr.getSprite()) {
            return null;
        }
        var spr = gn(ScratchJr.stage.currentPage.currentSpriteName);
        if (!spr || !spr.owner) {
            return null;
        }
        var obj = spr.owner;
        var numX = Math.round((obj.xcoor + (size / 2)) / size);
        var numY = Math.round((obj.ycoor - (size / 2)) / size);
        return {
            x: Math.max(0, Math.min(19, numX - 1)),
            y: Math.max(0, Math.min(14, 14 - numY))
        };
    }

    // Rewrite the row and column numbers for the current mode.
    static renumber () {
        var cell = relative ? Grid.spriteCell() : null;
        var row = gn('rownum');
        if (row) {
            var i = 0;
            for (var ri = 0; ri < row.childElementCount; ri++) {
                var rdiv = row.childNodes[ri];
                if (rdiv.getAttribute('class') === 'circle') {
                    continue; // the x cursor lives in the row too
                }
                var p = rdiv.childNodes[0];
                if (p) {
                    p.textContent = Localization.localize('GRID_NUMBER', {
                        N: cell ? Math.abs(i - cell.x) : (i + 1)
                    });
                }
                i++;
            }
        }
        var col = gn('colnum');
        if (col) {
            var j = 0;
            for (var cj = 0; cj < col.childElementCount; cj++) {
                var cdiv = col.childNodes[cj];
                if (cdiv.getAttribute('class') === 'circle') {
                    continue; // the y cursor lives in the column too
                }
                var py = cdiv.childNodes[0];
                if (py) {
                    py.textContent = Localization.localize('GRID_NUMBER', {
                        N: cell ? Math.abs(j - cell.y) : (j + 1)
                    });
                }
                j++;
            }
        }
        lastRelCell = cell ? (cell.x + ',' + cell.y) : '';
    }

    static init (div) {
        var w = div.offsetWidth;
        var h = div.offsetHeight;
        var grid = newDiv(div, 0, 0, width, height, {
            position: 'absolute',
            zIndex: ScratchJr.layerTop
        });
        Grid.setScaleAndPosition(grid, scaleMultiplier, 47, 75, width, height);
        grid.setAttribute('id', 'livegrid');
        Grid.drawLines(grid, width, height);
        Grid.createNumbering(w, h);
        Grid.createCursor();
        Grid.createYcursor();
        Grid.createXcursor();
    }

    static setScaleAndPosition (grid, scale, x, y, w, h) {
        setProps(grid.style, {
            webkitTransform: 'translate(' + (-w / 2) + 'px, ' + (-h / 2) + 'px) ' +
                'scale(' + scale + ') ' +
                'translate(' + (w / 2 + x) + 'px, ' + (h / 2 + y) + 'px)'
        });
    }

    static drawLines (grid, w, h) {
        var cnv = newCanvas(grid, 0, 0, w, h, {
            position: 'absolute'
        });
        cnv.style.opacity = 0.5;
        var ctx = cnv.getContext('2d');
        ctx.strokeStyle = '#B3B3B3';
        ctx.lineWidth = 1;
        var dx = size;
        // vertical
        for (var i = 0; i < 480 / size; i++) {
            ctx.moveTo(dx, 0);
            ctx.lineTo(dx, 360);
            ctx.stroke();
            dx += size;
        }
        var dy = size;
        // horizontal
        for (i = 0; i < 360 / size; i++) {
            ctx.moveTo(0, dy);
            ctx.lineTo(480, dy);
            ctx.stroke();
            dy += size;
        }
        if (isTablet) {
            cnv.ontouchstart = function (evt) {
                ScratchJr.stage.mouseDown(evt);
            };
        } else {
            cnv.onmousedown = function (evt) {
                ScratchJr.stage.mouseDown(evt);
            };
        }
    }

    static createNumbering (w, h) {
        var row = newDiv(gn('stageframe'), 0, 0, w - 46 - 30, 24, {
            position: 'absolute',
            zIndex: ScratchJr.layerTop
        });
        row.setAttribute('id', 'rownum');
        Grid.setScaleAndPosition(row, scaleMultiplier, 46 - 24, 75 + height, w - 46 - 30, 24);
        var offset = size;
        var dx = offset;
        for (var i = 0; i < 480 / offset; i++) {
            var num = newDiv(row, dx, 0, size, size, {
                position: 'absolute',
                zIndex: 10
            });
            var p = newP(num, Localization.localize('GRID_NUMBER', {
                N: (i + 1)
            }), {});
            p.setAttribute('class', 'stylelabel');
            dx += offset;
        }
        var column = newDiv(gn('stageframe'), 0, 0, 24, h + 24, {
            position: 'absolute',
            zIndex: ScratchJr.layerTop
        });
        column.setAttribute('id', 'colnum');
        Grid.setScaleAndPosition(column, scaleMultiplier, 46 - 24, 74 + 1, 24, h + 24);
        var dy = 360 - offset;
        for (var j = 0; j < 360 / offset; j++) {
            var numj = newDiv(column, 0, dy, size, size, {
                position: 'absolute',
                zIndex: 10
            });
            var py = newP(numj, Localization.localize('GRID_NUMBER', {
                N: j + 1
            }), {});
            py.setAttribute('class', 'stylelabel');
            dy -= offset;
        }
    }

    static createYcursor () {
        var num = newDiv(gn('colnum'), 0, 0, size, size, {
            position: 'absolute',
            zIndex: 20
        });
        num.setAttribute('class', 'circle');
        num.style.background = '#6a99c1';
        num.setAttribute('id', 'ycursor');
        var p = newP(num, 15, {});
        p.setAttribute('class', 'circlenum');
    }

    static createXcursor () {
        var num = newDiv(gn('rownum'), size, 0, size, size, {
            position: 'absolute',
            zIndex: 20
        });
        num.setAttribute('class', 'circle');
        num.style.background = '#6a99c1';
        num.setAttribute('id', 'xcursor');
        var p = newP(num, 1, {});
        p.setAttribute('class', 'circlenum');
    }

    static createCursor () {
        var gc = newDiv(gn('livegrid'), 0, 0, size + 2, size + 2, {
            position: 'absolute',
            zIndex: ScratchJr.layerAboveBottom
        });
        gc.setAttribute('id', 'circlenum');
        var cnv = newCanvas(gc, 0, 0, size + 2, size + 2, {
            position: 'absolute'
        });
        if (isTablet) {
            cnv.ontouchstart = function (evt) {
                Grid.mouseDownOnCursor(evt);
            };
        } else {
            cnv.onmousedown = function (evt) {
                Grid.mouseDownOnCursor(evt);
            };
        }
        var ctx = cnv.getContext('2d');
        ctx.globalAlpha = 0.5;
        ctx.fillStyle = '#28A5DA';
        ctx.strokeStyle = '#656e73';
        ctx.lineWidth = 3;
        ctx.strokeRect(3, 3, size - 6, size - 6);
        ctx.fillRect(3, 3, size - 6, size - 6);
        if (isTablet) {
            gc.ontouchstart = Grid.mouseDownOnCursor;
        } else {
            gc.onmousedown = Grid.mouseDownOnCursor;
        }
    }

    static mouseDownOnCursor (e) {
        e.preventDefault();
        e.stopPropagation();
        var pt = ScratchJr.stage.getStagePt(e);
        var spr = ScratchJr.getSprite();
        ScratchJr.stage.initialPoint = {
            x: pt.x,
            y: pt.y
        };
        Events.dragthumbnail = spr.div;
        Events.clearEvents();
        if (!ScratchJr.inFullscreen && spr) {
            Events.holdit(spr.div, ScratchJr.stage.startShaking);
        }
        ScratchJr.stage.setEvents();
    }

    static updateCursor () {
        if (hidden) {
            return;
        }
        if (ScratchJr.inFullscreen) {
            return;
        }
        if (!ScratchJr.stage.currentPage) {
            return;
        }
        if (!ScratchJr.getSprite()) {
            gn('circlenum').style.visibility = 'hidden';
            gn('xcursor').style.visibility = 'hidden';
            gn('ycursor').style.visibility = 'hidden';
            return;
        }
        var spr = gn(ScratchJr.stage.currentPage.currentSpriteName);
        if (!spr) {
            return;
        }
        var obj = spr.owner;
        var c = gn('circlenum');
        if (!c) {
            return;
        }
        var dx = obj.xcoor + size / 2;
        var dy = obj.ycoor - size / 2;
        gn('xcursor').style.visibility = 'visible';
        gn('ycursor').style.visibility = 'visible';
        gn('circlenum').style.visibility = 'visible';
        Grid.setCursorsValues(dx, dy);
        // The numbering follows the sprite - once the program has
        // stopped: while blocks are moving it the numbers stay put, so
        // children count from where it started (teacher's request,
        // 2026-12-09). After a run the circles show the distance for
        // REL_HOLD_MS, then the numbering moves; a move by hand
        // renumbers at once.
        var cell = relative ? Grid.spriteCell() : null;
        if (relative && ScratchJr.runtime) {
            if (!ScratchJr.runtime.inactive()) {
                relRan = true;
                relStoppedAt = 0;
            } else {
                var key = cell ? (cell.x + ',' + cell.y) : '';
                if (key === lastRelCell) {
                    relRan = false;
                    relStoppedAt = 0;
                } else if (!relRan) {
                    Grid.renumber();
                } else {
                    var now = Date.now();
                    if (!relStoppedAt) {
                        relStoppedAt = now;
                    }
                    if ((now - relStoppedAt) >= REL_HOLD_MS) {
                        relRan = false;
                        relStoppedAt = 0;
                        Grid.renumber();
                    }
                }
            }
        }
        // Write the cursor numbers from the mode directly.
        // setCursorsValues skips its own write when the circle has
        // not moved (its y guard compares against the circle's own
        // offset), so after a mode switch the other mode's number
        // would stay on the y cursor until the sprite moves.
        // In relative mode the circles count the cells from where
        // the numbering's 0 is - so during a run they count up as
        // the character moves, and read 0 once it is renumbered
        // (teacher's request, 2026-12-09).
        var numX = Math.round(dx / size);
        var numY = Math.round(dy / size);
        var relX = 0;
        var relY = 0;
        if (relative && cell && lastRelCell) {
            var base = lastRelCell.split(',');
            relX = Math.abs(cell.x - Number(base[0]));
            relY = Math.abs(cell.y - Number(base[1]));
        }
        if (gn('xcursor').childNodes[0]) {
            gn('xcursor').childNodes[0].textContent = Localization.localize('GRID_NUMBER', {
                N: relative ? relX : numX
            });
        }
        if (gn('ycursor').childNodes[0]) {
            gn('ycursor').childNodes[0].textContent = Localization.localize('GRID_NUMBER', {
                N: relative ? relY : (15 - numY)
            });
        }
    }

    static setCursorsValues (dx, dy) {
        var c = gn('circlenum');
        var numX = Math.round(dx / size);
        var numY = Math.round(dy / size);
        if (c.offsetLeft != (numX * 24)) {
            var xc = gn('xcursor');
            var xstate = ((numX < 1) || (numX > 20)) ? 'hidden' : 'visible';
            setProps(xc.style, {
                position: 'absolute',
                left: (numX * 24) + 'px',
                visibility: xstate
            });
            xc.childNodes[0].textContent = Localization.localize('GRID_NUMBER', {
                N: numX
            });
        }
        if (c.offsetTop != (numY * 24)) {
            var yc = gn('ycursor');
            var ystate = ((numY < 0) || (numY > 14)) ? 'hidden' : 'visible';
            setProps(yc.style, {
                position: 'absolute',
                top: (numY * 24) + 'px',
                visibility: ystate
            });
            yc.childNodes[0].textContent = Localization.localize('GRID_NUMBER', {
                N: 15 - numY
            });
        }
        setProps(c.style, {
            position: 'absolute',
            top: (numY * 24) + 'px',
            left: ((numX - 1) * 24) + 'px'
        });
    }

    static hide (b) {
        hidden = b;
        var mystate = hidden ? 'hidden' : 'visible';
        gn('livegrid').style.visibility = mystate;
        gn('rownum').style.visibility = mystate;
        gn('colnum').style.visibility = mystate;
        if (ScratchJr.stage.currentPage) {
            mystate = !ScratchJr.getSprite() ? 'hidden' : mystate;
        }
        gn('circlenum').style.visibility = mystate;
        gn('xcursor').style.visibility = mystate;
        gn('ycursor').style.visibility = mystate;
    }
}
