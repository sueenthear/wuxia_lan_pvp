'use strict';

/**
 * 2D 屏幕空间绘制（书法招式弹幕、1v3 头顶血条定力条、蓄力环、破击准星与光晕）
 */

function projectWorldToScreen(wx, wy, wz) {
  const m = game.viewProjMat;
  const cx = m[0]*wx + m[4]*wy + m[8]*wz + m[12];
  const cy = m[1]*wx + m[5]*wy + m[9]*wz + m[13];
  const cw = m[3]*wx + m[7]*wy + m[11]*wz + m[15];
  if (cw <= 0.1) return null;
  const ndcX = cx / cw, ndcY = cy / cw;
  return {
    x: (ndcX * 0.5 + 0.5) * fxCanvas.width,
    y: (0.5 - ndcY * 0.5) * fxCanvas.height,
    depth: cw
  };
}

function renderOverlay2D() {
  const w = fxCanvas.width, h = fxCanvas.height;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  fx2d.clearRect(0, 0, w, h);
  const me = getMe(), op = getOpp();

  // 1. Subtle Wuxia Ink Vignette (intensifies on low HP, Void Phase, or Execution!)
  const lowHp = me.maxHp > 1 && (me.hp / me.maxHp) < 0.26;
  const voidOn = me.isVoidPhased();
  const vigAlpha = game.camExecTimer > 0 ? 0.58 : (voidOn ? 0.42 : (lowHp ? 0.36 : 0.22));
  const vg = fx2d.createRadialGradient(w*0.5, h*0.5, Math.min(w,h)*0.28, w*0.5, h*0.5, Math.max(w,h)*0.68);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  const vigCol = game.camExecTimer > 0
    ? `rgba(4,7,14,${vigAlpha})`
    : (voidOn ? `rgba(74,26,138,${vigAlpha})` : (lowHp ? `rgba(60,8,12,${vigAlpha})` : `rgba(4,7,14,${vigAlpha})`));
  vg.addColorStop(1, vigCol);
  fx2d.fillStyle = vg;
  fx2d.fillRect(0, 0, w, h);

  // 2. Radial Speed-Lines during 突刺 / 绕背 / 惊魂贯穿 / 枪招架穿身 / 疾影虚刺 / 破击
  const isSpearPierceDash = (me.state === ST.SPEAR_PIERCE && me.stateT >= (me.pierceStartT || 0.12) && me.stateT <= (me.pierceDashEndT || 0.42));
  const isSpearParryDash = (me.state === ST.PARRY_READY && me.weapon === WEAPON.SPEAR && me.stateT <= 0.24);
  if (
    me.state === ST.THRUST || me.state === ST.FEINT_WRAP || isSpearPierceDash || isSpearParryDash ||
    (me.state === ST.FEINT && me.isDashFeint && me.stateT < me.moveLungeT) || game.camExecTimer > 0
  ) {
    fx2d.save();
    fx2d.translate(w * 0.5, h * 0.5);
    fx2d.strokeStyle = game.camExecTimer > 0
      ? 'rgba(255, 110, 80, 0.22)'
      : ((isSpearPierceDash || isSpearParryDash || (me.weapon === WEAPON.SPEAR && (me.state === ST.FEINT_WRAP || me.state === ST.THRUST)))
        ? 'rgba(255, 190, 96, 0.26)'
        : 'rgba(130, 245, 255, 0.24)');
    fx2d.lineWidth = 2 * dpr;
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * TAU + game.time * 2.5;
      const r0 = Math.min(w, h) * (0.28 + (i % 3) * 0.07);
      const r1 = Math.max(w, h) * 0.72;
      fx2d.beginPath();
      fx2d.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      fx2d.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      fx2d.stroke();
    }
    fx2d.restore();
  }

  // 2.5. Crisp Wuxia Starburst Clash Lens-Flares at Projected 3D Impact Points!
  for (const fl of clashFlares) {
    const sp = projectWorldToScreen(fl.x, fl.y, fl.z);
    if (!sp) continue;
    const u = fl.t / fl.dur;
    const a = Math.pow(1.0 - u, 1.5);
    const rad = fl.size * (0.6 + u * 1.1) * dpr;
    const rgb = `${Math.round(fl.color[0]*255)},${Math.round(fl.color[1]*255)},${Math.round(fl.color[2]*255)}`;
    fx2d.save();
    fx2d.globalCompositeOperation = 'lighter';
    fx2d.translate(sp.x, sp.y);
    const g = fx2d.createRadialGradient(0, 0, 2, 0, 0, rad);
    g.addColorStop(0, `rgba(255,255,248,${a * 0.95})`);
    g.addColorStop(0.28, `rgba(${rgb},${a * 0.65})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    fx2d.fillStyle = g;
    fx2d.beginPath(); fx2d.arc(0, 0, rad, 0, TAU); fx2d.fill();
    // 4-point crisp katana/jian clash cross-star
    fx2d.fillStyle = `rgba(255, 252, 238, ${a * 0.85})`;
    for (const rot of [0.22, 1.79]) {
      fx2d.save();
      fx2d.rotate(rot);
      fx2d.beginPath();
      fx2d.ellipse(0, 0, rad * 1.35, rad * 0.075, 0, 0, TAU);
      fx2d.fill();
      fx2d.restore();
    }
    fx2d.restore();
  }

  // 3. Cinematic Letterbox Bars during 破击 Execution
  if (game.letterbox > 0.01) {
    const barH = h * 0.095 * game.letterbox;
    fx2d.fillStyle = '#04060a';
    fx2d.fillRect(0, 0, w, barH);
    fx2d.fillRect(0, h - barH, w, barH);
    fx2d.fillStyle = 'rgba(232, 195, 106, 0.45)';
    fx2d.fillRect(0, barH - 1.5, w, 1.5);
    fx2d.fillRect(0, h - barH, w, 1.5);
  }

  if (game.mode === 'title') return;

  // 3.8. Target Lock-On Reticle & Multi-Enemy Overhead HP/Stance Bars (三英战吕布!)
  if (camState.targetLocked && op && op.state !== ST.DEAD) {
    const sp = projectWorldToScreen(op.x, 1.25, op.z);
    if (sp) {
      const r = (10 + Math.sin(game.time * 6) * 1.4) * dpr;
      fx2d.save();
      fx2d.translate(sp.x, sp.y);
      fx2d.rotate(PI * 0.25);
      fx2d.strokeStyle = 'rgba(110, 245, 224, 0.85)';
      fx2d.shadowColor = '#40e8cf';
      fx2d.shadowBlur = 10 * dpr;
      fx2d.lineWidth = 2 * dpr;
      fx2d.strokeRect(-r * 0.65, -r * 0.65, r * 1.3, r * 1.3);
      fx2d.fillStyle = '#d8fff8';
      fx2d.fillRect(-2 * dpr, -2 * dpr, 4 * dpr, 4 * dpr);
      fx2d.restore();
    }
  }
  if (!net.active && enemies.length > 1) {
    for (const e of enemies) {
      if (e.state === ST.DEAD) continue;
      const sp = projectWorldToScreen(e.x, 2.08, e.z);
      if (!sp) continue;
      const isLocked = (camState.targetLocked && e === op);
      const bw = 78 * dpr, bh = 6 * dpr;
      fx2d.save();
      fx2d.translate(sp.x, sp.y);
      fx2d.font = `bold ${11 * dpr}px "STKaiti","KaiTi","PingFang SC",serif`;
      fx2d.textAlign = 'center';
      fx2d.fillStyle = isLocked ? '#8efae5' : '#f2dfba';
      fx2d.strokeStyle = 'rgba(4,8,16,0.9)';
      fx2d.lineWidth = 3 * dpr;
      const nm = isLocked ? `◎ ${e.name}` : e.name;
      fx2d.strokeText(nm, 0, -10 * dpr);
      fx2d.fillText(nm, 0, -10 * dpr);
      fx2d.fillStyle = 'rgba(8, 12, 22, 0.82)';
      fx2d.fillRect(-bw * 0.5 - 1, -2 * dpr, bw + 2, bh + 2);
      fx2d.fillStyle = isLocked ? '#ff6f5c' : '#d64545';
      fx2d.fillRect(-bw * 0.5, -2 * dpr + 1, bw * clamp(e.hp / e.maxHp, 0, 1), bh);
      // 5 mini stance pips under HP bar
      const pw = (bw - 8 * dpr) / 5;
      for (let i = 0; i < 5; i++) {
        fx2d.fillStyle = e.stanceBroken ? '#ff4f42' : (i < e.stance ? '#ffd97a' : 'rgba(255,255,255,0.16)');
        fx2d.fillRect(-bw * 0.5 + i * (pw + 2 * dpr), bh + 2 * dpr, pw, 3 * dpr);
      }
      fx2d.restore();
    }
  }

  // 4. Projected 3D Broken-Stance Execution Sigil 「破」 over any broken fighter!
  for (const f of getAllFighters()) {
    if (f.stanceBroken && f.state !== ST.DEAD && f.state !== ST.EXEC_VICTIM) {
      const sp = projectWorldToScreen(f.x, 1.35, f.z);
      if (sp) {
        const rad = 34 * dpr;
        const frac = clamp(f.brokenTimer / COMBAT.BROKEN_DURATION, 0, 1);
        fx2d.save();
        fx2d.translate(sp.x, sp.y);
        fx2d.beginPath();
        fx2d.arc(0, 0, rad, 0, TAU);
        fx2d.fillStyle = 'rgba(35, 4, 8, 0.62)';
        fx2d.fill();
        fx2d.lineWidth = 4 * dpr;
        fx2d.strokeStyle = 'rgba(255, 80, 60, 0.25)';
        fx2d.stroke();
        fx2d.beginPath();
        fx2d.arc(0, 0, rad, -PI * 0.5, -PI * 0.5 + TAU * frac);
        fx2d.strokeStyle = '#ff6548';
        fx2d.shadowColor = '#ff3824';
        fx2d.shadowBlur = 14 * dpr;
        fx2d.stroke();
        fx2d.fillStyle = '#fff0d6';
        fx2d.font = `bold ${26 * dpr}px "STKaiti","KaiTi",serif`;
        fx2d.textAlign = 'center';
        fx2d.textBaseline = 'middle';
        fx2d.fillText('破', 0, -2 * dpr);
        fx2d.font = `bold ${11 * dpr}px Consolas, monospace`;
        fx2d.fillStyle = '#ffbfa8';
        fx2d.fillText(f.brokenTimer.toFixed(1) + 's', 0, 21 * dpr);
        if (f !== me && Math.hypot(f.x - me.x, f.z - me.z) <= COMBAT.EXEC_RANGE) {
          fx2d.font = `bold ${13 * dpr}px "PingFang SC","Microsoft YaHei",sans-serif`;
          fx2d.fillStyle = '#ffe594';
          fx2d.fillText('[F] 破击', 0, -rad - 12 * dpr);
        }
        fx2d.restore();
      }
    }
  }

  // 4.5. Projected [E] 破气斩追击标记 when Sword-Qi hit opens the follow-up window!
  if (me.skillId === 'qi_break' && me.qiBreakWindow > 0 && me.skillCd <= 0 && op && op.state !== ST.DEAD) {
    const qTarget = me.qiBreakTarget || op;
    if (qTarget && qTarget.state !== ST.DEAD) {
      const sp = projectWorldToScreen(qTarget.x, 1.85, qTarget.z);
      if (sp) {
        const pulse = 1.0 + 0.1 * Math.sin(game.time * 16);
        fx2d.save();
        fx2d.translate(sp.x, sp.y);
        fx2d.scale(pulse, pulse);
        fx2d.font = `900 ${15 * dpr}px "STKaiti","KaiTi","PingFang SC",serif`;
        fx2d.textAlign = 'center';
        fx2d.lineWidth = 4 * dpr;
        fx2d.strokeStyle = 'rgba(8, 12, 22, 0.92)';
        fx2d.shadowColor = '#ffd452';
        fx2d.shadowBlur = 14 * dpr;
        fx2d.fillStyle = '#ffe87c';
        const txt = `⚡ [E] 破气斩 (${me.qiBreakWindow.toFixed(1)}s)`;
        fx2d.strokeText(txt, 0, 0);
        fx2d.fillText(txt, 0, 0);
        fx2d.restore();
      }
    }
  }

  // 5. Local Player Right-Click Charge Gauge (蓄气环 — live escalating Sword-Qi damage!)
  if (me.state === ST.HEAVY_CHARGE) {
    const sp = projectWorldToScreen(me.x, 1.45, me.z) || { x: w * 0.5, y: h * 0.65 };
    const th = me.qiThreshold();
    const ratio = clamp(me.chargeTime / th, 0, 1);
    const over = me.chargeTime >= th;
    const { ratio: qiR, dmg: liveDmg, isFull: full, dist: pierceDist } = me.getScaledQiDamage();
    const isSpearMe = me.weapon === WEAPON.SPEAR;
    const rad = 39 * dpr;
    fx2d.save();
    fx2d.translate(sp.x, sp.y);
    fx2d.beginPath();
    fx2d.arc(0, 0, rad, 0, TAU);
    fx2d.fillStyle = 'rgba(7, 11, 20, 0.56)';
    fx2d.fill();
    fx2d.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    fx2d.lineWidth = 5 * dpr;
    fx2d.stroke();

    fx2d.beginPath();
    fx2d.arc(0, 0, rad, -PI * 0.5, -PI * 0.5 + TAU * ratio);
    fx2d.strokeStyle = full ? '#ffe46b' : (over ? '#6ef8ff' : '#ffb84d');
    fx2d.shadowColor = full ? '#ffae24' : (over ? '#52f0ff' : '#ff9524');
    fx2d.shadowBlur = 16 * dpr;
    fx2d.lineWidth = (over ? 5.5 : 5) * dpr;
    fx2d.stroke();

    if (over) {
      fx2d.beginPath();
      fx2d.arc(0, 0, rad + 8 * dpr, -PI * 0.5, -PI * 0.5 + TAU * qiR);
      fx2d.strokeStyle = full ? '#ffdf5e' : '#ffaa44';
      fx2d.shadowColor = '#ff9d24';
      fx2d.shadowBlur = 18 * dpr;
      fx2d.lineWidth = 4.5 * dpr;
      fx2d.stroke();
    }

    fx2d.shadowBlur = 0;
    fx2d.lineWidth = 3 * dpr;
    fx2d.strokeStyle = 'rgba(4, 7, 14, 0.92)';
    fx2d.fillStyle = full ? '#fff4b8' : (over ? '#d8ffff' : '#ffe8b8');
    fx2d.font = `bold ${12.5 * dpr}px "STKaiti","KaiTi","PingFang SC",serif`;
    fx2d.textAlign = 'center';
    fx2d.textBaseline = 'middle';
    if (over) {
      const topTxt = full
        ? (isSpearMe ? '满蓄贯穿' : '满蓄保持')
        : (isSpearMe ? `贯穿 ${pierceDist.toFixed(1)}m` : '蓄力剑气');
      fx2d.strokeText(topTxt, 0, -8 * dpr);
      fx2d.fillText(topTxt, 0, -8 * dpr);
      fx2d.font = `bold ${11 * dpr}px Consolas, monospace`;
      fx2d.fillStyle = full ? '#ffe56b' : '#9cf8ff';
      const penPreview = Math.round(liveDmg * COMBAT.QI_FULL_PARRY_PENETRATION);
      const botTxt = full ? `${liveDmg}伤·穿${penPreview}` : `${liveDmg} 伤`;
      fx2d.strokeText(botTxt, 0, 9 * dpr);
      fx2d.fillText(botTxt, 0, 9 * dpr);
    } else {
      const waitTxt = me.stanceBroken ? '蓄气(慢)' : (isSpearMe ? '蓄枪中' : '蓄气中');
      fx2d.strokeText(waitTxt, 0, 0);
      fx2d.fillText(waitTxt, 0, 0);
    }
    fx2d.restore();
  }

  // 6. Opponent Move Telegraph Indicators (supports all living enemies in 1v3!)
  const oppList = net.active ? [op] : getLivingEnemies();
  for (const oppUnit of oppList) {
    if (
      oppUnit.state === ST.HEAVY_CHARGE ||
      (oppUnit.state === ST.HEAVY_SLASH && oppUnit.stateT < oppUnit.moveHitT) ||
      (oppUnit.state === ST.SPEAR_PIERCE && oppUnit.stateT < oppUnit.pierceStartT)
    ) {
      const sp = projectWorldToScreen(oppUnit.x, 2.42, oppUnit.z);
      if (sp) {
        const isOppSpear = oppUnit.weapon === WEAPON.SPEAR;
        const isPierceWindup = oppUnit.state === ST.SPEAR_PIERCE;
        const isQi = isPierceWindup || (oppUnit.state === ST.HEAVY_CHARGE && oppUnit.chargeTime >= oppUnit.qiThreshold());
        const isFullQi = isPierceWindup ? oppUnit.pierceIsFull : (isQi && oppUnit.getScaledQiDamage().isFull);
        fx2d.save();
        fx2d.font = `bold ${15 * dpr}px "STKaiti","KaiTi","PingFang SC",serif`;
        fx2d.textAlign = 'center';
        fx2d.fillStyle = isFullQi ? '#ffe46b' : (isQi ? '#7cf7ff' : '#ffbe5c');
        fx2d.shadowColor = isFullQi ? '#ff9d1a' : (isQi ? '#00d8ff' : '#ff6a00');
        fx2d.shadowBlur = 12 * dpr;
        let teleTxt;
        if (isOppSpear) {
          teleTxt = isFullQi
            ? '⚡ 满蓄贯穿 [穿招75% · Shift滑步]'
            : (isQi ? '⚡ 惊魂贯穿蓄势 [空格招架 / 滑步]' : '🔥 惊魂横斩 [空格招架→反击]');
        } else {
          teleTxt = isFullQi
            ? '⚡ 满蓄剑气 [穿招75% · Shift滑步]'
            : (isQi ? '⚡ 剑气蓄势 [空格格挡→突刺/跃砸]' : '🔥 蓄劲 [空格招架→反击]');
        }
        fx2d.fillText(teleTxt, sp.x, sp.y);
        fx2d.restore();
      }
    } else if (oppUnit.isParrying()) {
      const sp = projectWorldToScreen(oppUnit.x, 2.42, oppUnit.z);
      if (sp) {
        fx2d.save();
        fx2d.font = `bold ${15 * dpr}px "STKaiti","KaiTi","PingFang SC",serif`;
        fx2d.textAlign = 'center';
        fx2d.fillStyle = '#8efae5';
        fx2d.shadowColor = '#2be8c8';
        fx2d.shadowBlur = 12 * dpr;
        fx2d.fillText('🛡 招架中 [左键虚招→绕背3连]', sp.x, sp.y);
        fx2d.restore();
      }
    } else if (oppUnit.state === ST.FEINT && oppUnit.stateT < oppUnit.moveHitT) {
      const sp = projectWorldToScreen(oppUnit.x, 2.42, oppUnit.z);
      if (sp) {
        fx2d.save();
        fx2d.font = `bold ${14.5 * dpr}px "STKaiti","KaiTi","PingFang SC",serif`;
        fx2d.textAlign = 'center';
        fx2d.fillStyle = '#9cf8eb';
        fx2d.shadowColor = '#3be0c8';
        fx2d.shadowBlur = 10 * dpr;
        fx2d.fillText(oppUnit.isDashFeint ? '💨 疾影虚刺 [右键蓄劲→1.5倍伤]' : '🌀 虚招起手 [右键蓄劲→1.5倍伤]', sp.x, sp.y);
        fx2d.restore();
      }
    }
  }

  // 7. Floating 3D-Projected Damage & Clash Numbers
  for (const ft of floatingTexts) {
    const sp = projectWorldToScreen(ft.wx, ft.wy, ft.wz);
    if (!sp) continue;
    const u = ft.t / ft.dur;
    const alpha = u < 0.15 ? u / 0.15 : 1.0 - Math.pow((u - 0.15) / 0.85, 1.8);
    const pop = u < 0.12 ? lerp(1.45, 1.0, u / 0.12) : 1.0;
    fx2d.save();
    fx2d.globalAlpha = clamp(alpha, 0, 1);
    fx2d.font = `800 ${Math.round(20 * ft.scale * pop * dpr)}px "STKaiti","KaiTi","Microsoft YaHei",serif`;
    fx2d.textAlign = 'center';
    fx2d.lineWidth = 4 * dpr;
    fx2d.strokeStyle = 'rgba(6, 10, 18, 0.88)';
    fx2d.strokeText(ft.text, sp.x, sp.y);
    fx2d.fillStyle = ft.color;
    fx2d.fillText(ft.text, sp.x, sp.y);
    fx2d.restore();
  }

  // 8. Dramatic Brush-Calligraphy Combat Callouts
  for (const b of calligraphyBanners) {
    const u = b.t / b.dur;
    const fadeIn = smoothstep(u / 0.14);
    const fadeOut = u > 0.72 ? 1.0 - smoothstep((u - 0.72) / 0.28) : 1.0;
    const alpha = fadeIn * fadeOut;
    const sc = b.dramatic ? lerp(1.55, 1.0, easeOutCubic(Math.min(1, u * 4.5))) : lerp(1.22, 1.0, easeOutCubic(Math.min(1, u * 5)));
    const isShortMobile = (typeof mobileControls !== 'undefined' && mobileControls.enabled && window.innerHeight < 520);
    const cy = isShortMobile
      ? (b.dramatic ? h * 0.36 : h * 0.31)
      : (b.dramatic ? h * 0.29 : h * 0.22);

    fx2d.save();
    fx2d.globalAlpha = clamp(alpha, 0, 1);
    fx2d.translate(w * 0.5, cy);
    fx2d.scale(sc, sc);

    // Ink brush wash backdrop strip
    const bw = (b.dramatic ? 380 : 300) * dpr;
    const bh = (b.dramatic ? 78 : 54) * dpr;
    const g = fx2d.createLinearGradient(-bw, 0, bw, 0);
    g.addColorStop(0, 'rgba(6, 9, 16, 0)');
    g.addColorStop(0.25, 'rgba(8, 12, 22, 0.72)');
    g.addColorStop(0.75, 'rgba(8, 12, 22, 0.72)');
    g.addColorStop(1, 'rgba(6, 9, 16, 0)');
    fx2d.fillStyle = g;
    fx2d.fillRect(-bw, -bh * 0.55, bw * 2, bh);

    fx2d.textAlign = 'center';
    fx2d.textBaseline = 'middle';
    fx2d.font = `900 ${Math.round((b.dramatic ? 44 : 28) * dpr)}px "STKaiti","KaiTi","Noto Serif SC",serif`;
    fx2d.shadowColor = b.color;
    fx2d.shadowBlur = (b.dramatic ? 24 : 12) * dpr;
    fx2d.lineWidth = 5 * dpr;
    fx2d.strokeStyle = 'rgba(5, 8, 14, 0.92)';
    fx2d.strokeText(b.main, 0, -4 * dpr);
    fx2d.fillStyle = b.color;
    fx2d.fillText(b.main, 0, -4 * dpr);

    if (b.sub) {
      fx2d.shadowBlur = 0;
      fx2d.font = `600 ${Math.round(13.5 * dpr)}px "PingFang SC","Microsoft YaHei",sans-serif`;
      fx2d.fillStyle = '#efe7d6';
      fx2d.fillText(b.sub, 0, (b.dramatic ? 28 : 20) * dpr);
    }
    fx2d.restore();
  }
}

