class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private lastSpeechAt = 0;
  private lastLayEggAt = 0;

  public setMuted(muted: boolean) {
    this.muted = muted;
    if (muted && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore speech synthesis errors in restricted contexts
      }
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public playHumanChatter(voiceSeed = 0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const baseFreq = 135 + (voiceSeed % 6) * 28;
    const syllables = 3 + (voiceSeed % 3);

    for (let i = 0; i < syllables; i++) {
      const start = now + i * 0.095;
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      const pitchJitter = ((voiceSeed + i * 7) % 5) * 10 - 15;
      osc.frequency.setValueAtTime(baseFreq + pitchJitter, start);
      osc.frequency.linearRampToValueAtTime(baseFreq + pitchJitter * 0.5 + 14, start + 0.075);

      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(750 + ((i + voiceSeed) % 4) * 220, start);
      filter.Q.value = 3.2;

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.045, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.085);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.09);
    }
  }

  public playHumanScream(voiceSeed = 0, distFromPlayer = 10, extraLoud = false) {
    const ctx = this.ensureContext();
    if (!ctx || distFromPlayer > 85) return;
    const now = ctx.currentTime;
    const baseFreq = 390 + (voiceSeed % 5) * 58;
    const maxVol = extraLoud ? 0.56 : 0.4;
    const minVol = extraLoud ? 0.14 : 0.08;
    const vol = Math.max(minVol, Math.min(maxVol, maxVol * (1 - distFromPlayer / 90)));
    const dur = extraLoud ? 0.98 : 0.72;

    // Master limiter/compressor so loud "AAAA" yells stay punchy and clean without clipping
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 12;
    compressor.ratio.value = 6;
    compressor.connect(ctx.destination);

    const osc = ctx.createOscillator();
    const subOsc = ctx.createOscillator();
    const vibrato = ctx.createOscillator();
    const vibGain = ctx.createGain();
    const f1 = ctx.createBiquadFilter();
    const f2 = ctx.createBiquadFilter();
    const masterGain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(baseFreq * 0.92, now);
    osc.frequency.linearRampToValueAtTime(baseFreq * 1.38, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.82, now + dur);

    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(baseFreq * 0.5, now);
    subOsc.frequency.linearRampToValueAtTime(baseFreq * 0.68, now + 0.11);
    subOsc.frequency.exponentialRampToValueAtTime(baseFreq * 0.44, now + dur);

    vibrato.type = 'sine';
    vibrato.frequency.value = 17 + (voiceSeed % 4) * 3;
    vibGain.gain.value = 24;
    vibrato.connect(vibGain);
    vibGain.connect(osc.frequency);

    // Parallel "AAAA" open-vowel formants (~800 Hz + ~1220 Hz)
    f1.type = 'bandpass';
    f1.frequency.setValueAtTime(810, now);
    f1.Q.value = 2.6;

    f2.type = 'bandpass';
    f2.frequency.setValueAtTime(1240, now);
    f2.Q.value = 3.1;

    masterGain.gain.setValueAtTime(0.001, now);
    masterGain.gain.linearRampToValueAtTime(vol, now + 0.045);
    masterGain.gain.setValueAtTime(vol * 0.92, now + dur * 0.55);
    masterGain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(f1);
    osc.connect(f2);
    subOsc.connect(f1);
    f1.connect(masterGain);
    f2.connect(masterGain);
    masterGain.connect(compressor);

    osc.start(now);
    subOsc.start(now);
    vibrato.start(now);
    osc.stop(now + dur + 0.02);
    subOsc.stop(now + dur + 0.02);
    vibrato.stop(now + dur + 0.02);
  }

  public speakHumanLine(text: string, voiceSeed: number, distFromPlayer: number, isScream = false) {
    if (this.muted || distFromPlayer > 75) return;
    const nowMs = performance.now();
    const clean = text.replace(/["“”]/g, '').trim();
    if (!clean) return;

    const hasLoudAaaa = /a{3,}/i.test(clean);
    const loudScream = isScream || hasLoudAaaa;
    if (!loudScream && nowMs - this.lastSpeechAt < 2400) return;

    if (loudScream) {
      this.playHumanScream(voiceSeed, distFromPlayer, hasLoudAaaa);
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        const synth = window.speechSynthesis;
        if (synth.speaking || synth.pending) {
          if (!loudScream) return;
          synth.cancel();
        }
        const voices = synth.getVoices();
        if (voices.length > 0) {
          this.lastSpeechAt = nowMs;
          // Shape elongated "AAAAHHH" for cleaner, punchier speech synthesis pronunciation
          const spokenText = clean.replace(/a{3,}h*/gi, 'AAAH!');
          const utter = new SpeechSynthesisUtterance(spokenText);
          const engVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
          const pool = engVoices.length > 0 ? engVoices : voices;
          utter.voice = pool[voiceSeed % pool.length];
          utter.pitch = loudScream ? 1.45 + (voiceSeed % 4) * 0.09 : 0.85 + ((voiceSeed * 37) % 10) * 0.04;
          utter.rate = loudScream ? 1.2 : 1.02 + ((voiceSeed * 19) % 5) * 0.04;
          utter.volume = loudScream
            ? Math.max(0.7, Math.min(1.0, 1.0 - distFromPlayer / 160))
            : Math.max(0.28, Math.min(0.95, 1 - distFromPlayer / 78));
          synth.speak(utter);
          return;
        }
      } catch {
        // Fallback to Web Audio chatter below
      }
    }

    this.lastSpeechAt = nowMs;
    if (!loudScream) {
      this.playHumanChatter(voiceSeed);
    }
  }

  public playGrab() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.14);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playCrunch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Noise burst for jaw crunch
    const bufferSize = Math.floor(ctx.sampleRate * 0.14);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.28));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(620, now);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    // Sub thump
    const osc = ctx.createOscillator();
    const subGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.12);
    subGain.gain.setValueAtTime(0.18, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(subGain);
    subGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playSplash(intensity = 0.7) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const duration = 0.28;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1200, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.16 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  public playRoar() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sawtooth';
    osc1.frequency.setValueAtTime(92, now);
    osc1.frequency.exponentialRampToValueAtTime(42, now + 1.05);

    osc2.type = 'triangle';
    osc2.frequency.setValueAtTime(138, now);
    osc2.frequency.exponentialRampToValueAtTime(56, now + 1.05);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(680, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 1.05);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.08);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.16);
    osc2.stop(now + 1.16);
  }

  public playLayEgg() {
    const nowMs = performance.now();
    if (nowMs - this.lastLayEggAt < 160) return;
    this.lastLayEggAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [220, 277.18, 329.63];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.linearRampToValueAtTime(0.11, now + idx * 0.09 + 0.04);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.38);
    });
  }

  public playHatch() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const freqs = [330, 440, 554.37, 659.25];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.07);
      gain.gain.setValueAtTime(0.1, now + idx * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.4);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.07);
      osc.stop(now + idx * 0.07 + 0.42);
    });
  }

  public playMutation() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.22);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  public playCameraShutter() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Two-click mechanical shutter snap
    [0, 0.055].forEach((offset) => {
      const len = Math.floor(ctx.sampleRate * 0.028);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(1400, now + offset);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.028);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now + offset);
    });
  }

  public playOnlinePost() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.06);
      gain.gain.setValueAtTime(0.05, now + idx * 0.06);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.06);
      osc.stop(now + idx * 0.06 + 0.15);
    });
  }
}

export const soundEngine = new SoundEngine();
