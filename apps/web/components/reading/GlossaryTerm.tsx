/**
 * GlossaryTerm Component
 *
 * Inline component for glossary terms with hover tooltip and click interaction.
 * - Renders term in italic font style with blue color #1A5A96
 * - Displays info icon (ⓘ) before term in interactive mode
 * - Supports interactive (full reading view) and non-interactive (modal preview) modes
 * - Desktop: shows tooltip on hover after 200ms delay
 * - All devices: opens glossary sidebar on click
 *
 * Requirements: 11.1, 11.2, 11.3, 11.8, 11.17
 */

'use client';

import React, { useState, useRef, useCallback, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import type { GlossaryTermProps } from '@repo/data';
import { useGlossaryStore } from '../../stores/glossary-store';
import { useUIStore } from '../../lib/stores/ui-store';
import { parseTextWithMarkers } from '../../lib/text-parsing';
import './GlossaryTerm.css';

const definitionToPlainText = (definition: string): string =>
  definition
    .replace(/\[REF:term:[^:\]]*:([^\]]*)\]/g, '$1')
    .replace(/\[REF:[^\]]*?:([^:\]]*)\]/g, (match, last: string) =>
      /^(short|long|medium|number|shortNum)$/.test(last) || match.startsWith('[REF:table-note') ? '' : last)
    .replace(/\[[A-Z]+:[^\]]*\]/g, '')
    .replace(/[_^]\{([^}]*)\}/g, '$1')
    .replace(/\s+([.,;:])/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

export const GlossaryTerm: React.FC<GlossaryTermProps> = ({
  termId,
  text,
  interactive = true,
}) => {
  const [showTooltip, setShowTooltip] = useState(false);
  const [tooltipPosition, setTooltipPosition] = useState({ top: 0, left: 0, arrowLeft: 0 });
  const [tooltipPlacement, setTooltipPlacement] = useState<'top' | 'bottom'>('top');
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const termRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLSpanElement>(null);
  const hoveredLineRef = useRef(0);

  const getTerm = useGlossaryStore((s) => s.getTerm);
  const loadGlossary = useGlossaryStore((s) => s.loadGlossary);
  const glossaryMap = useGlossaryStore((s) => s.glossaryMap);

  const openGlossarySidebar = useUIStore((s) => s.openGlossarySidebar);

  // Ensure glossary data is loaded
  useEffect(() => {
    if (interactive && glossaryMap.size === 0) {
      loadGlossary();
    }
  }, [interactive, glossaryMap.size, loadGlossary]);

  const definition = getTerm(termId) ?? getTerm(text);

  const handleMouseEnter = useCallback((e: React.MouseEvent<HTMLSpanElement>) => {
    if (!interactive || !definition) return;
    const lineRects = Array.from(e.currentTarget.getClientRects());
    hoveredLineRef.current = Math.max(
      0,
      lineRects.findIndex(
        (rect) =>
          e.clientX >= rect.left - 1 &&
          e.clientX <= rect.right + 1 &&
          e.clientY >= rect.top - 1 &&
          e.clientY <= rect.bottom + 1
      )
    );
    hoverTimeoutRef.current = setTimeout(() => {
      setShowTooltip(true);
    }, 200);
  }, [interactive, definition]);

  const handleMouseLeave = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    setShowTooltip(false);
  }, []);

  const handleClick = useCallback(() => {
    if (!interactive) return;
    // Close tooltip if open
    setShowTooltip(false);
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    openGlossarySidebar(definition?.id ?? termId);
  }, [interactive, definition, termId, openGlossarySidebar]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (!interactive) return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        handleClick();
      }
    },
    [interactive, handleClick]
  );

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
      }
    };
  }, []);

  const updateTooltipPosition = useCallback(() => {
    if (!showTooltip || !termRef.current || !tooltipRef.current) return;

    const spacing = 8;
    const viewportPadding = 8;
    const termRect =
      termRef.current.getClientRects()[hoveredLineRef.current] ??
      termRef.current.getBoundingClientRect();
    const tooltipRect = tooltipRef.current.getBoundingClientRect();

    const termCenter = termRect.left + termRect.width / 2;
    let left = termCenter - tooltipRect.width / 2;
    left = Math.max(
      viewportPadding,
      Math.min(left, window.innerWidth - tooltipRect.width - viewportPadding)
    );
    const arrowLeft = Math.max(16, Math.min(termCenter - left, tooltipRect.width - 16));

    const topPlacement = termRect.top - tooltipRect.height - spacing;
    if (topPlacement >= viewportPadding) {
      setTooltipPlacement('top');
      setTooltipPosition({ top: topPlacement, left, arrowLeft });
      return;
    }

    const bottomPlacement = termRect.bottom + spacing;
    setTooltipPlacement('bottom');
    setTooltipPosition({ top: bottomPlacement, left, arrowLeft });
  }, [showTooltip]);

  useLayoutEffect(() => {
    if (!showTooltip) return;
    updateTooltipPosition();
  }, [showTooltip, updateTooltipPosition]);

  useEffect(() => {
    if (!showTooltip) return;

    window.addEventListener('resize', updateTooltipPosition);
    window.addEventListener('scroll', updateTooltipPosition, true);

    return () => {
      window.removeEventListener('resize', updateTooltipPosition);
      window.removeEventListener('scroll', updateTooltipPosition, true);
    };
  }, [showTooltip, updateTooltipPosition]);

  const hasNoDefinition = glossaryMap.size > 0 && !definition;

  // Non-interactive mode: plain italic text, no icon, no interactions
  if (!interactive || hasNoDefinition) {
    return (
      <span
        className={`glossary-term glossary-term--non-interactive${hasNoDefinition ? ' glossary-term--undefined' : ''}`}
      >
        {text}
      </span>
    );
  }

  return (
    <span
      ref={termRef}
      className="glossary-term glossary-term--interactive"
      role="button"
      tabIndex={0}
      aria-label={`Glossary term: ${text}${definition ? `. ${definitionToPlainText(definition.definition)}` : ''}`}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
    >
      <span className="glossary-term__icon" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M13 8C13 8.55208 12.5521 9 12 9C11.4479 9 11 8.55208 11 8C11 7.44792 11.4479 7 12 7C12.5521 7 13 7.44792 13 8ZM10 11C10 10.6313 10.2979 10.3333 10.6667 10.3333H12C12.3688 10.3333 12.6667 10.6313 12.6667 11V15.6667H13.3333C13.7021 15.6667 14 15.9646 14 16.3333C14 16.7021 13.7021 17 13.3333 17H10.6667C10.2979 17 10 16.7021 10 16.3333C10 15.9646 10.2979 15.6667 10.6667 15.6667H11.3333V11.6667H10.6667C10.2979 11.6667 10 11.3688 10 11Z" fill="white"/>
        </svg>
      </span>{text}
      {showTooltip && definition && typeof document !== 'undefined' &&
        createPortal(
          <span
            ref={tooltipRef}
            className={`glossary-tooltip glossary-tooltip--portal glossary-tooltip--${tooltipPlacement}`}
            role="tooltip"
            style={
              {
                top: `${tooltipPosition.top}px`,
                left: `${tooltipPosition.left}px`,
                '--glossary-tooltip-arrow-left': `${tooltipPosition.arrowLeft}px`,
              } as React.CSSProperties
            }
          >
            <span className="glossary-tooltip__term">{definition.term}</span>
            <span className="glossary-tooltip__definition">
              {parseTextWithMarkers(definition.definition, [], false)}
            </span>
          </span>
          ,
          document.body
        )}
    </span>
  );
};
