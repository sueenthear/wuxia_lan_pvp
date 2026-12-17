'use strict';

/**
 * HUD DOM 引用、视角模式状态提示与血条/定力/滑步储能/三英状态条同步
 */

const dom = {
  pHpText: document.getElementById('pHpText'),
  pHpFill: document.getElementById('pHpFill'),
  pHpTrail: document.getElementById('pHpTrail'),
  pStancePips: Array.from(document.querySelectorAll('#pStancePips .stance-pip')),
  pStanceRow: document.getElementById('pStancePips'),
  pBrokenBar: document.getElementById('pBrokenBar'),
  pBrokenFill: document.getElementById('pBrokenFill'),
  pBrokenText: document.getElementById('pBrokenText'),
  pDashPips: Array.from(document.querySelectorAll('#pDashPips .dash-pip')),
  pDashMeta: document.getElementById('pDashMeta'),
  pTags: document.getElementById('pStatusTags'),
  pWeaponBadge: document.getElementById('pWeaponBadge'),

  eHpText: document.getElementById('eHpText'),
  eHpFill: document.getElementById('eHpFill'),
  eHpTrail: document.getElementById('eHpTrail'),
  eStancePips: Array.from(document.querySelectorAll('#eStancePips .stance-pip')),
  eStanceRow: document.getElementById('eStancePips'),
  eBrokenBar: document.getElementById('eBrokenBar'),
  eBrokenFill: document.getElementById('eBrokenFill'),
  eBrokenText: document.getElementById('eBrokenText'),
  eDashPips: Array.from(document.querySelectorAll('#eDashPips .dash-pip')),
  eDashMeta: document.getElementById('eDashMeta'),
  eTags: document.getElementById('eStatusTags'),
  eWeaponBadge: document.getElementById('eWeaponBadge'),

  timer: document.getElementById('duelTimer'),
  execCounter: document.getElementById('execCounter'),
  crestMap: document.getElementById('crestMap'),
  squadBar: document.getElementById('squadBar'),
  camLockText: document.getElementById('camLockText'),
  camMouseText: document.getElementById('camMouseText'),
  camZoomText: document.getElementById('camZoomText'),
  prompt: document.getElementById('actionPrompt'),
  promptBadge: document.getElementById('promptBadge'),
  promptKey: document.getElementById('promptKey'),
  promptText: document.getElementById('promptText'),
  weaponDock: document.getElementById('weaponDock'),
  weaponMainWrap: document.getElementById('weaponMainWrap'),
  weaponSubWrap: document.getElementById('weaponSubWrap'),
  weaponDockName: document.getElementById('weaponDockName'),
  skillDock: document.getElementById('skillDock'),
  skillIconWrap: document.getElementById('skillIconWrap'),
  skillCdMask: document.getElementById('skillCdMask'),
  skillCdText: document.getElementById('skillCdText'),
  skillUsesBadge: document.getElementById('skillUsesBadge'),
  skillDockName: document.getElementById('skillDockName')
};

// 高对比水墨武器剪影 SVG（大图标=当前手持，小图标=备用武器；3D 角色背后同步斜挂未手持的备用武器）
const WEAPON_SILHOUETTE_SVG = {
  sword: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M55 9L45 11L21 35L25 39L49 15L55 9Z" fill="currentColor" opacity="0.96"/>
    <path d="M54 10L24 38" stroke="#0a1622" stroke-width="1.3" stroke-linecap="round" opacity="0.55"/>
    <path d="M16 32L32 48L29 51L13 35L16 32Z" fill="#f6d57a"/>
    <path d="M21 43L13 51" stroke="currentColor" stroke-width="4.2" stroke-linecap="round"/>
    <circle cx="11" cy="53" r="3.4" fill="#f6d57a"/>
    <path d="M9 55C6 58 5 60 8 61C11 61 13 58 13 55" stroke="#6ef7e4" stroke-width="2" stroke-linecap="round"/>
  </svg>`,
  spear: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M57 7C51 9 44 13 39 19L45 25C51 20 55 13 57 7Z" fill="currentColor" opacity="0.98"/>
    <path d="M40 24L11 53" stroke="currentColor" stroke-width="3.6" stroke-linecap="round"/>
    <circle cx="40.5" cy="23.5" r="3.4" fill="#f6d57a"/>
    <path d="M38 26C33 27 29 31 27 35C32 34 36 31 39 28Z" fill="#ff4d42"/>
    <path d="M39 27C37 32 33 36 29 39C35 37 39 33 41 28Z" fill="#ff785a"/>
    <path d="M13 51L8 56L10 58L15 53Z" fill="#f6d57a"/>
  </svg>`
};

const SKILL_ICON_SVG = {
  poison_dart: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M54 10L34 22L22 36L28 42L42 30L54 10Z" fill="#4ff28e"/>
    <path d="M24 38L12 52L18 46L10 48L20 36Z" fill="#9c66ff"/>
    <circle cx="42" cy="44" r="4" fill="#52f594" opacity="0.88"/>
    <circle cx="51" cy="36" r="2.6" fill="#9cffbe" opacity="0.85"/>
    <circle cx="20" cy="20" r="3" fill="#b47cff" opacity="0.8"/>
  </svg>`,
  qi_break: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path d="M14 48C22 22 40 12 54 14C42 22 33 34 28 50L14 48Z" fill="#ffe274"/>
    <path d="M36 16L48 44" stroke="#ff7a45" stroke-width="3.6" stroke-linecap="round"/>
    <path d="M24 24L44 40" stroke="#fff7d4" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="48" cy="18" r="3.5" fill="#fff6d0"/>
  </svg>`,
  heal_potion: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <rect x="26" y="10" width="12" height="6" rx="2" fill="#f2cf78"/>
    <path d="M25 18C21 22 18 27 22 33C16 38 17 51 32 53C47 51 48 38 42 33C46 27 43 22 39 18H25Z" fill="#32cf8e" stroke="#a6ffd6" stroke-width="2"/>
    <path d="M32 32V46M25 39H39" stroke="#fff8dc" stroke-width="4" stroke-linecap="round"/>
  </svg>`,
  void_phase: `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
    <circle cx="32" cy="32" r="21" stroke="#b986ff" stroke-width="2.6" stroke-dasharray="6 4" opacity="0.85"/>
    <path d="M36 14C24 16 17 26 20 38C22 46 31 51 41 49C33 47 29 41 29 33C29 24 33 18 36 14Z" fill="#d2a8ff"/>
    <circle cx="38" cy="30" r="4.5" fill="#f2e4ff" opacity="0.9"/>
    <circle cx="24" cy="22" r="2.2" fill="#8fd6ff"/>
  </svg>`
};

let lastHudWeapon = null;
let lastHudSkill = null;

function updateCamModeHUD() {
  if (!dom.camLockText) return;
  if (camState.targetLocked) {
    dom.camLockText.textContent = (!net.active && enemies.length > 1) ? '◎ 目标锁定 (Tab切目标)' : '◎ 目标锁定';
    dom.camLockText.className = 'dot-on';
  } else {
    dom.camLockText.textContent = '✦ 自由动作视角';
    dom.camLockText.className = 'dot-free';
  }
  const lockedMouse = camState.pointerLocked || camState.mouseLocked;
  dom.camMouseText.textContent = lockedMouse ? '鼠标已锁 (甩鼠转视角)' : '鼠标自由';
  dom.camMouseText.className = lockedMouse ? 'dot-on' : '';
  dom.camZoomText.textContent = `视距 ${camState.zoomDist.toFixed(1)}m (滚轮)`;
}

function updateHUD() {
  if (game.mode === 'title') return;

  const syncFighter = (f, isMeSide, hpTxt, hpFill, hpTrail, pips, pipRow, bBar, bFill, bTxt, dashPips, dashMeta, tagsEl, weaponBadge) => {
    const maxH = f.maxHp || COMBAT.MAX_HP;
    const isInfDummy = (!net.active && !f.isPlayer && (game.soloMode === 'dummy' || game.soloMode === 'tutorial'));
    hpTxt.textContent = isInfDummy
      ? (game.soloMode === 'tutorial' ? '∞ / ∞ (演武教官)' : '∞ / ∞ (演武木桩)')
      : `${Math.ceil(f.hp)} / ${maxH}`;
    hpFill.style.width = `${(f.hp / maxH) * 100}%`;
    hpTrail.style.width = `${(f.displayHp / maxH) * 100}%`;

    if (weaponBadge) {
      const wm = WEAPON_META[f.weapon] || WEAPON_META.sword;
      weaponBadge.textContent = isMeSide ? `${wm.name} [Q]` : wm.name;
      weaponBadge.className = 'weapon-badge ' + (f.weapon === WEAPON.SPEAR ? 'spear' : 'sword');
    }

    if (f.stanceBroken) {
      pipRow.style.display = 'none';
      bBar.classList.add('active');
      const pct = clamp(f.brokenTimer / COMBAT.BROKEN_DURATION, 0, 1) * 100;
      bFill.style.width = `${pct}%`;
      bTxt.textContent = `破定 · ${f.brokenTimer.toFixed(1)}s 后恢复满`;
    } else {
      pipRow.style.display = 'flex';
      bBar.classList.remove('active');
      for (let i = 0; i < 5; i++) {
        pips[i].classList.toggle('filled', i < f.stance);
        pips[i].classList.toggle('lost', i >= f.stance);
      }
    }

    // 3-Charge Dash Stamina Pips (6s recharge each, 0.5s chain interval)
    for (let i = 0; i < COMBAT.DASH_MAX_CHARGES; i++) {
      const pip = dashPips[i];
      const fill = pip.firstElementChild;
      if (i < f.dashCharges) {
        fill.style.width = '100%';
        pip.classList.remove('recharging');
        pip.classList.toggle('gap', f.dashInterval > 0);
      } else if (i === f.dashCharges && f.dashCharges < COMBAT.DASH_MAX_CHARGES) {
        const pct = clamp(1 - f.dashRecharge / COMBAT.DASH_RECHARGE_TIME, 0, 1) * 100;
        fill.style.width = `${pct}%`;
        pip.classList.add('recharging');
        pip.classList.remove('gap');
      } else {
        fill.style.width = '0%';
        pip.classList.remove('recharging', 'gap');
      }
    }
    if (f.dashInterval > 0 && f.dashCharges > 0) {
      dashMeta.textContent = `${f.dashCharges}/3 · 间隔${f.dashInterval.toFixed(1)}s`;
    } else if (f.dashCharges < COMBAT.DASH_MAX_CHARGES) {
      dashMeta.textContent = `${f.dashCharges}/3 · ${f.dashRecharge.toFixed(1)}s`;
    } else {
      dashMeta.textContent = `3/3 就绪`;
    }

    // Live state tags
    const tags = [];
    const isSpear = f.weapon === WEAPON.SPEAR;
    if (!net.active && f === player && game.soloMode === 'oneHit') tags.push(['片叶不沾身 · 一血无伤', 'warn']);
    if (f.state === ST.WEAPON_SWITCH) tags.push([`切兵中 → ${(WEAPON_META[f.switchTarget || f.weapon] || WEAPON_META.sword).name}`, 'gold']);
    if (f.stanceBroken) tags.push(['破定 · 前摇+50%', 'warn']);
    if (f.state === ST.STAGGER) tags.push(['僵直', 'warn']);
    if (f.state === ST.DASH && f.invuln > 0) tags.push(['滑步无敌', 'jade']);
    if (f.dashFeintTimer > 0 && f.state !== ST.FEINT && f.state !== ST.SPEAR_PIERCE) {
      tags.push([isSpear ? '右键瞬发满蓄贯穿' : '左键疾影虚刺就绪', isSpear ? 'gold' : 'jade']);
    }
    if (f.state === ST.FEINT && f.isDashFeint && !isSpear) tags.push(['疾影虚刺!', 'jade']);
    if (f.state === ST.SPEAR_PIERCE) tags.push([f.pierceIsFull ? '满蓄贯穿!' : '惊魂贯穿', 'gold']);
    if (f.state === ST.HEAVY_CHARGE) {
      tags.push(f.getScaledQiDamage().isFull
        ? [isSpear ? '满蓄贯穿就绪 · 受击可断' : '满蓄保持 · 受击可断', 'gold']
        : ['蓄力中 · 受击可断', 'gold']);
    }
    if (f.isHeavySuperArmor()) tags.push(['蓄劲霸体', 'gold']);
    if (f.isParrying()) tags.push(['太极招架', 'jade']);
    if (f.state === ST.PARRY_READY) tags.push([isSpear ? '穿身到位 · 可反击!' : '可发动反击!', 'gold']);
    if (f.state === ST.THRUST_READY) tags.push([isSpear ? '可凌空跃砸!' : '可发动突刺!', 'jade']);
    if (f.isVoidPhased()) tags.push([`归墟虚化 ${f.voidPhaseTimer.toFixed(1)}s`, 'violet']);
    if (f.poisonLeft > 0) tags.push([`流毒 余${Math.ceil(f.poisonLeft)}伤`, 'poison']);
    if (f.skillId === 'qi_break' && f.qiBreakWindow > 0 && f.skillCd <= 0) tags.push(['破气斩可追击 [E]', 'gold']);
    if (f.state === ST.FEINT_C1 || f.state === ST.FEINT_C2 || f.state === ST.FEINT_C3) tags.push(['绕背连招', 'jade']);
    if (f.state === ST.SPEAR_VAULT_STAB) tags.push(['翻身重刺!', 'gold']);
    tagsEl.innerHTML = tags.map(([t, cls]) => `<span class="status-tag ${cls}">${t}</span>`).join('');
  };

  const me = getMe(), op = getOpp();
  syncFighter(me, true, dom.pHpText, dom.pHpFill, dom.pHpTrail, dom.pStancePips, dom.pStanceRow, dom.pBrokenBar, dom.pBrokenFill, dom.pBrokenText, dom.pDashPips, dom.pDashMeta, dom.pTags, dom.pWeaponBadge);
  syncFighter(op, false, dom.eHpText, dom.eHpFill, dom.eHpTrail, dom.eStancePips, dom.eStanceRow, dom.eBrokenBar, dom.eBrokenFill, dom.eBrokenText, dom.eDashPips, dom.eDashMeta, dom.eTags, dom.eWeaponBadge);

  // Sync Map Badge on Center Crest
  if (dom.crestMap) {
    const mCfg = getMapCfg(game.mapId);
    dom.crestMap.textContent = mCfg.name;
  }

  // Sync Weapon Silhouette Dock (Big Held Weapon + Small Standby Weapon)
  if (dom.weaponDock && me.weapon !== lastHudWeapon) {
    lastHudWeapon = me.weapon;
    const isSpear = me.weapon === WEAPON.SPEAR;
    const otherWp = isSpear ? WEAPON.SWORD : WEAPON.SPEAR;
    dom.weaponDock.className = 'weapon-dock ' + (isSpear ? 'spear' : 'sword');
    dom.weaponDock.dataset.weapon = me.weapon;
    dom.weaponMainWrap.dataset.weapon = me.weapon;
    dom.weaponMainWrap.style.color = isSpear ? '#ffbe8a' : '#8bf9e8';
    dom.weaponMainWrap.innerHTML = WEAPON_SILHOUETTE_SVG[me.weapon];
    dom.weaponSubWrap.dataset.weapon = otherWp;
    dom.weaponSubWrap.style.color = otherWp === WEAPON.SPEAR ? '#e69b6c' : '#7accc0';
    dom.weaponSubWrap.innerHTML = WEAPON_SILHOUETTE_SVG[otherWp];
    dom.weaponDockName.textContent = (WEAPON_META[me.weapon] || WEAPON_META.sword).name;
  }

  // Sync [E] Secret Skill Dock (Icon, Live Cooldown, Uses Badge, Ready/Void Glow)
  if (dom.skillDock) {
    const skId = me.skillId || game.selectedSkill || 'poison_dart';
    const skCfg = SKILLS[skId] || SKILLS.poison_dart;
    if (skId !== lastHudSkill) {
      lastHudSkill = skId;
      dom.skillDock.dataset.skill = skId;
      dom.skillIconWrap.innerHTML = SKILL_ICON_SVG[skId] || SKILL_ICON_SVG.poison_dart;
      dom.skillDockName.textContent = skCfg.name;
    }
    const maxCd = skCfg.cd || 2.0;
    const cd = Math.max(0, me.skillCd || 0);
    const isHeal = skId === 'heal_potion';
    const isQiBreak = skId === 'qi_break';
    const isVoid = skId === 'void_phase';

    if (isHeal) {
      dom.skillUsesBadge.style.display = '';
      dom.skillUsesBadge.textContent = `${me.skillUsesLeft}/${COMBAT.SKILL_HEAL_USES}`;
    } else if (isVoid && me.isVoidPhased()) {
      dom.skillUsesBadge.style.display = '';
      dom.skillUsesBadge.textContent = `${me.voidPhaseTimer.toFixed(1)}s`;
    } else if (isQiBreak && me.qiBreakWindow > 0 && cd <= 0) {
      dom.skillUsesBadge.style.display = '';
      dom.skillUsesBadge.textContent = `${me.qiBreakWindow.toFixed(1)}s`;
    } else {
      dom.skillUsesBadge.style.display = 'none';
    }

    if (cd > 0.05) {
      const pct = clamp(cd / maxCd, 0, 1) * 100;
      dom.skillCdMask.style.height = `${pct}%`;
      dom.skillCdText.textContent = cd >= 10 ? `${Math.ceil(cd)}s` : `${cd.toFixed(1)}s`;
    } else {
      dom.skillCdMask.style.height = '0%';
      dom.skillCdText.textContent = '';
    }

    const readyPulse = isQiBreak && me.qiBreakWindow > 0 && cd <= 0;
    const voidActive = isVoid && me.isVoidPhased();
    const depleted = (isHeal && me.skillUsesLeft <= 0) || (isQiBreak && me.qiBreakWindow <= 0 && cd <= 0);
    dom.skillDock.classList.toggle('ready-pulse', readyPulse);
    dom.skillDock.classList.toggle('void-active', voidActive);
    dom.skillDock.classList.toggle('depleted', depleted && !readyPulse && !voidActive);
  }

  if (!net.active) {
    document.getElementById('pTitleText').textContent = player.title || '青衫剑客 · 玩家';
    document.getElementById('eNameText').textContent = op.name || '断岳';
    document.getElementById('eTitleText').textContent = op.title || (game.soloMode === 'dummy' ? '练功木桩 · 不动' : '玄衣剑豪 · AI');
    if (game.soloMode === 'luBu3') {
      const aliveCnt = getLivingEnemies().length;
      document.getElementById('crestTitle').textContent = `三英战吕布 · 残敌 ${aliveCnt}/3`;
      dom.squadBar.style.display = 'flex';
      dom.squadBar.innerHTML = enemies.map((e) => {
        const dead = e.state === ST.DEAD;
        const locked = (camState.targetLocked && e === op && !dead);
        const pct = Math.round(clamp(e.hp / e.maxHp, 0, 1) * 100);
        return `<div class="squad-chip${locked ? ' locked' : ''}${dead ? ' dead' : ''}">
          <div class="squad-chip-head"><span>${locked ? '◎ ' : ''}${e.name}</span><span>${Math.ceil(e.hp)}</span></div>
          <div class="squad-chip-bar"><div class="squad-chip-fill" style="width:${pct}%"></div></div>
        </div>`;
      }).join('');
    } else {
      dom.squadBar.style.display = 'none';
      if (game.soloMode === 'seaGod9') {
        document.getElementById('crestTitle').textContent = `海神九考 · 第 ${game.seaTrial}/9 考`;
      } else if (game.soloMode === 'oneHit') {
        document.getElementById('crestTitle').textContent = '片叶不沾身 · 一血';
      } else if (game.soloMode === 'tutorial' && typeof tutorial !== 'undefined') {
        document.getElementById('crestTitle').textContent = `武学引导 · ${tutorial.stepIdx + 1}/${TUTORIAL_STEPS.length}`;
      } else {
        document.getElementById('crestTitle').textContent = '问道对弈';
      }
    }
  } else {
    dom.squadBar.style.display = 'none';
  }
  updateCamModeHUD();

  const mins = Math.floor(matchStats.time / 60);
  const secs = Math.floor(matchStats.time % 60);
  dom.timer.textContent = `${String(mins).padStart(2,'0')}:${String(secs).padStart(2,'0')}`;
  dom.execCounter.textContent = game.soloMode === 'seaGod9' && !net.active
    ? `引血斩敌 ${matchStats.kills}/9`
    : `破击 ${matchStats.playerExecs} : ${matchStats.aiExecs}`;

  // Dynamic Action Prompt Priority (checks all living enemies in 1v3!)
  const execCand = (net.active ? [op] : getLivingEnemies()).find(e => e.stanceBroken && e.state !== ST.EXEC_VICTIM && e.state !== ST.DEAD && Math.hypot(e.x - me.x, e.z - me.z) <= COMBAT.EXEC_RANGE);
  const isTouchUI = (typeof mobileControls !== 'undefined' && mobileControls.enabled);
  let showPrompt = false;
  if (execCand) {
    showPrompt = true;
    dom.promptBadge.className = 'prompt-badge crimson';
    dom.promptKey.textContent = isTouchUI ? '破击' : 'F';
    dom.promptText.textContent = `破击 · 处决${enemies.length > 1 ? execCand.name : ''}！（剩余 ${execCand.brokenTimer.toFixed(1)}s）`;
  } else if (me.skillId === 'qi_break' && me.qiBreakWindow > 0 && me.skillCd <= 0) {
    showPrompt = true;
    dom.promptBadge.className = 'prompt-badge';
    dom.promptKey.textContent = isTouchUI ? '秘技' : 'E';
    dom.promptText.textContent = `破气斩 · 追击扣定！（剩余 ${me.qiBreakWindow.toFixed(1)}s）`;
  } else if (me.state === ST.THRUST_READY) {
    showPrompt = true;
    dom.promptBadge.className = 'prompt-badge jade';
    dom.promptKey.textContent = isTouchUI ? '招架 / 虚招' : '左键 / 右键 / 空格';
    dom.promptText.textContent = me.weapon === WEAPON.SPEAR ? '剑气已挡 · 高高跃起砸向敌人！' : '剑气已挡 · 立即发动突刺！';
  } else if (me.state === ST.PARRY_READY) {
    showPrompt = true;
    dom.promptBadge.className = 'prompt-badge';
    dom.promptKey.textContent = isTouchUI ? '招架 / 虚招' : '左键 / 右键 / 空格';
    dom.promptText.textContent = me.weapon === WEAPON.SPEAR ? '穿行至敌后 · 立即回马反击！' : '招架成功 · 立即反击！';
  } else if ((me.state === ST.FEINT_WRAP && me.wrapStyle !== 'vault') || me.state === ST.FEINT_C1 || me.state === ST.FEINT_C2) {
    showPrompt = true;
    dom.promptBadge.className = 'prompt-badge jade';
    dom.promptKey.textContent = isTouchUI ? '连点虚招' : '连按 左键';
    const step = me.state === ST.FEINT_WRAP ? '1/3 撩' : (me.state === ST.FEINT_C1 ? '2/3 刺' : '3/3 X字斩');
    dom.promptText.textContent = `绕背连招 · 衔接第 ${step}！`;
  }
  dom.prompt.classList.toggle('show', showPrompt);

  if (isTouchUI) {
    mobileControls.syncHUD(me, op, execCand);
  }
}

