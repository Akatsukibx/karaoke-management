import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

export const MIN_PITCH = -6;
export const MAX_PITCH = 6;
export const MAX_HISTORY = 20;

function clampInt(value, min, max, fallback = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeSongItem(song, requestedBy = 'ผู้ร้อง') {
  return {
    queueId: crypto.randomUUID(),
    videoId: String(song.videoId),
    title: String(song.title || song.videoId),
    channel: String(song.channel || ''),
    durationText: String(song.durationText || ''),
    durationSec: Number.isFinite(Number(song.durationSec)) ? Number(song.durationSec) : 0,
    thumbnail: String(song.thumbnail || ''),
    requestedBy: String(requestedBy || 'ผู้ร้อง').slice(0, 32),
    addedAt: Date.now(),
    mediaStatus: 'pending',
    mediaProgress: 0,
    mediaError: null,
  };
}

export class RoomStore extends EventEmitter {
  constructor({ roomPin = '0000' } = {}) {
    super();
    this.roomPin = String(roomPin);
    this.currentSong = null;
    this.queue = [];
    this.history = [];
    this.playback = {
      isPlaying: false,
      pitchSemitones: 0,
      volume: 85,
      isMuted: false,
      currentTime: 0,
      duration: 0,
    };
    this.tv = {
      connected: false,
      ready: false,
      showQr: true,
    };
    this.remoteCount = 0;
    this.localUrl = '';
    this.tunnelUrl = null;
    this.remoteJoinUrl = '';
    this.tvUrl = '';
  }

  _emitState() {
    this.emit('state', this.getSnapshot());
  }

  _pushHistory(song) {
    if (!song) return;
    const entry = {
      videoId: song.videoId,
      title: song.title,
      channel: song.channel,
      durationText: song.durationText,
      durationSec: song.durationSec,
      thumbnail: song.thumbnail,
      requestedBy: song.requestedBy,
      playedAt: Date.now(),
    };
    this.history = [entry, ...this.history.filter((h) => h.videoId !== song.videoId)].slice(0, MAX_HISTORY);
  }

  _startSong(item) {
    this.currentSong = item;
    this.playback.pitchSemitones = 0;
    this.playback.currentTime = 0;
    this.playback.duration = item?.durationSec || 0;
    this.playback.isPlaying = Boolean(item);
    this.emit('song-changed', this.currentSong, this.queue.slice(0, 2));
  }

  addSong(song, { mode = 'queue', requestedBy = 'ผู้ร้อง' } = {}) {
    const item = normalizeSongItem(song, requestedBy);
    let startedImmediately = false;

    if (mode === 'play_now' || !this.currentSong) {
      if (this.currentSong) {
        this._pushHistory(this.currentSong);
      }
      this._startSong(item);
      startedImmediately = true;
    } else if (mode === 'play_next') {
      this.queue.unshift(item);
      this.emit('queue-updated', this.queue.slice(0, 2));
    } else {
      this.queue.push(item);
      this.emit('queue-updated', this.queue.slice(0, 2));
    }

    this._emitState();
    return { item, startedImmediately };
  }

  removeQueueItem(queueId) {
    const idx = this.queue.findIndex((item) => item.queueId === queueId);
    if (idx === -1) return false;
    this.queue.splice(idx, 1);
    this.emit('queue-updated', this.queue.slice(0, 2));
    this._emitState();
    return true;
  }

  moveQueueItem(queueId, direction) {
    const idx = this.queue.findIndex((item) => item.queueId === queueId);
    if (idx === -1) return false;

    if (direction === 'up' && idx > 0) {
      [this.queue[idx - 1], this.queue[idx]] = [this.queue[idx], this.queue[idx - 1]];
    } else if (direction === 'down' && idx < this.queue.length - 1) {
      [this.queue[idx], this.queue[idx + 1]] = [this.queue[idx + 1], this.queue[idx]];
    } else if (direction === 'top' && idx > 0) {
      const [item] = this.queue.splice(idx, 1);
      this.queue.unshift(item);
    } else {
      return false;
    }

    this.emit('queue-updated', this.queue.slice(0, 2));
    this._emitState();
    return true;
  }

  clearQueue() {
    this.queue = [];
    this._emitState();
  }

  skip() {
    if (this.currentSong) {
      this._pushHistory(this.currentSong);
    }
    const next = this.queue.shift() || null;
    this._startSong(next);
    this._emitState();
    return this.currentSong;
  }

  songEnded(queueId) {
    if (!this.currentSong || this.currentSong.queueId !== queueId) {
      return false;
    }
    this.skip();
    return true;
  }

  setPlaying(isPlaying) {
    if (!this.currentSong) {
      this.playback.isPlaying = false;
    } else {
      this.playback.isPlaying = Boolean(isPlaying);
    }
    this._emitState();
  }

  togglePlay() {
    this.setPlaying(!this.playback.isPlaying);
  }

  setPitch(semitones) {
    const next = clampInt(semitones, MIN_PITCH, MAX_PITCH, 0);
    if (this.playback.pitchSemitones === next) return next;
    this.playback.pitchSemitones = next;
    this._emitState();
    return next;
  }

  stepPitch(delta) {
    const step = Number(delta);
    if (!Number.isFinite(step)) return this.playback.pitchSemitones;
    return this.setPitch(this.playback.pitchSemitones + step);
  }

  resetPitch() {
    return this.setPitch(0);
  }

  setVolume(volume) {
    const next = clampInt(volume, 0, 100, this.playback.volume);
    this.playback.volume = next;
    if (next > 0 && this.playback.isMuted) {
      this.playback.isMuted = false;
    }
    this._emitState();
    return next;
  }

  toggleMute() {
    this.playback.isMuted = !this.playback.isMuted;
    this._emitState();
  }

  seek(seconds) {
    const target = Math.max(0, Number.isFinite(Number(seconds)) ? Number(seconds) : 0);
    this.playback.currentTime = target;
    this.emit('seek', target);
    this._emitState();
    return target;
  }

  replay() {
    if (!this.currentSong) return;
    this.playback.currentTime = 0;
    this.playback.isPlaying = true;
    this.emit('seek', 0);
    this._emitState();
  }

  updatePlaybackTime(currentTime, duration) {
    if (Number.isFinite(Number(currentTime))) {
      this.playback.currentTime = Math.max(0, Number(currentTime));
    }
    if (Number.isFinite(Number(duration)) && Number(duration) > 0) {
      this.playback.duration = Number(duration);
    }
  }

  updateSongMediaStatus(videoId, { status, progress, error = null } = {}) {
    let changed = false;
    const apply = (item) => {
      if (!item || item.videoId !== videoId) return;
      const nextStatus = status ?? item.mediaStatus;
      const nextProgress = Number.isFinite(Number(progress))
        ? Math.max(0, Math.min(100, Math.round(Number(progress))))
        : item.mediaProgress;
      const nextError = error ?? null;
      if (
        item.mediaStatus !== nextStatus ||
        item.mediaProgress !== nextProgress ||
        item.mediaError !== nextError
      ) {
        item.mediaStatus = nextStatus;
        item.mediaProgress = nextProgress;
        item.mediaError = nextError;
        changed = true;
      }
    };
    apply(this.currentSong);
    for (const q of this.queue) apply(q);
    if (changed) this._emitState();
  }

  setTvConnected(connected) {
    this.tv.connected = Boolean(connected);
    if (!connected) this.tv.ready = false;
    this._emitState();
  }

  setTvReady(ready) {
    this.tv.ready = Boolean(ready);
    this._emitState();
  }

  setShowQrOnTv(show) {
    this.tv.showQr = Boolean(show);
    this._emitState();
  }

  setRemoteCount(count) {
    this.remoteCount = Math.max(0, Number(count) || 0);
    this._emitState();
  }

  updateUrls({ localUrl, tunnelUrl, roomPin } = {}) {
    if (localUrl !== undefined) this.localUrl = String(localUrl || '').replace(/\/+$/, '');
    if (tunnelUrl !== undefined) this.tunnelUrl = tunnelUrl ? String(tunnelUrl).replace(/\/+$/, '') : null;
    if (roomPin !== undefined) this.roomPin = String(roomPin);

    const base = this.tunnelUrl || this.localUrl;
    const pinParam = encodeURIComponent(this.roomPin);
    this.remoteJoinUrl = base ? `${base}/remote?pin=${pinParam}` : '';
    this.tvUrl = base ? `${base}/tv?pin=${pinParam}` : '';
    this._emitState();
  }

  getSnapshot() {
    return {
      roomPin: this.roomPin,
      currentSong: this.currentSong ? { ...this.currentSong } : null,
      queue: this.queue.map((item) => ({ ...item })),
      history: this.history.map((item) => ({ ...item })),
      playback: { ...this.playback },
      tv: { ...this.tv },
      remoteCount: this.remoteCount,
      localUrl: this.localUrl,
      tunnelUrl: this.tunnelUrl,
      remoteJoinUrl: this.remoteJoinUrl,
      tvUrl: this.tvUrl,
    };
  }
}
