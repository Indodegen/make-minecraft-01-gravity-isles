// The DOM layer: objective panel, gravity anchor, hotbar, coordinates and the
// title / paused / fell / win screens. The HUD owns no game state; it only
// renders what the loop hands it, and it writes nothing that has not changed.

import { HOTBAR, blockDef } from './blocks.js';
import { blockIcon } from './textures.js';
import { TOTAL_CRYSTALS } from './config.js';

export class Hud {
  constructor() {
    this.el = (id) => document.getElementById(id);
    this.hud = this.el('hud');
    this.screens = {
      title: this.el('title'),
      pause: this.el('pause'),
      dead: this.el('dead'),
      won: this.el('won'),
    };
    this.hotbarEl = this.el('hotbar');
    this.toastEl = this.el('toast');
    this.shardLine = this.el('shardLine');
    this.shardArrow = this.el('shardArrow');
    this.shardText = this.el('shardText');
    this.toastTimer = 0;
    this.slotEls = [];
    this.selected = 0;
    // The objective line changes only when a shard is taken; rebuilding its
    // innerHTML ten times a second for the same words is wasted work. Every
    // plain readout is cached the same way.
    this.lastIslandText = '';
    this.textCache = new Map();
    this.lastGravity = null;
    this.lastShard = '';

    this.el('titleSeed').textContent = '…';
    this.el('seedVal').textContent = '…';
  }

  buildHotbar(onSelect) {
    this.hotbarEl.innerHTML = '';
    this.slotEls = [];
    HOTBAR.forEach((id, i) => {
      const def = blockDef(id);
      const slot = document.createElement('div');
      slot.className = 'slot' + (i === 0 ? ' active' : '');
      slot.title = `${def.name} — press ${i + 1}`;
      slot.tabIndex = 0;
      const swatch = blockIcon(def.tiles[0], def.tiles[1], 2);
      swatch.className = 'swatch';
      const key = document.createElement('div');
      key.className = 'key';
      key.textContent = String(i + 1);
      const label = document.createElement('div');
      label.className = 'label';
      label.textContent = def.name.toUpperCase();
      slot.appendChild(swatch);
      slot.appendChild(key);
      slot.appendChild(label);
      slot.addEventListener('click', () => onSelect(i));
      // A slot is a button in all but name, so it answers to the keyboard too.
      slot.addEventListener('keydown', (event) => {
        if (event.code === 'Enter' || event.code === 'Space') {
          event.preventDefault();
          onSelect(i);
        }
      });
      this.hotbarEl.appendChild(slot);
      this.slotEls.push(slot);
    });
  }

  setSelected(index) {
    this.selected = index;
    this.slotEls.forEach((el, i) => el.classList.toggle('active', i === index));
  }

  show(visible) {
    this.hud.classList.toggle('on', visible);
  }

  // Show the HUD with no fade. A staged screenshot can be taken inside the 0.3 s
  // opacity transition, which used to leave the HUD invisible; and a player who
  // alt-tabbed back wants the readout at once.
  revealNow() {
    this.hud.style.transition = 'none';
    this.hud.classList.add('on');
    void this.hud.offsetWidth;
    this.hud.style.transition = '';
  }

  screen(name) {
    for (const [key, el] of Object.entries(this.screens)) {
      el.classList.toggle('on', key === name);
    }
    this.show(name !== 'title');
  }

  clearToast() {
    clearTimeout(this.toastTimer);
    this.toastEl.classList.remove('show');
    this.toastEl.textContent = '';
  }

  setSeed(seed) {
    this.setText('seedVal', seed);
    this.setText('titleSeed', seed);
  }

  // Assigning textContent the same string still dirties layout in some browsers;
  // a small cache means an idle HUD writes nothing at all.
  setText(id, value) {
    const text = String(value);
    if (this.textCache.get(id) === text) return;
    this.textCache.set(id, text);
    this.el(id).textContent = text;
  }

  update(state) {
    const { crystals, groundLeft, skyLeft, score, placed, bonus, gravitySign, coords, selected, shard } = state;
    this.setText('crystalText', `Crystals ${crystals} / ${TOTAL_CRYSTALS}`);
    let islandText;
    if (crystals >= TOTAL_CRYSTALS) {
      islandText = 'Every shard recovered — the isles are awake.';
    } else if (groundLeft === 0) {
      islandText = `All <b>${skyLeft}</b> left hang under the sky isle — flip at a well`;
    } else if (skyLeft === 0) {
      islandText = `All <b>${groundLeft}</b> left sit on the green ground isle`;
    } else {
      islandText = `<b>Ground</b> ${groundLeft} left &nbsp;·&nbsp; <b>Sky</b> ${skyLeft} left`;
    }
    if (islandText !== this.lastIslandText) {
      this.el('islandLine').innerHTML = islandText;
      this.lastIslandText = islandText;
    }
    // The shard pointer is a compass, not a quest marker: it names the isle and
    // the distance, and its arrow turns with the player's heading.
    if (shard && this.shardLine) {
      this.shardLine.hidden = false;
      const degrees = Math.round((shard.angle * 180) / Math.PI);
      const where = shard.island === 'sky' ? 'under the sky isle' : 'on the ground isle';
      const text = `NEAREST SHARD ${Math.round(shard.dist)}m ${where} · ${degrees}°`;
      if (text !== this.lastShard) {
        this.shardArrow.style.transform = `rotate(${degrees}deg)`;
        this.shardText.textContent = text;
        this.lastShard = text;
      }
    } else if (this.shardLine) {
      this.shardLine.hidden = true;
      this.lastShard = '';
    }
    this.setText('scoreVal', score);
    this.setText('placedVal', placed);
    this.setText('bonusVal', bonus);
    this.setText('coordText', `${coords.x}, ${coords.y}, ${coords.z}`);
    const up = gravitySign > 0;
    if (up !== this.lastGravity) {
      this.lastGravity = up;
      this.el('gravPill').classList.toggle('up', up);
      this.setText('gravText', up ? 'UP' : 'DOWN');
      this.setText('gravSub', up ? 'INVERTED — YOU FALL UP' : 'ANCHORED — YOU FALL DOWN');
    }
    if (selected !== this.selected) this.setSelected(selected);
  }

  // `sticky` keeps the line until the next toast or clearToast: staged scenes
  // take longer to render than a toast lasts, and a caption that expired mid
  // capture is worse than no caption at all.
  toast(text, seconds = 2.4, sticky = false) {
    this.toastEl.textContent = text;
    this.toastEl.classList.add('show');
    clearTimeout(this.toastTimer);
    if (!sticky) this.toastTimer = setTimeout(() => this.toastEl.classList.remove('show'), seconds * 1000);
  }

  flash() {
    const flash = this.el('flash');
    flash.classList.remove('go');
    void flash.offsetWidth;
    flash.classList.add('go');
  }

  showDead(stats) {
    this.setText('deadCrystals', stats.crystals);
    this.setText('deadScore', stats.score);
    this.setText('deadPlaced', stats.placed);
    this.screen('dead');
  }

  showWin(stats) {
    this.setText('wonScore', stats.score);
    this.setText('wonPlaced', stats.placed);
    this.setText('wonBonus', stats.bonus);
    this.screen('won');
  }

  setCrosshair(hot) {
    const crosshair = this.el('crosshair');
    crosshair.classList.toggle('hit', hot);
    crosshair.classList.toggle('aim', hot);
  }

  hideHint() {
    const hint = this.el('hint');
    if (hint) hint.style.opacity = '0';
  }
}
