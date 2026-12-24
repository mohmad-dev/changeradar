import type { ChangeFinding, DiffFile } from '../types.js';

const OPENAPI_FILE_RE = /(?:^|\/)(?:openapi|swagger)[^/]*\.(?:json|ya?ml)$/i;
const PATH_KEY_RE = /^\s*"?(\/[A-Za-z0-9_./{}-]+)"?\s*:\s*\{?\s*$/;
const METHOD_KEY_RE = /^\s*"?(get|post|put|patch|delete|options|head)"?\s*:\s*\{?\s*$/i;

export function checkOpenApiRules(file: DiffFile): ChangeFinding[] {
  const filePath = file.status === 'deleted' ? file.oldPath : file.newPath;
  if (!OPENAPI_FILE_RE.test(filePath)) {
    return [];
  }

  const findings: ChangeFinding[] = [];
  const removedEndpoints = new Map<string, number>();
  const addedEndpoints = new Set<string>();
  let inAddedRequiredBlock = false;

  for (const hunk of file.hunks) {
    for (const line of hunk.lines) {
      const pathMatch = PATH_KEY_RE.exec(line.content);
      if (pathMatch && pathMatch[1]) {
        const key = `endpoint ${pathMatch[1]}`;
        if (line.type === 'del') removedEndpoints.set(key, line.oldLine ?? 1);
        if (line.type === 'add') addedEndpoints.add(key);
      }

      const methodMatch = METHOD_KEY_RE.exec(line.content);
      if (methodMatch && methodMatch[1]) {
        const key = `method ${methodMatch[1].toUpperCase()}`;
        if (line.type === 'del' && !removedEndpoints.has(key)) {
          removedEndpoints.set(key, line.oldLine ?? 1);
        }
        if (line.type === 'add') addedEndpoints.add(key);
      }

      if (line.type === 'add') {
        if (/^\s*"?required"?\s*:/.test(line.content)) {
          inAddedRequiredBlock = true;
          const inlineArr = /required\s*:\s*\[([^\]]+)\]/.exec(line.content);
          if (inlineArr && inlineArr[1]) {
            findings.push({
              ruleId: 'openapi/new-required-field',
              category: 'openapi',
              severity: 'high',
              breaking: true,
              file: filePath,
              line: line.newLine ?? 1,
              message: `Added required OpenAPI schema fields (${inlineArr[1].trim()}).`,
              suggestion: 'Make new request fields optional or version the API endpoint.',
            });
            inAddedRequiredBlock = false;
          }
          continue;
        }

        if (inAddedRequiredBlock) {
          const itemMatch = /^\s*-\s*["']?([A-Za-z0-9_.-]+)["']?\s*$/.exec(line.content);
          if (itemMatch && itemMatch[1]) {
            findings.push({
              ruleId: 'openapi/new-required-field',
              category: 'openapi',
              severity: 'high',
              breaking: true,
              file: filePath,
              line: line.newLine ?? 1,
              message: `Added required OpenAPI field "${itemMatch[1]}".`,
              suggestion: 'Avoid adding new required fields to existing request payloads without versioning.',
            });
            continue;
          }
          if (!/^\s*$/.test(line.content)) {
            inAddedRequiredBlock = false;
          }
        }
      } else {
        inAddedRequiredBlock = false;
      }
    }
  }

  for (const [endpoint, lineNo] of removedEndpoints.entries()) {
    if (!addedEndpoints.has(endpoint)) {
      findings.push({
        ruleId: 'openapi/removed-endpoint',
        category: 'openapi',
        severity: 'critical',
        breaking: true,
        file: filePath,
        line: lineNo,
        message: `Removed OpenAPI ${endpoint} in "${filePath}".`,
        suggestion: 'Deprecate the route first or release a new API version before removal.',
      });
    }
  }

  return findings;
}
