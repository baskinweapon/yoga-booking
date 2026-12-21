/**
 * Звук медитации без аудиофайлов: всё синтезируется Web Audio на лету.
 * Музыка (океан, поющие чаши, танпура), дыхание йога (шум через фильтры) и колокол.
 * Один AudioContext на приложение; браузер разрешает звук только после касания — unlock().
 */
import { phasesBetween, type BreathId } from "./breath";

export type TrackId = "ocean" | "bowls" | "tanpura" | "silence";
export const TRACKS: { id: TrackId; icon: string }[] = [
  { id: "ocean", icon: "🌊" },
  { id: "bowls", icon: "🔔" },
  { id: "tanpura", icon: "🪕" },
  { id: "silence", icon: "🌬️" },
];

interface Voice {
  stop(at: number): void;
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private music!: GainNode;
  private breathBus!: GainNode;
  private reverb!: ConvolverNode;
  private white!: AudioBuffer;
  private brown!: AudioBuffer;
  private voice: { id: TrackId; v: Voice; out: GainNode } | null = null;
  private breathTimer = 0;
  private breathScheduled = 0;

  get available() {
    return (
      typeof window !== "undefined" &&
      ("AudioContext" in window || "webkitAudioContext" in window)
    );
  }

  /** Время звука, с (замирает на паузе) */
  get time() {
    return this.ctx?.currentTime ?? performance.now() / 1000;
  }

  /** Создать/разбудить контекст. Вызывать из обработчика касания. */
  unlock() {
    if (!this.available) return;
    if (!this.ctx) this.init();
    if (this.ctx!.state === "suspended") void this.ctx!.resume();
  }

  private init() {
    // iOS: играть даже при беззвучном режиме (Safari 17+)
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = "playback";
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    const ctx = (this.ctx = new Ctx());
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.impulse(4);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.reverb.connect(wet).connect(this.master);
    this.music = ctx.createGain();
    this.music.connect(this.master);
    this.breathBus = ctx.createGain();
    this.breathBus.gain.value = 0.9;
    this.breathBus.connect(this.master);
    const rev2 = ctx.createGain();
    rev2.gain.value = 0.18;
    this.breathBus.connect(rev2).connect(this.reverb);

    const n = ctx.sampleRate * 4;
    this.white = ctx.createBuffer(1, n, ctx.sampleRate);
    this.brown = ctx.createBuffer(1, n, ctx.sampleRate);
    const w = this.white.getChannelData(0);
    const b = this.brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      w[i] = Math.random() * 2 - 1;
      last = (last + 0.02 * w[i]!) / 1.02;
      b[i] = last * 3.5;
    }
  }

  private impulse(sec: number) {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * sec;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++)
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
    }
    return buf;
  }

  private noise(buf: AudioBuffer, at: number) {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start(at, Math.random() * 3);
    return s;
  }

  /* ---------------- музыка ---------------- */

  get track() {
    return this.voice?.id ?? null;
  }

  /** Сменить музыку с плавным переходом. volume 0..1 */
  play(id: TrackId, volume = 1, fade = 2.5) {
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime;
    if (this.voice?.id === id) {
      this.setVolume(volume, fade);
      return;
    }
    this.stopMusic(fade);
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, t);
    out.gain.linearRampToValueAtTime(volume, t + fade);
    out.connect(this.music);
    const send = ctx.createGain();
    send.gain.value = 0.6;
    out.connect(send).connect(this.reverb);
    const v =
      id === "ocean"
        ? this.ocean(out)
        : id === "bowls"
          ? this.bowls(out)
          : id === "tanpura"
            ? this.tanpura(out)
            : { stop() {} };
    this.voice = { id, v, out };
  }

  setVolume(volume: number, fade = 1) {
    const ctx = this.ctx;
    if (!ctx || !this.voice) return;
    const g = this.voice.out.gain;
    g.cancelScheduledValues(ctx.currentTime);
    g.setValueAtTime(g.value, ctx.currentTime);
    g.linearRampToValueAtTime(volume, ctx.currentTime + fade);
  }

  stopMusic(fade = 2) {
    const ctx = this.ctx;
    if (!ctx || !this.voice) return;
    const { v, out } = this.voice;
    const t = ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setValueAtTime(out.gain.value, t);
    out.gain.linearRampToValueAtTime(0, t + fade);
    v.stop(t + fade + 0.1);
    setTimeout(() => out.disconnect(), (fade + 0.3) * 1000);
    this.voice = null;
  }

  /** Волны: коричневый шум с медленно «дышащим» фильтром + пена + тихий аккорд */
  private ocean(out: GainNode): Voice {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const nodes: AudioScheduledSourceNode[] = [];
    const lfo = (hz: number, depth: number, param: AudioParam) => {
      const o = ctx.createOscillator();
      o.frequency.value = hz;
      const g = ctx.createGain();
      g.gain.value = depth;
      o.connect(g).connect(param);
      o.start(t);
      nodes.push(o);
    };
    for (const [hz, pan] of [
      [0.071, -0.6],
      [0.113, 0.6],
    ] as const) {
      const src = this.noise(this.brown, t);
      nodes.push(src);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 520;
      const g = ctx.createGain();
      g.gain.value = 0.32;
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      src.connect(lp).connect(g).connect(p).connect(out);
      lfo(hz, 330, lp.frequency);
      lfo(hz, 0.22, g.gain);
      // пена
      const foam = this.noise(this.white, t);
      nodes.push(foam);
      const hp = ctx.createBiquadFilter();
      hp.type = "bandpass";
      hp.frequency.value = 3200;
      hp.Q.value = 0.5;
      const fg = ctx.createGain();
      fg.gain.value = 0.012;
      foam.connect(hp).connect(fg).connect(p);
      lfo(hz, 0.011, fg.gain);
    }
    // тихий аккорд Dmaj9
    const pad = ctx.createGain();
    pad.gain.value = 0.022;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 900;
    pad.connect(lp).connect(out);
    for (const f of [146.83, 220, 277.18, 329.63, 369.99]) {
      for (const d of [-0.6, 0.6]) {
        const o = ctx.createOscillator();
        o.type = "triangle";
        o.frequency.value = f + d;
        o.connect(pad);
        o.start(t);
        nodes.push(o);
      }
    }
    lfo(0.05, 0.012, pad.gain);
    return { stop: (at) => nodes.forEach((n) => n.stop(at)) };
  }

  /** Поющие чаши: удар раз в 8–14 с по пентатонике + низкий гул */
  private bowls(out: GainNode): Voice {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const drone: OscillatorNode[] = [];
    const dg = ctx.createGain();
    dg.gain.value = 0.035;
    dg.connect(out);
    for (const f of [98, 98.4, 147, 196.3]) {
      const o = ctx.createOscillator();
      o.frequency.value = f;
      o.connect(dg);
      o.start(t);
      drone.push(o);
    }
    const notes = [196, 220, 261.63, 293.66, 329.63, 392];
    let next = t + 0.6;
    let stopped = false;
    const timer = window.setInterval(() => {
      if (stopped) return;
      while (next < ctx.currentTime + 2) {
        this.strike(
          notes[Math.floor(Math.random() * notes.length)]!,
          next,
          rand(0.16, 0.26),
          out,
        );
        next += rand(8, 14);
      }
    }, 500);
    return {
      stop: (at) => {
        stopped = true;
        clearInterval(timer);
        drone.forEach((o) => o.stop(at));
      },
    };
  }

  /** Удар чаши: негармонические обертона с биениями */
  private strike(
    f: number,
    at: number,
    gain: number,
    dest: AudioNode = this.master,
  ) {
    const ctx = this.ctx!;
    const partials: [number, number, number][] = [
      [1, 1, 16],
      [2.76, 0.45, 10],
      [5.4, 0.2, 6],
      [8.93, 0.08, 3.5],
    ];
    const g = ctx.createGain();
    g.gain.value = gain;
    g.connect(dest);
    const send = ctx.createGain();
    send.gain.value = 0.5;
    g.connect(send).connect(this.reverb);
    for (const [r, a, decay] of partials) {
      for (const d of [-0.45, 0.45]) {
        const o = ctx.createOscillator();
        o.frequency.value = f * r + d * r;
        const e = ctx.createGain();
        e.gain.setValueAtTime(0, at);
        e.gain.linearRampToValueAtTime(a * 0.5, at + 0.012);
        e.gain.exponentialRampToValueAtTime(0.0001, at + decay);
        o.connect(e).connect(g);
        o.start(at);
        o.stop(at + decay + 0.1);
      }
    }
    setTimeout(() => g.disconnect(), (at - ctx.currentTime + 17) * 1000);
  }

  /** Колокол (начало и конец медитации) */
  bell(times = 1) {
    this.unlock();
    if (!this.ctx) return;
    for (let i = 0; i < times; i++)
      this.strike(261.63, this.ctx.currentTime + 0.05 + i * 2.6, 0.32);
  }

  /** Танпура: четыре струны по кругу (Па-Са-Са-Са), мягкое «жужжание» фильтром */
  private tanpura(out: GainNode): Voice {
    const ctx = this.ctx!;
    const strings = [98, 130.81, 130.81, 65.41];
    let next = ctx.currentTime + 0.3;
    let i = 0;
    let stopped = false;
    const pluck = (f: number, at: number) => {
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.06, at + 0.04);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 4.6);
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.Q.value = 6;
      lp.frequency.setValueAtTime(2600, at);
      lp.frequency.exponentialRampToValueAtTime(500, at + 3.2);
      lp.connect(g).connect(out);
      for (const d of [-0.3, 0.3]) {
        const o = ctx.createOscillator();
        o.type = "sawtooth";
        o.frequency.value = f + d;
        o.connect(lp);
        o.start(at);
        o.stop(at + 4.7);
      }
    };
    const timer = window.setInterval(() => {
      if (stopped) return;
      while (next < ctx.currentTime + 2) {
        pluck(strings[i % 4]!, next);
        next += i % 4 === 3 ? 1.6 : 1.15;
        i++;
      }
    }, 400);
    return {
      stop: () => {
        stopped = true;
        clearInterval(timer);
      },
    };
  }

  /* ---------------- дыхание ---------------- */

  /** Звук дыхания йога по ритму; start — время звука (this.time), с которого идёт отсчёт ритма */
  startBreath(id: BreathId, start: number) {
    this.stopBreath();
    const ctx = this.ctx;
    if (!ctx) return;
    this.breathScheduled = Math.max(start, ctx.currentTime);
    const tick = () => {
      const to = ctx.currentTime + 1.5;
      if (to <= this.breathScheduled) return;
      for (const ph of phasesBetween(
        this.breathScheduled - start,
        to - start,
        id,
      )) {
        if (ph.phase === "in" || ph.phase === "out")
          this.breathe(ph.phase, start + ph.at, ph.dur);
      }
      this.breathScheduled = to;
    };
    tick();
    this.breathTimer = window.setInterval(tick, 300);
  }

  stopBreath() {
    clearInterval(this.breathTimer);
    this.breathTimer = 0;
  }

  setBreathVolume(v: number) {
    if (this.ctx)
      this.breathBus.gain.setTargetAtTime(v, this.ctx.currentTime, 0.2);
  }

  /** Один вдох/выдох: шум через полосовой фильтр, на вдохе частота растёт, на выдохе падает */
  private breathe(kind: "in" | "out", at: number, dur: number) {
    const ctx = this.ctx!;
    const end = at + dur * 0.96;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    src.loop = true; // буфер 4 с, а выдох бывает дольше
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = kind === "in" ? 2600 : 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    if (kind === "in") {
      bp.Q.value = 1.3;
      bp.frequency.setValueAtTime(420, at);
      bp.frequency.exponentialRampToValueAtTime(1150, end);
      g.gain.linearRampToValueAtTime(0.34, at + dur * 0.4);
      g.gain.linearRampToValueAtTime(0.22, at + dur * 0.8);
    } else {
      // выдох — ниже и мягче вдоха, но слышен до конца
      bp.Q.value = 0.6;
      bp.frequency.setValueAtTime(950, at);
      bp.frequency.exponentialRampToValueAtTime(380, end);
      g.gain.linearRampToValueAtTime(0.42, at + dur * 0.12);
      g.gain.exponentialRampToValueAtTime(0.14, at + dur * 0.85);
    }
    g.gain.linearRampToValueAtTime(0.0001, end);
    src.connect(bp).connect(lp).connect(g).connect(this.breathBus);
    src.start(at, Math.random() * 2);
    src.stop(end + 0.05);
    src.onended = () => g.disconnect();
  }

  /* ---------------- пауза ---------------- */

  pause() {
    void this.ctx?.suspend();
  }
  resume() {
    void this.ctx?.resume();
  }
}

export const sound = new Sound();
