'use strict';

/**
 * WebGL 3D 三通道渲染器（角色程序化骨骼绘制、丝滑刀光、飘带、粒子与月下擂台）
 */

const tmpNormMat = new Float32Array(9);
const tmpM4 = m4Create();
const lightPosArr = new Float32Array(6 * 4);
const lightColArr = new Float32Array(6 * 3);

function bindLitMesh(mesh) {
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vboPos);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vboNorm);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vboUV);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);
}

function drawLit(mesh, modelMat, color, opts = {}) {
  bindLitMesh(mesh);
  m3NormalFromM4(tmpNormMat, modelMat);
  gl.uniformMatrix4fv(litLoc.uModel, false, modelMat);
  gl.uniformMatrix3fv(litLoc.uNormalMat, false, tmpNormMat);
  gl.uniform3fv(litLoc.uColor, color);
  gl.uniform3fv(litLoc.uEmissive, opts.emissive || [0, 0, 0]);
  gl.uniform3fv(litLoc.uRimColor, opts.rimColor || [0.35, 0.52, 0.72]);
  gl.uniform1f(litLoc.uRimPower, opts.rimPower ?? 2.6);
  gl.uniform1f(litLoc.uSpecular, opts.spec ?? 0.35);
  gl.uniform1f(litLoc.uAlpha, opts.alpha ?? 1.0);
  gl.uniform1f(litLoc.uSway, opts.sway ?? 0.0);
  gl.uniform1f(litLoc.uFlash, opts.flash ?? 0.0);
  if (opts.tex) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, opts.tex);
    gl.uniform1i(litLoc.uTex, 0);
    gl.uniform1f(litLoc.uUseTex, 1.0);
  } else {
    gl.uniform1f(litLoc.uUseTex, 0.0);
  }
  gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
}

function drawFxMesh(mesh, modelMat, tint, mode = 0, tex = null) {
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vboPos);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vboNorm);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vboUV);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, mesh.vboCol);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ibo);

  gl.uniformMatrix4fv(fxLoc.uModel, false, modelMat);
  gl.uniform4fv(fxLoc.uTint, tint);
  gl.uniform1f(fxLoc.uMode, mode);
  if (tex) {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(fxLoc.uTex, 0);
  }
  gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
}

// Draw Articulated 3D Wuxia Swordsman (for live fighters, ghost afterimages, void phase, AND mirror reflections!)
function drawFighterModel(f, ghostColor = null, ghostAlpha = 1.0, recordBlade = false, mirrorY = false) {
  const p = f.pose;
  const isP = f.isPlayer;
  const flash = ghostColor ? 0 : (f.flashTimer > 0 ? clamp(f.flashTimer / 0.14, 0, 1) * 0.72 : 0);

  // Palette: Player = Celadon/Azure White; AI = Obsidian/Crimson or custom boss palette!
  const pal = f.palette;
  const cMain = pal ? pal.cMain : (isP ? [0.80, 0.88, 0.90] : [0.16, 0.16, 0.21]);
  const cMantle = pal ? pal.cMantle : (isP ? [0.14, 0.44, 0.54] : [0.58, 0.12, 0.16]);
  const cTrim = pal ? pal.cTrim : (isP ? [0.82, 0.68, 0.34] : [0.86, 0.62, 0.24]);
  const cDark = [0.10, 0.12, 0.17];
  const cSkin = [0.88, 0.74, 0.64];
  const cHair = [0.07, 0.08, 0.11];

  // Dynamic Rim Glow (Super Armor Gold / Broken Stance Crimson / Poison Jade / Moonlight)
  let rimColor = pal ? pal.rim : (isP ? [0.42, 0.82, 0.88] : [0.85, 0.38, 0.34]);
  let rimPow = 2.4;
  if (!ghostColor && f.state === ST.DASH && f.invuln > 0) {
    rimColor = [0.76, 0.98, 1.0];
    rimPow = 1.15;
  } else if (!ghostColor && f.superArmorGlow > 0.1) {
    rimColor = [1.0, 0.72, 0.22];
    rimPow = 1.3;
  } else if (!ghostColor && f.stanceBroken) {
    const pulse = 0.55 + 0.45 * Math.sin(game.time * 12);
    rimColor = [1.0, 0.22 * pulse, 0.18 * pulse];
    rimPow = 1.2;
  } else if (!ghostColor && f.poisonLeft > 0) {
    const pulse = 0.65 + 0.35 * Math.sin(game.time * 8);
    rimColor = [0.30 * pulse, 0.96 * pulse, 0.48 * pulse];
    rimPow = 1.45;
  }

  const drawPart = (mesh, sx, sy, sz, color, extra = {}) => {
    const m = pushMat();
    m4Scale(m, sx, sy, sz);
    if (ghostColor) {
      drawFxMesh(mesh, m, [ghostColor[0], ghostColor[1], ghostColor[2], ghostAlpha], 1.0);
    } else {
      drawLit(mesh, m, color, {
        rimColor, rimPower: rimPow, flash,
        spec: extra.spec ?? 0.32,
        emissive: extra.emissive || [0, 0, 0]
      });
    }
    popMat();
  };

  matTop = 0;
  const root = matStack[0];
  m4Identity(root);
  if (mirrorY) m4Scale(root, 1, -1, 1);
  m4Translate(root, f.x, f.y + p.jumpY, f.z);
  m4RotateY(root, f.yaw + p.bodySpin);

  // Pelvis
  const pelvis = pushMat();
  m4Translate(pelvis, 0, p.pelvisY, 0);
  drawPart(MESH.box, 0.36, 0.18, 0.22, cDark);
  // Golden Waist Sash
  pushMat();
  m4Translate(curMat(), 0, 0.08, 0);
  drawPart(MESH.cyl, 0.42, 0.11, 0.28, cTrim, { spec: 0.65 });
  popMat();

  // Flowing Robe Skirt Panels (4 layered flaps!)
  const skirtSway = Math.min(0.45, Math.hypot(f.vx || 0, f.vz || 0) * 0.06);
  const skirtPanels = [
    [0, -0.02, 0.13, 0.36, 0.66, 0.05, -0.15 - skirtSway, 0, cMain],
    [0, -0.02, -0.13, 0.38, 0.70, 0.05, 0.18 + skirtSway, 0, cMantle],
    [0.20, -0.02, 0, 0.05, 0.64, 0.28, 0, 0.18, cMantle],
    [-0.20, -0.02, 0, 0.05, 0.64, 0.28, 0, -0.18, cMantle]
  ];
  for (const [px, py, pz, sx, sy, sz, rx, rz, col] of skirtPanels) {
    pushMat();
    m4Translate(curMat(), px, py, pz);
    m4RotateX(curMat(), rx);
    m4RotateZ(curMat(), rz);
    m4Translate(curMat(), 0, -sy * 0.48, 0);
    drawPart(MESH.box, sx, sy, sz, col);
    popMat();
  }

  // Legs (Left = +X, Right = -X)
  for (const side of [1, -1]) {
    const hipX = side === 1 ? p.lHipX : p.rHipX;
    const kneeX = side === 1 ? p.lKneeX : p.rKneeX;
    pushMat();
    m4Translate(curMat(), side * 0.12, -0.06, 0);
    m4RotateX(curMat(), hipX);
    m4Translate(curMat(), 0, -0.22, 0);
    drawPart(MESH.taperCyl, 0.16, 0.44, 0.16, cDark);
    // Shin
    m4Translate(curMat(), 0, -0.22, 0);
    m4RotateX(curMat(), kneeX);
    m4Translate(curMat(), 0, -0.21, 0);
    drawPart(MESH.taperCyl, 0.13, 0.42, 0.13, cDark);
    // Boot
    m4Translate(curMat(), 0, -0.21, 0.05);
    drawPart(MESH.box, 0.11, 0.10, 0.22, [0.08, 0.09, 0.12]);
    popMat();
  }

  // Torso / Upper Body
  pushMat();
  m4Translate(curMat(), 0, 0.10, 0);
  m4RotateY(curMat(), p.torsoYaw);
  m4RotateX(curMat(), p.torsoPitch);
  m4RotateZ(curMat(), p.torsoRoll);

  // Inner chest + V-collar mantle + shoulder pauldrons
  pushMat();
  m4Translate(curMat(), 0, 0.24, 0);
  drawPart(MESH.box, 0.40, 0.48, 0.24, cMain);
  // Mantle vest overlay
  m4Translate(curMat(), 0, 0.02, -0.01);
  drawPart(MESH.box, 0.44, 0.42, 0.26, cMantle);
  // Shoulder armor/brocade pads
  for (const s of [-1, 1]) {
    pushMat();
    m4Translate(curMat(), s * 0.25, 0.16, 0);
    m4RotateZ(curMat(), -s * 0.28);
    drawPart(MESH.box, 0.16, 0.08, 0.24, cTrim, { spec: 0.7 });
    popMat();
  }
  popMat();

  // --- Back-Mounted Standby Weapon (未手持的备用武器斜挂于角色身后!) ---
  pushMat();
  m4Translate(curMat(), 0, 0.28, isP ? -0.185 : -0.215);
  if (!isP) m4RotateX(curMat(), -0.14); // Clear wide bamboo hat brim cleanly
  else m4RotateX(curMat(), -0.05);
  if (f.weapon === WEAPON.SWORD) {
    // Holding 流云剑 -> Carry 惊魂枪 diagonally on back (spearhead & crimson tassel peeking over right shoulder!)
    m4RotateZ(curMat(), PI + 0.50);
    // Dark-iron spear shaft
    pushMat();
    m4Translate(curMat(), 0, 0.08, 0);
    drawPart(MESH.cyl, 0.048, 1.78, 0.048, [0.22, 0.16, 0.15], { spec: 0.72 });
    popMat();
    // Rear bronze counterweight butt-cap (枪镦)
    pushMat();
    m4Translate(curMat(), 0, 0.99, 0);
    drawPart(MESH.taperCyl, 0.072, 0.18, 0.072, cTrim, { spec: 0.95, emissive: [0.10, 0.07, 0.02] });
    popMat();
    // Mid-shaft golden grip rings & back-strap clasp
    pushMat();
    m4Translate(curMat(), 0, 0.18, 0);
    drawPart(MESH.cyl, 0.066, 0.09, 0.066, cTrim, { spec: 0.95 });
    m4Translate(curMat(), 0, -0.46, 0);
    drawPart(MESH.cyl, 0.066, 0.09, 0.066, cTrim, { spec: 0.95 });
    popMat();
    // Golden collar + vivid Crimson Silk Spear Tassel (烈焰红缨)
    pushMat();
    m4Translate(curMat(), 0, -0.82, 0);
    drawPart(MESH.sphere, 0.098, 0.098, 0.098, cTrim, { spec: 1.0, emissive: [0.20, 0.12, 0.03] });
    m4Translate(curMat(), 0, 0.14, 0);
    drawPart(MESH.taperCyl, 0.155, 0.25, 0.155, [0.96, 0.18, 0.18], {
      emissive: ghostColor ? [0, 0, 0] : [0.40, 0.05, 0.05]
    });
    popMat();
    // Gleaming Leaf Spearhead peeking proudly over right shoulder
    pushMat();
    m4Translate(curMat(), 0, -1.12, 0);
    drawPart(MESH.blade, 0.148, 0.58, 0.038, [0.92, 0.96, 1.0], {
      spec: 1.5,
      emissive: ghostColor ? [0, 0, 0] : [0.10, 0.10, 0.14]
    });
    popMat();
  } else {
    // Holding 惊魂枪 -> Carry sheathed 流云剑 diagonally on back (hilt & tassel peeking over right shoulder!)
    m4RotateZ(curMat(), 0.56);
    // Hilt, Pommel & Fluttering Tassel (剑柄与剑穗)
    pushMat();
    m4Translate(curMat(), 0, 0.58, 0);
    drawPart(MESH.cyl, 0.036, 0.24, 0.036, [0.18, 0.12, 0.10]);
    m4Translate(curMat(), 0, 0.14, 0);
    drawPart(MESH.sphere, 0.068, 0.068, 0.068, cTrim, { spec: 0.9 });
    m4Translate(curMat(), 0, 0.10, 0);
    drawPart(MESH.taperCyl, 0.042, 0.18, 0.042, isP ? [0.32, 0.92, 0.85] : [0.88, 0.22, 0.2], {
      emissive: ghostColor ? [0, 0, 0] : (isP ? [0.08, 0.25, 0.24] : [0.22, 0.04, 0.04])
    });
    popMat();
    // Ornate Jian Crossguard (剑格)
    pushMat();
    m4Translate(curMat(), 0, 0.44, 0);
    drawPart(MESH.box, 0.24, 0.048, 0.07, cTrim, { spec: 0.9, emissive: [0.16, 0.12, 0.04] });
    popMat();
    // Lacquered Wuxia Scabbard (青霜/玄红剑鞘) with golden fittings
    const scabbardCol = isP ? [0.11, 0.26, 0.30] : [0.24, 0.09, 0.11];
    pushMat();
    m4Translate(curMat(), 0, -0.24, 0);
    drawPart(MESH.box, 0.092, 1.32, 0.044, scabbardCol, { spec: 0.65 });
    popMat();
    // Scabbard throat, suspension ring & golden chape (鞘口/璏/鞘尾)
    for (const fy of [0.38, -0.12, -0.88]) {
      pushMat();
      m4Translate(curMat(), 0, fy, 0);
      drawPart(MESH.box, 0.106, fy === -0.88 ? 0.12 : 0.055, 0.056, cTrim, { spec: 0.95 });
      popMat();
    }
  }
  popMat(); // End Back-Mounted Standby Weapon

  // Head & Iconic Wuxia Headgear
  pushMat();
  m4Translate(curMat(), 0, 0.54, 0);
  m4RotateY(curMat(), p.headYaw);
  m4RotateX(curMat(), p.headPitch);
  drawPart(MESH.cyl, 0.11, 0.10, 0.11, cSkin);
  m4Translate(curMat(), 0, 0.13, 0);
  drawPart(MESH.sphere, 0.24, 0.26, 0.24, cSkin);
  // Hair cap
  pushMat();
  m4Translate(curMat(), 0, 0.04, -0.02);
  drawPart(MESH.sphere, 0.255, 0.24, 0.255, cHair);
  popMat();

  if (isP) {
    // Player: Martial Topknot (发髻) + Golden Jade Hairpin Crown
    pushMat();
    m4Translate(curMat(), 0, 0.18, -0.03);
    drawPart(MESH.cyl, 0.09, 0.10, 0.09, cHair);
    m4Translate(curMat(), 0, 0.02, 0);
    drawPart(MESH.cyl, 0.105, 0.045, 0.105, cTrim, { spec: 0.85, emissive: [0.12, 0.1, 0.04] });
    // Horizontal hairpin
    m4RotateZ(curMat(), PI * 0.5);
    drawPart(MESH.cyl, 0.018, 0.24, 0.018, [0.45, 0.95, 0.88], { emissive: [0.1, 0.35, 0.32] });
    popMat();
  } else {
    // AI Master: Wide Conical Wuxia Bamboo Hat (斗笠)!
    pushMat();
    m4Translate(curMat(), 0, 0.14, 0);
    m4RotateX(curMat(), 0.08);
    drawPart(MESH.coneHat, 0.92, 0.26, 0.92, [0.24, 0.20, 0.16], { spec: 0.22 });
    // Crimson-gold hat band
    m4Translate(curMat(), 0, 0.03, 0);
    drawPart(MESH.cyl, 0.28, 0.06, 0.28, cMantle, { emissive: [0.22, 0.03, 0.04] });
    popMat();
  }
  popMat(); // End Head

  // Left Arm (+X)
  pushMat();
  m4Translate(curMat(), 0.26, 0.44, 0);
  m4RotateX(curMat(), p.lShX);
  m4RotateY(curMat(), p.lShY);
  m4RotateZ(curMat(), p.lShZ);
  m4Translate(curMat(), 0, -0.15, 0);
  drawPart(MESH.taperCyl, 0.14, 0.32, 0.14, cMantle);
  m4Translate(curMat(), 0, -0.15, 0);
  m4RotateX(curMat(), p.lElbX);
  m4Translate(curMat(), 0, -0.14, 0);
  drawPart(MESH.taperCyl, 0.13, 0.30, 0.13, cMain);
  m4Translate(curMat(), 0, -0.16, 0);
  drawPart(MESH.sphere, 0.09, 0.09, 0.09, cSkin);
  popMat();

  // Right Arm (-X, Sword Arm!)
  pushMat();
  m4Translate(curMat(), -0.26, 0.44, 0);
  m4RotateX(curMat(), p.rShX);
  m4RotateY(curMat(), p.rShY);
  m4RotateZ(curMat(), p.rShZ);
  m4Translate(curMat(), 0, -0.15, 0);
  drawPart(MESH.taperCyl, 0.14, 0.32, 0.14, cMantle);
  m4Translate(curMat(), 0, -0.15, 0);
  m4RotateX(curMat(), p.rElbX);
  m4Translate(curMat(), 0, -0.14, 0);
  drawPart(MESH.taperCyl, 0.13, 0.30, 0.13, cMain);
  m4Translate(curMat(), 0, -0.16, 0);
  drawPart(MESH.sphere, 0.09, 0.09, 0.09, cSkin);

  // --- Weapon: 流云剑 (Chinese Jian) OR 惊魂枪 (Long Wuxia Spear!) ---
  pushMat();
  m4RotateX(curMat(), p.swordX);
  m4RotateY(curMat(), p.swordY);
  m4RotateZ(curMat(), p.swordZ);

  const bEm = ghostColor ? [0, 0, 0] : [
    f.bladeGlow[0] * f.bladeGlowInt * 0.72,
    f.bladeGlow[1] * f.bladeGlowInt * 0.72,
    f.bladeGlow[2] * f.bladeGlowInt * 0.72
  ];

  if (f.weapon === WEAPON.SPEAR) {
    // 惊魂枪：玄铁金纹长枪杆 + 烈焰红缨 + 寒芒柳叶枪头（全长约 3.1m，过肩视角轮廓极鲜明）
    if (recordBlade) {
      m4TransformPoint(curMat(), 0, -1.28, 0, f.bladeBase);
      m4TransformPoint(curMat(), 0, -2.32, 0, f.bladeTip);
    }

    // Long dark-iron & inlaid-gold spear shaft (from +0.92 rear butt to -1.58 front collar)
    pushMat();
    m4Translate(curMat(), 0, -0.33, 0);
    drawPart(MESH.cyl, 0.056, 2.50, 0.056, [0.22, 0.16, 0.15], { spec: 0.72 });
    popMat();

    // Rear bronze counterweight butt-cap (枪镦)
    pushMat();
    m4Translate(curMat(), 0, 0.94, 0);
    drawPart(MESH.taperCyl, 0.082, 0.22, 0.082, cTrim, { spec: 0.95, emissive: [0.12, 0.08, 0.02] });
    popMat();

    // Mid-shaft gold grip rings
    pushMat();
    m4Translate(curMat(), 0, -0.42, 0);
    drawPart(MESH.cyl, 0.072, 0.10, 0.072, cTrim, { spec: 0.95 });
    m4Translate(curMat(), 0, -0.62, 0);
    drawPart(MESH.cyl, 0.072, 0.10, 0.072, cTrim, { spec: 0.95 });
    popMat();

    // Ornate golden collar + vivid Crimson Silk Spear Tassel (惊魂烈红缨)
    pushMat();
    m4Translate(curMat(), 0, -1.58, 0);
    drawPart(MESH.sphere, 0.115, 0.115, 0.115, cTrim, { spec: 1.0, emissive: [0.22, 0.14, 0.04] });
    m4Translate(curMat(), 0, 0.16, 0);
    drawPart(MESH.taperCyl, 0.18, 0.30, 0.18, [0.98, 0.18, 0.18], {
      emissive: ghostColor ? [0, 0, 0] : [0.46, 0.06, 0.06]
    });
    popMat();

    // Gleaming Leaf-Shaped Spearhead (惊魂寒芒枪刃)
    pushMat();
    m4Translate(curMat(), 0, -1.96, 0);
    drawPart(MESH.blade, 0.17, 0.74, 0.044, [0.94, 0.96, 1.0], {
      spec: 1.6,
      emissive: ghostColor ? [0, 0, 0] : [
        Math.max(0.14, bEm[0]),
        Math.max(0.10, bEm[1]),
        Math.max(0.12, bEm[2])
      ]
    });
    popMat();
  } else {
    const bladeLen = isP ? 1.42 : 1.50;
    // Record world blade coordinates for real-time 3D Sword-Trail Ribbons!
    if (recordBlade) {
      m4TransformPoint(curMat(), 0, -0.08, 0, f.bladeBase);
      m4TransformPoint(curMat(), 0, -(bladeLen + 0.08), 0, f.bladeTip);
    }

    // Hilt, Pommel & Fluttering Tassel (剑穗)
    pushMat();
    m4Translate(curMat(), 0, 0.11, 0);
    drawPart(MESH.cyl, 0.036, 0.24, 0.036, [0.18, 0.12, 0.10]);
    m4Translate(curMat(), 0, 0.14, 0);
    drawPart(MESH.sphere, 0.068, 0.068, 0.068, cTrim, { spec: 0.9 });
    m4Translate(curMat(), 0, 0.10, 0);
    drawPart(MESH.taperCyl, 0.042, 0.18, 0.042, isP ? [0.32, 0.92, 0.85] : [0.88, 0.22, 0.2], {
      emissive: isP ? [0.08, 0.25, 0.24] : [0.22, 0.04, 0.04]
    });
    popMat();

    // Ornate Jian Crossguard
    pushMat();
    m4Translate(curMat(), 0, -0.04, 0);
    drawPart(MESH.box, 0.24, 0.048, 0.07, cTrim, { spec: 0.9, emissive: [0.16, 0.12, 0.04] });
    popMat();

    // Gleaming Qi-Infused Jian Blade
    pushMat();
    m4Translate(curMat(), 0, -(0.06 + bladeLen * 0.5), 0);
    drawPart(MESH.blade, 0.095, bladeLen, 0.028, isP ? [0.90, 0.96, 1.0] : [0.82, 0.77, 0.80], {
      spec: 1.4, emissive: bEm
    });
    popMat();
  }

  popMat(); // End Weapon
  popMat(); // End Right Arm
  popMat(); // End Torso
  popMat(); // End Pelvis
}

// Draw Dynamic 3D Sword-Trail Ribbon (with Catmull/Midpoint smoothing for ultra-silky curved arcs!)
function drawSwordTrailRibbon(trail) {
  const pts = trail.pts;
  if (pts.length < 2) return;

  let vIdx = 0;
  const subSteps = 2; // Smooth curved interpolation between frame samples
  const totalSamples = (pts.length - 1) * subSteps + 1;
  const maxAllowed = Math.floor(MAX_RIBBON_VERTS / 2) - 1;
  const count = Math.min(totalSamples, maxAllowed);

  for (let s = 0; s < count; s++) {
    const f = s / subSteps;
    const i0 = Math.min(Math.floor(f), pts.length - 2);
    const i1 = i0 + 1;
    const frac = f - i0;
    const p0 = pts[i0], p1 = pts[i1];
    const pm = pts[Math.max(0, i0 - 1)];
    const p2 = pts[Math.min(pts.length - 1, i1 + 1)];

    // Catmull-Rom smooth position for blade tip & base
    const cr = (v0, v1, v2, v3, t) => {
      const t2 = t * t, t3 = t2 * t;
      return 0.5 * ((2*v1) + (-v0 + v2)*t + (2*v0 - 5*v1 + 4*v2 - v3)*t2 + (-v0 + 3*v1 - 3*v2 + v3)*t3);
    };
    const bx = cr(pm.bx, p0.bx, p1.bx, p2.bx, frac);
    const by = cr(pm.by, p0.by, p1.by, p2.by, frac);
    const bz = cr(pm.bz, p0.bz, p1.bz, p2.bz, frac);
    const tx = cr(pm.tx, p0.tx, p1.tx, p2.tx, frac);
    const ty = cr(pm.ty, p0.ty, p1.ty, p2.ty, frac);
    const tz = cr(pm.tz, p0.tz, p1.tz, p2.tz, frac);

    const ageRatio = 1.0 - clamp(lerp(p0.age, p1.age, frac) / p0.maxAge, 0, 1);
    const fade = Math.pow(ageRatio, 1.55) * p0.alpha;
    const u = s / Math.max(1, count - 1);
    const c = p0.color;

    // Base vertex
    let o3 = vIdx * 3, o2 = vIdx * 2, o4 = vIdx * 4;
    ribbonPosArr[o3]=bx; ribbonPosArr[o3+1]=by; ribbonPosArr[o3+2]=bz;
    ribbonNormArr[o3]=0; ribbonNormArr[o3+1]=1; ribbonNormArr[o3+2]=0;
    ribbonUVArr[o2]=u; ribbonUVArr[o2+1]=0.05;
    ribbonColArr[o4]=c[0]; ribbonColArr[o4+1]=c[1]; ribbonColArr[o4+2]=c[2]; ribbonColArr[o4+3]=fade * 0.18;
    vIdx++;

    // Tip vertex (bright razor edge!)
    o3 = vIdx * 3; o2 = vIdx * 2; o4 = vIdx * 4;
    ribbonPosArr[o3]=tx; ribbonPosArr[o3+1]=ty; ribbonPosArr[o3+2]=tz;
    ribbonNormArr[o3]=0; ribbonNormArr[o3+1]=1; ribbonNormArr[o3+2]=0;
    ribbonUVArr[o2]=u; ribbonUVArr[o2+1]=1.0;
    ribbonColArr[o4]=c[0]; ribbonColArr[o4+1]=c[1]; ribbonColArr[o4+2]=c[2]; ribbonColArr[o4+3]=fade * 0.95;
    vIdx++;
  }

  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.pos);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonPosArr.subarray(0, vIdx * 3), gl.STREAM_DRAW);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.norm);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonNormArr.subarray(0, vIdx * 3), gl.STREAM_DRAW);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.uv);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonUVArr.subarray(0, vIdx * 2), gl.STREAM_DRAW);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.col);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonColArr.subarray(0, vIdx * 4), gl.STREAM_DRAW);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);

  m4Identity(tmpM4);
  gl.uniformMatrix4fv(fxLoc.uModel, false, tmpM4);
  gl.uniform4f(fxLoc.uTint, 1, 1, 1, 1);
  gl.uniform1f(fxLoc.uMode, 0.0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, vIdx);
}

// Draw Flowing 3D Cloth Scarf Ribbon
function drawClothRibbon(cloth, color) {
  const nodes = cloth.nodes;
  let vIdx = 0;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    const w = 0.065 * (1.0 - (i / nodes.length) * 0.45);
    const alpha = 0.85 * (1.0 - (i / nodes.length) * 0.55);
    for (const s of [-1, 1]) {
      const o3 = vIdx * 3, o2 = vIdx * 2, o4 = vIdx * 4;
      ribbonPosArr[o3] = n.x + s * w;
      ribbonPosArr[o3+1] = n.y;
      ribbonPosArr[o3+2] = n.z + s * w * 0.5;
      ribbonNormArr[o3]=0; ribbonNormArr[o3+1]=1; ribbonNormArr[o3+2]=0;
      ribbonUVArr[o2] = i / (nodes.length - 1);
      ribbonUVArr[o2+1] = s > 0 ? 0.45 : 0.2;
      ribbonColArr[o4]=color[0]; ribbonColArr[o4+1]=color[1]; ribbonColArr[o4+2]=color[2]; ribbonColArr[o4+3]=alpha;
      vIdx++;
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.pos);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonPosArr.subarray(0, vIdx * 3), gl.STREAM_DRAW);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.norm);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonNormArr.subarray(0, vIdx * 3), gl.STREAM_DRAW);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.uv);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonUVArr.subarray(0, vIdx * 2), gl.STREAM_DRAW);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, ribbonVBO.col);
  gl.bufferData(gl.ARRAY_BUFFER, ribbonColArr.subarray(0, vIdx * 4), gl.STREAM_DRAW);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);

  m4Identity(tmpM4);
  gl.uniformMatrix4fv(fxLoc.uModel, false, tmpM4);
  gl.uniform4f(fxLoc.uTint, 1, 1, 1, 1);
  gl.uniform1f(fxLoc.uMode, 0.0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, vIdx);
}

function renderScene3D() {
  const mapId = game.mapId || 'bamboo';
  const mapThemes = {
    bamboo: {
      clear: [0.042, 0.068, 0.125],
      fog: [0.055, 0.092, 0.165],
      fogDen: 0.0175,
      sun: [0.25, 0.65, 0.72],
      mtnCol: [0.06, 0.10, 0.17],
      mtnRim: [0.16, 0.26, 0.42],
      moonTint: [1.0, 0.98, 0.92, 0.98],
      moonPos: [-1.5, 13.5, 42],
      moonSize: 24,
      lightList: lanterns,
      lightColor: [1.0, 0.64, 0.28],
      lightStep: 2
    },
    huashan: {
      clear: [0.072, 0.115, 0.198],
      fog: [0.115, 0.168, 0.268],
      fogDen: 0.0148,
      sun: [0.30, 0.72, 0.66],
      mtnCol: [0.22, 0.32, 0.46],
      mtnRim: [0.68, 0.84, 1.0],
      moonTint: [0.88, 0.96, 1.0, 0.98],
      moonPos: [-1.0, 14.5, 43],
      moonSize: 23,
      lightList: huashanBraziers,
      lightColor: [0.64, 0.86, 1.0],
      lightStep: 2
    },
    lotus: {
      clear: [0.032, 0.072, 0.125],
      fog: [0.048, 0.102, 0.168],
      fogDen: 0.0155,
      sun: [0.22, 0.64, 0.74],
      mtnCol: [0.05, 0.11, 0.17],
      mtnRim: [0.22, 0.44, 0.56],
      moonTint: [0.96, 1.0, 0.96, 0.98],
      moonPos: [-1.2, 12.2, 42],
      moonSize: 25,
      lightList: lotusLanterns,
      lightColor: [1.0, 0.78, 0.42],
      lightStep: 2
    },
    imperial: {
      clear: [0.105, 0.052, 0.082],
      fog: [0.155, 0.082, 0.105],
      fogDen: 0.0142,
      sun: [0.26, 0.62, 0.74],
      mtnCol: [0.14, 0.075, 0.095],
      mtnRim: [0.62, 0.34, 0.22],
      moonTint: [1.0, 0.88, 0.64, 0.96],
      moonPos: [0.0, 14.2, 44],
      moonSize: 25,
      lightList: imperialLanterns,
      lightColor: [1.0, 0.62, 0.24],
      lightStep: 2
    }
  };
  const theme = mapThemes[mapId] || mapThemes.bamboo;

  gl.viewport(0, 0, glCanvas.width, glCanvas.height);
  gl.clearColor(theme.clear[0], theme.clear[1], theme.clear[2], 1.0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);

  // Build 6 Real-Time Point Lights (combat projectiles/flashes/auras + map lanterns)
  lightPosArr.fill(0);
  lightColArr.fill(0);
  let li = 0;

  // Priority 1: Active flying Sword-Qi & Poison Dart lights
  for (const q of swordQis) {
    if (li >= 6) break;
    lightPosArr[li*4]=q.x; lightPosArr[li*4+1]=q.y; lightPosArr[li*4+2]=q.z; lightPosArr[li*4+3]=5.5 + (q.chargeRatio || 0) * 4.2;
    lightColArr[li*3]=q.color[0]; lightColArr[li*3+1]=q.color[1]; lightColArr[li*3+2]=q.color[2];
    li++;
  }
  for (const d of poisonDarts) {
    if (li >= 6) break;
    lightPosArr[li*4]=d.x; lightPosArr[li*4+1]=d.y; lightPosArr[li*4+2]=d.z; lightPosArr[li*4+3]=4.2;
    lightColArr[li*3]=0.28; lightColArr[li*3+1]=1.0; lightColArr[li*3+2]=0.48;
    li++;
  }
  // Priority 2: Transient combat flash lights
  for (const dl of dynLights) {
    if (li >= 6) break;
    const fade = 1.0 - dl.t / dl.dur;
    lightPosArr[li*4]=dl.x; lightPosArr[li*4+1]=dl.y; lightPosArr[li*4+2]=dl.z; lightPosArr[li*4+3]=dl.intensity * fade;
    lightColArr[li*3]=dl.color[0]; lightColArr[li*3+1]=dl.color[1]; lightColArr[li*3+2]=dl.color[2];
    li++;
  }
  // Priority 3: Charging / Void / Broken Aura lights
  const allFighters = getAllFighters();
  for (const f of allFighters) {
    if (li >= 6) break;
    if (f.isVoidPhased()) {
      lightPosArr[li*4]=f.x; lightPosArr[li*4+1]=1.25; lightPosArr[li*4+2]=f.z; lightPosArr[li*4+3]=4.4;
      lightColArr[li*3]=0.68; lightColArr[li*3+1]=0.42; lightColArr[li*3+2]=1.0;
      li++;
    } else if (f.state === ST.HEAVY_CHARGE || f.state === ST.HEAVY_SLASH) {
      lightPosArr[li*4]=f.x; lightPosArr[li*4+1]=1.35; lightPosArr[li*4+2]=f.z; lightPosArr[li*4+3]=4.2;
      lightColArr[li*3]=1.0; lightColArr[li*3+1]=0.68; lightColArr[li*3+2]=0.22;
      li++;
    } else if (f.stanceBroken) {
      lightPosArr[li*4]=f.x; lightPosArr[li*4+1]=1.2; lightPosArr[li*4+2]=f.z;
      lightPosArr[li*4+3]=3.2 + Math.sin(game.time * 10) * 1.1;
      lightColArr[li*3]=1.0; lightColArr[li*3+1]=0.22; lightColArr[li*3+2]=0.18;
      li++;
    }
  }
  // Fill remaining slots with map lanterns / braziers
  const mLights = theme.lightList;
  for (let k = 0; k < mLights.length && li < 6; k += theme.lightStep) {
    const lt = mLights[k];
    const flick = 2.6 + Math.sin(game.time * 5.2 + lt.phase) * 0.35;
    lightPosArr[li*4]=lt.x; lightPosArr[li*4+1]=lt.y; lightPosArr[li*4+2]=lt.z; lightPosArr[li*4+3]=flick;
    lightColArr[li*3]=theme.lightColor[0]; lightColArr[li*3+1]=theme.lightColor[1]; lightColArr[li*3+2]=theme.lightColor[2];
    li++;
  }

  // Helper to configure litProg uniforms
  const setupLitUniforms = (sunYSign = 1.0) => {
    gl.useProgram(litProg);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.enableVertexAttribArray(2);
    gl.disableVertexAttribArray(3);
    gl.uniformMatrix4fv(litLoc.uViewProj, false, game.viewProjMat);
    gl.uniform1f(litLoc.uTime, game.time);
    gl.uniform3fv(litLoc.uCamPos, game.camPos);
    gl.uniform3f(litLoc.uSunDir, theme.sun[0], theme.sun[1] * sunYSign, theme.sun[2]);
    gl.uniform3fv(litLoc.uFogColor, theme.fog);
    gl.uniform1f(litLoc.uFogDensity, theme.fogDen);
    gl.uniform4fv(litLoc.uPointLights, lightPosArr);
    gl.uniform3fv(litLoc.uPointColors, lightColArr);
  };

  // Helper: Lakeside Pavilion Archway (镜湖荷池水上月亭牌坊, supports mirrorY!)
  const drawLotusGate = (mirrorY = false) => {
    const gz = 14.9;
    const tealWood = [0.14, 0.34, 0.42];
    const roofJade = [0.11, 0.24, 0.32];
    const silverTrim = [0.76, 0.88, 0.94];
    const my = mirrorY ? -1 : 1;
    for (const sx of [-4.2, 4.2]) {
      m4Identity(tmpM4); m4Translate(tmpM4, sx, 3.2 * my, gz); m4Scale(tmpM4, 0.44, 6.4 * my, 0.44);
      drawLit(MESH.cyl, tmpM4, tealWood, { spec: 0.45 });
    }
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 5.8 * my, gz); m4Scale(tmpM4, 10.2, 0.42 * my, 0.5);
    drawLit(MESH.box, tmpM4, tealWood, { spec: 0.4 });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.6 * my, gz); m4Scale(tmpM4, 11.6, 0.38 * my, 1.35);
    drawLit(MESH.box, tmpM4, roofJade, { spec: 0.35 });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.12 * my, gz - 0.3); m4Scale(tmpM4, 2.7, 0.82 * my, 0.1);
    drawLit(MESH.box, tmpM4, silverTrim, { spec: 0.7, emissive: [0.06, 0.14, 0.18] });
  };

  // ==================== PASS 0 (LOTUS ONLY): 3D PLANAR MIRROR REFLECTION UNDER WATER ====================
  if (mapId === 'lotus') {
    setupLitUniforms(-1.0);

    // Deep dark-jade underwater lakebed beneath reflections
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, -5.2, 0);
    m4Scale(tmpM4, 2.2, 1.0, 2.2);
    drawLit(MESH.waterDisc, tmpM4, [0.025, 0.068, 0.098], { spec: 0.0 });

    // Reflected Lakeside Archway
    drawLotusGate(true);

    // Reflected Floating River Lanterns
    for (const lt of lotusLanterns) {
      const bob = Math.sin(game.time * 2.2 + lt.phase) * 0.04;
      const flick = 0.85 + 0.15 * Math.sin(game.time * 7 + lt.phase);
      m4Identity(tmpM4);
      m4Translate(tmpM4, lt.x, -(lt.y + bob + 0.12), lt.z);
      m4Scale(tmpM4, 0.42, 0.42, 0.42);
      drawLit(MESH.sphere, tmpM4, [1.0, 0.82, 0.44], {
        emissive: [0.95 * flick, 0.68 * flick, 0.28 * flick], spec: 0.1
      });
    }

    // Reflected Live Articulated Fighters & Weapons!
    for (const f of allFighters) {
      if (!f.isVoidPhased()) {
        drawFighterModel(f, null, 1.0, false, true);
      }
    }

    // Reflected Moon & Void-Phased Fighter Reflections in fxProg (below water plane!)
    gl.useProgram(fxProg);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.enableVertexAttribArray(2);
    gl.enableVertexAttribArray(3);
    gl.uniformMatrix4fv(fxLoc.uViewProj, false, game.viewProjMat);
    gl.uniform1f(fxLoc.uTime, game.time);
    gl.uniform3fv(fxLoc.uCamPos, game.camPos);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // Reflected Giant Full Moon on the Mirror Lake!
    m4Identity(tmpM4);
    m4Translate(tmpM4, theme.moonPos[0], -theme.moonPos[1] * 0.88, theme.moonPos[2]);
    const rMoonYaw = Math.atan2(game.camPos[0] - theme.moonPos[0], game.camPos[2] - theme.moonPos[2]);
    m4RotateY(tmpM4, rMoonYaw);
    m4Scale(tmpM4, theme.moonSize * 0.95, theme.moonSize * 0.95, 1);
    drawFxMesh(MESH.quad, tmpM4, [0.78, 0.96, 1.0, 0.52], 3.0, moonTex);

    // Reflected Void-Phased Fighters
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    for (const f of allFighters) {
      if (f.isVoidPhased()) {
        drawFighterModel(f, [0.68, 0.44, 1.0], 0.44, false, true);
      }
    }

    // Translucent Glossy Mirror Water Surface blended over the 3D reflections!
    setupLitUniforms(1.0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, 0.0, 0);
    drawLit(MESH.waterDisc, tmpM4, [0.94, 0.98, 1.0], {
      tex: lotusWaterTex, spec: 1.35, alpha: 0.78, rimColor: [0.38, 0.82, 0.88], rimPower: 2.0
    });
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  // ==================== PASS 1: OPAQUE LIT 3D WORLD & FIGHTERS ====================
  setupLitUniforms(1.0);

  // 1. Distant Mountain Silhouettes
  m4Identity(tmpM4);
  drawLit(MESH.mountains, tmpM4, theme.mtnCol, { spec: 0.0, rimColor: theme.mtnRim, rimPower: 3.2 });

  // 2. Map-Specific Arena Platform & Architecture
  if (mapId === 'huashan') {
    // 华山之巅：雪景方形擂台 (24.8m x 24.8m，可战范围 ±11.4m)
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, -0.55, 0);
    m4Scale(tmpM4, 24.8, 1.1, 24.8);
    drawLit(MESH.box, tmpM4, [0.94, 0.97, 1.0], {
      tex: huashanFloorTex, spec: 0.65, rimColor: [0.55, 0.78, 1.0], rimPower: 2.8
    });
    // Steep alpine cliff base slab beneath summit
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, -2.6, 0);
    m4Scale(tmpM4, 27.6, 3.0, 27.6);
    drawLit(MESH.box, tmpM4, [0.24, 0.30, 0.40], { spec: 0.2 });

    // Frosted snow-dusted perimeter stone curbs along all 4 square sides
    const curbColor = [0.74, 0.82, 0.92];
    for (const s of [-1, 1]) {
      m4Identity(tmpM4); m4Translate(tmpM4, 0, 0.14, s * 12.22); m4Scale(tmpM4, 24.6, 0.28, 0.44);
      drawLit(MESH.box, tmpM4, curbColor, { spec: 0.45 });
      m4Identity(tmpM4); m4Translate(tmpM4, s * 12.22, 0.14, 0); m4Scale(tmpM4, 0.44, 0.28, 24.6);
      drawLit(MESH.box, tmpM4, curbColor, { spec: 0.45 });
    }

    // 6 Stone Pedestal Alpine Braziers (冰火铁盆)
    for (const b of huashanBraziers) {
      const flick = 0.82 + 0.18 * Math.sin(game.time * 9 + b.phase);
      m4Identity(tmpM4); m4Translate(tmpM4, b.x, b.y * 0.46, b.z); m4Scale(tmpM4, 0.72, b.y * 0.92, 0.72);
      drawLit(MESH.taperCyl, tmpM4, [0.34, 0.40, 0.50], { spec: 0.3 });
      m4Identity(tmpM4); m4Translate(tmpM4, b.x, b.y - 0.08, b.z); m4Scale(tmpM4, 0.92, 0.30, 0.92);
      drawLit(MESH.taperCyl, tmpM4, [0.16, 0.19, 0.25], { spec: 0.65 });
      m4Identity(tmpM4); m4Translate(tmpM4, b.x, b.y + 0.18, b.z); m4Scale(tmpM4, 0.56, 0.52, 0.56);
      drawLit(MESH.sphere, tmpM4, [0.75, 0.92, 1.0], {
        emissive: [0.58 * flick, 0.84 * flick, 1.0 * flick], spec: 0.2
      });
    }

    // Carved Snow-Stone Summit Gate (华山论剑石门) at +Z
    const gz = 13.8;
    for (const sx of [-4.6, 4.6]) {
      m4Identity(tmpM4); m4Translate(tmpM4, sx, 3.5, gz); m4Scale(tmpM4, 0.68, 7.0, 0.68);
      drawLit(MESH.box, tmpM4, [0.52, 0.60, 0.72], { spec: 0.35 });
    }
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.2, gz); m4Scale(tmpM4, 11.4, 0.65, 0.85);
    drawLit(MESH.box, tmpM4, [0.58, 0.66, 0.78], { spec: 0.35 });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.72, gz); m4Scale(tmpM4, 12.0, 0.34, 1.15);
    drawLit(MESH.box, tmpM4, [0.88, 0.94, 1.0], { spec: 0.45 }); // Snow cap on gate!
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.22, gz - 0.46); m4Scale(tmpM4, 3.0, 0.88, 0.12);
    drawLit(MESH.box, tmpM4, [0.16, 0.22, 0.32], { emissive: [0.14, 0.26, 0.38] });

    // Snow-Laden Cliff Pine Trees (华山雪松)
    for (const pt of huashanPines) {
      m4Identity(tmpM4);
      m4Translate(tmpM4, pt.x, pt.h * 0.42 - 1.6, pt.z);
      m4RotateZ(tmpM4, pt.lean);
      m4Scale(tmpM4, 0.38, pt.h * 0.9, 0.38);
      drawLit(MESH.taperCyl, tmpM4, [0.22, 0.18, 0.16], { spec: 0.15 });
      for (let tier = 0; tier < 3; tier++) {
        const ty = pt.h * (0.48 + tier * 0.22) - 1.4;
        const tr = pt.r * (1.15 - tier * 0.26);
        m4Identity(tmpM4);
        m4Translate(tmpM4, pt.x, ty, pt.z);
        m4Scale(tmpM4, tr * 2.1, 1.45, tr * 2.1);
        drawLit(MESH.coneHat, tmpM4, [0.14, 0.30, 0.28], { sway: 0.18, spec: 0.2 });
        // Snow mantle crowning each pine tier
        m4Identity(tmpM4);
        m4Translate(tmpM4, pt.x, ty + 0.18, pt.z);
        m4Scale(tmpM4, tr * 1.92, 0.72, tr * 1.92);
        drawLit(MESH.coneHat, tmpM4, [0.88, 0.94, 1.0], { sway: 0.18, spec: 0.45 });
      }
    }
  } else if (mapId === 'lotus') {
    // 镜湖荷池：低矮暗玉石池沿（贴水不遮挡荷叶）+ 漂浮翠绿荷叶 & 粉白荷花 + 浮动河灯 + 水上牌坊
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, 0.02, 0);
    m4Scale(tmpM4, 14.8, 0.48, 14.8);
    drawLit(MESH.thickTorus, tmpM4, [0.16, 0.25, 0.34], { spec: 0.4 });

    // Lakeside Pavilion Gate
    drawLotusGate(false);

    // Floating Emerald Lotus Pads & Blossoms (浮水荷叶荷花)
    for (const lp of lotusPads) {
      const bob = Math.sin(game.time * 1.6 + lp.rot) * 0.025;
      m4Identity(tmpM4);
      m4Translate(tmpM4, lp.x, 0.045 + bob, lp.z);
      m4RotateY(tmpM4, lp.rot);
      m4Scale(tmpM4, lp.r * 2.1, 1.0, lp.r * 2.1);
      drawLit(MESH.lotusLeaf, tmpM4, [0.12, 0.46, 0.30], { spec: 0.42, rimColor: [0.32, 0.80, 0.65] });

      if (lp.hasFlower) {
        const petalCol = lp.pink ? [0.98, 0.62, 0.74] : [0.98, 0.94, 0.96];
        const petalEm = lp.pink ? [0.22, 0.08, 0.12] : [0.14, 0.14, 0.16];
        for (let k = 0; k < 5; k++) {
          const pa = lp.rot + (k / 5) * TAU;
          m4Identity(tmpM4);
          m4Translate(tmpM4, lp.x + Math.cos(pa) * 0.16, 0.18 + bob, lp.z + Math.sin(pa) * 0.16);
          m4RotateY(tmpM4, -pa);
          m4RotateZ(tmpM4, 0.45);
          m4Scale(tmpM4, 0.18, 0.34, 0.24);
          drawLit(MESH.sphere, tmpM4, petalCol, { emissive: petalEm, spec: 0.35 });
        }
        // Golden stamen heart
        m4Identity(tmpM4);
        m4Translate(tmpM4, lp.x, 0.22 + bob, lp.z);
        m4Scale(tmpM4, 0.18, 0.18, 0.18);
        drawLit(MESH.sphere, tmpM4, [1.0, 0.84, 0.26], { emissive: [0.35, 0.25, 0.04] });
      }
    }

    // Floating Glowing Lotus River Lanterns (漂浮荷花灯)
    for (const lt of lotusLanterns) {
      const bob = Math.sin(game.time * 2.2 + lt.phase) * 0.04;
      const flick = 0.85 + 0.15 * Math.sin(game.time * 7 + lt.phase);
      m4Identity(tmpM4); m4Translate(tmpM4, lt.x, 0.06 + bob, lt.z); m4Scale(tmpM4, 0.86, 0.10, 0.86);
      drawLit(MESH.cyl, tmpM4, [0.92, 0.56, 0.68], { emissive: [0.20, 0.08, 0.10] });
      m4Identity(tmpM4); m4Translate(tmpM4, lt.x, lt.y + bob, lt.z); m4Scale(tmpM4, 0.44, 0.46, 0.44);
      drawLit(MESH.sphere, tmpM4, [1.0, 0.86, 0.48], {
        emissive: [1.0 * flick, 0.72 * flick, 0.28 * flick], spec: 0.15
      });
    }
  } else if (mapId === 'imperial') {
    // 皇家擂台：方形白玉朱红金龙御前擂台 (24.8m x 24.8m，可战范围 ±11.4m)
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, -0.55, 0);
    m4Scale(tmpM4, 24.8, 1.1, 24.8);
    drawLit(MESH.box, tmpM4, [0.96, 0.94, 0.90], {
      tex: imperialFloorTex, spec: 0.62, rimColor: [0.88, 0.68, 0.34], rimPower: 2.8
    });
    // Stepped Imperial White Marble Terrace Plinth (汉白玉须弥座)
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, -1.55, 0);
    m4Scale(tmpM4, 27.4, 1.0, 27.4);
    drawLit(MESH.box, tmpM4, [0.72, 0.66, 0.58], { spec: 0.3 });

    const vermilion = [0.62, 0.11, 0.12];
    const impGold = [0.92, 0.72, 0.24];
    const marble = [0.80, 0.74, 0.66];

    // Perimeter Vermilion Railings & Carved Finial Posts along all 4 square sides
    for (const s of [-1, 1]) {
      // Top & bottom rail bars along X and Z
      for (const h of [0.42, 0.86]) {
        m4Identity(tmpM4); m4Translate(tmpM4, 0, h, s * 12.18); m4Scale(tmpM4, 24.3, 0.12, 0.16);
        drawLit(MESH.box, tmpM4, vermilion, { spec: 0.45 });
        m4Identity(tmpM4); m4Translate(tmpM4, s * 12.18, h, 0); m4Scale(tmpM4, 0.16, 0.12, 24.3);
        drawLit(MESH.box, tmpM4, vermilion, { spec: 0.45 });
      }
      // Mid balusters with golden orb caps
      for (let k = -8; k <= 8; k += 4) {
        m4Identity(tmpM4); m4Translate(tmpM4, k, 0.52, s * 12.18); m4Scale(tmpM4, 0.24, 1.04, 0.24);
        drawLit(MESH.box, tmpM4, marble, { spec: 0.35 });
        m4Identity(tmpM4); m4Translate(tmpM4, k, 1.12, s * 12.18); m4Scale(tmpM4, 0.28, 0.28, 0.28);
        drawLit(MESH.sphere, tmpM4, impGold, { spec: 0.9, emissive: [0.16, 0.10, 0.02] });

        m4Identity(tmpM4); m4Translate(tmpM4, s * 12.18, 0.52, k); m4Scale(tmpM4, 0.24, 1.04, 0.24);
        drawLit(MESH.box, tmpM4, marble, { spec: 0.35 });
        m4Identity(tmpM4); m4Translate(tmpM4, s * 12.18, 1.12, k); m4Scale(tmpM4, 0.28, 0.28, 0.28);
        drawLit(MESH.sphere, tmpM4, impGold, { spec: 0.9, emissive: [0.16, 0.10, 0.02] });
      }
    }

    // 4 Towering Corner Crimson Dragon Columns & Hanging Imperial Silk Lanterns
    for (let i = 0; i < 4; i++) {
      const lt = imperialLanterns[i];
      m4Identity(tmpM4); m4Translate(tmpM4, lt.x, 2.7, lt.z); m4Scale(tmpM4, 0.62, 5.4, 0.62);
      drawLit(MESH.cyl, tmpM4, vermilion, { spec: 0.5 });
      m4Identity(tmpM4); m4Translate(tmpM4, lt.x, 0.36, lt.z); m4Scale(tmpM4, 1.08, 0.72, 1.08);
      drawLit(MESH.box, tmpM4, marble, { spec: 0.35 });
      // Golden dragon rings & imperial capital
      m4Identity(tmpM4); m4Translate(tmpM4, lt.x, 5.45, lt.z); m4Scale(tmpM4, 0.98, 0.42, 0.98);
      drawLit(MESH.box, tmpM4, impGold, { spec: 0.95, emissive: [0.22, 0.14, 0.02] });
      m4Identity(tmpM4); m4Translate(tmpM4, lt.x, 6.0, lt.z); m4Scale(tmpM4, 0.62, 0.72, 0.62);
      drawLit(MESH.coneHat, tmpM4, impGold, { spec: 0.95, emissive: [0.26, 0.18, 0.03] });
      // Glowing Palace Lantern suspended inward from corner pillar
      const ix = lt.x * 0.91, iz = lt.z * 0.91;
      const flick = 0.86 + 0.14 * Math.sin(game.time * 7.5 + lt.phase);
      m4Identity(tmpM4); m4Translate(tmpM4, ix, lt.y, iz); m4Scale(tmpM4, 0.68, 0.92, 0.68);
      drawLit(MESH.sphere, tmpM4, [1.0, 0.38, 0.18], {
        emissive: [1.0 * flick, 0.48 * flick, 0.14 * flick], spec: 0.15
      });
    }

    // 4 Flanking Imperial War Drums (御前仪仗战鼓)
    for (const dr of imperialDrums) {
      m4Identity(tmpM4); m4Translate(tmpM4, dr.x, 0.75, dr.z); m4Scale(tmpM4, 0.45, 1.5, 1.2);
      drawLit(MESH.box, tmpM4, vermilion, { spec: 0.35 });
      m4Identity(tmpM4); m4Translate(tmpM4, dr.x, 1.65, dr.z); m4RotateY(tmpM4, dr.yaw); m4RotateX(tmpM4, PI * 0.5); m4Scale(tmpM4, 1.55, 1.15, 1.55);
      drawLit(MESH.cyl, tmpM4, vermilion, { spec: 0.4 });
      m4Identity(tmpM4); m4Translate(tmpM4, dr.x, 1.65, dr.z); m4RotateY(tmpM4, dr.yaw); m4RotateX(tmpM4, PI * 0.5); m4Scale(tmpM4, 1.38, 1.22, 1.38);
      drawLit(MESH.cyl, tmpM4, [0.92, 0.84, 0.66], { spec: 0.25 });
    }

    // Grand Golden-Tiled Imperial Palace Pavilion Gate (皇家观武金檐殿门) at +Z
    const gz = 14.8;
    for (const sx of [-5.8, -2.6, 2.6, 5.8]) {
      m4Identity(tmpM4); m4Translate(tmpM4, sx, 3.8, gz); m4Scale(tmpM4, 0.58, 7.6, 0.58);
      drawLit(MESH.cyl, tmpM4, vermilion, { spec: 0.5 });
      m4Identity(tmpM4); m4Translate(tmpM4, sx, 0.35, gz); m4Scale(tmpM4, 0.96, 0.7, 0.96);
      drawLit(MESH.box, tmpM4, marble, { spec: 0.3 });
    }
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.6, gz); m4Scale(tmpM4, 14.2, 0.62, 0.72);
    drawLit(MESH.box, tmpM4, vermilion, { spec: 0.4 });
    // Glazed Golden Palace Roof Tiers (琉璃金瓦飞檐)
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 7.55, gz); m4Scale(tmpM4, 15.6, 0.55, 1.9);
    drawLit(MESH.box, tmpM4, impGold, { spec: 0.85, emissive: [0.18, 0.12, 0.02] });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 8.25, gz); m4Scale(tmpM4, 11.4, 0.45, 1.3);
    drawLit(MESH.box, tmpM4, impGold, { spec: 0.9, emissive: [0.22, 0.15, 0.03] });
    // Imperial Plaque
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.75, gz - 0.42); m4Scale(tmpM4, 3.4, 1.05, 0.14);
    drawLit(MESH.box, tmpM4, [0.12, 0.05, 0.06], { emissive: [0.22, 0.12, 0.03] });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.75, gz - 0.45); m4Scale(tmpM4, 3.55, 1.16, 0.08);
    drawLit(MESH.box, tmpM4, impGold, { spec: 0.95 });
  } else {
    // 幽影竹林：原版月下青石太极圆台 + 石灯笼 + 朱漆牌坊 + 摇曳翠竹林
    m4Identity(tmpM4);
    m4Translate(tmpM4, 0, -0.5, 0);
    m4Scale(tmpM4, 1, 1.0, 1);
    drawLit(MESH.arenaDisc, tmpM4, [0.92, 0.94, 0.98], {
      tex: arenaFloorTex, spec: 0.55, rimColor: [0.22, 0.34, 0.48], rimPower: 3.2
    });

    for (const lt of lanterns) {
      m4Identity(tmpM4);
      m4Translate(tmpM4, lt.x, 0.95, lt.z);
      m4Scale(tmpM4, 0.46, 1.9, 0.46);
      drawLit(MESH.taperCyl, tmpM4, [0.24, 0.28, 0.34], { spec: 0.2 });

      const flick = 0.85 + 0.15 * Math.sin(game.time * 8 + lt.phase);
      m4Identity(tmpM4);
      m4Translate(tmpM4, lt.x, lt.y - 0.12, lt.z);
      m4Scale(tmpM4, 0.44, 0.46, 0.44);
      drawLit(MESH.box, tmpM4, [1.0, 0.72, 0.32], {
        emissive: [1.0 * flick, 0.62 * flick, 0.18 * flick], spec: 0.1
      });

      m4Identity(tmpM4);
      m4Translate(tmpM4, lt.x, lt.y + 0.26, lt.z);
      m4Scale(tmpM4, 1.05, 0.38, 1.05);
      drawLit(MESH.coneHat, tmpM4, [0.18, 0.22, 0.28], { spec: 0.25 });
    }

    // Crimson Archway
    const gz = 14.3;
    const redLacquer = [0.46, 0.11, 0.13];
    const roofDark = [0.11, 0.15, 0.22];
    const goldTrim = [0.76, 0.58, 0.26];
    for (const sx of [-4.4, 4.4]) {
      m4Identity(tmpM4); m4Translate(tmpM4, sx, 3.6, gz); m4Scale(tmpM4, 0.52, 7.2, 0.52);
      drawLit(MESH.cyl, tmpM4, redLacquer, { spec: 0.4 });
      m4Identity(tmpM4); m4Translate(tmpM4, sx, 0.35, gz); m4Scale(tmpM4, 0.9, 0.7, 0.9);
      drawLit(MESH.box, tmpM4, [0.24, 0.28, 0.34], { spec: 0.2 });
    }
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.2, gz); m4Scale(tmpM4, 10.6, 0.48, 0.55);
    drawLit(MESH.box, tmpM4, redLacquer, { spec: 0.35 });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 7.15, gz); m4Scale(tmpM4, 11.8, 0.42, 1.25);
    drawLit(MESH.box, tmpM4, roofDark, { spec: 0.3 });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.55, gz - 0.32); m4Scale(tmpM4, 2.8, 0.9, 0.12);
    drawLit(MESH.box, tmpM4, [0.09, 0.11, 0.16], { emissive: [0.12, 0.09, 0.03] });
    m4Identity(tmpM4); m4Translate(tmpM4, 0, 6.55, gz - 0.34); m4Scale(tmpM4, 2.95, 1.0, 0.08);
    drawLit(MESH.box, tmpM4, goldTrim, { spec: 0.8 });

    // Swaying Bamboo Forest
    for (const b of bambooStalks) {
      m4Identity(tmpM4);
      m4Translate(tmpM4, b.x, b.h * 0.5 - 1.2, b.z);
      m4RotateX(tmpM4, b.leanX);
      m4RotateZ(tmpM4, b.leanZ);
      m4Scale(tmpM4, b.r * 2, b.h, b.r * 2);
      drawLit(MESH.cyl, tmpM4, [0.16, 0.38, 0.30], { sway: 0.45, spec: 0.4, rimColor: [0.32, 0.65, 0.58] });

      for (const lf of b.leaves) {
        m4Identity(tmpM4);
        m4Translate(tmpM4, b.x, lf.y - 1.2, b.z);
        m4RotateY(tmpM4, lf.ang);
        m4RotateZ(tmpM4, 0.55);
        m4Scale(tmpM4, lf.scale * 1.1, 0.08, lf.scale * 0.38);
        drawLit(MESH.box, tmpM4, [0.18, 0.44, 0.35], { sway: 0.52, spec: 0.25 });
      }
    }
  }

  // 6. Render Non-Void Articulated Wuxia Fighters (Void-Phased fighters render ethereally in Pass 2!)
  for (const f of allFighters) {
    if (!f.isVoidPhased()) {
      drawFighterModel(f, null, 1.0, true, false);
    }
  }

  // Push sword trail samples when swinging or charging/dashing
  for (const f of allFighters) {
    const activeTrailStates = [
      ST.FEINT, ST.FEINT_WRAP, ST.FEINT_C1, ST.FEINT_C2, ST.FEINT_C3,
      ST.SPEAR_VAULT_STAB, ST.SPEAR_PIERCE, ST.WEAPON_SWITCH, ST.SKILL_CAST,
      ST.HEAVY_SLASH, ST.QI_CAST, ST.COUNTER, ST.THRUST, ST.EXEC_ATK
    ];
    if (activeTrailStates.includes(f.state)) {
      f.trail.push(
        f.bladeBase[0], f.bladeBase[1], f.bladeBase[2],
        f.bladeTip[0], f.bladeTip[1], f.bladeTip[2],
        f.bladeGlow, 0.96
      );
    } else if (f.state === ST.PARRY || f.state === ST.HEAVY_CHARGE) {
      f.trail.push(
        f.bladeBase[0], f.bladeBase[1], f.bladeBase[2],
        f.bladeTip[0], f.bladeTip[1], f.bladeTip[2],
        f.bladeGlow, 0.38
      );
    }
  }

  // ==================== PASS 2: ADDITIVE 3D FX, MOON, RIBBONS, WATER RIPPLES, VOID PHASE, SWORD-QI ====================
  gl.useProgram(fxProg);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.enableVertexAttribArray(2);
  gl.enableVertexAttribArray(3);

  gl.uniformMatrix4fv(fxLoc.uViewProj, false, game.viewProjMat);
  gl.uniform1f(fxLoc.uTime, game.time);
  gl.uniform3fv(fxLoc.uCamPos, game.camPos);

  gl.enable(gl.BLEND);
  gl.depthMask(false);

  // 2A. Alpha-blended Moon, Shadows, Water Ripples, Cloth Ribbons & Void Phase Core
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  // Giant Luminous Full Moon framed behind background archway
  m4Identity(tmpM4);
  m4Translate(tmpM4, theme.moonPos[0], theme.moonPos[1], theme.moonPos[2]);
  const moonYaw = Math.atan2(game.camPos[0] - theme.moonPos[0], game.camPos[2] - theme.moonPos[2]);
  m4RotateY(tmpM4, moonYaw);
  m4Scale(tmpM4, theme.moonSize, theme.moonSize, 1);
  drawFxMesh(MESH.quad, tmpM4, theme.moonTint, 3.0, moonTex);

  // Soft Feathered Ground Contact Shadows (lighter on mirror pond so reflections stay crisp!)
  const shadowStrength = mapId === 'lotus' ? 0.24 : 0.85;
  for (const f of allFighters) {
    if (f.isVoidPhased()) continue;
    const jScale = Math.max(0.55, 1.0 - (f.pose.jumpY || 0) * 0.35);
    m4Identity(tmpM4);
    m4Translate(tmpM4, f.x, 0.02, f.z);
    m4RotateX(tmpM4, -PI * 0.5);
    m4Scale(tmpM4, 1.75 * jScale, 1.75 * jScale, 1);
    drawFxMesh(MESH.quad, tmpM4, [1, 1, 1, shadowStrength * jScale], 3.0, shadowBlobTex);
  }

  // 镜湖荷池：水面踩纹 (Expanding Concentric Water Footstep Ripples!)
  if (mapId === 'lotus' && waterRipples.length > 0) {
    for (const wr of waterRipples) {
      const u = clamp(wr.t / wr.dur, 0, 1);
      const rad = lerp(wr.startR, wr.endR, easeOutCubic(u));
      const a = Math.pow(1.0 - u, 1.35) * wr.alpha;
      m4Identity(tmpM4);
      m4Translate(tmpM4, wr.x, 0.032, wr.z);
      m4RotateX(tmpM4, -PI * 0.5);
      m4Scale(tmpM4, rad * 2.1, rad * 2.1, 1);
      drawFxMesh(MESH.quad, tmpM4, [0.76, 0.96, 1.0, a], 3.0, waterRippleTex);
    }
  }

  // Flowing 3D Cloth Streamers (飘带)
  for (const f of allFighters) {
    const colA = f.isVoidPhased() ? [0.68, 0.44, 1.0] : (f.palette ? f.palette.clothA : (f.isPlayer ? [0.76, 0.94, 0.92] : [0.85, 0.22, 0.24]));
    const colB = f.isVoidPhased() ? [0.46, 0.26, 0.90] : (f.palette ? f.palette.clothB : (f.isPlayer ? [0.42, 0.80, 0.84] : [0.65, 0.15, 0.18]));
    drawClothRibbon(f.clothA, colA);
    drawClothRibbon(f.clothB, colB);
  }

  // 归墟影：半透明深紫灵体核心 (清晰可读，即使在雪地上也不发白过曝!)
  for (const f of allFighters) {
    if (f.isVoidPhased()) {
      const coreA = 0.56 + 0.10 * Math.sin(game.time * 12);
      drawFighterModel(f, [0.42, 0.20, 0.84], coreA, true, false);
    }
  }

  // 2B. Additive Glowing VFX!
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

  // 镜湖荷池：水面涟漪高光波脊
  if (mapId === 'lotus' && waterRipples.length > 0) {
    for (const wr of waterRipples) {
      const u = clamp(wr.t / wr.dur, 0, 1);
      const rad = lerp(wr.startR, wr.endR, easeOutCubic(u));
      const a = Math.pow(1.0 - u, 1.55) * wr.alpha * 0.55;
      m4Identity(tmpM4);
      m4Translate(tmpM4, wr.x, 0.038, wr.z);
      m4Scale(tmpM4, rad, 0.32, rad);
      drawFxMesh(MESH.torus, tmpM4, [0.68, 0.96, 1.0, a], 2.0);
    }
  }

  // 归墟影：柔和紫灵虚化微光外轮廓 + 旋转虚界法环
  for (const f of allFighters) {
    if (f.isVoidPhased()) {
      const pulse = 0.24 + 0.08 * Math.sin(game.time * 13);
      drawFighterModel(f, [0.72, 0.44, 1.0], pulse, false, false);
      m4Identity(tmpM4);
      m4Translate(tmpM4, f.x, 0.16, f.z);
      m4RotateY(tmpM4, game.time * 4.5);
      m4Scale(tmpM4, 1.18, 1.0, 1.18);
      drawFxMesh(MESH.torus, tmpM4, [0.68, 0.38, 1.0, 0.62], 2.0);
      m4Identity(tmpM4);
      m4Translate(tmpM4, f.x, 1.12, f.z);
      m4RotateY(tmpM4, -game.time * 5.2);
      m4RotateX(tmpM4, 0.55);
      m4Scale(tmpM4, 0.95, 1.0, 0.95);
      drawFxMesh(MESH.torus, tmpM4, [0.80, 0.56, 1.0, 0.48], 2.0);
    }
  }

  // 3D Sword-Trail Ribbons
  for (const f of allFighters) {
    drawSwordTrailRibbon(f.trail);
  }

  // 3D Fresnel Ghost Afterimages (残影)
  for (const af of afterimages) {
    const fade = 1.0 - clamp(af.t / af.dur, 0, 1);
    drawFighterModel(af, af.color, fade * 0.62, false, false);
  }

  // 3D Flying 流毒标 (Poison Darts)
  for (const d of poisonDarts) {
    m4Identity(tmpM4);
    m4Translate(tmpM4, d.x, d.y, d.z);
    m4RotateY(tmpM4, d.yaw);
    m4RotateX(tmpM4, PI * 0.5);
    m4Scale(tmpM4, 0.18, 0.88, 0.18);
    drawFxMesh(MESH.blade, tmpM4, [0.32, 1.0, 0.52, 0.96], 2.0);

    m4Identity(tmpM4);
    m4Translate(tmpM4, d.x, d.y, d.z);
    m4RotateY(tmpM4, d.yaw);
    m4RotateZ(tmpM4, game.time * 18);
    m4RotateX(tmpM4, PI * 0.5);
    m4Scale(tmpM4, 0.34, 0.65, 0.34);
    drawFxMesh(MESH.torus, tmpM4, [0.68, 0.32, 1.0, 0.78], 2.0);
  }

  // 3D Spinning Taiji Parry Shield & Helical Thrust Drill & Broken Ring & Charge Aura
  for (const f of allFighters) {
    if (f.shieldAlpha > 0.04) {
      const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
      m4Identity(tmpM4);
      m4Translate(tmpM4, f.x + fx * 0.95, 1.18, f.z + fz * 0.95);
      m4RotateY(tmpM4, f.yaw);
      m4RotateZ(tmpM4, game.time * 2.8);
      m4Scale(tmpM4, 2.05, 2.05, 1);
      drawFxMesh(MESH.quad, tmpM4, [0.78, 0.94, 1.0, f.shieldAlpha], 3.0, taijiShieldTex);
    }

    if (f.drillAlpha > 0.04) {
      const fx = Math.sin(f.yaw), fz = Math.cos(f.yaw);
      const isSpearPierce = (f.weapon === WEAPON.SPEAR && (f.state === ST.SPEAR_PIERCE || f.state === ST.SPEAR_VAULT_STAB));
      m4Identity(tmpM4);
      m4Translate(tmpM4, f.x + fx * (isSpearPierce ? 1.45 : 1.1), 1.12, f.z + fz * (isSpearPierce ? 1.45 : 1.1));
      m4RotateY(tmpM4, f.yaw);
      m4RotateZ(tmpM4, game.time * 24);
      if (isSpearPierce) {
        const sc = f.pierceIsFull ? 1.42 : (1.0 + (f.pierceRatio || 0) * 0.35);
        m4Scale(tmpM4, sc, sc, sc * 1.15);
      }
      const dCol = isSpearPierce
        ? (f.pierceIsFull ? [1.0, 0.84, 0.34, Math.min(1, f.drillAlpha) * 0.92] : [1.0, 0.56, 0.24, Math.min(1, f.drillAlpha) * 0.85])
        : (f.weapon === WEAPON.SPEAR ? [1.0, 0.62, 0.32, Math.min(1, f.drillAlpha) * 0.8] : [0.52, 0.96, 1.0, Math.min(1, f.drillAlpha) * 0.85]);
      drawFxMesh(MESH.drill, tmpM4, dCol, 2.0);
    }

    // Swirling Qi Rings while Charging Heavy / Sword-Qi (escalates with charge ratio!)
    if (f.state === ST.HEAVY_CHARGE) {
      const th = f.qiThreshold();
      const ready = f.chargeTime >= th;
      const { ratio: qR } = f.getScaledQiDamage();
      const col = qR >= 0.85 ? [1.0, 0.90, 0.42] : (ready ? (f.isPlayer ? [0.52, 0.98, 1.0] : [1.0, 0.78, 0.25]) : [1.0, 0.62, 0.22]);
      const rScale = 0.85 + Math.min(f.chargeTime / th, 1) * 0.55 + qR * 0.48;
      m4Identity(tmpM4);
      m4Translate(tmpM4, f.x, 0.12, f.z);
      m4RotateY(tmpM4, game.time * (5.5 + qR * 5));
      m4Scale(tmpM4, rScale, 1.0, rScale);
      drawFxMesh(qR >= 0.85 ? MESH.thickTorus : MESH.torus, tmpM4, [col[0], col[1], col[2], 0.78 + qR * 0.18], 2.0);

      m4Identity(tmpM4);
      m4Translate(tmpM4, f.x, 1.15, f.z);
      m4RotateY(tmpM4, -game.time * (7 + qR * 6));
      m4RotateX(tmpM4, 0.45);
      m4Scale(tmpM4, rScale * 0.85, 1.0, rScale * 0.85);
      drawFxMesh(MESH.torus, tmpM4, [col[0], col[1], col[2], ready ? 0.9 : 0.45], 2.0);
    }

    // Pulsing Crimson Broken-Stance Halo around target when 定力 == 0
    if (f.stanceBroken && f.state !== ST.DEAD) {
      const pulse = 0.75 + 0.25 * Math.sin(game.time * 10);
      m4Identity(tmpM4);
      m4Translate(tmpM4, f.x, 0.14, f.z);
      m4RotateY(tmpM4, game.time * 3.5);
      m4Scale(tmpM4, 1.35 * pulse, 1.0, 1.35 * pulse);
      drawFxMesh(MESH.thickTorus, tmpM4, [1.0, 0.26, 0.2, 0.82], 2.0);
    }
  }

  // 3D Flying Crescent Sword-Qi Projectiles (剑气)
  for (const q of swordQis) {
    // Primary glowing vertical crescent blade wave slicing forward along +Z!
    m4Identity(tmpM4);
    m4Translate(tmpM4, q.x, q.y, q.z);
    m4RotateY(tmpM4, q.yaw);
    m4RotateZ(tmpM4, PI * 0.5 + q.roll);
    m4Scale(tmpM4, q.scale * 1.2, q.scale * 1.15, q.scale * 1.45);
    drawFxMesh(MESH.crescent, tmpM4, [q.color[0], q.color[1], q.color[2], 0.96], 2.0);

    // Secondary crossed horizontal halo wave for rich 3D volume
    m4Identity(tmpM4);
    m4Translate(tmpM4, q.x, q.y, q.z);
    m4RotateY(tmpM4, q.yaw);
    m4RotateZ(tmpM4, q.roll);
    m4Scale(tmpM4, q.scale * 1.1, q.scale * 0.9, q.scale * 1.2);
    drawFxMesh(MESH.crescent, tmpM4, [1.0, 0.96, 0.82, 0.62], 2.0);

    // Ground hitbox-radius indicator aura showing widened hit-zone as charge increases!
    const hr = q.hitRadius || lerp(COMBAT.QI_HIT_RADIUS_MIN, COMBAT.QI_HIT_RADIUS_MAX, q.chargeRatio || 0);
    m4Identity(tmpM4);
    m4Translate(tmpM4, q.x, 0.09, q.z);
    m4Scale(tmpM4, hr * 0.92, 1.0, hr * 0.92);
    drawFxMesh(MESH.torus, tmpM4, [q.color[0], q.color[1], q.color[2], (q.chargeRatio >= COMBAT.QI_FULL_RATIO ? 0.52 : 0.34)], 2.0);
  }

  // 3D Expanding Shockwave Rings
  for (const sw of shockwaves) {
    const u = easeOutCubic(sw.t / sw.dur);
    const r = lerp(sw.startR, sw.endR, u);
    const a = (1.0 - u) * 0.88;
    m4Identity(tmpM4);
    m4Translate(tmpM4, sw.x, sw.y, sw.z);
    m4RotateY(tmpM4, sw.yaw);
    m4RotateX(tmpM4, sw.pitch);
    m4Scale(tmpM4, r, 1.0, r);
    drawFxMesh(sw.thick ? MESH.thickTorus : MESH.torus, tmpM4, [sw.color[0], sw.color[1], sw.color[2], a], 2.0);
  }

  // 3D Lingering Slash Rifts (剑痕裂空)
  for (const sr of slashRifts) {
    const u = sr.t / sr.dur;
    const a = Math.pow(1.0 - u, 1.4) * 0.95;
    const width = lerp(0.24, 0.02, u);
    m4Identity(tmpM4);
    m4Translate(tmpM4, sr.x, sr.y, sr.z);
    m4RotateY(tmpM4, sr.yaw);
    m4RotateZ(tmpM4, sr.roll);
    m4Scale(tmpM4, sr.len * (0.65 + u * 0.45), width, 1);
    drawFxMesh(MESH.quad, tmpM4, [sr.color[0], sr.color[1], sr.color[2], a], 2.0);
  }

  // ==================== PASS 3: GPU 3D PARTICLES ====================
  if (particles.length > 0) {
    gl.useProgram(partProg);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.enableVertexAttribArray(2);
    gl.enableVertexAttribArray(3);
    gl.uniformMatrix4fv(partLoc.uViewProj, false, game.viewProjMat);
    gl.uniform1f(partLoc.uPixelRatio, Math.min(window.devicePixelRatio || 1, 2));

    // Separate normal-blend particles (ink & leaves) from additive sparks/orbs?
    // Draw additive sparks/orbs first, then ink/leaves with standard alpha!
    const drawBatch = (wantAdditive) => {
      let n = 0;
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const isAdd = (p.type < 1.5);
        if (isAdd !== wantAdditive) continue;
        const fade = p.ambient ? Math.sin(clamp(p.life / p.maxLife, 0, 1) * PI) : clamp(p.life / p.maxLife, 0, 1);
        partPosArr[n*3] = p.x; partPosArr[n*3+1] = p.y; partPosArr[n*3+2] = p.z;
        partSizeArr[n] = p.size * (p.type === 2 ? (1.6 - fade * 0.6) : (0.5 + fade * 0.65));
        partColArr[n*4] = p.color[0]; partColArr[n*4+1] = p.color[1]; partColArr[n*4+2] = p.color[2];
        partColArr[n*4+3] = p.alpha * fade;
        partTypeArr[n] = p.type;
        n++;
      }
      if (n === 0) return;
      gl.blendFunc(gl.SRC_ALPHA, wantAdditive ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
      gl.bindBuffer(gl.ARRAY_BUFFER, partVBO.pos);
      gl.bufferData(gl.ARRAY_BUFFER, partPosArr.subarray(0, n*3), gl.STREAM_DRAW);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, partVBO.size);
      gl.bufferData(gl.ARRAY_BUFFER, partSizeArr.subarray(0, n), gl.STREAM_DRAW);
      gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, partVBO.col);
      gl.bufferData(gl.ARRAY_BUFFER, partColArr.subarray(0, n*4), gl.STREAM_DRAW);
      gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, partVBO.type);
      gl.bufferData(gl.ARRAY_BUFFER, partTypeArr.subarray(0, n), gl.STREAM_DRAW);
      gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.POINTS, 0, n);
    };
    drawBatch(false);
    drawBatch(true);
  }

  gl.depthMask(true);
  gl.disable(gl.BLEND);
}

