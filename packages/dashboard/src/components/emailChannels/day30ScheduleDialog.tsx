import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import {
  compressDailyCapsToSchedule,
  expandDay1To30Schedule,
} from "isomorphic-lib/src/emailWarmupTypes";
import React, { useEffect, useState } from "react";

interface Day30ScheduleDialogProps {
  open: boolean;
  domainsLabel: string;
  schedule: string;
  dailyCaps?: Record<string, number>;
  onClose: () => void;
  onSave: (result: {
    schedule: string;
    dailyCaps: Record<string, number>;
  }) => void;
}

export default function Day30ScheduleDialog({
  open,
  domainsLabel,
  schedule,
  dailyCaps,
  onClose,
  onSave,
}: Day30ScheduleDialogProps) {
  const [caps, setCaps] = useState<number[]>(() =>
    expandDay1To30Schedule(schedule, dailyCaps),
  );
  const [rampStart, setRampStart] = useState<string>("500");
  const [rampEnd, setRampEnd] = useState<string>("100000");

  useEffect(() => {
    if (open) {
      setCaps(expandDay1To30Schedule(schedule, dailyCaps));
    }
  }, [open, schedule, dailyCaps]);

  const handleDayChange = (dayIndex: number, raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const val = Number.isNaN(parsed) ? 0 : Math.max(0, parsed);
    setCaps((prev) => {
      const next = [...prev];
      next[dayIndex] = val;
      return next;
    });
  };

  const applyLinearRamp = () => {
    const start = Math.max(0, Number.parseInt(rampStart, 10) || 0);
    const end = Math.max(start, Number.parseInt(rampEnd, 10) || start);
    const next: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const ratio = i / 29;
      next.push(Math.round(start + (end - start) * ratio));
    }
    setCaps(next);
  };

  const applyExponentialRamp = () => {
    const start = Math.max(1, Number.parseInt(rampStart, 10) || 100);
    const end = Math.max(start, Number.parseInt(rampEnd, 10) || 100000);
    const ratio = (end / start) ** (1 / 29);
    const next: number[] = [];
    for (let i = 0; i < 30; i += 1) {
      const val = Math.round(start * ratio ** i);
      next.push(Math.min(end, val));
    }
    setCaps(next);
  };

  const handleSave = () => {
    const normalizedCaps: Record<string, number> = {};
    for (let i = 0; i < 30; i += 1) {
      normalizedCaps[String(i + 1)] = Math.max(0, Math.floor(caps[i] ?? 0));
    }
    onSave({
      schedule: compressDailyCapsToSchedule(caps),
      dailyCaps: normalizedCaps,
    });
  };

  const total30DayVolume = caps.reduce((acc, v) => acc + v, 0);

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle>
        <Stack
          direction="row"
          justifyContent="space-between"
          alignItems="center"
          flexWrap="wrap"
          gap={1}
        >
          <Box>
            <Typography variant="h6" fontWeight={600}>
              Visual Day 1–30 Daily Warmup Schedule
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {domainsLabel || "Domain / ISP Rule"} · 30-day cumulative target:{" "}
              <strong>{total30DayVolume.toLocaleString()}</strong> emails
            </Typography>
          </Box>
        </Stack>
      </DialogTitle>
      <DialogContent dividers>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          spacing={1.5}
          alignItems={{ xs: "stretch", sm: "center" }}
          sx={{
            mb: 2.5,
            p: 1.5,
            bgcolor: "#f8fafc",
            borderRadius: 1,
            border: "1px solid #e2e8f0",
          }}
        >
          <Typography variant="body2" fontWeight={600} sx={{ minWidth: 110 }}>
            Auto-fill ramp:
          </Typography>
          <TextField
            size="small"
            label="Day 1 Cap"
            type="number"
            value={rampStart}
            onChange={(e) => setRampStart(e.target.value)}
            sx={{ width: 130 }}
          />
          <TextField
            size="small"
            label="Day 30 Cap"
            type="number"
            value={rampEnd}
            onChange={(e) => setRampEnd(e.target.value)}
            sx={{ width: 140 }}
          />
          <Button size="small" variant="outlined" onClick={applyExponentialRamp}>
            Exponential Curve
          </Button>
          <Button size="small" variant="outlined" onClick={applyLinearRamp}>
            Linear Ramp
          </Button>
        </Stack>

        <Grid container spacing={1.5}>
          {caps.map((cap, idx) => (
            <Grid item xs={6} sm={4} md={2.4} key={idx}>
              <TextField
                fullWidth
                size="small"
                type="number"
                label={`Day ${idx + 1}`}
                value={cap}
                inputProps={{ min: 0 }}
                onChange={(e) => handleDayChange(idx, e.target.value)}
              />
            </Grid>
          ))}
        </Grid>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="contained" onClick={handleSave}>
          Apply 30-Day Schedule
        </Button>
      </DialogActions>
    </Dialog>
  );
}
