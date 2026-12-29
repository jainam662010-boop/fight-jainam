import { describe, expect, it } from 'vitest';
import { createEmptyCommand, type PlayerInputCommand } from '../src/core/InputCommand';
import { GuestPredictor, RemoteInterpolator } from '../src/core/NetReconciler';
import { LOCOMOTION_PROFILES, LocomotionController } from '../src/characters/LocomotionController';
import { FixedStepClock } from '../src/core/FixedStepClock';

interface SimScenarioOpts {
  hostFps: number;
  guestFps: number;
  oneWayDelayMs: number;
  packetLoss: number;
  hostProfile: 'p1' | 'p2';
  guestProfile: 'p1' | 'p2';
}

function runNetworkSim(opts: SimScenarioOpts) {
  const fixedDt = 1 / 60;
  const hostClock = new FixedStepClock(fixedDt);
  const guestClock = new FixedStepClock(fixedDt);
  const host = new LocomotionController(LOCOMOTION_PROFILES[opts.guestProfile]);
  host.reset(0, 0, 0, -1);
  const guest = new GuestPredictor(LOCOMOTION_PROFILES[opts.guestProfile]);
  guest.reset(0, 0, 0, -1);
  const oppInterp = new RemoteInterpolator(0.1);

  let seed = 42;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  const toHost: { arriveSec: number; cmd: PlayerInputCommand }[] = [];
  const toGuest: {
    arriveSec: number;
    time: number;
    x: number;
    z: number;
    vx: number;
    vz: number;
    facingAngle: number;
    lastSeq: number;
  }[] = [];

  let lastHostInput: PlayerInputCommand = createEmptyCommand(0);
  let lastAckSeq = 0;
  let guestSeq = 0;
  let hostSimTime = 0;
  let hostTickCount = 0;
  let maxInterpJump = 0;
  let prevInterpX: number | null = null;
  let prevInterpZ: number | null = null;

  const durationSec = 6.0;
  const stepSec = 1 / 120; // drive both clocks at mismatched host/guest frame rates
  let nextHostFrame = 0;
  let nextGuestFrame = 0;
  let prevHostTime = 0;
  let prevGuestTime = 0;
  const delaySec = opts.oneWayDelayMs / 1000;

  for (let t = 0; t <= durationSec; t += stepSec) {
    if (t >= nextGuestFrame) {
      const frameDt = Math.max(stepSec, t - prevGuestTime);
      prevGuestTime = t;
      nextGuestFrame += 1 / opts.guestFps;

      guestClock.advance(frameDt, (dt) => {
        guestSeq += 1;
        const moveX = t > 2.0 && t <= 4.0 ? 1 : 0;
        const moveZ = t <= 3.0 ? -1 : 0;
        const len = Math.hypot(moveX, moveZ) || 1;
        const cmd: PlayerInputCommand = {
          ...createEmptyCommand(guestSeq),
          moveX: moveX ? moveX / len : 0,
          moveZ: moveZ ? moveZ / len : 0,
          run: t > 1.5 && t <= 4.2,
        };
        guest.predict(cmd, dt);
        if (rand() >= opts.packetLoss) {
          toHost.push({ arriveSec: t + delaySec, cmd });
        }
      });

      while (toGuest.length > 0 && toGuest[0]!.arriveSec <= t) {
        const snap = toGuest.shift()!;
        guest.reconcile(
          { x: snap.x, z: snap.z, vx: snap.vx, vz: snap.vz, facingAngle: snap.facingAngle },
          snap.lastSeq,
        );
        oppInterp.push({
          time: snap.time,
          x: snap.x,
          z: snap.z,
          vx: snap.vx,
          vz: snap.vz,
          facingAngle: snap.facingAngle,
          speed: Math.hypot(snap.vx, snap.vz),
        });
      }

      guest.getRenderPosition(frameDt);
      const pose = oppInterp.sample(frameDt);
      if (pose) {
        if (prevInterpX !== null && prevInterpZ !== null) {
          const jump = Math.hypot(pose.x - prevInterpX, pose.z - prevInterpZ);
          if (jump > maxInterpJump) maxInterpJump = jump;
        }
        prevInterpX = pose.x;
        prevInterpZ = pose.z;
      }
    }

    if (t >= nextHostFrame) {
      const frameDt = Math.max(stepSec, t - prevHostTime);
      prevHostTime = t;
      nextHostFrame += 1 / opts.hostFps;

      hostClock.advance(frameDt, (dt) => {
        hostTickCount += 1;
        hostSimTime += dt;
        while (toHost.length > 0 && toHost[0]!.arriveSec <= t) {
          const pkt = toHost.shift()!;
          if (pkt.cmd.seq > lastAckSeq) {
            lastAckSeq = pkt.cmd.seq;
            lastHostInput = pkt.cmd;
          }
        }
        host.step({ moveX: lastHostInput.moveX, moveZ: lastHostInput.moveZ, run: lastHostInput.run }, dt);

        if (hostTickCount % 2 === 0 && rand() >= opts.packetLoss) {
          toGuest.push({
            arriveSec: t + delaySec,
            time: hostSimTime,
            x: host.x,
            z: host.z,
            vx: host.vx,
            vz: host.vz,
            facingAngle: host.facingAngle,
            lastSeq: lastAckSeq,
          });
        }
      });
    }
  }

  return {
    finalDist: Math.hypot(guest.state.x - host.x, guest.state.z - host.z),
    stats: guest.stats,
    maxInterpJump,
  };
}

describe('NetReconciler (150ms delay + 3% packet loss, both devices as host)', () => {
  it('PC host (60 FPS) + Phone guest (30 FPS) converges with zero snaps', () => {
    const res = runNetworkSim({
      hostFps: 60,
      guestFps: 30,
      oneWayDelayMs: 75, // 150ms RTT
      packetLoss: 0.03,
      hostProfile: 'p1',
      guestProfile: 'p2',
    });
    expect(res.stats.snaps).toBe(0);
    expect(res.stats.maxError).toBeLessThan(1.8);
    expect(res.finalDist).toBeLessThan(0.25);
    expect(res.maxInterpJump).toBeLessThan(0.6);
  });

  it('Phone host (30 FPS) + PC guest (60 FPS) converges with zero snaps', () => {
    const res = runNetworkSim({
      hostFps: 30,
      guestFps: 60,
      oneWayDelayMs: 75, // 150ms RTT
      packetLoss: 0.03,
      hostProfile: 'p2',
      guestProfile: 'p1',
    });
    expect(res.stats.snaps).toBe(0);
    expect(res.stats.maxError).toBeLessThan(1.8);
    expect(res.finalDist).toBeLessThan(0.25);
    expect(res.maxInterpJump).toBeLessThan(0.6);
  });

  it('preserves decaying visual offset across back-to-back reconciliations', () => {
    const guest = new GuestPredictor(LOCOMOTION_PROFILES.p2);
    guest.reset(0, 0, 0, -1);
    // Inject a 0.6m small correction (below 1.8m snap threshold)
    guest.reconcile({ x: 0.6, z: 0, vx: 0, vz: 0, facingAngle: 0 }, 0);
    const before = guest.getRenderPosition(1 / 60).x;
    // Immediately receive another identical snapshot — render position must NOT jump straight to 0.6!
    guest.reconcile({ x: 0.6, z: 0, vx: 0, vz: 0, facingAngle: 0 }, 0);
    const after = guest.getRenderPosition(0).x;
    expect(before).toBeLessThan(0.5);
    expect(after).toBeCloseTo(before, 4);
  });

  it('snaps immediately on large authoritative correction (>1.8m)', () => {
    const guest = new GuestPredictor(LOCOMOTION_PROFILES.p2);
    guest.reset(0, 0, 0, -1);
    guest.reconcile({ x: 5, z: 0, vx: 0, vz: 0, facingAngle: 0 }, 0);
    const pos = guest.getRenderPosition(1 / 60);
    expect(guest.stats.snaps).toBe(1);
    expect(pos.x).toBeCloseTo(5, 2);
  });
});
