export declare const INFER_TIER4_MAX: number;
export declare const INFER_TIER8_MAX: number;

export interface PerformanceMemoryTier {
  deviceMemoryGb: number;
  jsHeapSizeLimit: number;
  inferRange: [number, number];
}

export declare const PERFORMANCE_MEMORY_TIERS: PerformanceMemoryTier[];

export declare function inferMemoryTierGb(
  jsHeapSizeLimit: number | null | undefined,
): number | null;

export declare function heapTierMatchesDeviceMemory(
  jsHeapSizeLimit: number | null | undefined,
  deviceMemoryGb: number,
): boolean | null;

export declare function tierJsHeapSizeLimit(
  deviceMemoryGb: number,
): number | null;
