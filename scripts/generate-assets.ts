#!/usr/bin/env node
/**
 * Multi-Version Asset Generation Pipeline
 * 
 * Processes multiple BCBC JSON versions and generates version-specific static assets.
 * 
 * Pipeline Steps:
 * 1. Load version configuration from data/source/versions.json
 * 2. For each version:
 *    a. Parse and validate BCBC JSON (bcbc-parser)
 *    b. Generate search documents and metadata (search-indexer)
 *    c. Extract metadata and chunk content (content-chunker)
 *    d. Write all assets to apps/web/public/data/{versionId}/
 * 3. Generate unified versions.json index
 * 
 * Usage:
 *   npx tsx scripts/generate-assets-multi-version.ts
 * 
 * Environment Variables:
 *   VERSIONS_FILE - Path to versions config (default: data/source/versions.json)
 *   OUTPUT_BASE_DIR - Base output directory (default: apps/web/public/data)
 */

import { readFile, writeFile, mkdir, rm } from 'fs/promises';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// Import parser package
import {
  parseBCBC,
  validateBCBC,
  type BCBCDocument,
  type ValidationError,
} from '../packages/bcbc-parser/src/index.js';

// Import search indexer
import {
  buildSearchIndex,
  exportAll,
  getExportStats,
  type IndexerConfig,
  DEFAULT_INDEXER_CONFIG,
} from '../packages/search-indexer/src/index.js';

// Import content chunker package
import {
  chunkRawContent,
  extractMetadata,
  extractFunctionalStatementsFromRaw,
  extractObjectivesFromRaw,
  getChunkStats,
  type RawDocumentForChunking,
  type RawContentChunk,
} from '../packages/content-chunker/src/index.js';

import {
  collectAddedNodeDates,
  markNavigationNodesWithEffectiveDates,
} from '../apps/web/lib/revision-resolver.js';

// Get directory paths
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const rootDir = join(__dirname, '..');

// Configuration
const VERSIONS_FILE = process.env.VERSIONS_FILE || join(rootDir, 'data/source/versions.json');
const OUTPUT_BASE_DIR = process.env.OUTPUT_BASE_DIR || join(rootDir, 'apps/web/public/data');
const DOWNLOAD_OPTIONS_SOURCE_FILE =
  process.env.DOWNLOAD_OPTIONS_FILE || join(rootDir, 'data/source/downloadOptions.json');

// Version configuration interface
interface VersionConfig {
  id: string;
  year: number;
  title: string;
  sourceFile: string;
  isDefault: boolean;
  publishedDate: string;
  status: 'current' | 'draft' | 'archived';
  description?: string;
}

// Generated version metadata interface
interface GeneratedVersionMetadata {
  id: string;
  year: number;
  title: string;
  isDefault: boolean;
  status: string;
  revisionCount: number;
  latestRevision: string;
  dataPath: string;
}

interface EquationMapEntry {
  id: string;
  type: 'display' | 'inline' | string;
  latex?: string;
  plainText?: string;
  mathml?: string;
  htmlSrc?: string;
  image?: string;
  imageSrc?: string;
}

// ANSI color codes
const colors = {
  reset: '\x1b[0m',
  bright: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  magenta: '\x1b[35m',
};

const logger = {
  info: (msg: string) => console.log(`${colors.blue}ℹ${colors.reset} ${msg}`),
  success: (msg: string) => console.log(`${colors.green}✓${colors.reset} ${msg}`),
  warn: (msg: string) => console.log(`${colors.yellow}⚠${colors.reset} ${msg}`),
  error: (msg: string) => console.error(`${colors.red}✗${colors.reset} ${msg}`),
  step: (msg: string) => console.log(`\n${colors.cyan}${colors.bright}▶${colors.reset} ${msg}`),
  version: (msg: string) => console.log(`\n${colors.magenta}${colors.bright}◆${colors.reset} ${msg}`),
};

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${(bytes / Math.pow(k, i)).toFixed(2)} ${sizes[i]}`;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`;
  return `${(ms / 60000).toFixed(2)}m`;
}

async function ensureDir(dir: string): Promise<void> {
  try {
    await mkdir(dir, { recursive: true });
  } catch (error) {
    // Directory might already exist
  }
}

/**
 * Load version configuration from versions.json
 */
async function loadVersionsConfig(): Promise<VersionConfig[]> {
  logger.step('Loading version configuration');
  logger.info(`Reading from: ${VERSIONS_FILE}`);
  
  try {
    const content = await readFile(VERSIONS_FILE, 'utf-8');
    const config = JSON.parse(content);
    
    if (!config.versions || !Array.isArray(config.versions)) {
      throw new Error('Invalid versions.json: missing or invalid "versions" array');
    }
    
    if (config.versions.length === 0) {
      throw new Error('No versions defined in versions.json');
    }
    
    logger.success(`Loaded ${config.versions.length} version(s)`);
    config.versions.forEach((v: VersionConfig) => {
      logger.info(`  - ${v.title} (${v.id}) [${v.status}]`);
    });
    
    return config.versions;
  } catch (error) {
    logger.error(`Failed to load versions configuration: ${error}`);
    throw error;
  }
}

/**
 * Load source data for a specific version
 */
async function loadSourceData(version: VersionConfig): Promise<any> {
  const sourceFile = join(rootDir, 'data/source', version.sourceFile);
  logger.info(`Reading from: ${sourceFile}`);
  
  const startTime = Date.now();
  
  try {
    const content = await readFile(sourceFile, 'utf-8');
    const rawData = JSON.parse(content);
    
    const duration = Date.now() - startTime;
    const size = Buffer.byteLength(content, 'utf-8');
    
    logger.success(`Loaded ${formatBytes(size)} in ${formatDuration(duration)}`);
    logger.info(`Title: ${rawData.metadata?.title || 'Unknown'}`);
    logger.info(`Version: ${rawData.version || 'Unknown'}`);
    
    return rawData;
  } catch (error) {
    logger.error(`Failed to load source data: ${error}`);
    throw error;
  }
}

/**
 * Validate BCBC document
 */
async function validateData(document: BCBCDocument): Promise<void> {
  logger.info('Validating data structure...');
  
  const startTime = Date.now();
  
  try {
    const errors: ValidationError[] = validateBCBC(document);
    const criticalErrors = errors.filter(e => e.severity === 'error');
    const warnings = errors.filter(e => e.severity === 'warning');
    
    const duration = Date.now() - startTime;
    
    if (criticalErrors.length === 0 && warnings.length === 0) {
      logger.success(`Validation passed in ${formatDuration(duration)}`);
    } else {
      if (warnings.length > 0) {
        logger.warn(`Found ${warnings.length} validation warning(s)`);
      }
      if (criticalErrors.length > 0) {
        logger.warn(`Found ${criticalErrors.length} validation error(s) (continuing anyway)`);
      }
      logger.success(`Validation completed in ${formatDuration(duration)} (with issues)`);
    }
  } catch (error) {
    logger.error(`Validation failed: ${error}`);
    throw error;
  }
}

/**
 * Generate search assets for a version
 */
async function generateSearchAssets(rawData: any, outputDir: string): Promise<{ revisionCount: number; latestRevision: string }> {
  logger.info('Generating search index and metadata...');
  
  const startTime = Date.now();
  
  try {
    // Create search output directory
    const searchDir = join(outputDir, 'search');
    await ensureDir(searchDir);
    
    // Configure indexer
    const config: Partial<IndexerConfig> = {
      output: {
        generateMetadataJson: true,
        generateIndividualFiles: true,
        prettyPrint: true,
        includeStatistics: true,
      },
      contentTypes: {
        ...DEFAULT_INDEXER_CONFIG.contentTypes,
      },
      references: {
        stripFromSearchText: true,
        preserveReferenceIds: true,
        processTypes: ['term', 'internal', 'external', 'standard'],
      },
    };
    
    // Build search index
    const { documents, metadata } = buildSearchIndex(rawData, config);
    
    logger.info(`Indexed ${documents.length} documents`);
    logger.info(`  Articles: ${metadata.statistics.totalArticles}`);
    logger.info(`  Tables: ${metadata.statistics.totalTables}`);
    logger.info(`  Figures: ${metadata.statistics.totalFigures}`);
    
    // Export to JSON
    const exportResult = exportAll(documents, metadata, {
      prettyPrint: true,
      generateMetadataJson: true,
      generateIndividualFiles: true,
    });
    
    // Get export statistics
    const stats = getExportStats(documents, exportResult);
    logger.info(`  Total size: ${stats.totalSizeKB} KB`);
    
    // Write documents.json
    await writeFile(join(searchDir, 'documents.json'), exportResult.documents);
    logger.success('Written search/documents.json');
    
    // Write metadata.json
    if (exportResult.metadata) {
      await writeFile(join(searchDir, 'metadata.json'), exportResult.metadata);
      logger.success('Written search/metadata.json');
    }
    
    // Write individual files to main data directory
    if (exportResult.individualFiles) {
      for (const [filename, content] of Object.entries(exportResult.individualFiles)) {
        if (content) {
          await writeFile(join(outputDir, filename), content);
          logger.success(`Written ${filename}`);
        }
      }
    }
    
    const duration = Date.now() - startTime;
    logger.success(`Generated search assets in ${formatDuration(duration)}`);
    
    // Extract revision information from metadata
    const revisionCount = metadata.revisionDates?.length || 0;
    const latestRevision = metadata.revisionDates?.[0]?.effectiveDate || '';
    
    return { revisionCount, latestRevision };
  } catch (error) {
    logger.error(`Failed to generate search assets: ${error}`);
    throw error;
  }
}

function buildEquationMap(rawData: unknown): Record<string, EquationMapEntry> {
  const equationMap: Record<string, EquationMapEntry> = {};

  const deriveHtmlSrc = (id: string, image?: string, imageSrc?: string, existingHtmlSrc?: string): string | undefined => {
    if (typeof existingHtmlSrc === 'string' && existingHtmlSrc.trim()) {
      return existingHtmlSrc.trim().replace(/\\/g, '/');
    }

    const candidate = (image || '').trim() || (typeof imageSrc === 'string' ? imageSrc.trim().split('/').pop()?.replace(/\.eps$/i, '') : '');
    if (!candidate || !/^eg\d+[a-z0-9]*$/i.test(candidate)) {
      return undefined;
    }

    // Extract group number (characters 2-5) for directory structure
    const group = candidate.slice(2, 5).toLowerCase();
    if (!/^\d{3}$/.test(group)) {
      return undefined;
    }

    // Preserve original case from JSON for filename
    return `graphics/eg/${group}/${candidate}.html`;
  };

  const visit = (node: unknown): void => {
    if (!node || typeof node !== 'object') return;

    if (Array.isArray(node)) {
      for (const child of node) {
        visit(child);
      }
      return;
    }

    const record = node as Record<string, unknown>;
    const equations = record.equations;

    if (Array.isArray(equations)) {
      for (const equation of equations) {
        if (!equation || typeof equation !== 'object') continue;
        const eq = equation as Record<string, unknown>;
        const id = typeof eq.id === 'string' ? eq.id.trim() : '';
        if (!id) continue;

        const existing = equationMap[id];
        const image = typeof eq.image === 'string' ? eq.image : existing?.image;
        const imageSrc = typeof eq.imageSrc === 'string' ? eq.imageSrc : existing?.imageSrc;
        const htmlSrc = deriveHtmlSrc(
          id,
          image,
          imageSrc,
          typeof eq.htmlSrc === 'string' ? eq.htmlSrc : existing?.htmlSrc
        );

        equationMap[id] = {
          id,
          type: typeof eq.type === 'string' ? eq.type : existing?.type || 'display',
          latex: typeof eq.latex === 'string' ? eq.latex : existing?.latex,
          plainText: typeof eq.plainText === 'string' ? eq.plainText : existing?.plainText,
          mathml: typeof eq.mathml === 'string' ? eq.mathml : existing?.mathml,
          htmlSrc,
          image,
          imageSrc,
        };
      }
    }

    for (const value of Object.values(record)) {
      visit(value);
    }
  };

  visit(rawData);
  return equationMap;
}

async function generateEquationMap(rawData: unknown, outputDir: string): Promise<void> {
  logger.info('Generating equation map...');
  const equationMap = buildEquationMap(rawData);
  await writeFile(join(outputDir, 'equation-map.json'), JSON.stringify(equationMap, null, 2));
  logger.success(`Written equation-map.json (${Object.keys(equationMap).length} equations)`);
}

async function generateStandardsMap(rawData: any, outputDir: string): Promise<void> {
  logger.info('Generating standards map...');
  const standards = rawData?.standards && typeof rawData.standards === 'object'
    ? rawData.standards
    : {};
  await writeFile(join(outputDir, 'standards-map.json'), JSON.stringify(standards, null, 2));
  logger.success(`Written standards-map.json (${Object.keys(standards).length} standards)`);
}

async function generateSpectablesMap(rawData: any, outputDir: string): Promise<void> {
  logger.info('Generating spectables map...');
  const spectablesMap: Record<string, { number?: string; title?: string; path?: string }> = {};

  for (const volume of rawData?.volumes || []) {
    for (const division of volume?.divisions || []) {
      for (const part of division?.parts || []) {
        const spectablesList = [...(part?.spectables || []), ...(part?.special_tables || [])];
        for (const spectables of spectablesList) {
          if (!spectables || spectables.type !== 'spectables') continue;
          const spectablesNumber = String(spectables.id || '').match(/\.spectables(\d+)$/i)?.[1];
          const path = spectablesNumber
            ? `/code/${division.id}/${part.number}/spectables/${spectablesNumber}`
            : undefined;

          for (const table of spectables.tables || []) {
            if (!table?.id) continue;
            spectablesMap[table.id] = {
              number: table.number,
              title: table.title,
              path,
            };
          }
        }
      }
    }
  }

  await writeFile(join(outputDir, 'spectables-map.json'), JSON.stringify(spectablesMap, null, 2));
  logger.success(`Written spectables-map.json (${Object.keys(spectablesMap).length} entries)`);
}

/**
 * Generate quick access and navigation tree
 */
async function generateQuickAccess(document: BCBCDocument, rawData: any, outputDir: string): Promise<void> {
  logger.info('Generating quick access pins and navigation tree...');
  
  const startTime = Date.now();
  
  try {
    const metadata = extractMetadata(document);
    const navigationTreeWithAppendices = markNavigationNodesWithEffectiveDates(
      injectPartAppendixNodes(metadata.navigationTree, rawData),
      collectAddedNodeDates(rawData)
    );
    
    // Extract functional statements and objectives from raw data
    const functionalStatements = extractFunctionalStatementsFromRaw(rawData);
    const objectives = extractObjectivesFromRaw(rawData);
    
    // Write quick access
    const quickAccess = {
      version: '1.0.0',
      generatedAt: new Date().toISOString(),
      pins: metadata.quickAccess,
    };
    
    const quickAccessPath = join(outputDir, 'quick-access.json');
    await writeFile(quickAccessPath, JSON.stringify(quickAccess, null, 2));
    
    // Write navigation tree (overwrite the one from search indexer)
    const navigationTree = {
      version: document.metadata.version || '2020',
      generatedAt: new Date().toISOString(),
      tree: navigationTreeWithAppendices,
    };
    
    const navTreePath = join(outputDir, 'navigation-tree.json');
    await writeFile(navTreePath, JSON.stringify(navigationTree, null, 2));
    logger.success('Written navigation-tree.json (with volumes)');
    
    // Write functional statements
    const functionalStatementsData = {
      version: document.metadata.version || '2020',
      generatedAt: new Date().toISOString(),
      statements: functionalStatements,
    };
    
    const functionalStatementsPath = join(outputDir, 'functional-statements.json');
    await writeFile(functionalStatementsPath, JSON.stringify(functionalStatementsData, null, 2));
    logger.success(`Written functional-statements.json (${Object.keys(functionalStatements).length} statements)`);
    
    // Write objectives
    const objectivesData = {
      version: document.metadata.version || '2020',
      generatedAt: new Date().toISOString(),
      objectives: objectives,
    };
    
    const objectivesPath = join(outputDir, 'objectives.json');
    await writeFile(objectivesPath, JSON.stringify(objectivesData, null, 2));
    logger.success(`Written objectives.json (${Object.keys(objectives).length} objectives)`);
    
    const duration = Date.now() - startTime;
    logger.success(`Generated metadata files in ${formatDuration(duration)}`);
    logger.info(`  Quick access pins: ${metadata.quickAccess.length}`);
    logger.info(`  Functional statements: ${Object.keys(functionalStatements).length}`);
    logger.info(`  Objectives: ${Object.keys(objectives).length}`);
  } catch (error) {
    logger.error(`Failed to generate quick access: ${error}`);
    throw error;
  }
}

function injectPartAppendixNodes(
  tree: any[],
  rawData: any
): any[] {
  const appendixByPartId = new Map<string, { appendixId: string; path: string; title: string }>();

  for (const volume of rawData?.volumes || []) {
    for (const division of volume?.divisions || []) {
      for (const part of division?.parts || []) {
        if (part?.appendix?.type === 'part_appendix' && part?.appendix?.id) {
          const partId = typeof part.id === 'string'
            ? part.id
            : `${division.id}.part${part.number}`;
          appendixByPartId.set(partId, {
            appendixId: part.appendix.id,
            path: `/code/${division.id}/${part.number}/appendix`,
            title: `Notes to Part ${String(part.number)}`,
          });
        }
      }
    }
  }

  const visit = (nodes: any[]): any[] =>
    nodes.map((node) => {
      const nextNode = {
        ...node,
        children: Array.isArray(node.children) ? visit(node.children) : node.children,
      };

      if (nextNode.type === 'part') {
        const appendix = appendixByPartId.get(nextNode.id);
        const children = Array.isArray(nextNode.children) ? [...nextNode.children] : [];

        if (appendix && !children.some((child) => child?.type === 'part_appendix')) {
          children.push({
            id: appendix.appendixId,
            number: '',
            title: appendix.title,
            type: 'part_appendix',
            path: appendix.path,
          });
        }

        nextNode.children = children;
      }

      return nextNode;
    });

  return visit(tree);
}

/**
 * Generate content chunks
 */
async function generateContentChunks(rawData: RawDocumentForChunking, outputDir: string): Promise<void> {
  logger.info('Generating content chunks...');
  
  const startTime = Date.now();
  
  try {
    const contentDir = join(outputDir, 'content');
    await ensureDir(contentDir);
    
    const chunks: RawContentChunk[] = chunkRawContent(rawData);
    
    const stats = getChunkStats(chunks);
    logger.info(`Generated ${stats.totalChunks} chunks`);
    logger.info(`  Total size: ${formatBytes(stats.totalSize)}`);
    
    let writtenCount = 0;
    for (const chunk of chunks) {
      const chunkPath = join(outputDir, chunk.path);
      await ensureDir(dirname(chunkPath));
      await writeFile(chunkPath, JSON.stringify(chunk.data, null, 2));
      writtenCount++;
      
      if (writtenCount % 20 === 0) {
        logger.info(`  Written ${writtenCount}/${chunks.length} chunks...`);
      }
    }
    
    const duration = Date.now() - startTime;
    logger.success(`Generated ${chunks.length} content chunks in ${formatDuration(duration)}`);
  } catch (error) {
    logger.error(`Failed to generate content chunks: ${error}`);
    throw error;
  }
}

/**
 * Generate assets for a single version
 */
async function generateVersionAssets(
  version: VersionConfig
): Promise<GeneratedVersionMetadata> {
  logger.version(`Processing version: ${version.title} (${version.id})`);
  
  const versionStartTime = Date.now();
  const outputDir = join(OUTPUT_BASE_DIR, version.id);
  
  try {
    // Clean version output directory
    logger.info(`Cleaning output directory: ${outputDir}`);
    await rm(outputDir, { recursive: true, force: true });
    await ensureDir(outputDir);
    
    // Load source data
    const rawData = await loadSourceData(version);
    
    // Parse for validation and content chunking
    logger.info('Parsing BCBC structure...');
    const document = parseBCBC(rawData);
    const totalDivisions = document.volumes.reduce((sum, v) => sum + v.divisions.length, 0);
    logger.success(`Parsed ${document.volumes.length} volumes with ${totalDivisions} divisions`);
    
    // Validate data
    await validateData(document);
    
    // Generate search assets
    const { revisionCount, latestRevision } = await generateSearchAssets(rawData, outputDir);
    
    // Generate quick access pins
    await generateQuickAccess(document, rawData, outputDir);
    
    // Generate content chunks
    await generateContentChunks(rawData, outputDir);

    // Generate equation lookup map for inline equation markers
    await generateEquationMap(rawData, outputDir);

    // Generate standards lookup map for [REF:standard:*] / [REF:external:*]
    await generateStandardsMap(rawData, outputDir);

    // Generate span-table lookup map for spectables references
    await generateSpectablesMap(rawData, outputDir);
    
    const versionDuration = Date.now() - versionStartTime;
    logger.success(`Completed ${version.title} in ${formatDuration(versionDuration)}`);
    
    // Return metadata for versions index
    return {
      id: version.id,
      year: version.year,
      title: version.title,
      isDefault: version.isDefault,
      status: version.status,
      revisionCount,
      latestRevision,
      dataPath: `/data/${version.id}`,
    };
  } catch (error) {
    logger.error(`Failed to generate assets for ${version.title}: ${error}`);
    throw error;
  }
}

/**
 * Generate unified versions.json index
 */
async function generateVersionsIndex(
  versions: GeneratedVersionMetadata[]
): Promise<void> {
  logger.step('Generating versions index');
  
  try {
    const defaultVersion = versions.find(v => v.isDefault);
    
    const versionsIndex = {
      generatedAt: new Date().toISOString(),
      defaultVersion: defaultVersion?.id || versions[0].id,
      versions,
    };
    
    const outputPath = join(OUTPUT_BASE_DIR, 'versions.json');
    await writeFile(outputPath, JSON.stringify(versionsIndex, null, 2));
    
    logger.success('Generated versions.json');
    logger.info(`  Default version: ${versionsIndex.defaultVersion}`);
    logger.info(`  Total versions: ${versions.length}`);
  } catch (error) {
    logger.error(`Failed to generate versions index: ${error}`);
    throw error;
  }
}

/**
 * Copy download options source into public data directory
 */
async function generateDownloadOptionsData(): Promise<void> {
  logger.step('Generating download options data');

  try {
    const content = await readFile(DOWNLOAD_OPTIONS_SOURCE_FILE, 'utf-8');
    const data = JSON.parse(content);
    if (!data || !Array.isArray(data.versions)) {
      throw new Error('Invalid downloadOptions.json: missing or invalid "versions" array');
    }

    const outputPath = join(OUTPUT_BASE_DIR, 'download-options.json');
    await writeFile(outputPath, JSON.stringify(data, null, 2));

    logger.success('Generated download-options.json');
    logger.info(`  Versions: ${data.versions.length}`);
  } catch (error) {
    logger.error(`Failed to generate download-options.json: ${error}`);
    throw error;
  }
}

/**
 * Generate final report
 */
async function generateReport(
  startTime: number,
  versions: GeneratedVersionMetadata[]
): Promise<void> {
  const totalDuration = Date.now() - startTime;
  
  console.log('\n' + '='.repeat(70));
  console.log(`${colors.bright}${colors.green}Multi-Version Asset Generation Complete${colors.reset}`);
  console.log('='.repeat(70));
  console.log(`Total time: ${formatDuration(totalDuration)}`);
  console.log(`Output directory: ${OUTPUT_BASE_DIR}`);
  console.log(`\nGenerated versions:`);
  
  versions.forEach(v => {
    console.log(`  ${colors.green}✓${colors.reset} ${v.title} (${v.id})`);
    console.log(`    - Status: ${v.status}`);
    console.log(`    - Revisions: ${v.revisionCount}`);
    console.log(`    - Latest: ${v.latestRevision || 'N/A'}`);
    console.log(`    - Path: ${v.dataPath}`);
  });
  
  console.log(`\nGenerated files per version:`);
  console.log('  ✓ search/documents.json');
  console.log('  ✓ search/metadata.json');
  console.log('  ✓ navigation-tree.json');
  console.log('  ✓ glossary-map.json');
  console.log('  ✓ equation-map.json');
  console.log('  ✓ spectables-map.json');
  console.log('  ✓ amendment-dates.json');
  console.log('  ✓ content-types.json');
  console.log('  ✓ quick-access.json');
  console.log('  ✓ download-options.json');
  console.log('  ✓ functional-statements.json');
  console.log('  ✓ objectives.json');
  console.log('  ✓ content/ (directory with chunks)');
  
  console.log(`\n${colors.green}All assets generated successfully!${colors.reset}`);
  console.log('='.repeat(70) + '\n');
}

/**
 * Main execution
 */
async function main(): Promise<void> {
  const startTime = Date.now();
  
  console.log('\n' + '='.repeat(70));
  console.log(`${colors.bright}${colors.cyan}BC Building Code - Multi-Version Asset Generation${colors.reset}`);
  console.log('='.repeat(70) + '\n');
  
  try {
    // Load version configuration
    const versionConfigs = await loadVersionsConfig();
    
    // Generate assets for each version
    const generatedVersions: GeneratedVersionMetadata[] = [];
    
    for (const versionConfig of versionConfigs) {
      const metadata = await generateVersionAssets(versionConfig);
      generatedVersions.push(metadata);
    }
    
    // Generate unified versions index
    await generateVersionsIndex(generatedVersions);

    // Generate download options file
    await generateDownloadOptionsData();
    
    // Generate final report
    await generateReport(startTime, generatedVersions);
    
    process.exit(0);
  } catch (error) {
    logger.error(`Pipeline failed: ${error}`);
    console.error(error);
    process.exit(1);
  }
}

main();
