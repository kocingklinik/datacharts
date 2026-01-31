// src/constants/settingsConstants.ts
import type { ChartConfiguration } from "chart.js";

export interface ChartPluginSettings {
    colors: string[];
    contextMenu: boolean;
    themeable: boolean;
    imageSettings: ImageOptions;
}

export interface ImageOptions {
    format: 'image/png' | 'image/jpeg' | 'image/webp';
    quality: number;
}

export interface DataField {
    dataTitle: string;
    data: any;
    colorFrom?: Record<string, string>;
    colorTo?: Record<string, string>;
}

// Bubble scale configuration
export type BubbleScaleType = 'tiny' | 'small' | 'medium' | 'large' | 'huge';

export interface BubbleScaleRange {
    min: number;
    max: number;
}

export const BUBBLE_SCALE_RANGES: Record<BubbleScaleType, BubbleScaleRange> = {
    tiny: { min: 2, max: 8 },
    small: { min: 3, max: 15 },
    medium: { min: 5, max: 25 },
    large: { min: 8, max: 35 },
    huge: { min: 10, max: 50 }
};

export const DEFAULT_BUBBLE_SCALE: BubbleScaleType = 'medium';

export const DEFAULT_SETTINGS: ChartPluginSettings = {
    colors: ['#ff6384', '#36a2eb', '#ffce56', '#4bc0c0', '#9966ff', '#ff9f40'],
    contextMenu: true,
    themeable: false,
    imageSettings: {
        format: 'image/png',
        quality: 0.92
    }
};

/**
 * Get bubble radius range based on scale type
 */
export function getBubbleScaleRange(scale?: BubbleScaleType): BubbleScaleRange {
    if (!scale || !BUBBLE_SCALE_RANGES[scale]) {
        return BUBBLE_SCALE_RANGES[DEFAULT_BUBBLE_SCALE];
    }
    return BUBBLE_SCALE_RANGES[scale];
}