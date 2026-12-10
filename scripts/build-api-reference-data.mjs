import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

const docsDir = path.join(rootDir, "packages", "docs");
const docsJsonPath = path.join(docsDir, "docs.json");
const openApiPath = path.join(docsDir, "open-api.json");
const outDir = path.join(rootDir, "packages", "dashboard", "src", "data");
const outFile = path.join(outDir, "apiReferenceData.json");

const docsConfig = JSON.parse(fs.readFileSync(docsJsonPath, "utf8"));
const openApiSpec = JSON.parse(fs.readFileSync(openApiPath, "utf8"));

const apiRefTab = docsConfig.navigation.tabs.find(
  (t) => t.tab === "API Reference",
);
if (!apiRefTab) {
  throw new Error("Could not find API Reference tab in packages/docs/docs.json");
}

const pagePaths = [];
function collectPages(items) {
  for (const item of items) {
    if (typeof item === "string") {
      pagePaths.push(item);
    } else if (item && Array.isArray(item.pages)) {
      collectPages(item.pages);
    }
  }
}
for (const group of apiRefTab.groups ?? []) {
  collectPages(group.pages ?? []);
}

function parseFrontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return { meta: {}, body: raw.trim() };
  }
  const meta = {};
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    let val = line.slice(idx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    meta[key] = val;
  }
  return { meta, body: match[2].trim() };
}

function extractMdxContent(body) {
  // Remove MDX JSX comments {/* ... */}
  const cleaned = body.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").trim();
  const codeBlocks = [];
  const proseParts = [];
  const fenceRegex = /```([a-zA-Z0-9_-]*)(?:[ \t]+([^\r\n]*))?\r?\n([\s\S]*?)```/g;
  let lastIndex = 0;
  let match;
  while ((match = fenceRegex.exec(cleaned)) !== null) {
    const before = cleaned.slice(lastIndex, match.index).trim();
    if (before) proseParts.push(before);
    codeBlocks.push({
      language: match[1] || "json",
      label: (match[2] || "").trim() || "Example",
      code: match[3].trim(),
    });
    lastIndex = fenceRegex.lastIndex;
  }
  const after = cleaned.slice(lastIndex).trim();
  if (after) proseParts.push(after);
  return {
    prose: proseParts.join("\n\n"),
    codeBlocks,
  };
}

function resolveRef(ref) {
  if (!ref || !ref.startsWith("#/")) return null;
  const parts = ref.slice(2).split("/");
  let cur = openApiSpec;
  for (const part of parts) {
    if (cur && typeof cur === "object" && part in cur) {
      cur = cur[part];
    } else {
      return null;
    }
  }
  return cur;
}

function sanitizeSchema(node, seenRefs = new Set(), depth = 0) {
  if (!node || typeof node !== "object") return null;
  if (depth > 8) {
    return { type: node.type || "object", description: node.description };
  }
  if (node.$ref) {
    if (seenRefs.has(node.$ref)) {
      const refName = node.$ref.split("/").pop();
      return { type: refName || "object", refName };
    }
    const resolved = resolveRef(node.$ref);
    if (!resolved) {
      return { type: "object", refName: node.$ref.split("/").pop() };
    }
    const nextSeen = new Set(seenRefs);
    nextSeen.add(node.$ref);
    return sanitizeSchema(resolved, nextSeen, depth + 1);
  }

  const out = {};
  if (node.type) out.type = node.type;
  if (node.format) out.format = node.format;
  if (node.description) out.description = node.description;
  if (node.const !== undefined) out.const = node.const;
  if (Array.isArray(node.enum)) out.enum = node.enum;
  if (node.default !== undefined) out.default = node.default;
  if (Array.isArray(node.examples) && node.examples.length > 0) {
    out.examples = node.examples.slice(0, 2);
  }
  if (Array.isArray(node.required) && node.required.length > 0) {
    out.required = node.required;
  }
  if (node.properties && typeof node.properties === "object") {
    out.properties = {};
    for (const [k, v] of Object.entries(node.properties)) {
      const s = sanitizeSchema(v, seenRefs, depth + 1);
      if (s) out.properties[k] = s;
    }
  }
  if (node.items) {
    out.items = sanitizeSchema(node.items, seenRefs, depth + 1);
  }
  if (Array.isArray(node.anyOf)) {
    out.anyOf = node.anyOf
      .map((s) => sanitizeSchema(s, seenRefs, depth + 1))
      .filter(Boolean);
  }
  if (Array.isArray(node.oneOf)) {
    out.oneOf = node.oneOf
      .map((s) => sanitizeSchema(s, seenRefs, depth + 1))
      .filter(Boolean);
  }
  if (Array.isArray(node.allOf)) {
    out.allOf = node.allOf
      .map((s) => sanitizeSchema(s, seenRefs, depth + 1))
      .filter(Boolean);
  }
  if (node.additionalProperties === true) {
    out.additionalProperties = true;
  } else if (
    node.additionalProperties &&
    typeof node.additionalProperties === "object"
  ) {
    out.additionalProperties = sanitizeSchema(
      node.additionalProperties,
      seenRefs,
      depth + 1,
    );
  }
  return out;
}

function synthesizeExample(schema, depth = 0) {
  if (!schema || depth > 5) return undefined;
  if (Array.isArray(schema.examples) && schema.examples.length > 0) {
    return schema.examples[0];
  }
  if (schema.const !== undefined) return schema.const;
  if (schema.default !== undefined) return schema.default;
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return schema.enum[0];
  }
  if (Array.isArray(schema.anyOf) && schema.anyOf.length > 0) {
    return synthesizeExample(schema.anyOf[0], depth + 1);
  }
  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    return synthesizeExample(schema.oneOf[0], depth + 1);
  }
  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged = {};
    for (const part of schema.allOf) {
      const ex = synthesizeExample(part, depth + 1);
      if (ex && typeof ex === "object" && !Array.isArray(ex)) {
        Object.assign(merged, ex);
      }
    }
    return merged;
  }
  if (schema.type === "object" || schema.properties) {
    const obj = {};
    const props = schema.properties ?? {};
    const requiredSet = new Set(schema.required ?? []);
    const keys = Object.keys(props);
    // Include required keys + up to 6 optional keys for concise readable examples
    let optionalCount = 0;
    for (const key of keys) {
      if (!requiredSet.has(key)) {
        if (optionalCount >= 5) continue;
        optionalCount += 1;
      }
      const val = synthesizeExample(props[key], depth + 1);
      if (val !== undefined) {
        obj[key] = val;
      }
    }
    return obj;
  }
  if (schema.type === "array") {
    const item = synthesizeExample(schema.items, depth + 1);
    return item !== undefined ? [item] : [];
  }
  if (schema.type === "string") {
    if (schema.format === "uuid") return "00000000-0000-4000-8000-000000000000";
    if (schema.format === "date-time") return "2025-01-01T00:00:00.000Z";
    if (schema.format === "email") return "user@example.com";
    return "string";
  }
  if (schema.type === "number" || schema.type === "integer") return 0;
  if (schema.type === "boolean") return true;
  return undefined;
}

function inferCategory(slug, tags, endpointPath) {
  if (tags && tags.length > 0) return tags[0];
  if (endpointPath.startsWith("/api/public/apps")) return "Public Apps";
  if (endpointPath.startsWith("/api/public/webhooks")) return "Webhooks";
  if (endpointPath.startsWith("/api/public/subscription-management")) {
    return "Subscription Management";
  }
  const seg = slug.split("/")[1] || "General";
  return seg
    .split("-")
    .map((s) => s.charAt(0).toUpperCase() + s.slice(1))
    .join(" ");
}

function inferAuthType(endpointPath, operation) {
  if (operation.security && operation.security.length > 0) {
    const secKey = Object.keys(operation.security[0])[0];
    if (secKey === "publicWriteKey") return "writeKey";
  }
  if (endpointPath.startsWith("/api/public/apps")) return "writeKey";
  if (
    endpointPath.startsWith("/api/admin") ||
    endpointPath.startsWith("/api-l/admin") ||
    endpointPath.startsWith("/api-l/sessions")
  ) {
    return "adminBearer";
  }
  if (endpointPath.startsWith("/api/public/webhooks/segment")) {
    return "segmentSignature";
  }
  return "none";
}

const endpoints = [];
const missing = [];

for (const pagePath of pagePaths) {
  const mdxPath = path.join(docsDir, `${pagePath}.mdx`);
  if (!fs.existsSync(mdxPath)) {
    missing.push(pagePath);
    continue;
  }
  const raw = fs.readFileSync(mdxPath, "utf8");
  const { meta, body } = parseFrontmatter(raw);
  const { prose, codeBlocks } = extractMdxContent(body);

  const openapiDirective = (meta.openapi || meta.title || "").trim();
  const parts = openapiDirective.split(/\s+/);
  const method = (parts[0] || "GET").toUpperCase();
  const endpointPath = parts.slice(1).join(" ").trim();

  const slug = pagePath.replace(/^api-reference\//, "");
  const pathItem = openApiSpec.paths?.[endpointPath];
  const operation = pathItem?.[method.toLowerCase()] ?? {};

  const parameters = (operation.parameters ?? []).map((p) => {
    const resolved = p.$ref ? resolveRef(p.$ref) || p : p;
    return {
      name: resolved.name,
      in: resolved.in,
      required: Boolean(resolved.required),
      description: resolved.description || resolved.schema?.description || "",
      schema: sanitizeSchema(resolved.schema),
    };
  });

  const jsonBodyContent =
    operation.requestBody?.content?.["application/json"] ??
    operation.requestBody?.content?.["multipart/form-data"];
  const requestBodySchema = jsonBodyContent?.schema
    ? sanitizeSchema(jsonBodyContent.schema)
    : null;
  const requestBodyContentType = operation.requestBody?.content?.["application/json"]
    ? "application/json"
    : operation.requestBody?.content?.["multipart/form-data"]
      ? "multipart/form-data"
      : null;

  const responses = Object.entries(operation.responses ?? {}).map(
    ([statusCode, resp]) => {
      const resolved = resp.$ref ? resolveRef(resp.$ref) || resp : resp;
      const content = resolved.content?.["application/json"];
      return {
        statusCode,
        description: resolved.description || "",
        schema: content?.schema ? sanitizeSchema(content.schema) : null,
      };
    },
  );

  // Pick example request body: prefer explicit JSON code block from MDX
  let exampleBody = null;
  const mdxJsonBlock = codeBlocks.find(
    (b) => b.language === "json" || b.label.toLowerCase().includes("body"),
  );
  if (mdxJsonBlock) {
    exampleBody = mdxJsonBlock.code;
  } else if (requestBodySchema) {
    const synth = synthesizeExample(requestBodySchema);
    if (synth !== undefined) {
      exampleBody = JSON.stringify(synth, null, 2);
    }
  }

  endpoints.push({
    slug,
    sourceUrl: `https://docs.dittofeed.com/${pagePath}`,
    title: meta.title || `${method} ${endpointPath}`,
    method,
    path: endpointPath,
    category: inferCategory(slug, operation.tags, endpointPath),
    authType: inferAuthType(endpointPath, operation),
    description: operation.description || "",
    prose,
    codeBlocks,
    parameters,
    requestBody: requestBodySchema
      ? {
          required: Boolean(operation.requestBody?.required),
          contentType: requestBodyContentType || "application/json",
          schema: requestBodySchema,
        }
      : null,
    responses,
    exampleBody,
  });
}

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(
  outFile,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      sourceDocsBaseUrl: "https://docs.dittofeed.com",
      totalEndpoints: endpoints.length,
      endpoints,
    },
    null,
    2,
  ),
  "utf8",
);

const stat = fs.statSync(outFile);
console.log(
  `Generated ${outFile} (${(stat.size / 1024).toFixed(1)} KB) with ${endpoints.length} endpoints (missing: ${missing.length})`,
);
if (missing.length > 0) {
  console.error("Missing MDX files:", missing);
  process.exit(1);
}
