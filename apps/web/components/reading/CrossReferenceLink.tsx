'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { isModalReference, parseReferenceId } from '../../lib/cross-reference';
import { resolvePartAppendixForEffectiveDate } from '../../lib/revision-resolver';
import { useCrossReferenceContext } from './CrossReferenceContext';
import { useNavigationStore, type NavigationNode } from '../../stores/navigation-store';
import { useStandardsMapStore, type StandardReferenceEntry } from '../../stores/standards-map-store';
import { useSpectablesMapStore } from '../../stores/spectables-map-store';
import { useAppendixStore } from '../../lib/stores/appendix-store';
import { useUIStore } from '../../lib/stores/ui-store';
import './CrossReferenceLink.css';

interface CrossReferenceLinkProps {
  referenceId: string;
  displayText: string;
  format?: 'short' | 'long' | 'medium' | 'title' | 'number' | 'shortNum';
  interactive?: boolean;
  preserveDisplayText?: boolean;
  currentDivision?: string;
  followedByPeriod?: boolean;
  tableNote?: boolean;
  openingText?: string;
  closingText?: string;
}

type ApplicationNoteMeta = {
  id: string;
  number?: string;
  title?: string;
};

type PartAppendixPayload = {
  application_notes?: ApplicationNoteMeta[];
};

const normalizeStandardsKey = (value: string): string =>
  value.replace(/[^a-z0-9.]/gi, '').toLowerCase();

const isHttpReference = (value: string): boolean => /^https?:\/\//i.test(value.trim());

const ensureTrailingPeriodInNumberTitle = (value: string): string =>
  value.replace(/^(\d+(?:\.\d+)+)(?!\.)\s+/, '$1. ');

export const CrossReferenceLink: React.FC<CrossReferenceLinkProps> = ({
  referenceId,
  displayText,
  format,
  interactive = true,
  preserveDisplayText = false,
  currentDivision,
  followedByPeriod = false,
  tableNote = false,
  openingText,
  closingText,
}) => {
  const { openReference, navigateReference } = useCrossReferenceContext();
  const searchParams = useSearchParams();
  const version = searchParams.get('version') || '2024';
  const effectiveDate = searchParams.get('date') || undefined;
  const fetchAppendix = useAppendixStore((s) => s.fetchAppendix);
  const fetchStandardsMap = useStandardsMapStore((s) => s.fetchStandardsMap);
  const fetchSpectablesMap = useSpectablesMapStore((s) => s.fetchSpectablesMap);
  const openGlossarySidebar = useUIStore((s) => s.openGlossarySidebar);
  const navigationTree = useNavigationStore((s) => s.navigationTree);
  const [appnoteDisplayText, setAppnoteDisplayText] = useState<string | null>(null);
  const [standardsDisplayText, setStandardsDisplayText] = useState<string | null>(null);
  const [spectableDisplayText, setSpectableDisplayText] = useState<string | null>(null);

  const findNodeById = (
    nodes: NavigationNode[],
    targetId: string
  ): NavigationNode | null => {
    for (const node of nodes) {
      if (node.id.toLowerCase() === targetId.toLowerCase()) {
        return node;
      }

      if (node.children && node.children.length > 0) {
        const found = findNodeById(node.children, targetId);
        if (found) return found;
      }
    }

    return null;
  };

  const resolvedDisplayText =
    format === 'title' && !preserveDisplayText
      ? ensureTrailingPeriodInNumberTitle(
          findNodeById(navigationTree, referenceId)?.title || displayText
        )
      : displayText;

  const trailingClauseQualifier =
    resolvedDisplayText.match(/(\([A-Za-z0-9]+\))\.?\s*$/)?.[1] || '';

  const parsedReference = useMemo(() => parseReferenceId(referenceId), [referenceId]);
  const glossaryTermMatch = referenceId.match(/^term:(.+)$/i);
  const glossaryTermId = glossaryTermMatch?.[1]?.trim() || '';
  const isGlossaryTermReference = Boolean(glossaryTermId);
  const isPartAppendixAppnote =
    parsedReference?.kind === 'part_appendix' && Boolean(parsedReference.appnote);
  const isSpectableTableRef =
    parsedReference?.kind === 'spectables' && Boolean(parsedReference.table);
  const shouldResolveAppnoteDisplayText = isPartAppendixAppnote && !preserveDisplayText;
  const shouldResolveSpectableDisplayText = isSpectableTableRef && !preserveDisplayText;
  const standardsMatch = referenceId.match(/^(standard|external):(.+)$/i);
  const standardsType = standardsMatch?.[1]?.toLowerCase() as 'standard' | 'external' | undefined;
  const standardsRefId = standardsMatch?.[2]?.trim() || '';
  const isStandardsReference = Boolean(standardsMatch && standardsRefId);
  const isExternalReference = standardsType === 'external';
  const isExternalUrlReference = isExternalReference && isHttpReference(standardsRefId);
  const isNonLinkExternalReference = isExternalReference && !isExternalUrlReference;
  const hasExplicitStandardsLabel =
    isStandardsReference &&
    displayText.trim().length > 0 &&
    normalizeStandardsKey(displayText) !== normalizeStandardsKey(standardsRefId);

  useEffect(() => {
    let active = true;

    const resolveAppNoteDisplayText = async () => {
      if (
        !shouldResolveAppnoteDisplayText ||
        !parsedReference ||
        parsedReference.kind !== 'part_appendix' ||
        !parsedReference.part
      ) {
        if (active) {
          setAppnoteDisplayText(null);
        }
        return;
      }

      const partNumber = parsedReference.part;
      const tokenMatch = referenceId.match(/\.appnote([A-Za-z0-9]+)/i);
      const appnoteToken = tokenMatch?.[1] || parsedReference.appnote || '';
      const notePrefix = `${parsedReference.division}.part${partNumber}.appendix.appnote${appnoteToken}`;

      let notesMap: Map<string, ApplicationNoteMeta>;
      try {
        const appendixPayload = (await fetchAppendix(
          version,
          parsedReference.division,
          partNumber
        )) as PartAppendixPayload;
        const resolvedAppendixPayload = resolvePartAppendixForEffectiveDate(
          appendixPayload as any,
          effectiveDate
        ) as PartAppendixPayload;
        notesMap = new Map<string, ApplicationNoteMeta>();
        for (const note of resolvedAppendixPayload.application_notes || []) {
          notesMap.set(note.id, note);
        }
      } catch {
        if (active) {
          setAppnoteDisplayText(null);
        }
        return;
      }

      let matchedNote: ApplicationNoteMeta | undefined;
      for (const note of notesMap.values()) {
        if (note.id.startsWith(notePrefix)) {
          matchedNote = note;
          break;
        }
      }

      if (!matchedNote?.number) {
        if (active) {
          setAppnoteDisplayText(null);
        }
        return;
      }

      const rawNumber = matchedNote.number;
      const prefixedNumber = rawNumber.startsWith('A-') ? rawNumber : `A-${rawNumber}`;
      const noteLabel = `Note ${prefixedNumber}`;
      // Derive canonical division letter (e.g. "BV2" → "B") from the note's division path
      const divCode = parsedReference.division.replace(/^nbc\.div/i, '');
      const canonicalLetter = divCode.match(/^([A-Za-z])/)?.[1]?.toUpperCase() || divCode;
      const isCrossDivision = currentDivision && canonicalLetter !== currentDivision;
      const longLabel = isCrossDivision
        ? `${noteLabel} of Division ${canonicalLetter}`
        : matchedNote.title && matchedNote.title.trim()
          ? `${noteLabel} ${matchedNote.title.trim()}`
          : noteLabel;
      const omitNoteWord = format === 'number' || !/^Note\b/i.test(displayText.trim());
      const nextText = omitNoteWord ? prefixedNumber : format === 'long' ? longLabel : noteLabel;

      if (active) {
        setAppnoteDisplayText(nextText);
      }
    };

    resolveAppNoteDisplayText();
    return () => {
      active = false;
    };
  }, [currentDivision, displayText, effectiveDate, fetchAppendix, format, parsedReference, referenceId, shouldResolveAppnoteDisplayText, version]);

  useEffect(() => {
    let active = true;

    const resolveStandardsDisplayText = async () => {
      if (!isStandardsReference || hasExplicitStandardsLabel || isExternalReference) {
        if (active) {
          setStandardsDisplayText(null);
        }
        return;
      }

      let standardsMap: Record<string, StandardReferenceEntry>;
      try {
        standardsMap = await fetchStandardsMap(version);
      } catch {
        if (active) {
          setStandardsDisplayText(null);
        }
        return;
      }

      const normalizedRefId = normalizeStandardsKey(standardsRefId);
      const matchedEntry = Object.entries(standardsMap).find(([key, value]) => {
        if (normalizeStandardsKey(key) === normalizedRefId) return true;
        if (value.standard_ref_id && normalizeStandardsKey(value.standard_ref_id) === normalizedRefId) return true;
        if (value.standard_id && normalizeStandardsKey(value.standard_id) === normalizedRefId) return true;
        return false;
      })?.[1];

      if (!matchedEntry) {
        if (active) {
          setStandardsDisplayText(null);
        }
        return;
      }

      const label = matchedEntry.agency?.trim() || matchedEntry.standard_id?.trim() || standardsRefId;
      if (active) {
        setStandardsDisplayText(label);
      }
    };

    resolveStandardsDisplayText();
    return () => {
      active = false;
    };
  }, [fetchStandardsMap, hasExplicitStandardsLabel, isExternalReference, isStandardsReference, standardsRefId, version]);

  useEffect(() => {
    let active = true;

    const resolveSpectableDisplayText = async () => {
      if (!shouldResolveSpectableDisplayText) {
        if (active) {
          setSpectableDisplayText(null);
        }
        return;
      }

      let spectablesMap: Record<string, { number?: string; title?: string }>;
      try {
        spectablesMap = await fetchSpectablesMap(version);
      } catch {
        if (active) {
          setSpectableDisplayText(null);
        }
        return;
      }

      const entry = spectablesMap[referenceId];
      const tableNumber = entry?.number?.trim();
      if (!tableNumber) {
        if (active) {
          setSpectableDisplayText(null);
        }
        return;
      }

      let nextText = `Table ${tableNumber}`;
      if (format === 'number' || format === 'shortNum') {
        nextText = tableNumber;
      } else if (format === 'title' && entry?.title?.trim()) {
        nextText = entry.title.trim();
      }

      if (active) {
        setSpectableDisplayText(nextText);
      }
    };

    resolveSpectableDisplayText();
    return () => {
      active = false;
    };
  }, [fetchSpectablesMap, format, referenceId, shouldResolveSpectableDisplayText, version]);

  const effectiveDisplayText = standardsDisplayText
    || spectableDisplayText
    || (appnoteDisplayText
      ? `${followedByPeriod && !trailingClauseQualifier && appnoteDisplayText.endsWith('.') ? appnoteDisplayText.slice(0, -1) : appnoteDisplayText}${trailingClauseQualifier ? ` ${trailingClauseQualifier}` : ''}`
      : resolvedDisplayText);

  if (!interactive || isNonLinkExternalReference) {
    return (
      <span className={isNonLinkExternalReference ? undefined : `cross-reference-link cross-reference-link--non-interactive${tableNote ? ' cross-reference-link--table-note' : ''}`}>
        {openingText}
        {effectiveDisplayText}
        {closingText}
      </span>
    );
  }

  const modalType = isModalReference(referenceId);

  return (
    <button
      type="button"
      className={`cross-reference-link cross-reference-link--interactive${tableNote ? ' cross-reference-link--table-note' : ''}${openingText ? ' cross-reference-link--bracketed' : ''}`}
      aria-haspopup={modalType ? 'dialog' : undefined}
      onClick={(event) => {
        if (isGlossaryTermReference) {
          openGlossarySidebar(glossaryTermId);
          return;
        }

        if (modalType) {
          openReference(referenceId, event.currentTarget);
          return;
        }

        navigateReference(referenceId);
      }}
    >
      <span className="cross-reference-link__icon" aria-hidden="true">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">
          <path d="M13 8C13 8.55208 12.5521 9 12 9C11.4479 9 11 8.55208 11 8C11 7.44792 11.4479 7 12 7C12.5521 7 13 7.44792 13 8ZM10 11C10 10.6313 10.2979 10.3333 10.6667 10.3333H12C12.3688 10.3333 12.6667 10.6313 12.6667 11V15.6667H13.3333C13.7021 15.6667 14 15.9646 14 16.3333C14 16.7021 13.7021 17 13.3333 17H10.6667C10.2979 17 10 16.7021 10 16.3333C10 15.9646 10.2979 15.6667 10.6667 15.6667H11.3333V11.6667H10.6667C10.2979 11.6667 10 11.3688 10 11Z" fill="white"/>
        </svg>
      </span>
      {openingText && <span className="cross-reference-link__bracket">{openingText}</span>}
      <span className="cross-reference-link__text">{effectiveDisplayText}</span>
      {closingText && <span className="cross-reference-link__bracket">{closingText}</span>}
    </button>
  );
};
