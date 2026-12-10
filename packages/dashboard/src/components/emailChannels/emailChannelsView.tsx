import {
  AddOutlined,
  AutoAwesomeOutlined,
  CalendarMonthOutlined,
  CheckCircleOutline,
  DeleteOutline,
  EditOutlined,
  HelpOutline,
  RefreshOutlined,
  RestartAltOutlined,
  SaveOutlined,
  StarBorderOutlined,
  StarOutlined,
} from "@mui/icons-material";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  Grid,
  IconButton,
  Paper,
  Stack,
  Switch,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";
import axios from "axios";
import {
  EmailChannelSummary,
  EmailWarmupConfigResource,
  EmailWarmupDomainRule,
  EmailWarmupStatusResponse,
  formatUtcDate,
  ISP_100K_PRESETS,
  normalizeDomainList,
} from "isomorphic-lib/src/emailWarmupTypes";
import {
  CompletionStatus,
  EmailProviderType,
  WorkspaceWideEmailProviders,
} from "isomorphic-lib/src/types";
import { enqueueSnackbar } from "notistack";
import React, { useCallback, useEffect, useMemo, useState } from "react";

import { useAppStorePick } from "../../lib/appStore";
import { noticeAnchorOrigin } from "../../lib/notices";
import UserGuideLink from "../userGuide/userGuideLink";
import ChannelFormDialog, { ChannelFormPayload } from "./channelFormDialog";
import Day30ScheduleDialog from "./day30ScheduleDialog";

const PROVIDER_LABELS: Record<WorkspaceWideEmailProviders, string> = {
  [EmailProviderType.SendGrid]: "SendGrid",
  [EmailProviderType.PostMark]: "Postmark",
  [EmailProviderType.AmazonSes]: "Amazon SES",
  [EmailProviderType.Resend]: "Resend",
  [EmailProviderType.MailChimp]: "Mailchimp",
  [EmailProviderType.Smtp]: "SMTP",
  [EmailProviderType.Test]: "Test",
};

interface EditableDomainRule {
  id: string;
  domainsText: string;
  startDate: string;
  schedule: string;
  dailyCaps?: Record<string, number>;
  maxPerHour: number;
}

function makeRuleId(): string {
  return `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function toEditableRules(rules: EmailWarmupDomainRule[]): EditableDomainRule[] {
  return rules.map((r) => ({
    id: r.id || makeRuleId(),
    domainsText: r.domains.join(", "),
    startDate: r.startDate ?? "",
    schedule: r.schedule,
    dailyCaps: r.dailyCaps,
    maxPerHour: r.maxPerHour ?? 0,
  }));
}

function formatResetHour(seconds: number): string {
  const mins = Math.max(1, Math.ceil(seconds / 60));
  return `${mins}m`;
}

function formatResetDay(seconds: number): string {
  const hours = seconds / 3600;
  return `${hours.toFixed(1)}h`;
}

function ProgressMeter({
  sent,
  limit,
  percent,
  deferred,
}: {
  sent: number;
  limit: number;
  percent: number;
  deferred?: number;
}) {
  const barColor =
    percent >= 95 ? "#dc2626" : percent >= 75 ? "#d97706" : "#2e9e75";
  const clamped = Math.min(100, Math.max(0, percent));

  return (
    <Box sx={{ minWidth: 155 }}>
      <Stack direction="row" spacing={0.75} alignItems="baseline" sx={{ mb: 0.5 }}>
        <Typography variant="body2" fontWeight={700} component="span">
          {sent.toLocaleString()}
        </Typography>
        <Typography variant="body2" color="text.secondary" component="span">
          / {limit > 0 ? limit.toLocaleString() : "∞"}
        </Typography>
        {deferred && deferred > 0 ? (
          <Chip
            size="small"
            label={`${deferred.toLocaleString()} deferred`}
            sx={{
              height: 18,
              fontSize: "0.68rem",
              bgcolor: "#fef3c7",
              color: "#92400e",
              fontWeight: 600,
            }}
          />
        ) : null}
      </Stack>
      <Box
        sx={{
          position: "relative",
          height: 16,
          width: "100%",
          bgcolor: "#e5e7eb",
          borderRadius: 0.5,
          overflow: "hidden",
        }}
      >
        <Box
          sx={{
            height: "100%",
            width: `${Math.max(clamped, 14)}%`,
            minWidth: 28,
            bgcolor: barColor,
            display: "flex",
            alignItems: "center",
            px: 0.75,
            transition: "width 0.25s ease",
          }}
        >
          <Typography
            variant="caption"
            sx={{
              color: "#ffffff",
              fontWeight: 700,
              fontSize: "0.68rem",
              lineHeight: 1,
            }}
          >
            {clamped}%
          </Typography>
        </Box>
      </Box>
    </Box>
  );
}

export default function EmailChannelsView() {
  const { apiBase, workspace } = useAppStorePick(["apiBase", "workspace"]);
  const workspaceId =
    workspace.type === CompletionStatus.Successful ? workspace.value.id : null;

  const [channels, setChannels] = useState<EmailChannelSummary[]>([]);
  const [loadingChannels, setLoadingChannels] = useState<boolean>(true);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(
    null,
  );

  // Warmup status + editable draft state for selected channel
  const [warmupStatus, setWarmupStatus] =
    useState<EmailWarmupStatusResponse | null>(null);
  const [loadingWarmup, setLoadingWarmup] = useState<boolean>(false);
  const [savingWarmup, setSavingWarmup] = useState<boolean>(false);

  const [enabled, setEnabled] = useState<boolean>(false);
  const [defaultStartDate, setDefaultStartDate] = useState<string>(() =>
    formatUtcDate(new Date()),
  );
  const [spreadEvenlyAcross24Hours, setSpreadEvenlyAcross24Hours] =
    useState<boolean>(true);
  const [defaultDailyLimit, setDefaultDailyLimit] = useState<number>(0);
  const [defaultHourlyLimit, setDefaultHourlyLimit] = useState<number>(0);
  const [requeueJitterSeconds, setRequeueJitterSeconds] = useState<number>(30);
  const [domainRules, setDomainRules] = useState<EditableDomainRule[]>([]);
  const [dirty, setDirty] = useState<boolean>(false);

  // Selected bucket tab for 30-day breakdown
  const [selectedBucketIdx, setSelectedBucketIdx] = useState<number>(0);

  // Dialog states
  const [channelDialogOpen, setChannelDialogOpen] = useState<boolean>(false);
  const [editingChannel, setEditingChannel] =
    useState<EmailChannelSummary | null>(null);
  const [channelSubmitting, setChannelSubmitting] = useState<boolean>(false);
  const [channelDialogError, setChannelDialogError] = useState<string | null>(
    null,
  );

  const [deleteTarget, setDeleteTarget] = useState<EmailChannelSummary | null>(
    null,
  );
  const [deleting, setDeleting] = useState<boolean>(false);

  const [calendarRuleIdx, setCalendarRuleIdx] = useState<number | null>(null);
  const [resettingCounters, setResettingCounters] = useState<boolean>(false);

  const hydrateDraftFromConfig = useCallback(
    (cfg: EmailWarmupConfigResource) => {
      setEnabled(cfg.enabled);
      setDefaultStartDate(cfg.defaultStartDate);
      setSpreadEvenlyAcross24Hours(cfg.spreadEvenlyAcross24Hours);
      setDefaultDailyLimit(cfg.defaultDailyLimit);
      setDefaultHourlyLimit(cfg.defaultHourlyLimit);
      setRequeueJitterSeconds(cfg.requeueJitterSeconds);
      setDomainRules(toEditableRules(cfg.domainRules));
      setDirty(false);
    },
    [],
  );

  const fetchChannels = useCallback(
    async (preferSelectId?: string) => {
      if (!workspaceId) return;
      setLoadingChannels(true);
      try {
        const res = await axios.get<{ channels: EmailChannelSummary[] }>(
          `${apiBase}/api/email-channels`,
          { params: { workspaceId } },
        );
        const list = res.data.channels;
        setChannels(list);
        setSelectedChannelId((prev) => {
          if (preferSelectId && list.some((c) => c.id === preferSelectId)) {
            return preferSelectId;
          }
          if (prev && list.some((c) => c.id === prev)) {
            return prev;
          }
          return list[0]?.id ?? null;
        });
      } catch (e) {
        enqueueSnackbar("Failed to load outbound email channels.", {
          variant: "error",
          anchorOrigin: noticeAnchorOrigin,
        });
      } finally {
        setLoadingChannels(false);
      }
    },
    [apiBase, workspaceId],
  );

  const fetchWarmupStatus = useCallback(
    async (channelId: string, hydrateForm = true) => {
      if (!workspaceId) return;
      setLoadingWarmup(true);
      try {
        const res = await axios.get<EmailWarmupStatusResponse>(
          `${apiBase}/api/email-channels/${channelId}/warmup`,
          { params: { workspaceId } },
        );
        setWarmupStatus(res.data);
        if (hydrateForm) {
          hydrateDraftFromConfig(res.data.config);
        }
        setSelectedBucketIdx((prev) =>
          prev >= res.data.buckets.length ? 0 : prev,
        );
      } catch (e) {
        enqueueSnackbar("Failed to load warmup status for this channel.", {
          variant: "error",
          anchorOrigin: noticeAnchorOrigin,
        });
      } finally {
        setLoadingWarmup(false);
      }
    },
    [apiBase, hydrateDraftFromConfig, workspaceId],
  );

  useEffect(() => {
    void fetchChannels();
  }, [fetchChannels]);

  useEffect(() => {
    if (selectedChannelId) {
      void fetchWarmupStatus(selectedChannelId, true);
    } else {
      setWarmupStatus(null);
    }
  }, [selectedChannelId, fetchWarmupStatus]);

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId],
  );

  const handleOpenCreateChannel = () => {
    setEditingChannel(null);
    setChannelDialogError(null);
    setChannelDialogOpen(true);
  };

  const handleOpenEditChannel = (ch: EmailChannelSummary) => {
    setEditingChannel(ch);
    setChannelDialogError(null);
    setChannelDialogOpen(true);
  };

  const handleSubmitChannel = async (payload: ChannelFormPayload) => {
    if (!workspaceId) return;
    setChannelSubmitting(true);
    setChannelDialogError(null);
    try {
      if (editingChannel) {
        const res = await axios.put<{ channel: EmailChannelSummary }>(
          `${apiBase}/api/email-channels/${editingChannel.id}`,
          {
            workspaceId,
            name: payload.name,
            config: payload.config,
            setDefault: payload.setDefault,
            fromAddress: payload.fromAddress || undefined,
          },
        );
        enqueueSnackbar(`Updated channel "${res.data.channel.name}".`, {
          variant: "success",
          anchorOrigin: noticeAnchorOrigin,
        });
        setChannelDialogOpen(false);
        await fetchChannels(res.data.channel.id);
      } else {
        const res = await axios.post<{ channel: EmailChannelSummary }>(
          `${apiBase}/api/email-channels`,
          {
            workspaceId,
            name: payload.name,
            type: payload.type,
            config: payload.config,
            setDefault: payload.setDefault,
            fromAddress: payload.fromAddress || undefined,
          },
        );
        enqueueSnackbar(`Created channel "${res.data.channel.name}".`, {
          variant: "success",
          anchorOrigin: noticeAnchorOrigin,
        });
        setChannelDialogOpen(false);
        await fetchChannels(res.data.channel.id);
      }
    } catch (e) {
      let msg = "Failed to save email channel.";
      if (axios.isAxiosError(e)) {
        const data = e.response?.data as { message?: string } | undefined;
        if (data?.message) msg = data.message;
      }
      setChannelDialogError(msg);
    } finally {
      setChannelSubmitting(false);
    }
  };

  const handleSetDefaultChannel = async (ch: EmailChannelSummary) => {
    if (!workspaceId) return;
    try {
      await axios.put(`${apiBase}/api/email-channels/${ch.id}`, {
        workspaceId,
        setDefault: true,
      });
      enqueueSnackbar(`"${ch.name}" is now the default email channel.`, {
        variant: "success",
        anchorOrigin: noticeAnchorOrigin,
      });
      await fetchChannels(ch.id);
    } catch {
      enqueueSnackbar("Failed to set default email channel.", {
        variant: "error",
        anchorOrigin: noticeAnchorOrigin,
      });
    }
  };

  const handleConfirmDeleteChannel = async () => {
    if (!workspaceId || !deleteTarget) return;
    setDeleting(true);
    try {
      await axios.delete(`${apiBase}/api/email-channels/${deleteTarget.id}`, {
        params: { workspaceId },
      });
      enqueueSnackbar(`Deleted channel "${deleteTarget.name}".`, {
        variant: "success",
        anchorOrigin: noticeAnchorOrigin,
      });
      setDeleteTarget(null);
      await fetchChannels();
    } catch {
      enqueueSnackbar("Failed to delete email channel.", {
        variant: "error",
        anchorOrigin: noticeAnchorOrigin,
      });
    } finally {
      setDeleting(false);
    }
  };

  const handleAddDomainRule = () => {
    setDomainRules((prev) => [
      ...prev,
      {
        id: makeRuleId(),
        domainsText: "",
        startDate: "",
        schedule: "1:500, 3:1000, 7:2500, 14:10000, 21:25000, 30:50000",
        maxPerHour: 0,
      },
    ]);
    setDirty(true);
  };

  const handleLoadIspPresets = () => {
    setDomainRules(
      ISP_100K_PRESETS.map((preset) => ({
        id: makeRuleId(),
        domainsText: preset.domains.join(", "),
        startDate: "",
        schedule: preset.schedule,
        maxPerHour: preset.maxPerHour ?? 0,
      })),
    );
    setDirty(true);
    enqueueSnackbar(
      "Loaded 100k ISP warmup presets (Gmail, Outlook, Yahoo, iCloud). Click Save Warmup Settings to apply.",
      {
        variant: "info",
        anchorOrigin: noticeAnchorOrigin,
      },
    );
  };

  const handleRuleFieldChange = (
    idx: number,
    patch: Partial<EditableDomainRule>,
  ) => {
    setDomainRules((prev) =>
      prev.map((rule, i) => (i === idx ? { ...rule, ...patch } : rule)),
    );
    setDirty(true);
  };

  const handleDeleteRule = (idx: number) => {
    setDomainRules((prev) => prev.filter((_, i) => i !== idx));
    setDirty(true);
  };

  const handleSaveWarmup = async () => {
    if (!workspaceId || !selectedChannelId) return;
    setSavingWarmup(true);
    try {
      const normalizedRules: EmailWarmupDomainRule[] = domainRules
        .map((r) => ({
          id: r.id,
          domains: normalizeDomainList(r.domainsText.split(",")),
          startDate: r.startDate.trim() || undefined,
          schedule: r.schedule.trim(),
          dailyCaps: r.dailyCaps,
          maxPerHour: Math.max(0, Math.floor(r.maxPerHour || 0)),
        }))
        .filter((r) => r.domains.length > 0);

      const res = await axios.put<EmailWarmupStatusResponse>(
        `${apiBase}/api/email-channels/${selectedChannelId}/warmup`,
        {
          workspaceId,
          enabled,
          defaultStartDate: defaultStartDate || formatUtcDate(new Date()),
          spreadEvenlyAcross24Hours,
          defaultDailyLimit: Math.max(0, Math.floor(defaultDailyLimit || 0)),
          defaultHourlyLimit: Math.max(0, Math.floor(defaultHourlyLimit || 0)),
          requeueJitterSeconds: Math.max(
            0,
            Math.floor(requeueJitterSeconds || 0),
          ),
          domainRules: normalizedRules,
        },
      );
      setWarmupStatus(res.data);
      hydrateDraftFromConfig(res.data.config);
      await fetchChannels(selectedChannelId);
      enqueueSnackbar("Saved IP warmup settings and domain schedules.", {
        variant: "success",
        anchorOrigin: noticeAnchorOrigin,
      });
    } catch {
      enqueueSnackbar("Failed to save IP warmup settings.", {
        variant: "error",
        anchorOrigin: noticeAnchorOrigin,
      });
    } finally {
      setSavingWarmup(false);
    }
  };

  const handleResetCounters = async () => {
    if (!workspaceId || !selectedChannelId) return;
    setResettingCounters(true);
    try {
      const res = await axios.post<EmailWarmupStatusResponse>(
        `${apiBase}/api/email-channels/${selectedChannelId}/warmup/reset`,
        { workspaceId },
      );
      setWarmupStatus(res.data);
      await fetchChannels(selectedChannelId);
      enqueueSnackbar("Warmup send counters reset for this channel.", {
        variant: "success",
        anchorOrigin: noticeAnchorOrigin,
      });
    } catch {
      enqueueSnackbar("Failed to reset warmup counters.", {
        variant: "error",
        anchorOrigin: noticeAnchorOrigin,
      });
    } finally {
      setResettingCounters(false);
    }
  };

  const calendarRule =
    calendarRuleIdx !== null ? (domainRules[calendarRuleIdx] ?? null) : null;

  const activeBucket = warmupStatus?.buckets[selectedBucketIdx] ?? null;

  return (
    <Box
      sx={{
        width: "100%",
        maxWidth: 1320,
        mx: "auto",
        px: { xs: 2, md: 3 },
        py: 2.5,
      }}
    >
      {/* Top Page Header */}
      <Stack
        direction={{ xs: "column", sm: "row" }}
        justifyContent="space-between"
        alignItems={{ xs: "flex-start", sm: "center" }}
        spacing={1.5}
        sx={{ mb: 2.5 }}
      >
        <Box>
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Typography variant="h4" fontWeight={700}>
              Outbound Email Channels &amp; IP Warming
            </Typography>
            <UserGuideLink slug="email-channels" label="Email Channels Guide" />
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            Manage multiple SendGrid, Postmark, Amazon SES, Resend, Mailchimp,
            and SMTP accounts per workspace, with independent Day 1–30
            per-domain IP warming schedules and live UTC pacing counters.
          </Typography>
        </Box>
        <Button
          variant="contained"
          startIcon={<AddOutlined />}
          onClick={handleOpenCreateChannel}
          sx={{ whiteSpace: "nowrap" }}
        >
          Add Email Channel
        </Button>
      </Stack>

      {/* Outbound Email Channels Strip */}
      <Box sx={{ mb: 3 }}>
        <Typography
          variant="subtitle2"
          color="text.secondary"
          sx={{ mb: 1, textTransform: "uppercase", letterSpacing: 0.6 }}
        >
          Workspace Outbound Email Channels ({channels.length})
        </Typography>

        {loadingChannels ? (
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ py: 3 }}>
            <CircularProgress size={20} />
            <Typography variant="body2" color="text.secondary">
              Loading email channels...
            </Typography>
          </Stack>
        ) : channels.length === 0 ? (
          <Alert severity="info">
            No outbound email channels configured yet. Click{" "}
            <strong>Add Email Channel</strong> to create your first SendGrid,
            Postmark, SES, Resend, Mailchimp, or SMTP account.
          </Alert>
        ) : (
          <Grid container spacing={1.5}>
            {channels.map((ch) => {
              const isSelected = ch.id === selectedChannelId;
              return (
                <Grid item xs={12} sm={6} md={4} key={ch.id}>
                  <Card
                    variant="outlined"
                    onClick={() => setSelectedChannelId(ch.id)}
                    sx={{
                      cursor: "pointer",
                      height: "100%",
                      borderWidth: isSelected ? 2 : 1,
                      borderColor: isSelected ? "#3b5bdb" : "#e2e8f0",
                      bgcolor: isSelected ? "#f5f7ff" : "#ffffff",
                      transition: "border-color 0.15s, background-color 0.15s",
                      "&:hover": {
                        borderColor: "#3b5bdb",
                      },
                    }}
                  >
                    <CardContent sx={{ p: 1.75, "&:last-child": { pb: 1.75 } }}>
                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        alignItems="flex-start"
                        spacing={1}
                      >
                        <Box sx={{ minWidth: 0 }}>
                          <Typography
                            variant="subtitle1"
                            fontWeight={700}
                            noWrap
                            title={ch.name}
                          >
                            {ch.name}
                          </Typography>
                          <Stack
                            direction="row"
                            spacing={0.75}
                            flexWrap="wrap"
                            useFlexGap
                            sx={{ mt: 0.5 }}
                          >
                            <Chip
                              size="small"
                              label={PROVIDER_LABELS[ch.type]}
                              sx={{
                                height: 20,
                                fontSize: "0.7rem",
                                fontWeight: 600,
                                bgcolor: "#e2e8f0",
                              }}
                            />
                            {ch.isDefault && (
                              <Chip
                                size="small"
                                icon={<StarOutlined sx={{ fontSize: 13 }} />}
                                label="Default"
                                color="primary"
                                sx={{ height: 20, fontSize: "0.7rem" }}
                              />
                            )}
                            <Chip
                              size="small"
                              label={
                                ch.warmupEnabled ? "Warmup ON" : "Warmup OFF"
                              }
                              sx={{
                                height: 20,
                                fontSize: "0.7rem",
                                fontWeight: 600,
                                bgcolor: ch.warmupEnabled
                                  ? "#dcfce7"
                                  : "#f1f5f9",
                                color: ch.warmupEnabled ? "#166534" : "#64748b",
                              }}
                            />
                          </Stack>
                        </Box>

                        <Stack direction="row" spacing={0.25}>
                          {!ch.isDefault && (
                            <Tooltip title="Set as default workspace channel">
                              <IconButton
                                size="small"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleSetDefaultChannel(ch);
                                }}
                              >
                                <StarBorderOutlined fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                          <Tooltip title="Edit channel credentials & name">
                            <IconButton
                              size="small"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenEditChannel(ch);
                              }}
                            >
                              <EditOutlined fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Delete channel">
                            <IconButton
                              size="small"
                              color="error"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeleteTarget(ch);
                              }}
                            >
                              <DeleteOutline fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      </Stack>

                      <Divider sx={{ my: 1.25 }} />

                      <Stack
                        direction="row"
                        justifyContent="space-between"
                        alignItems="center"
                      >
                        <Typography variant="caption" color="text.secondary">
                          {ch.hasCredentials
                            ? Object.entries(ch.configPreview)
                                .slice(0, 2)
                                .map(([k, v]) => `${k}: ${v}`)
                                .join(" · ")
                            : "Credentials not configured yet"}
                        </Typography>
                        <Typography
                          variant="caption"
                          fontWeight={600}
                          color="text.primary"
                        >
                          Today: {ch.todaySentTotal.toLocaleString()} sent
                        </Typography>
                      </Stack>
                    </CardContent>
                  </Card>
                </Grid>
              );
            })}
          </Grid>
        )}
      </Box>

      {/* Selected Channel Warmup Console */}
      {selectedChannel && (
        <Stack spacing={3}>
          {/* Section 1: Outbound Domain Warmup & ISP Throttling */}
          <Box>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", sm: "center" }}
              spacing={1}
              sx={{ mb: 1 }}
            >
              <Box>
                <Typography variant="h6" fontWeight={700}>
                  Outbound Domain Warmup &amp; ISP Throttling —{" "}
                  <Box component="span" sx={{ color: "#3b5bdb" }}>
                    {selectedChannel.name}
                  </Box>
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Configure progressive Day 1–30 daily send schedules and hourly
                  burst caps per recipient domain or ISP group. When a domain
                  reaches its daily or hourly quota, excess messages
                  automatically defer to the next hour/day while other domains
                  continue sending immediately.
                </Typography>
              </Box>
              <Button
                variant="contained"
                startIcon={<SaveOutlined />}
                disabled={savingWarmup}
                onClick={() => void handleSaveWarmup()}
                sx={{
                  whiteSpace: "nowrap",
                  bgcolor: dirty ? "#3b5bdb" : undefined,
                }}
              >
                {savingWarmup
                  ? "Saving..."
                  : dirty
                    ? "Save Warmup Settings *"
                    : "Save Warmup Settings"}
              </Button>
            </Stack>

            <Paper
              variant="outlined"
              sx={{ p: 2.5, borderRadius: 1.5, borderColor: "#e2e8f0" }}
            >
              <Grid container spacing={2.5} alignItems="center">
                {/* Row 1 */}
                <Grid item xs={12} md={4}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 150 }}>
                      <Typography variant="body2" fontWeight={500}>
                        Enable domain warmup rate limiting
                      </Typography>
                      <Tooltip title="When enabled, outbound sends through this channel enforce per-domain daily and hourly caps atomically in PostgreSQL.">
                        <HelpOutline sx={{ fontSize: 15, color: "text.secondary" }} />
                      </Tooltip>
                    </Stack>
                    <Switch
                      color="success"
                      checked={enabled}
                      onChange={(e) => {
                        setEnabled(e.target.checked);
                        setDirty(true);
                      }}
                    />
                    <Typography variant="body2" fontWeight={600}>
                      {enabled ? "Yes" : "No"}
                    </Typography>
                  </Stack>
                </Grid>

                <Grid item xs={12} md={4}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 140 }}>
                      <Typography variant="body2" fontWeight={500}>
                        Default warmup start date (UTC)
                      </Typography>
                      <Tooltip title="Day 1 of the 30-day ramp schedule unless overridden on an individual domain row.">
                        <HelpOutline sx={{ fontSize: 15, color: "text.secondary" }} />
                      </Tooltip>
                    </Stack>
                    <TextField
                      size="small"
                      type="date"
                      value={defaultStartDate}
                      onChange={(e) => {
                        setDefaultStartDate(e.target.value);
                        setDirty(true);
                      }}
                      sx={{ flex: 1, minWidth: 155 }}
                    />
                  </Stack>
                </Grid>

                <Grid item xs={12} md={4}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 150 }}>
                      <Typography variant="body2" fontWeight={500}>
                        Spread daily cap evenly across 24 hours
                      </Typography>
                      <Tooltip title="Automatically derives an hourly cap of ceil(dailyCap / 24) unless a row specifies an explicit Max / Hour.">
                        <HelpOutline sx={{ fontSize: 15, color: "text.secondary" }} />
                      </Tooltip>
                    </Stack>
                    <Switch
                      color="success"
                      checked={spreadEvenlyAcross24Hours}
                      onChange={(e) => {
                        setSpreadEvenlyAcross24Hours(e.target.checked);
                        setDirty(true);
                      }}
                    />
                    <Typography variant="body2" fontWeight={600}>
                      {spreadEvenlyAcross24Hours ? "Yes" : "No"}
                    </Typography>
                  </Stack>
                </Grid>

                {/* Row 2 */}
                <Grid item xs={12} md={4}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 150 }}>
                      <Typography variant="body2" fontWeight={500}>
                        Default daily limit (other domains)
                      </Typography>
                      <Tooltip title="Fallback daily cap for recipient domains that don't match any explicit ISP rule. Set 0 for unlimited.">
                        <HelpOutline sx={{ fontSize: 15, color: "text.secondary" }} />
                      </Tooltip>
                    </Stack>
                    <TextField
                      size="small"
                      type="number"
                      inputProps={{ min: 0 }}
                      value={defaultDailyLimit}
                      onChange={(e) => {
                        setDefaultDailyLimit(
                          Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                        );
                        setDirty(true);
                      }}
                      sx={{ flex: 1 }}
                    />
                  </Stack>
                </Grid>

                <Grid item xs={12} md={4}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 140 }}>
                      <Typography variant="body2" fontWeight={500}>
                        Default hourly limit (other domains)
                      </Typography>
                      <Tooltip title="Fallback hourly cap for unmatched domains. Set 0 to derive from daily limit (if spread enabled) or unlimited.">
                        <HelpOutline sx={{ fontSize: 15, color: "text.secondary" }} />
                      </Tooltip>
                    </Stack>
                    <TextField
                      size="small"
                      type="number"
                      inputProps={{ min: 0 }}
                      value={defaultHourlyLimit}
                      onChange={(e) => {
                        setDefaultHourlyLimit(
                          Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                        );
                        setDirty(true);
                      }}
                      sx={{ flex: 1 }}
                    />
                  </Stack>
                </Grid>

                <Grid item xs={12} md={4}>
                  <Stack direction="row" spacing={1.5} alignItems="center">
                    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ minWidth: 150 }}>
                      <Typography variant="body2" fontWeight={500}>
                        Re-queue jitter (seconds)
                      </Typography>
                      <Tooltip title="Random jitter added to retry delay after hour/day reset to avoid thundering herds.">
                        <HelpOutline sx={{ fontSize: 15, color: "text.secondary" }} />
                      </Tooltip>
                    </Stack>
                    <TextField
                      size="small"
                      type="number"
                      inputProps={{ min: 0 }}
                      value={requeueJitterSeconds}
                      onChange={(e) => {
                        setRequeueJitterSeconds(
                          Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                        );
                        setDirty(true);
                      }}
                      sx={{ flex: 1 }}
                    />
                  </Stack>
                </Grid>
              </Grid>
            </Paper>
          </Box>

          {/* Section 2: Per-Domain Day 1–30 Warmup Schedules */}
          <Box>
            <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
              Per-Domain Day 1–30 Warmup Schedules
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              Each row has an independent daily ramp schedule (Day 1–30
              milestones such as{" "}
              <code>1:5000, 3:10000, 7:20000, 10:40000, 15:70000, 20:100000</code>
              ) plus an optional per-domain start date and explicit hourly cap.
              Click the calendar icon on any row to edit Days 1–30 visually.
            </Typography>

            <Paper
              variant="outlined"
              sx={{ p: 2, borderRadius: 1.5, borderColor: "#e2e8f0" }}
            >
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow sx={{ bgcolor: "#e2e5ea" }}>
                      <TableCell sx={{ fontWeight: 700, width: "26%" }}>
                        Domain(s) / ISP Group
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, width: "16%" }}>
                        Start Date (opt.)
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, width: "39%" }}>
                        Day 1–30 Daily Schedule (Day:Emails)
                      </TableCell>
                      <TableCell sx={{ fontWeight: 700, width: "13%" }}>
                        Max / Hour (opt.)
                      </TableCell>
                      <TableCell sx={{ width: "6%" }} align="center" />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {domainRules.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} align="center" sx={{ py: 3 }}>
                          <Typography variant="body2" color="text.secondary">
                            No domain warmup rules yet. Click{" "}
                            <strong>Add Domain Rule</strong> or{" "}
                            <strong>Load 100k ISP Presets</strong> below.
                          </Typography>
                        </TableCell>
                      </TableRow>
                    ) : (
                      domainRules.map((rule, idx) => (
                        <TableRow key={rule.id}>
                          <TableCell>
                            <TextField
                              fullWidth
                              size="small"
                              placeholder="gmail.com, googlemail.com"
                              value={rule.domainsText}
                              onChange={(e) =>
                                handleRuleFieldChange(idx, {
                                  domainsText: e.target.value,
                                })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <TextField
                              fullWidth
                              size="small"
                              type="date"
                              placeholder="YYYY-MM-DD"
                              value={rule.startDate}
                              onChange={(e) =>
                                handleRuleFieldChange(idx, {
                                  startDate: e.target.value,
                                })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <Stack direction="row" spacing={0.75} alignItems="center">
                              <TextField
                                fullWidth
                                size="small"
                                placeholder="1:5000, 3:10000, 7:20000..."
                                value={rule.schedule}
                                onChange={(e) =>
                                  handleRuleFieldChange(idx, {
                                    schedule: e.target.value,
                                    dailyCaps: undefined,
                                  })
                                }
                              />
                              <Tooltip title="Edit Days 1–30 visually">
                                <IconButton
                                  size="small"
                                  onClick={() => setCalendarRuleIdx(idx)}
                                  sx={{
                                    border: "1px solid #cbd5e1",
                                    borderRadius: 1,
                                  }}
                                >
                                  <CalendarMonthOutlined fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </Stack>
                          </TableCell>
                          <TableCell>
                            <TextField
                              fullWidth
                              size="small"
                              type="number"
                              inputProps={{ min: 0 }}
                              value={rule.maxPerHour}
                              onChange={(e) =>
                                handleRuleFieldChange(idx, {
                                  maxPerHour: Math.max(
                                    0,
                                    Number.parseInt(e.target.value, 10) || 0,
                                  ),
                                })
                              }
                            />
                          </TableCell>
                          <TableCell align="center">
                            <Tooltip title="Remove domain rule">
                              <IconButton
                                size="small"
                                color="error"
                                onClick={() => handleDeleteRule(idx)}
                              >
                                <DeleteOutline fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </TableContainer>

              <Stack
                direction={{ xs: "column", sm: "row" }}
                spacing={1.5}
                justifyContent="space-between"
                alignItems={{ xs: "stretch", sm: "center" }}
                sx={{ mt: 2 }}
              >
                <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap>
                  <Button
                    variant="contained"
                    endIcon={<AddOutlined />}
                    onClick={handleAddDomainRule}
                    sx={{
                      bgcolor: "#4f62a8",
                      "&:hover": { bgcolor: "#3f5092" },
                    }}
                  >
                    Add Domain Rule
                  </Button>
                  <Button
                    variant="text"
                    endIcon={<AutoAwesomeOutlined fontSize="small" />}
                    onClick={handleLoadIspPresets}
                    sx={{ color: "#1e293b", fontWeight: 600 }}
                  >
                    Load 100k ISP Presets
                  </Button>
                </Stack>

                <Button
                  variant="outlined"
                  startIcon={<SaveOutlined />}
                  disabled={savingWarmup}
                  onClick={() => void handleSaveWarmup()}
                >
                  {savingWarmup ? "Saving..." : "Save Warmup Settings"}
                </Button>
              </Stack>
            </Paper>
          </Box>

          {/* Section 3: Live Warmup Progress (Current UTC Day & Hour) */}
          <Box>
            <Stack
              direction={{ xs: "column", sm: "row" }}
              justifyContent="space-between"
              alignItems={{ xs: "flex-start", sm: "center" }}
              spacing={1}
              sx={{ mb: 1 }}
            >
              <Box>
                <Typography variant="h6" fontWeight={700}>
                  Live Warmup Progress (Current UTC Day &amp; Hour)
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  Real-time daily and hourly send counts tracked atomically
                  across all worker pods.
                  {warmupStatus
                    ? ` Current UTC window: ${warmupStatus.currentUtcDate} · ${String(warmupStatus.currentUtcHour).padStart(2, "0")}:00 UTC`
                    : ""}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<RefreshOutlined />}
                  disabled={loadingWarmup}
                  onClick={() =>
                    selectedChannelId &&
                    void fetchWarmupStatus(selectedChannelId, false)
                  }
                >
                  Refresh
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  color="warning"
                  startIcon={<RestartAltOutlined />}
                  disabled={resettingCounters}
                  onClick={() => void handleResetCounters()}
                >
                  Reset Counters
                </Button>
              </Stack>
            </Stack>

            <Paper
              variant="outlined"
              sx={{ p: 2, borderRadius: 1.5, borderColor: "#e2e8f0" }}
            >
              {loadingWarmup && !warmupStatus ? (
                <Stack
                  direction="row"
                  spacing={1.5}
                  alignItems="center"
                  sx={{ py: 3, justifyContent: "center" }}
                >
                  <CircularProgress size={20} />
                  <Typography variant="body2" color="text.secondary">
                    Loading live warmup counters...
                  </Typography>
                </Stack>
              ) : !warmupStatus || warmupStatus.buckets.length === 0 ? (
                <Alert severity="info">
                  No domain warmup buckets saved for{" "}
                  <strong>{selectedChannel.name}</strong> yet. Load the 100k ISP
                  Presets or add a Domain Rule above and click{" "}
                  <strong>Save Warmup Settings</strong> to track live daily and
                  hourly progress.
                </Alert>
              ) : (
                <TableContainer>
                  <Table>
                    <TableHead>
                      <TableRow sx={{ bgcolor: "#e2e5ea" }}>
                        <TableCell sx={{ fontWeight: 700 }}>
                          Domain / ISP Bucket
                        </TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>
                          Active Day
                        </TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>
                          Today (UTC)
                        </TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>
                          This Hour (UTC)
                        </TableCell>
                        <TableCell sx={{ fontWeight: 700 }}>
                          Next Reset
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {warmupStatus.buckets.map((bucket) => (
                        <TableRow key={bucket.bucketKey}>
                          <TableCell>
                            <Box
                              component="span"
                              sx={{
                                display: "inline-block",
                                fontFamily:
                                  'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
                                fontSize: "0.82rem",
                                bgcolor: "#f1f5f9",
                                px: 1.25,
                                py: 0.4,
                                borderRadius: 1,
                                color: "#1e293b",
                              }}
                            >
                              {bucket.domains.join(",")}
                            </Box>
                          </TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              label={
                                bucket.activeDay <= 0
                                  ? "Scheduled"
                                  : `Day ${Math.min(30, bucket.activeDay)}`
                              }
                              sx={{
                                bgcolor: "#2339c9",
                                color: "#ffffff",
                                fontWeight: 700,
                                borderRadius: 4,
                                px: 0.75,
                              }}
                            />
                          </TableCell>
                          <TableCell>
                            <ProgressMeter
                              sent={bucket.todaySent}
                              limit={bucket.todayLimit}
                              percent={bucket.todayPercent}
                              deferred={bucket.todayDeferred}
                            />
                          </TableCell>
                          <TableCell>
                            <ProgressMeter
                              sent={bucket.hourSent}
                              limit={bucket.hourLimit}
                              percent={bucket.hourPercent}
                              deferred={bucket.hourDeferred}
                            />
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2" color="text.secondary">
                              Hour:{" "}
                              {formatResetHour(
                                warmupStatus.nextHourResetSeconds,
                              )}
                            </Typography>
                            <Typography variant="body2" color="text.secondary">
                              Day:{" "}
                              {formatResetDay(warmupStatus.nextDayResetSeconds)}
                            </Typography>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Paper>
          </Box>

          {/* Section 4: Days 1–30 Warmup Status & Counts */}
          {warmupStatus && warmupStatus.buckets.length > 0 && (
            <Box>
              <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>
                First 30 Days Warmup Status &amp; Counts (Days 1–30)
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                Inspect target daily caps, actual sent emails, deferred emails,
                and warming status across all 30 days for each domain/ISP group
                on <strong>{selectedChannel.name}</strong>.
              </Typography>

              <Paper
                variant="outlined"
                sx={{ borderRadius: 1.5, borderColor: "#e2e8f0", overflow: "hidden" }}
              >
                <Box sx={{ borderBottom: 1, borderColor: "divider", px: 2, bgcolor: "#f8fafc" }}>
                  <Tabs
                    value={Math.min(
                      selectedBucketIdx,
                      warmupStatus.buckets.length - 1,
                    )}
                    onChange={(_e, val: number) => setSelectedBucketIdx(val)}
                    variant="scrollable"
                    scrollButtons="auto"
                  >
                    {warmupStatus.buckets.map((bucket) => (
                      <Tab
                        key={bucket.bucketKey}
                        label={bucket.domains.join(", ")}
                        sx={{ textTransform: "none", fontWeight: 600 }}
                      />
                    ))}
                  </Tabs>
                </Box>

                {activeBucket && (
                  <Box sx={{ p: 2 }}>
                    {/* 30-Day Summary KPI Row */}
                    <Grid container spacing={1.5} sx={{ mb: 2 }}>
                      <Grid item xs={6} sm={3}>
                        <Paper
                          variant="outlined"
                          sx={{ p: 1.5, bgcolor: "#f8fafc" }}
                        >
                          <Typography variant="caption" color="text.secondary">
                            Active Warmup Day
                          </Typography>
                          <Typography variant="h6" fontWeight={700}>
                            {activeBucket.activeDay <= 0
                              ? "Starts " + activeBucket.startDate
                              : `Day ${Math.min(30, activeBucket.activeDay)} / 30`}
                          </Typography>
                        </Paper>
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <Paper
                          variant="outlined"
                          sx={{ p: 1.5, bgcolor: "#f8fafc" }}
                        >
                          <Typography variant="caption" color="text.secondary">
                            30-Day Cumulative Cap
                          </Typography>
                          <Typography variant="h6" fontWeight={700}>
                            {activeBucket.days1To30
                              .reduce((sum, d) => sum + d.limit, 0)
                              .toLocaleString()}
                          </Typography>
                        </Paper>
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <Paper
                          variant="outlined"
                          sx={{ p: 1.5, bgcolor: "#f8fafc" }}
                        >
                          <Typography variant="caption" color="text.secondary">
                            30-Day Total Sent
                          </Typography>
                          <Typography
                            variant="h6"
                            fontWeight={700}
                            color="#166534"
                          >
                            {activeBucket.days1To30
                              .reduce((sum, d) => sum + d.sent, 0)
                              .toLocaleString()}
                          </Typography>
                        </Paper>
                      </Grid>
                      <Grid item xs={6} sm={3}>
                        <Paper
                          variant="outlined"
                          sx={{ p: 1.5, bgcolor: "#f8fafc" }}
                        >
                          <Typography variant="caption" color="text.secondary">
                            30-Day Deferred
                          </Typography>
                          <Typography
                            variant="h6"
                            fontWeight={700}
                            color="#92400e"
                          >
                            {activeBucket.days1To30
                              .reduce((sum, d) => sum + d.deferred, 0)
                              .toLocaleString()}
                          </Typography>
                        </Paper>
                      </Grid>
                    </Grid>

                    {/* Day 1–30 Status Table */}
                    <TableContainer sx={{ maxHeight: 420 }}>
                      <Table stickyHeader size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 700, bgcolor: "#e2e5ea" }}>
                              Day
                            </TableCell>
                            <TableCell sx={{ fontWeight: 700, bgcolor: "#e2e5ea" }}>
                              UTC Date
                            </TableCell>
                            <TableCell sx={{ fontWeight: 700, bgcolor: "#e2e5ea" }} align="right">
                              Daily Target Cap
                            </TableCell>
                            <TableCell sx={{ fontWeight: 700, bgcolor: "#e2e5ea" }} align="right">
                              Sent
                            </TableCell>
                            <TableCell sx={{ fontWeight: 700, bgcolor: "#e2e5ea" }} align="right">
                              Deferred
                            </TableCell>
                            <TableCell sx={{ fontWeight: 700, bgcolor: "#e2e5ea" }}>
                              Progress
                            </TableCell>
                            <TableCell sx={{ fontWeight: 700, bgcolor: "#e2e5ea" }}>
                              Status
                            </TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {activeBucket.days1To30.map((d) => (
                            <TableRow
                              key={d.day}
                              sx={{
                                bgcolor:
                                  d.status === "today" ? "#eef2ff" : undefined,
                              }}
                            >
                              <TableCell>
                                <Typography variant="body2" fontWeight={700}>
                                  Day {d.day}
                                </Typography>
                              </TableCell>
                              <TableCell>
                                <Typography
                                  variant="body2"
                                  sx={{ fontFamily: "monospace" }}
                                >
                                  {d.utcDate}
                                </Typography>
                              </TableCell>
                              <TableCell align="right">
                                {d.limit.toLocaleString()}
                              </TableCell>
                              <TableCell align="right" sx={{ fontWeight: 600 }}>
                                {d.sent.toLocaleString()}
                              </TableCell>
                              <TableCell align="right">
                                {d.deferred > 0 ? (
                                  <Typography
                                    variant="body2"
                                    color="#b45309"
                                    fontWeight={600}
                                  >
                                    {d.deferred.toLocaleString()}
                                  </Typography>
                                ) : (
                                  "0"
                                )}
                              </TableCell>
                              <TableCell sx={{ width: 190 }}>
                                <ProgressMeter
                                  sent={d.sent}
                                  limit={d.limit}
                                  percent={d.percent}
                                />
                              </TableCell>
                              <TableCell>
                                {d.status === "today" ? (
                                  <Chip
                                    size="small"
                                    label="Active Today"
                                    sx={{
                                      bgcolor: "#2339c9",
                                      color: "#ffffff",
                                      fontWeight: 700,
                                      height: 22,
                                    }}
                                  />
                                ) : d.status === "past" ? (
                                  <Chip
                                    size="small"
                                    icon={
                                      <CheckCircleOutline
                                        sx={{ fontSize: 14 }}
                                      />
                                    }
                                    label="Completed"
                                    sx={{
                                      bgcolor: "#dcfce7",
                                      color: "#166534",
                                      fontWeight: 600,
                                      height: 22,
                                    }}
                                  />
                                ) : (
                                  <Chip
                                    size="small"
                                    label="Upcoming"
                                    sx={{
                                      bgcolor: "#f1f5f9",
                                      color: "#64748b",
                                      fontWeight: 600,
                                      height: 22,
                                    }}
                                  />
                                )}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Box>
                )}
              </Paper>
            </Box>
          )}
        </Stack>
      )}

      {/* Modals */}
      <ChannelFormDialog
        open={channelDialogOpen}
        editingChannel={editingChannel}
        submitting={channelSubmitting}
        errorMessage={channelDialogError}
        onClose={() => setChannelDialogOpen(false)}
        onSubmit={(payload) => void handleSubmitChannel(payload)}
      />

      <Day30ScheduleDialog
        open={calendarRuleIdx !== null}
        domainsLabel={calendarRule?.domainsText ?? ""}
        schedule={calendarRule?.schedule ?? ""}
        dailyCaps={calendarRule?.dailyCaps}
        onClose={() => setCalendarRuleIdx(null)}
        onSave={({ schedule, dailyCaps }) => {
          if (calendarRuleIdx !== null) {
            handleRuleFieldChange(calendarRuleIdx, { schedule, dailyCaps });
          }
          setCalendarRuleIdx(null);
        }}
      />

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Delete Outbound Email Channel</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            Are you sure you want to delete{" "}
            <strong>{deleteTarget?.name}</strong>? Its IP warming configuration
            and counter history will also be removed.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteTarget(null)} disabled={deleting}>
            Cancel
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={deleting}
            onClick={() => void handleConfirmDeleteChannel()}
          >
            {deleting ? "Deleting..." : "Delete Channel"}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
