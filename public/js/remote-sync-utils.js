export const REMOTE_SMOOTH_SYNC_MAX_SEC = 1.6;
export const REMOTE_HARD_SEEK_OVERRIDE_SEC = 2.2;
export const REMOTE_MANUAL_SYNC_THRESHOLD_SEC = 0.08;
export const REMOTE_POSTLOAD_SYNC_THRESHOLD_SEC = 0.22;
export const REMOTE_AUTO_SYNC_THRESHOLD_SEC = 0.4;
export const REMOTE_NUDGE_MIN_MS = 120;
export const REMOTE_NUDGE_MAX_MS = 3500;

const DEFAULT_AVAILABLE_RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

export function disableYoutubeCaptions(player) {
  if (!player) return false;
  try {
    const opts = typeof player.getOptions === 'function' ? player.getOptions() : null;
    const hasCaptions = !Array.isArray(opts) || opts.includes('captions');
    const hasCc = !Array.isArray(opts) || opts.includes('cc');
    let touched = false;
    if (hasCaptions) {
      player.setOption?.('captions', 'track', {});
      player.unloadModule?.('captions');
      touched = true;
    }
    if (hasCc) {
      player.setOption?.('cc', 'track', {});
      player.unloadModule?.('cc');
      touched = true;
    }
    return touched;
  } catch {
    return false;
  }
}

export function pickRemoteNudgeRate(signedDrift, availableRates) {
  if (!Number.isFinite(signedDrift) || Math.abs(signedDrift) < REMOTE_MANUAL_SYNC_THRESHOLD_SEC) {
    return null;
  }
  const abs = Math.abs(signedDrift);
  const cleaned = Array.isArray(availableRates)
    ? availableRates.filter((r) => typeof r === 'number' && Number.isFinite(r) && r > 0)
    : [];
  const rates = cleaned.length > 0 ? cleaned : DEFAULT_AVAILABLE_RATES;

  if (signedDrift > 0) {
    const preferred = abs >= 0.55 ? 1.5 : 1.25;
    if (rates.includes(preferred)) return preferred;
    const faster = rates.filter((r) => r > 1 && r <= 1.5).sort((a, b) => a - b);
    if (faster.length === 0) return null;
    return abs >= 0.55 ? faster[faster.length - 1] : faster[0];
  }

  const preferred = abs >= 0.55 ? 0.5 : 0.75;
  if (rates.includes(preferred)) return preferred;
  const slower = rates.filter((r) => r < 1 && r >= 0.5).sort((a, b) => b - a);
  if (slower.length === 0) return null;
  return abs >= 0.55 ? slower[slower.length - 1] : slower[0];
}

export function computeRemainingNudgeSec({ plannedSec, rate, startedAtMs, nowMs }) {
  const elapsedSec = Math.max(0, (nowMs - startedAtMs) / 1000);
  const progressSec = elapsedSec * (rate - 1);
  if (plannedSec > 0) {
    return Math.max(0, plannedSec - Math.max(0, progressSec));
  }
  if (plannedSec < 0) {
    return Math.min(0, plannedSec - Math.min(0, progressSec));
  }
  return 0;
}

export function computeNudgeDurationMs(signedDrift, rate) {
  const rateDiff = Math.abs(rate - 1);
  if (rateDiff <= 0) return 0;
  const raw = Math.round((Math.abs(signedDrift) / rateDiff) * 1000);
  return Math.max(REMOTE_NUDGE_MIN_MS, Math.min(REMOTE_NUDGE_MAX_MS, raw));
}

export function decideRemoteSyncAction({
  signedDrift,
  isPlaying,
  playerState,
  forceSeek = false,
  deltaHint = 0,
  fromLivePulse = false,
  needsPostLoadSnap = false,
  gotLiveTvPulse = false,
  nudgeActive = false,
  nudgeRemainingSec = 0,
  nowMs = 0,
  lastActualSeekAtMs = 0,
  settleUntilMs = 0,
  availableRates = null,
}) {
  if (forceSeek && typeof deltaHint === 'number' && deltaHint !== 0 && nudgeActive && isPlaying && playerState === 1) {
    const effectiveDrift = nudgeRemainingSec + deltaHint;
    if (Math.abs(effectiveDrift) < REMOTE_MANUAL_SYNC_THRESHOLD_SEC) {
      return { type: 'cancel_nudge' };
    }
    if (Math.abs(effectiveDrift) <= REMOTE_SMOOTH_SYNC_MAX_SEC) {
      const rate = pickRemoteNudgeRate(effectiveDrift, availableRates);
      if (rate !== null) {
        return {
          type: 'nudge',
          rate,
          durationMs: computeNudgeDurationMs(effectiveDrift, rate),
          plannedSec: effectiveDrift,
        };
      }
    }
    return { type: 'seek', reason: 'large_manual_drift' };
  }

  if (!forceSeek && nudgeActive) {
    if (Math.abs(signedDrift) > REMOTE_HARD_SEEK_OVERRIDE_SEC) {
      return { type: 'seek', reason: 'override_during_nudge' };
    }
    return { type: 'noop' };
  }

  const absDrift = Math.abs(signedDrift);
  let threshold = REMOTE_AUTO_SYNC_THRESHOLD_SEC;
  let cooldownOk = nowMs - lastActualSeekAtMs >= 2400 && nowMs >= settleUntilMs;
  if (forceSeek) {
    threshold = REMOTE_MANUAL_SYNC_THRESHOLD_SEC;
    cooldownOk = true;
  } else if (fromLivePulse && needsPostLoadSnap && gotLiveTvPulse) {
    threshold = REMOTE_POSTLOAD_SYNC_THRESHOLD_SEC;
    cooldownOk = true;
  }

  if (absDrift <= threshold || !cooldownOk) {
    if (forceSeek && nudgeActive) {
      return { type: 'cancel_nudge' };
    }
    return { type: 'noop' };
  }

  if (isPlaying && playerState === 1 && absDrift <= REMOTE_SMOOTH_SYNC_MAX_SEC) {
    const rate = pickRemoteNudgeRate(signedDrift, availableRates);
    if (rate !== null) {
      return {
        type: 'nudge',
        rate,
        durationMs: computeNudgeDurationMs(signedDrift, rate),
        plannedSec: signedDrift,
      };
    }
  }

  return {
    type: 'seek',
    reason: absDrift > REMOTE_SMOOTH_SYNC_MAX_SEC ? 'large_drift' : 'fallback_seek',
  };
}
