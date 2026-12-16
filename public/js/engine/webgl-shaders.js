'use strict';

/**
 * WebGL 1.0 上下文、GLSL 光照/特效/粒子着色器程序与 Uniform 位置表
 */

const glCanvas = document.getElementById('glCanvas');
const fxCanvas = document.getElementById('fxCanvas');
const fx2d = fxCanvas.getContext('2d');

const gl = glCanvas.getContext('webgl', {
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance'
});
if (!gl) {
  document.body.innerHTML = '<div style="color:#fff;padding:40px;font-size:20px;">浏览器不支持 WebGL，无法启动 3D 场景。</div>';
  throw new Error('WebGL unavailable');
}

function compileShader(type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.error('Shader error:', gl.getShaderInfoLog(s));
    throw new Error(gl.getShaderInfoLog(s));
  }
  return s;
}
function createProgram(vsSrc, fsSrc, attribs) {
  const p = gl.createProgram();
  gl.attachShader(p, compileShader(gl.VERTEX_SHADER, vsSrc));
  gl.attachShader(p, compileShader(gl.FRAGMENT_SHADER, fsSrc));
  for (const [loc, name] of attribs) gl.bindAttribLocation(p, loc, name);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    console.error('Program link error:', gl.getProgramInfoLog(p));
    throw new Error(gl.getProgramInfoLog(p));
  }
  return p;
}

// --- Shader 1: Lit Wuxia Rim/Cel-Phong World & Character Shader ---
const LIT_VS = `
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec2 aUV;
uniform mat4 uViewProj;
uniform mat4 uModel;
uniform mat3 uNormalMat;
uniform float uTime;
uniform float uSway;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUV;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  if (uSway > 0.001) {
    float h = max(0.0, wp.y);
    float phase = wp.x * 0.45 + wp.z * 0.35 + uTime * 1.45;
    wp.x += sin(phase) * uSway * h * h * 0.015;
    wp.z += cos(phase * 0.8) * uSway * h * h * 0.011;
  }
  vWorldPos = wp.xyz;
  vNormal = normalize(uNormalMat * aNorm);
  vUV = aUV;
  gl_Position = uViewProj * wp;
}
`;

const LIT_FS = `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vNormal;
varying vec2 vUV;
uniform vec3 uColor;
uniform vec3 uEmissive;
uniform vec3 uRimColor;
uniform float uRimPower;
uniform float uSpecular;
uniform float uAlpha;
uniform float uUseTex;
uniform sampler2D uTex;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform float uFlash;
uniform vec4 uPointLights[6];
uniform vec3 uPointColors[6];

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(uSunDir);

  vec4 texCol = uUseTex > 0.5 ? texture2D(uTex, vUV) : vec4(1.0);
  vec3 baseCol = uColor * texCol.rgb;

  // Hemisphere moonlit ambient
  float hemi = N.y * 0.5 + 0.5;
  vec3 ambient = mix(vec3(0.11, 0.14, 0.22), vec3(0.30, 0.40, 0.56), hemi) * baseCol;

  // Stylized wrapped diffuse moonlight
  float ndl = max(dot(N, L), 0.0);
  float cel = smoothstep(0.06, 0.58, ndl) * 0.72 + ndl * 0.28;
  vec3 diff = vec3(0.78, 0.88, 1.05) * cel * 0.72 * baseCol;

  // Specular glint
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 36.0) * uSpecular;
  vec3 specCol = vec3(0.85, 0.94, 1.0) * spec;

  // Dynamic Point Lights (lanterns + combat sword-qi + sparks)
  vec3 pointSum = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    vec4 pl = uPointLights[i];
    if (pl.w > 0.01) {
      vec3 toL = pl.xyz - vWorldPos;
      float d2 = dot(toL, toL);
      float atten = pl.w / (1.0 + d2 * 0.095);
      vec3 plDir = toL * inversesqrt(max(d2, 0.001));
      float pNdl = max(dot(N, plDir), 0.0);
      vec3 pH = normalize(plDir + V);
      float pSpec = pow(max(dot(N, pH), 0.0), 24.0) * uSpecular * 0.85;
      pointSum += uPointColors[i] * atten * (baseCol * (pNdl * 0.88 + 0.12) + vec3(pSpec));
    }
  }

  // Wuxia Rim Glow (Moonlight + Qi aura / Super Armor)
  float fresnel = pow(1.0 - max(dot(N, V), 0.0), uRimPower);
  vec3 rim = uRimColor * fresnel;

  vec3 col = ambient + diff + specCol + pointSum + rim + uEmissive;
  // Hit flash
  col = mix(col, vec3(1.0, 0.95, 0.86), uFlash);

  // Exponential atmospheric night-mist fog
  float dist = length(uCamPos - vWorldPos);
  float fogF = 1.0 - exp(-pow(dist * uFogDensity, 1.75));
  col = mix(col, uFogColor, clamp(fogF, 0.0, 0.92));

  gl_FragColor = vec4(col, uAlpha * texCol.a);
}
`;

// --- Shader 2: Additive Energy / Sword Trails / Crescent Sword-Qi / Shockwaves / Afterimages ---
const FX_VS = `
attribute vec3 aPos;
attribute vec3 aNorm;
attribute vec2 aUV;
attribute vec4 aColor;
uniform mat4 uViewProj;
uniform mat4 uModel;
varying vec3 vWorldPos;
varying vec3 vNorm;
varying vec2 vUV;
varying vec4 vColor;
void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorldPos = wp.xyz;
  vNorm = normalize(mat3(uModel) * aNorm);
  vUV = aUV;
  vColor = aColor;
  gl_Position = uViewProj * wp;
}
`;

const FX_FS = `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vNorm;
varying vec2 vUV;
varying vec4 vColor;
uniform vec4 uTint;
uniform float uTime;
uniform float uMode; // 0=solid/ribbon, 1=fresnel ghost, 2=energy wave, 3=textured quad
uniform vec3 uCamPos;
uniform sampler2D uTex;

void main() {
  vec4 col = vColor * uTint;
  if (uMode > 2.5) {
    vec4 t = texture2D(uTex, vUV);
    col *= t;
  } else if (uMode > 1.5) {
    // Energy wave (Sword-Qi / Drill)
    float stripe = 0.72 + 0.28 * sin(vUV.x * 18.0 - uTime * 22.0 + sin(vUV.y * 9.0) * 1.4);
    float core = smoothstep(0.15, 0.52, 1.0 - abs(vUV.y - 0.5) * 2.0);
    col.rgb = mix(col.rgb * stripe, vec3(1.0, 0.98, 0.9), core * 0.65);
    col.a *= (0.45 + 0.55 * core);
  } else if (uMode > 0.5) {
    // Afterimage Fresnel Ghost
    vec3 V = normalize(uCamPos - vWorldPos);
    float f = pow(1.0 - abs(dot(normalize(vNorm), V)), 1.6);
    col.rgb = mix(col.rgb, vec3(0.95, 1.0, 1.0), f * 0.55);
    col.a *= (0.28 + 0.72 * f);
  } else {
    // Ribbon sword trail with hot core edge
    float edgeGlow = pow(clamp(vUV.y, 0.0, 1.0), 1.8);
    col.rgb = mix(col.rgb, vec3(1.0, 0.99, 0.94), edgeGlow * 0.65);
  }
  if (col.a < 0.01) discard;
  gl_FragColor = col;
}
`;

// --- Shader 3: GPU Point-Sprite Particles (Sparks, Qi Orbs, Ink Puffs, Bamboo Leaves) ---
const PARTICLE_VS = `
attribute vec3 aPos;
attribute float aSize;
attribute vec4 aColor;
attribute float aType;
uniform mat4 uViewProj;
uniform float uPixelRatio;
varying vec4 vColor;
varying float vType;
void main() {
  vec4 clip = uViewProj * vec4(aPos, 1.0);
  gl_Position = clip;
  float dist = max(clip.w, 0.5);
  gl_PointSize = clamp((aSize * 340.0 * uPixelRatio) / dist, 1.5, 96.0);
  vColor = aColor;
  vType = aType;
}
`;

const PARTICLE_FS = `
precision highp float;
varying vec4 vColor;
varying float vType;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r = length(p);
  float a = 0.0;
  vec3 rgb = vColor.rgb;
  if (vType < 0.5) {
    // Soft glowing Qi orb
    a = exp(-r * r * 3.4);
    rgb = mix(rgb, vec3(1.0, 0.98, 0.9), exp(-r * r * 9.0) * 0.7);
  } else if (vType < 1.5) {
    // Sharp diamond clash spark
    float d = abs(p.x) * 1.4 + abs(p.y) * 1.4;
    a = smoothstep(1.0, 0.08, d) * smoothstep(1.0, 0.2, r);
    rgb = mix(rgb, vec3(1.0, 0.98, 0.92), smoothstep(0.45, 0.0, d));
  } else if (vType < 2.5) {
    // Ink mist puff
    a = smoothstep(1.0, 0.12, r) * 0.78;
  } else {
    // Bamboo leaf silhouette
    vec2 lp = vec2(p.x * 0.82 - p.y * 0.56, p.x * 0.56 + p.y * 0.82);
    float leaf = abs(lp.x) * 1.15 + abs(lp.y) * 3.2;
    a = smoothstep(1.0, 0.6, leaf);
  }
  if (a * vColor.a < 0.01) discard;
  gl_FragColor = vec4(rgb, a * vColor.a);
}
`;

const litProg = createProgram(LIT_VS, LIT_FS, [[0,'aPos'],[1,'aNorm'],[2,'aUV']]);
const fxProg = createProgram(FX_VS, FX_FS, [[0,'aPos'],[1,'aNorm'],[2,'aUV'],[3,'aColor']]);
const partProg = createProgram(PARTICLE_VS, PARTICLE_FS, [[0,'aPos'],[1,'aSize'],[2,'aColor'],[3,'aType']]);

const litLoc = {
  uViewProj: gl.getUniformLocation(litProg, 'uViewProj'),
  uModel: gl.getUniformLocation(litProg, 'uModel'),
  uNormalMat: gl.getUniformLocation(litProg, 'uNormalMat'),
  uTime: gl.getUniformLocation(litProg, 'uTime'),
  uSway: gl.getUniformLocation(litProg, 'uSway'),
  uColor: gl.getUniformLocation(litProg, 'uColor'),
  uEmissive: gl.getUniformLocation(litProg, 'uEmissive'),
  uRimColor: gl.getUniformLocation(litProg, 'uRimColor'),
  uRimPower: gl.getUniformLocation(litProg, 'uRimPower'),
  uSpecular: gl.getUniformLocation(litProg, 'uSpecular'),
  uAlpha: gl.getUniformLocation(litProg, 'uAlpha'),
  uUseTex: gl.getUniformLocation(litProg, 'uUseTex'),
  uTex: gl.getUniformLocation(litProg, 'uTex'),
  uCamPos: gl.getUniformLocation(litProg, 'uCamPos'),
  uSunDir: gl.getUniformLocation(litProg, 'uSunDir'),
  uFogColor: gl.getUniformLocation(litProg, 'uFogColor'),
  uFogDensity: gl.getUniformLocation(litProg, 'uFogDensity'),
  uFlash: gl.getUniformLocation(litProg, 'uFlash'),
  uPointLights: gl.getUniformLocation(litProg, 'uPointLights'),
  uPointColors: gl.getUniformLocation(litProg, 'uPointColors')
};
const fxLoc = {
  uViewProj: gl.getUniformLocation(fxProg, 'uViewProj'),
  uModel: gl.getUniformLocation(fxProg, 'uModel'),
  uTint: gl.getUniformLocation(fxProg, 'uTint'),
  uTime: gl.getUniformLocation(fxProg, 'uTime'),
  uMode: gl.getUniformLocation(fxProg, 'uMode'),
  uCamPos: gl.getUniformLocation(fxProg, 'uCamPos'),
  uTex: gl.getUniformLocation(fxProg, 'uTex')
};
const partLoc = {
  uViewProj: gl.getUniformLocation(partProg, 'uViewProj'),
  uPixelRatio: gl.getUniformLocation(partProg, 'uPixelRatio')
};

