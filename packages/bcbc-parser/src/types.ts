/**
 * TypeScript type definitions for BC Building Code data structures
 */

/**
 * Volume metadata
 */
export interface VolumeMetadata {
  volume: string;  // "1" or "2"
  title: string;
  subtitle?: string;  // Optional
}

/**
 * Document metadata
 */
export interface DocumentMetadata {
  title: string;
  version: string;
  effectiveDate: string;
  jurisdiction: string;
  volumes: VolumeMetadata[];
}

/**
 * Front Matter content (inside volume)
 * Contains preface, introduction, and committees sections
 */
export interface FrontMatter {
  id: string;
  preface?: PrefaceContent;
  introduction?: IntroductionContent;
  committees?: CommitteesContent;
}

/**
 * Preface content
 */
export interface PrefaceContent {
  id: string;
  type: 'preface';
  content: FrontMatterContentItem[];
}

/**
 * Introduction content
 */
export interface IntroductionContent {
  id: string;
  type: 'introduction';
  title?: string;
  content: FrontMatterContentItem[];
}

/**
 * Committees content
 */
export interface CommitteesContent {
  id: string;
  type: 'committees';
  title?: string;
  tables?: any[];  // Committee tables
  notes?: any[];   // Committee notes
}

/**
 * Front matter content item (paragraph, heading, etc.)
 */
export interface FrontMatterContentItem {
  type: 'paragraph' | 'heading' | 'table' | 'figure' | 'list';
  id: string;
  content?: string;
  level?: number;  // For headings
  [key: string]: any;  // Allow additional properties
}

// Legacy type alias for backward compatibility
export type PrefaceSection = FrontMatterContentItem;

/**
 * Index structure (inside volume)
 */
export interface IndexSection {
  id: string;
  type: 'index';
  introduction: string;
  letters: IndexLetter[];
}

export interface IndexLetter {
  id: string;
  letter: string;
  groups: IndexGroup[];
}

export interface IndexGroup {
  id: string;
  term_id: string;
  term: string;
  subterms?: IndexSubterm[];
  references?: IndexReference[];
}

export interface IndexSubterm {
  id: string;
  term: string;
  references: IndexReference[];
}

export interface IndexReference {
  target: string;  // Article ID
  division?: string;
  vendor_target?: string;
}

/**
 * Conversions structure (inside volume)
 */
export interface ConversionsSection {
  id: string;
  type: 'conversions';
  table_id: string;
  table_title: string;
  table_structure: TableStructure;
}

export interface TableStructure {
  columns: number;
  column_specs: ColumnSpec[];
  rows: any[];  // Table row data
}

export interface ColumnSpec {
  name: string;
  width: string;
}

/**
 * Volume structure (contains front matter, divisions, index, conversions)
 */
export interface Volume {
  id: string;
  type: 'volume';
  number: number;  // 1 or 2
  title: string;
  frontMatter?: FrontMatter;  // Front matter with preface, introduction, committees
  preface?: PrefaceContent;  // Legacy: Only in Volume 1 (deprecated, use frontMatter)
  divisions: Division[];
  index?: IndexSection;
  conversions?: ConversionsSection;
}

/**
 * Root BCBC document structure
 */
export interface BCBCDocument {
  document_type?: string;
  version?: string;
  canonical_version?: string;
  generated_timestamp?: string;
  metadata: DocumentMetadata;
  volumes: Volume[];
  glossary: GlossaryEntry[];
  amendmentDates?: AmendmentDate[];
  bc_amendments?: any[];
  statistics?: any;
}

/**
 * Division (A, B, or C)
 */
export interface Division {
  id: string;
  type: 'division';
  letter: string;
  title: string;
  number: string;
  parts: Part[];
  appendices?: DivisionAppendix[];
}

/**
 * Part within a division
 */
export interface Part {
  id: string;
  number: string;
  title: string;
  type: 'part';
  /** "(See Note A-3.)" printed under the Part title. */
  see_also?: string;
  /** Dated versions of see_also when a revision changes it (e.g. Part 5, MO BA 2024 06 item 73). */
  see_also_revisions?: Array<{ effective_date: string; content: string }>;
  sections: Section[];
  appendix?: PartAppendix;
  spectables?: Spectables[];
}

export interface Spectables {
  id: string;
  type: 'spectables';
  title: string;
  table_prefix?: string;
  toc_entry?: string;
  tables: Table[];
}

export interface AppendixParagraph {
  id: string;
  content: string;
  equations?: Equation[];
  lists?: StructuredList[];
}

export interface AppendixContentBlock {
  id: string;
  paragraphs?: AppendixParagraph[];
  tables?: Table[];
  figures?: Figure[];
}

export interface AppendixDivision extends AppendixContentBlock {
  title?: string;
}

export interface ApplicationNote extends AppendixContentBlock {
  number?: string;
  title?: string;
  divisions?: AppendixDivision[];
}

export interface PartAppendix {
  id: string;
  type: 'part_appendix';
  introduction?: string;
  application_notes?: ApplicationNote[];
}

export interface DivisionAppendixArticle {
  id: string;
  type: 'appendix_article';
  title: string;
  content?: Array<AppendixParagraph | Table | Figure>;
  see_also?: string;
}

export interface DivisionAppendixSubsection {
  id: string;
  type: 'appendix_subsection';
  title: string;
  paragraphs?: AppendixParagraph[];
  articles: DivisionAppendixArticle[];
}

export interface DivisionAppendixSection {
  id: string;
  type: 'appendix_section';
  title: string;
  paragraphs?: AppendixParagraph[];
  subsections?: DivisionAppendixSubsection[];
}

export interface DivisionAppendix {
  id: string;
  type: 'appendix';
  letter: string;
  number: string;
  title: string;
  introduction?: string;
  sections: DivisionAppendixSection[];
}

/**
 * Section within a part
 */
export interface Section {
  id: string;
  number: string;
  title: string;
  type: 'section';
  subsections: Subsection[];
}

/**
 * Subsection within a section
 */
export interface Subsection {
  id: string;
  number: string;
  title: string;
  type: 'subsection';
  articles: Article[];
}

/**
 * Content node types that can appear in article content array
 */
export type ArticleContentNode = Sentence | Table | Figure | Equation | NoteReference;

/**
 * Article with content array (preserves source order)
 */
export interface Article {
  id: string;
  number: string;
  title: string;
  type: 'article';
  content: ArticleContentNode[];
  effectiveDate?: string;
  amendedDate?: string;
}

/**
 * Content node types that can appear in sentence content array
 */
/**
 * Revision information for content nodes
 */
export interface Revision {
  type: 'original' | 'revision';
  effective_date: string;
  revision_id?: string;
  revision_type?: 'amendment' | 'add' | 'replace' | 'delete';
  sequence?: number;
  status?: string;
  text?: string;
  title?: string;
  content?: string;
  change_summary?: string;
  note?: string;
  deleted?: boolean;
}

/**
 * Content node types that can appear in sentence content array
 */
export type SentenceContentNode = Clause | Table | Figure | Equation;

/**
 * Definition entry within a sentence
 */
export interface Definition {
  id: string;
  term: string;
  definition: string;
  revised?: boolean;
  revisions?: DefinitionRevision[];
}

/**
 * One dated version of a definition. An empty term and definition means the
 * definition is not in the Code on that date (added later, or struck out).
 */
export interface DefinitionRevision {
  type: 'original' | 'revision';
  effective_date: string;
  term: string;
  definition: string;
  revision_type?: string;
  revision_id?: string;
  sequence?: number;
  status?: string;
  change_summary?: string;
}

/**
 * Organization entry used in abbreviation lists
 */
export interface Organization {
  id: string;
  abbreviation: string;
  fullName: string;
  website?: string;
}

export interface TextListItem {
  id?: string;
  content: string;
}

export interface VariableListItem {
  id?: string;
  symbol: string;
  description: string;
}

export interface BulletedList {
  type: 'bulleted' | 'numbered' | 'alphabetic' | 'roman' | 'none';
  items: TextListItem[];
}

export interface VariableList {
  type: 'variable';
  items: VariableListItem[];
}

export interface SymbolList {
  type: 'symbol';
  items: VariableListItem[];
}

export interface DefinitionList {
  type: 'definition';
  items: Definition[];
}

export interface OrganizationList {
  type: 'organization';
  items: Organization[];
}

export interface BibliographyList {
  type: 'bibliography';
  header?: string;
  items: TextListItem[];
}

export type StructuredList =
  | BulletedList
  | VariableList
  | SymbolList
  | DefinitionList
  | OrganizationList
  | BibliographyList;

/**
 * Sub-objective within an objective (e.g., OS1 "Fire Safety" under OS "Safety")
 */
export interface SentenceSubObjective {
  id: string;
  key: string;
  title: string;
  definition: string;
}

/**
 * Objective entry within a sentence (e.g., OS "Safety", OH "Health")
 */
export interface SentenceObjective {
  id: string;
  key: string;
  title: string;
  definition: string;
  subObjectives?: SentenceSubObjective[];
}

/**
 * Sentence within an article
 */
export interface Sentence {
  id: string;
  number: string;
  type: 'sentence';
  text: string;
  see_also?: string;
  glossaryTerms: string[];
  equations?: Equation[];
  lists?: StructuredList[];
  definitions?: Definition[];
  organizations?: Organization[];
  objectives?: SentenceObjective[];
  content?: SentenceContentNode[];
  revisions?: Revision[];
  revised?: boolean;
  source?: string;
}

/**
 * Content node types that can appear in clause content array
 */
export type ClauseContentNode = Subclause | Table | Figure | Equation;

/**
 * Clause with text and optional subclauses
 */
export interface Clause {
  id: string;
  number: string;
  type: 'clause';
  text: string;
  see_also?: string;
  glossaryTerms: string[];
  equations?: Equation[];
  lists?: StructuredList[];
  content?: ClauseContentNode[];
  revisions?: Revision[];
  revised?: boolean;
  source?: string;
}

/**
 * Subclause within a clause
 */
export interface Subclause {
  id: string;
  number: string;
  type: 'subclause';
  text: string;
  see_also?: string;
  glossaryTerms: string[];
  equations?: Equation[];
  lists?: StructuredList[];
  content?: (Table | Figure | Equation)[];
  revisions?: Revision[];
  revised?: boolean;
  source?: string;
}

/**
 * Table structure
 */
export interface Table {
  id: string;
  type: 'table';
  number: string;
  title: string;
  source?: string;
  caption?: string;
  headers: string[][];
  rows: TableRow[];
  formingPart?: FormingPartReference[];
}

export interface FormingPartReference {
  type: string;
  target: string;
  display_type?: string;
}

/**
 * Table row with cells
 */
export interface TableRow {
  id?: string;
  type?: 'header_row' | 'body_row';
  cells: TableCell[];
}

export interface TableCellTextContent {
  type: 'text';
  value?: string; // For text content
}

export interface TableCellFigureContent {
  type: 'figure';
  id?: string; // For figure content
  source?: 'nbc' | 'bc';
  title?: string;
  graphic?: {
    src: string;
    alt_text: string;
  };
}

export interface TableCellListContent {
  type: 'list';
  list: StructuredList;
}

/**
 * Content item within a table cell (text, figure, or structured list)
 */
export type TableCellContent =
  | TableCellTextContent
  | TableCellFigureContent
  | TableCellListContent;

/**
 * Table cell with optional colspan/rowspan and mixed content
 */
export interface TableCell {
  content: string | TableCellContent[]; // Support both old and new formats
  align?: 'left' | 'center' | 'right';
  colspan?: number;
  rowspan?: number;
  isHeader?: boolean;
}

/**
 * Figure/image
 */
export interface Figure {
  id: string;
  type: 'figure';
  number: string;
  title: string;
  caption?: string;
  imageUrl: string;
  altText: string;
  notes?: Array<{
    id: string;
    content: string;
  }>;
}

/**
 * Mathematical equation
 */
export interface Equation {
  id: string;
  type: 'equation';
  number: string;
  latex: string;
  description?: string;
  plainText?: string;
  mathml?: string;
  htmlSrc?: string;
  image?: string;
  imageSrc?: string;
  display?: 'inline' | 'block';
}

/**
 * Reference to an appendix note
 */
export interface NoteReference {
  id: string;
  type: 'note';
  noteNumber: string;
  noteTitle: string;
  noteContent: string;
  relatedSections?: string[];
}

/**
 * Glossary term definition
 */
export interface GlossaryEntry {
  id: string;
  term: string;
  definition: string;
  relatedTerms?: string[];
}

/**
 * Amendment date for filtering
 */
export interface AmendmentDate {
  date: string;
  description: string;
  affectedSections: string[];
  isLatest?: boolean;
}

/**
 * Validation error
 */
export interface ValidationError {
  path: string;
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

/**
 * Content type for filtering
 */
export type ContentType = 'article' | 'table' | 'figure' | 'note' | 'application-note';

/**
 * Hierarchy level type
 */
export type HierarchyLevel = 'division' | 'part' | 'section' | 'subsection' | 'article';
