// Putting the game on a device as a game of its own. Browsers that can do it in one press are asked to; for the others this says where the button is.
import { h } from './ui.js'; import { sfx } from './audio.js'; import { myKey } from './net.js';
const is = m => matchMedia(`(display-mode: ${m})`).matches, UA = navigator.userAgent, IOS = /iPhone|iPad|iPod/.test(UA) || /Macintosh/.test(UA) && navigator.maxTouchPoints > 1, ANDROID = /Android/.test(UA), FOX = /Firefox|FxiOS/.test(UA), APPLE = !IOS && /Macintosh/.test(UA) && /Safari/.test(UA) && !/Chrom|Edg|Firefox/.test(UA);
/** Is this the installed game, and not a tab? */
export const installed = () => is('standalone') || is('fullscreen') && !document.fullscreenElement || is('minimal-ui') || navigator.standalone === true;
/** Browsers where the installed game starts with empty pockets, so whoever has a character needs to bring their key. */
export const apart = IOS || APPLE;
let ask = null, done = false; const heard = new Set(), tell = () => { for (const f of heard) f(); };
/** Called whenever the answer to `offer` may have changed. */
export const onOffer = f => heard.add(f);
export const offer = () => !!window.__ONLINE__ && !done && !installed();
export function prepare() {
  if (!window.__ONLINE__) return; addEventListener('beforeinstallprompt', e => { e.preventDefault(); ask = e; tell(); }); addEventListener('appinstalled', () => { done = true; ask = null; tell(); });
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('/sw.js').catch(() => {});
}
const HOW = () => IOS ? [FOX || /CriOS|EdgiOS/.test(UA) ? 'Tap the Share button next to the address.' : 'Tap the Share button, the square with an arrow pointing up.', 'Scroll down and choose Add to Home Screen.', 'Tap Add. The game is on your home screen.'] : APPLE ? ['Open the File menu at the top of the screen.', 'Choose Add to Dock, then Add.'] : ANDROID ? ['Open the browser\'s menu, the three dots.', 'Choose Install app, or Add to Home screen.', 'Confirm it. The game is with your other apps.'] : FOX ? ['Firefox cannot install games on a computer.', 'Open this same address in Chrome or Edge and press Install there.'] : ['Look for the small install icon at the right end of the address bar.', 'Or open the browser\'s menu and choose Install.', 'If neither is there, you may have it already. Look among your apps.'];
export async function install(ui) {
  sfx('ui'); if (ask) { const e = ask; ask = null; e.prompt(); const { outcome } = await e.userChoice.catch(() => ({})); if (outcome === 'accepted') { done = true; ui.toast('It is on its way. Look among your apps', 'good'); } tell(); return outcome; }
  document.getElementById('getit')?.remove(); const key = apart && myKey(), W = h('div', { id: 'getit' }, h('div', { class: 'win' }, h('header', {}, h('b', {}, 'Install the game'), h('button', { class: 'x', 'aria-label': 'Close', onclick: () => W.remove() }, '×')), h('div', { class: 'body scr' }, h('ol', {}, HOW().map(s => h('li', {}, s))),
    key ? h('div', { class: 'card on' }, h('b', {}, 'Bring your characters'), h('p', {}, 'On this device the installed game keeps its own saves. Copy your key now, then choose "I have a backup key" the first time you open it.'), h('code', {}, key), h('div', { class: 'row' }, h('button', { class: 'pri', onclick: async e => { const b = e.currentTarget; try { await navigator.clipboard.writeText(key); b.textContent = 'Copied'; } catch { b.textContent = 'Hold the key above to copy it'; } } }, 'Copy my key')), h('p', { class: 'note' }, 'Anybody with this key can play as you. Do not show it to people.')) : '', h('p', { class: 'note' }, 'Same world, same characters, same updates. Solo also works without a connection.')))); W.addEventListener('pointerdown', e => { if (e.target === W) W.remove(); }); document.body.append(W); return 'told';
}
