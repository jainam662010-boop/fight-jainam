import { describe, expect, it } from 'vitest';
import { createEmptyCommand, type PlayerInputCommand } from '../src/core/InputCommand';
import { GuestPredictor, RemoteInterpolator } from '../src/core/NetReconciler';
import { LOCOMOTION_PROFILES, LocomotionController } from '../src/characters/LocomotionController';

describe('NetReconciler (150ms delay + 3% packet loss)', () => {
  it('converges accurately with zero snaps under 150ms RTT and 3% loss', () => {
    const dt = 1 / 60;
    const delayTicks = 5; // ~83ms one-way (~166ms RTT)
    const totalTicks = 300; // 5 seconds

    const host = new LocomotionController(LOCOMOTION_PROFILES.p2);
    host.reset(0, 0, 0, -1);

    const guest = new GuestPredictor(LOCOMOTION_PROFILES.p2);
    guest.reset(0, 0, 0, -1);

    const oppInterp = new RemoteInterpolator(0.1);

    // Deterministic pseudo-random packet loss (3%)
    let seed = 42;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };

    const toHost: { arriveAt: number; cmd: PlayerInputCommand }[] = [];
    const toGuest: {
      arriveAt: number;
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

    for (let tick = 1; tick <= totalTicks; tick += 1) {
      // Guest movement pattern: forward -> turn right + run -> stop
      const moveX = tick > 120 && tick <= 220 ? 1 : 0;
      const moveZ = tick <= 160 ? -1 : 0;
      const len = Math.hypot(moveX, moveZ) || 1;
      const cmd: PlayerInputCommand = {
        ...createEmptyCommand(tick),
        moveX: moveX ? moveX / len : 0,
        moveZ: moveZ ? moveZ / len : 0,
        run: tick > 90 && tick <= 220,
      };

      // Guest predicts immediately at 60 Hz
      guest.predict(cmd, dt);

      // Send input to host with 3% loss and delay
      if (rand() >= 0.03) {
        toHost.push({ arriveAt: tick + delayTicks, cmd });
      }

      // Host processes arrived inputs
      while (toHost.length > 0 && toHost[0]!.arriveAt <= tick) {
        const pkt = toHost.shift()!;
        if (pkt.cmd.seq > lastAckSeq) {
          lastAckSeq = pkt.cmd.seq;
          lastHostInput = pkt.cmd;
        }
      }
      host.step({ moveX: lastHostInput.moveX, moveZ: lastHostInput.moveZ, run: lastHostInput.run }, dt);

      // Host sends snapshot every 2 ticks (30 Hz) with 3% loss and delay
      if (tick % 2 === 0 && rand() >= 0.03) {
        toGuest.push({
          arriveAt: tick + delayTicks,
          time: tick * dt,
          x: host.x,
          z: host.z,
          vx: host.vx,
          vz: host.vz,
          facingAngle: host.facingAngle,
          lastSeq: lastAckSeq,
        });
      }

      // Guest reconciles arrived snapshots
      while (toGuest.length > 0 && toGuest[0]!.arriveAt <= tick) {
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

      guest.getRenderPosition(dt);
    }

    // Drain remaining packets and verify final convergence
    const finalDist = Math.hypot(guest.state.x - host.x, guest.state.z - host.z);
    const interpPose = oppInterp.sample();

    expect(guest.stats.snaps).toBe(0);
    expect(guest.stats.maxError).toBeLessThan(1.8);
    expect(finalDist).toBeLessThan(0.25);
    expect(interpPose).not.toBeNull();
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
