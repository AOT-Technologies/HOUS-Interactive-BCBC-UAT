import { describe, expect, it } from 'vitest';
import { resolvePartAppendixForEffectiveDate, resolveSectionForEffectiveDate } from './revision-resolver';

describe('resolveSectionForEffectiveDate', () => {
  it('selects the latest valid revision at subsection/article/sentence levels', () => {
    const section = {
      id: 'sec-1',
      type: 'section',
      number: 1,
      title: 'Section',
      subsections: [
        {
          id: 'sub-1',
          type: 'subsection',
          number: 1,
          title: 'Current Subsection',
          revised: true,
          articles: [
            {
              id: 'art-1',
              type: 'article',
              number: 1,
              title: 'Current Article',
              content: [
                {
                  id: 'sent-1',
                  type: 'sentence',
                  number: 1,
                  text: 'Current sentence',
                },
              ],
            },
          ],
          revisions: [
            {
              type: 'original',
              effective_date: '2020-12-01',
              title: 'Original Subsection',
              articles: [
                {
                  id: 'art-1',
                  type: 'article',
                  number: 1,
                  title: 'Original Article',
                  content: [
                    {
                      id: 'sent-1',
                      type: 'sentence',
                      number: 1,
                      text: 'Original sentence',
                    },
                  ],
                },
              ],
            },
            {
              type: 'revision',
              effective_date: '2025-06-16',
              title: 'Revised Subsection',
              articles: [
                {
                  id: 'art-1',
                  type: 'article',
                  number: 1,
                  title: 'Revised Article',
                  content: [
                    {
                      id: 'sent-1',
                      type: 'sentence',
                      number: 1,
                      text: 'Revised sentence',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    } as any;

    const onOriginalDate = resolveSectionForEffectiveDate(section, '2020-12-01');
    expect(onOriginalDate.subsections[0].title).toBe('Original Subsection');
    expect(onOriginalDate.subsections[0].articles[0].title).toBe('Original Article');
    expect(onOriginalDate.subsections[0].articles[0].content[0].text).toBe('Original sentence');

    const onRevisedDate = resolveSectionForEffectiveDate(section, '2025-06-16');
    expect(onRevisedDate.subsections[0].title).toBe('Revised Subsection');
    expect(onRevisedDate.subsections[0].articles[0].title).toBe('Revised Article');
    expect(onRevisedDate.subsections[0].articles[0].content[0].text).toBe('Revised sentence');
  });

  it('normalizes sentence clauses and clause letter numbering from raw source shape', () => {
    const section = {
      id: 'sec-1',
      type: 'section',
      number: 1,
      title: 'Section',
      subsections: [
        {
          id: 'sub-1',
          type: 'subsection',
          number: 1,
          title: 'Subsection',
          articles: [
            {
              id: 'art-1',
              type: 'article',
              number: 1,
              title: 'Article',
              content: [
                {
                  id: 'sent-1',
                  type: 'sentence',
                  number: 1,
                  text: 'Sentence',
                  clauses: [
                    {
                      id: 'clause-1',
                      type: 'clause',
                      letter: 'a',
                      text: 'Clause text',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    } as any;

    const resolved = resolveSectionForEffectiveDate(section, '2025-06-16');
    const sentence = resolved.subsections[0].articles[0].content[0];
    const clause = sentence.content[0];

    expect(Array.isArray(sentence.content)).toBe(true);
    expect(clause.number).toBe('a');
  });

  it('shows no clauses before the revision that added them, and the clauses from then on', () => {
    const clauses = [
      { id: 'clause-1', type: 'clause', letter: 'a', text: 'first clause' },
      { id: 'clause-2', type: 'clause', letter: 'b', text: 'second clause' },
    ];
    const makeSection = () =>
      ({
        id: 'sec-1',
        type: 'section',
        number: 1,
        title: 'Section',
        subsections: [
          {
            id: 'sub-1',
            type: 'subsection',
            number: 1,
            title: 'Subsection',
            articles: [
              {
                id: 'art-1',
                type: 'article',
                number: 1,
                title: 'Article',
                content: [
                  {
                    id: 'sent-1',
                    type: 'sentence',
                    number: 1,
                    text: 'shall conform to',
                    clauses,
                    revisions: [
                      { type: 'original', effective_date: '2024-03-08', text: 'shall conform to the Act.' },
                      { type: 'revision', effective_date: '2024-05-24', text: 'shall conform to', clauses },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      }) as any;

    const before = resolveSectionForEffectiveDate(makeSection(), '2024-04-05').subsections[0].articles[0].content[0];
    expect(before.text).toBe('shall conform to the Act.');
    expect(before.content).toBeUndefined();

    const after = resolveSectionForEffectiveDate(makeSection(), '2025-06-16').subsections[0].articles[0].content[0];
    expect(after.text).toBe('shall conform to');
    expect(after.content.map((c: any) => c.number)).toEqual(['a', 'b']);
  });

  it('keeps the clauses of a revision that has its own clauses', () => {
    const early = [{ id: 'clause-1', type: 'clause', letter: 'a', text: 'early clause' }];
    const late = [{ id: 'clause-1', type: 'clause', letter: 'a', text: 'late clause' }];
    const section = {
      id: 'sec-1',
      type: 'section',
      number: 1,
      title: 'Section',
      subsections: [
        {
          id: 'sub-1',
          type: 'subsection',
          number: 1,
          title: 'Subsection',
          articles: [
            {
              id: 'art-1',
              type: 'article',
              number: 1,
              title: 'Article',
              content: [
                {
                  id: 'sent-1',
                  type: 'sentence',
                  number: 1,
                  text: 'Text',
                  clauses: late,
                  revisions: [
                    { type: 'original', effective_date: '2024-03-08', text: 'Text', clauses: early },
                    { type: 'revision', effective_date: '2024-05-24', text: 'Text', clauses: late },
                  ],
                },
              ],
            },
          ],
        },
      ],
    } as any;

    const sentence = resolveSectionForEffectiveDate(section, '2024-03-08').subsections[0].articles[0].content[0];
    expect(sentence.content.map((c: any) => c.text)).toEqual(['early clause']);
  });

  it('preserves content node type when revision.type exists (table should stay table)', () => {
    const section = {
      id: 'sec-1',
      type: 'section',
      number: 1,
      title: 'Section',
      subsections: [
        {
          id: 'sub-1',
          type: 'subsection',
          number: 1,
          title: 'Subsection',
          articles: [
            {
              id: 'art-1',
              type: 'article',
              number: 1,
              title: 'Article',
              content: [
                {
                  id: 'tbl-1',
                  type: 'table',
                  title: '',
                  revised: true,
                  structure: { body_rows: [] },
                  revisions: [
                    {
                      type: 'original',
                      effective_date: '2020-12-01',
                      title: 'Old Table',
                      structure: { body_rows: [{ id: 'r1', type: 'body_row', cells: [] }] },
                    },
                    {
                      type: 'revision',
                      effective_date: '2025-06-16',
                      title: 'New Table',
                      structure: { body_rows: [{ id: 'r2', type: 'body_row', cells: [] }] },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    } as any;

    const resolved = resolveSectionForEffectiveDate(section, '2025-06-16');
    const table = resolved.subsections[0].articles[0].content[0];

    expect(table.type).toBe('table');
    expect(table.title).toBe('New Table');
  });

  it('reuses unchanged table rows and cells when no row-level revisions exist', () => {
    const bodyRow = {
      id: 'r1',
      type: 'body_row',
      cells: [
        {
          id: 'c1',
          type: 'text',
          content: [{ type: 'text', value: 'Cell content' }],
        },
      ],
    };

    const section = {
      id: 'sec-1',
      type: 'section',
      number: 1,
      title: 'Section',
      subsections: [
        {
          id: 'sub-1',
          type: 'subsection',
          number: 1,
          title: 'Subsection',
          articles: [
            {
              id: 'art-1',
              type: 'article',
              number: 1,
              title: 'Article',
              content: [
                {
                  id: 'tbl-1',
                  type: 'table',
                  title: 'Large Table',
                  structure: {
                    body_rows: [bodyRow],
                  },
                },
              ],
            },
          ],
        },
      ],
    } as any;

    const resolved = resolveSectionForEffectiveDate(section, '2025-06-16');
    const resolvedTable = resolved.subsections[0].articles[0].content[0];

    expect(resolvedTable.structure.body_rows).toBe(section.subsections[0].articles[0].content[0].structure.body_rows);
    expect(resolvedTable.structure.body_rows[0]).toBe(bodyRow);
    expect(resolvedTable.structure.body_rows[0].cells[0]).toBe(bodyRow.cells[0]);
  });

  it('resolves application note revisions for appendix content by effective date', () => {
    const appendix = {
      id: 'nbc.divB.part3.appendix',
      type: 'part_appendix',
      introduction: 'Appendix intro',
      application_notes: [
        {
          id: 'nbc.divB.part3.appendix.appnote21',
          type: 'application_note',
          number: '3.1.6.4.(1)',
          title: 'Encapsulation of Mass Timber Elements',
          paragraphs: [
            {
              id: 'nbc.divB.part3.appendix.appnote21.para1',
              type: 'paragraph',
              content: 'Current content',
            },
          ],
          revisions: [
            {
              type: 'original',
              effective_date: '2020-12-01',
              number: '3.1.6.4.(1)',
              title: 'Encapsulation of Mass Timber Elements',
              paragraphs: [
                {
                  id: 'nbc.divB.part3.appendix.appnote21.para1',
                  type: 'paragraph',
                  content: 'Original content',
                },
              ],
            },
            {
              type: 'revision',
              effective_date: '2024-04-05',
              number: '3.1.6.4.(1)',
              title: 'Encapsulation of Mass Timber Elements',
              paragraphs: [
                {
                  id: 'nbc.divB.part3.appendix.appnote21.para1',
                  type: 'paragraph',
                  content: 'Revised content',
                },
              ],
            },
          ],
        },
      ],
    } as any;

    const onOriginalDate = resolvePartAppendixForEffectiveDate(appendix, '2021-01-01');
    expect(onOriginalDate.application_notes[0].paragraphs[0].content).toBe('Original content');

    const onRevisedDate = resolvePartAppendixForEffectiveDate(appendix, '2025-06-16');
    expect(onRevisedDate.application_notes[0].paragraphs[0].content).toBe('Revised content');
  });

  it('preserves application note content array order with note_division and table items', () => {
    const appendix = {
      id: 'nbc.divA.part1.appendix',
      type: 'part_appendix',
      application_notes: [
        {
          id: 'nbc.divA.part1.appendix.appnote2b',
          type: 'application_note',
          number: '2.1.1.1.(1)',
          content: [
            {
              id: 'nbc.divA.part1.appendix.appnote2b.para1',
              type: 'paragraph',
              content: 'First paragraph',
            },
            {
              id: 'nbc.divA.part1.appendix.appnote2b.list1',
              type: 'list',
              list_type: 'numbered',
              items: [
                { id: 'nbc.divA.part1.appendix.appnote2b.list1.item1', content: 'Step 1' },
                { id: 'nbc.divA.part1.appendix.appnote2b.list1.item2', content: 'Step 2' },
              ],
            },
            {
              id: 'nbc.divA.part1.appendix.appnote2b.div1',
              type: 'note_division',
              title: 'Division Block',
              content: [
                {
                  id: 'nbc.divA.part1.appendix.appnote2b.div1.para1',
                  type: 'paragraph',
                  content: 'Nested paragraph',
                },
              ],
            },
            {
              id: 'nbc.divA.part1.appendix.appnote2b.table1',
              type: 'table',
              structure: { body_rows: [] },
            },
          ],
        },
      ],
    } as any;

    const resolved = resolvePartAppendixForEffectiveDate(appendix, '2025-06-16');
    const content = resolved.application_notes[0].content;

    expect(content[0].type).toBe('paragraph');
    expect(content[1].type).toBe('list');
    expect(content[2].type).toBe('note_division');
    expect(content[3].type).toBe('table');
  });
});
