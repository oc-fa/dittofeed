import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, "..");

const docsDir = path.join(rootDir, "packages", "docs");
const docsJsonPath = path.join(docsDir, "docs.json");
const snippetsDir = path.join(docsDir, "_snippets");
const imagesSrcDir = path.join(docsDir, "images");
const imagesOutDir = path.join(
  rootDir,
  "packages",
  "dashboard",
  "public",
  "user-guide-images",
);
const outFile = path.join(
  rootDir,
  "packages",
  "dashboard",
  "src",
  "data",
  "userGuideData.json",
);

const docsConfig = JSON.parse(fs.readFileSync(docsJsonPath, "utf8"));
const docTab = docsConfig.navigation.tabs.find(
  (t) => t.tab === "Documentation",
);
const resourcesGroup = docTab?.groups?.find(
  (g) => g.group === "Workspace Resources",
);
if (!resourcesGroup) {
  throw new Error(
    "Could not find 'Workspace Resources' group in packages/docs/docs.json",
  );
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

function slugifyHeading(text) {
  return text
    .toLowerCase()
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[^a-z0-9\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-");
}

function rewriteHref(href) {
  if (!href) return "";
  const trimmed = href.trim();
  if (trimmed.startsWith("#")) return trimmed;
  if (trimmed === "/resources/message-templates") {
    return "/user-guide/templates";
  }
  if (trimmed.startsWith("/resources/")) {
    return `/user-guide/${trimmed.slice("/resources/".length)}`;
  }
  if (trimmed.startsWith("/user-guide/") || trimmed.startsWith("/api-reference/")) {
    return trimmed;
  }
  if (trimmed.startsWith("/")) {
    return `https://docs.dittofeed.com${trimmed}`;
  }
  return trimmed;
}

const copiedImages = new Set();
fs.mkdirSync(imagesOutDir, { recursive: true });

function rewriteImageSrc(src) {
  const trimmed = src.trim();
  if (trimmed.startsWith("/images/")) {
    const relName = trimmed.slice("/images/".length);
    const srcPath = path.join(imagesSrcDir, relName);
    const destPath = path.join(imagesOutDir, relName);
    if (fs.existsSync(srcPath) && !copiedImages.has(relName)) {
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(srcPath, destPath);
      copiedImages.add(relName);
    }
    return `/dashboard/user-guide-images/${relName}`;
  }
  return trimmed;
}

function inlineSnippets(content) {
  return content.replace(
    /<Snippet\s+file=["']([^"']+)["']\s*\/>/g,
    (_m, file) => {
      const p = path.join(snippetsDir, file);
      if (fs.existsSync(p)) {
        return fs.readFileSync(p, "utf8").trim();
      }
      return "";
    },
  );
}

function decodeBasicEntities(text) {
  return text
    .replace(/&rarr;/g, "→")
    .replace(/&harr;/g, "↔")
    .replace(/&larr;/g, "←")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"');
}

function parseAttributes(attrStr) {
  const attrs = {};
  for (const m of attrStr.matchAll(
    /([a-zA-Z0-9_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
  )) {
    attrs[m[1]] = m[2] ?? m[3] ?? "";
  }
  return attrs;
}

function parseBlocks(rawBody) {
  const cleaned = rawBody
    .replace(/\r\n/g, "\n")
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, "")
    .trim();

  const lines = cleaned.split("\n");
  const blocks = [];
  const headings = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Horizontal rule
    if (/^---+$/.test(trimmed) || /^\*\*\*+$/.test(trimmed)) {
      blocks.push({ type: "divider" });
      i += 1;
      continue;
    }

    // Fenced code block
    const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_-]*)(?:\s+(.*))?$/);
    if (fenceMatch) {
      const language = fenceMatch[1] || "text";
      const label = (fenceMatch[2] || "").trim();
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      i += 1; // skip closing ```
      blocks.push({
        type: "code",
        language,
        label,
        code: codeLines.join("\n"),
      });
      continue;
    }

    // <CodeGroup> ... </CodeGroup>
    if (trimmed.startsWith("<CodeGroup")) {
      const innerLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("</CodeGroup")) {
        innerLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      const innerBlocks = parseBlocks(innerLines.join("\n")).blocks.filter(
        (b) => b.type === "code",
      );
      if (innerBlocks.length > 0) {
        blocks.push({ type: "codeGroup", items: innerBlocks });
      }
      continue;
    }

    // <Frame ...> ... </Frame>
    if (trimmed.startsWith("<Frame")) {
      const openEnd = trimmed.indexOf(">");
      const openTag = openEnd !== -1 ? trimmed.slice(0, openEnd + 1) : trimmed;
      const attrs = parseAttributes(openTag);
      const innerLines = [];
      const afterOpen = openEnd !== -1 ? trimmed.slice(openEnd + 1) : "";
      if (afterOpen.includes("</Frame>")) {
        innerLines.push(afterOpen.split("</Frame>")[0].trim());
        i += 1;
      } else {
        if (afterOpen.trim()) innerLines.push(afterOpen.trim());
        i += 1;
        while (i < lines.length && !lines[i].trim().includes("</Frame>")) {
          innerLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) {
          const beforeClose = lines[i].split("</Frame>")[0].trim();
          if (beforeClose) innerLines.push(beforeClose);
          i += 1;
        }
      }
      const innerText = innerLines.join("\n").trim();
      const mdImg = innerText.match(/!\[([^\]]*)\]\(([^)]+)\)/);
      const htmlImg = innerText.match(/<img\s+([^>]+?)\/?\s*>/i);
      if (mdImg) {
        blocks.push({
          type: "image",
          alt: mdImg[1] || attrs.caption || "",
          src: rewriteImageSrc(mdImg[2]),
          caption: attrs.caption || "",
        });
      } else if (htmlImg) {
        const imgAttrs = parseAttributes(htmlImg[1]);
        blocks.push({
          type: "image",
          alt: imgAttrs.alt || attrs.caption || "",
          src: rewriteImageSrc(imgAttrs.src || ""),
          caption: attrs.caption || "",
        });
      }
      continue;
    }

    // Standalone markdown image
    const standaloneImg = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
    if (standaloneImg) {
      blocks.push({
        type: "image",
        alt: standaloneImg[1] || "",
        src: rewriteImageSrc(standaloneImg[2]),
        caption: "",
      });
      i += 1;
      continue;
    }

    // Standalone HTML <img ...>
    if (/^<img\s/i.test(trimmed)) {
      const imgAttrs = parseAttributes(trimmed);
      if (imgAttrs.src) {
        blocks.push({
          type: "image",
          alt: imgAttrs.alt || "",
          src: rewriteImageSrc(imgAttrs.src),
          caption: "",
        });
      }
      i += 1;
      continue;
    }

    // <Note>, <Info>, <Warning>
    const calloutMatch = trimmed.match(/^<(Note|Info|Warning)(\s[^>]*)?>/);
    if (calloutMatch) {
      const tagName = calloutMatch[1];
      const closeTag = `</${tagName}>`;
      const innerLines = [];
      const restOfFirst = trimmed.slice(calloutMatch[0].length);
      if (restOfFirst.includes(closeTag)) {
        innerLines.push(restOfFirst.replace(closeTag, "").trim());
        i += 1;
      } else {
        if (restOfFirst.trim()) innerLines.push(restOfFirst.trim());
        i += 1;
        while (i < lines.length && !lines[i].includes(closeTag)) {
          innerLines.push(lines[i]);
          i += 1;
        }
        if (i < lines.length) {
          const beforeClose = lines[i].split(closeTag)[0].trim();
          if (beforeClose) innerLines.push(beforeClose);
          i += 1;
        }
      }
      blocks.push({
        type: "callout",
        variant: tagName.toLowerCase(),
        text: decodeBasicEntities(innerLines.join("\n").trim()),
      });
      continue;
    }

    // <Card ...> ... </Card>
    if (trimmed.startsWith("<Card")) {
      let cardTag = trimmed;
      while (i < lines.length && !cardTag.includes("</Card>") && !cardTag.includes("/>")) {
        i += 1;
        if (i < lines.length) cardTag += "\n" + lines[i];
      }
      i += 1;
      const openEnd = cardTag.indexOf(">");
      const openTag = openEnd !== -1 ? cardTag.slice(0, openEnd + 1) : cardTag;
      const attrs = parseAttributes(openTag);
      const inner = cardTag
        .slice(openEnd + 1)
        .replace(/<\/Card>/g, "")
        .trim();
      blocks.push({
        type: "card",
        title: attrs.title || "Open",
        href: rewriteHref(attrs.href || ""),
        description: decodeBasicEntities(inner),
      });
      continue;
    }

    // <Accordion ...> ... </Accordion>
    if (trimmed.startsWith("<Accordion")) {
      const attrs = parseAttributes(trimmed);
      const innerLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith("</Accordion")) {
        innerLines.push(lines[i]);
        i += 1;
      }
      i += 1;
      const innerParsed = parseBlocks(innerLines.join("\n"));
      blocks.push({
        type: "accordion",
        title: attrs.title || "Details",
        blocks: innerParsed.blocks,
      });
      continue;
    }

    // <iframe ...> (YouTube walkthrough embeds)
    if (trimmed.startsWith("<iframe")) {
      let tagBuf = trimmed;
      while (i < lines.length && !tagBuf.includes("</iframe>") && !tagBuf.includes("/>")) {
        i += 1;
        if (i < lines.length) tagBuf += " " + lines[i].trim();
      }
      i += 1;
      const attrs = parseAttributes(tagBuf);
      if (attrs.src && attrs.src.startsWith("https://www.youtube.com/embed/")) {
        blocks.push({
          type: "video",
          src: attrs.src,
          title: attrs.title || "Walkthrough Video",
        });
      }
      continue;
    }

    // Skip standalone raw HTML layout wrappers like <div> or <p> around embeds/images
    if (/^<\/?(div|p|br|span)\b[^>]*>$/i.test(trimmed)) {
      i += 1;
      continue;
    }

    // Markdown heading
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const text = decodeBasicEntities(headingMatch[2].trim());
      const id = slugifyHeading(text);
      blocks.push({ type: "heading", level, id, text });
      if (level === 2 || level === 3) {
        headings.push({ level, id, text });
      }
      i += 1;
      continue;
    }

    // Markdown table
    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|/.test(lines[i + 1].trim())
    ) {
      const parseRow = (rowLine) =>
        rowLine
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((cell) => decodeBasicEntities(cell.trim()));
      const headers = parseRow(trimmed);
      i += 2; // skip header + separator
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parseRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    // Unordered or ordered list
    const ulMatch = trimmed.match(/^[-*]\s+(.*)$/);
    const olMatch = trimmed.match(/^\d+\.\s+(.*)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        const m = ordered
          ? cur.match(/^\d+\.\s+(.*)$/)
          : cur.match(/^[-*]\s+(.*)$/);
        if (m) {
          items.push(decodeBasicEntities(m[1].trim()));
          i += 1;
        } else if (cur && !cur.startsWith("<") && !cur.startsWith("#") && !cur.startsWith("```") && items.length > 0 && /^\s{2,}/.test(lines[i])) {
          items[items.length - 1] += " " + decodeBasicEntities(cur);
          i += 1;
        } else {
          break;
        }
      }
      blocks.push({ type: "list", ordered, items });
      continue;
    }

    // Paragraph (collect consecutive text lines)
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith("<") ||
        cur.startsWith("|") ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^---+$/.test(cur)
      ) {
        break;
      }
      paraLines.push(cur);
      i += 1;
    }
    if (paraLines.length > 0) {
      blocks.push({
        type: "paragraph",
        text: decodeBasicEntities(paraLines.join(" ")),
      });
    } else {
      // Fallback: consume unknown HTML/tag line as text or skip
      const stripped = trimmed.replace(/<[^>]+>/g, "").trim();
      if (stripped) {
        blocks.push({ type: "paragraph", text: decodeBasicEntities(stripped) });
      }
      i += 1;
    }
  }

  return { blocks, headings };
}

// Rewrite internal markdown links inside block text recursively
function rewriteLinksInText(text) {
  return text.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_m, label, href) => {
    return `[${label}](${rewriteHref(href)})`;
  });
}

function rewriteLinksInBlocks(blocks) {
  return blocks.map((b) => {
    if (b.type === "paragraph" || b.type === "callout") {
      return { ...b, text: rewriteLinksInText(b.text) };
    }
    if (b.type === "list") {
      return { ...b, items: b.items.map(rewriteLinksInText) };
    }
    if (b.type === "table") {
      return {
        ...b,
        headers: b.headers.map(rewriteLinksInText),
        rows: b.rows.map((r) => r.map(rewriteLinksInText)),
      };
    }
    if (b.type === "accordion") {
      return { ...b, blocks: rewriteLinksInBlocks(b.blocks) };
    }
    if (b.type === "card") {
      return {
        ...b,
        href: rewriteHref(b.href),
        description: rewriteLinksInText(b.description),
      };
    }
    return b;
  });
}

const navTree = [];
const pages = [];

function processNavEntries(entries, parentSection) {
  const result = [];
  for (const entry of entries) {
    if (typeof entry === "string") {
      const mdxPath = path.join(docsDir, `${entry}.mdx`);
      if (!fs.existsSync(mdxPath)) {
        throw new Error(`Missing resource MDX file: ${mdxPath}`);
      }
      const raw = fs.readFileSync(mdxPath, "utf8");
      const { meta, body } = parseFrontmatter(raw);
      const expanded = inlineSnippets(body);
      const parsed = parseBlocks(expanded);
      const slug = entry.replace(/^resources\//, "");
      const title = meta.title || slug.split("/").pop();
      const description = meta.description || "";

      pages.push({
        slug,
        title,
        description,
        section: parentSection,
        sourceUrl: `https://docs.dittofeed.com/${entry}`,
        headings: parsed.headings,
        blocks: rewriteLinksInBlocks(parsed.blocks),
      });

      result.push({
        type: "page",
        slug,
        title,
      });
    } else if (entry && entry.group && Array.isArray(entry.pages)) {
      const children = processNavEntries(entry.pages, entry.group);
      result.push({
        type: "group",
        title: entry.group,
        children,
      });
    }
  }
  return result;
}

const builtNav = processNavEntries(
  resourcesGroup.pages,
  "Workspace Resources",
);
navTree.push(...builtNav);

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(
  outFile,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      sourceDocsBaseUrl: "https://docs.dittofeed.com/resources/introduction",
      totalPages: pages.length,
      navTree,
      pages,
    },
    null,
    2,
  ),
  "utf8",
);

const stat = fs.statSync(outFile);
console.log(
  `Generated ${outFile} (${(stat.size / 1024).toFixed(1)} KB) with ${pages.length} pages and copied ${copiedImages.size} images to ${imagesOutDir}`,
);
