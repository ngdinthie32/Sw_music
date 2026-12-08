import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Disc3,
  Heart,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Share,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import { playbackProgressStore, usePlaybackProgress } from '../player/playbackProgressStore';
import type { RepeatMode } from '../player/queueTransport';
import { buildTrackShareUrl, isShareableTrack } from '../player/shareLinks';
import { cleanMusicTitle } from '../player/trackSources';
import {
  buildArtworkCandidateChain,
  isFourByThreeYouTubeThumb,
  resolveHighResTrackArtwork,
} from './CrossfadeArtwork';
import { stripRedundantArtistPrefix } from './useUnifiedSearch';

export const PIP_ADAPTIVE_BG_KEY = 'sw:pip_adaptive_bg_v1';
export const PIP_SHOW_QUEUE_KEY = 'sw:pip_show_queue_v1';

function readBoolPref(key: string, defaultValue: boolean): boolean {
  try {
    if (typeof localStorage === 'undefined') return defaultValue;
    const raw = localStorage.getItem(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
  } catch {
    // Ignore storage access errors
  }
  return defaultValue;
}

function writeBoolPref(key: string, value: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, String(value));
    }
  } catch {
    // Ignore storage access errors
  }
}

const PIP_STYLES = `
  *, *::before, *::after { box-sizing: border-box; scrollbar-width: none; }
  *::-webkit-scrollbar { display: none; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #0b0b0f;
    color: #f4f4f5;
    font-family: 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, sans-serif;
    -webkit-font-smoothing: antialiased;
    user-select: none;
  }

  .sw-pip-shell {
    --p-rgb: var(--adaptive-rgb, 48, 54, 98);
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background:
      linear-gradient(180deg, rgba(var(--p-rgb), 0.38) 0%, rgba(var(--p-rgb), 0.24) 100%),
      #14151a;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
  }
  .sw-pip-shell[data-adaptive="false"] {
    background: #18191e;
  }

  /* ============================================================================
     BASE STYLES (shared tokens, controls, scrub/volume sliders, settings, queue)
     ============================================================================ */
  .sw-pip-player-card {
    position: relative;
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
  }

  .sw-pip-topbar {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    height: 26px;
    flex: 0 0 auto;
  }

  .sw-pip-settings-btn {
    width: 26px;
    height: 26px;
  }

  .sw-pip-stage {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    width: 100%;
    display: grid;
    place-items: center;
    overflow: hidden;
  }

  .sw-pip-art {
    position: relative;
    flex: none;
    width: 50px;
    height: 50px;
    aspect-ratio: 1 / 1;
    border-radius: 8px;
    overflow: hidden;
    background: #18181f;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.44);
    display: grid;
    place-items: center;
    color: #9494a0;
  }
  .sw-pip-art::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: rgba(8, 9, 13, 0.48);
    opacity: 0;
    pointer-events: none;
    transition: opacity 160ms ease;
    z-index: 1;
  }
  .sw-pip-art img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .sw-pip-art img.is-yt-crop {
    transform: scale(1.36);
  }

  .sw-pip-info-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }

  .sw-pip-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .sw-pip-title,
  .sw-pip-artist {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sw-pip-title {
    font-size: 14.5px;
    font-weight: 700;
    line-height: 1.24;
    color: #ffffff;
  }
  .sw-pip-artist {
    font-size: 12px;
    line-height: 1.25;
    color: rgba(244, 244, 245, 0.76);
  }

  .sw-pip-info-actions {
    display: inline-flex;
    align-items: center;
    flex: none;
  }

  .sw-pip-inline-controls {
    display: none;
    align-items: center;
    gap: 4px;
    flex: none;
  }

  .sw-pip-dock {
    position: relative;
    z-index: 2;
    width: 100%;
  }

  .sw-pip-scrub {
    position: relative;
    flex: 1;
    height: 14px;
    display: flex;
    align-items: center;
    cursor: pointer;
    touch-action: none;
    outline: none;
  }
  .sw-pip-scrub.is-disabled {
    cursor: default;
    opacity: 0.45;
  }
  .sw-pip-scrub-rail {
    position: relative;
    width: 100%;
    height: 3.5px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.22);
    overflow: hidden;
  }
  .sw-pip-scrub-fill {
    display: block;
    width: 100%;
    height: 100%;
    background: #ffffff;
    transform-origin: left center;
    transition: background-color 140ms ease;
  }
  .sw-pip-scrub-thumb {
    position: absolute;
    top: 50%;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.55);
    transform: translate(-50%, -50%) scale(0);
    transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
    pointer-events: none;
  }
  .sw-pip-shell:hover .sw-pip-scrub:not(.is-disabled) .sw-pip-scrub-thumb,
  .sw-pip-scrub:focus-visible .sw-pip-scrub-thumb,
  .sw-pip-scrub.is-dragging .sw-pip-scrub-thumb {
    transform: translate(-50%, -50%) scale(1);
  }
  .sw-pip-scrub:hover:not(.is-disabled) .sw-pip-scrub-fill,
  .sw-pip-scrub:focus-visible .sw-pip-scrub-fill,
  .sw-pip-scrub.is-dragging .sw-pip-scrub-fill {
    background: #22d3ee;
  }

  .sw-pip-time {
    font-size: 11px;
    line-height: 1.15;
    color: rgba(244, 244, 245, 0.78);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    flex: none;
  }

  .sw-pip-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    column-gap: clamp(4px, 2vw, 10px);
    width: 100%;
    min-width: 0;
  }
  .sw-pip-controls-side {
    display: inline-flex;
    align-items: center;
    gap: clamp(2px, 2vw, 10px);
    min-width: 0;
  }
  .sw-pip-controls-side.is-left {
    justify-content: flex-end;
  }
  .sw-pip-controls-side.is-right {
    justify-content: flex-start;
  }

  /* Custom slim 3px volume slider (vertical above speaker at >=270px height, side horizontal pill <270px, inline >=660px wide strip) */
  .sw-pip-vol-wrap {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: none;
  }
  .sw-pip-vol-pop {
    position: absolute;
    top: 50%;
    left: calc(100% + 4px);
    transform: translateY(-50%);
    padding: 6px 10px;
    border-radius: 999px;
    background: rgba(24, 25, 31, 0.96);
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow: 0 10px 24px rgba(0, 0, 0, 0.56);
    opacity: 0;
    pointer-events: none;
    transition: opacity 140ms ease;
    z-index: 12;
  }
  .sw-pip-vol-pop::before {
    content: '';
    position: absolute;
    inset: -6px -6px -6px -12px;
  }
  .sw-pip-vol-wrap:hover .sw-pip-vol-pop,
  .sw-pip-vol-wrap:has(.sw-pip-vol-track.is-dragging) .sw-pip-vol-pop,
  .sw-pip-vol-wrap:has(:focus-visible) .sw-pip-vol-pop {
    opacity: 1;
    pointer-events: auto;
  }
  .sw-pip-vol-track {
    position: relative;
    width: 68px;
    height: 14px;
    display: flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    touch-action: none;
    outline: none;
  }
  .sw-pip-vol-rail {
    position: relative;
    width: 100%;
    height: 3.5px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.24);
    overflow: hidden;
  }
  .sw-pip-vol-fill {
    display: block;
    width: 100%;
    height: 100%;
    background: #ffffff;
    transform-origin: left center;
    transform: scaleX(var(--sw-vol, 1));
    transition: background-color 140ms ease;
  }
  .sw-pip-vol-thumb {
    position: absolute;
    top: 50%;
    left: calc(var(--sw-vol, 1) * 100%);
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.55);
    transform: translate(-50%, -50%) scale(0);
    transition: transform 140ms cubic-bezier(0.22, 1, 0.36, 1);
    pointer-events: none;
  }
  .sw-pip-vol-track:hover .sw-pip-vol-fill,
  .sw-pip-vol-track:focus-visible .sw-pip-vol-fill,
  .sw-pip-vol-track.is-dragging .sw-pip-vol-fill {
    background: #22d3ee;
  }
  .sw-pip-vol-track:hover .sw-pip-vol-thumb,
  .sw-pip-vol-track:focus-visible .sw-pip-vol-thumb,
  .sw-pip-vol-track.is-dragging .sw-pip-vol-thumb,
  .sw-pip-vol-wrap:hover .sw-pip-vol-thumb {
    transform: translate(-50%, -50%) scale(1);
  }

  @media (min-height: 270px) {
    .sw-pip-controls .sw-pip-vol-pop {
      top: auto;
      left: 50%;
      bottom: calc(100% + 6px);
      transform: translateX(-50%);
      padding: 7px 5px;
      border-radius: 10px;
    }
    .sw-pip-controls .sw-pip-vol-pop::before {
      inset: 0 -6px -12px -6px;
    }
    .sw-pip-controls .sw-pip-vol-track {
      width: 16px;
      height: 54px;
    }
    .sw-pip-controls .sw-pip-vol-rail {
      width: 3.5px;
      height: 100%;
    }
    .sw-pip-controls .sw-pip-vol-fill {
      transform-origin: bottom center;
      transform: scaleY(var(--sw-vol, 1));
    }
    .sw-pip-controls .sw-pip-vol-thumb {
      left: 50%;
      top: auto;
      bottom: calc(var(--sw-vol, 1) * 100%);
      transform: translate(-50%, 50%) scale(1);
    }
    .sw-pip-controls .sw-pip-vol-track:hover .sw-pip-vol-thumb,
    .sw-pip-controls .sw-pip-vol-track:focus-visible .sw-pip-vol-thumb,
    .sw-pip-controls .sw-pip-vol-track.is-dragging .sw-pip-vol-thumb,
    .sw-pip-controls .sw-pip-vol-wrap:hover .sw-pip-vol-thumb {
      transform: translate(-50%, 50%) scale(1);
    }
  }

  .sw-pip-btn {
    position: relative;
    border: 0;
    background: transparent;
    color: rgba(244, 244, 245, 0.8);
    width: 30px;
    height: 30px;
    border-radius: 50%;
    padding: 0;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    transition: background-color 140ms ease, color 140ms ease, transform 120ms ease, opacity 160ms ease;
  }
  .sw-pip-btn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.1);
    color: #ffffff;
  }
  .sw-pip-btn:active:not(:disabled) {
    transform: scale(0.93);
  }
  .sw-pip-btn:focus-visible {
    outline: 2px solid rgba(255, 255, 255, 0.45);
    outline-offset: 1px;
  }
  .sw-pip-btn:disabled {
    opacity: 0.34;
    cursor: not-allowed;
  }
  .sw-pip-btn.is-play {
    width: 38px;
    height: 38px;
    background: #ffffff;
    color: #09090b;
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.42);
  }
  .sw-pip-btn.is-play:hover:not(:disabled) {
    background: #f4f4f5;
    color: #09090b;
    transform: scale(1.04);
  }
  .sw-pip-btn.is-liked,
  .sw-pip-btn.is-active {
    color: #22d3ee;
  }
  .sw-pip-btn.is-active::after {
    content: '';
    position: absolute;
    bottom: 2px;
    left: 50%;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: #22d3ee;
    transform: translateX(-50%);
  }

  /* ============================================================================
     FULL-FRAME SETTINGS SCREEN — Cài đặt trình phát nổi
     ============================================================================ */
  .sw-pip-prefs-screen {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 14px 18px;
    gap: 12px;
  }
  .sw-pip-prefs-title {
    margin: 0;
    font-size: 14.5px;
    font-weight: 700;
    color: #ffffff;
    text-align: center;
    letter-spacing: -0.01em;
  }
  .sw-pip-prefs-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 100%;
    max-width: 320px;
    margin: 0 auto;
  }
  .sw-pip-switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    width: 100%;
    min-height: 34px;
    padding: 6px 10px;
    border: 0;
    border-radius: 8px;
    background: rgba(255, 255, 255, 0.05);
    color: #f4f4f5;
    font: inherit;
    font-size: 13px;
    font-weight: 500;
    text-align: left;
    cursor: pointer;
    transition: background-color 140ms ease;
  }
  .sw-pip-switch-row:hover {
    background: rgba(255, 255, 255, 0.1);
  }
  .sw-pip-switch-pill {
    position: relative;
    flex: none;
    width: 38px;
    height: 22px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.2);
    transition: background-color 160ms ease;
  }
  .sw-pip-switch-knob {
    position: absolute;
    top: 3px;
    left: 3px;
    width: 16px;
    height: 16px;
    border-radius: 50%;
    background: #f4f4f5;
    transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1), background-color 160ms ease;
  }
  .sw-pip-switch-row[aria-checked="true"] .sw-pip-switch-pill {
    background: #ffffff;
  }
  .sw-pip-switch-row[aria-checked="true"] .sw-pip-switch-knob {
    background: #09090b;
    transform: translateX(16px);
  }
  .sw-pip-prefs-done {
    align-self: center;
    min-width: 96px;
    height: 32px;
    padding: 0 22px;
    border: 0;
    border-radius: 999px;
    background: #ffffff;
    color: #09090b;
    font: inherit;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: background-color 140ms ease, transform 120ms ease;
  }
  .sw-pip-prefs-done:hover {
    background: #e4e4e7;
  }
  .sw-pip-prefs-done:active {
    transform: scale(0.96);
  }

  .sw-pip-toast {
    position: fixed;
    left: 50%;
    bottom: 12px;
    transform: translateX(-50%);
    z-index: 24;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-width: calc(100% - 20px);
    padding: 6px 11px;
    border-radius: 999px;
    background: #f4f4f5;
    color: #09090b;
    font-size: 11.5px;
    font-weight: 600;
    line-height: 1.2;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.5);
    white-space: nowrap;
  }
  .sw-pip-toast-text {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .sw-pip-toast-action {
    border: 0;
    padding: 3px 8px;
    border-radius: 999px;
    background: #18181f;
    color: #ffffff;
    font: inherit;
    font-size: 10.5px;
    font-weight: 700;
    cursor: pointer;
    flex: none;
  }
  .sw-pip-toast-action:hover {
    background: #272730;
  }
  @media (max-height: 108px), (max-width: 265px) {
    .sw-pip-toast {
      bottom: 6px;
      padding: 4px 10px;
      font-size: 11px;
    }
    .sw-pip-toast-action {
      display: none;
    }
  }

  /* ============================================================================
     QUEUE SECTION — Text-only Spotify style (shown in Layout 5)
     ============================================================================ */
  .sw-pip-queue-section {
    display: none;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
  }
  .sw-pip-queue-divider {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 16px 6px;
    flex: none;
  }
  .sw-pip-queue-line {
    flex: 1;
    height: 1px;
    background: rgba(255, 255, 255, 0.14);
  }
  .sw-pip-queue-label {
    font-size: 11.5px;
    font-weight: 600;
    color: rgba(244, 244, 245, 0.68);
    white-space: nowrap;
  }
  .sw-pip-queue-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 0 8px 12px;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .sw-pip-queue-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    padding: 7px 8px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: #f4f4f5;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color 120ms ease;
  }
  .sw-pip-queue-item:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.08);
  }
  .sw-pip-queue-item:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .sw-pip-queue-line-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    line-height: 1.3;
  }
  .sw-pip-queue-title {
    color: #ffffff;
    font-weight: 600;
  }
  .sw-pip-queue-artist {
    color: #a1a1aa;
    font-weight: 400;
  }
  .sw-pip-queue-dur {
    flex: none;
    font-size: 12px;
    font-variant-numeric: tabular-nums;
    color: #a1a1aa;
  }
  .sw-pip-queue-empty {
    margin: 0;
    padding: 16px 8px;
    font-size: 12.5px;
    color: #a1a1aa;
    text-align: center;
  }

  /* ============================================================================
     WIDTH OVERFLOW GUARD (Layouts 3, 4, 5 — zero horizontal overflow >= 220px)
     ============================================================================ */
  @media (min-height: 109px) and (max-width: 309px) {
    .sw-pip-ctrl-secondary {
      display: none !important;
    }
  }
  @media (min-height: 109px) and (max-height: 219px) and (max-width: 269px) {
    .sw-pip-time {
      display: none !important;
    }
  }
  @media (min-height: 109px) and (max-width: 249px) {
    .sw-pip-vol-wrap,
    .sw-pip-share-ctrl {
      display: none !important;
    }
  }

  /* ============================================================================
     LAYOUT 1 & 2 — Ultra-compact & Wide Horizontal Strip (max-height: 108px)
     ============================================================================ */
  @media (max-height: 108px) {
    .sw-pip-player-card {
      flex-direction: row;
      align-items: center;
      padding: 6px 12px 9px;
      gap: 10px;
    }
    .sw-pip-topbar,
    .sw-pip-info-actions,
    .sw-pip-controls,
    .sw-pip-time {
      display: none !important;
    }
    .sw-pip-stage,
    .sw-pip-stage-overlay {
      display: contents;
    }
    .sw-pip-art {
      width: clamp(38px, calc(100vh - 16px), 68px);
      height: clamp(38px, calc(100vh - 16px), 68px);
      border-radius: 6px;
    }
    .sw-pip-info-row {
      flex: 1 1 auto;
      padding-top: 0;
    }
    .sw-pip-title {
      font-size: 13.5px;
    }
    .sw-pip-artist {
      font-size: 11.5px;
    }
    .sw-pip-inline-controls {
      display: inline-flex;
    }
    .sw-pip-inline-controls .sw-pip-btn.is-play {
      width: 34px;
      height: 34px;
    }
    .sw-pip-dock {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      display: flex;
      align-items: flex-end;
      gap: 0;
    }
    .sw-pip-scrub {
      height: 8px;
      align-items: flex-end;
    }
    .sw-pip-scrub-rail {
      height: 3px;
      border-radius: 0;
    }
    .sw-pip-scrub-thumb {
      top: calc(100% - 1.5px);
    }
  }

  /* Layout 1 & 2 width breakpoints (<300px, 300-439px, 440-539px, >=540px) */
  @media (max-height: 108px) and (max-width: 299px) {
    .sw-pip-inline-controls .is-strip-300 {
      display: none !important;
    }
  }
  @media (max-height: 108px) and (max-width: 439px) {
    .sw-pip-inline-controls .is-strip-440 {
      display: none !important;
    }
  }
  @media (max-height: 108px) and (max-width: 539px) {
    .sw-pip-inline-controls .is-strip-540 {
      display: none !important;
    }
  }
  @media (max-height: 108px) and (min-width: 540px) {
    .sw-pip-player-card {
      padding: 6px 16px 9px;
    }
    .sw-pip-inline-controls {
      gap: 8px;
    }
    .sw-pip-inline-controls .sw-pip-btn.is-play {
      width: 34px;
      height: 34px;
    }
  }
  @media (max-height: 108px) and (min-width: 660px) {
    .sw-pip-inline-controls .sw-pip-vol-pop {
      position: static;
      transform: none;
      padding: 0;
      border: 0;
      border-radius: 0;
      background: transparent;
      box-shadow: none;
      opacity: 1;
      pointer-events: auto;
    }
    .sw-pip-inline-controls .sw-pip-vol-pop::before {
      display: none;
    }
  }

  /* ============================================================================
     LAYOUT 3 — Low Rectangle (109px <= height <= 219px, default 360x184)
     ============================================================================ */
  @media (min-height: 109px) and (max-height: 219px) {
    .sw-pip-player-card {
      display: grid;
      grid-template-columns: 48px minmax(0, 1fr) auto;
      grid-template-rows: 48px auto auto;
      grid-template-areas:
        "art info settings"
        "dock dock dock"
        "controls controls controls";
      align-items: center;
      align-content: space-between;
      column-gap: 4px;
      row-gap: 8px;
      padding: 12px 14px 10px;
    }
    .sw-pip-topbar,
    .sw-pip-stage,
    .sw-pip-stage-overlay {
      display: contents;
    }
    .sw-pip-art {
      grid-area: art;
      width: 48px;
      height: 48px;
      margin-right: 6px;
      border-radius: 6px;
    }
    .sw-pip-info-row {
      grid-area: info;
      padding-top: 0;
    }
    .sw-pip-title {
      font-size: 14px;
      font-weight: 700;
    }
    .sw-pip-artist {
      font-size: 12px;
    }
    .sw-pip-settings-btn {
      grid-area: settings;
      position: static;
      width: 26px;
      height: 26px;
      opacity: 0.48;
    }
    .sw-pip-shell:hover .sw-pip-settings-btn,
    .sw-pip-shell:has(:focus-visible) .sw-pip-settings-btn {
      opacity: 1;
    }
    .sw-pip-dock {
      grid-area: dock;
      display: flex;
      flex-direction: row;
      align-items: center;
      gap: 8px;
    }
    .sw-pip-controls {
      grid-area: controls;
      column-gap: 8px;
    }
    .sw-pip-controls-side {
      gap: 8px;
    }
  }
  @media (min-height: 109px) and (max-height: 174px) {
    .sw-pip-player-card {
      grid-template-columns: 44px minmax(0, 1fr) auto;
      grid-template-rows: 44px 1fr;
      grid-template-areas:
        "art info settings"
        "controls controls controls";
      padding: 12px 14px 14px;
      row-gap: 6px;
    }
    .sw-pip-art {
      width: 44px;
      height: 44px;
    }
    .sw-pip-time {
      display: none !important;
    }
    .sw-pip-dock {
      position: fixed;
      left: 0;
      right: 0;
      bottom: 0;
      display: flex;
      align-items: flex-end;
      gap: 0;
      z-index: 6;
    }
    .sw-pip-scrub {
      height: 8px;
      align-items: flex-end;
    }
    .sw-pip-scrub-rail {
      height: 2.5px;
      border-radius: 0;
    }
    .sw-pip-scrub-thumb {
      top: calc(100% - 1.25px);
    }
    .sw-pip-controls {
      align-self: end;
    }
    .sw-pip-btn {
      width: 28px;
      height: 28px;
    }
    .sw-pip-btn.is-play {
      width: 34px;
      height: 34px;
    }
  }

  /* ============================================================================
     LAYOUT 4 & 5 — Spotify "My Lady" Artwork Showcase & Tall Queue (min-height: 220px)
     ============================================================================ */
  @media (min-height: 220px) {
    .sw-pip-player-card {
      padding: 6px 16px 12px;
      gap: 2px;
    }
    .sw-pip-topbar {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      height: 24px;
      flex: 0 0 auto;
    }
    .sw-pip-settings-btn {
      position: static;
      width: 26px;
      height: 26px;
      margin-left: -4px;
      opacity: 0;
    }
    .sw-pip-shell:hover .sw-pip-settings-btn,
    .sw-pip-shell:has(:focus-visible) .sw-pip-settings-btn {
      opacity: 0.9;
    }
    .sw-pip-shell .sw-pip-settings-btn:hover {
      opacity: 1;
    }
    .sw-pip-stage {
      position: relative;
      flex: 1 1 auto;
      min-height: 0;
      width: 100%;
      display: grid;
      grid-template-rows: minmax(0, 1fr) 32px;
      grid-template-columns: 100%;
      align-items: center;
      justify-items: center;
      row-gap: 6px;
      overflow: visible;
    }
    .sw-pip-art {
      grid-row: 1;
      grid-column: 1;
      width: min(calc(100vw - 32px), calc(100vh - 132px));
      height: auto;
      min-width: 72px;
      max-width: 100%;
      aspect-ratio: 1 / 1;
      margin: 0 auto;
      border-radius: 8px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
    }
    .sw-pip-shell:hover .sw-pip-art::after,
    .sw-pip-shell:has(:focus-visible) .sw-pip-art::after,
    .sw-pip-shell:has(.is-dragging) .sw-pip-art::after {
      opacity: 1;
    }
    .sw-pip-stage-overlay {
      position: absolute;
      inset: 0;
      z-index: 3;
      display: grid;
      grid-template-rows: minmax(0, 1fr) 32px;
      grid-template-columns: 100%;
      align-items: center;
      justify-items: center;
      row-gap: 6px;
      background: transparent;
      opacity: 0;
      pointer-events: none;
      transition: opacity 160ms ease;
    }
    .sw-pip-shell:not(:hover):not(:has(:focus-visible)):not(:has(.is-dragging)) .sw-pip-stage-overlay {
      opacity: 0;
      pointer-events: none;
    }
    .sw-pip-shell:hover .sw-pip-stage-overlay,
    .sw-pip-shell:has(:focus-visible) .sw-pip-stage-overlay,
    .sw-pip-shell:has(.is-dragging) .sw-pip-stage-overlay {
      opacity: 1;
      pointer-events: auto;
    }
    .sw-pip-controls {
      grid-row: 1;
      grid-column: 1;
      margin: 0;
      column-gap: clamp(4px, 2vw, 10px);
    }
    .sw-pip-controls .sw-pip-btn {
      color: rgba(255, 255, 255, 0.88);
    }
    .sw-pip-controls .sw-pip-btn.sw-pip-ctrl-secondary {
      color: rgba(255, 255, 255, 0.72);
    }
    .sw-pip-controls .sw-pip-btn.sw-pip-ctrl-secondary.is-active {
      color: #22d3ee;
    }
    .sw-pip-controls .sw-pip-btn.is-play {
      width: 44px;
      height: 44px;
      color: #09090b;
    }
    .sw-pip-dock {
      grid-row: 2;
      grid-column: 1;
      display: grid;
      grid-template-columns: 1fr 1fr;
      grid-template-rows: auto auto;
      align-items: center;
      row-gap: 2px;
      width: 100%;
    }
    .sw-pip-time.is-pos {
      grid-column: 1;
      grid-row: 1;
      justify-self: start;
    }
    .sw-pip-time.is-dur {
      grid-column: 2;
      grid-row: 1;
      justify-self: end;
    }
    .sw-pip-scrub {
      grid-column: 1 / -1;
      grid-row: 2;
      width: 100%;
      height: 12px;
    }
    .sw-pip-info-row {
      flex: 0 0 auto;
      width: 100%;
      padding-top: 6px;
    }
    .sw-pip-title {
      font-size: 16.5px;
      font-weight: 800;
      letter-spacing: -0.02em;
      line-height: 1.22;
    }
    .sw-pip-artist {
      font-size: 13px;
      color: rgba(244, 244, 245, 0.72);
    }
    .sw-pip-heart-btn {
      margin-right: -4px;
    }
  }

  /* ============================================================================
     LAYOUT 5 — Tall Vertical Window with Spotify Queue (min-height: 440px)
     ============================================================================ */
  @media (min-height: 440px) {
    .sw-pip-shell[data-show-queue="true"] .sw-pip-player-card {
      flex: 0 0 auto;
      padding: 6px 16px 8px;
    }
    .sw-pip-shell[data-show-queue="true"] .sw-pip-stage {
      flex: 0 0 auto;
      grid-template-rows: auto 30px;
      row-gap: 4px;
    }
    .sw-pip-shell[data-show-queue="true"] .sw-pip-stage-overlay {
      grid-template-rows: minmax(0, 1fr) 30px;
      row-gap: 4px;
    }
    .sw-pip-shell[data-show-queue="true"] .sw-pip-art {
      width: clamp(108px, min(50vw, 24vh), 168px);
      height: auto;
    }
    .sw-pip-shell[data-show-queue="true"] .sw-pip-queue-section {
      display: flex;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .sw-pip-btn,
    .sw-pip-scrub-thumb,
    .sw-pip-vol-thumb,
    .sw-pip-switch-knob,
    .sw-pip-prefs-done,
    .sw-pip-art::after,
    .sw-pip-stage-overlay {
      transition: none !important;
    }
  }
`;

export interface PipUpcomingItem {
  id: string;
  track: Track;
}

export interface DocumentPipPlayerProps {
  pipWindow: Window;
  track: Track | null;
  playing: boolean;
  liked: boolean;
  onFavorite?: () => void;
  onTogglePlayback: () => void;
  prev?: () => void;
  next?: () => void;
  onSeek?: (seconds: number) => void;
  shuffle?: boolean;
  repeat?: RepeatMode;
  onToggleShuffle?: () => void;
  onCycleRepeat?: () => void;
  volume?: number;
  muted?: boolean;
  onVolumeChange?: (volume: number) => void;
  onToggleMute?: () => void;
  upcomingTracks?: PipUpcomingItem[];
  onSelectUpcomingTrack?: (id: string) => void;
  onOpenShareStudio?: () => void;
  jamListenerLocked?: boolean;
  onPageHide: () => void;
}

function syncExecCopy(doc: Document | undefined, text: string): boolean {
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const textarea = doc.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
  doc.body.appendChild(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return Boolean(doc.execCommand('copy'));
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = window.setTimeout(() => reject(new Error('Clipboard timeout')), ms);
    promise.then(
      (val) => {
        window.clearTimeout(id);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(id);
        reject(err);
      },
    );
  });
}

async function copyTextInPipWindow(pipWin: Window, text: string, syncSucceeded: boolean): Promise<boolean> {
  const candidates = [pipWin.navigator?.clipboard, navigator.clipboard];
  for (const clip of candidates) {
    if (clip && typeof clip.writeText === 'function') {
      try {
        await withTimeout(clip.writeText(text), 350);
        return true;
      } catch {
        // Denied, unfocused, or timed out: fall through to next candidate
      }
    }
  }
  return syncSucceeded || syncExecCopy(pipWin.document, text);
}

function formatMiniTime(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const mins = Math.floor(safe / 60);
  const rem = String(safe % 60).padStart(2, '0');
  return `${mins}:${rem}`;
}

const repeatLabels: Record<RepeatMode, string> = {
  off: 'Lặp lại · Tắt',
  all: 'Lặp lại · Cả hàng đợi',
  one: 'Lặp lại · Một bài',
};

interface PipVolumeSliderProps {
  value: number;
  onChange: (nextVolume: number) => void;
}

function PipVolumeSlider({ value, onChange }: PipVolumeSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));

  const computeVolume = useCallback((clientX: number, clientY: number): number => {
    const el = trackRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const isVertical = rect.height > rect.width;
    if (isVertical) {
      if (rect.height <= 0) return 0;
      const pct = Math.min(1, Math.max(0, (rect.bottom - clientY) / rect.height));
      return Math.round(pct * 20) / 20;
    }
    if (rect.width <= 0) return 0;
    const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return Math.round(pct * 20) / 20;
  }, []);

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.pointerType === 'mouse') {
      event.preventDefault();
    }
    pointerIdRef.current = event.pointerId;
    setDragging(true);
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic test events may omit pointer capture
    }
    onChange(computeVolume(event.clientX, event.clientY));
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    onChange(computeVolume(event.clientX, event.clientY));
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (pointerIdRef.current !== event.pointerId) return;
    pointerIdRef.current = null;
    setDragging(false);
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release errors
    }
    onChange(computeVolume(event.clientX, event.clientY));
    if (event.pointerType === 'mouse') {
      event.currentTarget.blur();
    }
  };

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    onChange(computeVolume(event.clientX, event.clientY));
    if (event.detail > 0) {
      event.currentTarget.blur();
    }
  };

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
      event.preventDefault();
      onChange(Math.min(1, Math.round((clamped + 0.05) * 20) / 20));
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
      event.preventDefault();
      onChange(Math.max(0, Math.round((clamped - 0.05) * 20) / 20));
    } else if (event.key === 'Home') {
      event.preventDefault();
      onChange(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      onChange(1);
    }
  };

  return (
    <div
      ref={trackRef}
      className={`sw-pip-vol-track${dragging ? ' is-dragging' : ''}`}
      style={{ '--sw-vol': clamped } as CSSProperties}
      role="slider"
      tabIndex={0}
      aria-label="Âm lượng Miniplayer"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => {
        pointerIdRef.current = null;
        setDragging(false);
      }}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <div className="sw-pip-vol-rail">
        <span className="sw-pip-vol-fill" />
      </div>
      <span className="sw-pip-vol-thumb" aria-hidden="true" />
    </div>
  );
}

interface PipScrubDockProps {
  trackDurationMs: number;
  jamListenerLocked: boolean;
  onSeek?: (seconds: number) => void;
}

const PipScrubDock = memo(function PipScrubDock({
  trackDurationMs,
  jamListenerLocked,
  onSeek,
}: PipScrubDockProps) {
  const { position, duration } = usePlaybackProgress();
  const [scrubSec, setScrubSec] = useState<number | null>(null);
  const scrubBarRef = useRef<HTMLDivElement>(null);
  const draggingPointerRef = useRef<number | null>(null);
  const suppressClickSeekRef = useRef(false);

  const effectiveDuration = duration > 0
    ? duration
    : (trackDurationMs > 0 ? Math.round(trackDurationMs / 1000) : 0);

  const displayedPosition = scrubSec !== null ? scrubSec : position;
  const ratio = effectiveDuration > 0
    ? Math.min(1, Math.max(0, displayedPosition / effectiveDuration))
    : 0;

  const computeTargetSec = useCallback(
    (clientX: number): number => {
      const bar = scrubBarRef.current;
      if (!bar || effectiveDuration <= 0) return 0;
      const rect = bar.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      const pct = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return Math.round(pct * effectiveDuration * 10) / 10;
    },
    [effectiveDuration],
  );

  const commitSeek = useCallback(
    (targetSec: number) => {
      if (jamListenerLocked || !onSeek) return;
      playbackProgressStore.setProgress({ position: targetSec });
      onSeek(targetSec);
    },
    [jamListenerLocked, onSeek],
  );

  const handleScrubPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (jamListenerLocked || !onSeek || effectiveDuration <= 0) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    draggingPointerRef.current = event.pointerId;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic events in tests may omit pointer capture
    }
    setScrubSec(computeTargetSec(event.clientX));
  };

  const handleScrubPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingPointerRef.current !== event.pointerId) return;
    setScrubSec(computeTargetSec(event.clientX));
  };

  const handleScrubPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (draggingPointerRef.current !== event.pointerId) return;
    draggingPointerRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release errors
    }
    const targetSec = computeTargetSec(event.clientX);
    setScrubSec(null);
    suppressClickSeekRef.current = true;
    queueMicrotask(() => {
      suppressClickSeekRef.current = false;
    });
    commitSeek(targetSec);
  };

  const handleScrubClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (suppressClickSeekRef.current) {
      suppressClickSeekRef.current = false;
      return;
    }
    if (jamListenerLocked || !onSeek || effectiveDuration <= 0) return;
    commitSeek(computeTargetSec(event.clientX));
  };

  const handleScrubKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (jamListenerLocked || !onSeek || effectiveDuration <= 0) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      commitSeek(Math.min(effectiveDuration, displayedPosition + 5));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      commitSeek(Math.max(0, displayedPosition - 5));
    } else if (event.key === 'Home') {
      event.preventDefault();
      commitSeek(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      commitSeek(effectiveDuration);
    }
  };

  return (
    <div className="sw-pip-dock">
      <span className="sw-pip-time is-pos">
        {formatMiniTime(displayedPosition)}
      </span>

      <div
        ref={scrubBarRef}
        className={`sw-pip-scrub${scrubSec !== null ? ' is-dragging' : ''}${jamListenerLocked || effectiveDuration <= 0 || !onSeek ? ' is-disabled' : ''}`}
        data-testid="pip-scrub-bar"
        role="slider"
        tabIndex={!jamListenerLocked && effectiveDuration > 0 && onSeek ? 0 : -1}
        aria-disabled={jamListenerLocked || effectiveDuration <= 0 || !onSeek}
        aria-label="Tua bài hát"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, Math.round(effectiveDuration))}
        aria-valuenow={Math.round(displayedPosition)}
        aria-valuetext={`${formatMiniTime(displayedPosition)} / ${formatMiniTime(effectiveDuration)}`}
        onPointerDown={handleScrubPointerDown}
        onPointerMove={handleScrubPointerMove}
        onPointerUp={handleScrubPointerUp}
        onPointerCancel={() => {
          draggingPointerRef.current = null;
          setScrubSec(null);
        }}
        onClick={handleScrubClick}
        onKeyDown={handleScrubKeyDown}
      >
        <div className="sw-pip-scrub-rail">
          <span className="sw-pip-scrub-fill" style={{ transform: `scaleX(${ratio})` }} />
        </div>
        <span className="sw-pip-scrub-thumb" style={{ left: `${ratio * 100}%` }} aria-hidden="true" />
      </div>

      <span className="sw-pip-time is-dur">
        {formatMiniTime(effectiveDuration)}
      </span>
    </div>
  );
});

const PipQueueSection = memo(function PipQueueSection({
  visibleUpcoming,
  jamListenerLocked,
  onSelectUpcomingTrack,
}: {
  visibleUpcoming: PipUpcomingItem[];
  jamListenerLocked: boolean;
  onSelectUpcomingTrack?: (id: string) => void;
}) {
  return (
    <section className="sw-pip-queue-section" data-testid="pip-queue-section" aria-label="Hàng đợi">
      <div className="sw-pip-queue-divider">
        <span className="sw-pip-queue-line" aria-hidden="true" />
        <span className="sw-pip-queue-label">Hàng đợi</span>
        <span className="sw-pip-queue-line" aria-hidden="true" />
      </div>

      <div className="sw-pip-queue-list">
        {visibleUpcoming.length > 0 ? (
          visibleUpcoming.map((item) => {
            const itemTitle = stripRedundantArtistPrefix(
              cleanMusicTitle(item.track.title) || item.track.title,
              item.track.artist,
            );
            const durLabel = item.track.duration_ms > 0
              ? formatMiniTime(Math.round(item.track.duration_ms / 1000))
              : '';
            return (
              <button
                key={item.id}
                type="button"
                className="sw-pip-queue-item"
                data-testid="pip-queue-item"
                disabled={jamListenerLocked}
                onClick={() => {
                  if (jamListenerLocked) return;
                  onSelectUpcomingTrack?.(item.id);
                }}
              >
                <span className="sw-pip-queue-line-text" title={`${itemTitle} · ${item.track.artist}`}>
                  <span className="sw-pip-queue-title">{itemTitle}</span>
                  <span className="sw-pip-queue-artist">{` · ${item.track.artist}`}</span>
                </span>
                {durLabel ? <> <span className="sw-pip-queue-dur">{durLabel}</span></> : null}
              </button>
            );
          })
        ) : (
          <p className="sw-pip-queue-empty">Chưa có bài tiếp theo trong hàng đợi.</p>
        )}
      </div>
    </section>
  );
});

export function DocumentPipPlayer({
  pipWindow,
  track,
  playing,
  liked,
  onFavorite,
  onTogglePlayback,
  prev,
  next,
  onSeek,
  shuffle = false,
  repeat = 'off',
  onToggleShuffle,
  onCycleRepeat,
  volume = 1,
  muted = false,
  onVolumeChange,
  onToggleMute,
  upcomingTracks = [],
  onSelectUpcomingTrack,
  onOpenShareStudio,
  jamListenerLocked = false,
  onPageHide,
}: DocumentPipPlayerProps) {
  const { url: baseCoverUrl, isYt } = useMemo(() => resolveHighResTrackArtwork(track), [track]);
  const artCandidates = useMemo(() => buildArtworkCandidateChain(baseCoverUrl), [baseCoverUrl]);
  const [artTier, setArtTier] = useState<{ base: string | null; idx: number }>({
    base: baseCoverUrl,
    idx: 0,
  });
  const activeArtIdx = artTier.base === baseCoverUrl ? artTier.idx : 0;
  const coverUrl = artCandidates[activeArtIdx] ?? null;

  const adaptiveRgb = useAdaptiveArtworkRgb(baseCoverUrl ?? undefined, track?.id ?? 'pip');

  const [adaptiveBg, setAdaptiveBg] = useState<boolean>(() => readBoolPref(PIP_ADAPTIVE_BG_KEY, true));
  const [showQueue, setShowQueue] = useState<boolean>(() => readBoolPref(PIP_SHOW_QUEUE_KEY, true));
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [shareCopied, setShareCopied] = useState(false);

  const shareTimerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
    }
  }, []);

  const audibleVolume = muted ? 0 : volume;

  const displayTitle = track
    ? stripRedundantArtistPrefix(cleanMusicTitle(track.title) || track.title, track.artist)
    : 'Chưa chọn bài';
  const displayArtist = track?.artist || 'SW Music';

  useEffect(() => {
    const pipDoc = pipWindow.document;
    if (!pipDoc) return;

    if (!pipDoc.head.querySelector('style[data-sw-pip-styles]')) {
      const fontLinks = document.head.querySelectorAll<HTMLLinkElement>(
        'link[href*="fonts.googleapis.com"], link[href*="fonts.gstatic.com"]',
      );
      fontLinks.forEach((link) => {
        const clone = pipDoc.createElement('link');
        clone.rel = link.rel;
        clone.href = link.href;
        if (link.crossOrigin) clone.crossOrigin = link.crossOrigin;
        pipDoc.head.appendChild(clone);
      });

      const styleEl = pipDoc.createElement('style');
      styleEl.setAttribute('data-sw-pip-styles', 'true');
      styleEl.textContent = PIP_STYLES;
      pipDoc.head.appendChild(styleEl);
    }

    const handleHide = () => onPageHide();
    const handleMainUnload = () => {
      try {
        if (!pipWindow.closed) pipWindow.close();
      } catch {
        // Window may already be closing
      }
    };

    pipWindow.addEventListener('pagehide', handleHide);
    window.addEventListener('beforeunload', handleMainUnload);
    return () => {
      pipWindow.removeEventListener('pagehide', handleHide);
      window.removeEventListener('beforeunload', handleMainUnload);
    };
  }, [onPageHide, pipWindow]);

  useEffect(() => {
    if (!pipWindow.document) return;
    const titleStr = track ? displayTitle : 'SW Music';
    pipWindow.document.title = `${titleStr} — SW Music`;
  }, [displayTitle, pipWindow, track]);

  useEffect(() => {
    if (!prefsOpen || !pipWindow.document) return undefined;
    const pipDoc = pipWindow.document;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setPrefsOpen(false);
      }
    };
    pipDoc.addEventListener('keydown', onKeyDown, true);
    return () => {
      pipDoc.removeEventListener('keydown', onKeyDown, true);
    };
  }, [pipWindow, prefsOpen]);

  const visibleUpcoming = useMemo(() => upcomingTracks.slice(0, 15), [upcomingTracks]);
  const shareable = isShareableTrack(track);

  const showCopiedToast = useCallback(() => {
    setShareCopied(true);
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
    }
    shareTimerRef.current = window.setTimeout(() => {
      setShareCopied(false);
    }, 2200);
  }, []);

  const handleCopyShareLink = useCallback(() => {
    const shareUrl = buildTrackShareUrl(track, 0, window.location.origin);
    if (!shareUrl) return;
    const syncOk = syncExecCopy(pipWindow.document, shareUrl);
    if (syncOk) {
      showCopiedToast();
    }
    void copyTextInPipWindow(pipWindow, shareUrl, syncOk).then((copied) => {
      if (copied) {
        showCopiedToast();
      } else {
        onOpenShareStudio?.();
      }
    });
  }, [onOpenShareStudio, pipWindow, showCopiedToast, track]);

  const blurIfMouse = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.detail > 0) event.currentTarget.blur();
  };

  const preventMouseFocus = (event: ReactMouseEvent<HTMLElement>) => {
    if (event.button === 0) event.preventDefault();
  };

  const handleVolWrapMouseLeave = (event: ReactMouseEvent<HTMLDivElement>) => {
    const active = event.currentTarget.ownerDocument.activeElement as HTMLElement | null;
    if (active && event.currentTarget.contains(active) && typeof active.blur === 'function') {
      try {
        if (!active.matches(':focus-visible')) active.blur();
      } catch {
        active.blur();
      }
    }
  };

  if (!pipWindow.document?.body) return null;

  return createPortal(
    <div
      className="sw-pip-shell"
      data-testid="document-pip-player"
      data-adaptive={adaptiveBg ? 'true' : 'false'}
      data-show-queue={showQueue ? 'true' : 'false'}
      style={{ '--adaptive-rgb': adaptiveRgb } as CSSProperties}
    >
      {prefsOpen ? (
        <div
          className="sw-pip-prefs-screen"
          data-testid="pip-settings-screen"
          role="dialog"
          aria-label="Cài đặt trình phát nổi"
        >
          <h2 className="sw-pip-prefs-title">Cài đặt trình phát nổi</h2>

          <div className="sw-pip-prefs-list">
            <button
              type="button"
              role="switch"
              aria-checked={adaptiveBg}
              className="sw-pip-switch-row"
              onClick={() => {
                const nextVal = !adaptiveBg;
                setAdaptiveBg(nextVal);
                writeBoolPref(PIP_ADAPTIVE_BG_KEY, nextVal);
              }}
            >
              <span>Màu nền theo ảnh bìa</span>
              <span className="sw-pip-switch-pill" aria-hidden="true">
                <span className="sw-pip-switch-knob" />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={showQueue}
              className="sw-pip-switch-row"
              onClick={() => {
                const nextVal = !showQueue;
                setShowQueue(nextVal);
                writeBoolPref(PIP_SHOW_QUEUE_KEY, nextVal);
              }}
            >
              <span>Hàng đợi</span>
              <span className="sw-pip-switch-pill" aria-hidden="true">
                <span className="sw-pip-switch-knob" />
              </span>
            </button>
          </div>

          <button
            type="button"
            className="sw-pip-prefs-done"
            data-testid="pip-settings-done"
            onClick={() => setPrefsOpen(false)}
          >
            Xong
          </button>
        </div>
      ) : (
        <>
          <div className="sw-pip-player-card">
            <div className="sw-pip-topbar">
              <button
                type="button"
                className="sw-pip-btn sw-pip-settings-btn"
                data-testid="pip-settings-btn"
                aria-label="Tùy chỉnh trình phát nổi"
                aria-expanded={prefsOpen}
                onClick={() => setPrefsOpen(true)}
              >
                <SlidersHorizontal size={15} aria-hidden="true" />
              </button>
            </div>

            <div className="sw-pip-stage">
              <div className="sw-pip-art" aria-hidden="true">
                <Disc3 size={24} />
                {coverUrl && (
                  <img
                    key={coverUrl}
                    src={coverUrl}
                    alt=""
                    className={isFourByThreeYouTubeThumb(coverUrl, isYt) ? 'is-yt-crop' : undefined}
                    onLoad={(e) => {
                      if (activeArtIdx + 1 < artCandidates.length && e.currentTarget.naturalWidth <= 160) {
                        setArtTier({ base: baseCoverUrl, idx: activeArtIdx + 1 });
                      }
                    }}
                    onError={() => setArtTier({ base: baseCoverUrl, idx: activeArtIdx + 1 })}
                  />
                )}
              </div>

              <div className="sw-pip-stage-overlay">
                <div className="sw-pip-controls">
                  <div className="sw-pip-controls-side is-left">
                    <div
                      className="sw-pip-vol-wrap"
                      onMouseLeave={handleVolWrapMouseLeave}
                    >
                      <button
                        type="button"
                        className="sw-pip-btn"
                        aria-label={audibleVolume === 0 ? 'Bật âm' : 'Tắt âm'}
                        disabled={!onToggleMute}
                        onMouseDown={preventMouseFocus}
                        onClick={(e) => {
                          blurIfMouse(e);
                          onToggleMute?.();
                        }}
                      >
                        {audibleVolume === 0 ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
                      </button>
                      {onVolumeChange && (
                        <div className="sw-pip-vol-pop">
                          <PipVolumeSlider value={audibleVolume} onChange={onVolumeChange} />
                        </div>
                      )}
                    </div>

                    {onToggleShuffle && (
                      <button
                        type="button"
                        className={`sw-pip-btn sw-pip-ctrl-secondary${shuffle ? ' is-active' : ''}`}
                        aria-label="Xáo trộn"
                        aria-pressed={shuffle}
                        disabled={jamListenerLocked}
                        onClick={(e) => {
                          if (e.detail > 0) e.currentTarget.blur();
                          onToggleShuffle();
                        }}
                      >
                        <Shuffle size={15} aria-hidden="true" />
                      </button>
                    )}

                    <button
                      type="button"
                      className="sw-pip-btn"
                      aria-label="Bài trước"
                      disabled={jamListenerLocked || !track || !prev}
                      onClick={(e) => {
                        if (e.detail > 0) e.currentTarget.blur();
                        prev?.();
                      }}
                    >
                      <SkipBack size={17} fill="currentColor" aria-hidden="true" />
                    </button>
                  </div>

                  <button
                    type="button"
                    className="sw-pip-btn is-play"
                    aria-label={playing ? 'Tạm dừng' : 'Phát'}
                    disabled={jamListenerLocked || !track}
                    onClick={(e) => {
                      if (e.detail > 0) e.currentTarget.blur();
                      onTogglePlayback();
                    }}
                  >
                    {playing ? (
                      <Pause size={18} fill="currentColor" aria-hidden="true" />
                    ) : (
                      <Play size={18} fill="currentColor" style={{ transform: 'translateX(1px)' }} aria-hidden="true" />
                    )}
                  </button>

                  <div className="sw-pip-controls-side is-right">
                    <button
                      type="button"
                      className="sw-pip-btn"
                      aria-label="Bài tiếp theo"
                      disabled={jamListenerLocked || !track || !next}
                      onClick={(e) => {
                        if (e.detail > 0) e.currentTarget.blur();
                        next?.();
                      }}
                    >
                      <SkipForward size={17} fill="currentColor" aria-hidden="true" />
                    </button>

                    {onCycleRepeat && (
                      <button
                        type="button"
                        className={`sw-pip-btn sw-pip-ctrl-secondary${repeat !== 'off' ? ' is-active' : ''}`}
                        aria-label={repeatLabels[repeat]}
                        disabled={jamListenerLocked}
                        onClick={(e) => {
                          if (e.detail > 0) e.currentTarget.blur();
                          onCycleRepeat();
                        }}
                      >
                        {repeat === 'one' ? <Repeat1 size={15} aria-hidden="true" /> : <Repeat size={15} aria-hidden="true" />}
                      </button>
                    )}

                    <button
                      type="button"
                      className={`sw-pip-btn sw-pip-share-ctrl${shareCopied ? ' is-liked' : ''}`}
                      data-testid="pip-share-btn"
                      aria-label="Chia sẻ bài hát"
                      title={shareCopied ? 'Đã sao chép liên kết' : 'Sao chép liên kết chia sẻ'}
                      disabled={!shareable}
                      onClick={(e) => {
                        if (e.detail > 0) e.currentTarget.blur();
                        handleCopyShareLink();
                      }}
                    >
                      {shareCopied ? <Check size={15} aria-hidden="true" /> : <Share size={15} aria-hidden="true" />}
                    </button>
                  </div>
                </div>

                <PipScrubDock
                  trackDurationMs={track?.duration_ms ?? 0}
                  jamListenerLocked={jamListenerLocked}
                  onSeek={onSeek}
                />
              </div>
            </div>

            <div className="sw-pip-info-row">
              <div className="sw-pip-meta">
                <p className="sw-pip-title" title={track?.title}>{displayTitle}</p>
                <p className="sw-pip-artist" title={displayArtist}>
                  {jamListenerLocked ? `${displayArtist} • Đồng bộ cùng Chủ phòng` : displayArtist}
                </p>
              </div>

              <div className="sw-pip-info-actions">
                <button
                  type="button"
                  className={`sw-pip-btn sw-pip-heart-btn${liked ? ' is-liked' : ''}`}
                  aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
                  disabled={!track || !onFavorite}
                  onClick={onFavorite}
                >
                  <Heart
                    size={16}
                    fill={liked ? '#22d3ee' : 'none'}
                    color={liked ? '#22d3ee' : 'currentColor'}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>

            {/* Inline controls for Layout 1 & 2 horizontal strips (max-height: 108px) */}
            <div className="sw-pip-inline-controls">
              <button
                type="button"
                className={`sw-pip-btn is-strip-300${liked ? ' is-liked' : ''}`}
                aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
                disabled={!track || !onFavorite}
                onClick={onFavorite}
              >
                <Heart
                  size={15}
                  fill={liked ? '#22d3ee' : 'none'}
                  color={liked ? '#22d3ee' : 'currentColor'}
                  aria-hidden="true"
                />
              </button>

              {onToggleMute && (
                <div className="sw-pip-vol-wrap is-strip-440" onMouseLeave={handleVolWrapMouseLeave}>
                  <button
                    type="button"
                    className="sw-pip-btn"
                    aria-label={audibleVolume === 0 ? 'Bật âm' : 'Tắt âm'}
                    onMouseDown={preventMouseFocus}
                    onClick={(e) => {
                      blurIfMouse(e);
                      onToggleMute();
                    }}
                  >
                    {audibleVolume === 0 ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
                  </button>
                  {onVolumeChange && (
                    <div className="sw-pip-vol-pop">
                      <PipVolumeSlider value={audibleVolume} onChange={onVolumeChange} />
                    </div>
                  )}
                </div>
              )}

              {onToggleShuffle && (
                <button
                  type="button"
                  className={`sw-pip-btn is-strip-540${shuffle ? ' is-active' : ''}`}
                  aria-label="Xáo trộn"
                  aria-pressed={shuffle}
                  disabled={jamListenerLocked}
                  onClick={onToggleShuffle}
                >
                  <Shuffle size={14} aria-hidden="true" />
                </button>
              )}

              <button
                type="button"
                className="sw-pip-btn is-strip-300"
                aria-label="Bài trước"
                disabled={jamListenerLocked || !track || !prev}
                onClick={prev}
              >
                <SkipBack size={16} fill="currentColor" aria-hidden="true" />
              </button>

              <button
                type="button"
                className="sw-pip-btn is-play"
                aria-label={playing ? 'Tạm dừng' : 'Phát'}
                disabled={jamListenerLocked || !track}
                onClick={onTogglePlayback}
              >
                {playing ? (
                  <Pause size={16} fill="currentColor" aria-hidden="true" />
                ) : (
                  <Play size={16} fill="currentColor" style={{ transform: 'translateX(1px)' }} aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                className="sw-pip-btn"
                aria-label="Bài tiếp theo"
                disabled={jamListenerLocked || !track || !next}
                onClick={next}
              >
                <SkipForward size={16} fill="currentColor" aria-hidden="true" />
              </button>

              {onCycleRepeat && (
                <button
                  type="button"
                  className={`sw-pip-btn is-strip-540${repeat !== 'off' ? ' is-active' : ''}`}
                  aria-label={repeatLabels[repeat]}
                  disabled={jamListenerLocked}
                  onClick={onCycleRepeat}
                >
                  {repeat === 'one' ? <Repeat1 size={14} aria-hidden="true" /> : <Repeat size={14} aria-hidden="true" />}
                </button>
              )}

              <button
                type="button"
                className={`sw-pip-btn is-strip-540${shareCopied ? ' is-liked' : ''}`}
                aria-label="Chia sẻ bài hát"
                title={shareCopied ? 'Đã sao chép liên kết' : 'Sao chép liên kết chia sẻ'}
                disabled={!shareable}
                onClick={handleCopyShareLink}
              >
                {shareCopied ? <Check size={14} aria-hidden="true" /> : <Share size={14} aria-hidden="true" />}
              </button>
            </div>
          </div>

          <PipQueueSection
            visibleUpcoming={visibleUpcoming}
            jamListenerLocked={jamListenerLocked}
            onSelectUpcomingTrack={onSelectUpcomingTrack}
          />
        </>
      )}

      {shareCopied && (
        <div className="sw-pip-toast" data-testid="pip-share-toast" role="status" aria-live="polite">
          <span className="sw-pip-toast-text">Đã sao chép liên kết</span>
          {onOpenShareStudio && (
            <button
              type="button"
              className="sw-pip-toast-action"
              onClick={() => {
                setShareCopied(false);
                onOpenShareStudio();
              }}
            >
              Thẻ lời bài hát
            </button>
          )}
        </div>
      )}
    </div>,
    pipWindow.document.body,
  );
}
