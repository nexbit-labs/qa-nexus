// JSON Schemas (draft-07 subset) for Finding and Result, plus a tiny validator. Data only: no imports.

export const CATEGORIES = ['functional', 'business-logic', 'ui', 'ux', 'accessibility', 'responsive', 'visual', 'content', 'design-consistency', 'api', 'database', 'security', 'auth', 'integration', 'code-quality', 'android', 'ios', 'cross-browser', 'device', 'performance', 'load', 'network', 'reliability', 'regression', 'build'];
export const CLASSIFICATIONS = ['CONFIRMED_DEFECT', 'SUSPECTED_DEFECT', 'PRODUCT_IMPROVEMENT', 'MISSING_FEATURE', 'DESIGN_RECOMMENDATION', 'TECH_DEBT', 'FALSE_POSITIVE', 'DUPLICATE', 'BLOCKED_VERIFICATION'];
export const TEST_STATUSES = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED', 'NOT_TESTED', 'NOT_APPLICABLE'];
export const RESULT_STATUSES = ['PASSED', 'FAILED', 'BLOCKED', 'SKIPPED'];

const str = { type: 'string' };
const strOrNull = { type: ['string', 'null'] };
const strs = { type: 'array', items: str };

/** @type {object} A Finding as written into results/<id>.json `findings`. Required fields are the minimum an author must supply. */
export const findingSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'Finding',
  type: 'object',
  required: ['title', 'category', 'severity'],
  properties: {
    id: strOrNull, fingerprint: str, title: { type: 'string', minLength: 1 }, description: str,
    category: { enum: CATEGORIES }, classification: { enum: CLASSIFICATIONS },
    severity: { enum: ['S0', 'S1', 'S2', 'S3', 'S4'] }, priority: { enum: ['P0', 'P1', 'P2', 'P3'] },
    confidence: { type: 'number', minimum: 0, maximum: 1 }, verification: { enum: ['UNVERIFIED', 'VERIFIED', 'NOT_REPRODUCED'] },
    route: strOrNull, feature: strOrNull, platform: strOrNull, role: strOrNull, preconditions: strOrNull,
    steps: strs, expected: strOrNull, actual: strOrNull, evidence: strs, sourceFiles: strs,
    rootCause: strOrNull, impact: strOrNull, remediation: strOrNull, reportedBy: strOrNull, verifiedBy: strOrNull,
    duplicates: strs, status: { enum: ['OPEN', 'FIXED', 'WONTFIX'] },
  },
};

/** @type {object} The results/<adapter>.json contract. */
export const resultSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  title: 'Result',
  type: 'object',
  required: ['adapter', 'status', 'tests', 'findings'],
  properties: {
    adapter: { type: 'string', minLength: 1 }, tool: strOrNull, toolVersion: strOrNull,
    status: { enum: RESULT_STATUSES }, blocker: strOrNull, startedAt: str, durationMs: { type: 'number', minimum: 0 },
    tests: {
      type: 'array',
      items: { type: 'object', required: ['id', 'status'], properties: { id: str, itemId: strOrNull, category: str, status: { enum: TEST_STATUSES }, durationMs: { type: 'number' }, message: str } },
    },
    findings: { type: 'array', items: findingSchema },
  },
};

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/**
 * Validate a value against the schema subset used above (type, enum, required, properties, items, minimum, maximum, minLength).
 * @param {object} schema
 * @param {unknown} value
 * @param {string} [path]
 * @returns {string[]} error messages (empty = valid)
 */
export function validate(schema, value, path = '$') {
  const errs = [];
  if (schema.enum && !schema.enum.includes(value)) return [`${path}: must be one of ${schema.enum.join('|')}`];
  if (schema.type) {
    const want = [].concat(schema.type);
    const got = typeOf(value);
    if (!want.includes(got) && !(got === 'number' && want.includes('integer'))) return [`${path}: expected ${want.join('|')}, got ${got}`];
  }
  if (typeof value === 'number') {
    if (schema.minimum != null && value < schema.minimum) errs.push(`${path}: below ${schema.minimum}`);
    if (schema.maximum != null && value > schema.maximum) errs.push(`${path}: above ${schema.maximum}`);
  }
  if (typeof value === 'string' && schema.minLength && value.length < schema.minLength) errs.push(`${path}: empty`);
  if (Array.isArray(value) && schema.items) value.forEach((v, i) => errs.push(...validate(schema.items, v, `${path}[${i}]`)));
  if (typeOf(value) === 'object') {
    for (const k of schema.required ?? []) if (value[k] === undefined) errs.push(`${path}.${k}: required`);
    for (const [k, s] of Object.entries(schema.properties ?? {})) if (value[k] !== undefined) errs.push(...validate(s, value[k], `${path}.${k}`));
  }
  return errs;
}
