import test from 'node:test';
import assert from 'node:assert/strict';
import {
  disableYoutubeCaptions,
  pickRemoteNudgeRate,
  computeRemainingNudgeSec,
  computeNudgeDurationMs,
  decideRemoteSyncAction,
} from '../public/js/remote-sync-utils.js';

test('disableYoutubeCaptions unloads captions and cc when available', () => {
  const calls = [];
  const player = {
    getOptions: () => ['captions', 'cc', 'other'],
    setOption: (mod, key, val) => calls.push(['setOption', mod, key, val]),
    unloadModule: (mod) => calls.push(['unloadModule', mod]),
  };
  assert.equal(disableYoutubeCaptions(player), true);
  assert.deepEqual(calls, [
    ['setOption', 'captions', 'track', {}],
    ['unloadModule', 'captions'],
    ['setOption', 'cc', 'track', {}],
    ['unloadModule', 'cc'],
  ]);
});

test('disableYoutubeCaptions no-ops when modules absent and works without getOptions', () => {
  assert.equal(disableYoutubeCaptions(null), false);

  const callsAbsent = [];
  const playerAbsent = {
    getOptions: () => ['quality'],
    setOption: (mod) => callsAbsent.push(mod),
    unloadModule: (mod) => callsAbsent.push(mod),
  };
  assert.equal(disableYoutubeCaptions(playerAbsent), false);
  assert.equal(callsAbsent.length, 0);

  const callsFallback = [];
  const playerNoGetOpts = {
    setOption: (mod) => callsFallback.push(['set', mod]),
    unloadModule: (mod) => callsFallback.push(['unload', mod]),
  };
  assert.equal(disableYoutubeCaptions(playerNoGetOpts), true);
  assert.deepEqual(callsFallback, [
    ['set', 'captions'],
    ['unload', 'captions'],
    ['set', 'cc'],
    ['unload', 'cc'],
  ]);

  const throwingPlayer = {
    getOptions: () => {
      throw new Error('api unavailable');
    },
  };
  assert.equal(disableYoutubeCaptions(throwingPlayer), false);
});

test('pickRemoteNudgeRate picks supported YouTube rates only', () => {
  assert.equal(pickRemoteNudgeRate(0.2, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]), 1.25);
  assert.equal(pickRemoteNudgeRate(-0.2, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]), 0.75);
  assert.equal(pickRemoteNudgeRate(0.6, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]), 1.5);
  assert.equal(pickRemoteNudgeRate(-0.6, [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2]), 0.5);
  assert.equal(pickRemoteNudgeRate(0.05, [0.5, 0.75, 1, 1.25, 1.5]), null);
  assert.equal(pickRemoteNudgeRate(0.2, [1]), null);
  assert.equal(pickRemoteNudgeRate(-0.2, [1]), null);
  assert.equal(pickRemoteNudgeRate(0.2, null), 1.25);
  assert.equal(pickRemoteNudgeRate(0.3, [0.5, 1, 1.5]), 1.5);
  assert.equal(pickRemoteNudgeRate(-0.3, [0.5, 1, 1.5]), 0.5);
});

test('computeRemainingNudgeSec tracks progress and clamps at zero', () => {
  assert.ok(
    Math.abs(
      computeRemainingNudgeSec({
        plannedSec: 0.2,
        rate: 1.25,
        startedAtMs: 1000,
        nowMs: 1400,
      }) - 0.1,
    ) < 1e-9,
  );
  assert.equal(
    computeRemainingNudgeSec({
      plannedSec: 0.2,
      rate: 1.25,
      startedAtMs: 1000,
      nowMs: 2500,
    }),
    0,
  );
  assert.ok(
    Math.abs(
      computeRemainingNudgeSec({
        plannedSec: -0.2,
        rate: 0.75,
        startedAtMs: 1000,
        nowMs: 1400,
      }) - -0.1,
    ) < 1e-9,
  );
  assert.equal(
    computeRemainingNudgeSec({
      plannedSec: -0.2,
      rate: 0.75,
      startedAtMs: 1000,
      nowMs: 3000,
    }),
    0,
  );
  assert.equal(computeNudgeDurationMs(0.2, 1.25), 800);
  assert.equal(computeNudgeDurationMs(-0.2, 0.75), 800);
});

test('decideRemoteSyncAction handles manual nudges, accumulation, cancellation, and fallbacks', () => {
  // Manual +0.2s tap while playing -> smooth 1.25x for 800ms
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 0.2,
      isPlaying: true,
      playerState: 1,
      forceSeek: true,
      deltaHint: 0.2,
    }),
    { type: 'nudge', rate: 1.25, durationMs: 800, plannedSec: 0.2 },
  );

  // Manual -0.2s tap while playing -> smooth 0.75x for 800ms
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: -0.2,
      isPlaying: true,
      playerState: 1,
      forceSeek: true,
      deltaHint: -0.2,
    }),
    { type: 'nudge', rate: 0.75, durationMs: 800, plannedSec: -0.2 },
  );

  // Rapid double +0.2s tap mid-nudge accumulates remaining + deltaHint
  const doubleTap = decideRemoteSyncAction({
    signedDrift: 0.2,
    isPlaying: true,
    playerState: 1,
    forceSeek: true,
    deltaHint: 0.2,
    nudgeActive: true,
    nudgeRemainingSec: 0.15,
  });
  assert.equal(doubleTap.type, 'nudge');
  assert.equal(doubleTap.rate, 1.25);
  assert.equal(doubleTap.durationMs, 1400);
  assert.ok(Math.abs(doubleTap.plannedSec - 0.35) < 1e-9);

  // Opposite tap (+0.2s then -0.2s) mid-nudge cancels nudge cleanly
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: -0.2,
      isPlaying: true,
      playerState: 1,
      forceSeek: true,
      deltaHint: -0.2,
      nudgeActive: true,
      nudgeRemainingSec: 0.2,
    }),
    { type: 'cancel_nudge' },
  );

  // Large drift (> 1.6s) hard seeks
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 1.8,
      isPlaying: true,
      playerState: 1,
      forceSeek: true,
    }),
    { type: 'seek', reason: 'large_drift' },
  );

  // Paused player (state 2) hard seeks
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 0.2,
      isPlaying: false,
      playerState: 2,
      forceSeek: true,
    }),
    { type: 'seek', reason: 'fallback_seek' },
  );

  // Non-forced check during active nudge returns noop unless > 2.2s
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 1.5,
      isPlaying: true,
      playerState: 1,
      forceSeek: false,
      nudgeActive: true,
      nowMs: 5000,
    }),
    { type: 'noop' },
  );
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 2.5,
      isPlaying: true,
      playerState: 1,
      forceSeek: false,
      nudgeActive: true,
      nowMs: 5000,
    }),
    { type: 'seek', reason: 'override_during_nudge' },
  );

  // Post-load live pulse (0.22..1.6s) nudges smoothly
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 0.3,
      isPlaying: true,
      playerState: 1,
      fromLivePulse: true,
      needsPostLoadSnap: true,
      gotLiveTvPulse: true,
      nowMs: 5000,
    }),
    { type: 'nudge', rate: 1.25, durationMs: 1200, plannedSec: 0.3 },
  );

  // Auto drift within 0.40s returns noop
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 0.35,
      isPlaying: true,
      playerState: 1,
      nowMs: 5000,
      lastActualSeekAtMs: 0,
      settleUntilMs: 0,
    }),
    { type: 'noop' },
  );

  // Auto drift inside settleUntilMs returns noop
  assert.deepEqual(
    decideRemoteSyncAction({
      signedDrift: 0.8,
      isPlaying: true,
      playerState: 1,
      nowMs: 5000,
      lastActualSeekAtMs: 0,
      settleUntilMs: 5500,
    }),
    { type: 'noop' },
  );
});
