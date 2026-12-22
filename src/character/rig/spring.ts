/**
 * A value with weight: it accelerates towards the target, and with `damping` under 1 it
 * overshoots a little. Every part of the body goes through one of these, which is why
 * nothing starts or stops dead, and why changing one's mind mid-move looks like that.
 */
export class Spring {
  velocity = 0;
  constructor(
    public value: number,
    private readonly speed: number,
    private readonly damping = 1,
  ) {}

  to(target: number, dt: number): number {
    const steps = Math.max(1, Math.ceil(dt / 0.008));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      this.velocity += (this.speed * this.speed * (target - this.value) - 2 * this.damping * this.speed * this.velocity) * h;
      this.value += this.velocity * h;
    }
    return this.value;
  }
}
