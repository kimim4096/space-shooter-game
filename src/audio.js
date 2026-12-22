// Sound effects are synthesised, since the art pack ships without audio.
const Sound = {
  ac: null, out: null, noise: null, muted: false,

  // Browsers only allow audio after a key press or click.
  unlock() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ac = new AC();
      this.out = this.ac.createGain();
      this.out.gain.value = this.muted ? 0 : 0.35;
      this.out.connect(this.ac.destination);
      this.noise = this.ac.createBuffer(1, this.ac.sampleRate, this.ac.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ac.state === 'suspended') this.ac.resume();
  },

  toggle() {
    this.muted = !this.muted;
    if (this.out) this.out.gain.value = this.muted ? 0 : 0.35;
  },

  envelope(vol, dur, delay) {
    const t = this.ac.currentTime + delay;
    const g = this.ac.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    g.connect(this.out);
    return [g, t];
  },

  tone(type, from, to, dur, vol, delay = 0) {
    if (!this.ac || this.muted) return;
    const [g, t] = this.envelope(vol, dur, delay);
    const o = this.ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    o.connect(g);
    o.start(t);
    o.stop(t + dur);
  },

  burst(from, to, dur, vol, delay = 0) {
    if (!this.ac || this.muted) return;
    const [g, t] = this.envelope(vol, dur, delay);
    const s = this.ac.createBufferSource();
    const f = this.ac.createBiquadFilter();
    s.buffer = this.noise;
    f.type = 'lowpass';
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    s.connect(f);
    f.connect(g);
    s.start(t);
    s.stop(t + dur);
  },

  shoot() { this.tone('square', 880, 220, 0.09, 0.12); },
  hit() { this.tone('square', 240, 120, 0.05, 0.12); },
  boom() { this.burst(2400, 80, 0.4, 0.7); this.tone('triangle', 160, 40, 0.3, 0.5); },
  bigBoom() { this.burst(3000, 40, 1.4, 1); this.tone('sawtooth', 120, 25, 1.2, 0.5); },
  hurt() { this.burst(1200, 60, 0.6, 0.9); this.tone('sawtooth', 400, 50, 0.6, 0.4); },
  shieldBreak() { this.tone('triangle', 1200, 200, 0.3, 0.5); },
  pickup() { [660, 880, 1320].forEach((f, i) => this.tone('square', f, f, 0.09, 0.15, i * 0.06)); },
  charge() { this.tone('sawtooth', 80, 900, 1.1, 0.18); },
  beam() { this.tone('sawtooth', 180, 90, 1.3, 0.35); this.burst(4000, 900, 1.3, 0.3); },
  warning() { [0, 0.4, 0.8].forEach(d => this.tone('square', 440, 330, 0.3, 0.25, d)); },
};
