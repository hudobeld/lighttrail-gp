// sound.js — tiny WebAudio synth: engine hum pitched by speed, countdown beeps,
// item pickup chirp, boost whoosh and hit thud. No audio files, no network.
// One job: own the AudioContext and expose named one-shot sounds. Starts only
// after a user gesture (browser autoplay rules); silent in screenshot mode.

export class KartSound {
  constructor() {
    this.ctx = null;
    this.engineOsc = null;
    this.engineGain = null;
    this.muted = false;
  }

  // M key: silence everything, engine included.
  toggleMute() {
    this.muted = !this.muted;
    if (this.engineGain && this.ctx) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.03);
    }
    return this.muted;
  }

  // Call from the first keydown/click.
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.engineOsc = this.ctx.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineGain = this.ctx.createGain();
      this.engineGain.gain.value = 0;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 620;
      this.engineOsc.connect(filter).connect(this.engineGain).connect(this.ctx.destination);
      this.engineOsc.start();
    } catch (err) {
      this.ctx = null;   // audio is garnish; never break the race for it
    }
  }

  // Engine pitch follows the player's speed; gain swells while boosting.
  engine(speedKmh, boosting) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    this.engineOsc.frequency.setTargetAtTime(62 + speedKmh * 1.15, t, 0.06);
    this.engineGain.gain.setTargetAtTime(0.028 + (boosting ? 0.02 : 0), t, 0.09);
  }

  blip(freq, seconds, type, volume) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type || 'square';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(volume || 0.08, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + seconds);
  }

  countdownBeep(final) { this.blip(final ? 880 : 440, final ? 0.4 : 0.16, 'square', 0.1); }
  pickup() { this.blip(990, 0.09, 'sine', 0.09); setTimeout(() => this.blip(1320, 0.12, 'sine', 0.09), 70); }
  boost() { this.blip(220, 0.35, 'sawtooth', 0.05); }
  hit() { this.blip(110, 0.25, 'triangle', 0.14); }
  fire() { this.blip(660, 0.18, 'sawtooth', 0.07); }
  finish() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.blip(f, 0.22, 'square', 0.09), i * 130)); }
}
