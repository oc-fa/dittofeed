import {
  CheckOutlined,
  ContentCopyOutlined,
  PlayArrowOutlined,
  SearchOutlined,
} from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Chip,
  Divider,
  IconButton,
  InputAdornment,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import { CompletionStatus } from "isomorphic-lib/src/types";
import Link from "next/link";
import React, { useEffect, useMemo, useState } from "react";

import { useAppStorePick } from "../../lib/appStore";
import {
  ApiAuthType,
  ApiReferenceEndpoint,
  ApiReferenceNavItem,
} from "../../lib/apiReferenceTypes";
import SchemaTree from "./schemaTree";

const METHOD_COLORS: Record<string, { bg: string; fg: string }> = {
  GET: { bg: "#dcfce7", fg: "#166534" },
  POST: { bg: "#dbeafe", fg: "#1e40af" },
  PUT: { bg: "#fef3c7", fg: "#92400e" },
  PATCH: { bg: "#f3e8ff", fg: "#6b21a8" },
  DELETE: { bg: "#fee2e2", fg: "#991b1b" },
};

function getMethodColor(method: string): { bg: string; fg: string } {
  return (
    METHOD_COLORS[method.toUpperCase()] ?? { bg: "#f1f5f9", fg: "#334155" }
  );
}

function getAuthInfo(authType: ApiAuthType): {
  label: string;
  headerName: string;
  placeholder: string;
} {
  switch (authType) {
    case "writeKey":
      return {
        label: "Public Write Key (Basic)",
        headerName: "Authorization",
        placeholder: "Basic <base64-write-key>",
      };
    case "adminBearer":
      return {
        label: "Admin API Key (Bearer)",
        headerName: "Authorization",
        placeholder: "Bearer <admin-api-key>",
      };
    case "segmentSignature":
      return {
        label: "Segment HMAC Signature",
        headerName: "x-signature",
        placeholder: "<hmac-sha1-hex>",
      };
    case "none":
      return {
        label: "Public / Hash-Verified",
        headerName: "Authorization",
        placeholder: "",
      };
  }
}

function buildCodeSnippet(
  lang: "curl" | "fetch" | "python",
  endpoint: ApiReferenceEndpoint,
  baseUrl: string,
  authHeaderValue: string,
  bodyText: string,
  queryString: string,
): string {
  const cleanBase = baseUrl.replace(/\/$/, "");
  const fullUrl = `${cleanBase}${endpoint.path}${queryString ? `?${queryString}` : ""}`;
  const authInfo = getAuthInfo(endpoint.authType);
  const authVal = authHeaderValue.trim() || authInfo.placeholder;
  const hasBody =
    endpoint.method !== "GET" &&
    endpoint.method !== "HEAD" &&
    bodyText.trim().length > 0;

  if (lang === "curl") {
    const lines = [`curl --request ${endpoint.method} \\`, `  --url '${fullUrl}'`];
    if (authVal) {
      lines[lines.length - 1] += " \\";
      lines.push(`  --header '${authInfo.headerName}: ${authVal}'`);
    }
    if (hasBody) {
      lines[lines.length - 1] += " \\";
      lines.push("  --header 'Content-Type: application/json' \\");
      lines.push(`  --data '${bodyText.replace(/'/g, "'\\''")}'`);
    }
    return lines.join("\n");
  }

  if (lang === "fetch") {
    const headers: Record<string, string> = {};
    if (authVal) headers[authInfo.headerName] = authVal;
    if (hasBody) headers["Content-Type"] = "application/json";

    const optsLines = [
      `  method: "${endpoint.method}",`,
      `  headers: ${JSON.stringify(headers, null, 4).replace(/\n/g, "\n  ")},`,
    ];
    if (hasBody) {
      optsLines.push(`  body: JSON.stringify(${bodyText.replace(/\n/g, "\n  ")}),`);
    }
    return `const response = await fetch("${fullUrl}", {\n${optsLines.join("\n")}\n});\nconst data = await response.text();\nconsole.log(response.status, data);`;
  }

  // python
  const headers: Record<string, string> = {};
  if (authVal) headers[authInfo.headerName] = authVal;
  if (hasBody) headers["Content-Type"] = "application/json";

  const pyLines = [
    "import requests",
    "",
    `url = "${fullUrl}"`,
    `headers = ${JSON.stringify(headers, null, 2)}`,
  ];
  if (hasBody) {
    pyLines.push(`payload = ${bodyText}`);
    pyLines.push(
      `response = requests.request("${endpoint.method}", url, json=payload, headers=headers)`,
    );
  } else {
    pyLines.push(
      `response = requests.request("${endpoint.method}", url, headers=headers)`,
    );
  }
  pyLines.push("print(response.status_code, response.text)");
  return pyLines.join("\n");
}

interface ApiReferenceViewProps {
  endpoint: ApiReferenceEndpoint;
  navItems: ApiReferenceNavItem[];
}

export default function ApiReferenceView({
  endpoint,
  navItems,
}: ApiReferenceViewProps) {
  const { apiBase, workspace } = useAppStorePick(["apiBase", "workspace"]);
  const [search, setSearch] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [codeTab, setCodeTab] = useState<"curl" | "fetch" | "python">("curl");
  const [responseTab, setResponseTab] = useState(0);

  // Interactive Try-It state
  const [authHeader, setAuthHeader] = useState("");
  const [bodyInput, setBodyInput] = useState(endpoint.exampleBody ?? "");
  const [queryValues, setQueryValues] = useState<Record<string, string>>({});
  const [tryLoading, setTryLoading] = useState(false);
  const [tryResult, setTryResult] = useState<{
    status: number;
    statusText: string;
    body: string;
    durationMs: number;
  } | null>(null);
  const [tryError, setTryError] = useState<string | null>(null);

  const workspaceId =
    workspace.type === CompletionStatus.Successful ? workspace.value.id : "";

  // Reset per-endpoint interactive state when switching pages
  useEffect(() => {
    setBodyInput(endpoint.exampleBody ?? "");
    setResponseTab(0);
    setTryResult(null);
    setTryError(null);

    const nextQuery: Record<string, string> = {};
    for (const param of endpoint.parameters) {
      if (param.in === "query") {
        if (param.name === "workspaceId" && workspaceId) {
          nextQuery[param.name] = workspaceId;
        } else {
          nextQuery[param.name] = "";
        }
      }
    }
    setQueryValues(nextQuery);
  }, [endpoint.slug, endpoint.exampleBody, endpoint.parameters, workspaceId]);

  const resolvedBaseUrl = useMemo(() => {
    if (apiBase) return apiBase;
    if (typeof window !== "undefined") return window.location.origin;
    return "http://localhost:3000";
  }, [apiBase]);

  const queryParams = useMemo(
    () => endpoint.parameters.filter((p) => p.in === "query"),
    [endpoint.parameters],
  );
  const headerParams = useMemo(
    () => endpoint.parameters.filter((p) => p.in === "header"),
    [endpoint.parameters],
  );
  const pathParams = useMemo(
    () => endpoint.parameters.filter((p) => p.in === "path"),
    [endpoint.parameters],
  );

  const queryString = useMemo(() => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(queryValues)) {
      if (v.trim()) sp.set(k, v.trim());
    }
    return sp.toString();
  }, [queryValues]);

  const snippet = useMemo(
    () =>
      buildCodeSnippet(
        codeTab,
        endpoint,
        resolvedBaseUrl,
        authHeader,
        bodyInput,
        queryString,
      ),
    [codeTab, endpoint, resolvedBaseUrl, authHeader, bodyInput, queryString],
  );

  const groupedNav = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? navItems.filter(
          (item) =>
            item.path.toLowerCase().includes(q) ||
            item.method.toLowerCase().includes(q) ||
            item.title.toLowerCase().includes(q) ||
            item.category.toLowerCase().includes(q),
        )
      : navItems;

    const groups = new Map<string, ApiReferenceNavItem[]>();
    for (const item of filtered) {
      const list = groups.get(item.category) ?? [];
      list.push(item);
      groups.set(item.category, list);
    }
    return Array.from(groups.entries());
  }, [navItems, search]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((cur) => (cur === key ? null : cur));
      }, 1500);
    } catch {
      // Clipboard API unavailable
    }
  };

  const handleTryIt = async () => {
    setTryLoading(true);
    setTryError(null);
    setTryResult(null);
    const start = performance.now();
    try {
      const cleanBase = resolvedBaseUrl.replace(/\/$/, "");
      const url = `${cleanBase}${endpoint.path}${queryString ? `?${queryString}` : ""}`;
      const authInfo = getAuthInfo(endpoint.authType);
      const headers: Record<string, string> = {};
      if (authHeader.trim()) {
        headers[authInfo.headerName] = authHeader.trim();
      }
      const init: RequestInit = {
        method: endpoint.method,
        headers,
      };
      if (
        endpoint.method !== "GET" &&
        endpoint.method !== "HEAD" &&
        bodyInput.trim()
      ) {
        headers["Content-Type"] = "application/json";
        init.body = bodyInput;
      }

      const res = await fetch(url, init);
      const rawText = await res.text();
      let formatted = rawText;
      if (rawText) {
        try {
          formatted = JSON.stringify(JSON.parse(rawText), null, 2);
        } catch {
          formatted = rawText;
        }
      }
      setTryResult({
        status: res.status,
        statusText: res.statusText,
        body: formatted || "(empty response body)",
        durationMs: Math.round(performance.now() - start),
      });
    } catch (e) {
      setTryError(e instanceof Error ? e.message : String(e));
    } finally {
      setTryLoading(false);
    }
  };

  const methodStyle = getMethodColor(endpoint.method);
  const authInfo = getAuthInfo(endpoint.authType);
  const activeResponse =
    endpoint.responses[
      responseTab < endpoint.responses.length ? responseTab : 0
    ] ?? null;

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
      {/* Left API Endpoint Sidebar */}
      <Box
        sx={{
          width: 280,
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
            API Reference ({navItems.length})
          </Typography>
          <TextField
            size="small"
            fullWidth
            placeholder="Filter endpoints..."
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
          {groupedNav.map(([category, items]) => (
            <Box key={category} sx={{ mb: 1.5 }}>
              <Typography
                variant="caption"
                sx={{
                  display: "block",
                  px: 1,
                  py: 0.5,
                  fontWeight: 700,
                  textTransform: "uppercase",
                  letterSpacing: 0.5,
                  color: "text.secondary",
                  fontSize: "0.68rem",
                }}
              >
                {category}
              </Typography>
              <Stack spacing={0.25}>
                {items.map((item) => {
                  const active = item.slug === endpoint.slug;
                  const mc = getMethodColor(item.method);
                  return (
                    <Box
                      key={item.slug}
                      component={Link}
                      href={`/api-reference/${item.slug}`}
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        gap: 1,
                        px: 1,
                        py: 0.65,
                        borderRadius: 1,
                        textDecoration: "none",
                        bgcolor: active ? "primary.lighter" : "transparent",
                        color: active ? "primary.main" : "text.primary",
                        "&:hover": {
                          bgcolor: active ? "primary.lighter" : "grey.100",
                        },
                      }}
                    >
                      <Box
                        component="span"
                        sx={{
                          fontSize: "0.64rem",
                          fontWeight: 700,
                          fontFamily: "monospace",
                          px: 0.6,
                          py: 0.15,
                          borderRadius: 0.75,
                          bgcolor: mc.bg,
                          color: mc.fg,
                          minWidth: 42,
                          textAlign: "center",
                          flexShrink: 0,
                        }}
                      >
                        {item.method}
                      </Box>
                      <Typography
                        variant="body2"
                        sx={{
                          fontSize: "0.76rem",
                          fontFamily: "monospace",
                          fontWeight: active ? 600 : 400,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                        title={item.path}
                      >
                        {item.path}
                      </Typography>
                    </Box>
                  );
                })}
              </Stack>
            </Box>
          ))}
        </Box>
      </Box>

      {/* Main Scrollable Content (Center Docs + Right Code/Try-It) */}
      <Box sx={{ flex: 1, overflowY: "auto", p: 3 }}>
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", lg: "minmax(0, 1.35fr) minmax(340px, 1fr)" },
            gap: 3,
            maxWidth: 1320,
            mx: "auto",
            alignItems: "start",
          }}
        >
          {/* Center Documentation Column */}
          <Stack spacing={2.5} sx={{ minWidth: 0 }}>
            <Box>
              <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
                <Chip
                  label={endpoint.category}
                  size="small"
                  sx={{ fontSize: "0.72rem", fontWeight: 600 }}
                />
                <Chip
                  label={authInfo.label}
                  size="small"
                  variant="outlined"
                  sx={{ fontSize: "0.72rem" }}
                />
              </Stack>

              <Typography variant="h3" sx={{ fontWeight: 700, mb: 1.25 }}>
                {endpoint.title}
              </Typography>

              {/* Method + Path Copy Bar */}
              <Paper
                variant="outlined"
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1.25,
                  px: 1.5,
                  py: 1,
                  bgcolor: "grey.50",
                  borderRadius: 1.5,
                }}
              >
                <Chip
                  label={endpoint.method}
                  size="small"
                  sx={{
                    bgcolor: methodStyle.bg,
                    color: methodStyle.fg,
                    fontWeight: 700,
                    fontFamily: "monospace",
                    fontSize: "0.75rem",
                  }}
                />
                <Typography
                  component="code"
                  sx={{
                    fontFamily: "monospace",
                    fontSize: "0.86rem",
                    fontWeight: 600,
                    flex: 1,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {endpoint.path}
                </Typography>
                <Tooltip title={copiedKey === "path" ? "Copied!" : "Copy URL"}>
                  <IconButton
                    size="small"
                    onClick={() =>
                      handleCopy(
                        "path",
                        `${resolvedBaseUrl.replace(/\/$/, "")}${endpoint.path}`,
                      )
                    }
                  >
                    {copiedKey === "path" ? (
                      <CheckOutlined sx={{ fontSize: 16, color: "success.main" }} />
                    ) : (
                      <ContentCopyOutlined sx={{ fontSize: 16 }} />
                    )}
                  </IconButton>
                </Tooltip>
              </Paper>

              {endpoint.description ? (
                <Typography
                  variant="body1"
                  sx={{ mt: 1.5, color: "text.secondary", lineHeight: 1.6 }}
                >
                  {endpoint.description}
                </Typography>
              ) : null}

              {endpoint.prose ? (
                <Typography
                  variant="body2"
                  sx={{
                    mt: 1,
                    color: "text.primary",
                    whiteSpace: "pre-line",
                    lineHeight: 1.6,
                  }}
                >
                  {endpoint.prose}
                </Typography>
              ) : null}
            </Box>

            {/* MDX Explicit Code Blocks */}
            {endpoint.codeBlocks.length > 0 ? (
              <Stack spacing={1.5}>
                {endpoint.codeBlocks.map((block, idx) => (
                  <Paper
                    key={`${block.label}-${idx}`}
                    variant="outlined"
                    sx={{ overflow: "hidden", borderRadius: 1.5 }}
                  >
                    <Box
                      sx={{
                        px: 1.5,
                        py: 0.75,
                        bgcolor: "grey.100",
                        borderBottom: "1px solid",
                        borderColor: "grey.200",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <Typography
                        variant="caption"
                        sx={{ fontWeight: 600, color: "text.secondary" }}
                      >
                        {block.label}
                      </Typography>
                      <IconButton
                        size="small"
                        onClick={() => handleCopy(`mdx-${idx}`, block.code)}
                      >
                        {copiedKey === `mdx-${idx}` ? (
                          <CheckOutlined sx={{ fontSize: 15, color: "success.main" }} />
                        ) : (
                          <ContentCopyOutlined sx={{ fontSize: 15 }} />
                        )}
                      </IconButton>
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
                      }}
                    >
                      {block.code}
                    </Box>
                  </Paper>
                ))}
              </Stack>
            ) : null}

            {/* Parameters Sections */}
            {[
              { title: "Path Parameters", list: pathParams },
              { title: "Query Parameters", list: queryParams },
              { title: "Headers", list: headerParams },
            ].map((section) =>
              section.list.length > 0 ? (
                <Paper
                  key={section.title}
                  variant="outlined"
                  sx={{ p: 2, borderRadius: 1.5 }}
                >
                  <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                    {section.title}
                  </Typography>
                  <Divider sx={{ mb: 1 }} />
                  {section.list.map((param) => (
                    <Box
                      key={`${param.in}-${param.name}`}
                      sx={{
                        py: 1,
                        borderBottom: "1px solid",
                        borderColor: "grey.200",
                        "&:last-of-type": { borderBottom: "none" },
                      }}
                    >
                      <Stack direction="row" spacing={1} alignItems="center">
                        <Typography
                          component="code"
                          sx={{
                            fontFamily: "monospace",
                            fontSize: "0.84rem",
                            fontWeight: 600,
                          }}
                        >
                          {param.name}
                        </Typography>
                        {param.schema?.type ? (
                          <Chip
                            label={param.schema.type}
                            size="small"
                            sx={{
                              height: 20,
                              fontSize: "0.72rem",
                              fontFamily: "monospace",
                            }}
                          />
                        ) : null}
                        {param.required ? (
                          <Chip
                            label="required"
                            size="small"
                            sx={{
                              height: 20,
                              fontSize: "0.7rem",
                              fontWeight: 600,
                              bgcolor: "#fee2e2",
                              color: "#991b1b",
                            }}
                          />
                        ) : null}
                      </Stack>
                      {param.description ? (
                        <Typography
                          variant="body2"
                          sx={{ color: "text.secondary", mt: 0.5, fontSize: "0.82rem" }}
                        >
                          {param.description}
                        </Typography>
                      ) : null}
                    </Box>
                  ))}
                </Paper>
              ) : null,
            )}

            {/* Request Body Schema */}
            {endpoint.requestBody ? (
              <Paper variant="outlined" sx={{ p: 2, borderRadius: 1.5 }}>
                <Stack
                  direction="row"
                  justifyContent="space-between"
                  alignItems="center"
                  sx={{ mb: 1 }}
                >
                  <Typography variant="h5" sx={{ fontWeight: 700 }}>
                    Request Body
                  </Typography>
                  <Chip
                    label={endpoint.requestBody.contentType}
                    size="small"
                    sx={{ fontFamily: "monospace", fontSize: "0.72rem" }}
                  />
                </Stack>
                <Divider sx={{ mb: 1 }} />
                <SchemaTree schema={endpoint.requestBody.schema} />
              </Paper>
            ) : null}

            {/* Responses Schema */}
            {endpoint.responses.length > 0 ? (
              <Paper variant="outlined" sx={{ p: 2, borderRadius: 1.5 }}>
                <Typography variant="h5" sx={{ fontWeight: 700, mb: 1 }}>
                  Responses
                </Typography>
                <Tabs
                  value={responseTab < endpoint.responses.length ? responseTab : 0}
                  onChange={(_e, next: number) => setResponseTab(next)}
                  sx={{
                    minHeight: 34,
                    mb: 1.5,
                    borderBottom: "1px solid",
                    borderColor: "grey.200",
                    "& .MuiTab-root": {
                      minHeight: 34,
                      py: 0.5,
                      fontFamily: "monospace",
                      fontSize: "0.8rem",
                      fontWeight: 700,
                    },
                  }}
                >
                  {endpoint.responses.map((r) => (
                    <Tab key={r.statusCode} label={r.statusCode} />
                  ))}
                </Tabs>
                {activeResponse ? (
                  <Box>
                    {activeResponse.description ? (
                      <Typography
                        variant="body2"
                        color="text.secondary"
                        sx={{ mb: 1.25 }}
                      >
                        {activeResponse.description}
                      </Typography>
                    ) : null}
                    {activeResponse.schema ? (
                      <SchemaTree schema={activeResponse.schema} />
                    ) : (
                      <Typography variant="body2" color="text.secondary">
                        Empty response body.
                      </Typography>
                    )}
                  </Box>
                ) : null}
              </Paper>
            ) : null}
          </Stack>

          {/* Right Sticky Code Examples & Try-It Playground */}
          <Stack
            spacing={2}
            sx={{ position: { lg: "sticky" }, top: 0, minWidth: 0 }}
          >
            {/* Code Snippets Card */}
            <Paper
              variant="outlined"
              sx={{ overflow: "hidden", borderRadius: 1.5 }}
            >
              <Box
                sx={{
                  px: 1.5,
                  bgcolor: "#1e293b",
                  color: "#f8fafc",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Tabs
                  value={codeTab}
                  onChange={(_e, v: "curl" | "fetch" | "python") =>
                    setCodeTab(v)
                  }
                  sx={{
                    minHeight: 38,
                    "& .MuiTab-root": {
                      minHeight: 38,
                      minWidth: 64,
                      py: 0.5,
                      color: "#94a3b8",
                      fontSize: "0.78rem",
                      textTransform: "none",
                      "&.Mui-selected": { color: "#ffffff" },
                    },
                  }}
                >
                  <Tab value="curl" label="cURL" />
                  <Tab value="fetch" label="JavaScript" />
                  <Tab value="python" label="Python" />
                </Tabs>
                <Tooltip
                  title={copiedKey === "snippet" ? "Copied!" : "Copy snippet"}
                >
                  <IconButton
                    size="small"
                    sx={{ color: "#cbd5e1" }}
                    onClick={() => handleCopy("snippet", snippet)}
                  >
                    {copiedKey === "snippet" ? (
                      <CheckOutlined sx={{ fontSize: 16, color: "#4ade80" }} />
                    ) : (
                      <ContentCopyOutlined sx={{ fontSize: 16 }} />
                    )}
                  </IconButton>
                </Tooltip>
              </Box>
              <Box
                component="pre"
                sx={{
                  m: 0,
                  p: 1.75,
                  bgcolor: "#0f172a",
                  color: "#e2e8f0",
                  fontSize: "0.76rem",
                  fontFamily: "monospace",
                  overflowX: "auto",
                  maxHeight: 340,
                }}
              >
                {snippet}
              </Box>
            </Paper>

            {/* Interactive Try-It Card */}
            <Paper variant="outlined" sx={{ p: 2, borderRadius: 1.5 }}>
              <Stack
                direction="row"
                justifyContent="space-between"
                alignItems="center"
                sx={{ mb: 1.5 }}
              >
                <Typography variant="h5" sx={{ fontWeight: 700 }}>
                  Try It
                </Typography>
                <Button
                  variant="contained"
                  size="small"
                  startIcon={<PlayArrowOutlined />}
                  disabled={tryLoading}
                  onClick={handleTryIt}
                >
                  {tryLoading ? "Sending..." : "Send Request"}
                </Button>
              </Stack>

              <Stack spacing={1.5}>
                {endpoint.authType !== "none" ? (
                  <TextField
                    size="small"
                    fullWidth
                    label={authInfo.headerName}
                    placeholder={authInfo.placeholder}
                    value={authHeader}
                    onChange={(e) => setAuthHeader(e.target.value)}
                    InputProps={{
                      sx: { fontFamily: "monospace", fontSize: "0.8rem" },
                    }}
                  />
                ) : null}

                {queryParams.map((p) => (
                  <TextField
                    key={p.name}
                    size="small"
                    fullWidth
                    label={`Query: ${p.name}${p.required ? " *" : ""}`}
                    value={queryValues[p.name] ?? ""}
                    onChange={(e) =>
                      setQueryValues((prev) => ({
                        ...prev,
                        [p.name]: e.target.value,
                      }))
                    }
                    InputProps={{
                      sx: { fontFamily: "monospace", fontSize: "0.8rem" },
                    }}
                  />
                ))}

                {endpoint.requestBody ? (
                  <TextField
                    multiline
                    minRows={5}
                    maxRows={14}
                    fullWidth
                    label="JSON Request Body"
                    value={bodyInput}
                    onChange={(e) => setBodyInput(e.target.value)}
                    InputProps={{
                      sx: { fontFamily: "monospace", fontSize: "0.78rem" },
                    }}
                  />
                ) : null}

                {tryError ? (
                  <Alert severity="error" sx={{ fontSize: "0.8rem" }}>
                    {tryError}
                  </Alert>
                ) : null}

                {tryResult ? (
                  <Box>
                    <Stack
                      direction="row"
                      spacing={1}
                      alignItems="center"
                      sx={{ mb: 0.75 }}
                    >
                      <Chip
                        label={`${tryResult.status} ${tryResult.statusText}`}
                        size="small"
                        sx={{
                          fontFamily: "monospace",
                          fontWeight: 700,
                          bgcolor:
                            tryResult.status >= 200 && tryResult.status < 300
                              ? "#dcfce7"
                              : "#fee2e2",
                          color:
                            tryResult.status >= 200 && tryResult.status < 300
                              ? "#166534"
                              : "#991b1b",
                        }}
                      />
                      <Typography variant="caption" color="text.secondary">
                        {tryResult.durationMs} ms
                      </Typography>
                    </Stack>
                    <Box
                      component="pre"
                      sx={{
                        m: 0,
                        p: 1.5,
                        borderRadius: 1,
                        bgcolor: "#0f172a",
                        color: "#e2e8f0",
                        fontSize: "0.75rem",
                        fontFamily: "monospace",
                        overflowX: "auto",
                        maxHeight: 260,
                      }}
                    >
                      {tryResult.body}
                    </Box>
                  </Box>
                ) : null}
              </Stack>
            </Paper>
          </Stack>
        </Box>
      </Box>
    </Box>
  );
}
