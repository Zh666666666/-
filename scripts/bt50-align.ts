import { Quaternion } from "three";

// Simulation only. Capture timestamps must already share a clock.
export type Side = "THIGH" | "SHANK";
export type Binding = {
  patient: string; session: string; revision: number; THIGH: string; SHANK: string;
};
export type Packet = {
  patient: string; session: string; revision: number; side: Side; device: string;
  at: number; pose: Quaternion;
};
type Point = Pick<Packet, "at" | "pose">;
const period = 50;
const lag = 200;
const maxSpan = 200;

function interpolate(queue: Point[], at: number) {
  while (queue.length > 1 && queue[1].at <= at) queue.shift();
  const [left, right] = queue;
  if (!left || left.at > at) return null;
  if (left.at === at) return left.pose.clone();
  if (!right || right.at - left.at > maxSpan) return null;
  return left.pose.clone().slerp(right.pose, (at - left.at) / (right.at - left.at));
}

export class PairClock {
  private readonly queues: Record<Side, Point[]> = { THIGH: [], SHANK: [] };
  private readonly binding: Binding;
  private next: number;
  private readonly start: number;
  private now: number;
  private closed = false;
  highWater = 0;
  constructor(binding: Binding, start: number,
    private readonly emit: (at: number, upper: Quaternion, lower: Quaternion) => void,
    private readonly missing: (at: number) => void) {
    if (!binding.patient || !binding.session || !binding.THIGH || !binding.SHANK ||
      binding.THIGH === binding.SHANK || !Number.isSafeInteger(binding.revision) ||
      !Number.isSafeInteger(start)) throw new Error("Invalid stream binding");
    this.binding = { ...binding };
    this.start = this.next = this.now = start;
  }

  close() {
    this.closed = true;
    this.queues.THIGH.length = this.queues.SHANK.length = 0;
  }

  // Advance on a timer even if neither sensor emits. Never revise a published pair.
  tick(now: number) {
    if (this.closed) return;
    if (!Number.isSafeInteger(now) || now < this.now) throw new Error("Invalid clock");
    this.now = now;
    while (this.next + lag <= now && !this.closed) {
      const at = this.next;
      this.next += period;
      const upper = interpolate(this.queues.THIGH, at);
      const lower = interpolate(this.queues.SHANK, at);
      if (upper && lower) this.emit(at, upper, lower);
      else this.missing(at);
    }
  }

  receive(packet: Packet, now: number) {
    this.tick(now);
    const { side, at, pose } = packet;
    const b = this.binding;
    if (this.closed || (side !== "THIGH" && side !== "SHANK") || packet.device !== b[side]
      || packet.patient !== b.patient || packet.session !== b.session || packet.revision !== b.revision
      || !Number.isSafeInteger(at) || at > now || at < this.start || at <= this.next - period
      || !(Math.abs(pose.lengthSq() - 1) < 0.001)) return false;
    const queue = this.queues[side];
    const index = queue.findIndex(p => p.at >= at);
    if (index >= 0 && queue[index].at === at) return false;
    queue.splice(index < 0 ? queue.length : index, 0, { at, pose: pose.clone().normalize() });
    this.highWater = Math.max(this.highWater, queue.length);
    return true;
  }
}
