import {
  ArrowBackOutlined,
  ArrowForwardOutlined,
  CheckOutlined,
  ContentCopyOutlined,
  ExpandLess,
  ExpandMore,
  LaunchOutlined,
  SearchOutlined,
} from "@mui/icons-material";
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  Collapse,
  Divider,
  IconButton,
  InputAdornment,
  Link as MuiLink,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import Link from "next/link";
import React, { useMemo, useState } from "react";

import {
  UserGuideBlock,
  UserGuideCodeBlock,
  UserGuideNavNode,
  UserGuideNeighbor,
  UserGuidePage,
} from "../../lib/userGuideTypes";

function getAppShortcut(slug: string): { label: string; href: string } | null {
  if (slug === "journeys" || slug.startsWith("journey-nodes/")) {
    return { label: "Open Journeys", href: "/journeys" };
  }
  if (slug === "segments" || slug.startsWith("segment-nodes/")) {
    return { label: "Open Segments", href: "/segments" };
  }
  if (slug === "templates" || slug.startsWith("templates/")) {
    return { label: "Open Message Templates", href: "/templates" };
  }
  if (slug === "user-properties" || slug.startsWith("user-property-types/")) {
    return { label: "Open User Properties", href: "/user-properties" };
  }
  if (slug === "subscription-groups") {
    return { label: "Open Subscription Groups", href: "/subscription-groups" };
  }
  if (slug === "broadcasts") {
    return { label: "Open Broadcasts", href: "/broadcasts" };
  }
  if (slug === "groups") {
    return { label: "Open Users", href: "/users" };
  }
  if (slug === "workspaces") {
    return { label: "Open Settings", href: "/settings" };
  }
  return null;
}

function isSafeHref(href: string): boolean {
  if (!href) return false;
  if (href.startsWith("/") || href.startsWith("#")) return true;
  try {
    const parsed = new URL(href);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * Safely parses inline Markdown (**bold**, *italic*, `code`, [label](href)) into React elements.
 */
function renderInline(text: string): React.ReactNode[] {
  const tokenRegex =
    /(\[([^\]]+)\]\(([^)]+)\)|`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*)/g;
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyCounter = 0;

  // eslint-disable-next-line no-cond-assign
  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const key = `inl-${keyCounter}`;
    keyCounter += 1;

    if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3];
      if (!isSafeHref(href)) {
        nodes.push(label);
      } else if (href.startsWith("/")) {
        nodes.push(
          <MuiLink
            key={key}
            component={Link}
            href={href}
            underline="hover"
            sx={{ fontWeight: 500 }}
          >
            {label}
          </MuiLink>,
        );
      } else if (href.startsWith("#")) {
        nodes.push(
          <MuiLink key={key} href={href} underline="hover" sx={{ fontWeight: 500 }}>
            {label}
          </MuiLink>,
        );
      } else {
        nodes.push(
          <MuiLink
            key={key}
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            underline="hover"
            sx={{ fontWeight: 500 }}
          >
            {label}
          </MuiLink>,
        );
      }
    } else if (match[4] !== undefined) {
      nodes.push(
        <Box
          key={key}
          component="code"
          sx={{
            fontFamily: "monospace",
            fontSize: "0.84em",
            px: 0.6,
            py: 0.15,
            borderRadius: 0.75,
            bgcolor: "grey.100",
            border: "1px solid",
            borderColor: "grey.200",
            color: "text.primary",
          }}
        >
          {match[4]}
        </Box>,
      );
    } else if (match[5] !== undefined) {
      nodes.push(<strong key={key}>{match[5]}</strong>);
    } else if (match[6] !== undefined) {
      nodes.push(<em key={key}>{match[6]}</em>);
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function CodeBlockView({ block }: { block: UserGuideCodeBlock }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(block.code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  return (
    <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 1.5 }}>
      <Box
        sx={{
          px: 1.5,
          py: 0.6,
          bgcolor: "#1e293b",
          color: "#cbd5e1",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Typography
          variant="caption"
          sx={{ fontFamily: "monospace", fontSize: "0.74rem", fontWeight: 600 }}
        >
          {block.label || block.language || "code"}
        </Typography>
        <Tooltip title={copied ? "Copied!" : "Copy"}>
          <IconButton
            size="small"
            sx={{ color: "#cbd5e1" }}
            onClick={() => {
              void handleCopy();
            }}
          >
            {copied ? (
              <CheckOutlined sx={{ fontSize: 15, color: "#4ade80" }} />
            ) : (
              <ContentCopyOutlined sx={{ fontSize: 15 }} />
            )}
          </IconButton>
        </Tooltip>
      </Box>
      <Box
        component="pre"
        sx={{
          m: 0,
          p: 1.5,
          bgcolor: "#0f172a",
          color: "#e2e8f0",
          fontSize: "0.78rem",
          fontFamily: "monospace",
          overflowX: "auto",
          maxHeight: 460,
        }}
      >
        {block.code}
      </Box>
    </Paper>
  );
}

function CodeGroupView({ items }: { items: UserGuideCodeBlock[] }) {
  const [tab, setTab] = useState(0);
  const safeIdx = tab < items.length ? tab : 0;
  const active = items[safeIdx];
  if (!active) return null;

  return (
    <Paper variant="outlined" sx={{ overflow: "hidden", borderRadius: 1.5 }}>
      <Tabs
        value={safeIdx}
        onChange={(_e, next: number) => setTab(next)}
        sx={{
          minHeight: 36,
          bgcolor: "#1e293b",
          "& .MuiTab-root": {
            minHeight: 36,
            py: 0.5,
            color: "#94a3b8",
            fontSize: "0.76rem",
            textTransform: "none",
            "&.Mui-selected": { color: "#ffffff" },
          },
        }}
      >
        {items.map((item, idx) => (
          <Tab
            key={`${item.label || item.language}-${idx}`}
            label={item.label || item.language || `Tab ${idx + 1}`}
          />
        ))}
      </Tabs>
      <Box
        component="pre"
        sx={{
          m: 0,
          p: 1.5,
          bgcolor: "#0f172a",
          color: "#e2e8f0",
          fontSize: "0.78rem",
          fontFamily: "monospace",
          overflowX: "auto",
          maxHeight: 460,
        }}
      >
        {active.code}
      </Box>
    </Paper>
  );
}

function BlockRenderer({ blocks }: { blocks: UserGuideBlock[] }) {
  return (
    <Stack spacing={2}>
      {blocks.map((block, idx) => {
        const key = `${block.type}-${idx}`;
        switch (block.type) {
          case "divider":
            return <Divider key={key} sx={{ my: 1 }} />;

          case "heading": {
            const variant =
              block.level <= 2 ? "h4" : block.level === 3 ? "h5" : "h6";
            return (
              <Typography
                key={key}
                id={block.id}
                variant={variant}
                sx={{
                  fontWeight: 700,
                  pt: block.level <= 2 ? 1.5 : 0.75,
                  scrollMarginTop: 80,
                  borderBottom: block.level <= 2 ? "1px solid" : "none",
                  borderColor: "grey.200",
                  pb: block.level <= 2 ? 0.5 : 0,
                }}
              >
                {renderInline(block.text)}
              </Typography>
            );
          }

          case "paragraph":
            return (
              <Typography
                key={key}
                variant="body1"
                sx={{ color: "text.primary", lineHeight: 1.7, fontSize: "0.94rem" }}
              >
                {renderInline(block.text)}
              </Typography>
            );

          case "list": {
            const ListTag = block.ordered ? "ol" : "ul";
            return (
              <Box
                key={key}
                component={ListTag}
                sx={{
                  m: 0,
                  pl: 3,
                  "& li": {
                    mb: 0.75,
                    lineHeight: 1.65,
                    fontSize: "0.94rem",
                    color: "text.primary",
                  },
                }}
              >
                {block.items.map((item, liIdx) => (
                  <li key={`${key}-li-${liIdx}`}>{renderInline(item)}</li>
                ))}
              </Box>
            );
          }

          case "code":
            return <CodeBlockView key={key} block={block} />;

          case "codeGroup":
            return <CodeGroupView key={key} items={block.items} />;

          case "callout": {
            const severity =
              block.variant === "warning" ? "warning" : "info";
            return (
              <Alert
                key={key}
                severity={severity}
                sx={{
                  borderRadius: 1.5,
                  "& .MuiAlert-message": {
                    fontSize: "0.88rem",
                    lineHeight: 1.6,
                  },
                }}
              >
                {renderInline(block.text)}
              </Alert>
            );
          }

          case "image":
            return (
              <Paper
                key={key}
                variant="outlined"
                sx={{
                  p: 1.25,
                  borderRadius: 1.5,
                  bgcolor: "grey.50",
                  textAlign: "center",
                }}
              >
                <Box
                  component="img"
                  src={block.src}
                  alt={block.alt}
                  loading="lazy"
                  sx={{
                    maxWidth: "100%",
                    height: "auto",
                    borderRadius: 1,
                    display: "block",
                    mx: "auto",
                    border: "1px solid",
                    borderColor: "grey.200",
                  }}
                />
                {block.caption || block.alt ? (
                  <Typography
                    variant="caption"
                    sx={{
                      display: "block",
                      mt: 0.75,
                      color: "text.secondary",
                    }}
                  >
                    {block.caption || block.alt}
                  </Typography>
                ) : null}
              </Paper>
            );

          case "card": {
            const internal = block.href.startsWith("/");
            return (
              <Paper
                key={key}
                component={internal ? Link : "a"}
                href={isSafeHref(block.href) ? block.href : "#"}
                target={internal ? undefined : "_blank"}
                rel={internal ? undefined : "noopener noreferrer"}
                variant="outlined"
                sx={{
                  display: "block",
                  p: 2,
                  borderRadius: 1.5,
                  textDecoration: "none",
                  color: "inherit",
                  transition: "border-color 0.15s ease, background-color 0.15s ease",
                  "&:hover": {
                    borderColor: "primary.main",
                    bgcolor: "primary.lighter",
                  },
                }}
              >
                <Stack
                  direction="row"
                  alignItems="center"
                  justifyContent="space-between"
                >
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>
                    {block.title}
                  </Typography>
                  <ArrowForwardOutlined
                    sx={{ fontSize: 18, color: "primary.main" }}
                  />
                </Stack>
                {block.description ? (
                  <Typography
                    variant="body2"
                    color="text.secondary"
                    sx={{ mt: 0.5 }}
                  >
                    {renderInline(block.description)}
                  </Typography>
                ) : null}
              </Paper>
            );
          }

          case "accordion":
            return (
              <Accordion
                key={key}
                variant="outlined"
                disableGutters
                sx={{ borderRadius: 1.5, "&:before": { display: "none" } }}
              >
                <AccordionSummary expandIcon={<ExpandMore />}>
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    {block.title}
                  </Typography>
                </AccordionSummary>
                <AccordionDetails>
                  <BlockRenderer blocks={block.blocks} />
                </AccordionDetails>
              </Accordion>
            );

          case "video":
            return (
              <Paper
                key={key}
                variant="outlined"
                sx={{ overflow: "hidden", borderRadius: 1.5 }}
              >
                <Box
                  sx={{
                    position: "relative",
                    width: "100%",
                    pt: "56.25%",
                    bgcolor: "#000",
                  }}
                >
                  <Box
                    component="iframe"
                    src={block.src}
                    title={block.title}
                    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                    allowFullScreen
                    sx={{
                      position: "absolute",
                      top: 0,
                      left: 0,
                      width: "100%",
                      height: "100%",
                      border: 0,
                    }}
                  />
                </Box>
              </Paper>
            );

          case "table":
            return (
              <Paper
                key={key}
                variant="outlined"
                sx={{ overflowX: "auto", borderRadius: 1.5 }}
              >
                <Table size="small">
                  <TableHead>
                    <TableRow sx={{ bgcolor: "grey.50" }}>
                      {block.headers.map((h, hIdx) => (
                        <TableCell key={hIdx} sx={{ fontWeight: 700 }}>
                          {renderInline(h)}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {block.rows.map((row, rIdx) => (
                      <TableRow key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <TableCell key={cIdx}>{renderInline(cell)}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Paper>
            );
        }
      })}
    </Stack>
  );
}

function filterNavTree(
  nodes: UserGuideNavNode[],
  query: string,
): UserGuideNavNode[] {
  if (!query) return nodes;
  const q = query.toLowerCase();
  const out: UserGuideNavNode[] = [];
  for (const node of nodes) {
    if (node.type === "page") {
      if (
        node.title.toLowerCase().includes(q) ||
        node.slug.toLowerCase().includes(q)
      ) {
        out.push(node);
      }
    } else {
      const children = filterNavTree(node.children, q);
      if (children.length > 0 || node.title.toLowerCase().includes(q)) {
        out.push({ ...node, children: children.length > 0 ? children : node.children });
      }
    }
  }
  return out;
}

function NavGroupSection({
  node,
  activeSlug,
  forceExpand,
}: {
  node: Extract<UserGuideNavNode, { type: "group" }>;
  activeSlug: string;
  forceExpand: boolean;
}) {
  const containsActive = node.children.some(
    (c) => c.type === "page" && c.slug === activeSlug,
  );
  const [open, setOpen] = useState(true);
  const isOpen = forceExpand || open || containsActive;

  return (
    <Box sx={{ mt: 0.75, mb: 0.75 }}>
      <Box
        component="button"
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        sx={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          px: 1.25,
          py: 0.55,
          border: "none",
          background: "transparent",
          cursor: "pointer",
          color: "text.secondary",
          borderRadius: 1,
          "&:hover": { bgcolor: "grey.100" },
        }}
      >
        <Typography
          variant="caption"
          sx={{
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: 0.45,
            fontSize: "0.69rem",
          }}
        >
          {node.title}
        </Typography>
        {isOpen ? (
          <ExpandLess sx={{ fontSize: 16 }} />
        ) : (
          <ExpandMore sx={{ fontSize: 16 }} />
        )}
      </Box>
      <Collapse in={isOpen}>
        <Stack
          spacing={0.25}
          sx={{
            ml: 1.25,
            pl: 1,
            borderLeft: "1px solid",
            borderColor: "grey.200",
            mt: 0.25,
          }}
        >
          {node.children.map((child) =>
            child.type === "page" ? (
              <Box
                key={child.slug}
                component={Link}
                href={`/user-guide/${child.slug}`}
                sx={{
                  display: "block",
                  px: 1,
                  py: 0.55,
                  borderRadius: 1,
                  textDecoration: "none",
                  fontSize: "0.8rem",
                  fontWeight: child.slug === activeSlug ? 600 : 400,
                  bgcolor:
                    child.slug === activeSlug ? "primary.lighter" : "transparent",
                  color:
                    child.slug === activeSlug ? "primary.main" : "text.primary",
                  "&:hover": {
                    bgcolor:
                      child.slug === activeSlug ? "primary.lighter" : "grey.100",
                  },
                }}
              >
                {child.title}
              </Box>
            ) : (
              <NavGroupSection
                key={child.title}
                node={child}
                activeSlug={activeSlug}
                forceExpand={forceExpand}
              />
            ),
          )}
        </Stack>
      </Collapse>
    </Box>
  );
}

export interface UserGuideViewProps {
  page: UserGuidePage;
  navTree: UserGuideNavNode[];
  totalPages: number;
  prev: UserGuideNeighbor | null;
  next: UserGuideNeighbor | null;
}

export default function UserGuideView({
  page,
  navTree,
  totalPages,
  prev,
  next,
}: UserGuideViewProps) {
  const [search, setSearch] = useState("");
  const filteredTree = useMemo(
    () => filterNavTree(navTree, search.trim()),
    [navTree, search],
  );
  const shortcut = useMemo(() => getAppShortcut(page.slug), [page.slug]);

  return (
    <Box
      sx={{
        display: "flex",
        height: "calc(100vh - 60px)",
        width: "100%",
        overflow: "hidden",
        bgcolor: "background.default",
      }}
    >
      {/* Left User Guide Tree Sidebar */}
      <Box
        sx={{
          width: 264,
          flexShrink: 0,
          borderRight: "1px solid",
          borderColor: "grey.200",
          bgcolor: "background.paper",
          display: "flex",
          flexDirection: "column",
          height: "100%",
        }}
      >
        <Box sx={{ p: 1.5, borderBottom: "1px solid", borderColor: "grey.200" }}>
          <Typography
            variant="subtitle2"
            sx={{ fontWeight: 700, mb: 1, color: "text.primary" }}
          >
            Workspace User Guide ({totalPages})
          </Typography>
          <TextField
            size="small"
            fullWidth
            placeholder="Search guide..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchOutlined sx={{ fontSize: 18, color: "text.secondary" }} />
                </InputAdornment>
              ),
              sx: { fontSize: "0.82rem" },
            }}
          />
        </Box>

        <Box sx={{ flex: 1, overflowY: "auto", p: 1 }}>
          <Stack spacing={0.25}>
            {filteredTree.map((node) =>
              node.type === "page" ? (
                <Box
                  key={node.slug}
                  component={Link}
                  href={`/user-guide/${node.slug}`}
                  sx={{
                    display: "block",
                    px: 1.25,
                    py: 0.65,
                    borderRadius: 1,
                    textDecoration: "none",
                    fontSize: "0.82rem",
                    fontWeight: node.slug === page.slug ? 600 : 500,
                    bgcolor:
                      node.slug === page.slug ? "primary.lighter" : "transparent",
                    color:
                      node.slug === page.slug ? "primary.main" : "text.primary",
                    "&:hover": {
                      bgcolor:
                        node.slug === page.slug ? "primary.lighter" : "grey.100",
                    },
                  }}
                >
                  {node.title}
                </Box>
              ) : (
                <NavGroupSection
                  key={node.title}
                  node={node}
                  activeSlug={page.slug}
                  forceExpand={search.trim().length > 0}
                />
              ),
            )}
          </Stack>
        </Box>
      </Box>

      {/* Center Article + Right On-This-Page TOC */}
      <Box sx={{ flex: 1, overflowY: "auto", p: { xs: 2.5, md: 4 } }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns:
              page.headings.length > 0
                ? { xs: "1fr", xl: "minmax(0, 1fr) 210px" }
                : "1fr",
            gap: 4,
            maxWidth: 1080,
            mx: "auto",
            alignItems: "start",
          }}
        >
          {/* Main Document Body */}
          <Box sx={{ minWidth: 0 }}>
            <Stack
              direction="row"
              alignItems="center"
              justifyContent="space-between"
              flexWrap="wrap"
              gap={1}
              sx={{ mb: 1.25 }}
            >
              <Chip
                label={page.section}
                size="small"
                sx={{ fontSize: "0.72rem", fontWeight: 600 }}
              />
              {shortcut ? (
                <Button
                  component={Link}
                  href={shortcut.href}
                  size="small"
                  variant="outlined"
                  endIcon={<LaunchOutlined sx={{ fontSize: 14 }} />}
                  sx={{ textTransform: "none", fontSize: "0.78rem" }}
                >
                  {shortcut.label}
                </Button>
              ) : null}
            </Stack>

            <Typography variant="h2" sx={{ fontWeight: 700, mb: 0.75 }}>
              {page.title}
            </Typography>
            {page.description ? (
              <Typography
                variant="body1"
                sx={{ color: "text.secondary", mb: 2.5, fontSize: "1rem" }}
              >
                {page.description}
              </Typography>
            ) : (
              <Box sx={{ mb: 2 }} />
            )}

            <Divider sx={{ mb: 3 }} />

            <BlockRenderer blocks={page.blocks} />

            {/* Previous / Next Footer */}
            <Divider sx={{ mt: 4, mb: 2.5 }} />
            <Stack
              direction={{ xs: "column", sm: "row" }}
              spacing={2}
              justifyContent="space-between"
            >
              {prev ? (
                <Paper
                  component={Link}
                  href={`/user-guide/${prev.slug}`}
                  variant="outlined"
                  sx={{
                    flex: 1,
                    p: 1.5,
                    borderRadius: 1.5,
                    textDecoration: "none",
                    color: "inherit",
                    "&:hover": {
                      borderColor: "primary.main",
                      bgcolor: "primary.lighter",
                    },
                  }}
                >
                  <Stack direction="row" spacing={1} alignItems="center">
                    <ArrowBackOutlined
                      sx={{ fontSize: 16, color: "text.secondary" }}
                    />
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Previous
                      </Typography>
                      <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                        {prev.title}
                      </Typography>
                    </Box>
                  </Stack>
                </Paper>
              ) : (
                <Box sx={{ flex: 1 }} />
              )}

              {next ? (
                <Paper
                  component={Link}
                  href={`/user-guide/${next.slug}`}
                  variant="outlined"
                  sx={{
                    flex: 1,
                    p: 1.5,
                    borderRadius: 1.5,
                    textDecoration: "none",
                    color: "inherit",
                    textAlign: "right",
                    "&:hover": {
                      borderColor: "primary.main",
                      bgcolor: "primary.lighter",
                    },
                  }}
                >
                  <Stack
                    direction="row"
                    spacing={1}
                    alignItems="center"
                    justifyContent="flex-end"
                  >
                    <Box>
                      <Typography variant="caption" color="text.secondary">
                        Next
                      </Typography>
                      <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                        {next.title}
                      </Typography>
                    </Box>
                    <ArrowForwardOutlined
                      sx={{ fontSize: 16, color: "text.secondary" }}
                    />
                  </Stack>
                </Paper>
              ) : (
                <Box sx={{ flex: 1 }} />
              )}
            </Stack>
          </Box>

          {/* Right Sticky TOC */}
          {page.headings.length > 0 ? (
            <Box
              sx={{
                display: { xs: "none", xl: "block" },
                position: "sticky",
                top: 0,
                borderLeft: "1px solid",
                borderColor: "grey.200",
                pl: 2,
              }}
            >
              <Typography
                variant="caption"
                sx={{
                  display: "block",
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: 0.5,
                  color: "text.secondary",
                  mb: 1,
                }}
              >
                On this page
              </Typography>
              <Stack spacing={0.6}>
                {page.headings.map((h) => (
                  <MuiLink
                    key={h.id}
                    href={`#${h.id}`}
                    underline="hover"
                    sx={{
                      fontSize: "0.78rem",
                      color: "text.secondary",
                      pl: h.level === 3 ? 1.5 : 0,
                      "&:hover": { color: "primary.main" },
                    }}
                  >
                    {h.text}
                  </MuiLink>
                ))}
              </Stack>
            </Box>
          ) : null}
        </Box>
      </Box>
    </Box>
  );
}
