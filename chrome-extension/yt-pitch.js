(() => {
  const BUFFER_SIZE = 2048;

  let ktTabActive = false;
  let isEnabled = false;
  let currentPitch = 0;

  let audioCtx = null;
  let dryGain = null;
  let wetGain = null;
  let pitchNode = null;
  let engineType = null; // 'worklet' | 'script' | null
  let scriptSoundTouch = null;
  let initPromise = null;
  let gestureListenersAttached = false;
  let observerStarted = false;

  const hookedVideos = new WeakMap();
  const observedVideos = new WeakSet();

  function clampPitch(n) {
    return Math.max(-6, Math.min(6, Math.round(Number(n) || 0)));
  }

  function sendStatus(extra = {}) {
    const video = findVideo();
    try {
      chrome.runtime.sendMessage({
        type: 'KT_YT_STATUS',
        ready: Boolean(video),
        hooked: Boolean(video && hookedVideos.has(video)),
        engine: engineType || '',
        needsGesture: Boolean(extra.needsGesture),
        error: extra.error || '',
      }).catch(() => {});
    } catch {
      // Ignore invalidated extension context
    }
  }

  function findVideo() {
    return document.querySelector('video');
  }

  function attachGestureRetry(video) {
    if (gestureListenersAttached) return;
    gestureListenersAttached = true;

    const retry = () => {
      if (!ktTabActive || !isEnabled) return;
      ensureAudioGraph(findVideo() || video).then((ok) => {
        if (ok) applyParams();
      });
    };

    document.addEventListener('pointerdown', retry, { capture: true, passive: true });
    document.addEventListener('keydown', retry, { capture: true, passive: true });
  }

  function watchVideoPlayback(video) {
    if (!video || observedVideos.has(video)) return;
    observedVideos.add(video);

    const onPlay = () => {
      if (!ktTabActive || !isEnabled) return;
      if (currentPitch !== 0 || !hookedVideos.has(video)) {
        ensureAudioGraph(video).then((ok) => {
          if (ok) applyParams();
        });
      } else if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }
    };

    video.addEventListener('play', onPlay);
    video.addEventListener('playing', onPlay);
  }

  function createScriptProcessorPitchNode(ctx) {
    const SoundTouchCtor = globalThis.KaraokeSoundTouch;
    if (typeof SoundTouchCtor !== 'function') {
      throw new Error('SoundTouch core missing');
    }

    const st = new SoundTouchCtor({ sampleRate: ctx.sampleRate });
    st.pitch = 2 ** (currentPitch / 12);

    const inInterleaved = new Float32Array(BUFFER_SIZE * 2);
    const outInterleaved = new Float32Array(BUFFER_SIZE * 2);
    const node = ctx.createScriptProcessor(BUFFER_SIZE, 2, 2);

    node.onaudioprocess = (event) => {
      const inL = event.inputBuffer.getChannelData(0);
      const inR = event.inputBuffer.numberOfChannels > 1 ? event.inputBuffer.getChannelData(1) : inL;
      const outL = event.outputBuffer.getChannelData(0);
      const outR = event.outputBuffer.getChannelData(1);

      if (!isEnabled || currentPitch === 0) {
        outL.fill(0);
        outR.fill(0);
        return;
      }

      const frames = inL.length;
      for (let i = 0; i < frames; i++) {
        inInterleaved[i * 2] = inL[i];
        inInterleaved[i * 2 + 1] = inR[i];
      }

      st.pitch = 2 ** (currentPitch / 12);
      st.inputBuffer.putSamples(inInterleaved, 0, frames);
      st.process();

      const available = st.outputBuffer.frameCount;
      const toExtract = Math.min(available, frames);
      if (toExtract > 0) {
        st.outputBuffer.extract(outInterleaved, 0, toExtract);
        st.outputBuffer.receive(toExtract);
        for (let i = 0; i < toExtract; i++) {
          const l = outInterleaved[i * 2];
          const r = outInterleaved[i * 2 + 1];
          outL[i] = Number.isFinite(l) ? l : 0;
          outR[i] = Number.isFinite(r) ? r : 0;
        }
      }
      for (let i = toExtract; i < frames; i++) {
        outL[i] = 0;
        outR[i] = 0;
      }
    };

    scriptSoundTouch = st;
    engineType = 'script';
    return node;
  }

  async function initGraphNodes(ctx) {
    if (dryGain && wetGain && pitchNode) return;

    dryGain = ctx.createGain();
    wetGain = ctx.createGain();
    dryGain.gain.value = 1;
    wetGain.gain.value = 0;

    try {
      const workletUrl = chrome.runtime.getURL('soundtouch-processor.js');
      await ctx.audioWorklet.addModule(workletUrl);
      pitchNode = new AudioWorkletNode(ctx, 'soundtouch-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      engineType = 'worklet';
    } catch {
      pitchNode = createScriptProcessorPitchNode(ctx);
    }

    dryGain.connect(ctx.destination);
    pitchNode.connect(wetGain);
    wetGain.connect(ctx.destination);
  }

  async function ensureAudioGraph(video) {
    if (!ktTabActive || !video) return false;
    watchVideoPlayback(video);

    if (video.mediaKeys) {
      sendStatus({ error: 'drm' });
      return false;
    }

    if (initPromise) return initPromise;

    initPromise = (async () => {
      try {
        if (!audioCtx) {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          if (!Ctx) {
            sendStatus({ error: 'unsupported' });
            return false;
          }
          audioCtx = new Ctx();
        }

        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }

        // Never hijack createMediaElementSource while AudioContext is suspended (would silence video)
        if (audioCtx.state !== 'running') {
          attachGestureRetry(video);
          sendStatus({ needsGesture: true });
          return false;
        }

        await initGraphNodes(audioCtx);

        if (!hookedVideos.has(video)) {
          const source = audioCtx.createMediaElementSource(video);
          source.connect(dryGain);
          source.connect(pitchNode);
          hookedVideos.set(video, source);
        }

        sendStatus({ needsGesture: false });
        return true;
      } catch (err) {
        sendStatus({ error: err?.message || 'audio_init_failed' });
        return false;
      } finally {
        initPromise = null;
      }
    })();

    return initPromise;
  }

  function applyParams() {
    const useWet = ktTabActive && isEnabled && currentPitch !== 0;

    if (audioCtx && dryGain && wetGain) {
      if (audioCtx.state === 'suspended' && ktTabActive && isEnabled) {
        audioCtx.resume().catch(() => {});
      }
      const now = audioCtx.currentTime;
      if (engineType === 'worklet' && pitchNode?.parameters) {
        pitchNode.parameters.get('pitch')?.setValueAtTime(1.0, now);
        pitchNode.parameters.get('playbackRate')?.setValueAtTime(1.0, now);
        pitchNode.parameters.get('pitchSemitones')?.setValueAtTime(useWet ? currentPitch : 0, now);
      } else if (engineType === 'script' && scriptSoundTouch) {
        scriptSoundTouch.pitch = useWet ? 2 ** (currentPitch / 12) : 1.0;
        if (!useWet) {
          scriptSoundTouch.clear?.();
        }
      }

      const activeWet = useWet && audioCtx.state === 'running';
      dryGain.gain.cancelScheduledValues(now);
      wetGain.gain.cancelScheduledValues(now);
      dryGain.gain.setTargetAtTime(activeWet ? 0.0 : 1.0, now, 0.015);
      wetGain.gain.setTargetAtTime(activeWet ? 1.0 : 0.0, now, 0.015);
    }

    const video = findVideo();
    if (video) {
      watchVideoPlayback(video);
      if (ktTabActive && isEnabled && (currentPitch !== 0 || !video.paused) && !hookedVideos.has(video)) {
        ensureAudioGraph(video).then((ok) => {
          if (ok) applyParams();
        });
      }
    }
  }

  function handleStateUpdate(state) {
    if (!state || typeof state !== 'object') return;
    ktTabActive = true;
    isEnabled = Boolean(state.enabled);
    currentPitch = clampPitch(state.pitchSemitones);
    applyParams();
    sendStatus({ needsGesture: Boolean(audioCtx && audioCtx.state !== 'running') });
  }

  function startObserver() {
    if (observerStarted) return;
    observerStarted = true;
    const observer = new MutationObserver(() => {
      if (!ktTabActive) return;
      const video = findVideo();
      if (video) {
        watchVideoPlayback(video);
        if (isEnabled && currentPitch !== 0 && !hookedVideos.has(video)) {
          ensureAudioGraph(video).then((ok) => {
            if (ok) applyParams();
          });
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'KT_APPLY_STATE') {
      handleStateUpdate(msg);
    }
  });

  startObserver();
  const initialVideo = findVideo();
  if (initialVideo) watchVideoPlayback(initialVideo);

  try {
    chrome.runtime.sendMessage({ type: 'KT_YT_READY' }, (initialState) => {
      if (chrome.runtime.lastError) return;
      if (initialState) handleStateUpdate(initialState);
    });
  } catch {
    // Extension reloaded
  }
})();
