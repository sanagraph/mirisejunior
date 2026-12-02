/*
 * Mirise Junior — scripts pane zoom (Phase 3, stage 4).
 *
 * The zoom is a CSS transform on the scripts container only:
 * translate + scale with transform-origin 0 0. Script data always
 * stays at 1x; only the rendering and the pointer conversions
 * (lib.js localx/localy, which read the rendered geometry) know
 * about the scale. Everything inside the container - the per-sprite
 * script layers, their own pan transforms, the Scroll clamping -
 * keeps working in unscaled local units, untouched.
 *
 * The range mirrors Antmarch's scripts-area zoom: 0.6 to 1.6.
 * Pinch zooms continuously inside it (MultiTouch drives apply());
 * the content point under the gesture midpoint stays put, so
 * moving both fingers together pans.
 */

import {gn, elementScale} from '../../utils/lib';

const MIN = 0.6;
const MAX = 1.6;

export default class ScriptsZoom {
    static get min () {
        return MIN;
    }

    static get max () {
        return MAX;
    }

    // The pane's current on-screen scale (1 when unzoomed).
    static scale () {
        return elementScale(gn('scriptscontainer'));
    }

    /* Set the zoom to z (clamped), keeping the content point under
       the client point (midX, midY) fixed on screen. Returns the
       applied scale. */
    static apply (z, midX, midY) {
        var container = gn('scriptscontainer');
        if (!container || !container.offsetWidth) {
            return 1;
        }
        var rect = container.getBoundingClientRect();
        var zNow = rect.width / container.offsetWidth;
        if (!(zNow > 0)) {
            zNow = 1;
        }
        var cx = (midX - rect.left) / zNow;
        var cy = (midY - rect.top) / zNow;
        z = Math.max(MIN, Math.min(MAX, z));
        var mtx = new WebKitCSSMatrix(window.getComputedStyle(container).webkitTransform);
        var tx = (mtx.m41 || 0) + ((midX - (z * cx)) - rect.left);
        var ty = (mtx.m42 || 0) + ((midY - (z * cy)) - rect.top);
        container.style.transformOrigin = '0 0';
        container.style.webkitTransform = 'translate3d(' + tx + 'px,' + ty + 'px, 0) scale(' + z + ')';
        return z;
    }

    // Back to 100% with no offset.
    static reset () {
        var container = gn('scriptscontainer');
        if (container) {
            container.style.webkitTransform = '';
        }
    }
}
