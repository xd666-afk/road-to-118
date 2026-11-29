export type ImpactKind = 'pulse' | 'echo' | 'charged' | 'release' | 'discovery';
export type ReactorImpact = { serial: number; kind: ImpactKind; at: number; reactor?: number; bearing?: number; symbol?: string };
