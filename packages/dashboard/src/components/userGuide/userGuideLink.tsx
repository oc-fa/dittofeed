import { MenuBookOutlined } from "@mui/icons-material";
import { Button, SxProps, Theme, Tooltip } from "@mui/material";
import Link from "next/link";
import React from "react";

export interface UserGuideLinkProps {
  /** Slug under /user-guide (e.g. "journeys", "segments", "templates") */
  slug: string;
  label?: string;
  tooltip?: string;
  sx?: SxProps<Theme>;
}

export default function UserGuideLink({
  slug,
  label = "User Guide",
  tooltip = "Open documentation in the Workspace User Guide",
  sx,
}: UserGuideLinkProps) {
  const href = slug.startsWith("/") ? slug : `/user-guide/${slug}`;
  return (
    <Tooltip title={tooltip} arrow>
      <Button
        component={Link}
        href={href}
        size="small"
        variant="outlined"
        startIcon={<MenuBookOutlined sx={{ fontSize: 16 }} />}
        sx={{
          textTransform: "none",
          fontWeight: 500,
          fontSize: "0.78rem",
          borderColor: "grey.300",
          color: "text.secondary",
          bgcolor: "background.paper",
          px: 1.25,
          py: 0.35,
          minHeight: 28,
          "&:hover": {
            borderColor: "primary.main",
            color: "primary.main",
            bgcolor: "primary.lighter",
          },
          ...sx,
        }}
      >
        {label}
      </Button>
    </Tooltip>
  );
}
