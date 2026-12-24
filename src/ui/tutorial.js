/**
 * Interactive Click-Driven Spotlight Tutorial System (v3)
 *
 * - Every step proceeds by DIRECTLY CLICKING the highlighted button/element.
 * - 60fps requestAnimationFrame layout tracking keeps the 4 blur panes and
 *   spotlight border pixel-locked to the target element — even during CSS
 *   height expansions (such as .split-custom-wrap 52px -> 116px), hover
 *   animations, screen transitions, and window resizes.
 * - Pure monochrome styling, Step Skip & Full Skip always available.
 */

const TUTORIAL_DONE_KEY = 'archetypes_tutorial_done_v1';

const STEPS = [
  {
    selector: '#nav-play',
    clickTarget: '#nav-play',
    title: '플레이',
    desc: '온라인 대전과 싱글 AI 대전을 시작할 수 있습니다.',
    hint: '[플레이] 클릭',
    waitNextMs: 120,
  },
  {
    selector: 'section[data-screen="play"] .back-btn',
    clickTarget: 'section[data-screen="play"] .back-btn',
    title: '메인으로 돌아가기',
    desc: '멀티플레이와 싱글 플레이를 선택할 수 있습니다.',
    hint: '[← 뒤로] 클릭',
    waitNextMs: 120,
  },
  {
    selector: '#nav-custom-forge',
    clickTarget: '#nav-custom-forge',
    title: '클래스 제작',
    desc: 'AI와 대화하며 나만의 클래스를 만들 수 있습니다.',
    hint: '[클래스 제작] 클릭',
    onEnter: () => {
      document.querySelector('.split-custom-wrap')?.classList.add('open');
    },
    onLeave: () => {
      document.querySelector('.split-custom-wrap')?.classList.remove('open');
    },
    waitNextMs: 120,
  },
  {
    selector: '.ai-input-row',
    clickTarget: '.ai-input-row',
    waitForAiReply: true,
    title: 'AI 프롬프트 입력 & 전송',
    desc: '원하는 클래스 컨셉을 입력하고 전송해 보세요. AI 답변 후 자동으로 넘어갑니다.',
    hint: '프롬프트 입력 후 전송하세요',
    waitNextMs: 1000,
  },
  {
    selector: 'section[data-screen="forge"] .back-btn',
    clickTarget: 'section[data-screen="forge"] .back-btn',
    title: '메인으로 복귀',
    desc: '완성된 클래스는 우측 하단 [클래스 테스트]로 더미·봇과 시험할 수 있습니다.',
    hint: '[← 뒤로] 클릭',
    waitNextMs: 120,
  },
  {
    selector: '#btn-friends-toggle',
    clickTarget: '#btn-friends-toggle',
    title: '친구 & 채팅',
    desc: '친구 추가, 팝업 채팅, 방 초대를 이용할 수 있습니다.',
    hint: '[FRIENDS] 클릭해 완료',
    waitNextMs: 0,
  },
];

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  const screen = el.closest('.screen');
  if (screen && screen.classList.contains('hidden')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || parseFloat(style.opacity) === 0) {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 2 && r.height > 2;
}

function easeOutCubic(t) {
  return 1 - Math.pow(1 - t, 3);
}

export function initTutorial() {
  const overlay = document.createElement('div');
  overlay.id = 'tutorial-overlay';
  overlay.className = 'tutorial-overlay hidden';
  overlay.innerHTML = `
    <div class="tut-pane" id="tut-pane-top"></div>
    <div class="tut-pane" id="tut-pane-bottom"></div>
    <div class="tut-pane" id="tut-pane-left"></div>
    <div class="tut-pane" id="tut-pane-right"></div>
    <div id="tutorial-spotlight" class="tutorial-spotlight"></div>
    <div id="tutorial-card" class="tutorial-card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span id="tut-step-badge" class="mono-badge">1 / ${STEPS.length}</span>
        <button id="tut-skip-all" type="button" class="mini-btn" style="font-size:11px;color:#999;">전체 건너뛰기</button>
      </div>
      <h4 id="tut-title" style="margin:8px 0 4px;font-size:15px;color:#ffffff;"></h4>
      <p id="tut-desc" style="font-size:12px;color:#b8b8c4;line-height:1.55;margin:0 0 10px;"></p>
      <div id="tut-hint" class="tut-action-hint"></div>
      <div style="display:flex;justify-content:flex-end;gap:6px;">
        <button id="tut-skip-step" type="button" class="mini-btn">이 단계 건너뛰기</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const paneTop = overlay.querySelector('#tut-pane-top');
  const paneBottom = overlay.querySelector('#tut-pane-bottom');
  const paneLeft = overlay.querySelector('#tut-pane-left');
  const paneRight = overlay.querySelector('#tut-pane-right');
  const spotlight = overlay.querySelector('#tutorial-spotlight');
  const card = overlay.querySelector('#tutorial-card');
  const badge = overlay.querySelector('#tut-step-badge');
  const titleEl = overlay.querySelector('#tut-title');
  const descEl = overlay.querySelector('#tut-desc');
  const hintEl = overlay.querySelector('#tut-hint');
  const btnSkipStep = overlay.querySelector('#tut-skip-step');
  const btnSkipAll = overlay.querySelector('#tut-skip-all');

  let stepIdx = 0;
  let active = false;
  let rafId = null;
  let activeCleanup = null;
  let advancing = false;
  let nudgeTimer = null;

  // Capture-phase guard: blocks ALL unintended user clicks/navigation while tutorial is active!
  function guardInteraction(e) {
    if (!active || !e.isTrusted) return;
    // Always allow tutorial card controls (Step Skip / Full Skip)
    if (card.contains(e.target)) return;
    // Block everything while transitioning between steps
    if (advancing) {
      e.preventDefault();
      e.stopImmediatePropagation();
      return;
    }
    const step = STEPS[stepIdx];
    const allowedEl = step ? document.querySelector(step.clickTarget || step.selector) : null;
    if (allowedEl && allowedEl.contains(e.target)) return;
    // Allow AI question popup & class test button during Forge tutorial steps
    if (step?.waitForAiReply) {
      const qPop = document.getElementById('ai-question-popup');
      if (qPop && qPop.contains(e.target)) return;
    }

    // Unintended button/area clicked -> block navigation & gently nudge user!
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.type === 'click') {
      hintEl.textContent = step?.hint || '강조된 버튼만 클릭해 진행해 주세요';
      spotlight.classList.remove('tut-nudge');
      void spotlight.offsetWidth;
      spotlight.classList.add('tut-nudge');
      clearTimeout(nudgeTimer);
      nudgeTimer = setTimeout(() => spotlight.classList.remove('tut-nudge'), 380);
    }
  }

  // Live & interpolated cutout rect for 0px-mismatch tracking
  let currentRect = null;
  let jumpFromRect = null;
  let jumpStartTime = 0;
  const JUMP_DURATION = 220;
  let lastCardPos = { x: -9999, y: -9999 };

  function applyCutout(left, top, width, height) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const l = Math.max(0, Math.round(left));
    const t = Math.max(0, Math.round(top));
    const r = Math.min(vw, Math.round(left + width));
    const b = Math.min(vh, Math.round(top + height));
    const cw = Math.max(0, r - l);
    const ch = Math.max(0, b - t);

    paneTop.style.top = '0px';
    paneTop.style.left = '0px';
    paneTop.style.width = `${vw}px`;
    paneTop.style.height = `${t}px`;

    paneBottom.style.top = `${b}px`;
    paneBottom.style.left = '0px';
    paneBottom.style.width = `${vw}px`;
    paneBottom.style.height = `${Math.max(0, vh - b)}px`;

    paneLeft.style.top = `${t}px`;
    paneLeft.style.left = '0px';
    paneLeft.style.width = `${l}px`;
    paneLeft.style.height = `${ch}px`;

    paneRight.style.top = `${t}px`;
    paneRight.style.left = `${r}px`;
    paneRight.style.width = `${Math.max(0, vw - r)}px`;
    paneRight.style.height = `${ch}px`;

    spotlight.style.left = `${l}px`;
    spotlight.style.top = `${t}px`;
    spotlight.style.width = `${cw}px`;
    spotlight.style.height = `${ch}px`;
  }

  function positionCardForRect(r) {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const cardW = card.offsetWidth || 320;
    const cardH = card.offsetHeight || 190;
    const gap = 16;

    let cx = Math.min(vw - cardW - 16, Math.max(16, r.left));
    let cy = r.bottom + gap;

    // If below doesn't fit, try above
    if (cy + cardH + 12 > vh) {
      cy = r.top - cardH - gap;
    }
    // If above also doesn't fit, place to the right or left
    if (cy < 16) {
      cy = Math.min(vh - cardH - 16, Math.max(16, r.top));
      if (r.right + gap + cardW + 16 <= vw) {
        cx = r.right + gap;
      } else if (r.left - gap - cardW >= 16) {
        cx = r.left - gap - cardW;
      }
    }

    cx = Math.round(cx);
    cy = Math.round(cy);
    if (Math.abs(cx - lastCardPos.x) > 1 || Math.abs(cy - lastCardPos.y) > 1) {
      lastCardPos = { x: cx, y: cy };
      card.style.left = `${cx}px`;
      card.style.top = `${cy}px`;
    }
  }

  function bindStepListener(step) {
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    if (step.waitForAiReply) {
      const onReplyDone = () => {
        if (!active || advancing) return;
        setTimeout(() => {
          if (active && !advancing && STEPS[stepIdx] === step) {
            advanceStep(false);
          }
        }, 1000);
      };
      window.addEventListener('archetypes:ai-reply-done', onReplyDone, { once: true });
      activeCleanup = () => window.removeEventListener('archetypes:ai-reply-done', onReplyDone);
      return;
    }
    const clickEl = document.querySelector(step.clickTarget || step.selector);
    if (!clickEl) return;

    let triggered = false;
    const onInteract = () => {
      if (!active || triggered || advancing) return;
      triggered = true;
      advanceStep(false);
    };

    const evList = Array.isArray(step.events) && step.events.length > 0
      ? step.events
      : [step.eventType || 'click'];
    for (const ev of evList) {
      clickEl.addEventListener(ev, onInteract, { once: true });
    }
    activeCleanup = () => {
      for (const ev of evList) {
        clickEl.removeEventListener(ev, onInteract);
      }
    };
  }

  function enterStep(idx) {
    const prevStep = STEPS[stepIdx];
    if (prevStep && prevStep !== STEPS[idx]) {
      prevStep.onLeave?.();
    }
    stepIdx = idx;
    advancing = false;

    const step = STEPS[stepIdx];
    if (!step) {
      finish();
      return;
    }

    step.onEnter?.();
    badge.textContent = `${stepIdx + 1} / ${STEPS.length}`;
    titleEl.textContent = step.title;
    descEl.textContent = step.desc;
    hintEl.textContent = step.hint || '강조된 요소를 직접 클릭하세요';

    // Start smooth jump from previous cutout rect
    if (currentRect) {
      jumpFromRect = { ...currentRect };
      jumpStartTime = performance.now();
    } else {
      jumpFromRect = null;
    }

    bindStepListener(step);
  }

  function advanceStep(isSkip) {
    if (!active || advancing) return;
    advancing = true;
    const step = STEPS[stepIdx];
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }

    // If user clicked "이 단계 건너뛰기", trigger the underlying button navigation
    // so the next step's target screen is actually shown!
    if (isSkip && step) {
      const clickEl = document.querySelector(step.clickTarget || step.selector);
      if (clickEl && stepIdx < STEPS.length - 1) {
        if (step.eventType === 'focus') {
          clickEl.focus?.();
        } else {
          clickEl.click?.();
        }
      }
    }

    step?.onLeave?.();

    const nextIdx = stepIdx + 1;
    if (nextIdx >= STEPS.length) {
      setTimeout(() => finish(), 160);
      return;
    }

    // Wait until the next step's target becomes visible (handles screen transitions cleanly)
    const nextStep = STEPS[nextIdx];
    nextStep?.onEnter?.();
    const minDelay = step?.waitNextMs ?? 120;
    const startedAt = performance.now();

    function waitForNextTarget() {
      if (!active) return;
      const elapsed = performance.now() - startedAt;
      const nextEl = document.querySelector(nextStep.selector);
      if ((elapsed >= minDelay && isElementVisible(nextEl)) || elapsed > 900) {
        enterStep(nextIdx);
      } else {
        requestAnimationFrame(waitForNextTarget);
      }
    }
    requestAnimationFrame(waitForNextTarget);
  }

  function trackLoop(now) {
    if (!active) return;
    if (advancing) {
      rafId = requestAnimationFrame(trackLoop);
      return;
    }
    const step = STEPS[stepIdx];
    if (step) {
      const target = document.querySelector(step.selector);
      if (target && isElementVisible(target)) {
        const r = target.getBoundingClientRect();
        const pad = 6;
        const desired = {
          left: r.left - pad,
          top: r.top - pad,
          width: r.width + pad * 2,
          height: r.height + pad * 2,
        };

        let drawRect = desired;
        if (jumpFromRect) {
          const t = Math.min(1, (now - jumpStartTime) / JUMP_DURATION);
          const e = easeOutCubic(t);
          drawRect = {
            left: jumpFromRect.left + (desired.left - jumpFromRect.left) * e,
            top: jumpFromRect.top + (desired.top - jumpFromRect.top) * e,
            width: jumpFromRect.width + (desired.width - jumpFromRect.width) * e,
            height: jumpFromRect.height + (desired.height - jumpFromRect.height) * e,
          };
          if (t >= 1) jumpFromRect = null;
        }

        currentRect = drawRect;
        applyCutout(drawRect.left, drawRect.top, drawRect.width, drawRect.height);
        positionCardForRect({
          left: drawRect.left,
          top: drawRect.top,
          right: drawRect.left + drawRect.width,
          bottom: drawRect.top + drawRect.height,
        });
      }
    }
    rafId = requestAnimationFrame(trackLoop);
  }

  function start() {
    if (active) return;
    active = true;
    stepIdx = 0;
    currentRect = null;
    jumpFromRect = null;
    lastCardPos = { x: -9999, y: -9999 };
    overlay.classList.remove('hidden');
    document.addEventListener('click', guardInteraction, true);
    document.addEventListener('pointerdown', guardInteraction, true);
    enterStep(0);
    rafId = requestAnimationFrame(trackLoop);
  }

  function finish() {
    if (!active) return;
    STEPS[stepIdx]?.onLeave?.();
    document.querySelector('.split-custom-wrap')?.classList.remove('open');
    document.removeEventListener('click', guardInteraction, true);
    document.removeEventListener('pointerdown', guardInteraction, true);
    active = false;
    advancing = false;
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (activeCleanup) {
      activeCleanup();
      activeCleanup = null;
    }
    overlay.classList.add('hidden');
    try { localStorage.setItem(TUTORIAL_DONE_KEY, '1'); } catch (_) {}
  }

  btnSkipStep.addEventListener('click', () => advanceStep(true));
  btnSkipAll.addEventListener('click', finish);

  function startIfFirstVisit() {
    if (!localStorage.getItem(TUTORIAL_DONE_KEY)) {
      start();
    }
  }

  return { start, startIfFirstVisit };
}
