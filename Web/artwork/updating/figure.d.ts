export type Scene = 'waiting' | 'parcel' | 'tea' | 'puzzle' | 'asleep' | 'party' | 'failed'
export function mount(host: HTMLElement, scene: Scene, at?: number): { to(scene: Scene): void; stop(): void }
