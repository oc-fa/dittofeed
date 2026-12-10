import { ExpandLess, ExpandMore } from "@mui/icons-material";
import {
  Box,
  Chip,
  Collapse,
  Stack,
  Tab,
  Tabs,
  Typography,
} from "@mui/material";
import React, { useState } from "react";

import { ApiSchemaNode } from "../../lib/apiReferenceTypes";

function formatTypeLabel(schema: ApiSchemaNode): string {
  if (schema.const !== undefined) {
    return `literal(${JSON.stringify(schema.const)})`;
  }
  if (schema.enum && schema.enum.length > 0) {
    return `enum<${schema.type ?? "string"}>`;
  }
  if (schema.type === "array") {
    const itemType = schema.items ? formatTypeLabel(schema.items) : "any";
    return `${itemType}[]`;
  }
  if (schema.anyOf && schema.anyOf.length > 0) {
    return `anyOf (${schema.anyOf.length} variants)`;
  }
  if (schema.oneOf && schema.oneOf.length > 0) {
    return `oneOf (${schema.oneOf.length} variants)`;
  }
  if (schema.allOf && schema.allOf.length > 0) {
    return `allOf (${schema.allOf.length})`;
  }
  if (schema.format) {
    return `${schema.type ?? "string"}<${schema.format}>`;
  }
  if (schema.refName) {
    return schema.refName;
  }
  return schema.type ?? (schema.properties ? "object" : "any");
}

function getVariantLabel(variant: ApiSchemaNode, index: number): string {
  const props = variant.properties;
  if (props) {
    const typeProp = props.type;
    if (typeProp?.const !== undefined) {
      return String(typeProp.const);
    }
    if (variant.required && variant.required.length > 0) {
      return `Option ${index + 1} (${variant.required.slice(0, 2).join(", ")})`;
    }
  }
  if (variant.const !== undefined) {
    return String(variant.const);
  }
  return `Option ${index + 1} (${formatTypeLabel(variant)})`;
}

function hasNestedChildren(schema: ApiSchemaNode): boolean {
  if (schema.properties && Object.keys(schema.properties).length > 0) {
    return true;
  }
  if (schema.items && hasNestedChildren(schema.items)) {
    return true;
  }
  if (schema.anyOf && schema.anyOf.length > 0) {
    return true;
  }
  if (schema.oneOf && schema.oneOf.length > 0) {
    return true;
  }
  if (schema.allOf && schema.allOf.length > 0) {
    return true;
  }
  return false;
}

interface PropertyRowProps {
  name: string;
  schema: ApiSchemaNode;
  required: boolean;
  depth: number;
}

function PropertyRow({ name, schema, required, depth }: PropertyRowProps) {
  const expandable = hasNestedChildren(schema) && depth < 5;
  const [open, setOpen] = useState(depth < 1);

  return (
    <Box
      sx={{
        py: 1.25,
        borderBottom: "1px solid",
        borderColor: "grey.200",
        "&:last-of-type": { borderBottom: "none" },
      }}
    >
      <Stack
        direction="row"
        alignItems="center"
        spacing={1}
        flexWrap="wrap"
        useFlexGap
      >
        <Typography
          component="code"
          sx={{
            fontFamily: "monospace",
            fontSize: "0.85rem",
            fontWeight: 600,
            color: "text.primary",
          }}
        >
          {name}
        </Typography>
        <Chip
          label={formatTypeLabel(schema)}
          size="small"
          sx={{
            height: 20,
            fontSize: "0.72rem",
            fontFamily: "monospace",
            bgcolor: "grey.100",
            color: "text.secondary",
          }}
        />
        {required ? (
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
        {expandable ? (
          <Box
            component="button"
            type="button"
            onClick={() => setOpen((prev) => !prev)}
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: 0.25,
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "primary.main",
              fontSize: "0.75rem",
              fontWeight: 500,
              p: 0,
              ml: "auto",
            }}
          >
            {open ? "Hide fields" : "Show fields"}
            {open ? (
              <ExpandLess sx={{ fontSize: 16 }} />
            ) : (
              <ExpandMore sx={{ fontSize: 16 }} />
            )}
          </Box>
        ) : null}
      </Stack>

      {schema.description ? (
        <Typography
          variant="body2"
          sx={{ color: "text.secondary", mt: 0.5, fontSize: "0.82rem" }}
        >
          {schema.description}
        </Typography>
      ) : null}

      {schema.enum && schema.enum.length > 0 ? (
        <Stack
          direction="row"
          spacing={0.5}
          flexWrap="wrap"
          useFlexGap
          sx={{ mt: 0.75 }}
        >
          <Typography
            variant="caption"
            sx={{ color: "text.secondary", mr: 0.5, alignSelf: "center" }}
          >
            Allowed values:
          </Typography>
          {schema.enum.slice(0, 12).map((val) => (
            <Chip
              key={String(val)}
              label={JSON.stringify(val)}
              size="small"
              sx={{
                height: 20,
                fontSize: "0.7rem",
                fontFamily: "monospace",
                bgcolor: "#eff6ff",
                color: "#1e40af",
              }}
            />
          ))}
        </Stack>
      ) : null}

      {schema.examples && schema.examples.length > 0 ? (
        <Typography
          variant="caption"
          sx={{
            display: "block",
            mt: 0.5,
            color: "text.secondary",
            fontFamily: "monospace",
            fontSize: "0.74rem",
            wordBreak: "break-word",
          }}
        >
          Example: {JSON.stringify(schema.examples[0])}
        </Typography>
      ) : null}

      {expandable ? (
        <Collapse in={open} unmountOnExit>
          <Box
            sx={{
              mt: 1,
              ml: 1.5,
              pl: 1.5,
              borderLeft: "2px solid",
              borderColor: "grey.200",
            }}
          >
            <SchemaTree schema={schema} depth={depth + 1} />
          </Box>
        </Collapse>
      ) : null}
    </Box>
  );
}

export default function SchemaTree({
  schema,
  depth = 0,
}: {
  schema: ApiSchemaNode | null;
  depth?: number;
}) {
  const [variantTab, setVariantTab] = useState(0);

  if (!schema) {
    return (
      <Typography variant="body2" color="text.secondary">
        No schema defined.
      </Typography>
    );
  }

  const variants = schema.anyOf ?? schema.oneOf;
  if (variants && variants.length > 0) {
    const safeIdx = variantTab < variants.length ? variantTab : 0;
    const activeVariant = variants[safeIdx] ?? null;
    return (
      <Box>
        {schema.description ? (
          <Typography
            variant="body2"
            sx={{ color: "text.secondary", mb: 1, fontSize: "0.84rem" }}
          >
            {schema.description}
          </Typography>
        ) : null}
        <Tabs
          value={safeIdx}
          onChange={(_e, next: number) => setVariantTab(next)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{
            minHeight: 32,
            mb: 1,
            borderBottom: "1px solid",
            borderColor: "grey.200",
            "& .MuiTab-root": {
              minHeight: 32,
              py: 0.5,
              px: 1.25,
              fontSize: "0.75rem",
              textTransform: "none",
            },
          }}
        >
          {variants.map((v, idx) => (
            <Tab
              key={`${getVariantLabel(v, idx)}-${idx}`}
              label={getVariantLabel(v, idx)}
            />
          ))}
        </Tabs>
        <SchemaTree schema={activeVariant} depth={depth} />
      </Box>
    );
  }

  if (schema.allOf && schema.allOf.length > 0) {
    return (
      <Stack spacing={1}>
        {schema.allOf.map((part, idx) => (
          <SchemaTree key={idx} schema={part} depth={depth} />
        ))}
      </Stack>
    );
  }

  if (schema.type === "array" && schema.items) {
    return (
      <Box>
        <Typography
          variant="caption"
          sx={{
            display: "block",
            mb: 0.75,
            color: "text.secondary",
            fontFamily: "monospace",
          }}
        >
          Array items ({formatTypeLabel(schema.items)}):
        </Typography>
        <SchemaTree schema={schema.items} depth={depth} />
      </Box>
    );
  }

  if (schema.properties && Object.keys(schema.properties).length > 0) {
    const requiredSet = new Set(schema.required ?? []);
    return (
      <Box>
        {Object.entries(schema.properties).map(([propName, propSchema]) => (
          <PropertyRow
            key={propName}
            name={propName}
            schema={propSchema}
            required={requiredSet.has(propName)}
            depth={depth}
          />
        ))}
      </Box>
    );
  }

  return (
    <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
      <Chip
        label={formatTypeLabel(schema)}
        size="small"
        sx={{ fontFamily: "monospace", fontSize: "0.75rem" }}
      />
      {schema.description ? (
        <Typography variant="body2" color="text.secondary">
          {schema.description}
        </Typography>
      ) : null}
    </Stack>
  );
}
