import {
  watchAuthState,
  signInWithGoogle,
  joinRoom,
  subscribeRoom,
  updateRoomPlayback,
  isValidRoomId,
  extractRoomIdFromLocation,
} from './firebase-client.js';

const PROCESSOR_NAME = 'soundtouch-processor';
const WORKLET_URL = '/vendor/soundtouch-processor.js';

const bridgeStatus = document.getElementById('bridge-status');
const bridgeKey = document.getElementById('bridge-key');
const bridgeRoom = document.getElementById('bridge-room');
const btnBridgeDown = document.getElementById('btn-bridge-down');
const btnBridgeReset = document.getElementById('btn-bridge-reset');
const btnBridgeUp = document.getElementById('btn-bridge-up');
const audioMeterWrap = document.getElementById('audio-meter-wrap');
const audioMeterLabel = document.getElementById('audio-meter-label');
const audioMeterFill = document.getElementById('audio-meter-fill');
const bridgeWarning = document.getElementById('bridge-warning');
const btnAuth = document.getElementById('btn-auth');
const authFallback = document.getElementById('auth-fallback');
const btnCapture = document.getElementById('btn-capture');
const btnStop = document.getElementById('btn-stop');

const roomId = extractRoomIdFromLocation();
bridgeRoom.textContent = roomId || '----';
if (isValidRoomId(roomId) && window.location.pathname !== `/p/${roomId}`) {
  window.history.replaceState({}, '', `/p/${encodeURIComponent(roomId)}`);
}

let currentUser = null;
let roomJoined = false;
let roomUnsub = null;
let bridgeChannel = null;
let capturedStream = null;
let audioOnlyStream = null;
let silentSinkEl = null;
let audioCtx = null;
let dryGain = null;
let wetGain = null;
let masterGain = null;
let analyser = null;
let workletNode = null;
let meterTimer = null;
let heartbeatTimer = null;
let lastWorkletRms = 0;
let localAudioSuppressed = true;
let currentPitch = 0;
let currentVolume = 85;
let currentMuted = false;
let lastPlayback = null;

function formatKey(n) {
  return n > 0 ? `+${n}` : String(n);
}

function clampPitch(n) {
  return Math.max(-6, Math.min(6, Math.round(Number(n) || 0)));
}

function setKeyControlsEnabled(enabled) {
  btnBridgeDown.disabled = !enabled;
  btnBridgeReset.disabled = !enabled;
  btnBridgeUp.disabled = !enabled;
}

function postBridgeMessage(payload) {
  try {
    bridgeChannel?.postMessage(payload);
  } catch {
    // Ignore closed channel errors
  }
}

function showWarning(message) {
  if (!message) {
    bridgeWarning.textContent = '';
    bridgeWarning.classList.add('hidden');
    return;
  }
  bridgeWarning.textContent = message;
  bridgeWarning.classList.remove('hidden');
}

function applyAudioParams() {
  const clamped = clampPitch(currentPitch);
  currentPitch = clamped;
  bridgeKey.textContent = formatKey(clamped);
  bridgeKey.classList.toggle('shifted', clamped !== 0);
  if (!audioCtx || !dryGain || !wetGain || !masterGain) return;
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  const now = audioCtx.currentTime;
  if (workletNode) {
    workletNode.parameters.get('pitch')?.setValueAtTime(1.0, now);
    workletNode.parameters.get('playbackRate')?.setValueAtTime(1.0, now);
    workletNode.parameters.get('pitchSemitones')?.setValueAtTime(clamped, now);
  }
  const useWet = clamped !== 0 && Boolean(workletNode);
  dryGain.gain.cancelScheduledValues(now);
  wetGain.gain.cancelScheduledValues(now);
  dryGain.gain.setTargetAtTime(useWet ? 0.0 : 1.0, now, 0.015);
  wetGain.gain.setTargetAtTime(useWet ? 1.0 : 0.0, now, 0.015);

  masterGain.gain.cancelScheduledValues(now);
  masterGain.gain.setTargetAtTime(currentMuted ? 0 : currentVolume / 100, now, 0.02);
}

function clearTimers() {
  if (meterTimer) {
    clearInterval(meterTimer);
    meterTimer = null;
  }
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

function cleanupSilentSink() {
  if (silentSinkEl) {
    try {
      silentSinkEl.pause();
      silentSinkEl.srcObject = null;
    } catch {
      // Ignore cleanup errors
    }
    silentSinkEl = null;
  }
}

async function stopBridge(notifyRoom = true) {
  clearTimers();
  cleanupSilentSink();
  if (capturedStream) {
    capturedStream.getTracks().forEach((t) => t.stop());
    capturedStream = null;
  }
  if (audioOnlyStream) {
    audioOnlyStream.getTracks().forEach((t) => t.stop());
    audioOnlyStream = null;
  }
  if (audioCtx) {
    const closing = audioCtx;
    audioCtx = null;
    dryGain = null;
    wetGain = null;
    masterGain = null;
    analyser = null;
    workletNode = null;
    await closing.close().catch(() => {});
  }
  lastWorkletRms = 0;
  localAudioSuppressed = true;
  audioMeterFill.style.width = '0%';
  audioMeterLabel.textContent = 'รอเสียงจากแท็บจอทีวี';
  audioMeterLabel.style.color = '';
  audioMeterWrap.classList.add('hidden');
  showWarning('');
  btnCapture.classList.remove('hidden');
  btnStop.classList.add('hidden');
  bridgeStatus.textContent = 'หยุดเชื่อมเสียงแล้ว กดเลือกแท็บเพื่อเริ่มใหม่';
  postBridgeMessage({ type: 'bridge-stopped', active: false });
  if (notifyRoom && currentUser && isValidRoomId(roomId)) {
    updateRoomPlayback(roomId, { pitchBridgeActive: false }, lastPlayback).catch(() => {});
  }
}

async function setLocalAndRemotePitch(nextPitch) {
  const clamped = clampPitch(nextPitch);
  currentPitch = clamped;
  if (lastPlayback) {
    lastPlayback = { ...lastPlayback, pitchSemitones: clamped };
  }
  applyAudioParams();
  if (currentUser && roomJoined && isValidRoomId(roomId)) {
    try {
      await updateRoomPlayback(roomId, { pitchSemitones: clamped }, lastPlayback);
    } catch {
      showWarning('ส่งค่าคีย์ไม่สำเร็จ ลองกดอีกครั้ง');
    }
  }
}

function startAudioMeter() {
  if (!analyser) return;
  const buf = new Uint8Array(analyser.fftSize);
  meterTimer = setInterval(() => {
    if (!analyser) return;
    analyser.getByteTimeDomainData(buf);
    let sumSq = 0;
    for (let i = 0; i < buf.length; i++) {
      const centered = (buf[i] - 128) / 128;
      sumSq += centered * centered;
    }
    const rms = Math.max(Math.sqrt(sumSq / buf.length), lastWorkletRms);
    const pct = Math.min(100, Math.round(rms * 320));
    audioMeterFill.style.width = `${pct}%`;
    if (pct > 3) {
      audioMeterLabel.textContent = `กำลังรับเสียง (${pct}%)`;
      audioMeterLabel.style.color = 'var(--accent-ok)';
    } else {
      audioMeterLabel.textContent = 'รอเสียงจากแท็บจอทีวี';
      audioMeterLabel.style.color = 'var(--text-muted)';
    }
  }, 200);
}

async function startCapture() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    bridgeStatus.textContent = 'เบราว์เซอร์นี้ไม่รองรับ ใช้ Chrome หรือ Edge บนคอม';
    return;
  }
  if (!window.isSecureContext) {
    bridgeStatus.textContent = 'ต้องเปิดผ่าน HTTPS หรือ localhost';
    return;
  }

  if (capturedStream) {
    await stopBridge(false);
  }

  let ctx = null;
  let stream = null;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume().catch(() => {});

    const displayOptions = {
      video: { displaySurface: 'browser' },
      audio: {
        suppressLocalAudioPlayback: true,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      preferCurrentTab: false,
      selfBrowserSurface: 'exclude',
      surfaceSwitching: 'include',
      systemAudio: 'exclude',
      monitorTypeSurfaces: 'exclude',
    };

    let controller = null;
    if (typeof window.CaptureController === 'function') {
      try {
        controller = new window.CaptureController();
        displayOptions.controller = controller;
      } catch {
        controller = null;
      }
    }

    stream = await navigator.mediaDevices.getDisplayMedia(displayOptions);

    if (controller?.setFocusBehavior) {
      try {
        controller.setFocusBehavior('focus-captured-surface');
      } catch {
        // Ignore unsupported surface focus changes
      }
    }

    const videoTracks = stream.getVideoTracks();
    const displaySurface = videoTracks[0]?.getSettings?.().displaySurface || '';
    for (const t of videoTracks) {
      t.stop();
      stream.removeTrack(t);
    }

    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close().catch(() => {});
      bridgeStatus.textContent = 'กรุณาติ๊ก "แชร์เสียงแท็บ" แล้วลองอีกครั้ง';
      return;
    }

    const audioSettings = audioTracks[0].getSettings?.() || {};
    localAudioSuppressed = audioSettings.suppressLocalAudioPlayback !== false
      && (!displaySurface || displaySurface === 'browser');

    capturedStream = stream;
    audioOnlyStream = new MediaStream(audioTracks);
    audioCtx = ctx;

    const sink = new Audio();
    sink.muted = true;
    sink.srcObject = audioOnlyStream;
    silentSinkEl = sink;
    sink.play().catch(() => {});

    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    await ctx.audioWorklet.addModule(WORKLET_URL);
    const source = ctx.createMediaStreamSource(audioOnlyStream);
    const node = new AudioWorkletNode(ctx, PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    node.port.onmessage = (event) => {
      if (event.data?.type === 'metrics' && Number.isFinite(event.data.outputRms)) {
        lastWorkletRms = event.data.outputRms;
      }
    };

    dryGain = ctx.createGain();
    wetGain = ctx.createGain();
    masterGain = ctx.createGain();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 256;

    const clamped = clampPitch(currentPitch);
    const now = ctx.currentTime;
    const useWet = clamped !== 0;
    node.parameters.get('pitch')?.setValueAtTime(1.0, now);
    node.parameters.get('playbackRate')?.setValueAtTime(1.0, now);
    node.parameters.get('pitchSemitones')?.setValueAtTime(clamped, now);
    dryGain.gain.setValueAtTime(useWet ? 0.0 : 1.0, now);
    wetGain.gain.setValueAtTime(useWet ? 1.0 : 0.0, now);
    masterGain.gain.setValueAtTime(currentMuted ? 0 : currentVolume / 100, now);

    source.connect(dryGain);
    dryGain.connect(masterGain);
    source.connect(node);
    node.connect(wetGain);
    wetGain.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);
    workletNode = node;

    applyAudioParams();

    audioTracks[0].addEventListener('ended', () => {
      stopBridge(true);
    });

    if (!localAudioSuppressed) {
      showWarning('อาจไม่ได้เลือกแท็บ Chrome เสียงต้นฉบับอาจดังซ้อน กดหยุดแล้วเลือกแท็บจอทีวีใหม่');
    } else {
      showWarning('');
    }

    audioMeterWrap.classList.remove('hidden');
    startAudioMeter();

    btnCapture.classList.add('hidden');
    btnStop.classList.remove('hidden');
    bridgeStatus.textContent = 'เชื่อมเสียงแล้ว เปิดหน้าต่างนี้ไว้ด้านหลังได้เลย';

    postBridgeMessage({
      type: 'bridge-started',
      active: true,
      pitch: currentPitch,
      suppressed: localAudioSuppressed,
    });
    heartbeatTimer = setInterval(() => {
      if (!capturedStream) return;
      postBridgeMessage({
        type: 'bridge-heartbeat',
        active: true,
        pitch: currentPitch,
        suppressed: localAudioSuppressed,
      });
    }, 2000);

    if (currentUser && isValidRoomId(roomId)) {
      await updateRoomPlayback(roomId, { pitchBridgeActive: true }, lastPlayback);
    }

    try {
      window.opener?.focus?.();
    } catch {
      // Ignore cross-context focus restriction
    }
  } catch (err) {
    clearTimers();
    cleanupSilentSink();
    if (stream) stream.getTracks().forEach((t) => t.stop());
    if (capturedStream) {
      capturedStream.getTracks().forEach((t) => t.stop());
      capturedStream = null;
    }
    if (audioOnlyStream) {
      audioOnlyStream.getTracks().forEach((t) => t.stop());
      audioOnlyStream = null;
    }
    if (ctx && ctx.state !== 'closed') {
      await ctx.close().catch(() => {});
    }
    audioCtx = null;
    dryGain = null;
    wetGain = null;
    masterGain = null;
    analyser = null;
    workletNode = null;
    if (err?.name === 'NotAllowedError') {
      bridgeStatus.textContent = 'ยกเลิกการเลือกแท็บแล้ว';
    } else {
      bridgeStatus.textContent = `เชื่อมเสียงไม่สำเร็จ: ${err?.message || err}`;
    }
  }
}

function setupBroadcastChannel() {
  if (!isValidRoomId(roomId) || typeof BroadcastChannel === 'undefined') return;
  bridgeChannel?.close();
  bridgeChannel = new BroadcastChannel(`karaoketube-bridge-${roomId}`);
  bridgeChannel.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'tv-playback') {
      if (msg.pitchSemitones !== undefined) currentPitch = clampPitch(msg.pitchSemitones);
      if (msg.volume !== undefined && Number.isFinite(Number(msg.volume))) currentVolume = Number(msg.volume);
      if (msg.isMuted !== undefined) currentMuted = Boolean(msg.isMuted);
      applyAudioParams();
    } else if (msg.type === 'tv-ping' && capturedStream) {
      postBridgeMessage({
        type: 'bridge-heartbeat',
        active: true,
        pitch: currentPitch,
        suppressed: localAudioSuppressed,
      });
    } else if (msg.type === 'tv-stop-bridge' && capturedStream) {
      stopBridge(true);
    }
  });
}

function handlePageExit() {
  postBridgeMessage({ type: 'bridge-stopped', active: false });
  if (capturedStream && currentUser && isValidRoomId(roomId)) {
    updateRoomPlayback(roomId, { pitchBridgeActive: false }, lastPlayback).catch(() => {});
  }
}

btnCapture.addEventListener('click', startCapture);
btnStop.addEventListener('click', () => stopBridge(true));
btnAuth.addEventListener('click', () => signInWithGoogle(authFallback).catch(() => {}));
btnBridgeDown.addEventListener('click', () => setLocalAndRemotePitch(currentPitch - 1));
btnBridgeUp.addEventListener('click', () => setLocalAndRemotePitch(currentPitch + 1));
btnBridgeReset.addEventListener('click', () => setLocalAndRemotePitch(0));

window.addEventListener('pagehide', handlePageExit);
window.addEventListener('beforeunload', handlePageExit);

setupBroadcastChannel();

watchAuthState(async (user) => {
  roomUnsub?.();
  roomUnsub = null;
  roomJoined = false;
  currentUser = user;
  if (!user) {
    btnAuth.classList.remove('hidden');
    btnCapture.disabled = true;
    setKeyControlsEnabled(false);
    bridgeStatus.textContent = 'เข้าสู่ระบบเพื่อเชื่อมคีย์กับห้อง';
    return;
  }
  btnAuth.classList.add('hidden');
  if (!isValidRoomId(roomId)) {
    btnCapture.disabled = true;
    setKeyControlsEnabled(false);
    bridgeStatus.textContent = 'ไม่พบรหัสห้อง เปิดจากจอทีวี';
    return;
  }
  try {
    const joined = await joinRoom(user, roomId);
    if (!joined) {
      btnCapture.disabled = true;
      setKeyControlsEnabled(false);
      bridgeStatus.textContent = 'ไม่พบห้องนี้';
      return;
    }
    roomJoined = true;
    lastPlayback = joined.playback || null;
    btnCapture.disabled = false;
    setKeyControlsEnabled(true);
    roomUnsub = await subscribeRoom(roomId, (room) => {
      if (!room) return;
      const pb = room.playback || {};
      lastPlayback = pb;
      currentPitch = clampPitch(pb.pitchSemitones);
      currentVolume = Number.isFinite(Number(pb.volume)) ? Number(pb.volume) : 85;
      currentMuted = Boolean(pb.isMuted);
      applyAudioParams();
    });
  } catch (err) {
    btnCapture.disabled = true;
    setKeyControlsEnabled(false);
    bridgeStatus.textContent = err?.message || 'เชื่อมต่อห้องไม่สำเร็จ';
  }
});
