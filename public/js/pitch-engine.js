const PROCESSOR_NAME = 'soundtouch-processor';
const WORKLET_URL = '/vendor/soundtouch-processor.js';
const CORE_URL = '/vendor/soundtouch-core/SoundTouch.js';

export class PitchEngine {
  constructor() {
    this.audioCtx = null;
    this.source = null;
    this.dryGain = null;
    this.wetGain = null;
    this.masterGain = null;
    this.pitchNode = null;
    this.soundTouch = null;
    this.mode = 'uninitialized'; // 'worklet' | 'script-processor' | 'bypass'
    this.semitones = 0;
    this.volume = 85;
    this.isMuted = false;
    this._initialized = false;
  }

  async init(videoElement) {
    if (this._initialized) {
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      return this.mode;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      this.mode = 'bypass';
      this._initialized = true;
      return this.mode;
    }

    const ctx = new AudioCtx();
    this.audioCtx = ctx;
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    // Keep element at full gain so masterGain controls volume smoothly
    videoElement.volume = 1.0;
    videoElement.muted = false;

    const source = ctx.createMediaElementSource(videoElement);
    const dryGain = ctx.createGain();
    const wetGain = ctx.createGain();
    const masterGain = ctx.createGain();

    dryGain.gain.value = 1.0;
    wetGain.gain.value = 0.0;
    masterGain.gain.value = this.isMuted ? 0 : this.volume / 100;

    source.connect(dryGain);
    dryGain.connect(masterGain);
    masterGain.connect(ctx.destination);

    this.source = source;
    this.dryGain = dryGain;
    this.wetGain = wetGain;
    this.masterGain = masterGain;

    // 1. Preferred: AudioWorklet (secure context: HTTPS Tunnel or localhost)
    if (window.isSecureContext && ctx.audioWorklet) {
      try {
        await ctx.audioWorklet.addModule(WORKLET_URL);
        const node = new AudioWorkletNode(ctx, PROCESSOR_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        source.connect(node);
        node.connect(wetGain);
        wetGain.connect(masterGain);
        this.pitchNode = node;
        this.mode = 'worklet';
        this._initialized = true;
        this.setPitchSemitones(this.semitones);
        return this.mode;
      } catch (err) {
        console.warn('[PitchEngine] AudioWorklet init failed, trying ScriptProcessor fallback:', err);
      }
    }

    // 2. Fallback: ScriptProcessorNode + @soundtouchjs/core (plain LAN HTTP)
    if (typeof ctx.createScriptProcessor === 'function') {
      try {
        const mod = await import(CORE_URL);
        const SoundTouchCtor = mod.default || mod.SoundTouch;
        const st = new SoundTouchCtor();
        st.pitchSemitones = this.semitones;
        st.tempo = 1.0;

        const bufferSize = 4096;
        const scriptNode = ctx.createScriptProcessor(bufferSize, 2, 2);
        const interleavedIn = new Float32Array(bufferSize * 2);
        const interleavedOut = new Float32Array(bufferSize * 2);

        scriptNode.onaudioprocess = (event) => {
          const inL = event.inputBuffer.getChannelData(0);
          const inR = event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : inL;
          const outL = event.outputBuffer.getChannelData(0);
          const outR = event.outputBuffer.getChannelData(1);
          const len = inL.length;

          if (this.semitones === 0) {
            outL.set(inL);
            outR.set(inR);
            return;
          }

          for (let i = 0; i < len; i++) {
            interleavedIn[i * 2] = inL[i];
            interleavedIn[i * 2 + 1] = inR[i];
          }
          st.inputBuffer.putSamples(interleavedIn, 0, len);
          st.process();

          const available = st.outputBuffer.frameCount;
          const toRead = Math.min(len, available);
          if (toRead > 0) {
            st.outputBuffer.extract(interleavedOut, 0, toRead);
            st.outputBuffer.receive(toRead);
            for (let i = 0; i < toRead; i++) {
              outL[i] = interleavedOut[i * 2];
              outR[i] = interleavedOut[i * 2 + 1];
            }
          }
          for (let i = toRead; i < len; i++) {
            outL[i] = 0;
            outR[i] = 0;
          }
        };

        source.connect(scriptNode);
        scriptNode.connect(wetGain);
        wetGain.connect(masterGain);
        this.soundTouch = st;
        this.pitchNode = scriptNode;
        this.mode = 'script-processor';
        this._initialized = true;
        this.setPitchSemitones(this.semitones);
        return this.mode;
      } catch (err) {
        console.warn('[PitchEngine] ScriptProcessor fallback failed, running in bypass mode:', err);
      }
    }

    this.mode = 'bypass';
    this._initialized = true;
    return this.mode;
  }

  async resume() {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
  }

  setPitchSemitones(value) {
    const clamped = Math.max(-6, Math.min(6, Math.round(Number(value) || 0)));
    this.semitones = clamped;

    if (!this._initialized || !this.audioCtx) return clamped;

    const now = this.audioCtx.currentTime;
    const rampSec = 0.03;

    if (this.mode === 'worklet' && this.pitchNode) {
      const semiParam = this.pitchNode.parameters.get('pitchSemitones');
      const pitchParam = this.pitchNode.parameters.get('pitch');
      const rateParam = this.pitchNode.parameters.get('playbackRate');
      if (pitchParam) pitchParam.setValueAtTime(1.0, now);
      if (rateParam) rateParam.setValueAtTime(1.0, now);
      if (semiParam) semiParam.setValueAtTime(clamped, now);
    } else if (this.mode === 'script-processor' && this.soundTouch) {
      this.soundTouch.pitchSemitones = clamped;
    }

    if (this.dryGain && this.wetGain) {
      const useWet = clamped !== 0 && this.mode !== 'bypass';
      this.dryGain.gain.cancelScheduledValues(now);
      this.wetGain.gain.cancelScheduledValues(now);
      this.dryGain.gain.setTargetAtTime(useWet ? 0.0 : 1.0, now, rampSec / 3);
      this.wetGain.gain.setTargetAtTime(useWet ? 1.0 : 0.0, now, rampSec / 3);
    }
    return clamped;
  }

  setVolume(percent, isMuted = false) {
    const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
    this.volume = clamped;
    this.isMuted = Boolean(isMuted);
    if (!this.audioCtx || !this.masterGain) return;
    const target = this.isMuted ? 0 : clamped / 100;
    const now = this.audioCtx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(target, now, 0.02);
  }
}
