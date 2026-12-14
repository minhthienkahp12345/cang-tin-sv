export function toMilliUnits(value: string | number): number {
  return Math.round(Number(value) * 1000);
}

export function fromMilliUnits(value: number): string {
  return (value / 1000).toFixed(3);
}
