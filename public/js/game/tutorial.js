'use strict';

/**
 * 剑影无双 v7.0 · 手把手武学引导系统（6 章 24 项全招式与三才克制实操教学）
 * 配备智能演武教官喂招、柔和慢动作提示窗、子目标实时打勾与 24 项目录任意跳练
 */

const TUTORIAL_STEPS = [
  // ======================== 第一章：基础身法与视角掌控 ========================
  {
    id: 'move_cam', chapter: '第一章 · 基础身法', title: '移动与视角掌控',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['WASD', '滚轮'],
    mobileKeys: ['左下摇杆', '双指 / 视距'],
    tip: '按 WASD 绕敌游步移动，并滚动鼠标滚轮缩放视距（中键切换自由视角 · Alt 锁鼠 · F11 全屏）。',
    mobileTip: '拖动左下摇杆绕敌游步，并双指捏合画面或点右侧【视距】按钮缩放镜头（点【◎锁敌】切换自由视角）。',
    goals: [
      { key: 'moved', label: 'WASD 移动游步一段距离', mobileLabel: '拖动左下摇杆游步一段距离' },
      { key: 'zoomed', label: '滚动滚轮缩放视距（或按 C / 滚轮）', mobileLabel: '双指缩放或点【视距】调整镜头' }
    ],
    range: 4.6, role: 'idle'
  },
  {
    id: 'dash_basic', chapter: '第一章 · 基础身法', title: '轻功滑步（3 次储能 & 无敌帧）',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['Shift'],
    mobileKeys: ['滑步'],
    tip: '滑步最多存储 3 次（6s 充能 / 0.5s 连闪），拥有无敌帧，可向 WASD 指定方向迅捷闪避。',
    mobileTip: '滑步最多存储 3 次（6s 充能 / 0.5s 连闪），拥有无敌帧，配合左下摇杆可向任意方向迅捷闪避。',
    goals: [
      { key: 'dashed', label: '按 Shift 发动轻功滑步', mobileLabel: '点按右下【滑步】发动轻功滑步' }
    ],
    range: 4.2, role: 'idle'
  },
  {
    id: 'charge_cancel', chapter: '第一章 · 基础身法', title: '蓄转闪（滑步打断蓄力）',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['长按 右键/K', '→', 'Shift'],
    mobileKeys: ['按住 蓄劲', '→', '滑至 滑步 松手'],
    tip: '蓄力读条期间无霸体，遇险可随时按 Shift 滑步瞬间取消蓄力脱身（手机端：按住蓄劲滑到滑步键上松手）。',
    mobileTip: '蓄力读条期间无霸体！按住【蓄劲】开始蓄力，手指直接滑动到左侧【滑步】按键上松手，即可瞬间滑步打断蓄力脱身！',
    goals: [
      { key: 'cancelled', label: '长按右键蓄力中按 Shift 滑步取消', mobileLabel: '按住【蓄劲】滑至【滑步】松手打断蓄力' }
    ],
    range: 4.5, role: 'idle'
  },

  // ======================== 第二章：流云剑基础招式 ========================
  {
    id: 'sword_combo', chapter: '第二章 · 流云剑法', title: '流云剑 · 虚招三连（撩→刺→X字斩）',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['左键/J × 3'],
    tip: '连续点按左键打出：撩(10) → 刺(10) → X字斩(8×2，带双交叉剑痕与较长收刀后摇)。',
    goals: [
      { key: 's1', label: '第 1 段：撩剑命中 (10伤)' },
      { key: 's2', label: '第 2 段：刺剑命中 (10伤)' },
      { key: 's3', label: '第 3 段：X字斩命中 (8×2伤)' }
    ],
    range: 2.35, role: 'stand_close'
  },
  {
    id: 'sword_dash_feint', chapter: '第二章 · 流云剑法', title: '流云剑 · 滑步衔接虚招（疾影虚刺）',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['Shift', '→', '左键/J'],
    tip: '【流云剑专属】滑步衔接虚招！滑步中后段或刚结束时按左键，化作超远距离「疾影虚刺(12)」。',
    goals: [
      { key: 'hit', label: '滑步后衔接左键打出「疾影虚刺」命中' }
    ],
    range: 4.8, role: 'hold_mid'
  },
  {
    id: 'sword_heavy_qi', chapter: '第二章 · 流云剑法', title: '流云剑 · 蓄劲重斩 & 长按蓄力剑气',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['短按 右键/K', '长按 右键/K'],
    tip: '短按出霸体重斩(24)；长按无限保持蓄力，判定区随蓄力变宽，满蓄金光达 80 伤！',
    goals: [
      { key: 'heavy', label: '短按右键：蓄劲重斩命中 (24伤)' },
      { key: 'qi', label: '长按右键松手：蓄力剑气命中' }
    ],
    range: 2.6, role: 'heavy_then_mid'
  },
  {
    id: 'interrupt_charge', chapter: '第二章 · 流云剑法', title: '破蓄机制（受击打断蓄力）',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['左键/J'],
    tip: '蓄力读条阶段无霸体！趁教官原地蓄气时果断上前出虚招，直接打断其蓄力并令其僵直。',
    goals: [
      { key: 'interrupted', label: '出招打断正在蓄气的教官' }
    ],
    range: 3.1, role: 'feed_charge'
  },

  // ======================== 第三章：三才克制核心博弈 ========================
  {
    id: 'feint_vs_parry', chapter: '第三章 · 三才克制', title: '虚招 克 招架 → 鬼步绕背 3 连',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['左键/J', '→', '连按 左键'],
    tip: '【虚招克招架】教官举剑太极招架时，按左键虚招瞬间绕至其身后(-1定力)并连按左键打出 3 连招！',
    goals: [
      { key: 'wrapped', label: '用虚招破招架触发「鬼步绕背」' },
      { key: 'finished', label: '连按左键打完绕背第 3 段 X字斩' }
    ],
    range: 2.45, role: 'feed_parry'
  },
  {
    id: 'heavy_vs_feint', chapter: '第三章 · 三才克制', title: '蓄劲 克 虚招 → 霸体 1.5 倍破伤',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['短按 右键/K'],
    tip: '【蓄劲克虚招】教官起手虚招刺来时短按右键蓄劲重斩，霸体硬顶不僵直并打出 1.5× 破伤(36)与扣 1 定力！',
    goals: [
      { key: 'crushed', label: '用蓄劲霸体硬顶教官虚招打出 1.5× 破伤' }
    ],
    range: 2.55, role: 'feed_feint'
  },
  {
    id: 'parry_vs_heavy', chapter: '第三章 · 三才克制', title: '招架 克 蓄劲 → 震僵高额反击',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['空格', '→', '左键/右键/空格'],
    tip: '【招架克蓄劲】教官重斩劈来时按空格弹反令其僵直(-1定力)，再按攻击发动高额反击(52)并回血回定！',
    goals: [
      { key: 'parried', label: '按空格成功招架教官的蓄劲重斩' },
      { key: 'countered', label: '在窗口内发动高额「反击」命中' }
    ],
    range: 2.65, role: 'feed_heavy'
  },
  {
    id: 'sword_parry_qi', chapter: '第三章 · 三才克制', title: '剑招架剑气 → 千里突刺',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['空格', '→', '左键/右键/空格'],
    tip: '教官释放普通剑气时按空格弹飞剑气(-1定力)，立刻点按攻击或空格发动千里「突刺(56)」！',
    goals: [
      { key: 'blocked', label: '按空格格挡弹飞教官的剑气' },
      { key: 'thrusted', label: '触发并命中「千里突刺」' }
    ],
    range: 7.2, role: 'feed_normal_qi'
  },
  {
    id: 'dodge_full_qi', chapter: '第三章 · 三才克制', title: '满蓄剑气（75%穿招）→ 滑步无伤躲避',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['Shift'],
    tip: '金色满蓄剑气(80)可穿透招架造成 75% 穿伤(60)！面对满蓄剑气应看准时机按 Shift 滑步无敌帧闪避。',
    goals: [
      { key: 'dodged', label: '用 Shift 滑步无敌帧躲开满蓄剑气' }
    ],
    range: 7.8, role: 'feed_full_qi'
  },

  // ======================== 第四章：定力与破击处决 ========================
  {
    id: 'stance_exec', chapter: '第四章 · 定力破击', title: '清零定力 → 破定 → [F] 破击处决',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['左键破防', '→', 'F'],
    tip: '双方各有 5 格定力，归零进入 10 秒破定（前摇+50%）。击破教官最后 1 格定力后近身按 F 发动破击处决(140)！',
    goals: [
      { key: 'broken', label: '击破教官最后 1 格定力令其破定' },
      { key: 'executed', label: '近身按 F 完成三段「破击处决」' }
    ],
    range: 2.45, role: 'feed_break_exec'
  },

  // ======================== 第五章：双兵切换与惊魂枪 ========================
  {
    id: 'weapon_switch', chapter: '第五章 · 惊魂枪法', title: 'Q 键切换武器（流云剑 ⇄ 惊魂枪）',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['Q'],
    tip: '按 Q 随时切换流云剑/惊魂枪（前摇 0.18s + 后摇 0.22s），底部武器剪影与身后背负兵器将同步互换！',
    goals: [
      { key: 'switched', label: '按 Q 键切换至手持「惊魂枪」' }
    ],
    range: 4.0, role: 'idle'
  },
  {
    id: 'spear_combo', chapter: '第五章 · 惊魂枪法', title: '惊魂枪 · 虚招两段循环（刺↔连突刺）',
    weapon: 'spear', skill: 'poison_dart',
    keys: ['左键/J', '→', '左键/J'],
    tip: '惊魂枪虚招为「刺(11) ↔ 三连突刺(6+6+9)」两段循环。注意：连突刺间隔与后摇较大且命中【无僵直】！',
    goals: [
      { key: 'p1', label: '第 1 段：惊魂刺命中 (11伤)' },
      { key: 'p2', label: '第 2 段：三连突刺命中 (无僵直)' }
    ],
    range: 2.75, role: 'stand_close'
  },
  {
    id: 'spear_vault', chapter: '第五章 · 惊魂枪法', title: '惊魂枪 · 虚招破招架（越顶翻身重刺）',
    weapon: 'spear', skill: 'poison_dart',
    keys: ['左键/J'],
    tip: '执惊魂枪用左键击破教官招架时，将凌空从对方头顶翻身越至身后并发动强力重刺(38)！',
    goals: [
      { key: 'vaulted', label: '用惊魂枪虚招破招架并越顶重刺命中' }
    ],
    range: 2.75, role: 'feed_parry'
  },
  {
    id: 'spear_heavy_pierce', chapter: '第五章 · 惊魂枪法', title: '惊魂枪 · 蓄劲横斩 & 长按蓄力贯穿',
    weapon: 'spear', skill: 'poison_dart',
    keys: ['短按 右键/K', '长按 右键/K'],
    tip: '短按出宽弧霸体横斩(26)；长按蓄力松手本体向前贯穿突进（位移 5.2~11.5m，满蓄 82 伤 / 穿招 62）！',
    goals: [
      { key: 'heavy', label: '短按右键：惊魂横斩命中 (26伤)' },
      { key: 'pierce', label: '长按右键松手：蓄力贯穿命中' }
    ],
    range: 2.9, role: 'heavy_then_mid'
  },
  {
    id: 'spear_dash_heavy', chapter: '第五章 · 惊魂枪法', title: '惊魂枪 · 滑步衔接蓄劲（瞬发满蓄贯穿）',
    weapon: 'spear', skill: 'poison_dart',
    keys: ['Shift', '→', '点按 右键/K'],
    tip: '【惊魂枪专属】惊魂枪无滑步虚招，滑步专门衔接蓄劲！滑步后点按右键无需蓄力直接瞬发满蓄贯穿(82)！',
    goals: [
      { key: 'instant', label: '滑步后点按右键瞬发「满蓄贯穿」命中' }
    ],
    range: 6.8, role: 'hold_far'
  },
  {
    id: 'spear_parry_pass', chapter: '第五章 · 惊魂枪法', title: '惊魂枪 · 招架近战穿身反击',
    weapon: 'spear', skill: 'poison_dart',
    keys: ['空格', '→', '左键/右键/空格'],
    tip: '执惊魂枪招架近战蓄劲会瞬间「穿行至敌人身后」，随即点按攻击即可发动回马反击(52)！',
    goals: [
      { key: 'passed', label: '执枪按空格招架并穿行至教官身后' },
      { key: 'countered', label: '顺势发动回马反击命中' }
    ],
    range: 2.7, role: 'feed_heavy'
  },
  {
    id: 'spear_parry_slam', chapter: '第五章 · 惊魂枪法', title: '惊魂枪 · 格挡剑气凌空跃砸',
    weapon: 'spear', skill: 'poison_dart',
    keys: ['空格', '→', '左键/右键/空格'],
    tip: '执惊魂枪按空格挡下剑气后，立刻按攻击或空格可高高跃起(4.4m)裂地猛砸向敌人(58伤)！',
    goals: [
      { key: 'blocked', label: '执枪按空格格挡教官的剑气' },
      { key: 'slammed', label: '触发并命中「凌空跃砸」' }
    ],
    range: 7.2, role: 'feed_normal_qi'
  },

  // ======================== 第六章：四大 E 键武学秘技 ========================
  {
    id: 'skill_poison', chapter: '第六章 · 四大秘技', title: 'E 键秘技 · 流毒标（移动流血）',
    weapon: 'sword', skill: 'poison_dart',
    keys: ['E'],
    tip: 'CD 30s：掷出毒标命中后，敌人每移动 2m 流失 10 点气血（上限 50 伤）。投中后观察教官跑动流血！',
    goals: [
      { key: 'hit', label: '按 E 掷出流毒标命中教官' },
      { key: 'bleed', label: '教官移动触发流毒持续掉血' }
    ],
    range: 5.2, role: 'poison_runner'
  },
  {
    id: 'skill_qibreak', chapter: '第六章 · 四大秘技', title: 'E 键秘技 · 破气斩（剑气命中追击扣定）',
    weapon: 'sword', skill: 'qi_break',
    keys: ['长按 右键 剑气命中', '→', 'E'],
    tip: 'CD 15s：用流云剑气命中敌人后，在追击窗口内按 E 发动「破气斩」，造成 12 伤 + 安全击退 + 扣 1 格定力！',
    goals: [
      { key: 'qi_hit', label: '长按右键放剑气命中教官打开窗口' },
      { key: 'qibreak', label: '按 E 发动「破气斩」追击扣定' }
    ],
    range: 6.2, role: 'hold_mid'
  },
  {
    id: 'skill_heal', chapter: '第六章 · 四大秘技', title: 'E 键秘技 · 金创药（10% 回血 · 限 3 次）',
    weapon: 'sword', skill: 'heal_potion',
    keys: ['E'],
    tip: '全局限用 3 次：立即回复 10% 最大生命(+140)，观察底部技能槽剩余次数角标变化。',
    goals: [
      { key: 'healed', label: '按 E 服用金创药回复 10% 生命' }
    ],
    range: 4.2, role: 'idle'
  },
  {
    id: 'skill_void', chapter: '第六章 · 四大秘技', title: 'E 键秘技 · 归墟影（3秒虚化 · 僵直脱困）',
    weapon: 'sword', skill: 'void_phase',
    keys: ['僵直中 按 E'],
    tip: 'CD 70s：进入 3 秒紫灵虚化无敌免疫一切伤害，【受击/招架僵直中也能直接脱困】！待教官震僵你后立即按 E！',
    goals: [
      { key: 'escaped', label: '在僵直状态下按 E 发动归墟影脱困' },
      { key: 'immune', label: '虚化无敌免疫教官随后的重斩攻击' }
    ],
    range: 2.6, role: 'feed_stagger_heavy'
  }
];

const tutorial = {
  active: false,
  stepIdx: 0,
  flags: {},
  stepTime: 0,
  passDelay: 0,
  feedTimer: 0,
  moveAccum: 0,
  lastPx: 0,
  lastPz: 0,
  slowMoHint: '',
  completed: new Set(),
  drawerOpen: false,
  _lastUiHash: '',

  get cur() {
    return TUTORIAL_STEPS[this.stepIdx] || TUTORIAL_STEPS[0];
  },

  start(startIndex = 0) {
    this.active = true;
    this.completed.clear();
    this.drawerOpen = false;
    this._lastUiHash = '';
    this.loadStep(clamp(startIndex, 0, TUTORIAL_STEPS.length - 1), false);
    this.renderDrawer();
    const panel = document.getElementById('tutorialPanel');
    if (panel) panel.style.display = 'flex';
  },

  stop() {
    this.active = false;
    this.drawerOpen = false;
    this.passDelay = 0;
    this.slowMoHint = '';
    const panel = document.getElementById('tutorialPanel');
    const drawer = document.getElementById('tutorialDrawer');
    if (panel) panel.style.display = 'none';
    if (drawer) drawer.classList.remove('open');
  },

  toggleDrawer(force) {
    this.drawerOpen = (typeof force === 'boolean') ? force : !this.drawerOpen;
    const drawer = document.getElementById('tutorialDrawer');
    if (drawer) drawer.classList.toggle('open', this.drawerOpen);
    if (this.drawerOpen) this.renderDrawer();
  },

  loadStep(idx, announce = true) {
    this.stepIdx = clamp(idx, 0, TUTORIAL_STEPS.length - 1);
    const step = this.cur;
    this.flags = {};
    this.stepTime = 0;
    this.passDelay = 0;
    this.feedTimer = 0.55;
    this.moveAccum = 0;
    this.slowMoHint = '';
    game.hitStop = 0;
    game.timeScale = 1.0;
    game.timeScaleRestore = 0;
    game.camExecTimer = 0;

    // Clear stray projectiles & reset both fighters cleanly for this drill
    swordQis.length = 0;
    poisonDarts.length = 0;
    shockwaves.length = 0;
    slashRifts.length = 0;

    const p = player, e = enemy;
    p.reset();
    e.reset();
    p.name = '流云';
    p.title = '武学演练 · 弟子';
    e.name = '墨尘';
    e.title = '演武教官 · 陪练';

    // Set required weapon & E-skill for this lesson
    p.weapon = step.weapon === 'spear' ? WEAPON.SPEAR : WEAPON.SWORD;
    p.setSkill(step.skill || 'poison_dart');
    e.weapon = WEAPON.SWORD;
    e.setSkill('poison_dart');

    // Position fighters cleanly inside center of arena at ideal distance
    const dist = step.range || 3.5;
    p.x = 0;
    p.z = -dist * 0.45;
    e.x = 0;
    e.z = dist * 0.55;
    p.faceTarget(e, 1.0, true);
    e.faceTarget(p, 1.0, true);
    p.clothA.reset(p.x, 1.4, p.z);
    p.clothB.reset(p.x, 1.4, p.z);
    e.clothA.reset(e.x, 1.4, e.z);
    e.clothB.reset(e.x, 1.4, e.z);
    this.lastPx = p.x;
    this.lastPz = p.z;

    // Step-specific initial setup
    if (step.id === 'stance_exec') {
      e.stance = 1;
      e.stanceBroken = false;
    } else if (step.id === 'skill_heal') {
      p.hp = Math.round(p.maxHp * 0.70);
      p.displayHp = p.hp;
    } else if (step.id === 'skill_void') {
      this.feedTimer = 0.75;
    }

    camState.targetLocked = true;
    camState.zoomDist = dist >= 6.5 ? 6.8 : 6.0;
    this._lastUiHash = '';
    this.syncUI();
    this.renderDrawer();

    if (announce) {
      addCalligraphy(`第 ${this.stepIdx + 1} / ${TUTORIAL_STEPS.length} 课`, step.title, '#ffe69b', false);
      sfx.playParryClang(false);
    }
  },

  prevStep() {
    if (!this.active) return;
    if (this.stepIdx > 0) this.loadStep(this.stepIdx - 1, true);
  },

  nextStep(markSkipped = false) {
    if (!this.active) return;
    if (this.stepIdx + 1 < TUTORIAL_STEPS.length) {
      this.loadStep(this.stepIdx + 1, true);
    } else {
      this.finishAll(markSkipped);
    }
  },

  finishAll() {
    if (!this.active) return;
    this.passDelay = 0;
    const panel = document.getElementById('tutorialPanel');
    const drawer = document.getElementById('tutorialDrawer');
    if (panel) panel.style.display = 'none';
    if (drawer) drawer.classList.remove('open');
    addCalligraphy('武 学 通 明 · 出 师！', `已完成全部 ${TUTORIAL_STEPS.length} 项招式与克制演练`, '#ffe68c', true);
    sfx.playQiReady();
    game.endMatch('win');
  },

  allGoalsMet() {
    const step = this.cur;
    return step.goals.every(g => !!this.flags[g.key]);
  },

  markGoal(key) {
    if (!this.active || this.passDelay > 0) return;
    const step = this.cur;
    if (!step.goals.some(g => g.key === key)) return;
    if (this.flags[key]) return;
    this.flags[key] = true;
    this._lastUiHash = '';
    this.syncUI();

    if (this.allGoalsMet()) {
      this.completed.add(step.id);
      this.passDelay = 1.15;
      this.slowMoHint = '';
      game.timeScale = 1.0;
      game.timeScaleRestore = 0;
      sfx.playQiReady();
      addCalligraphy(`✓ 第 ${this.stepIdx + 1} 课通过！`, `${step.title}${this.stepIdx + 1 < TUTORIAL_STEPS.length ? ' · 即将进入下一课' : ' · 全部圆满！'}`, '#7fffe2', false);
      this.renderDrawer();
    }
  },

  // Authoritative combat & input event receiver
  onEvent(evt, data) {
    if (!this.active || this.passDelay > 0) return;
    const id = this.cur.id;
    switch (evt) {
      case 'zoom':
        if (id === 'move_cam') this.markGoal('zoomed');
        break;
      case 'dash':
        if (id === 'dash_basic') this.markGoal('dashed');
        if (id === 'charge_cancel' && data && data.cancelledCharge) this.markGoal('cancelled');
        break;
      case 'sword_feint_hit':
        if (id === 'sword_combo' && data) {
          if (data.step === 1) this.markGoal('s1');
          else if (data.step === 2 && this.flags.s1) this.markGoal('s2');
          else if (data.step === 3 && this.flags.s1 && this.flags.s2) this.markGoal('s3');
        }
        break;
      case 'sword_dash_feint_hit':
        if (id === 'sword_dash_feint') this.markGoal('hit');
        break;
      case 'sword_heavy_hit':
        if (id === 'sword_heavy_qi') this.markGoal('heavy');
        break;
      case 'sword_qi_hit':
        if (id === 'sword_heavy_qi') this.markGoal('qi');
        if (id === 'skill_qibreak') this.markGoal('qi_hit');
        break;
      case 'interrupt_charge':
        if (id === 'interrupt_charge') this.markGoal('interrupted');
        break;
      case 'sword_wrap_start':
        if (id === 'feint_vs_parry') this.markGoal('wrapped');
        break;
      case 'sword_wrap_c3':
        if (id === 'feint_vs_parry' && this.flags.wrapped) this.markGoal('finished');
        break;
      case 'heavy_beats_feint':
        if (id === 'heavy_vs_feint') this.markGoal('crushed');
        break;
      case 'parry_melee':
        if (id === 'parry_vs_heavy') this.markGoal('parried');
        if (id === 'spear_parry_pass' && data && data.weapon === WEAPON.SPEAR) this.markGoal('passed');
        break;
      case 'counter_hit':
        if (id === 'parry_vs_heavy' && this.flags.parried) this.markGoal('countered');
        if (id === 'spear_parry_pass' && this.flags.passed && data && data.weapon === WEAPON.SPEAR) this.markGoal('countered');
        break;
      case 'parry_qi':
        if (id === 'sword_parry_qi' && (!data || data.weapon === WEAPON.SWORD)) this.markGoal('blocked');
        if (id === 'spear_parry_slam' && data && data.weapon === WEAPON.SPEAR) this.markGoal('blocked');
        break;
      case 'thrust_hit':
        if (id === 'sword_parry_qi' && this.flags.blocked) this.markGoal('thrusted');
        break;
      case 'spear_slam_hit':
        if (id === 'spear_parry_slam' && this.flags.blocked) this.markGoal('slammed');
        break;
      case 'dodge_full_qi':
        if (id === 'dodge_full_qi') this.markGoal('dodged');
        break;
      case 'enemy_stance_broken':
        if (id === 'stance_exec') this.markGoal('broken');
        break;
      case 'exec_done':
        if (id === 'stance_exec') {
          this.markGoal('broken');
          this.markGoal('executed');
        }
        break;
      case 'weapon_switched':
        if (id === 'weapon_switch' && data && data.weapon === WEAPON.SPEAR) this.markGoal('switched');
        break;
      case 'spear_feint_hit':
        if (id === 'spear_combo' && data) {
          if (data.step === 1) this.markGoal('p1');
          else if (data.step === 2 && this.flags.p1) this.markGoal('p2');
        }
        break;
      case 'spear_vault_hit':
        if (id === 'spear_vault') this.markGoal('vaulted');
        break;
      case 'spear_heavy_hit':
        if (id === 'spear_heavy_pierce') this.markGoal('heavy');
        break;
      case 'spear_pierce_hit':
        if (id === 'spear_heavy_pierce') this.markGoal('pierce');
        if (id === 'spear_dash_heavy' && data && data.instant) this.markGoal('instant');
        break;
      case 'poison_hit':
        if (id === 'skill_poison') this.markGoal('hit');
        break;
      case 'poison_tick':
        if (id === 'skill_poison' && this.flags.hit) this.markGoal('bleed');
        break;
      case 'qibreak_hit':
        if (id === 'skill_qibreak') {
          this.markGoal('qi_hit');
          this.markGoal('qibreak');
        }
        break;
      case 'heal_used':
        if (id === 'skill_heal') this.markGoal('healed');
        break;
      case 'void_used':
        if (id === 'skill_void' && data && data.fromStagger) this.markGoal('escaped');
        break;
      case 'void_immune':
        if (id === 'skill_void' && this.flags.escaped) this.markGoal('immune');
        break;
    }
  },

  // Per-frame tutorial conductor & scripted instructor AI
  update(dt) {
    if (!this.active) return;
    this.stepTime += dt;

    // Auto-advance smoothly after celebrating a completed step
    if (this.passDelay > 0) {
      enemy.moveInput.f = 0;
      enemy.moveInput.r = 0;
      this.passDelay -= dt;
      if (this.passDelay <= 0) {
        this.passDelay = 0;
        this.nextStep(false);
      }
      this.syncUI();
      return;
    }

    const step = this.cur;
    const p = player, e = enemy;

    // Track player movement for Step 1
    if (step.id === 'move_cam' && !this.flags.moved) {
      this.moveAccum += Math.hypot(p.x - this.lastPx, p.z - this.lastPz);
      if (this.moveAccum >= 2.0) this.markGoal('moved');
    }
    this.lastPx = p.x;
    this.lastPz = p.z;

    // Gentle QoL aids in tutorial so players NEVER wait on long CDs or accidentally die!
    if (p.dashCharges < COMBAT.DASH_MAX_CHARGES && p.dashRecharge > 0) {
      p.dashRecharge -= dt * 2.5;
      while (p.dashRecharge <= 0 && p.dashCharges < COMBAT.DASH_MAX_CHARGES) {
        p.dashCharges++;
        p.dashRecharge = p.dashCharges < COMBAT.DASH_MAX_CHARGES
          ? p.dashRecharge + COMBAT.DASH_RECHARGE_TIME
          : 0;
      }
    }
    if (step.id !== 'skill_heal' && p.hp < p.maxHp * 0.65) {
      p.hp = Math.min(p.maxHp, p.hp + 260 * dt);
    }
    if (e.hp < e.maxHp * 0.45 && e.state !== ST.EXEC_VICTIM) {
      e.hp = Math.min(e.maxHp, e.hp + 340 * dt);
    }
    // Auto-refund E-skill CD quickly if missed during E-skill drills
    if (step.id === 'skill_poison' && !this.flags.hit && p.skillCd > 0 && p.skillCd < COMBAT.SKILL_POISON_CD - 1.6 && poisonDarts.length === 0) {
      p.skillCd = 0;
    }
    if (step.id === 'skill_qibreak' && !this.flags.qibreak && p.skillCd > 0 && p.skillCd < COMBAT.SKILL_QIBREAK_CD - 1.5) {
      p.skillCd = 0;
    }
    if (step.id === 'skill_void' && !this.flags.immune && !p.isVoidPhased() && p.skillCd > 0 && p.skillCd < COMBAT.SKILL_VOID_CD - 1.8) {
      p.skillCd = 0;
      this.flags.escaped = false;
    }
    // Keep stance = 1 in Step 13 if instructor recovered stance before execution finished
    if (step.id === 'stance_exec' && !this.flags.executed && !e.stanceBroken && e.stance > 1) {
      e.stance = 1;
    }

    // Run scripted Instructor behavior tailored to this exact step!
    this.driveInstructor(step, e, p, dt);
    this.syncUI();
  },

  driveInstructor(step, e, p, dt) {
    const dx = p.x - e.x, dz = p.z - e.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    e.moveInput.f = 0;
    e.moveInput.r = 0;
    this.slowMoHint = '';

    const keepDist = (desired, tol = 0.55) => {
      if (!e.canAct()) return;
      if (dist > desired + tol) e.moveInput.f = 0.85;
      else if (dist < desired - tol) e.moveInput.f = -0.82;
    };

    // Keep instructor from getting pinned into arena edge during ranged drills
    const edgeR = Math.hypot(e.x, e.z);
    if (edgeR > 9.5 && e.canAct()) {
      const toCx = -e.x / edgeR, toCz = -e.z / edgeR;
      const fx = Math.sin(e.yaw), fz = Math.cos(e.yaw);
      const rx = -fz, rz = fx;
      e.moveInput.f = clamp(toCx * fx + toCz * fz, -1, 1) * 0.7;
      e.moveInput.r = clamp(toCx * rx + toCz * rz, -1, 1) * 0.7;
    }

    switch (step.role) {
      case 'idle':
        keepDist(step.range, 0.9);
        if (step.id === 'charge_cancel' && !this.flags.cancelled && typeof mobileControls !== 'undefined' && mobileControls.enabled) {
          if (p.state === ST.HEAVY_CHARGE) {
            this.slowMoHint = mobileControls.heavyDragToDash
              ? '已对准【滑步】！松手触发断蓄！'
              : '蓄力中！手指滑向左下【滑步】键！';
          } else {
            this.slowMoHint = '按住【蓄劲】滑到【滑步】键松手！';
          }
        }
        break;
      case 'stand_close':
        keepDist(step.range, 0.45);
        break;
      case 'hold_mid':
        keepDist(step.range, 0.55);
        break;
      case 'hold_far':
        keepDist(step.range, 0.65);
        break;
      case 'heavy_then_mid': {
        // Stay close until player lands short Heavy, then step back to mid-range for charged Qi/Pierce!
        const wantD = this.flags.heavy ? (step.weapon === 'spear' ? 6.2 : 5.6) : step.range;
        keepDist(wantD, 0.5);
        break;
      }
      case 'feed_charge': {
        // Hold Sword-Qi charge patiently until interrupted by player!
        if (e.state === ST.HEAVY_CHARGE) {
          this.slowMoHint = '教官正在蓄力！按 [左键] 虚招打断！';
          return;
        }
        keepDist(3.0, 0.5);
        this.feedTimer -= dt;
        if (this.feedTimer <= 0 && e.canAct() && dist < 4.5) {
          e.startHeavyPress(p);
          this.feedTimer = 0.8;
        }
        break;
      }
      case 'feed_parry': {
        // Hold rhythmic Taiji Parry guard so player can practice breaking Parry!
        if (e.state === ST.PARRY) {
          if (e.stateT > 0.35 && e.stateT < e.stateDur - 0.1) e.stateT = 0.22; // Keep active guard ready
          this.slowMoHint = '教官招架中！按 [左键] 虚招破防！';
          return;
        }
        keepDist(step.range, 0.45);
        this.feedTimer -= dt;
        if (this.feedTimer <= 0 && e.canAct() && dist < 4.0) {
          e.startParry(p);
          this.feedTimer = 0.55;
        }
        break;
      }
      case 'feed_feint': {
        // Feed telegraphed Feint attack with gentle slow-mo so player can crush it with Heavy Super-Armor!
        if (e.state === ST.FEINT && !e.hitDone && e.stateT > 0.04 && e.stateT < e.moveHitT) {
          this.slowMoHint = '教官出虚招！立即短按 [右键/K] 霸体 1.5× 破虚！';
          if (p.state === ST.IDLE) {
            game.timeScale = 0.48;
            game.timeScaleRestore = 0.12;
          }
          return;
        }
        keepDist(2.45, 0.35);
        this.feedTimer -= dt;
        if (this.feedTimer <= 0 && e.canAct() && dist < 3.4) {
          e.startFeint(p);
          this.feedTimer = 1.65;
        }
        break;
      }
      case 'feed_heavy': {
        // Feed telegraphed Heavy Slash with gentle slow-mo so player can Parry -> Counter!
        if (e.state === ST.HEAVY_CHARGE) {
          if (e.chargeTime >= 0.16) e.releaseHeavy(p);
          return;
        }
        if (e.state === ST.HEAVY_SLASH && !e.hitDone && e.stateT > 0.05 && e.stateT < e.moveHitT) {
          this.slowMoHint = '教官蓄劲重斩！立即按 [空格] 招架！';
          if (p.state === ST.IDLE) {
            game.timeScale = 0.46;
            game.timeScaleRestore = 0.12;
          }
          return;
        }
        if (e.state === ST.STAGGER || p.state === ST.PARRY_READY) {
          this.slowMoHint = '招架成功！立即按 [左键 / 右键 / 空格] 反击！';
          return;
        }
        keepDist(2.55, 0.35);
        this.feedTimer -= dt;
        if (this.feedTimer <= 0 && e.canAct() && dist < 3.5) {
          e.startHeavyPress(p);
          this.feedTimer = 1.9;
        }
        break;
      }
      case 'feed_normal_qi':
      case 'feed_full_qi': {
        const isFull = step.role === 'feed_full_qi';
        // Watch incoming Sword-Qi to give gentle reaction slow-mo hint
        const incQi = swordQis.find(q => q.owner === e && !q.deflected);
        if (incQi) {
          const qDist = Math.hypot(incQi.x - p.x, incQi.z - p.z);
          if (qDist < 5.0 && qDist > 1.3) {
            this.slowMoHint = isFull
              ? '满蓄金色剑气来袭（硬挡吃 75% 穿伤）！按 [Shift] 滑步无伤躲避！'
              : '剑气来袭！按 [空格] 格挡弹反！';
            if (p.state === ST.IDLE) {
              game.timeScale = 0.48;
              game.timeScaleRestore = 0.12;
            }
          }
          return;
        }
        if (p.state === ST.THRUST_READY) {
          this.slowMoHint = p.weapon === WEAPON.SPEAR
            ? '剑气已挡！按 [左键 / 右键 / 空格] 凌空跃砸！'
            : '剑气已挡！按 [左键 / 右键 / 空格] 千里突刺！';
          return;
        }
        if (e.state === ST.HEAVY_CHARGE) {
          const needHold = isFull ? (COMBAT.QI_CHARGE_MAX + 0.12) : (COMBAT.QI_CHARGE_THRESHOLD + 0.18);
          if (e.chargeTime >= needHold) e.releaseHeavy(p);
          return;
        }
        keepDist(step.range, 0.7);
        this.feedTimer -= dt;
        if (this.feedTimer <= 0 && e.canAct() && dist >= 5.0) {
          e.startHeavyPress(p);
          this.feedTimer = 2.1;
        }
        break;
      }
      case 'feed_break_exec': {
        if (e.stanceBroken) {
          this.slowMoHint = '教官定力崩溃！近身按 [F] 发动破击处决！';
          return;
        }
        if (e.state === ST.PARRY) {
          if (e.stateT > 0.35 && e.stateT < e.stateDur - 0.1) e.stateT = 0.22;
          this.slowMoHint = '教官仅余 1 格定力且正在招架！按 [左键] 虚招破防破定！';
          return;
        }
        keepDist(2.4, 0.4);
        this.feedTimer -= dt;
        if (this.feedTimer <= 0 && e.canAct() && dist < 3.8) {
          e.startParry(p);
          this.feedTimer = 0.55;
        }
        break;
      }
      case 'poison_runner': {
        if (e.poisonLeft > 0) {
          // Run briskly sideways so player sees 流毒 movement bleed ticks every 2m!
          e.moveInput.r = 1.0;
          e.moveInput.f = dist > 6.5 ? 0.35 : (dist < 3.5 ? -0.35 : 0);
          this.slowMoHint = '流毒标已命中！教官跑动中每 2m 自动流失 10 点气血！';
        } else {
          keepDist(5.0, 0.55);
        }
        break;
      }
      case 'feed_stagger_heavy': {
        if (p.isVoidPhased()) {
          // Swing Heavy Slash right into the void-phased player so they experience 0-dmg immunity!
          if (e.state === ST.HEAVY_CHARGE) {
            if (e.chargeTime >= 0.12) e.releaseHeavy(p);
            return;
          }
          if (e.canAct() && dist < 3.4) {
            e.startHeavyPress(p);
          } else {
            keepDist(2.3, 0.3);
          }
          this.slowMoHint = '虚化无敌生效！教官重斩将完全穿透（0 伤）！';
          return;
        }
        if (p.state === ST.STAGGER || p.state === ST.HITSTUN) {
          this.slowMoHint = '陷入僵直！立即按 [E] 归墟影强行脱困！';
          game.timeScale = 0.45;
          game.timeScaleRestore = 0.12;
          return;
        }
        // Position close & periodically put player in a safe 2.2s stagger + telegraph Heavy!
        keepDist(2.45, 0.35);
        this.feedTimer -= dt;
        if (this.feedTimer <= 0 && e.canAct() && dist < 3.6) {
          p.skillCd = 0;
          p.setState(ST.STAGGER, 2.2);
          addFloatingText(p.x, 2.35, p.z, '陷入僵直! 按 [E] 脱困!', '#d8b0ff', 1.15);
          addShockwave(p.x, 1.1, p.z, [0.82, 0.52, 1.0], 0.2, 2.6, 0.32, 0, 0, false);
          this.feedTimer = 3.2;
        }
        break;
      }
    }
  },

  syncUI() {
    if (!this.active) return;
    const step = this.cur;
    const isMob = (typeof mobileControls !== 'undefined' && mobileControls.enabled);
    const doneGoals = step.goals.map(g => (this.flags[g.key] ? '1' : '0')).join('');
    const hash = `${this.stepIdx}|${doneGoals}|${this.passDelay > 0 ? 1 : 0}|${this.slowMoHint}|${isMob ? 1 : 0}`;
    if (hash === this._lastUiHash) return;
    this._lastUiHash = hash;

    const chapEl = document.getElementById('tutChapter');
    const progEl = document.getElementById('tutProgress');
    const barEl = document.getElementById('tutBarFill');
    const titleEl = document.getElementById('tutTitle');
    const keysEl = document.getElementById('tutKeys');
    const tipEl = document.getElementById('tutTip');
    const goalsEl = document.getElementById('tutGoals');
    const liveEl = document.getElementById('tutLiveHint');
    const prevBtn = document.getElementById('btnTutPrev');
    const nextBtn = document.getElementById('btnTutNext');

    const activeKeys = (isMob && step.mobileKeys) ? step.mobileKeys : step.keys;
    const activeTip = (isMob && step.mobileTip) ? step.mobileTip : step.tip;

    if (chapEl) chapEl.textContent = step.chapter;
    if (progEl) progEl.textContent = `${this.stepIdx + 1} / ${TUTORIAL_STEPS.length}`;
    if (barEl) barEl.style.width = `${((this.stepIdx + (this.passDelay > 0 ? 1 : 0)) / TUTORIAL_STEPS.length) * 100}%`;
    if (titleEl) titleEl.textContent = step.title;
    if (keysEl) {
      keysEl.innerHTML = activeKeys.map(k =>
        k === '→' ? `<span class="tut-arrow">→</span>` : `<span class="tut-key">${k}</span>`
      ).join('');
    }
    if (tipEl) tipEl.textContent = activeTip;
    if (goalsEl) {
      goalsEl.innerHTML = step.goals.map(g => {
        const ok = !!this.flags[g.key];
        const lbl = (isMob && g.mobileLabel) ? g.mobileLabel : g.label;
        return `<div class="tut-goal${ok ? ' done' : ''}"><span class="tut-chk">${ok ? '✓' : '○'}</span><span>${lbl}</span></div>`;
      }).join('');
    }
    if (liveEl) {
      liveEl.textContent = this.slowMoHint || '';
      liveEl.style.display = this.slowMoHint ? '' : 'none';
    }
    if (prevBtn) prevBtn.disabled = (this.stepIdx <= 0);
    if (nextBtn) nextBtn.textContent = (this.stepIdx + 1 < TUTORIAL_STEPS.length) ? '跳过' : '完成';
  },

  renderDrawer() {
    const listEl = document.getElementById('tutDrawerList');
    if (!listEl) return;
    let lastChap = '';
    let html = '';
    TUTORIAL_STEPS.forEach((s, i) => {
      if (s.chapter !== lastChap) {
        lastChap = s.chapter;
        html += `<div class="tut-drawer-chap">${s.chapter}</div>`;
      }
      const isCur = (i === this.stepIdx);
      const isDone = this.completed.has(s.id);
      html += `<button class="tut-drawer-item${isCur ? ' active' : ''}${isDone ? ' done' : ''}" data-tut-idx="${i}">
        <span class="tut-drawer-num">${isDone ? '✓' : (i + 1)}</span>
        <span class="tut-drawer-name">${s.title}</span>
      </button>`;
    });
    listEl.innerHTML = html;
    listEl.querySelectorAll('button[data-tut-idx]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.currentTarget.blur();
        const idx = Number(btn.dataset.tutIdx);
        this.loadStep(idx, true);
        this.toggleDrawer(false);
      });
    });
  }
};
