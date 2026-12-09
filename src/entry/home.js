import {gn, gotoPage} from '../utils/lib';
import ScratchAudio from '../utils/ScratchAudio';
import Localization from '../utils/Localization';
import OS from '../tablet/OS';
import Lobby from '../lobby/Lobby';

export function homeMain () {
    gn('logotab').onclick = homeGoBack;
    homeStrings();
    OS.getsettings(doNext);
    function doNext (str) {
        var list = str.split(',');
        OS.path = list[1] == '0' ? list[0] + '/' : undefined;
        Lobby.appinit(window.Settings.scratchJrVersion);
    }
}

function homeGoBack () {
    // Mirise Junior: the logo sounds like the house buttons
    // (teacher's request, 2026-12-09; upstream is silent here).
    ScratchAudio.sndFX('keydown.wav');
    gotoPage('index.html?back=yes');
}

function homeStrings () {
    gn('abouttab-text').textContent = Localization.localize('ABOUT_SCRATCHJR');
    gn('interfacetab-text').textContent = Localization.localize('INTERFACE_GUIDE');
    gn('painttab-text').textContent = Localization.localize('PAINT_EDITOR_GUIDE');
    gn('blockstab-text').textContent = Localization.localize('BLOCKS_GUIDE');
}
