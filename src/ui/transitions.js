/**
 * Screen Transition Manager supporting 3 kinetic modes:
 *  - 'slide': vertical staggered split slide (out right, in from left)
 *  - 'morph': 4-corner bracket contraction/expansion (robot-transform style)
 *  - 'fade' : clean fade out / fade in
 */

export class ScreenRouter {
  constructor() {
    this.screens = new Map();
    document.querySelectorAll('.screen').forEach((el) => {
      this.screens.set(el.dataset.screen, el);
    });
    this.current = 'main';
    this.transitionMode = localStorage.getItem('archetypes_transition') || 'fit';
    this.isTransitioning = false;
    this.morphFrame = document.getElementById('morph-frame');
  }

  setTransitionMode(mode) {
    if (!['fit', 'slide', 'morph', 'fade'].includes(mode)) return;
    this.transitionMode = mode;
    localStorage.setItem('archetypes_transition', mode);
  }

  async go(targetName) {
    if (this.isTransitioning || targetName === this.current) return;
    const fromEl = this.screens.get(this.current);
    const toEl = this.screens.get(targetName);
    if (!toEl) return;

    this.isTransitioning = true;

    if (this.transitionMode === 'fit') {
      await this._transitionFit(fromEl, toEl);
    } else if (this.transitionMode === 'slide') {
      await this._transitionSlide(fromEl, toEl);
    } else if (this.transitionMode === 'morph') {
      await this._transitionMorph(fromEl, toEl);
    } else {
      await this._transitionFade(fromEl, toEl);
    }

    this.current = targetName;
    this.isTransitioning = false;
  }

  async _transitionFit(fromEl, toEl) {
    const fromTarget = fromEl?.querySelector('.morph-target') || fromEl;
    const fromRect = fromTarget ? fromTarget.getBoundingClientRect() : null;

    if (fromEl) {
      fromEl.style.transition = 'opacity 140ms ease';
      fromEl.style.opacity = '0';
      await this._wait(130);
      fromEl.classList.add('hidden');
      fromEl.style.transition = '';
      fromEl.style.opacity = '';
    }

    toEl.classList.remove('hidden');
    const toTarget = toEl.querySelector('.morph-target') || toEl;
    const toRect = toTarget.getBoundingClientRect();

    if (fromRect && fromRect.width > 10 && fromRect.height > 10 && toRect.width > 10 && toRect.height > 10) {
      const sx = Math.max(0.45, Math.min(2.2, fromRect.width / toRect.width));
      const sy = Math.max(0.45, Math.min(2.2, fromRect.height / toRect.height));
      const dx = (fromRect.left + fromRect.width / 2) - (toRect.left + toRect.width / 2);
      const dy = (fromRect.top + fromRect.height / 2) - (toRect.top + toRect.height / 2);

      toTarget.style.transition = 'none';
      toTarget.style.transformOrigin = 'center center';
      toTarget.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
      toTarget.style.opacity = '0.15';
      void toTarget.offsetWidth;

      toTarget.style.transition = 'transform 340ms cubic-bezier(0.22, 1, 0.36, 1), opacity 240ms ease';
      toTarget.style.transform = 'translate(0, 0) scale(1, 1)';
      toTarget.style.opacity = '1';
      await this._wait(350);
      toTarget.style.transition = '';
      toTarget.style.transform = '';
      toTarget.style.opacity = '';
    }
  }

  _wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async _transitionSlide(fromEl, toEl) {
    const outItems = fromEl ? Array.from(fromEl.querySelectorAll('.kinetic-item')) : [];
    outItems.forEach((item, i) => {
      item.style.transition = `transform 280ms cubic-bezier(0.65, 0, 0.35, 1) ${i * 35}ms, opacity 220ms ease ${i * 35}ms`;
      item.style.transform = 'translateX(90px)';
      item.style.opacity = '0';
    });

    await this._wait(240 + Math.min(outItems.length, 6) * 35);

    if (fromEl) {
      fromEl.classList.add('hidden');
      outItems.forEach((item) => {
        item.style.transition = '';
        item.style.transform = '';
        item.style.opacity = '';
      });
    }

    const inItems = Array.from(toEl.querySelectorAll('.kinetic-item'));
    inItems.forEach((item) => {
      item.style.transition = 'none';
      item.style.transform = 'translateX(-90px)';
      item.style.opacity = '0';
    });

    toEl.classList.remove('hidden');
    // Force reflow
    void toEl.offsetWidth;

    inItems.forEach((item, i) => {
      item.style.transition = `transform 360ms cubic-bezier(0.16, 1, 0.3, 1) ${i * 40}ms, opacity 280ms ease ${i * 40}ms`;
      item.style.transform = 'translateX(0)';
      item.style.opacity = '1';
    });

    await this._wait(360 + Math.min(inItems.length, 6) * 40);
    inItems.forEach((item) => {
      item.style.transition = '';
      item.style.transform = '';
      item.style.opacity = '';
    });
  }

  async _transitionMorph(fromEl, toEl) {
    const frame = this.morphFrame;
    const fromBox = fromEl?.querySelector('.morph-target')?.getBoundingClientRect() || {
      left: window.innerWidth / 2 - 180,
      top: window.innerHeight / 2 - 140,
      width: 360,
      height: 280,
    };

    // Place morph frame around outgoing box
    frame.style.transition = 'none';
    frame.style.left = `${fromBox.left}px`;
    frame.style.top = `${fromBox.top}px`;
    frame.style.width = `${fromBox.width}px`;
    frame.style.height = `${fromBox.height}px`;
    frame.style.opacity = '1';
    frame.classList.remove('hidden');
    void frame.offsetWidth;

    // Fade outgoing content while contracting 4 corners into center
    if (fromEl) {
      fromEl.style.transition = 'opacity 160ms ease, transform 200ms cubic-bezier(0.65, 0, 0.35, 1)';
      fromEl.style.opacity = '0';
      fromEl.style.transform = 'scale(0.92)';
    }

    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    frame.style.transition = 'all 240ms cubic-bezier(0.7, 0, 0.2, 1)';
    frame.style.left = `${cx - 28}px`;
    frame.style.top = `${cy - 28}px`;
    frame.style.width = '56px';
    frame.style.height = '56px';

    await this._wait(250);

    if (fromEl) {
      fromEl.classList.add('hidden');
      fromEl.style.transition = '';
      fromEl.style.opacity = '';
      fromEl.style.transform = '';
    }

    // Reveal target screen invisibly to measure its target box
    toEl.style.opacity = '0';
    toEl.style.transform = 'scale(0.94)';
    toEl.classList.remove('hidden');
    const toBox = toEl.querySelector('.morph-target')?.getBoundingClientRect() || {
      left: cx - 200,
      top: cy - 150,
      width: 400,
      height: 300,
    };

    // Expand 4 corners to target box
    frame.style.transition = 'all 300ms cubic-bezier(0.16, 1, 0.3, 1)';
    frame.style.left = `${toBox.left}px`;
    frame.style.top = `${toBox.top}px`;
    frame.style.width = `${toBox.width}px`;
    frame.style.height = `${toBox.height}px`;

    toEl.style.transition = 'opacity 260ms ease 90ms, transform 300ms cubic-bezier(0.16, 1, 0.3, 1) 60ms';
    toEl.style.opacity = '1';
    toEl.style.transform = 'scale(1)';

    await this._wait(320);

    frame.style.transition = 'opacity 160ms ease';
    frame.style.opacity = '0';
    await this._wait(160);
    frame.classList.add('hidden');
    toEl.style.transition = '';
    toEl.style.opacity = '';
    toEl.style.transform = '';
  }

  async _transitionFade(fromEl, toEl) {
    if (fromEl) {
      fromEl.style.transition = 'opacity 220ms ease';
      fromEl.style.opacity = '0';
      await this._wait(220);
      fromEl.classList.add('hidden');
      fromEl.style.transition = '';
      fromEl.style.opacity = '';
    }

    toEl.style.transition = 'none';
    toEl.style.opacity = '0';
    toEl.classList.remove('hidden');
    void toEl.offsetWidth;

    toEl.style.transition = 'opacity 260ms ease';
    toEl.style.opacity = '1';
    await this._wait(260);
    toEl.style.transition = '';
    toEl.style.opacity = '';
  }
}
