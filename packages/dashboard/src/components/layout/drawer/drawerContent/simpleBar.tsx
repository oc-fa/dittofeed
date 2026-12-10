// material-ui
import { Box, SxProps, Theme } from "@mui/material";
import { alpha, useTheme } from "@mui/material/styles";
import React from "react";

// ==============================|| SIMPLE SCROLL BAR  ||============================== //

export default function SimpleBarScroll({
  children,
  sx,
}: {
  children?: React.ReactElement;
  sx?: SxProps<Theme>;
}) {
  const theme = useTheme();
  return (
    <Box
      sx={{
        flexGrow: 1,
        height: "100%",
        overflowY: "auto",
        overflowX: "hidden",
        display: "flex",
        flexDirection: "column",
        "&::-webkit-scrollbar": {
          width: 8,
        },
        "&::-webkit-scrollbar-thumb": {
          backgroundColor: alpha(theme.palette.grey[500], 0.35),
          borderRadius: 4,
        },
        "&::-webkit-scrollbar-track": {
          backgroundColor: "transparent",
        },
        ...sx,
      }}
    >
      {children}
    </Box>
  );
}
