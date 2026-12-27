import * as Tone from 'tone';

// Curated CC0 MP3 assets from romainsimon/uisfx (scifi + glass packs)
// Statically imported so Vite bundles ONLY these tiny ~160 KB cues cleanly offline.
import glassClickUrl from 'uisfx/sounds/glass/press.mp3';
import glassCloseUrl from 'uisfx/sounds/glass/close.mp3';
import glassCompleteUrl from 'uisfx/sounds/glass/complete.mp3';
import glassErrorUrl from 'uisfx/sounds/glass/error.mp3';
import glassHoverUrl from 'uisfx/sounds/glass/hover.mp3';
import glassNotificationUrl from 'uisfx/sounds/glass/notification.mp3';
import glassOpenUrl from 'uisfx/sounds/glass/open.mp3';
import glassSelectUrl from 'uisfx/sounds/glass/select.mp3';
import glassSendUrl from 'uisfx/sounds/glass/send.mp3';
import scifiClickUrl from 'uisfx/sounds/scifi/press.mp3';
import scifiCloseUrl from 'uisfx/sounds/scifi/close.mp3';
import scifiCompleteUrl from 'uisfx/sounds/scifi/complete.mp3';
import scifiErrorUrl from 'uisfx/sounds/scifi/error.mp3';
import scifiExpandUrl from 'uisfx/sounds/scifi/expand.mp3';
import scifiHoverUrl from 'uisfx/sounds/scifi/hover.mp3';
import scifiLockUrl from 'uisfx/sounds/scifi/lock.mp3';
import scifiNotificationUrl from 'uisfx/sounds/scifi/notification.mp3';
import scifiOpenUrl from 'uisfx/sounds/scifi/open.mp3';
import scifiProcessingUrl from 'uisfx/sounds/scifi/processing.mp3';
import scifiReceiveUrl from 'uisfx/sounds/scifi/receive.mp3';
import scifiSelectUrl from 'uisfx/sounds/scifi/select.mp3';
import scifiSendUrl from 'uisfx/sounds/scifi/send.mp3';
import scifiStartUrl from 'uisfx/sounds/scifi/start.mp3';
import scifiStopUrl from 'uisfx/sounds/scifi/stop.mp3';
import scifiToggleOffUrl from 'uisfx/sounds/scifi/toggle-off.mp3';
import scifiToggleOnUrl from 'uisfx/sounds/scifi/toggle-on.mp3';
import scifiWarningUrl from 'uisfx/sounds/scifi/warning.mp3';

export type SfxTheme = 'tassel_holo' | 'crystal_minimal' | 'alerts_only' | 'off';

export interface SfxPreferences {
  enabled: boolean;
  volume: number; // 0.0 .. 1.0
  theme: SfxTheme;
}

export type SfxCue =
  | 'hover'
  | 'click'
  | 'select'
  | 'panel_open'
  | 'panel_close'
  | 'command_expand'
  | 'command_collapse'
  | 'send'
  | 'receive'
  | 'voice_start'
  | 'voice_stop'
  | 'toggle_on'
  | 'toggle_off'
  | 'holo_reveal'
  | 'lightbox_open'
  | 'lightbox_close'
  | 'memory_saved'
  | 'training_done'
  | 'reminder'
  | 'warning'
  | 'error'
  | 'globe_wake'
  | 'globe_dock'
  | 'globe_undock';

const STORAGE_KEY = 'dongchen_sfx_prefs_v1';
const MAX_POLYPHONY = 8;
const LYDIAN_STATIONS = ['D5', 'E5', 'F#5', 'A5', 'B5', 'D6'] as const;
const CIRCUIT_NOTES = ['A5', 'B5', 'D6', 'E6', 'F#6'] as const;

const SCIFI_URLS: Record<string, string> = {
  hover: scifiHoverUrl,
  click: scifiClickUrl,
  select: scifiSelectUrl,
  open: scifiOpenUrl,
  close: scifiCloseUrl,
  expand: scifiExpandUrl,
  send: scifiSendUrl,
  receive: scifiReceiveUrl,
  start: scifiStartUrl,
  stop: scifiStopUrl,
  toggleOn: scifiToggleOnUrl,
  toggleOff: scifiToggleOffUrl,
  complete: scifiCompleteUrl,
  notification: scifiNotificationUrl,
  warning: scifiWarningUrl,
  error: scifiErrorUrl,
  lock: scifiLockUrl,
  processing: scifiProcessingUrl
};

const GLASS_URLS: Record<string, string> = {
  hover: glassHoverUrl,
  click: glassClickUrl,
  select: glassSelectUrl,
  open: glassOpenUrl,
  close: glassCloseUrl,
  expand: glassOpenUrl,
  send: glassSendUrl,
  receive: glassCompleteUrl,
  start: glassSelectUrl,
  stop: glassCloseUrl,
  toggleOn: glassSelectUrl,
  toggleOff: glassCloseUrl,
  complete: glassCompleteUrl,
  notification: glassNotificationUrl,
  warning: scifiWarningUrl,
  error: glassErrorUrl,
  lock: glassCompleteUrl,
  processing: scifiProcessingUrl
};

const ALERT_ONLY_CUES = new Set<SfxCue>([
  'voice_start',
  'voice_stop',
  'memory_saved',
  'training_done',
  'reminder',
  'warning',
  'error',
  'globe_wake'
]);

const DEFAULT_PREFS: SfxPreferences = {
  enabled: true,
  volume: 0.68,
  theme: 'tassel_holo'
};

function loadStoredPrefs(): SfxPreferences {
  if (typeof window === 'undefined') return { ...DEFAULT_PREFS };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<SfxPreferences>;
    const theme: SfxTheme =
      parsed.theme === 'crystal_minimal' ||
      parsed.theme === 'alerts_only' ||
      parsed.theme === 'off' ||
      parsed.theme === 'tassel_holo'
        ? parsed.theme
        : DEFAULT_PREFS.theme;
    const volume =
      typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : DEFAULT_PREFS.volume;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : true,
      volume,
      theme
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function saveStoredPrefs(prefs: SfxPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota failures
  }
}

class DongchenSoundEngine {
  private prefs: SfxPreferences = loadStoredPrefs();
  private globalMuted = false;
  private ducked = false;
  private initialized = false;
  private unlockListenersBound = false;

  // Tone.js master audio bus & lush crystalline sends
  private masterGain: Tone.Gain | null = null;
  private duckGain: Tone.Gain | null = null;
  private limiter: Tone.Limiter | null = null;
  private reverb: Tone.Reverb | null = null;
  private delay: Tone.FeedbackDelay | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserBins: Uint8Array<ArrayBuffer> | null = null;

  // Reusable lightweight synthesizers (zero per-event allocation spikes)
  private crystalPoly: Tone.PolySynth<Tone.Synth> | null = null;
  private bellSynth: Tone.FMSynth | null = null;
  private subSynth: Tone.MembraneSynth | null = null;
  private noiseFilter: Tone.Filter | null = null;
  private noiseSynth: Tone.NoiseSynth | null = null;
  private circuitSynth: Tone.Synth | null = null;

  // Decoded uisfx MP3 AudioBuffer cache + loop handle
  private bufferCache = new Map<string, AudioBuffer>();
  private loadingBuffers = new Map<string, Promise<AudioBuffer | null>>();
  private activeSources = new Set<AudioBufferSourceNode>();
  private processingLoopSource: AudioBufferSourceNode | null = null;
  private processingLoopGain: GainNode | null = null;

  // Rate limiters & listeners
  private lastCueMs = new Map<string, number>();
  private lastCircuitMs = 0;
  private bootTimers: number[] = [];
  private listeners = new Set<(prefs: SfxPreferences) => void>();

  constructor() {
    this.bindAutoUnlock();
  }

  private bindAutoUnlock(): void {
    if (typeof window === 'undefined' || this.unlockListenersBound) return;
    this.unlockListenersBound = true;
    const onGesture = () => {
      void this.unlock();
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  public getPreferences(): SfxPreferences {
    return { ...this.prefs };
  }

  public subscribe(listener: (prefs: SfxPreferences) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snap = this.getPreferences();
    for (const fn of this.listeners) {
      try {
        fn(snap);
      } catch {
        // ignore listener failure
      }
    }
  }

  public setPreferences(patch: Partial<SfxPreferences>): SfxPreferences {
    const next: SfxPreferences = {
      enabled: typeof patch.enabled === 'boolean' ? patch.enabled : this.prefs.enabled,
      volume:
        typeof patch.volume === 'number' && Number.isFinite(patch.volume)
          ? Math.max(0, Math.min(1, patch.volume))
          : this.prefs.volume,
      theme: patch.theme ?? this.prefs.theme
    };
    this.prefs = next;
    saveStoredPrefs(next);
    this.applyMasterGain();
    if (!this.isAudible()) {
      this.stopProcessingLoop();
      this.stopBootSequence();
    }
    this.notify();
    return this.getPreferences();
  }

  public setGlobalMuted(muted: boolean): void {
    this.globalMuted = muted;
    this.applyMasterGain();
    if (muted) {
      this.stopProcessingLoop();
      this.stopBootSequence();
    }
  }

  /** Automatically duck SFX by -10 dB while Dongchen TTS voice speaks */
  public setVoiceDucking(speaking: boolean): void {
    if (this.ducked === speaking) return;
    this.ducked = speaking;
    if (speaking) {
      this.stopProcessingLoop();
    }
    if (this.duckGain) {
      const target = speaking ? 0.316 : 1.0; // -10 dB when speaking
      try {
        this.duckGain.gain.rampTo(target, 0.14);
      } catch {
        this.duckGain.gain.value = target;
      }
    }
  }

  public isAudible(): boolean {
    return (
      !this.globalMuted &&
      this.prefs.enabled &&
      this.prefs.theme !== 'off' &&
      this.prefs.volume > 0.005
    );
  }

  public isUnlocked(): boolean {
    try {
      const raw = Tone.getContext().rawContext;
      return raw.state === 'running';
    } catch {
      return false;
    }
  }

  private applyMasterGain(): void {
    if (!this.masterGain) return;
    const gain = this.isAudible() ? this.prefs.volume * 0.86 : 0;
    try {
      this.masterGain.gain.rampTo(gain, 0.05);
    } catch {
      this.masterGain.gain.value = gain;
    }
  }

  private ensureGraph(): boolean {
    if (typeof window === 'undefined') return false;
    if (this.initialized) return true;
    try {
      const raw = Tone.getContext().rawContext as AudioContext;
      this.limiter = new Tone.Limiter(-1.5).toDestination();
      this.duckGain = new Tone.Gain(this.ducked ? 0.316 : 1.0).connect(this.limiter);
      this.masterGain = new Tone.Gain(this.isAudible() ? this.prefs.volume * 0.86 : 0).connect(
        this.duckGain
      );

      // Attach native AnalyserNode tapped off duckGain for real-time HUD acoustic rail
      try {
        const analyser = raw.createAnalyser();
        analyser.fftSize = 64;
        analyser.smoothingTimeConstant = 0.78;
        const duckNode = (this.duckGain as unknown as { output?: AudioNode }).output;
        if (duckNode && typeof duckNode.connect === 'function') {
          duckNode.connect(analyser);
        }
        this.analyser = analyser;
        this.analyserBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      } catch {
        this.analyser = null;
      }

      // Spatial ice-silver reverb + subtle rhythmic delay send
      this.reverb = new Tone.Reverb({ decay: 1.75, preDelay: 0.018, wet: 0.34 }).connect(
        this.masterGain
      );
      this.delay = new Tone.FeedbackDelay({
        delayTime: 0.19,
        feedback: 0.2,
        wet: 0.14
      }).connect(this.reverb);

      // 1. Lush glassy chord synth (Boot Assembly, Core Online seal, Holo Reveal)
      this.crystalPoly = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: { attack: 0.018, decay: 0.42, sustain: 0.24, release: 1.45 }
      }).connect(this.delay);
      this.crystalPoly.maxPolyphony = 6;
      this.crystalPoly.volume.value = -11;

      // 2. Precision FM crystalline bell (Diagnostic locks, Wake ripple, Memory saved)
      this.bellSynth = new Tone.FMSynth({
        harmonicity: 3.01,
        modulationIndex: 4.5,
        oscillator: { type: 'sine' },
        modulation: { type: 'triangle' },
        envelope: { attack: 0.004, decay: 0.38, sustain: 0.02, release: 0.72 },
        modulationEnvelope: { attack: 0.002, decay: 0.18, sustain: 0.0, release: 0.25 }
      }).connect(this.reverb);
      this.bellSynth.volume.value = -10;

      // 3. Sub-bass impact & gravitational pull (Boot singularity & dock whoosh base)
      this.subSynth = new Tone.MembraneSynth({
        pitchDecay: 0.09,
        octaves: 3.2,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.006, decay: 0.48, sustain: 0.02, release: 0.65 }
      }).connect(this.masterGain);
      this.subSynth.volume.value = -9;

      // 4. Airy filtered silver noise (Whoosh transitions, singularity shimmer, radar sweep)
      this.noiseFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 1100,
        Q: 2.2
      }).connect(this.reverb);
      this.noiseSynth = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.08, decay: 0.28, sustain: 0.08, release: 0.35 }
      }).connect(this.noiseFilter);
      this.noiseSynth.volume.value = -20;

      // 5. Ultra-clean conductive micro-pulse for straight-line circuit subtitles
      this.circuitSynth = new Tone.Synth({
        oscillator: { type: 'sine' },
        envelope: { attack: 0.002, decay: 0.036, sustain: 0, release: 0.028 }
      }).connect(this.masterGain);
      this.circuitSynth.volume.value = -24;

      this.initialized = true;
      void this.preloadCoreBuffers();
      return true;
    } catch {
      return false;
    }
  }

  public async unlock(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    this.ensureGraph();
    try {
      await Tone.start();
      const raw = Tone.getContext().rawContext as AudioContext;
      if (raw.state === 'suspended') {
        await raw.resume();
      }
      this.applyMasterGain();
      return raw.state === 'running';
    } catch {
      return false;
    }
  }

  private activePackUrls(): Record<string, string> {
    return this.prefs.theme === 'crystal_minimal' ? GLASS_URLS : SCIFI_URLS;
  }

  private async preloadCoreBuffers(): Promise<void> {
    const keys = ['hover', 'click', 'select', 'open', 'close', 'send', 'receive', 'notification'];
    const urls = this.activePackUrls();
    for (const k of keys) {
      const url = urls[k];
      if (url) {
        void this.loadBuffer(url);
      }
    }
  }

  private async loadBuffer(url: string): Promise<AudioBuffer | null> {
    const cached = this.bufferCache.get(url);
    if (cached) return cached;
    const inflight = this.loadingBuffers.get(url);
    if (inflight) return inflight;

    const task = (async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const raw = Tone.getContext().rawContext as AudioContext;
        const decoded = await raw.decodeAudioData(arr.slice(0));
        this.bufferCache.set(url, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.loadingBuffers.delete(url);
      }
    })();

    this.loadingBuffers.set(url, task);
    return task;
  }

  private playSampleUrl(url: string, gainMultiplier = 0.72, playbackRate = 1.0): void {
    if (!this.isAudible() || !this.ensureGraph() || !this.masterGain) return;
    if (!this.isUnlocked()) return;
    if (this.activeSources.size >= MAX_POLYPHONY) return;

    const trigger = (buffer: AudioBuffer) => {
      if (!this.isAudible() || !this.masterGain || !this.isUnlocked()) return;
      try {
        const raw = Tone.getContext().rawContext as AudioContext;
        const src = raw.createBufferSource();
        src.buffer = buffer;
        src.playbackRate.value = playbackRate;
        const localGain = raw.createGain();
        localGain.gain.value = gainMultiplier;
        src.connect(localGain);
        const masterInput = (this.masterGain as unknown as { input?: AudioNode }).input;
        if (masterInput && typeof localGain.connect === 'function') {
          localGain.connect(masterInput);
        } else {
          localGain.connect(raw.destination);
        }
        this.activeSources.add(src);
        src.onended = () => {
          this.activeSources.delete(src);
          try {
            src.disconnect();
            localGain.disconnect();
          } catch {
            // ignore cleanup errors
          }
        };
        src.start(0);
      } catch {
        // ignore decode/playback edge cases
      }
    };

    const cached = this.bufferCache.get(url);
    if (cached) {
      trigger(cached);
    } else {
      void this.loadBuffer(url).then((buf) => {
        if (buf) trigger(buf);
      });
    }
  }

  private canFire(key: string, cooldownMs: number): boolean {
    const now = performance.now();
    const prev = this.lastCueMs.get(key) ?? 0;
    if (now - prev < cooldownMs) return false;
    this.lastCueMs.set(key, now);
    return true;
  }

  /** Play any semantic HUD interaction cue */
  public play(cue: SfxCue): void {
    if (!this.isAudible()) return;
    if (this.prefs.theme === 'alerts_only' && !ALERT_ONLY_CUES.has(cue)) return;
    if (!this.ensureGraph()) return;

    // Eager unlock attempt if triggered from user interaction
    if (!this.isUnlocked()) {
      void this.unlock();
      return;
    }

    const urls = this.activePackUrls();
    const now = Tone.now();

    switch (cue) {
      case 'hover':
        if (!this.canFire('hover', 75)) return;
        this.playSampleUrl(urls.hover, 0.24, 1.08);
        return;

      case 'click':
        if (!this.canFire('click', 45)) return;
        this.playSampleUrl(urls.click, 0.48, 1.02);
        return;

      case 'select':
        if (!this.canFire('select', 55)) return;
        this.playSampleUrl(urls.select, 0.52, 1.0);
        return;

      case 'panel_open':
        if (!this.canFire('panel_open', 120)) return;
        this.playSampleUrl(urls.open, 0.56, 1.0);
        this.playSpatialSweep(true);
        return;

      case 'panel_close':
        if (!this.canFire('panel_close', 120)) return;
        this.playSampleUrl(urls.close, 0.48, 0.96);
        this.playSpatialSweep(false);
        return;

      case 'command_expand':
        if (!this.canFire('command_expand', 110)) return;
        this.playSampleUrl(urls.expand, 0.54, 1.06);
        return;

      case 'command_collapse':
        if (!this.canFire('command_collapse', 110)) return;
        this.playSampleUrl(urls.close, 0.42, 1.05);
        return;

      case 'send':
        if (!this.canFire('send', 90)) return;
        this.playSampleUrl(urls.send, 0.58, 1.04);
        return;

      case 'receive':
        if (!this.canFire('receive', 150)) return;
        this.playSampleUrl(urls.receive, 0.5, 1.02);
        return;

      case 'voice_start':
        if (!this.canFire('voice_start', 120)) return;
        this.playSampleUrl(urls.start, 0.62, 1.05);
        return;

      case 'voice_stop':
        if (!this.canFire('voice_stop', 120)) return;
        this.playSampleUrl(urls.stop, 0.54, 1.0);
        return;

      case 'toggle_on':
        if (!this.canFire('toggle', 60)) return;
        this.playSampleUrl(urls.toggleOn, 0.52, 1.04);
        return;

      case 'toggle_off':
        if (!this.canFire('toggle', 60)) return;
        this.playSampleUrl(urls.toggleOff, 0.46, 0.98);
        return;

      case 'holo_reveal':
        if (!this.canFire('holo_reveal', 260)) return;
        this.playSampleUrl(urls.expand, 0.34, 1.15);
        this.bellSynth?.triggerAttackRelease('A5', '16n', now, 0.24);
        this.bellSynth?.triggerAttackRelease('E6', '16n', now + 0.055, 0.18);
        return;

      case 'lightbox_open':
        if (!this.canFire('lightbox', 140)) return;
        this.playSampleUrl(urls.open, 0.52, 1.12);
        this.crystalPoly?.triggerAttackRelease(['D5', 'A5'], '8n', now, 0.22);
        return;

      case 'lightbox_close':
        if (!this.canFire('lightbox', 140)) return;
        this.playSampleUrl(urls.close, 0.44, 0.94);
        return;

      case 'memory_saved':
        if (!this.canFire('memory_saved', 280)) return;
        this.bellSynth?.triggerAttackRelease('A4', '16n', now, 0.34);
        this.bellSynth?.triggerAttackRelease('E5', '16n', now + 0.065, 0.38);
        this.bellSynth?.triggerAttackRelease('A5', '8n', now + 0.13, 0.42);
        return;

      case 'training_done':
        if (!this.canFire('training_done', 350)) return;
        this.playSampleUrl(urls.complete, 0.45, 1.0);
        this.crystalPoly?.triggerAttackRelease(['D5', 'F#5', 'A5', 'D6'], '4n', now + 0.04, 0.3);
        return;

      case 'reminder':
        if (!this.canFire('reminder', 350)) return;
        this.playSampleUrl(urls.notification, 0.62, 1.0);
        this.bellSynth?.triggerAttackRelease('E5', '16n', now + 0.03, 0.32);
        this.bellSynth?.triggerAttackRelease('B5', '8n', now + 0.12, 0.35);
        return;

      case 'warning':
        if (!this.canFire('warning', 220)) return;
        this.playSampleUrl(urls.warning, 0.56, 1.0);
        return;

      case 'error':
        if (!this.canFire('error', 220)) return;
        this.playSampleUrl(urls.error, 0.56, 0.96);
        return;

      case 'globe_wake':
        if (!this.canFire('globe_wake', 240)) return;
        this.subSynth?.triggerAttackRelease('D2', '8n', now, 0.45);
        this.crystalPoly?.triggerAttackRelease(['D4', 'A4', 'E5', 'F#5'], '4n', now + 0.02, 0.36);
        this.bellSynth?.triggerAttackRelease('A5', '8n', now + 0.06, 0.38);
        return;

      case 'globe_dock':
        if (!this.canFire('globe_dock', 180)) return;
        this.playSpatialSweep(true);
        return;

      case 'globe_undock':
        if (!this.canFire('globe_undock', 180)) return;
        this.playSpatialSweep(false);
        return;
    }
  }

  private playSpatialSweep(inward: boolean): void {
    if (!this.noiseFilter || !this.noiseSynth) return;
    try {
      const now = Tone.now();
      this.noiseFilter.frequency.cancelScheduledValues(now);
      this.noiseFilter.frequency.setValueAtTime(inward ? 480 : 1850, now);
      this.noiseFilter.frequency.exponentialRampToValueAtTime(inward ? 1920 : 520, now + 0.24);
      this.noiseSynth.triggerAttackRelease('8n', now, 0.34);
    } catch {
      // ignore scheduling edge cases
    }
  }

  /** Delicate conductive optical impulse synced to straight-line circuit subtitle beams */
  public playCircuitGlyphPulse(charIndex: number): void {
    if (!this.isAudible() || this.prefs.theme === 'alerts_only') return;
    if (!this.ensureGraph() || !this.isUnlocked() || !this.circuitSynth) return;
    const nowMs = performance.now();
    // Cap at ~12.5 Hz so fast lines shimmer like flowing light without buzzing
    if (nowMs - this.lastCircuitMs < 80) return;
    this.lastCircuitMs = nowMs;

    const note = CIRCUIT_NOTES[Math.abs(charIndex) % CIRCUIT_NOTES.length];
    const vel = this.prefs.theme === 'crystal_minimal' ? 0.16 : 0.26;
    try {
      this.circuitSynth.triggerAttackRelease(note, '64n', Tone.now(), vel);
    } catch {
      // ignore
    }
  }

  /** Subtle seamless processing loop while thinking (stops immediately on reply or TTS) */
  public setProcessingLoop(active: boolean): void {
    if (!active || !this.isAudible() || this.ducked || this.prefs.theme === 'alerts_only') {
      this.stopProcessingLoop();
      return;
    }
    if (this.processingLoopSource || !this.ensureGraph() || !this.isUnlocked()) return;

    const url = SCIFI_URLS.processing;
    void this.loadBuffer(url).then((buf) => {
      if (!buf || this.processingLoopSource || !this.isAudible() || this.ducked) return;
      try {
        const raw = Tone.getContext().rawContext as AudioContext;
        const src = raw.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const g = raw.createGain();
        g.gain.setValueAtTime(0.001, raw.currentTime);
        g.gain.linearRampToValueAtTime(0.14, raw.currentTime + 0.35);
        src.connect(g);
        const masterInput = (this.masterGain as unknown as { input?: AudioNode }).input;
        if (masterInput) g.connect(masterInput);
        else g.connect(raw.destination);
        src.start(0);
        this.processingLoopSource = src;
        this.processingLoopGain = g;
      } catch {
        // ignore loop start error
      }
    });
  }

  public stopProcessingLoop(): void {
    const src = this.processingLoopSource;
    const g = this.processingLoopGain;
    this.processingLoopSource = null;
    this.processingLoopGain = null;
    if (!src) return;
    try {
      const raw = Tone.getContext().rawContext as AudioContext;
      if (g) {
        g.gain.cancelScheduledValues(raw.currentTime);
        g.gain.setValueAtTime(g.gain.value, raw.currentTime);
        g.gain.linearRampToValueAtTime(0.0001, raw.currentTime + 0.16);
      }
      window.setTimeout(() => {
        try {
          src.stop();
          src.disconnect();
          g?.disconnect();
        } catch {
          // ignore
        }
      }, 190);
    } catch {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
  }

  /* =====================================================================
   * 6.45s 4-Act Cinematic Boot Ritual Acoustic Choreography
   * Precisely aligned with bootChoreography.ts timestamps:
   *   0.00s–0.85s  Act I   Singularity collapse & 0.78s flash bloom
   *   0.85s–2.55s  Act I.5 Core assembly + astrolabe ticks + glassy pad
   *   2.55s–5.65s  Act II  Radar sweep + 6 diagnostic stations (0.38s step)
   *   5.65s–6.45s  Act III DONGCHEN // CORE ONLINE harmonic seal
   * ===================================================================== */

  public stopBootSequence(): void {
    for (const id of this.bootTimers) {
      window.clearTimeout(id);
    }
    this.bootTimers = [];
  }

  public startBootActSingularity(): void {
    this.stopBootSequence();
    if (!this.isAudible()) return;
    void this.unlock().then((ready) => {
      if (!ready || !this.isAudible()) return;
      try {
        const now = Tone.now();
        // Gravitational air pull converging inward (0.00s -> 0.76s)
        if (this.noiseFilter && this.noiseSynth) {
          this.noiseFilter.frequency.cancelScheduledValues(now);
          this.noiseFilter.frequency.setValueAtTime(220, now);
          this.noiseFilter.frequency.exponentialRampToValueAtTime(2400, now + 0.74);
          this.noiseSynth.triggerAttackRelease(0.72, now, 0.42);
        }
        // Sub-harmonic implosion rumble
        this.subSynth?.triggerAttackRelease('A1', '4n', now + 0.04, 0.36);

        // 0.76s Singularity supernova flash impact + crystalline overtone bloom
        const tFlash = window.setTimeout(() => {
          if (!this.isAudible() || !this.isUnlocked()) return;
          const t = Tone.now();
          this.subSynth?.triggerAttackRelease('D2', '2n', t, 0.68);
          this.crystalPoly?.triggerAttackRelease(['D4', 'A4', 'E5'], '2n', t + 0.01, 0.38);
          this.bellSynth?.triggerAttackRelease('D6', '8n', t + 0.015, 0.34);
        }, 760);
        this.bootTimers.push(tFlash);
      } catch {
        // ignore
      }
    });
  }

  public playBootActAssembly(): void {
    if (!this.isAudible() || !this.ensureGraph() || !this.isUnlocked()) return;
    try {
      const now = Tone.now();
      // Shimmering D-Lydian glassy chord blooming as 2.5D globe casts itself
      this.crystalPoly?.triggerAttackRelease(['D4', 'A4', 'E5', 'F#5'], '1n', now, 0.32);

      // Six precision astrolabe vernier micro-ticks decelerating smoothly
      const offsets = [0.08, 0.2, 0.35, 0.54, 0.78, 1.08];
      offsets.forEach((sec, idx) => {
        const note = idx % 2 === 0 ? 'A5' : 'D6';
        this.circuitSynth?.triggerAttackRelease(note, '64n', now + sec, 0.24 - idx * 0.02);
      });
    } catch {
      // ignore
    }
  }

  public playBootRadarStart(): void {
    if (!this.isAudible() || !this.ensureGraph() || !this.isUnlocked()) return;
    try {
      const now = Tone.now();
      if (this.noiseFilter && this.noiseSynth) {
        this.noiseFilter.frequency.cancelScheduledValues(now);
        this.noiseFilter.frequency.setValueAtTime(700, now);
        this.noiseFilter.frequency.exponentialRampToValueAtTime(1650, now + 0.45);
        this.noiseSynth.triggerAttackRelease(0.42, now, 0.24);
      }
      this.bellSynth?.triggerAttackRelease('A4', '8n', now, 0.25);
    } catch {
      // ignore
    }
  }

  public playBootStationLock(
    index: number,
    status: 'ok' | 'warn' | 'error'
  ): void {
    if (!this.isAudible() || !this.ensureGraph() || !this.isUnlocked()) return;
    try {
      const now = Tone.now();
      const baseNote = LYDIAN_STATIONS[Math.min(LYDIAN_STATIONS.length - 1, Math.max(0, index))];
      if (status === 'error') {
        this.playSampleUrl(SCIFI_URLS.error, 0.38, 1.0);
        this.bellSynth?.triggerAttackRelease('F4', '16n', now, 0.3);
        this.bellSynth?.triggerAttackRelease('C4', '16n', now + 0.08, 0.28);
      } else if (status === 'warn') {
        this.playSampleUrl(SCIFI_URLS.warning, 0.34, 1.05);
        this.bellSynth?.triggerAttackRelease('G4', '16n', now, 0.28);
        this.bellSynth?.triggerAttackRelease('C5', '16n', now + 0.07, 0.26);
      } else {
        this.playSampleUrl(SCIFI_URLS.lock, 0.26, 0.96 + index * 0.035);
        this.bellSynth?.triggerAttackRelease(baseNote, '16n', now, 0.34);
      }
    } catch {
      // ignore
    }
  }

  public playBootCoreOnline(): void {
    if (!this.isAudible() || !this.ensureGraph() || !this.isUnlocked()) return;
    try {
      const now = Tone.now();
      this.subSynth?.triggerAttackRelease('D2', '2n', now, 0.52);
      this.crystalPoly?.triggerAttackRelease(
        ['D4', 'A4', 'E5', 'F#5', 'C#6'],
        '1n',
        now + 0.02,
        0.44
      );
      this.bellSynth?.triggerAttackRelease('D6', '4n', now + 0.09, 0.38);
      this.bellSynth?.triggerAttackRelease('A5', '4n', now + 0.18, 0.28);
    } catch {
      // ignore
    }
  }

  /** Normalized live spectrum bars [0..1] for the left subtitle acoustic rail */
  public sampleSpectrumBars(count: number, speakingFallback = false): number[] {
    const bars = new Array<number>(count).fill(0);
    let hasLiveEnergy = false;

    if (this.analyser && this.analyserBins && this.isUnlocked()) {
      try {
        this.analyser.getByteFrequencyData(this.analyserBins);
        const usable = Math.min(this.analyserBins.length, 24);
        const step = Math.max(1, Math.floor(usable / count));
        for (let i = 0; i < count; i++) {
          let sum = 0;
          for (let j = 0; j < step; j++) {
            sum += this.analyserBins[Math.min(usable - 1, i * step + j)] ?? 0;
          }
          const v = Math.min(1, (sum / (step * 255)) * 1.65);
          bars[i] = v;
          if (v > 0.035) hasLiveEnergy = true;
        }
      } catch {
        hasLiveEnergy = false;
      }
    }

    if (!hasLiveEnergy && speakingFallback) {
      const t = performance.now() * 0.0085;
      for (let i = 0; i < count; i++) {
        const wave =
          0.34 +
          0.32 * Math.sin(t + i * 1.15) +
          0.24 * Math.cos(t * 1.7 - i * 0.85);
        bars[i] = Math.max(0.12, Math.min(0.95, wave));
      }
    }
    return bars;
  }
}

export const soundEngine = new DongchenSoundEngine();
