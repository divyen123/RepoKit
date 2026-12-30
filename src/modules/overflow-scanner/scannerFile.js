import scanner from '../../../apps/cli/repokit-scan.mjs?raw';
import devices from '../../core/page/devices.js?raw';
import changes from '../../core/page/scanChanges.js?raw';
import aside from '../../page/aside.js?raw';
import overflow from '../../page/overflow.js?raw';

/** The command-line scanner as one file that needs nothing else. */
export function scannerFile() {
  const plain = (text) => text.replace(/\r\n/g, '\n').replace(/^import \{[^}]*\} from '\.[^']*';\n/gm, '').replace(/^export (?=const|function)/gm, '');
  return scanner.replace(/\r\n/g, '\n').replace(/^import \{[^}]*\} from '\.\.\/\.\.\/src[^']*';\n/gm, '').replace('// The checks are the same as in the web app.\n', () => `${plain(devices)}\n${plain(changes)}\n${plain(aside)}\n${plain(overflow)}\n`);
}
