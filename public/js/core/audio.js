'use strict';

/**
 * Web Audio 程序化武侠音效合成器（刀剑金铁、剑气破空、招架钟鸣、环境风竹）
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuf = null;
    this.chargeOsc = null;
    this.chargeGain = null;
    this.ambientTimer = 0;
    this.scale = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0]; // D pentatonic
  }
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    const sr = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, sr * 1.5, sr);
    const data = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  toggleMute() {
    this.muted = !this.muted;
    if (this.muted) this.stopChargeHum();
    return this.muted;
  }
  playWhoosh(pitch = 420, dur = 0.18, vol = 0.22) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 3.2;
    filter.frequency.setValueAtTime(pitch * 1.8, t);
    filter.frequency.exponentialRampToValueAtTime(pitch * 0.35, t + dur);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(vol, t + dur * 0.22);
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(t);
    src.stop(t + dur + 0.02);
  }
  playFeintSlash(comboIdx = 0) {
    const p = [560, 680, 820, 460][comboIdx] || 560;
    this.playWhoosh(p, 0.16, 0.24);
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(p * 1.15, t);
    osc.frequency.exponentialRampToValueAtTime(p * 0.45, t + 0.12);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.14);
  }
  playHeavyTelegraph() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, t);
    osc.frequency.exponentialRampToValueAtTime(980, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.24);
  }
  startChargeHum() {
    if (this.muted || !this.ctx || this.chargeOsc) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(360, t + 0.85);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, t);
    filter.frequency.exponentialRampToValueAtTime(1600, t + 0.85);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.09, t + 0.25);
    osc.connect(filter).connect(g).connect(this.ctx.destination);
    osc.start(t);
    this.chargeOsc = osc;
    this.chargeGain = g;
  }
  stopChargeHum() {
    if (!this.chargeOsc || !this.ctx) return;
    const t = this.ctx.currentTime;
    try {
      this.chargeGain.gain.cancelScheduledValues(t);
      this.chargeGain.gain.setValueAtTime(this.chargeGain.gain.value, t);
      this.chargeGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      this.chargeOsc.stop(t + 0.09);
    } catch (_) {}
    this.chargeOsc = null;
    this.chargeGain = null;
  }
  playQiReady() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    [880, 1318.5, 2217.5].forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.42);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.44);
    });
  }
  playSwordQiRelease() {
    this.playWhoosh(760, 0.36, 0.32);
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(140, t + 0.34);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 2.5;
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(340, t + 0.34);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.36);
    osc.connect(f).connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.38);
  }
  playParryClang(heavy = true) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const freqs = heavy ? [1040, 1685, 2490, 3720] : [1280, 2060, 3140];
    freqs.forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(fr, t);
      osc.frequency.exponentialRampToValueAtTime(fr * 0.965, t + (heavy ? 0.52 : 0.28));
      const g = this.ctx.createGain();
      g.gain.setValueAtTime((heavy ? 0.16 : 0.09) / (1 + i * 0.35), t);
      g.gain.exponentialRampToValueAtTime(0.0005, t + (heavy ? 0.55 : 0.3));
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + (heavy ? 0.56 : 0.32));
    });
    this.playWhoosh(2400, 0.09, heavy ? 0.28 : 0.15);
  }
  playQiDeflect() {
    this.playParryClang(true);
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    [1480, 2217, 2960].forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fr, t + 0.02);
      osc.frequency.exponentialRampToValueAtTime(fr * 1.12, t + 0.35);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.09 / (i + 1), t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t + 0.02); osc.stop(t + 0.42);
    });
  }
  playWrapDash() {
    this.playWhoosh(1150, 0.22, 0.28);
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, t);
    osc.frequency.exponentialRampToValueAtTime(880, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.25);
  }
  playThrustDash() {
    this.playWhoosh(1550, 0.28, 0.36);
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, t);
    osc.frequency.exponentialRampToValueAtTime(760, t + 0.16);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1200;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    osc.connect(f).connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.28);
  }
  playImpact(heavy = false, isDouble = false) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isDouble ? 165 : (heavy ? 130 : 185), t);
    osc.frequency.exponentialRampToValueAtTime(34, t + (isDouble ? 0.36 : 0.2));
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(isDouble ? 0.42 : (heavy ? 0.32 : 0.18), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + (isDouble ? 0.38 : 0.22));
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.4);
    this.playWhoosh(isDouble ? 900 : 1200, 0.14, isDouble ? 0.32 : 0.18);
    if (isDouble) {
      // Dramatic brass/gong accent for 2x damage
      [293.66, 440, 587.33].forEach((fr, i) => {
        const o2 = this.ctx.createOscillator();
        o2.type = 'triangle';
        o2.frequency.setValueAtTime(fr, t);
        const g2 = this.ctx.createGain();
        g2.gain.setValueAtTime(0.13 / (i + 1), t);
        g2.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
        o2.connect(g2).connect(this.ctx.destination);
        o2.start(t); o2.stop(t + 0.57);
      });
    }
  }
  playStanceCrack() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    [1680, 2320].forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(fr, t);
      osc.frequency.exponentialRampToValueAtTime(fr * 0.72, t + 0.14);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.18);
    });
  }
  playStanceBreak() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    // Deep Wuxia Temple Gong + Jade Shatter
    [98, 147, 235, 382].forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(fr, t);
      osc.frequency.exponentialRampToValueAtTime(fr * 0.94, t + 1.25);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.24 / (1 + i * 0.5), t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 1.3);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 1.32);
    });
    [1950, 2740, 3620].forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fr, t + i * 0.03);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11, t + i * 0.03);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.45);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t + i * 0.03); osc.stop(t + 0.47);
    });
  }
  playExecutionBeat(beat) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (beat === 0) {
      // Heartbeat + steel draw
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(88, t);
      osc.frequency.exponentialRampToValueAtTime(32, t + 0.45);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.5);
      this.playWhoosh(2600, 0.24, 0.24);
    } else if (beat === 1 || beat === 2) {
      this.playParryClang(false);
      this.playImpact(true, false);
      this.playWhoosh(1350, 0.22, 0.34);
    } else if (beat === 3) {
      this.playImpact(true, true);
      this.playStanceBreak();
    }
  }
  playWeaponSwitch(toSpear) {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    // Metallic sheath-draw ring + wooden/iron shaft snap
    this.playWhoosh(toSpear ? 920 : 1850, 0.16, 0.22);
    const freqs = toSpear ? [620, 1180, 1740] : [1320, 2180, 3100];
    freqs.forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = i === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(fr, t + i * 0.025);
      osc.frequency.exponentialRampToValueAtTime(fr * (toSpear ? 0.86 : 1.12), t + 0.26);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.11 / (i + 1), t + i * 0.025);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.28);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t + i * 0.025); osc.stop(t + 0.30);
    });
  }
  playSpearSlam() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    // Heavy sky-crashing thud + seismic ring
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(165, t);
    osc.frequency.exponentialRampToValueAtTime(34, t + 0.42);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.52, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    osc.connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.48);
    this.playImpact(true, true);
    this.playWhoosh(420, 0.32, 0.34);
  }
  playSkillPoison() {
    if (this.muted || !this.ctx) return;
    this.playWhoosh(2400, 0.14, 0.24);
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1480, t);
    osc.frequency.exponentialRampToValueAtTime(520, t + 0.18);
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.14, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.20);
    osc.connect(f).connect(g).connect(this.ctx.destination);
    osc.start(t); osc.stop(t + 0.22);
  }
  playSkillQiBreak() {
    if (this.muted || !this.ctx) return;
    this.playThrustDash();
    this.playParryClang(true);
  }
  playSkillHeal() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fr, t + i * 0.06);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t + i * 0.06);
      g.gain.linearRampToValueAtTime(0.11, t + i * 0.06 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, t + i * 0.06 + 0.42);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t + i * 0.06); osc.stop(t + i * 0.06 + 0.44);
    });
  }
  playSkillVoid() {
    if (this.muted || !this.ctx) return;
    const t = this.ctx.currentTime;
    [220, 330, 440, 146].forEach((fr, i) => {
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(fr, t);
      osc.frequency.exponentialRampToValueAtTime(fr * 0.62, t + 0.65);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.10 / (i + 1), t);
      g.gain.exponentialRampToValueAtTime(0.0008, t + 0.68);
      osc.connect(g).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 0.7);
    });
    this.playWhoosh(480, 0.45, 0.25);
  }
  updateAmbient(dt, inCombat) {
    if (this.muted || !this.ctx || !inCombat) return;
    this.ambientTimer -= dt;
    if (this.ambientTimer <= 0) {
      this.ambientTimer = rand(1.9, 3.8);
      const t = this.ctx.currentTime;
      const freq = this.scale[Math.floor(Math.random() * this.scale.length)];
      // Subtle guzheng-like pentatonic pluck
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.996, t + 1.4);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(freq * 4, t);
      f.frequency.exponentialRampToValueAtTime(freq * 1.1, t + 1.2);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.032, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0005, t + 1.45);
      osc.connect(f).connect(g).connect(this.ctx.destination);
      osc.start(t); osc.stop(t + 1.5);
    }
  }
}
const sfx = new SoundEngine();

