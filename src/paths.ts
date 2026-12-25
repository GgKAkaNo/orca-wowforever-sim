import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));

/** Package/repository root: the parent of the compiled `dist/` directory. */
export const PACKAGE_ROOT = path.resolve(MODULE_DIR, '..');

export const DATA_DIR = path.join(PACKAGE_ROOT, 'data');
export const CATALOG_PATH = path.join(DATA_DIR, 'items-index.json');
export const ITEM_TOOLTIPS_PATH = path.join(DATA_DIR, 'item-tooltips.json');
export const ZH_SOURCES_PATH = path.join(DATA_DIR, 'zh-cn-sources.json');
export const DEFAULT_FIXTURE_PATH = path.join(PACKAGE_ROOT, 'tests', 'fixtures', 'retribution-paladin.siml');
export const SIML_REFERENCE_PATH = path.join(PACKAGE_ROOT, 'skills', 'wowforever-sim', 'references', 'siml-reference.md');
