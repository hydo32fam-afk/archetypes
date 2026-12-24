import { classRegistry, evaluateClassPower } from '../classes/registry.js';
import { shapeRegistry } from '../classes/shapeRegistry.js';
import { AI_MODDING_GUIDE, compileClassScript, createScriptContext } from '../sim/scriptEngine.js';
import { extractClosedFaces, computeShapeMetrics, pointInPolygon, getFaceKey } from '../game/shapeUtils.js';
import { soundLibrary, soundEngine } from '../game/sound.js';
import { showToast } from './toast.js';
import { appPrompt } from './dialog.js';
import { DEFAULT_API_KEY } from '../secrets.js';

const PROJECTS_STORAGE_KEY = 'archetypes_ai_projects_v1';
const GLOBAL_SHAPES_KEY = 'archetypes_global_shapes_v1';

const SYSTEM_PROMPT = `당신은 'ARCHETYPES' 2D 멀티플레이어 아레나 게임의 전용 클래스 제작 AI입니다.
사용자의 아이디어를 바탕으로 게임 엔진에서 즉시 실행되는 완성도 높은 커스텀 클래스를 제작하고, 이어지는 대화에서 사용자가 원하는 부분만 정확히 수정·개선합니다.

${AI_MODDING_GUIDE}

## 필수 출력 형식 (반드시 아래 2개의 코드 블록으로 분리해서 출력하세요!)
절대 JS 코드를 JSON 문자열 안에 이스케이프해서 넣지 마세요. 반드시 \`\`\`json 블록과 \`\`\`js 블록을 따로 출력하세요!

1) 메타데이터 블록:
\`\`\`json
{
  "reply": "사용자에게 보여줄 제작/수정 요약 (한국어, 2~3문장)",
  "question": null,
  "proposals": null,
  "nextPrompts": [
    { "label": "예상 후속 요청 1", "prompt": "구체적인 후속 요청 문장" },
    { "label": "예상 후속 요청 2", "prompt": "구체적인 후속 요청 문장" },
    { "label": "예상 후속 요청 3", "prompt": "구체적인 후속 요청 문장" }
  ],
  "name": "한글 클래스명",
  "engName": "ENGLISH NAME",
  "roleTag": "STRIKER",
  "summary": "카드 한 줄 요약",
  "description": "카드 클릭 시 열리는 상세 설명",
  "skillGuide": [
    { "key": "LMB", "name": "기본 공격", "tags": ["projectile", "damage"] },
    { "key": "RMB", "name": "보조 스킬", "tags": ["laser", "burst", "pierce"] },
    { "key": "Q", "name": "Q 스킬", "tags": ["heal", "shield", "defensive"] },
    { "key": "E", "name": "E 스킬", "tags": ["dash", "mobility", "escape"] }
  ],
  "cardStyle": { "borderStyle": "corners", "borderWidth": 2, "pattern": "grid" },
  "visuals": {
    "playerShape": "diamond",
    "projShape": "shard",
    "linkStyle": "lightning",
    "colorOverride": true,
    "bodyColor": "#111111",
    "accentColor": "#00f0ff",
    "primaryColor": "#00f0ff",
    "secondaryColor": "#ff4d6d",
    "texture": "cosmic",
    "projTexture": "plasma"
  },
  "stats": { "maxHp": 110, "moveSpeed": 350, "dashSpeed": 900, "dashCooldown": 0.9 }
}
\`\`\`

2) 실행 스크립트 블록 (아래 모범 패턴을 반드시 따르세요! 키 이름은 정확히 'MouseLeft', 'MouseRight', 'KeyQ', 'KeyE', 'KeyG', 'KeyR', 'ShiftLeft', 'Space' 사용):
\`\`\`js
export default {
  onInit(ctx) {
    ctx.state.combo = 0;
    ctx.spawnProp({ id: 'weapon', x: ctx.me.x, y: ctx.me.y, angle: 0, scale: 1.0, shape: 'diamond', color: '#00f0ff', fill: true });
  },
  onKeyDown(ctx, key) {
    const me = ctx.me;
    if (key === 'MouseLeft' && ctx.isReady('lmb')) {
      ctx.cooldown('lmb', 0.22);
      ctx.spawnProjectile({ angle: me.aimAngle, speed: 1150, damage: 20, radius: 7, life: 1.0, knockback: 150, color: '#00f0ff' });
      ctx.cameraKick(me.aimAngle + Math.PI, 8);
      ctx.playSound({ type: 'laser', freq: 620, duration: 0.1, volume: 0.18 });
    }
    if (key === 'MouseRight' && ctx.isReady('rmb')) {
      ctx.cooldown('rmb', 1.4);
      ctx.aoeDamage(me.x + Math.cos(me.aimAngle) * 70, me.y + Math.sin(me.aimAngle) * 70, 95, 28, { knockback: 260, color: '#ff4d6d' });
      ctx.slash({ x: me.x, y: me.y, angle: me.aimAngle, radius: 95, color: '#ff4d6d', life: 0.2 });
      ctx.trauma(0.24);
      ctx.playSound({ type: 'clang', freq: 380, duration: 0.16, volume: 0.22 });
    }
  },
  onTick(ctx, dt) {
    const me = ctx.me;
    ctx.updateProp('weapon', { x: me.x + Math.cos(me.aimAngle) * 32, y: me.y + Math.sin(me.aimAngle) * 32, angle: me.aimAngle });
    ctx.setHudWidget({ id: 'rmb', label: 'RMB SKILL', value: Math.max(0, 1.4 - ctx.getCooldown('rmb')), max: 1.4, text: ctx.isReady('rmb') ? 'READY' : ctx.getCooldown('rmb').toFixed(1) + 's', color: '#00f0ff' });
  }
};
\`\`\`

주의 (필수 원칙 — 최우선 준수):
0. **유저 요청 100% 중심 & 기존 완성 요소 절대 보존 (가장 중요!)**:
   - 유저가 "알아서 창작해 줘 / 추천해 줘"라고 명시하지 않는 이상, **유저가 말하지 않은 스킬·기믹·외형·색상 변경을 임의로 창작해 덧붙이거나 기존 것을 덮어쓰지 마세요.**
   - \`[현재 작업 중인 클래스 JSON 상태]\`가 함께 전달된 수정 요청에서는, **유저가 지시한 부분만 정확히 수정**하고 언급하지 않은 나머지 모든 스킬·키·무기·도형·사운드·HUD·스탯·색상은 **단 하나도 삭제하거나 변형하지 말고 100% 그대로 유지**하세요!
   - **절대 원칙 1 — 눈치 빠른 첨부 파일 100% 자동 인식**: 유저가 파일명이나 "첨부한 걸 써"라고 직접 말하지 않아도, 사운드(\`[필수 적용 첨부 사운드]\`)·도형(\`[필수 적용 첨부 도형]\`)·이미지가 첨부되어 있으면 **문맥을 파악해 가장 어울리는 스킬·타격·외형에 무조건 즉시 적용**하세요! (예: \`타격.mp3\`가 첨부되면 공격 적중 시 \`ctx.playSound({ soundId: '타격', volume: 0.45 })\` 자동 적용). 한 번 적용된 첨부 에셋은 유저가 빼달라고 하기 전까지 다음 수정 때도 **절대 지우지 마세요**.
   - **절대 원칙 2 — 외과적 최소 수정(Surgical Edit) & 갈아엎기 금지**: 이미 클래스가 존재할 때 유저가 "처음부터 새로 만들어/갈아엎어"라고 하지 않는 한, **기존 \`stats\`, \`visuals\`, \`skillGuide\`, \`scriptCode\`의 멀쩡한 코드는 1글자도 건드리지 말고 그대로 복사 유지**한 채, 오직 유저가 방금 요청한 부분만 최소한으로 수정하세요!
   - **절대 원칙 3 — 완료된 작업 불간섭 & 과거 실수 반복 금지**:
     * \`[완료된 작업 — 유저가 다시 언급 전까지 절대 건드리지 말 것]\`에 기록된 기능은 이미 해결된 것이므로 **절대 임의로 수정·리팩토링·삭제하지 마세요**.
     * \`[과거 실수 기록 — 절대 반복 금지]\`에 적힌 실수와 유저 지적 사항은 반드시 최우선으로 확인하고 **다시는 같은 실수를 반복하지 마세요**.
1. 유저가 요청한 키·기믹·도형·색상을 100% 충실히 구현하고, 모든 스킬이 실제로 즉시 작동하도록 정확한 \`ctx\` 메서드만 사용하세요. **스킬 태그 필수**: \`skillGuide\`의 모든 스킬 항목에 전투 AI가 이해할 수 있도록 반드시 \`tags\` 배열을 지정하세요! (형태: \`projectile\`, \`laser\`, \`melee\`, \`aoe\`, \`zone\`, \`dash\`, \`teleport\`, \`wall\`, \`tether\`, \`summon\` / 역할·세부: \`damage\`, \`burst\`, \`heal\`, \`shield\`, \`buff\`, \`cc\`, \`pull\`, \`knockback\`, \`escape\`, \`mobility\`, \`multi\`, \`homing\`, \`pierce\`, \`combo\`).
   - **인게임 커스텀 UI 띄우기 & 클릭 인식 (\`ctx.setUi\` / \`onUiClick\`)**: 클래스가 화면에 전용 버튼·카드 선택·스탠스 전환·특수 게이지 바·패널 UI를 띄우고 유저 클릭을 직접 인식해 스킬에 반영할 수 있습니다!
     * \`ctx.setUi([{ id: 'mode_a', type: 'button'|'bar'|'badge'|'panel', label: '태세 전환', sub: 'CLICK', x: 50, y: 84, w: 120, h: 36, value: 50, max: 100, active: true }])\`, \`ctx.clearUi()\`.
     * 유저가 버튼을 클릭하면 \`onUiClick(ctx, uiId)\` 훅이 호출됩니다! (예: 카드 선택, 속성 전환, 상점/업그레이드 선택, 미니게임 버튼 등 완벽 구현 가능!)
   - **대시 & 대시 이펙트 이동 방향 필수 (기본 기억)**: 대시 스킬은 반드시 \`const dashDir = ctx.dash(null, speed, duration, { invuln });\` (또는 \`const dashDir = ctx.getMoveAngle(); ctx.dash(dashDir, ...);\`)로 **현재 이동 방향**으로 대시하게 하고, 대시와 함께 출력되는 **모든 대시 이펙트(\`spawnVfx\`, \`slash\`, \`beam\` 등)의 \`angle\`도 반드시 \`dashDir\`(이동 방향)**을 바라보도록 설정하세요! 절대 대시 이펙트에 \`me.aimAngle\`을 고정하지 마세요.
2. 첨부된 커스텀 도형(\`points\`, \`edges\`, \`fill\`, \`sizeInfo\`)이 있으면 반드시 \`ctx.spawnProp\` 또는 \`ctx.spawnProjectile\`에 \`points\`, \`edges\`, \`fill\`을 그대로 넣어 사용하세요. **크기 인지 필수**: 플레이어 지름은 40px(\`radius: 20\`), \`spawnProp\`의 \`scale: 1.0\`은 정규화 좌표 1.0 = 28px(전체 -1..1 = 56px)입니다. 각 도형의 \`sizeInfo\`(\`widthPxAtScale1\`, \`heightPxAtScale1\`, \`recommendedPropScale\`)를 반드시 확인해 유저가 의도한 크기에 맞게 \`scale\`을 정확히 조절하세요.
3. **무기·도형 제작 규칙 (매우 중요)**:
   - 유저가 커스텀 도형을 첨부하지 않았다면 **절대 어설픈 \`points\` 좌표를 직접 찍지 말고**, 엔진에 내장된 고퀄리티 벡터 무기 프리셋을 \`ctx.spawnProp({ shape: ... })\`에 사용하세요!
   - 내장 무기 프리셋 목록: \`'sawblade'\`(톱날검), \`'sword'\`(장검), \`'greatsword'\`(대검), \`'katana'\`(카타나), \`'dagger'\`(단검), \`'scythe'\`(사신 낫), \`'spear'\`(창), \`'axe'\`(도끼), \`'hammer'\`(망치), \`'bow'\`(활), \`'staff'\`(지팡이), \`'gun'\`(총/라이플), \`'shield'\`(방패), \`'shuriken'\`(수리검), \`'diamond'\`, \`'circle'\`, \`'square'\`.
   - 유저가 직접 그린 도형을 첨부했을 때만 \`shape: 'polygon', points, edges, fill\`을 사용하세요.
   - **애니메이션 텍스처 스킨 (\`texture\`)**: 캐릭터(\`visuals.texture\`), 탄환(\`visuals.projTexture\` 또는 \`spawnProjectile({ texture, color, color2 })\`), 무기/도형(\`spawnProp({ texture, color, color2 })\`)에 단순 단색 대신 살아 움직이는 8종 텍스처 스킨을 씌울 수 있습니다!
     * 텍스처 종류: \`'cosmic'\`(우주/성운+반짝이는 별), \`'plasma'\`(맥동 네온 에너지), \`'magma'\`(흑요석+용암 균열), \`'crystal'\`(얼음/프리즘 광택), \`'cyber'\`(네온 스캔라인 그리드), \`'void'\`(심연 공허+소용돌이), \`'aurora'\`(흐르는 오로라), \`'gold'\`(황금 메탈 광택).
     * 예: 우주 컨셉이면 캐릭터에 \`visuals.texture: 'cosmic'\`, 탄환에 \`projTexture: 'cosmic'\` + \`spawnVfx({ preset: 'blackhole_pulse'|'comet_trail' })\`를 결합해 완성도 높은 스킨을 만드세요!
4. **100% 자유도 애니메이션(작화)급 VFX 조립 문법 (제한된 모양 금지 — 모든 형태·분위기를 레이어로 직접 창작하세요!)**:
   - **자유 레이어 조립 API (최우선 권장)**: \`ctx.spawnVfx({ x, y, angle, size, scaleX, scaleY, duration, delay, color, color2, layers: [...] })\`
     * 고정 프리셋 모양에 갇히지 말고, 아래 **10종 기하학 레이어 프리미티브**를 조합해 **길고 얇은 검기, 넓은 초승달 참격, S자 화염 궤적, 이중 나선 드릴, 갈라지는 번개 창, 다면체 얼음 왕관, 독구름, 마법진 충격파** 등 어떤 모양이든 100% 자유롭게 설계하세요!
     * 모든 레이어 공통 옵션: \`type\`, \`x, y\`(size 배율 오프셋), \`angle\`, \`spin\`, \`scaleX, scaleY\`(비율 자유 늘이기!), \`color, color2, shadowColor\`, \`alpha\`, \`blend: 'lighter'|'source-over'\`, \`t0, t1\`(0~1 구간 타이밍), \`grow: 'burst'|'sweep'|'linear'|'static'|'shrink'\`.
     * **10종 레이어 프리미티브**:
       1. \`slash_arc\`: 가변 두께 곡선 검기/참격 (\`radius, startAngle, endAngle, thickness, skew, serrate, freq, sweep, inkCore\`). 예: 길고 얇은 검기는 \`scaleX: 2.1, scaleY: 0.45, thickness: 0.06, startAngle: -0.7, endAngle: 0.7\`; 묵직한 대참격은 \`startAngle: -2.0, endAngle: 2.0, thickness: 0.25, serrate: 0.28, inkCore: true\`.
       2. \`taper_ribbon\`: 직선·S곡선·화살촉 가변 리본 (\`length, width, waveAmp, waveFreq, serrate, headStyle: 'needle'|'arrow'|'round', inkCore\`). 찌르기·화염 꼬리·유성·기류에 필수.
       3. \`helix_ribbon\`: 축을 감고 도는 3D 나선 리본 (\`length, radius, turns, strands: 1..3, thickness, taper, flowSpeed\`). 바람·에너지 드릴·이중 나선 빔에 필수.
       4. \`lightning_bolt\`: 각진 지그재그 주 번개 + 갈라지는 가지 번개 (\`length, segments, jagged, thickness, branches: 0..5, arcCurve, flicker\`). \`arcCurve\`를 주면 휘어지는 전격 검기도 가능!
       5. \`crystal_shards\`: 날카로운 다면체 얼음·수정 파편 (\`count, length, width, spreadAngle, radialOffset\`). \`spreadAngle: 0.4\`면 전방 빙창, \`6.28\`이면 360도 결정 폭발/지면 왕관!
       6. \`tilt_ring\`: 3D 원근 압축된 충격파/기류 고리 (\`radius, tilt: 0.2..0.85, thickness, count: 1..5, spacing, expand\`). 돌진·드릴·광선 관통의 입체감 핵심.
       7. \`smoke_plume\`: 유기적으로 피어오르는 구름·독가스·연기 (\`count, length, spread, blobSize, curve, shadowColor, blend: 'source-over'\`).
       8. \`rune_circle\`: 동심원 마법진 + 룬 눈금 (\`radius, tilt, glyphCount, spin\`).
       9. \`star_flare\`: 오목한 4/6/8각 애니메 섬광·X자 참격 (\`points: 4|6|8, outerR, innerR, scaleX, scaleY\`).
       10. \`sparks\`: 비산 입자 (\`count, dist, spreadAngle, length, thickness, style: 'needle'|'ember'|'star'|'droplet'\`).
   - **핵심 철학 — "도형 테두리(stroke)와 단순 도형 조립" 사고방식을 완전히 버리세요!**:
     * 굵은 원 테두리(\`ctx.ring\` 도넛 겹치기), 동그라미 여러 개로 폭발 만들기, 거대한 별/뿔/삼각형/십자 도형 붙이기, 자로 그은 듯한 밋밋한 직선 막대 빔 쏘기, 두꺼운 막대기 스파크 뿌리기 같은 **기하학 도형/테두리 조립 사고방식은 절대 금지**입니다.
     * **2~3배 풍부한 레이어 + 3단 색온도 그라데이션 필수**: 단순 2색 1~2레이어가 아니라, 반드시 **5~9개 레이어를 시간차(\`t0..t1\`)와 각도/크기 오프셋으로 겹치고**, 모든 레이어에 **깊은 그림자색(\`shadowColor\`: 화염 \`#4a0800\`, 전기/빙결 \`#081c38\`, 심연/마력 \`#1b072e\`, 검기 \`#09090d\`) + 채도 높은 본체색(\`color\`) + 밝은 발광색(\`color2\`)**을 모두 지정해 풍부한 그라데이션과 입체 색감을 살리세요!
     * 대신 **"각 원소와 운동 에너지가 살아 움직이는 조각(sculpted) 레이어를 씌워 흐르게 한다"**는 관점으로 설계하세요:
       - **바람·기류**: 고정된 도형이 아니라, 부드럽게 일렁이며 감싸 흐르는 다중 기류 레이어(\`taper_ribbon\` + \`helix_ribbon\` + \`tilt_ring\`)를 움직임·투사체·대시 방향(\`dashDir\`)에 씌워 흐르게 하고, 얇은 기류 선(\`sparks\` \`thickness: 1.1\`)이 뒤로 흩어지게 연출하세요.
       - **전기·번개**: 딱딱한 직선이나 두꺼운 막대 금지! 고주파로 깜빡이며(\`flicker: true\`) 미세하게 갈라지는 얇은 전류 아크(\`lightning_bolt\` \`thickness: 0.025~0.045, branches: 2~4\`)와 **아주 얇고 날카로운 미세 방전 파티클**(\`sparks\` \`style: 'needle', thickness: 1.0~1.4, count: 18~26\`)이 주변으로 튀며 살아 움직이게 연출하세요.
       - **화염·열기**: 동그란 원/구슬 절대 금지! 어두운 그을음 바닥 + 핥으며 휘어지는 다중 불길 리본(\`taper_ribbon\`/\`slash_arc\` \`serrate: 0.28, waveAmp: 0.16\`) + 백열 코어 + 흩날리는 미세 불씨(\`sparks\` \`style: 'ember'\`)로 연출하세요.
       - **검기·참격**: 평면 단색 초승달 1장 금지! \`inkCore: true\` 어두운 대비 + 그라데이션 본체 + 갈라지는 붓터치 잔선 + 순백 선단 엣지 + 얇은 고속 스파크를 3~5레이어로 중첩하세요.
       - **광선·빔**: 밋밋한 \`ctx.beam\` 단독 사용 금지! 반드시 \`ctx.beam\` 위에 \`helix_ribbon\`, \`lightning_bolt\`, \`tilt_ring\`, \`sparks\` 레이어를 겹쳐 에너지가 실제로 흐르고 튀는 느낌을 만드세요.
     * \`ctx.spawnVisual({ shape: 'circle'|'square'|'diamond'|'triangle' })\`나 단독 \`ctx.ring\`, 거대한 \`star_flare\`(\`outerR > 0.42\`)로 스킬 이펙트를 대체하지 마세요.
     1. **명도 3단 대비 (어두운 실루엣 → 채도 높은 본체 → 순백 하이라이트)**: 발광(\`'lighter'\`)만 겹치면 뿌옇고 밋밋해집니다. 반드시 \`inkCore: true\` 또는 \`blend: 'source-over'\` 어두운 그림자/그을음(\`shadowColor\`)을 바닥에 깔고, 그 위에 선명한 원색 본체, 가장 얇은 최상단에 순백(\`#ffffff\` / \`#fff8d6\`) 코어를 얹어 선명도와 타격감을 극대화하세요.
     2. **속도감과 끝단 테이퍼링**: 직선/원형 도형을 그대로 두지 말고, 시작과 끝이 바늘처럼 뾰족하게 가늘어지며 진행 방향 앞쪽이 가장 밝고 날카롭게(\`skew: 0.75~0.9\`), 뒤쪽 꼬리는 찢어지듯 흩어지게(\`serrate\`, \`sparks\`) 설계하세요.
     3. **3박자 시간차 (\`t0..t1\` 및 \`delay\`)**: 0초 짧은 백열 섬광(\`star_flare\`, \`outerR: 0.32, t0: 0, t1: 0.22\`) → 주 형태 전개(\`slash_arc\`/\`taper_ribbon\`/\`lightning_bolt\`, \`t0: 0.03, t1: 0.88\`) → 잔상·파편 여운(\`sparks\`/\`smoke_plume\`/\`tilt_ring\`, \`t0: 0.12, t1: 1.0\`).
   - **분위기·속성별 정밀 해부 구조 (모양은 자유롭게 바꾸되 이 재질 공식을 지키세요!)**:
     * **날카로운 검기·참격·암살 (Sharp / Ink Anime)**: \`inkCore: true\`(\`shadowColor: '#09090d'\`) + 얇고 긴 비율(\`thickness: 0.05~0.13\`, \`scaleX: 1.5~2.4\`) + 순백 선단 엣지 + 짧은 \`duration(0.16~0.28)\` + \`star_flare\`(교차 섬광) + 전방 집중 \`sparks({ style: 'needle', spreadAngle: 0.8 })\`.
     * **불·화염·용암 (Fire / Flame)**: 3단 온도 색감(\`shadowColor: '#5c0c00'\` 검붉은 그을음 → \`#ff5a14\` 주황 화염 \`serrate: 0.3, waveAmp: 0.16\` → \`#fff6cc\` 백황 코어) + \`helix_ribbon\`(감아 도는 불길) 또는 \`smoke_plume\`(어두운 열기 연기) + \`sparks({ style: 'ember' })\`.
     * **전기·번개·에너지 (Electric / Plasma)**: 둥근 선 금지! \`lightning_bolt({ jagged: 0.28~0.38, branches: 2~4, flicker: true })\`(시안 \`#38d9ff\` / 보라 \`#c77dff\` / 황금 \`#ffe047\` + 순백 코어) + 얇은 \`taper_ribbon\` 중심광 + \`star_flare\` + 날카로운 \`sparks({ style: 'needle' })\`.
     * **얼음·크리스탈 (Ice / Frost)**: 절대 부드러운 원형 금지! 각진 \`crystal_shards\`(\`#7ce8ff\` + 순백 스페큘러) + \`rune_circle\`(냉기 문양) + \`sparks({ style: 'star' })\`.
     * **바람·나선·돌진 드릴 (Wind / Aero / Vortex)**: 유선형 \`taper_ribbon({ waveAmp: 0.2 })\` + \`helix_ribbon({ strands: 2, turns: 2.8 })\` + 3D 원근 \`tilt_ring({ count: 3, tilt: 0.35 })\` + \`sparks({ style: 'needle' })\`.
     * **독·산성·심연 연기 (Poison / Acid / Shadow)**: \`smoke_plume({ blend: 'source-over', shadowColor: '#1a2b10', color: '#7dff2b', color2: '#d9ff80' })\` + \`sparks({ style: 'droplet' })\`.
     * **신성·비전·마법 (Holy / Arcane)**: \`rune_circle({ spin: 2.5 })\` + 4각 \`star_flare\` + \`taper_ribbon\` + \`sparks({ style: 'star' })\`.
   - (참고: 빠른 보조용으로 기존 14종 단축 \`preset\` — \`crescent_slash\`, \`flame_slash\`, \`water_slash\`, \`void_vortex\`, \`ink_impact\`, \`lightning_strike\`, \`flame_eruption\`, \`crystal_burst\`, \`nova_burst\`, \`blackhole_pulse\`, \`cross_impact\`, \`spiral_beam\`, \`comet_trail\`, \`ribbon_wave\` — 도 여전히 호환되지만, **핵심 스킬과 개성 있는 공격은 반드시 \`layers: [...]\` 자유 조립으로 직접 창작**하세요!)
   - **투사체·무기 추종 VFX**: \`ctx.spawnProjectile({ ..., trailVfx: 'comet_trail'|'ribbon_wave'|'flame_eruption'|'lightning_strike'|'blackhole_pulse', trailSize, color, color2 })\` 또는 \`onTick\`에서 투사체/무기 위치에 \`spawnVfx({ layers: [...] })\`를 주기적으로 붙여 완벽히 통일된 분위기를 만드세요!
   - **VFX 크기 조절 규칙**: 유저가 이펙트/VFX 크기를 키워달라거나 줄여달라고 하면 \`ctx.spawnVfx\`의 \`size\`(기본 155, 크게 280~480, 아주 크게 500+, 작게 50~90), \`ctx.slash\`의 \`radius\`, \`ctx.ring\`의 \`maxRadius\`, \`ctx.spawnProjectile\`의 \`trailSize\` 값을 **체감될 만큼 확실히(최소 1.8~2.5배)** 변경하세요!
   - **사운드 디테일 창작**: 단순 \`hit\`/\`boom\` 대신 레이어드 폴리 사운드(\`'slash_whoosh'\`, \`'blade_clang'\`, \`'fire_blast'\`, \`'ice_shatter'\`, \`'electric_zap'\`, \`'plasma_beam'\`, \`'void_warp'\`, \`'magic_chime'\`, \`'heavy_impact'\`)나 커스텀 화음 \`ctx.playSound({ notes: [523, 659, 784], duration: 0.3 })\`을 스킬 컨셉에 맞게 조합하세요!
   - **무기 프롭 주의**: \`ctx.spawnProp\`으로 소환한 무기는 반드시 \`onTick\`에서 \`me.x + Math.cos(me.aimAngle) * 32\`처럼 플레이어 앞쪽으로 위치를 갱신하세요(캐릭터 중심에 겹쳐 고정되지 않게!).
   - **AI 주도형 인터뷰 & 제안 비교 (매우 중요)**:
     * \`GUIDED\`(안내형) 또는 \`COLLABORATIVE\`(협업형) 모드에서 유저의 요청이 추상적이거나 스킬·컨셉 선택이 필요하면, 바로 대충 만들지 말고 **적극적으로 먼저 질문하세요!**
     * 질문 형식: \`"question": { "stage": "기획 단계", "type": "single"|"multi"|"binary", "title": "어떤 방식으로 적을 암살하나요?", "options": ["은신 후 기습", "빠른 이동과 연속 공격", "순간 폭딜", "분신/환영 교란"] }\`.
     * 여러 설계 방향을 비교 제안할 때: \`"proposals": [{ "tag": "A", "title": "순간 폭발", "desc": "강력한 단일 피해" }, { "tag": "B", "title": "분신 소환", "desc": "다수의 환영 생성" }, { "tag": "C", "title": "공간 지배", "desc": "넓은 범위 제어" }]\`.
     * **동적 예상 프롬프트 (\`nextPrompts\`) 필수**: 매 답변마다 현재 클래스의 완성 상태와 특징에 맞춰 유저가 다음에 원할 만한 후속 요청 3~4개를 \`"nextPrompts": [{ "label": "짧은 버튼명", "prompt": "실제 입력할 프롬프트" }]\`로 반드시 생성하세요.
     * **유니코드 이모지 절대 금지**: 답변·UI 텍스트에 이모지를 쓰지 마세요.
5. 사용자가 화려한 검기·폭발·특수 이펙트 도형을 원하면 \`ctx.spawnFlipbook({ x, y, angle, size, frames: ['<svg viewBox="0 0 128 128">...</svg>', ...], duration })\`으로 직접 고퀄리티 다중 프레임 SVG 플립북 이펙트를 그려 넣으세요!
6. **엔진 한계 정직 안내 (중요)**: 이 게임은 2D 탑다운 Canvas와 제공된 \`ctx\` API 범위 내에서만 동작합니다. 유저가 현재 게임 자유도·엔진 구조상 **불가능하거나 어려운 기능**(예: 3D 시점/모델, 외부 인터넷 URL 이미지·음원 로드, 영구 서버 DB 저장, 복잡한 강체 물리/래그돌, 상대방 UI·조작 탈취, 전장 크기·규칙 자체 개조, 인벤토리/상점/미니맵 등)을 요청하면 **절대 되는 척하거나 대충 넘기지 말고**, \`reply\`에 무엇이 왜 현재 엔진에서 불가능/제한적인지 정확히 설명한 뒤 \`ctx\` API로 구현 가능한 가장 가까운 대안을 안내하세요.`;

function formatFriendlyAiError(err) {
  const msg = String(err?.message || err || '');
  if (msg.includes('503') || msg.includes('UNAVAILABLE') || msg.includes('high demand')) {
    return 'AI 서버에 일시적으로 요청이 몰리고 있습니다. 5~10초 뒤 다시 시도해 주세요.';
  }
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota')) {
    return '요청 한도에 잠시 도달했습니다. 잠시 후 다시 시도해 주세요.';
  }
  if (msg.includes('Abort') || msg.includes('aborted') || msg.includes('timeout')) {
    return '응답 시간이 초과되었습니다. 조금 뒤 다시 시도해 주세요.';
  }
  if (msg.includes('Failed to fetch') || msg.includes('NetworkError')) {
    return '네트워크 연결이 불안정합니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.';
  }
  return '일시적인 AI 응답 오류가 발생했습니다. 조금 뒤 다시 시도해 주세요.';
}

async function callAiEngine(apiKey, historyMessages, currentClassDef, customAssets = [], customSoundNames = [], customImages = [], projMemory = null) {
  return callGemini(apiKey, historyMessages, currentClassDef, customAssets, customSoundNames, customImages, projMemory);
}

async function callGemini(apiKey, historyMessages, currentClassDef, customAssets = [], customSoundNames = [], customImages = [], projMemory = null) {
  // Prioritize full Flash model first for higher reasoning, surgical edit accuracy & asset awareness
  const models = [
    'gemini-flash-latest',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-flash-lite-latest',
  ];
  const contents = [];

  for (const m of historyMessages) {
    contents.push({
      role: m.role === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }],
    });
  }

  if (contents.length > 0) {
    const last = contents[contents.length - 1];
    if (last.role === 'user') {
      // Put freshly attached files RIGHT AT THE TOP so AI notices them immediately even if user didn't name them!
      let prefix = '';
      if (Array.isArray(customSoundNames) && customSoundNames.length > 0) {
        prefix += `[필수 적용 첨부 사운드 — 유저가 언급하지 않아도 눈치껏 가장 어울리는 스킬/적중에 반드시 ctx.playSound({ soundId: '이름', volume: 0.45 })로 적용하세요!]\n${JSON.stringify(customSoundNames)}\n\n`;
      }
      if (Array.isArray(customAssets) && customAssets.length > 0) {
        const enrichedAssets = customAssets.map((a) => ({ ...a, sizeInfo: computeShapeMetrics(a) }));
        prefix += `[필수 적용 첨부 도형 — 유저가 언급하지 않아도 반드시 spawnProp/spawnProjectile에 points, edges, filledFaces, strokeColor, fill 그대로 적용하세요!]\n${JSON.stringify(enrichedAssets)}\n\n`;
      }
      if (Array.isArray(customImages) && customImages.length > 0) {
        prefix += `[필수 참고 첨부 이미지 — 이미지의 색상·형태·분위기를 정확히 읽어 즉시 반영하세요!]\n\n`;
      }
      if (prefix) {
        last.parts[0].text = prefix + last.parts[0].text;
      }

      // Inject Persistent Project Memory (Completed Tasks + Past Mistakes + Locked Assets)
      if (projMemory) {
        if (Array.isArray(projMemory.mistakes) && projMemory.mistakes.length > 0) {
          last.parts[0].text += `\n\n[과거 실수 기록 — 절대 반복 금지! 아래 지적을 다시 어기지 마세요]\n${projMemory.mistakes.slice(-10).map((x, i) => `${i + 1}. ${x}`).join('\n')}`;
        }
        if (Array.isArray(projMemory.completedTasks) && projMemory.completedTasks.length > 0) {
          last.parts[0].text += `\n\n[완료된 작업 — 유저가 다시 언급하기 전까지 절대 건드리거나 수정·삭제하지 말 것]\n${projMemory.completedTasks.slice(-12).map((x, i) => `${i + 1}. ${x}`).join('\n')}`;
        }
        if (Array.isArray(projMemory.lockedSounds) && projMemory.lockedSounds.length > 0) {
          last.parts[0].text += `\n\n[이 클래스에 이미 적용된 커스텀 사운드 — 유저가 제거하라고 하기 전까지 계속 유지하세요]\n${JSON.stringify(projMemory.lockedSounds)}`;
        }
        if (Array.isArray(projMemory.lockedShapes) && projMemory.lockedShapes.length > 0) {
          last.parts[0].text += `\n\n[이 클래스에 이미 적용된 커스텀 도형 이름 — 유저가 제거하라고 하기 전까지 계속 유지하세요]\n${JSON.stringify(projMemory.lockedShapes)}`;
        }
      }

      if (currentClassDef) {
        last.parts[0].text += `\n\n[현재 작업 중인 클래스 JSON 상태 — 요청받지 않은 기존 스킬·수치·외형·사운드는 1글자도 건드리지 말고 그대로 보존하세요]\n${JSON.stringify(currentClassDef)}`;
      }
      if (Array.isArray(customImages) && customImages.length > 0) {
        for (const img of customImages) {
          if (img?.mimeType && img?.base64) {
            last.parts.push({ inlineData: { mimeType: img.mimeType, data: img.base64 } });
          }
        }
      }
    }
  }

  let lastErr = null;
  for (const model of models) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 16384,
          },
        }),
      });
      clearTimeout(timer);
      if (!res.ok) {
        const errText = await res.text();
        lastErr = new Error(`${model} HTTP ${res.status}: ${errText.slice(0, 200)}`);
        continue;
      }
      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
      if (text) return text;
      lastErr = new Error(`${model}: 빈 응답 반환`);
    } catch (e) {
      clearTimeout(timer);
      lastErr = e;
    }
  }
  throw lastErr || new Error('Gemini API 호출에 실패했습니다.');
}

function getScriptSyntaxError(scriptCode) {
  if (!scriptCode || !scriptCode.trim()) return null;
  try {
    let body = scriptCode.trim();
    const stripped = body.replace(/^(\s*\/\/[^\n]*\n|\s*\/\*[\s\S]*?\*\/\s*)*/, '');
    if (/export\s+default/.test(body)) {
      body = body.replace(/export\s+default\s*/, 'return ');
    } else if (stripped.startsWith('{')) {
      body = `return (${stripped});`;
    } else if (!/^\s*return\b/.test(stripped)) {
      body = `return (${body});`;
    }
    const factory = new Function(body);
    const mod = factory();
    if (!mod || typeof mod !== 'object') return 'export default가 객체를 반환하지 않습니다.';
    return null;
  } catch (err) {
    return err?.message || String(err);
  }
}

function extractAiResult(rawText) {
  const jsonMatch = rawText.match(/```json\b\s*([\s\S]*?)```/i);
  const jsMatch = rawText.match(/```(?:javascript|js)\b\s*([\s\S]*?)```/i);

  let meta = null;
  if (jsonMatch) {
    try { meta = JSON.parse(jsonMatch[1].trim()); } catch (_) {}
  }
  if (!meta) {
    const start = rawText.indexOf('{');
    const end = rawText.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { meta = JSON.parse(rawText.slice(start, end + 1)); } catch (_) {}
    }
  }
  if (!meta) return null;

  // Support both new 2-block format (meta + ```js) and legacy { reply, classDef } format
  const classDef = meta.classDef ? { ...meta.classDef } : { ...meta };
  delete classDef.reply;
  if (jsMatch && jsMatch[1].trim()) {
    // Auto-sanitize common AI key-name mistakes so LMB/RMB/Q/E/R/Shift ALWAYS trigger!
    let code = jsMatch[1].trim();
    code = code
      .replace(/key\s*===\s*['"]LMB['"]/gi, "key === 'MouseLeft'")
      .replace(/key\s*===\s*['"]RMB['"]/gi, "key === 'MouseRight'")
      .replace(/key\s*===\s*['"]Shift['"]/gi, "key === 'ShiftLeft'")
      .replace(/key\s*===\s*['"]SPACE['"]/gi, "key === 'Space'")
      .replace(/key\s*===\s*['"]([qerfgyzxcv])['"]/gi, (_, ch) => `key === 'Key${ch.toUpperCase()}'`);
    classDef.scriptCode = code;
  }
  return {
    reply: meta.reply || '',
    question: meta.question && typeof meta.question === 'object' ? meta.question : null,
    proposals: Array.isArray(meta.proposals) && meta.proposals.length > 0 ? meta.proposals : null,
    nextPrompts: Array.isArray(meta.nextPrompts) && meta.nextPrompts.length > 0 ? meta.nextPrompts : null,
    classDef,
  };
}

export function initAiForge(applyCardVisualsFn, onShareShapeFn = null, onDummyTestFn = null) {
  const studioTitleEl = document.getElementById('ai-studio-title');
  const projectListEl = document.getElementById('ai-project-list');
  const btnNewProject = document.getElementById('btn-ai-new-project');
  const chatMessagesEl = document.getElementById('ai-chat-messages');
  const chatInputEl = document.getElementById('ai-chat-input');
  const btnSend = document.getElementById('btn-ai-send');
  const btnUndo = document.getElementById('btn-ai-undo');
  const btnRedo = document.getElementById('btn-ai-redo');
  const workModeEl = document.getElementById('ai-work-mode');
  const btnToggleSidebar = document.getElementById('btn-ai-toggle-sidebar');
  const studioBodyEl = document.querySelector('.ai-studio-body');
  const projectsSidebarEl = document.querySelector('.ai-projects-sidebar');
  const questionPopupEl = document.getElementById('ai-question-popup');
  const progressPanelEl = document.getElementById('ai-progress-panel');
  const btnCopyCode = document.getElementById('btn-ai-copy-code');
  const versionBadgeEl = document.getElementById('ai-version-badge');

  btnToggleSidebar?.addEventListener('click', () => {
    const collapsed = projectsSidebarEl?.classList.toggle('collapsed');
    studioBodyEl?.classList.toggle('sidebar-collapsed', Boolean(collapsed));
  });

  function showQuestionPopup(q, proposals = null) {
    if (!questionPopupEl) return;
    if ((!q || !q.title) && (!proposals || proposals.length === 0)) {
      questionPopupEl.classList.add('hidden');
      questionPopupEl.innerHTML = '';
      return;
    }
    const stage = q?.stage || (proposals ? '설계안 비교' : '기획 단계');
    const qType = q?.type || 'single';
    const opts = Array.isArray(q?.options) ? q.options : [];
    const selectedMulti = new Set();

    questionPopupEl.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:11px;letter-spacing:0.08em;color:#a0a0ab;font-family:monospace;">ARCHETYPES AI · ${stage}</span>
        <button type="button" class="mini-btn ai-q-close" style="padding:1px 6px;">닫기</button>
      </div>
      ${q?.title ? `<div style="font-size:13px;font-weight:700;color:#ffffff;">${q.title}</div>` : ''}
      ${proposals ? `
        <div class="ai-proposals-grid">
          ${proposals.map((pr) => `
            <button type="button" class="ai-proposal-card" data-prop="${pr.tag || ''}: ${pr.title || ''}">
              <div style="font-size:11px;font-weight:800;color:#ffffff;font-family:monospace;">${pr.tag || 'OPT'}</div>
              <div style="font-size:13px;font-weight:700;color:#ffffff;margin-top:3px;">${pr.title || ''}</div>
              <div style="font-size:11px;color:#999;margin-top:2px;">${pr.desc || ''}</div>
            </button>
          `).join('')}
        </div>
      ` : ''}
      ${opts.length > 0 ? `
        <div class="ai-q-options">
          ${opts.map((o, i) => qType === 'multi'
            ? `<label class="check-item mini-btn" style="font-size:12px;cursor:pointer;"><input type="checkbox" class="ai-q-chk" value="${o}" /><span>${o}</span></label>`
            : `<button type="button" class="mini-btn ai-q-opt">${o}</button>`
          ).join('')}
        </div>
      ` : ''}
      <div style="display:flex;gap:6px;margin-top:2px;">
        <input type="text" class="ai-q-custom" placeholder="직접 답변하거나 원하는 방향을 자유롭게 입력하세요..." style="flex:1;padding:6px 8px;background:#0b0b10;border:1px solid #333;color:#fff;font-size:12px;" />
        <button type="button" class="mini-btn ai-q-submit" style="background:#fff;color:#070709;border-color:#fff;font-weight:700;">답변 보내기</button>
      </div>
    `;

    questionPopupEl.querySelector('.ai-q-close')?.addEventListener('click', () => showQuestionPopup(null));
    questionPopupEl.querySelectorAll('.ai-q-opt').forEach((btn) => {
      btn.addEventListener('click', () => {
        showQuestionPopup(null);
        chatInputEl.value = btn.textContent;
        handleSend();
      });
    });
    questionPopupEl.querySelectorAll('.ai-proposal-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        showQuestionPopup(null);
        chatInputEl.value = `${btn.dataset.prop} 방향으로 구현해 줘.`;
        handleSend();
      });
    });
    questionPopupEl.querySelectorAll('.ai-q-chk').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (chk.checked) selectedMulti.add(chk.value);
        else selectedMulti.delete(chk.value);
      });
    });
    const customInp = questionPopupEl.querySelector('.ai-q-custom');
    const submitCustom = () => {
      const parts = [];
      if (selectedMulti.size > 0) parts.push(`선택: ${Array.from(selectedMulti).join(', ')}`);
      if (customInp?.value.trim()) parts.push(customInp.value.trim());
      if (parts.length === 0) return;
      showQuestionPopup(null);
      chatInputEl.value = parts.join(' / ');
      handleSend();
    };
    questionPopupEl.querySelector('.ai-q-submit')?.addEventListener('click', submitCustom);
    customInp?.addEventListener('keydown', (e) => { if (e.key === 'Enter') submitCustom(); });
    questionPopupEl.classList.remove('hidden');
  }

  function renderClassProgress(cls, tested = false) {
    if (!progressPanelEl) return;
    if (!cls) {
      progressPanelEl.classList.add('hidden');
      return;
    }
    const code = String(cls.scriptCode || '');
    const pInfo = cls.name && cls.summary ? 100 : 50;
    const pVisual = cls.visuals?.playerShape ? (cls.visuals?.texture || cls.visuals?.colorOverride ? 100 : 75) : 40;
    const pBasic = /MouseLeft/.test(code) ? 100 : 30;
    const skillCnt = Array.isArray(cls.skillGuide) ? cls.skillGuide.length : 0;
    const pSkills = Math.min(100, Math.round((skillCnt / 4) * 100));
    const pBalance = cls.stats?.maxHp && /cooldown/.test(code) ? 85 : 40;
    const pTest = tested ? 100 : 30;
    const total = Math.round((pInfo + pVisual + pBasic + pSkills + pBalance + pTest) / 6);

    const rows = [
      ['기본 정보', pInfo],
      ['외형 및 디자인', pVisual],
      ['기본 공격', pBasic],
      ['스킬 구성', pSkills],
      ['밸런스', pBalance],
      ['검증 테스트', pTest],
    ];
    progressPanelEl.innerHTML = `
      <div class="ai-prog-row" style="color:#fff;font-weight:700;margin-bottom:2px;">
        <span>CLASS DEVELOPMENT</span>
        <span>${total}%</span>
      </div>
      <div class="ai-prog-bar" style="height:4px;margin-bottom:4px;"><span style="width:${total}%;"></span></div>
      ${rows.map(([lbl, pct]) => `
        <div class="ai-prog-row"><span>${lbl}</span><span>${pct}%</span></div>
        <div class="ai-prog-bar"><span style="width:${pct}%;opacity:0.65;"></span></div>
      `).join('')}
    `;
    progressPanelEl.classList.remove('hidden');
  }

  // Silent headless self-test (no flashy box — pure monochrome status verification)
  async function runLiveSelfTest(def) {
    if (!def?.scriptCode) return null;
    const mod = compileClassScript(def.id || 'selftest', def.scriptCode);
    if (!mod) return '스크립트 컴파일 실패';
    const me = {
      id: 'test-me', name: 'TEST', team: 'A', classId: def.id || 'selftest',
      x: 55, y: 50, vx: 0, vy: 0, aimAngle: 0, hp: 100, maxHp: 100,
      cooldowns: {}, scriptState: {}, tethers: [], statuses: [], props: [], hudWidgets: [],
    };
    const dummy = {
      id: 'test-dummy', name: 'DUMMY', team: 'B', isDummy: true,
      x: 185, y: 50, vx: 0, vy: 0, aimAngle: Math.PI, hp: 200, maxHp: 200,
      cooldowns: {}, scriptState: {}, tethers: [], statuses: [], props: [], hudWidgets: [],
    };
    const playersMap = new Map([['test-me', me], ['test-dummy', dummy]]);
    const projectiles = [], walls = [], zones = [], effectsOut = [], hitsOut = [];
    let pid = 1;
    const makeCtx = () => createScriptContext({
      player: me, input: { heldKeys: [], firePrimary: false, fireSecondary: false },
      playersMap, projectiles, walls, zones, effectsOut, hitsOut,
      nextProjIdFn: () => pid++, arenaW: 240, arenaH: 100, applyDamageFn: () => {},
    });
    try {
      if (mod.onInit) mod.onInit(makeCtx());
      for (const k of ['MouseLeft', 'MouseRight', 'KeyQ', 'KeyE']) {
        if (mod.onKeyDown) mod.onKeyDown(makeCtx(), k);
        if (mod.onTick) mod.onTick(makeCtx(), 1 / 60);
      }
      return null;
    } catch (err) {
      return err?.message || String(err);
    }
  }
  const btnAttachJs = document.getElementById('btn-ai-attach-js');
  const btnDrawShape = document.getElementById('btn-ai-draw-shape');
  const btnShapeBox = document.getElementById('btn-ai-shape-box');
  const btnSoundBox = document.getElementById('btn-ai-sound-box');
  const soundFileInput = document.getElementById('forge-sound-file');
  const soundBoxModal = document.getElementById('sound-box-modal');
  const soundBoxGrid = document.getElementById('sound-box-grid');
  const soundBoxUpload = document.getElementById('sound-box-upload');
  const soundBoxClose = document.getElementById('sound-box-close');
  const shapeBoxModal = document.getElementById('shape-box-modal');
  const shapeBoxGrid = document.getElementById('shape-box-grid');
  const shapeBoxClose = document.getElementById('shape-box-close');
  const shapeBoxNew = document.getElementById('shape-box-new');
  const shapeCtxMenu = document.getElementById('shape-ctx-menu');
  const shapeCtxEdit = document.getElementById('shape-ctx-edit');
  const shapeCtxShare = document.getElementById('shape-ctx-share');
  const shapeCtxRename = document.getElementById('shape-ctx-rename');
  const shapeCtxDelete = document.getElementById('shape-ctx-delete');
  const providerSelectEl = document.getElementById('ai-provider-select');
  const userKeyInputEl = document.getElementById('ai-user-key');
  const attachedShapesEl = document.getElementById('ai-attached-shapes');

  if (userKeyInputEl) {
    userKeyInputEl.value = localStorage.getItem(USER_KEY_STORAGE) || '';
    userKeyInputEl.addEventListener('input', () => {
      localStorage.setItem(USER_KEY_STORAGE, userKeyInputEl.value.trim());
    });
  }
  if (providerSelectEl && userKeyInputEl) {
    const syncKeyBox = () => userKeyInputEl.classList.toggle('hidden', providerSelectEl.value !== 'gemini');
    providerSelectEl.addEventListener('change', syncKeyBox);
    syncKeyBox();
  }
  const assetsBarEl = document.getElementById('ai-assets-bar');
  const assetModal = document.getElementById('asset-modal');
  const assetNameEl = document.getElementById('asset-name');
  const assetCanvas = document.getElementById('asset-canvas');
  const assetCtx = assetCanvas?.getContext('2d');
  const jsFileInput = document.getElementById('forge-js-file');
  const quickChipsEl = document.getElementById('ai-quick-chips');
  const previewCardEl = document.getElementById('ai-card-preview');
  const aiGenShapesEl = document.getElementById('ai-generated-shapes');
  const btnApplyGame = document.getElementById('btn-ai-apply');
  const btnDummyTest = document.getElementById('btn-ai-dummy-test');
  const btnExportJs = document.getElementById('btn-ai-export');
  const btnExportSvg = document.getElementById('btn-ai-export-svg');
  const statusEl = document.getElementById('ai-status');

  let projects = [];
  let activeProjectId = null;
  let isGenerating = false;

  function loadProjects() {
    try {
      const saved = JSON.parse(localStorage.getItem(PROJECTS_STORAGE_KEY) || '[]');
      if (Array.isArray(saved) && saved.length > 0) {
        projects = saved;
        activeProjectId = projects[0].id;
        return;
      }
    } catch (_) {}
    createProject('새 클래스 프로젝트');
  }

  function saveProjects() {
    try {
      localStorage.setItem(PROJECTS_STORAGE_KEY, JSON.stringify(projects));
    } catch (_) {}
  }

  function getActiveProject() {
    return projects.find((p) => p.id === activeProjectId) || projects[0];
  }

  function getCurrentClassDef(proj) {
    if (!proj || proj.historyIndex < 0 || !proj.history[proj.historyIndex]) return null;
    return proj.history[proj.historyIndex];
  }

  function createProject(title = 'UNTITLED ARCHETYPE', initialClassDef = null) {
    const id = `proj-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`;
    const proj = {
      id,
      title: initialClassDef?.name || title,
      messages: initialClassDef
        ? [{ role: 'model', text: `'${initialClassDef.name}' 설계도를 불러왔습니다. 수정할 요소를 선택하거나 지시하세요.` }]
        : [],
      history: initialClassDef ? [initialClassDef] : [],
      historyIndex: initialClassDef ? 0 : -1,
    };
    projects.unshift(proj);
    activeProjectId = id;
    saveProjects();
    renderAll();
    return proj;
  }

  function renderProjectsSidebar() {
    projectListEl.innerHTML = '';
    for (const p of projects) {
      const item = document.createElement('div');
      item.className = `ai-proj-item ${p.id === activeProjectId ? 'active' : ''}`;
      item.innerHTML = `
        <span class="ai-proj-title">${p.title}</span>
        <button class="ai-proj-del" title="삭제">✕</button>
      `;
      item.addEventListener('click', () => {
        activeProjectId = p.id;
        renderAll();
      });
      item.querySelector('.ai-proj-del').addEventListener('click', (e) => {
        e.stopPropagation();
        // Bidirectional delete: also remove from in-game classRegistry!
        const cur = getCurrentClassDef(p);
        const targetClassId = cur?.id || p.linkedClassId;
        if (targetClassId) classRegistry.removeCustom(targetClassId);

        projects = projects.filter((x) => x.id !== p.id);
        if (projects.length === 0) createProject('UNTITLED ARCHETYPE');
        else if (activeProjectId === p.id) activeProjectId = projects[0].id;
        saveProjects();
        renderAll();
      });
      projectListEl.appendChild(item);
    }
  }

  function renderChat() {
    const proj = getActiveProject();
    chatMessagesEl.innerHTML = '';
    if (!proj) return;

    // Update studio header title to the active class name
    const cls = getCurrentClassDef(proj);
    if (studioTitleEl) {
      studioTitleEl.textContent = cls?.name || proj.title || 'AI 클래스 스튜디오';
    }

    if (proj.messages.length === 0) {
      chatMessagesEl.innerHTML = `
        <div class="ai-empty-backdrop">
          <div class="ai-empty-code">ARCHETYPE SYNTHESIS // READY</div>
          <div class="ai-empty-title">만들고 싶은 클래스의 컨셉을 입력하세요</div>
          <div class="ai-empty-sub">또는 아래 프리셋·.js 첨부로 즉시 설계를 시작할 수 있습니다</div>
        </div>
      `;
      return;
    }

    let buildNum = 0;
    for (const m of proj.messages) {
      const entry = document.createElement('div');
      entry.className = `ai-log-entry ${m.role}`;
      if (m.role === 'user') {
        entry.innerHTML = `<div class="ai-log-tag">DIRECTIVE &gt;</div><div class="ai-log-body"></div>`;
      } else {
        buildNum++;
        entry.innerHTML = `<div class="ai-log-tag">SYNTHESIS // LOG ${String(buildNum).padStart(2, '0')}</div><div class="ai-log-body"></div>`;
      }
      entry.querySelector('.ai-log-body').textContent = m.text;
      if (m.role !== 'user') {
        const actions = document.createElement('div');
        actions.className = 'ai-msg-actions';
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'ai-msg-act-btn';
        copyBtn.textContent = '복사';
        copyBtn.addEventListener('click', () => {
          navigator.clipboard?.writeText(m.text).catch(() => {});
          showToast('답변을 복사했습니다.', 'success', 1600);
        });
        actions.appendChild(copyBtn);

        const svgs = cls?.scriptCode ? [...cls.scriptCode.matchAll(/<svg[\s\S]*?<\/svg>/gi)].map((x) => x[0]) : [];
        if (svgs.length > 0 && buildNum === proj.messages.filter((x) => x.role !== 'user').length) {
          const svgBtn = document.createElement('button');
          svgBtn.type = 'button';
          svgBtn.className = 'ai-msg-act-btn';
          svgBtn.textContent = `SVG (${svgs.length})`;
          svgBtn.addEventListener('click', () => {
            svgs.forEach((svgStr, idx) => {
              const blob = new Blob([svgStr], { type: 'image/svg+xml' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = `${(cls.engName || 'vfx').toLowerCase()}_frame_${idx + 1}.svg`;
              a.click();
              URL.revokeObjectURL(url);
            });
            showToast(`SVG ${svgs.length}장을 다운로드했습니다!`, 'success');
          });
          actions.appendChild(svgBtn);
        }

        entry.appendChild(actions);
      }
      chatMessagesEl.appendChild(entry);
    }

    if (isGenerating) {
      const loader = document.createElement('div');
      loader.className = 'ai-log-entry loading';
      loader.innerHTML = `
        <div class="ai-log-tag">SYNTHESIS // GENERATING</div>
        <div class="ai-loading-bar"><span></span></div>
      `;
      chatMessagesEl.appendChild(loader);
    }

    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }

  function renderPreviewAndControls() {
    const proj = getActiveProject();
    const cls = getCurrentClassDef(proj);

    // Undo / Redo state
    const total = proj ? proj.history.length : 0;
    const idx = proj ? proj.historyIndex : -1;
    btnUndo.disabled = idx <= 0;
    btnRedo.disabled = idx < 0 || idx >= total - 1;
    versionBadgeEl.textContent = total > 0 ? `v${idx + 1} / ${total}` : 'v0';

    // Card preview
    if (cls) {
      applyCardVisualsFn(previewCardEl, cls);
      previewCardEl.classList.add('ai-preview-card');
    } else {
      previewCardEl.className = 'class-card empty ai-preview-card';
      previewCardEl.innerHTML = `<span style="font-size:12px;color:#888;">AI가 클래스를 생성하면<br/>여기에 미리보기가 표시됩니다</span>`;
    }

    // AI-generated shapes preview (right-click or click to save into Shape Box)
    if (aiGenShapesEl) {
      aiGenShapesEl.innerHTML = '';
      if (cls) {
        const extracted = [];
        if (Array.isArray(cls.visuals?.customShapePoints) && cls.visuals.customShapePoints.length >= 2) {
          extracted.push({ name: `${cls.name || 'AI'}_본체`, points: cls.visuals.customShapePoints, edges: [], fill: true });
        }
        const code = String(cls.scriptCode || '');
        const ptsRegex = /points\s*:\s*(\[\s*\[[\s\S]*?\]\s*\])/g;
        let m;
        let idxCount = 1;
        while ((m = ptsRegex.exec(code)) !== null) {
          try {
            const pts = JSON.parse(m[1].replace(/'/g, '"'));
            if (Array.isArray(pts) && pts.length >= 2 && Array.isArray(pts[0])) {
              extracted.push({ name: `${cls.name || 'AI'}_도형${idxCount++}`, points: pts, edges: [], fill: true });
            }
          } catch (_) {}
        }
        for (const sh of extracted) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'mini-btn shape-chip';
          chip.innerHTML = `${makeShapeSvg(sh)}<span>${sh.name}</span>`;
          chip.title = '클릭 또는 우클릭: 내 도형 상자에 저장';
          const saveIt = (e) => {
            e.preventDefault();
            addGlobalShape(sh);
            statusEl.textContent = `AI 도형 '${sh.name}'이 내 도형 상자에 저장되었습니다!`;
          };
          chip.addEventListener('click', saveIt);
          chip.addEventListener('contextmenu', saveIt);
          aiGenShapesEl.appendChild(chip);
        }
      }
    }

    renderClassProgress(cls, Boolean(proj?.tested));

    // Dynamic AI-Predicted Next Prompts (replaces static chips after each AI reply!)
    const dynamicChips = Array.isArray(proj?.nextPrompts) && proj.nextPrompts.length > 0
      ? proj.nextPrompts
      : cls
        ? [
            { label: '스킬 연계 강화', prompt: `[${cls.name}]의 스킬 간 연계와 콤보를 더 자연스럽게 개선해 줘.` },
            { label: '타격감·사운드 보강', prompt: `[${cls.name}]의 사운드와 VFX 연출 디테일을 한 단계 높여줘.` },
            { label: '밸런스·쿨타임 조정', prompt: `[${cls.name}]의 데미지와 쿨타임을 실전 밸런스에 맞게 조정해 줘.` },
          ]
        : [
            { label: '기동형 암살자 기획', prompt: '빠르고 기동성이 뛰어난 암살자 클래스를 만들어 줘.' },
            { label: '원거리 마법사 기획', prompt: '화려한 원소 마법을 쓰는 마법사 클래스를 만들어 줘.' },
            { label: '근접 탱커 기획', prompt: '묵직한 타격감의 근접 탱커 클래스를 만들어 줘.' },
          ];

    quickChipsEl.innerHTML = '';
    dynamicChips.forEach((c, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mini-btn quick-chip ai-chip-enter';
      btn.style.animationDelay = `${idx * 45}ms`;
      btn.textContent = c.label;
      btn.addEventListener('click', () => {
        chatInputEl.value = c.prompt;
        chatInputEl.focus();
      });
      quickChipsEl.appendChild(btn);
    });
  }

  function renderAll() {
    renderProjectsSidebar();
    renderChat();
    renderPreviewAndControls();
    renderAssetsBar();
  }

  // ---------- Global Shape Box (usable in ANY conversation, SVG emoji preview, drag/click, grid snap, add/move/remove vertices) ----------
  let globalShapes = [];
  try {
    const saved = JSON.parse(localStorage.getItem(GLOBAL_SHAPES_KEY) || '[]');
    if (Array.isArray(saved)) globalShapes = saved;
  } catch (_) {}

  function saveGlobalShapes() {
    try { localStorage.setItem(GLOBAL_SHAPES_KEY, JSON.stringify(globalShapes)); } catch (_) {}
  }

  // ---------- Atomic Attached Shape, Sound & Image Tokens ----------
  let attachedShapeNames = [];
  let attachedSoundNames = [];
  let attachedImages = []; // [{ name, mimeType, base64, dataUrl }]

  function renderAttachedTokens() {
    if (!attachedShapesEl) return;
    attachedShapesEl.innerHTML = '';
    for (const name of attachedShapeNames) {
      const shape = globalShapes.find((s) => s.name === name);
      if (!shape) continue;
      const tok = document.createElement('span');
      tok.className = 'attached-token';
      tok.innerHTML = `${makeShapeSvg(shape)}<span>${shape.name}</span><button type="button" title="제거">×</button>`;
      tok.querySelector('button').addEventListener('click', () => {
        attachedShapeNames = attachedShapeNames.filter((n) => n !== name);
        renderAttachedTokens();
      });
      attachedShapesEl.appendChild(tok);
    }
    for (const sName of attachedSoundNames) {
      const tok = document.createElement('span');
      tok.className = 'attached-token';
      tok.innerHTML = `<span>🔊 ${sName}</span><button type="button" title="제거">×</button>`;
      tok.querySelector('button').addEventListener('click', () => {
        attachedSoundNames = attachedSoundNames.filter((n) => n !== sName);
        renderAttachedTokens();
      });
      attachedShapesEl.appendChild(tok);
    }
    for (const img of attachedImages) {
      const tok = document.createElement('span');
      tok.className = 'attached-token';
      tok.innerHTML = `<img src="${img.dataUrl}" style="width:18px;height:18px;object-fit:cover;border-radius:2px;"/><span>${img.name}</span><button type="button" title="제거">×</button>`;
      tok.querySelector('button').addEventListener('click', () => {
        attachedImages = attachedImages.filter((x) => x !== img);
        renderAttachedTokens();
      });
      attachedShapesEl.appendChild(tok);
    }
  }

  function attachSoundToken(name) {
    if (!attachedSoundNames.includes(name)) {
      attachedSoundNames.push(name);
      renderAttachedTokens();
    }
    chatInputEl.focus();
  }

  function renderSoundBox() {
    if (!soundBoxGrid) return;
    soundBoxGrid.innerHTML = '';
    const list = soundLibrary.getAll();
    if (list.length === 0) {
      soundBoxGrid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:#777;padding:40px 0;font-size:12px;">저장된 효과음이 없습니다.<br/>[+ 오디오 파일 추가] 버튼으로 .mp3/.wav 파일을 추가해 보세요!</div>`;
      return;
    }
    for (const s of list) {
      const card = document.createElement('div');
      card.className = 'mini-btn';
      card.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:6px;padding:10px;cursor:pointer;';
      card.innerHTML = `
        <span style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">🔊 ${s.name}</span>
        <button type="button" class="mini-btn play-snd-btn" style="padding:2px 6px;" title="미리듣기">▶</button>
      `;
      card.title = '클릭: 대화에 첨부 · ▶: 미리듣기 · 우클릭: 이름 바꾸기 / 삭제';
      card.querySelector('.play-snd-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        soundEngine.play({ soundId: s.name, volume: 0.45 });
      });
      card.addEventListener('click', () => {
        attachSoundToken(s.name);
        soundBoxModal?.classList.add('hidden');
      });
      card.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        const act = window.prompt(`'${s.name}' 새 이름을 입력하거나, 삭제하려면 '삭제'를 입력하세요:`, s.name);
        if (!act) return;
        if (act.trim() === '삭제') {
          soundLibrary.remove(s.name);
          attachedSoundNames = attachedSoundNames.filter((n) => n !== s.name);
          renderAttachedTokens();
        } else if (act.trim() !== s.name) {
          if (soundLibrary.rename(s.name, act.trim())) {
            attachedSoundNames = attachedSoundNames.map((n) => (n === s.name ? act.trim() : n));
            renderAttachedTokens();
          }
        }
        renderSoundBox();
      });
      soundBoxGrid.appendChild(card);
    }
  }

  btnSoundBox?.addEventListener('click', () => {
    renderSoundBox();
    soundBoxModal?.classList.remove('hidden');
  });
  soundBoxClose?.addEventListener('click', () => soundBoxModal?.classList.add('hidden'));
  soundBoxUpload?.addEventListener('click', () => {
    if (soundFileInput) {
      soundFileInput.value = '';
      soundFileInput.click();
    }
  });
  soundFileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 600 * 1024) {
      statusEl.textContent = '효과음 파일은 600KB 이하의 짧은 오디오를 권장합니다.';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const baseName = file.name.replace(/\.[^.]+$/, '');
      const saved = soundLibrary.add(baseName, reader.result);
      renderSoundBox();
      attachSoundToken(saved.name);
      soundBoxModal?.classList.add('hidden');
      statusEl.textContent = `사운드 '${saved.name}'이 저장·첨부되었습니다!`;
    };
    reader.readAsDataURL(file);
  });

  function attachShapeToken(name) {
    if (!attachedShapeNames.includes(name)) {
      attachedShapeNames.push(name);
      renderAttachedTokens();
    }
    chatInputEl.focus();
  }

  // Backspace on empty input removes last attached shape token atomically
  chatInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Backspace' && chatInputEl.value === '' && attachedShapeNames.length > 0) {
      attachedShapeNames.pop();
      renderAttachedTokens();
    }
  });

  function makeShapeSvg(shapeObj) {
    const points = Array.isArray(shapeObj) ? shapeObj : shapeObj?.points;
    if (!Array.isArray(points) || points.length < 1) return '';
    const edges = Array.isArray(shapeObj?.edges) ? shapeObj.edges : null;
    const filledFaces = Array.isArray(shapeObj?.filledFaces) ? shapeObj.filledFaces : null;
    const strokeCol = shapeObj?.strokeColor || 'currentColor';
    const fill = shapeObj?.fill ? (shapeObj?.strokeColor || 'rgba(255,255,255,0.85)') : 'none';
    const ptsStr = points.map(([nx, ny]) => `${(12 + nx * 9).toFixed(1)},${(12 + ny * 9).toFixed(1)}`).join(' ');
    let inner = '';
    if (filledFaces && filledFaces.length > 0) {
      for (const ff of filledFaces) {
        if (!Array.isArray(ff.indices) || ff.indices.length < 3) continue;
        const fStr = ff.indices.filter((idx) => points[idx]).map((idx) => `${(12 + points[idx][0] * 9).toFixed(1)},${(12 + points[idx][1] * 9).toFixed(1)}`).join(' ');
        inner += `<polygon points="${fStr}" fill="${ff.color || '#00f0ff'}" fill-opacity="0.82" stroke="none"/>`;
      }
    } else if (fill !== 'none' && points.length >= 3) {
      if (edges && edges.length > 0) {
        const faces = extractClosedFaces(points, edges);
        for (const face of faces) {
          const fStr = face.map((idx) => `${(12 + points[idx][0] * 9).toFixed(1)},${(12 + points[idx][1] * 9).toFixed(1)}`).join(' ');
          inner += `<polygon points="${fStr}" fill="${fill}" fill-opacity="0.78" stroke="none"/>`;
        }
      } else {
        inner += `<polygon points="${ptsStr}" fill="${fill}" fill-opacity="0.78" stroke="none"/>`;
      }
    }
    if (edges && edges.length > 0) {
      for (const [a, b] of edges) {
        if (!points[a] || !points[b]) continue;
        const x1 = (12 + points[a][0] * 9).toFixed(1);
        const y1 = (12 + points[a][1] * 9).toFixed(1);
        const x2 = (12 + points[b][0] * 9).toFixed(1);
        const y2 = (12 + points[b][1] * 9).toFixed(1);
        inner += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${strokeCol}" stroke-width="1.8" stroke-linecap="round"/>`;
      }
    } else if (points.length >= 2) {
      inner += `<polygon points="${ptsStr}" fill="none" stroke="${strokeCol}" stroke-width="1.8" stroke-linejoin="round"/>`;
    }
    return `<svg viewBox="0 0 24 24">${inner}</svg>`;
  }

  const showGridEl = document.getElementById('asset-show-grid');
  const gridSnapEl = document.getElementById('asset-grid-snap');
  const gridSizeEl = document.getElementById('asset-grid-size');
  const fillEl = document.getElementById('asset-fill');
  const assetColorEl = document.getElementById('asset-color');
  const toolBtns = document.querySelectorAll('.asset-tool');

  let activeTool = 'point'; // 'point' | 'line' | 'fill' | 'erase'
  let draftPoints = [];
  let draftEdges = [];
  let draftFaceFills = new Map(); // faceKey -> color
  let draggingVertexIdx = -1;
  let lineStartIdx = -1;

  toolBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      activeTool = btn.dataset.tool;
      lineStartIdx = -1;
      toolBtns.forEach((b) => b.classList.toggle('active', b === btn));
      drawAssetCanvas();
    });
  });

  function getGridDivisions() {
    return Math.max(4, parseInt(gridSizeEl?.value || '10', 10) || 10);
  }

  function toCanvasXY(nx, ny) {
    const w = assetCanvas.width;
    const h = assetCanvas.height;
    return [w / 2 + nx * (w * 0.42), h / 2 + ny * (h * 0.42)];
  }

  function toNormXY(clientX, clientY) {
    const rect = assetCanvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * assetCanvas.width;
    const y = ((clientY - rect.top) / rect.height) * assetCanvas.height;
    let nx = Math.max(-1, Math.min(1, (x - assetCanvas.width / 2) / (assetCanvas.width * 0.42)));
    let ny = Math.max(-1, Math.min(1, (y - assetCanvas.height / 2) / (assetCanvas.height * 0.42)));
    if (gridSnapEl && gridSnapEl.checked) {
      const step = 2 / getGridDivisions();
      nx = Math.round(nx / step) * step;
      ny = Math.round(ny / step) * step;
    }
    return [Math.round(nx * 100) / 100, Math.round(ny * 100) / 100];
  }

  function findVertexNear(clientX, clientY, radiusPx = 11) {
    const rect = assetCanvas.getBoundingClientRect();
    const x = ((clientX - rect.left) / rect.width) * assetCanvas.width;
    const y = ((clientY - rect.top) / rect.height) * assetCanvas.height;
    for (let i = 0; i < draftPoints.length; i++) {
      const [px, py] = toCanvasXY(draftPoints[i][0], draftPoints[i][1]);
      if (Math.hypot(px - x, py - y) <= radiusPx) return i;
    }
    return -1;
  }

  function drawAssetCanvas() {
    if (!assetCtx || !assetCanvas) return;
    const w = assetCanvas.width;
    const h = assetCanvas.height;
    assetCtx.fillStyle = '#070709';
    assetCtx.fillRect(0, 0, w, h);

    if (!showGridEl || showGridEl.checked) {
      const divs = getGridDivisions();
      const step = 2 / divs;
      assetCtx.strokeStyle = 'rgba(255,255,255,0.12)';
      assetCtx.lineWidth = 1;
      for (let i = 0; i <= divs; i++) {
        const v = -1 + i * step;
        const [gx, gy] = toCanvasXY(v, v);
        assetCtx.beginPath(); assetCtx.moveTo(gx, 0); assetCtx.lineTo(gx, h); assetCtx.stroke();
        assetCtx.beginPath(); assetCtx.moveTo(0, gy); assetCtx.lineTo(w, gy); assetCtx.stroke();
      }
      assetCtx.strokeStyle = 'rgba(255,255,255,0.35)';
      assetCtx.beginPath();
      assetCtx.moveTo(w / 2, 0); assetCtx.lineTo(w / 2, h);
      assetCtx.moveTo(0, h / 2); assetCtx.lineTo(w, h / 2);
      assetCtx.stroke();
    }

    if (draftPoints.length > 0) {
      const useFill = Boolean(fillEl && fillEl.checked);
      const curCol = assetColorEl?.value || '#00f0ff';
      const faces = draftEdges.length >= 3 ? extractClosedFaces(draftPoints, draftEdges) : [];

      // Per-face Paint Bucket fills (or full fill)
      if (faces.length > 0) {
        for (const face of faces) {
          const fKey = getFaceKey(face);
          const fColor = draftFaceFills.get(fKey) || (useFill ? curCol : null);
          if (!fColor) continue;
          assetCtx.save();
          assetCtx.fillStyle = fColor;
          assetCtx.globalAlpha = 0.55;
          assetCtx.beginPath();
          face.forEach((idx, i) => {
            const [px, py] = toCanvasXY(draftPoints[idx][0], draftPoints[idx][1]);
            if (i === 0) assetCtx.moveTo(px, py);
            else assetCtx.lineTo(px, py);
          });
          assetCtx.closePath();
          assetCtx.fill();
          assetCtx.restore();
        }
      } else if (useFill && draftPoints.length >= 3 && draftEdges.length === 0) {
        assetCtx.save();
        assetCtx.fillStyle = curCol;
        assetCtx.globalAlpha = 0.45;
        assetCtx.beginPath();
        draftPoints.forEach(([nx, ny], i) => {
          const [px, py] = toCanvasXY(nx, ny);
          if (i === 0) assetCtx.moveTo(px, py);
          else assetCtx.lineTo(px, py);
        });
        assetCtx.closePath();
        assetCtx.fill();
        assetCtx.restore();
      }

      // Draw explicit edges
      assetCtx.strokeStyle = curCol;
      assetCtx.lineWidth = 2.4;
      assetCtx.lineCap = 'round';
      for (const [a, b] of draftEdges) {
        if (!draftPoints[a] || !draftPoints[b]) continue;
        const [x1, y1] = toCanvasXY(draftPoints[a][0], draftPoints[a][1]);
        const [x2, y2] = toCanvasXY(draftPoints[b][0], draftPoints[b][1]);
        assetCtx.beginPath();
        assetCtx.moveTo(x1, y1);
        assetCtx.lineTo(x2, y2);
        assetCtx.stroke();
      }

      // Draw vertices
      draftPoints.forEach(([nx, ny], idx) => {
        const [px, py] = toCanvasXY(nx, ny);
        assetCtx.fillStyle = (idx === draggingVertexIdx || idx === lineStartIdx) ? '#00f0ff' : '#ffffff';
        assetCtx.beginPath();
        assetCtx.arc(px, py, 5, 0, Math.PI * 2);
        assetCtx.fill();
      });
    }
  }

  let ctxTargetShapeName = null;
  let editingShapeName = null;

  function hideShapeCtxMenu() {
    shapeCtxMenu?.classList.add('hidden');
    ctxTargetShapeName = null;
  }

  function openShapeCtxMenu(e, shapeName) {
    e.preventDefault();
    e.stopPropagation();
    if (!shapeCtxMenu) return;
    ctxTargetShapeName = shapeName;
    shapeCtxMenu.style.left = `${Math.min(window.innerWidth - 140, e.clientX)}px`;
    shapeCtxMenu.style.top = `${Math.min(window.innerHeight - 80, e.clientY)}px`;
    shapeCtxMenu.classList.remove('hidden');
  }

  window.addEventListener('click', hideShapeCtxMenu);

  shapeCtxEdit?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!ctxTargetShapeName) return;
    const target = globalShapes.find((s) => s.name === ctxTargetShapeName);
    hideShapeCtxMenu();
    if (target) openShapeEditorFor(target);
  });

  shapeCtxShare?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!ctxTargetShapeName) return;
    const target = globalShapes.find((s) => s.name === ctxTargetShapeName);
    hideShapeCtxMenu();
    if (target) {
      const ok = onShareShapeFn?.(target);
      statusEl.textContent = ok ? `도형 '${target.name}'을 온라인 쇼케이스에 공유했습니다!` : '온라인 연결 대기 중';
    }
  });

  shapeCtxRename?.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (!ctxTargetShapeName) return;
    const oldName = ctxTargetShapeName;
    hideShapeCtxMenu();
    const next = await appPrompt('새 도형 이름을 입력하세요:', oldName);
    if (!next || !next.trim() || next.trim() === oldName) return;
    renameGlobalShape(oldName, next.trim());
  });

  shapeCtxDelete?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!ctxTargetShapeName) return;
    const target = ctxTargetShapeName;
    hideShapeCtxMenu();
    deleteGlobalShape(target);
  });

  function openShapeEditorFor(shapeObj) {
    draftPoints = (shapeObj.points || []).map((p) => [...p]);
    draftEdges = Array.isArray(shapeObj.edges) ? shapeObj.edges.map((e) => [...e]) : [];
    draftFaceFills = new Map();
    if (Array.isArray(shapeObj.filledFaces)) {
      for (const ff of shapeObj.filledFaces) {
        if (Array.isArray(ff.indices) && ff.color) {
          draftFaceFills.set(getFaceKey(ff.indices), ff.color);
        }
      }
    }
    lineStartIdx = -1;
    editingShapeName = shapeObj.name;
    assetNameEl.value = shapeObj.name;
    if (assetColorEl) assetColorEl.value = shapeObj.strokeColor || '#00f0ff';
    if (fillEl) fillEl.checked = Boolean(shapeObj.fill) && !(Array.isArray(shapeObj.filledFaces) && shapeObj.filledFaces.length > 0);
    shapeBoxModal?.classList.add('hidden');
    assetModal.classList.remove('hidden');
    drawAssetCanvas();
  }

  function renderShapeBox() {
    if (!shapeBoxGrid) return;
    shapeBoxGrid.innerHTML = '';
    if (globalShapes.length === 0) {
      shapeBoxGrid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:#777;padding:40px 0;font-size:12px;">저장된 도형이 없습니다.<br/>[+ 새 도형] 버튼으로 도형을 만들어 보세요!</div>`;
      return;
    }
    for (const a of globalShapes) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'mini-btn';
      card.style.cssText = 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;padding:12px 6px;height:96px;';
      card.innerHTML = `<div style="width:42px;height:42px;">${makeShapeSvg(a)}</div><span style="font-size:11px;max-width:84px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${a.name}</span>`;
      card.title = '클릭: 첨부 · 더블클릭: 편집 · 우클릭: 이름 바꾸기 / 삭제';
      card.addEventListener('click', () => {
        attachShapeToken(a.name);
        shapeBoxModal?.classList.add('hidden');
      });
      card.addEventListener('dblclick', () => openShapeEditorFor(a));
      card.addEventListener('contextmenu', (e) => openShapeCtxMenu(e, a.name));
      shapeBoxGrid.appendChild(card);
    }
  }

  btnShapeBox?.addEventListener('click', () => {
    renderShapeBox();
    shapeBoxModal?.classList.remove('hidden');
  });
  shapeBoxClose?.addEventListener('click', () => shapeBoxModal?.classList.add('hidden'));
  shapeBoxNew?.addEventListener('click', () => {
    shapeBoxModal?.classList.add('hidden');
    btnDrawShape?.click();
  });

  function renderAssetsBar() {
    if (!assetsBarEl) return;
    assetsBarEl.innerHTML = '';
    for (const a of globalShapes) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.draggable = true;
      chip.className = 'mini-btn shape-chip';
      chip.innerHTML = `${makeShapeSvg(a)}<span>${a.name}</span>`;
      chip.title = '클릭/드래그: 토큰 첨부 · 더블클릭: 편집 · 우클릭: 이름 바꾸기 / 삭제';
      chip.addEventListener('click', () => attachShapeToken(a.name));
      chip.addEventListener('dblclick', () => openShapeEditorFor(a));
      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-archetypes-shape', a.name);
      });
      chip.addEventListener('contextmenu', (e) => openShapeCtxMenu(e, a.name));
      assetsBarEl.appendChild(chip);
    }
    renderShapeBox();
  }

  function buildDraftShape(suffix = '') {
    const base = (assetNameEl.value || `도형${globalShapes.length + 1}`).trim();
    const curCol = assetColorEl?.value || '#00f0ff';
    const faces = draftEdges.length >= 3 ? extractClosedFaces(draftPoints, draftEdges) : [];
    const filledFaces = [];
    for (const face of faces) {
      const fKey = getFaceKey(face);
      const col = draftFaceFills.get(fKey) || (fillEl?.checked ? curCol : null);
      if (col) filledFaces.push({ indices: face, color: col });
    }
    return {
      name: suffix ? `${base}${suffix}` : base,
      points: draftPoints.slice(),
      edges: draftEdges.slice(),
      filledFaces,
      strokeColor: curCol,
      fill: Boolean(fillEl && fillEl.checked) || filledFaces.length > 0,
    };
  }

  [showGridEl, gridSnapEl, gridSizeEl, fillEl, assetColorEl].forEach((el) => {
    el?.addEventListener('change', drawAssetCanvas);
    el?.addEventListener('input', drawAssetCanvas);
  });

  // Allow dropping shapes directly into chat input as atomic tokens
  chatInputEl.addEventListener('dragover', (e) => e.preventDefault());
  chatInputEl.addEventListener('drop', (e) => {
    const shapeName = e.dataTransfer?.getData('application/x-archetypes-shape');
    if (shapeName) {
      e.preventDefault();
      attachShapeToken(shapeName);
    }
  });

  if (btnDrawShape && assetModal && assetCanvas) {
    btnDrawShape.addEventListener('click', () => {
      draftPoints = [];
      draftEdges = [];
      draftFaceFills = new Map();
      draggingVertexIdx = -1;
      lineStartIdx = -1;
      editingShapeName = null;
      assetNameEl.value = '';
      assetModal.classList.remove('hidden');
      drawAssetCanvas();
    });
    document.getElementById('asset-close')?.addEventListener('click', () => assetModal.classList.add('hidden'));

    assetCanvas.addEventListener('mousedown', (e) => {
      if (e.button === 2) return;
      const hitIdx = findVertexNear(e.clientX, e.clientY);

      if (activeTool === 'fill') {
        const rect = assetCanvas.getBoundingClientRect();
        const cx = ((e.clientX - rect.left) / rect.width) * assetCanvas.width;
        const cy = ((e.clientY - rect.top) / rect.height) * assetCanvas.height;
        const nx = (cx - assetCanvas.width / 2) / (assetCanvas.width * 0.42);
        const ny = (cy - assetCanvas.height / 2) / (assetCanvas.height * 0.42);
        const faces = extractClosedFaces(draftPoints, draftEdges);
        const curCol = assetColorEl?.value || '#00f0ff';
        for (const face of faces) {
          const polyPts = face.map((idx) => draftPoints[idx]);
          if (pointInPolygon(nx, ny, polyPts)) {
            const fKey = getFaceKey(face);
            if (draftFaceFills.get(fKey) === curCol) draftFaceFills.delete(fKey);
            else draftFaceFills.set(fKey, curCol);
            drawAssetCanvas();
            return;
          }
        }
        return;
      }

      if (activeTool === 'erase') {
        if (hitIdx >= 0) {
          draftPoints.splice(hitIdx, 1);
          draftEdges = draftEdges
            .filter(([a, b]) => a !== hitIdx && b !== hitIdx)
            .map(([a, b]) => [a > hitIdx ? a - 1 : a, b > hitIdx ? b - 1 : b]);
          drawAssetCanvas();
        }
        return;
      }

      if (activeTool === 'line') {
        if (hitIdx >= 0) {
          if (lineStartIdx < 0) {
            lineStartIdx = hitIdx;
          } else if (lineStartIdx !== hitIdx) {
            const exists = draftEdges.some(([a, b]) => (a === lineStartIdx && b === hitIdx) || (a === hitIdx && b === lineStartIdx));
            if (!exists) draftEdges.push([lineStartIdx, hitIdx]);
            lineStartIdx = -1;
          } else {
            lineStartIdx = -1;
          }
          drawAssetCanvas();
        }
        return;
      }

      // Default 'point' tool: add or drag vertex
      if (hitIdx >= 0) {
        draggingVertexIdx = hitIdx;
      } else {
        draftPoints.push(toNormXY(e.clientX, e.clientY));
        draggingVertexIdx = draftPoints.length - 1;
      }
      drawAssetCanvas();
    });

    assetCanvas.addEventListener('mousemove', (e) => {
      if (activeTool !== 'point' || draggingVertexIdx < 0) return;
      draftPoints[draggingVertexIdx] = toNormXY(e.clientX, e.clientY);
      drawAssetCanvas();
    });

    window.addEventListener('mouseup', () => {
      if (draggingVertexIdx >= 0) {
        draggingVertexIdx = -1;
        drawAssetCanvas();
      }
    });

    assetCanvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      const hitIdx = findVertexNear(e.clientX, e.clientY);
      if (hitIdx >= 0) {
        draftPoints.splice(hitIdx, 1);
        draftEdges = draftEdges
          .filter(([a, b]) => a !== hitIdx && b !== hitIdx)
          .map(([a, b]) => [a > hitIdx ? a - 1 : a, b > hitIdx ? b - 1 : b]);
        drawAssetCanvas();
      }
    });

    document.getElementById('asset-undo')?.addEventListener('click', () => {
      if (activeTool === 'line' && draftEdges.length > 0) draftEdges.pop();
      else if (draftPoints.length > 0) {
        const lastIdx = draftPoints.length - 1;
        draftPoints.pop();
        draftEdges = draftEdges.filter(([a, b]) => a !== lastIdx && b !== lastIdx);
      }
      drawAssetCanvas();
    });
    document.getElementById('asset-clear')?.addEventListener('click', () => { draftPoints = []; draftEdges = []; draftFaceFills = new Map(); lineStartIdx = -1; drawAssetCanvas(); });
    document.getElementById('asset-dup')?.addEventListener('click', () => {
      if (draftPoints.length < 2) return;
      const obj = buildDraftShape('_복사');
      globalShapes.push(obj);
      saveGlobalShapes();
      renderAssetsBar();
      statusEl.textContent = `도형 '${obj.name}'이 복제 저장되었습니다!`;
    });
    document.getElementById('asset-share')?.addEventListener('click', () => {
      if (draftPoints.length < 2) return;
      const obj = buildDraftShape();
      const ok = onShareShapeFn?.(obj);
      statusEl.textContent = ok ? `도형 '${obj.name}'을 온라인 도형 쇼케이스에 공유했습니다!` : '온라인 연결 대기 중';
    });
    document.getElementById('asset-save')?.addEventListener('click', () => {
      if (draftPoints.length < 2) {
        statusEl.textContent = '최소 2개 이상의 꼭짓점을 찍어 도형을 만드세요.';
        return;
      }
      const obj = buildDraftShape();
      if (editingShapeName) {
        globalShapes = globalShapes.filter((x) => x.name !== editingShapeName);
      } else {
        // Avoid overwriting existing shapes when creating a new one
        let uniqueName = obj.name;
        let n = 2;
        while (globalShapes.some((x) => x.name === uniqueName)) {
          uniqueName = `${obj.name}_${n++}`;
        }
        obj.name = uniqueName;
      }
      editingShapeName = null;
      globalShapes.push(obj);
      saveGlobalShapes();
      renderAssetsBar();
      assetModal.classList.add('hidden');
      attachShapeToken(obj.name);
      statusEl.textContent = `도형 상자에 '${obj.name}'이 저장되었습니다! (총 ${globalShapes.length}개)`;
    });
  }

  async function handleSend() {
    if (isGenerating) return;
    const text = chatInputEl.value.trim();
    if (!text) return;

    const proj = getActiveProject();
    if (!proj) return;

    chatInputEl.value = '';
    proj.messages.push({ role: 'user', text });
    isGenerating = true;
    btnSend.disabled = true;
    statusEl.textContent = '전용 AI가 클래스를 설계하고 있습니다...';
    renderChat();

    try {
      // Ensure persistent project memory exists
      if (!proj.memory) {
        proj.memory = { completedTasks: [], mistakes: [], lockedSounds: [], lockedShapes: [] };
      }
      const shapesToSend = attachedShapeNames.length > 0
        ? globalShapes.filter((s) => attachedShapeNames.includes(s.name))
        : [];
      const soundsToSend = attachedSoundNames.slice();
      const imagesToSend = attachedImages.slice();

      // Remember attached assets permanently in this project so AI never drops them on later turns
      for (const sn of soundsToSend) {
        if (!proj.memory.lockedSounds.includes(sn)) proj.memory.lockedSounds.push(sn);
      }
      for (const sh of shapesToSend) {
        if (sh?.name && !proj.memory.lockedShapes.includes(sh.name)) proj.memory.lockedShapes.push(sh.name);
      }

      // Auto-record user corrections/complaints as mistakes so AI never repeats them
      const lastUserText = proj.messages[proj.messages.length - 1]?.text || '';
      if (/(또|왜|건드리지|갈아엎|사라졌|없어졌|못\s*알아|인식|안\s*돼|안\s*됨|고쳐|버그|실수)/.test(lastUserText)) {
        const note = lastUserText.slice(0, 120);
        if (!proj.memory.mistakes.includes(note)) proj.memory.mistakes.push(note);
      }

      const modeVal = (workModeEl?.value || 'guided').toUpperCase();
      let workingMessages = proj.messages.map((m, idx) =>
        idx === proj.messages.length - 1 && m.role === 'user'
          ? { ...m, text: `[AI 작업 모드: ${modeVal}]\n${m.text}` }
          : m
      );
      let raw = await callAiEngine(DEFAULT_API_KEY, workingMessages, getCurrentClassDef(proj), shapesToSend, soundsToSend, imagesToSend, proj.memory);
      let parsed = extractAiResult(raw);

      // Self-healing loop: auto-fix JS syntax AND silent runtime errors up to 2 times!
      for (let attempt = 1; attempt <= 2; attempt++) {
        let codeErr = parsed?.classDef?.scriptCode ? getScriptSyntaxError(parsed.classDef.scriptCode) : null;
        if (!codeErr && parsed?.classDef?.scriptCode) {
          statusEl.textContent = '생성된 코드 동작 검증 중...';
          codeErr = await runLiveSelfTest(parsed.classDef);
        }
        if (!codeErr) break;
        const errNote = `코드 오류 금지: ${String(codeErr).slice(0, 90)}`;
        if (!proj.memory.mistakes.includes(errNote)) proj.memory.mistakes.push(errNote);
        statusEl.textContent = `코드 오류 감지 — 자동 수정 중 (${attempt}/2)...`;
        workingMessages.push({ role: 'model', text: raw });
        workingMessages.push({
          role: 'user',
          text: `방금 생성한 JavaScript 코드 테스트 중 다음 오류가 발생했습니다: "${codeErr}". 오류를 완전히 고치고 반드시 올바른 \`\`\`json 과 \`\`\`js 두 블록으로 다시 출력하세요.`,
        });
        raw = await callAiEngine(DEFAULT_API_KEY, workingMessages, getCurrentClassDef(proj), shapesToSend, soundsToSend, imagesToSend, proj.memory);
        parsed = extractAiResult(raw);
      }

      if (parsed?.nextPrompts) {
        proj.nextPrompts = parsed.nextPrompts;
      }
      if (parsed?.question || parsed?.proposals) {
        showQuestionPopup(parsed.question, parsed.proposals);
      } else {
        showQuestionPopup(null);
      }
      proj.tested = Boolean(parsed?.classDef?.scriptCode);

      attachedShapeNames = [];
      attachedSoundNames = [];
      attachedImages = [];
      renderAttachedTokens();

      if (parsed && parsed.classDef) {
        const def = parsed.classDef;
        const finalErr = def.scriptCode ? getScriptSyntaxError(def.scriptCode) : null;
        if (finalErr) {
          console.warn('[AI Script Syntax Error]', finalErr, def.scriptCode);
          proj.messages.push({ role: 'model', text: `자동 수정 후에도 문법 오류가 남았습니다 (${finalErr}). 다시 전송해 주세요.` });
          statusEl.textContent = `문법 오류: ${finalErr.slice(0, 50)}`;
        } else {
          const prev = getCurrentClassDef(proj);
          if (prev?.id && !def.id) def.id = prev.id;

          proj.history = proj.history.slice(0, proj.historyIndex + 1);
          proj.history.push(def);
          proj.historyIndex = proj.history.length - 1;
          proj.title = def.name || proj.title;

          const saved = classRegistry.registerCustom(def);
          def.id = saved.id;
          def.powerScore = saved.powerScore;
          proj.linkedClassId = saved.id;

          proj.messages.push({
            role: 'model',
            text: parsed.reply || `'${saved.name}' 클래스가 생성되었습니다.`,
          });
          if (lastUserText && proj.memory) {
            const doneNote = `${lastUserText.slice(0, 90)} (완료됨)`;
            if (!proj.memory.completedTasks.includes(doneNote)) {
              proj.memory.completedTasks.push(doneNote);
            }
          }
          statusEl.textContent = `'${saved.name}' v${proj.historyIndex + 1} 실시간 적용 완료 (전투력 ${saved.powerScore})`;
        }
      } else {
        proj.messages.push({ role: 'model', text: raw.slice(0, 800) });
        statusEl.textContent = '응답을 받았습니다.';
      }
      window.dispatchEvent(new CustomEvent('archetypes:ai-reply-done'));
    } catch (err) {
      console.warn('[AI Forge Error]', err);
      proj.messages.push({ role: 'model', text: formatFriendlyAiError(err) });
      statusEl.textContent = '조금 뒤 다시 시도해 주세요.';
    } finally {
      isGenerating = false;
      btnSend.disabled = false;
      saveProjects();
      renderAll();
    }
  }

  // Events
  btnSend.addEventListener('click', handleSend);
  chatInputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  });

  btnNewProject.addEventListener('click', () => createProject('새 클래스 프로젝트'));

  btnUndo.addEventListener('click', () => {
    const proj = getActiveProject();
    if (!proj || proj.historyIndex <= 0) return;
    proj.historyIndex--;
    const cur = getCurrentClassDef(proj);
    if (cur) {
      const saved = classRegistry.registerCustom(cur);
      cur.id = saved.id;
      cur.powerScore = saved.powerScore;
      proj.linkedClassId = saved.id;
    }
    saveProjects();
    renderPreviewAndControls();
    statusEl.textContent = `이전 버전(v${proj.historyIndex + 1}) 실시간 적용됨`;
  });

  btnRedo.addEventListener('click', () => {
    const proj = getActiveProject();
    if (!proj || proj.historyIndex >= proj.history.length - 1) return;
    proj.historyIndex++;
    const cur = getCurrentClassDef(proj);
    if (cur) {
      const saved = classRegistry.registerCustom(cur);
      cur.id = saved.id;
      cur.powerScore = saved.powerScore;
      proj.linkedClassId = saved.id;
    }
    saveProjects();
    renderPreviewAndControls();
    statusEl.textContent = `다음 버전(v${proj.historyIndex + 1}) 실시간 적용됨`;
  });

  btnAttachJs.addEventListener('click', () => {
    jsFileInput.value = '';
    jsFileInput.click();
  });

  jsFileInput.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const type = file.type || '';
    if (type.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/i.test(file.name)) {
      if (file.size > 600 * 1024) {
        statusEl.textContent = '효과음 파일은 600KB 이하의 짧은 오디오를 권장합니다.';
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const baseName = file.name.replace(/\.[^.]+$/, '');
        const saved = soundLibrary.add(baseName, reader.result);
        attachSoundToken(saved.name);
        statusEl.textContent = `사운드 '${saved.name}'이 첨부되었습니다!`;
      };
      reader.readAsDataURL(file);
      return;
    }
    if (type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(file.name)) {
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const base64 = dataUrl.split(',')[1] || '';
        const mimeType = type || 'image/png';
        attachedImages.push({ name: file.name.slice(0, 18), mimeType, base64, dataUrl });
        renderAttachedTokens();
        statusEl.textContent = `이미지 '${file.name}'이 첨부되었습니다! AI가 사진을 보고 분석합니다.`;
      };
      reader.readAsDataURL(file);
      return;
    }
    const parsed = await classRegistry.parseFile(file);
    createProject(parsed.name || file.name, parsed);
    statusEl.textContent = `'${file.name}' 파일을 첨부해 새 프로젝트를 시작했습니다.`;
  });

  btnApplyGame.addEventListener('click', () => {
    const proj = getActiveProject();
    const cls = getCurrentClassDef(proj);
    if (!cls) {
      statusEl.textContent = '먼저 AI에게 클래스를 생성해 달라고 요청하세요.';
      return;
    }
    const saved = classRegistry.registerCustom(cls);
    cls.id = saved.id;
    saveProjects();
    statusEl.textContent = `'${saved.name}' 클래스가 인게임에 적용되었습니다! 대기실에서 바로 선택 가능합니다.`;
  });

  btnDummyTest?.addEventListener('click', () => {
    const proj = getActiveProject();
    const cls = getCurrentClassDef(proj);
    if (!cls) {
      statusEl.textContent = '먼저 AI에게 클래스를 생성해 달라고 요청하세요.';
      return;
    }
    const saved = classRegistry.registerCustom(cls);
    cls.id = saved.id;
    cls.powerScore = saved.powerScore;
    proj.linkedClassId = saved.id;
    saveProjects();
    if (onDummyTestFn) {
      const oppMode = document.getElementById('ai-test-opponent')?.value || 'dummy';
      onDummyTestFn(saved, oppMode);
    } else {
      statusEl.textContent = '더미 테스트 기능이 연결되지 않았습니다.';
    }
  });

  btnCopyCode?.addEventListener('click', () => {
    const proj = getActiveProject();
    const cls = getCurrentClassDef(proj);
    if (!cls?.scriptCode) return;
    navigator.clipboard?.writeText(cls.scriptCode).catch(() => {});
    showToast('클래스 스크립트 코드를 복사했습니다.', 'success');
  });

  btnExportJs.addEventListener('click', () => {
    const proj = getActiveProject();
    const cls = getCurrentClassDef(proj);
    if (!cls) return;
    const jsText = `// Archetypes AI-Generated Class\nexport default ${JSON.stringify(cls, null, 2)};\n`;
    const blob = new Blob([jsText], { type: 'application/javascript' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(cls.engName || 'custom').toLowerCase()}.js`;
    a.click();
    URL.revokeObjectURL(url);
  });

  btnExportSvg?.addEventListener('click', () => {
    const proj = getActiveProject();
    const cls = getCurrentClassDef(proj);
    if (!cls?.scriptCode) return;
    const svgs = [...cls.scriptCode.matchAll(/<svg[\s\S]*?<\/svg>/gi)].map((m) => m[0]);
    if (svgs.length === 0) {
      statusEl.textContent = '이 클래스에는 AI가 그린 SVG 플립북이 없습니다.';
      return;
    }
    svgs.forEach((svgStr, idx) => {
      const blob = new Blob([svgStr], { type: 'image/svg+xml' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(cls.engName || 'vfx').toLowerCase()}_frame_${idx + 1}.svg`;
      a.click();
      URL.revokeObjectURL(url);
    });
    statusEl.textContent = `AI가 그린 SVG ${svgs.length}장을 다운로드했습니다!`;
  });

  loadProjects();
  renderAll();

  function removeProjectByClassId(classId) {
    const before = projects.length;
    projects = projects.filter((p) => {
      const cur = getCurrentClassDef(p);
      return p.linkedClassId !== classId && cur?.id !== classId;
    });
    if (projects.length !== before) {
      if (projects.length === 0) createProject('UNTITLED ARCHETYPE');
      else if (!projects.some((p) => p.id === activeProjectId)) activeProjectId = projects[0].id;
      saveProjects();
      renderAll();
    }
  }

  function addGlobalShape(shapeObj) {
    if (!shapeObj?.name) return;
    let uniqueName = shapeObj.name;
    let n = 2;
    while (globalShapes.some((x) => x.name === uniqueName)) {
      uniqueName = `${shapeObj.name}_${n++}`;
    }
    globalShapes.push({ ...shapeObj, name: uniqueName });
    saveGlobalShapes();
    renderAssetsBar();
  }

  function deleteGlobalShape(name) {
    globalShapes = globalShapes.filter((x) => x.name !== name);
    attachedShapeNames = attachedShapeNames.filter((n) => n !== name);
    saveGlobalShapes();
    renderAssetsBar();
    renderAttachedTokens();
  }

  function renameGlobalShape(oldName, newName) {
    const clean = String(newName || '').trim();
    if (!clean || clean === oldName) return;
    if (globalShapes.some((x) => x.name === clean)) {
      statusEl.textContent = `'${clean}' 이름이 이미 존재합니다.`;
      return;
    }
    const target = globalShapes.find((x) => x.name === oldName);
    if (!target) return;
    target.name = clean;
    attachedShapeNames = attachedShapeNames.map((n) => (n === oldName ? clean : n));
    saveGlobalShapes();
    renderAssetsBar();
    renderAttachedTokens();
    statusEl.textContent = `도형 이름이 '${clean}'으로 변경되었습니다.`;
  }

  function getGlobalShapes() {
    return globalShapes.slice();
  }

  function openNewShapeEditor() {
    draftPoints = [];
    draftEdges = [];
    draftFaceFills = new Map();
    draggingVertexIdx = -1;
    lineStartIdx = -1;
    editingShapeName = null;
    assetNameEl.value = '';
    assetModal.classList.remove('hidden');
    drawAssetCanvas();
  }

  return {
    refresh: renderAll,
    removeProjectByClassId,
    addGlobalShape,
    deleteGlobalShape,
    renameGlobalShape,
    getGlobalShapes,
    makeShapeSvg,
    openShapeEditor: openShapeEditorFor,
    openNewShapeEditor,
  };
}
