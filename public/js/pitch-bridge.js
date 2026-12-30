import {
  watchAuthState,
  signInWithGoogle,
  subscribeRoom,
  updateRoomPlayback,
  isValidRoomId,
} from './firebase-client.js';

const PROCESSOR_NAME = 'soundtouch-processor';
const WORKLET_URL = '/vendor/soundtouch-processor.js';

const bridgeStatus = document.getElementById('bridge-status');
const bridgeKey = document.getElementById('bridge-key');
const bridgeRoom = document.getElementById('bridge-room');
const btnAuth = document.getElementById('btn-auth');
const authFallback = document.getElementById('auth-fallback');
const btnCapture = document.getElementById('btn-capture');
const btnStop = document.getElementById('btn-stop');

const params = new URLSearchParams(window.location.search);
const roomId = (params.get('room') || '').trim().toUpperCase();
bridgeRoom.textContent = `ห้อง: ${roomId || 'ไม่ระบุ'}`;

let currentUser = null;
let roomUnsub = null;
let capturedStream = null;
let audioCtx = null;
let dryGain = null;
let wetGain = null;
let masterGain = null;
let workletNode = null;
let currentPitch = 0;
let currentVolume = 85;
let currentMuted = false;

function formatKey(n) {
  return n > 0 ? `+${n}` : String(n);
}

function applyAudioParams() {
  bridgeKey.textContent = formatKey(currentPitch);
  if (!audioCtx || !dryGain || !wetGain || !masterGain) return;
  const now = audioCtx.currentTime;
  const clamped = Math.max(-6, Math.min(6, Math.round(currentPitch)));
  if (workletNode) {
    const semiParam = workletNode.parameters.get('pitchSemitones');
    const pitchParam = workletNode.parameters.get('pitch');
    const rateParam = workletNode.parameters.get('playbackRate');
    if (pitchParam) pitchParam.setValueAtTime(1.0, now);
    if (rateParam) rateParam.setValueAtTime(1.0, now);
    if (semiParam) semiParam.setValueAtTime(clamped, now);
  }
  const useWet = clamped !== 0 && Boolean(workletNode);
  dryGain.gain.cancelScheduledValues(now);
  wetGain.gain.cancelScheduledValues(now);
  dryGain.gain.setTargetAtTime(useWet ? 0.0 : 1.0, now, 0.01);
  wetGain.gain.setTargetAtTime(useWet ? 1.0 : 0.0, now, 0.01);

  masterGain.gain.cancelScheduledValues(now);
  masterGain.gain.setTargetAtTime(currentMuted ? 0 : currentVolume / 100, now, 0.02);
}

async function stopBridge(notifyRoom = true) {
  if (capturedStream) {
    capturedStream.getTracks().forEach((t) => t.stop());
    capturedStream = null;
  }
  if (audioCtx) {
    await audioCtx.close().catch(() => {});
    audioCtx = null;
    dryGain = null;
    wetGain = null;
    masterGain = null;
    workletNode = null;
  }
  btnCapture.classList.remove('hidden');
  btnStop.classList.add('hidden');
  bridgeStatus.textContent = 'หยุดเชื่อมเสียงแล้ว — กดปุ่มด้านล่างเพื่อเชื่อมใหม่อีกครั้ง';
  if (notifyRoom && currentUser && isValidRoomId(roomId)) {
    updateRoomPlayback(roomId, { pitchBridgeActive: false }).catch(() => {});
  }
}

async function startCapture() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    bridgeStatus.textContent = 'เบราว์เซอร์นี้ไม่รองรับการแชร์เสียงแท็บ กรุณาใช้ Chrome หรือ Edge บนคอมพิวเตอร์';
    return;
  }
  if (!window.isSecureContext) {
    bridgeStatus.textContent = 'ต้องเปิดผ่าน HTTPS หรือ localhost เพื่อใช้งานตัวเปลี่ยนคีย์สด';
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: {
        suppressLocalAudioPlayback: true,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      preferCurrentTab: false,
    });

    const audioTracks = stream.getAudioTracks();
    // Stop unnecessary video track immediately to save CPU
    stream.getVideoTracks().forEach((t) => t.stop());

    if (audioTracks.length === 0) {
      stream.getTracks().forEach((t) => t.stop());
      bridgeStatus.textContent = 'ไม่ได้ติ๊กช่อง "แชร์เสียงแท็บ" กรุณากดลองใหม่อีกครั้งแล้วติ๊กแชร์เสียงด้วยครับ';
      return;
    }

    capturedStream = stream;
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    audioCtx = ctx;
    if (ctx.state === 'suspended') await ctx.resume();

    await ctx.audioWorklet.addModule(WORKLET_URL);
    const source = ctx.createMediaStreamSource(new MediaStream(audioTracks));
    const node = new AudioWorkletNode(ctx, PROCESSOR_NAME, {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    dryGain = ctx.createGain();
    wetGain = ctx.createGain();
    masterGain = ctx.createGain();

    source.connect(dryGain);
    dryGain.connect(masterGain);
    source.connect(node);
    node.connect(wetGain);
    wetGain.connect(masterGain);
    masterGain.connect(ctx.destination);
    workletNode = node;

    applyAudioParams();

    audioTracks[0].addEventListener('ended', () => {
      stopBridge(true);
    });

    btnCapture.classList.add('hidden');
    btnStop.classList.remove('hidden');
    bridgeStatus.textContent = '✅ เชื่อมเสียงสำเร็จ! ปรับคีย์จากมือถือได้สดๆ เลย';

    if (currentUser && isValidRoomId(roomId)) {
      await updateRoomPlayback(roomId, { pitchBridgeActive: true });
    }
  } catch (err) {
    if (err?.name === 'NotAllowedError') {
      bridgeStatus.textContent = 'ยกเลิกการเลือกแท็บแล้ว กดปุ่มอีกครั้งเมื่อพร้อมครับ';
    } else {
      bridgeStatus.textContent = `เริ่มเปลี่ยนคีย์สดไม่สำเร็จ: ${err?.message || err}`;
    }
  }
}

btnCapture.addEventListener('click', startCapture);
btnStop.addEventListener('click', () => stopBridge(true));
btnAuth.addEventListener('click', () => signInWithGoogle(authFallback).catch(() => {}));

window.addEventListener('beforeunload', () => {
  if (capturedStream && currentUser && isValidRoomId(roomId)) {
    updateRoomPlayback(roomId, { pitchBridgeActive: false }).catch(() => {});
  }
});

watchAuthState(async (user) => {
  roomUnsub?.();
  roomUnsub = null;
  currentUser = user;
  if (!user) {
    btnAuth.classList.remove('hidden');
    btnCapture.disabled = true;
    bridgeStatus.textContent = 'กรุณาเข้าสู่ระบบด้วย Google เพื่อซิงก์คีย์เพลงกับห้อง';
    return;
  }
  btnAuth.classList.add('hidden');
  btnCapture.disabled = !isValidRoomId(roomId);
  if (!isValidRoomId(roomId)) {
    bridgeStatus.textContent = 'ไม่พบรหัสห้อง เปิดหน้านี้จากปุ่ม "เปลี่ยนคีย์สด" บนจอทีวี';
    return;
  }
  roomUnsub = await subscribeRoom(roomId, (room) => {
    if (!room) return;
    const pb = room.playback || {};
    currentPitch = Number(pb.pitchSemitones) || 0;
    currentVolume = Number.isFinite(Number(pb.volume)) ? Number(pb.volume) : 85;
    currentMuted = Boolean(pb.isMuted);
    applyAudioParams();
  });
});
