import {
  AccessTimeOutlined,
  BackHandOutlined,
  BoltOutlined,
  CallSplitOutlined,
  ExitToAppOutlined,
  MailOutlineOutlined,
  ShuffleOutlined,
} from "@mui/icons-material";
import {
  Box,
  Card,
  CardContent,
  ClickAwayListener,
  FormControlLabel,
  Skeleton,
  Stack,
  Switch,
  Typography,
  useTheme,
} from "@mui/material";
import { Handle, NodeProps, Position } from "@xyflow/react";
import { format, subMinutes } from "date-fns";
import { isStringPresent } from "isomorphic-lib/src/strings";
import { assertUnreachable } from "isomorphic-lib/src/typeAssertions";
import {
  DelayVariantType,
  JourneyDefinition,
  JourneyNode as JourneyDefinitionNode,
  JourneyNodeType,
  MessageTemplateResource,
  SavedSegmentResource,
} from "isomorphic-lib/src/types";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAppStorePick } from "../../../lib/appStore";
import { JOURNEY_EDITOR_CLICKAWAY_EXEMPT_CLASS } from "../../../lib/constants";
import {
  AdditionalJourneyNodeType,
  JourneyUiNodeDefinition,
  JourneyUiNodeTypeProps,
} from "../../../lib/types";
import { useJourneyQuery } from "../../../lib/useJourneyQuery";
import { useJourneyStatsQueryV2 } from "../../../lib/useJourneyStatsQueryV2";
import { useMessageTemplatesQuery } from "../../../lib/useMessageTemplatesQuery";
import { useSegmentsQuery } from "../../../lib/useSegmentsQuery";
import {
  DateRangeSelector,
  DateRangeValue,
  TimeOptionId,
} from "../../dateRangeSelector";
import DurationDescription from "../../durationDescription";
import journeyNodeLabel from "../journeyNodeLabel";
import styles from "./nodeTypes.module.css";
import { JOURNEY_NODE_WIDTH } from "./styles";

export type JourneyNodeIcon = typeof MailOutlineOutlined;

interface JourneyNodeConfig {
  sidebarColor: string;
  icon: JourneyNodeIcon;
  title: string;
  body?: React.ReactElement | null;
  disableTopHandle?: boolean;
  disableBottomHandle?: boolean;
}

/**
 * Validates that journey node can be saved.
 * @param props
 * @param state
 * @returns
 */
export function isNodeComplete(
  props: JourneyUiNodeTypeProps,
  state: {
    segments: SavedSegmentResource[];
    messages: MessageTemplateResource[];
  },
): boolean {
  switch (props.type) {
    case AdditionalJourneyNodeType.EntryUiNode: {
      const { variant } = props;

      switch (variant.type) {
        case JourneyNodeType.SegmentEntryNode: {
          if (!variant.segment) {
            return false;
          }
          const segment = state.segments.find((s) => s.id === variant.segment);
          return segment !== undefined;
        }
        case JourneyNodeType.EventEntryNode: {
          return isStringPresent(variant.event);
        }
        default:
          assertUnreachable(variant);
      }
      break;
    }
    case JourneyNodeType.ExitNode:
      return true;
    case JourneyNodeType.MessageNode:
      return Boolean(props.templateId);
    case JourneyNodeType.DelayNode:
      switch (props.variant.type) {
        case DelayVariantType.Second: {
          return Boolean(props.variant.seconds);
        }
        case DelayVariantType.LocalTime: {
          return (
            props.variant.minute !== undefined &&
            props.variant.hour !== undefined
          );
        }
        case DelayVariantType.UserProperty: {
          return Boolean(props.variant.userProperty);
        }
        default:
          assertUnreachable(props.variant);
      }
      break;
    case JourneyNodeType.SegmentSplitNode:
      return Boolean(props.segmentId);
    case JourneyNodeType.WaitForNode: {
      const segmentChild = props.segmentChildren[0];
      return segmentChild !== undefined && Boolean(segmentChild.segmentId);
    }
    case JourneyNodeType.RandomCohortNode: {
      return (
        props.cohortChildren.length >= 2 &&
        props.cohortChildren.every((child) => child.percent > 0) &&
        props.cohortChildren.reduce((sum, child) => sum + child.percent, 0) ===
          100
      );
    }
  }
}

function SegmentDescriptionBody({
  segmentId,
  prefix = "User in",
}: {
  segmentId?: string;
  prefix?: string;
}) {
  const { data: segmentsResult } = useSegmentsQuery({
    resourceType: "Declarative",
  });

  const theme = useTheme();

  if (!segmentId || !segmentsResult) {
    return null;
  }
  const segment = segmentsResult.segments.find((s) => s.id === segmentId);
  if (!segment) {
    return null;
  }
  return (
    <Stack direction="row" spacing={1} alignItems="center">
      <Box>{prefix}</Box>
      <Typography
        sx={{
          padding: 1,
          borderRadius: 1,
          backgroundColor: theme.palette.grey[200],
        }}
      >
        {segment.name}
      </Typography>
    </Stack>
  );
}

function EventTriggerDescriptionBody({ event }: { event?: string }) {
  const theme = useTheme();
  return (
    <Stack direction="row" spacing={1} alignItems="center">
      <Box>Triggered by Track Event</Box>
      <Typography
        sx={{
          padding: 1,
          borderRadius: 1,
          fontFamily: "monospace",
          backgroundColor: theme.palette.grey[200],
        }}
      >
        {event}
      </Typography>
    </Stack>
  );
}

export function journeyNodeIcon(
  type: JourneyUiNodeTypeProps["type"],
): JourneyNodeIcon {
  switch (type) {
    case AdditionalJourneyNodeType.EntryUiNode:
      return BoltOutlined;
    case JourneyNodeType.DelayNode:
      return AccessTimeOutlined;
    case JourneyNodeType.SegmentSplitNode:
      return CallSplitOutlined;
    case JourneyNodeType.MessageNode:
      return MailOutlineOutlined;
    case JourneyNodeType.ExitNode:
      return ExitToAppOutlined;
    case JourneyNodeType.WaitForNode:
      return BackHandOutlined;
    case JourneyNodeType.RandomCohortNode:
      return ShuffleOutlined;
  }
}

function journNodeTypeToConfig(
  props: JourneyUiNodeTypeProps,
): JourneyNodeConfig {
  const t = props.type;
  switch (t) {
    case AdditionalJourneyNodeType.EntryUiNode: {
      const body =
        props.variant.type === JourneyNodeType.SegmentEntryNode ? (
          <SegmentDescriptionBody segmentId={props.variant.segment} />
        ) : (
          <EventTriggerDescriptionBody event={props.variant.event} />
        );
      return {
        sidebarColor: "transparent",
        icon: journeyNodeIcon(t),
        title: journeyNodeLabel(t),
        disableTopHandle: true,
        body,
      };
    }
    case JourneyNodeType.DelayNode: {
      let body: React.ReactElement;
      switch (props.variant.type) {
        case DelayVariantType.Second: {
          body = (
            <DurationDescription durationSeconds={props.variant.seconds} />
          );
          break;
        }
        case DelayVariantType.LocalTime: {
          const { hour, minute } = props.variant;
          // year, month, and day are arbitrary
          const time = format(new Date(2000, 0, 1, hour, minute), "h:mm a");
          body = <>Delay until {time} in user local time.</>;
          break;
        }
        case DelayVariantType.UserProperty: {
          body = <>Delay until date resolved by user property.</>;
          break;
        }
        default:
          assertUnreachable(props.variant);
      }

      return {
        sidebarColor: "#F77520",
        icon: journeyNodeIcon(JourneyNodeType.DelayNode),
        title: journeyNodeLabel(JourneyNodeType.DelayNode),
        body,
      };
      break;
    }
    case JourneyNodeType.SegmentSplitNode: {
      const body = <SegmentDescriptionBody segmentId={props.segmentId} />;
      return {
        sidebarColor: "#12F7BE",
        icon: journeyNodeIcon(JourneyNodeType.SegmentSplitNode),
        title: props.name,
        body,
      };
    }
    case JourneyNodeType.MessageNode:
      return {
        sidebarColor: "#03D9F5",
        icon: journeyNodeIcon(JourneyNodeType.MessageNode),
        title: props.name.length ? props.name : "Unfinished Message",
        body: null,
      };
    case JourneyNodeType.ExitNode:
      return {
        sidebarColor: "transparent",
        disableBottomHandle: true,
        icon: journeyNodeIcon(JourneyNodeType.ExitNode),
        title: journeyNodeLabel(JourneyNodeType.ExitNode),
        body: null,
      };
    case JourneyNodeType.WaitForNode: {
      const segmentChild = props.segmentChildren[0];
      if (!segmentChild) {
        throw new Error("Segment child is undefined");
      }
      const body = (
        <SegmentDescriptionBody
          segmentId={segmentChild.segmentId}
          prefix="Waits for user to enter"
        />
      );
      return {
        sidebarColor: "#F7741E",
        icon: journeyNodeIcon(JourneyNodeType.WaitForNode),
        title: journeyNodeLabel(JourneyNodeType.WaitForNode),
        body,
      };
    }
    case JourneyNodeType.RandomCohortNode: {
      const body = (
        <Typography variant="body2" color="text.secondary">
          Randomly splits users into {props.cohortChildren.length} cohorts
        </Typography>
      );
      return {
        sidebarColor: "#9C27B0",
        icon: journeyNodeIcon(JourneyNodeType.RandomCohortNode),
        title: journeyNodeLabel(JourneyNodeType.RandomCohortNode),
        body,
      };
    }
  }
}

const borderRadius = 2;

interface MetricCardData {
  title: string;
  value: number | null;
  isPercentage: boolean;
}

interface SmallMetricCardProps {
  title: string;
  value: number | null;
  isLoading?: boolean;
  isPercentage?: boolean;
}

function formatMetricValue(
  value: number | null,
  isPercentage: boolean,
): string {
  if (value === null) {
    return "—";
  }
  if (isPercentage) {
    return `${value.toFixed(1)}%`;
  }
  return value.toLocaleString();
}

function SmallMetricCard({
  title,
  value,
  isLoading = false,
  isPercentage = false,
}: SmallMetricCardProps) {
  return (
    <Card sx={{ minWidth: 60, textAlign: "center", flex: 1 }}>
      <CardContent sx={{ p: 0.25, "&:last-child": { pb: 0.25 } }}>
        <Typography
          variant="caption"
          color="text.secondary"
          title={title}
          sx={{
            fontSize: "0.6rem",
            display: "block",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {title}
        </Typography>
        {isLoading ? (
          <Skeleton variant="text" width={30} height={16} sx={{ mx: "auto" }} />
        ) : (
          <Typography
            variant="caption"
            component="div"
            sx={{ fontWeight: "bold", fontSize: "0.7rem" }}
          >
            {formatMetricValue(value, isPercentage)}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}

function toPercentage(part: number, total: number): number {
  return total > 0 ? (part / total) * 100 : 0;
}

function buildIncomingEdgeCounts(
  definition: JourneyDefinition,
): Map<string, number> {
  const counts = new Map<string, number>();
  const inc = (targetId: string) => {
    counts.set(targetId, (counts.get(targetId) ?? 0) + 1);
  };
  inc(definition.entryNode.child);
  for (const bodyNode of definition.nodes) {
    switch (bodyNode.type) {
      case JourneyNodeType.DelayNode:
      case JourneyNodeType.MessageNode:
        inc(bodyNode.child);
        break;
      case JourneyNodeType.SegmentSplitNode:
        inc(bodyNode.variant.trueChild);
        inc(bodyNode.variant.falseChild);
        break;
      case JourneyNodeType.WaitForNode:
        inc(bodyNode.timeoutChild);
        for (const segmentChild of bodyNode.segmentChildren) {
          inc(segmentChild.id);
        }
        break;
      case JourneyNodeType.RandomCohortNode:
        for (const cohortChild of bodyNode.children) {
          inc(cohortChild.id);
        }
        break;
      case JourneyNodeType.RateLimitNode:
        break;
      default:
        assertUnreachable(bodyNode);
    }
  }
  return counts;
}

function resolveBranchCounts(
  parentProcessed: number,
  childIds: string[],
  incomingCounts: Map<string, number>,
  getProcessed: (nodeId: string) => number,
): (number | null)[] {
  const counts: (number | null)[] = childIds.map((childId) =>
    (incomingCounts.get(childId) ?? 0) === 1 ? getProcessed(childId) : null,
  );
  const unknownIndices: number[] = [];
  let knownSum = 0;
  counts.forEach((count, idx) => {
    if (count === null) {
      unknownIndices.push(idx);
    } else {
      knownSum += count;
    }
  });
  if (unknownIndices.length === 1) {
    const onlyUnknown = unknownIndices[0];
    if (onlyUnknown !== undefined) {
      counts[onlyUnknown] = Math.max(0, parentProcessed - knownSum);
    }
  }
  return counts;
}

function formatBranchValue(
  count: number | null,
  total: number,
  showPercentage: boolean,
): number | null {
  if (count === null) {
    return null;
  }
  return showPercentage ? toPercentage(count, total) : count;
}

function buildMetricCards({
  definition,
  definitionNode,
  allNodeStats,
  showPercentage,
}: {
  definition: JourneyDefinition;
  definitionNode: JourneyDefinitionNode;
  allNodeStats: Record<string, Record<string, number>>;
  showPercentage: boolean;
}): MetricCardData[] {
  const getProcessed = (nodeId: string): number =>
    allNodeStats[nodeId]?.processed ?? 0;

  switch (definitionNode.type) {
    case JourneyNodeType.MessageNode: {
      const rawStats = allNodeStats[definitionNode.id];
      const sent = rawStats?.sent ?? 0;
      const delivered = rawStats?.delivered ?? 0;
      const opened = rawStats?.opened ?? 0;
      const clicked = rawStats?.clicked ?? 0;
      return [
        { title: "SENT", value: sent, isPercentage: false },
        {
          title: "DELIVERED",
          value: showPercentage ? toPercentage(delivered, sent) : delivered,
          isPercentage: showPercentage,
        },
        {
          title: "OPENED",
          value: showPercentage ? toPercentage(opened, sent) : opened,
          isPercentage: showPercentage,
        },
        {
          title: "CLICKED",
          value: showPercentage ? toPercentage(clicked, sent) : clicked,
          isPercentage: showPercentage,
        },
      ];
    }
    case JourneyNodeType.SegmentEntryNode:
    case JourneyNodeType.EventEntryNode: {
      const entered = getProcessed(definitionNode.type);
      const completed = getProcessed(JourneyNodeType.ExitNode);
      return [
        { title: "ENTERED", value: entered, isPercentage: false },
        {
          title: "COMPLETED",
          value: showPercentage ? toPercentage(completed, entered) : completed,
          isPercentage: showPercentage,
        },
      ];
    }
    case JourneyNodeType.ExitNode: {
      const entered = getProcessed(definition.entryNode.type);
      const exited = getProcessed(JourneyNodeType.ExitNode);
      return [
        { title: "ENTERED", value: entered, isPercentage: false },
        {
          title: "EXITED",
          value: showPercentage ? toPercentage(exited, entered) : exited,
          isPercentage: showPercentage,
        },
      ];
    }
    case JourneyNodeType.DelayNode: {
      const processed = getProcessed(definitionNode.id);
      const incomingCounts = buildIncomingEdgeCounts(definition);
      const continued =
        (incomingCounts.get(definitionNode.child) ?? 0) === 1
          ? getProcessed(definitionNode.child)
          : processed;
      return [
        { title: "PROCESSED", value: processed, isPercentage: false },
        {
          title: "CONTINUED",
          value: showPercentage
            ? toPercentage(continued, processed)
            : continued,
          isPercentage: showPercentage,
        },
      ];
    }
    case JourneyNodeType.SegmentSplitNode: {
      const processed = getProcessed(definitionNode.id);
      const incomingCounts = buildIncomingEdgeCounts(definition);
      const [trueCount = null, falseCount = null] = resolveBranchCounts(
        processed,
        [definitionNode.variant.trueChild, definitionNode.variant.falseChild],
        incomingCounts,
        getProcessed,
      );
      return [
        { title: "PROCESSED", value: processed, isPercentage: false },
        {
          title: "TRUE",
          value: formatBranchValue(trueCount, processed, showPercentage),
          isPercentage: showPercentage,
        },
        {
          title: "FALSE",
          value: formatBranchValue(falseCount, processed, showPercentage),
          isPercentage: showPercentage,
        },
      ];
    }
    case JourneyNodeType.WaitForNode: {
      const processed = getProcessed(definitionNode.id);
      const incomingCounts = buildIncomingEdgeCounts(definition);
      const branchChildIds = [
        ...definitionNode.segmentChildren.map((c) => c.id),
        definitionNode.timeoutChild,
      ];
      const branchCounts = resolveBranchCounts(
        processed,
        branchChildIds,
        incomingCounts,
        getProcessed,
      );
      const matchedBranchCounts = branchCounts.slice(
        0,
        definitionNode.segmentChildren.length,
      );
      const matchedCount = matchedBranchCounts.some((c) => c === null)
        ? null
        : matchedBranchCounts.reduce<number>((sum, c) => sum + (c ?? 0), 0);
      const timedOutCount =
        branchCounts[definitionNode.segmentChildren.length] ?? null;
      return [
        { title: "PROCESSED", value: processed, isPercentage: false },
        {
          title: "MATCHED",
          value: formatBranchValue(matchedCount, processed, showPercentage),
          isPercentage: showPercentage,
        },
        {
          title: "TIMED OUT",
          value: formatBranchValue(timedOutCount, processed, showPercentage),
          isPercentage: showPercentage,
        },
      ];
    }
    case JourneyNodeType.RandomCohortNode: {
      const processed = getProcessed(definitionNode.id);
      const incomingCounts = buildIncomingEdgeCounts(definition);
      const branchCounts = resolveBranchCounts(
        processed,
        definitionNode.children.map((c) => c.id),
        incomingCounts,
        getProcessed,
      );
      return [
        { title: "PROCESSED", value: processed, isPercentage: false },
        ...definitionNode.children.map((child, idx) => {
          const branchCount = branchCounts[idx] ?? null;
          const label = (child.name.trim() || `Cohort ${idx + 1}`).toUpperCase();
          return {
            title: label,
            value: formatBranchValue(branchCount, processed, showPercentage),
            isPercentage: showPercentage,
          };
        }),
      ];
    }
    case JourneyNodeType.RateLimitNode: {
      const processed = getProcessed(definitionNode.id);
      return [{ title: "PROCESSED", value: processed, isPercentage: false }];
    }
    default:
      assertUnreachable(definitionNode);
  }
}

export function JourneyNode({ id, data }: NodeProps<JourneyUiNodeDefinition>) {
  const path = useRouter();
  const theme = useTheme();
  const { journeySelectedNodeId: selectedNodeId, setSelectedNodeId } =
    useAppStorePick(["journeySelectedNodeId", "setSelectedNodeId"]);
  const { data: segmentsResult } = useSegmentsQuery({
    resourceType: "Declarative",
  });
  const { data: messagesResult } = useMessageTemplatesQuery({
    resourceType: "Declarative",
  });

  // State for date range and display mode using DateRangeSelector
  const [dateRangeValue, setDateRangeValue] = useState<DateRangeValue>(() => {
    const endDate = new Date();
    const startDate = subMinutes(endDate, 7 * 24 * 60); // Last 7 days
    return {
      startDate,
      endDate,
      selectedTimeOption: TimeOptionId.LastSevenDays,
    };
  });
  const [displayMode, setDisplayMode] = useState<"absolute" | "percentage">(
    "absolute",
  );
  const [isHovered, setIsHovered] = useState(false);
  const hoverTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimeoutRef.current) {
        clearTimeout(hoverTimeoutRef.current);
      }
    };
  }, []);

  const handleMouseEnter = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
      hoverTimeoutRef.current = null;
    }
    setIsHovered(true);
  }, []);

  const handleMouseLeave = useCallback(() => {
    if (hoverTimeoutRef.current) {
      clearTimeout(hoverTimeoutRef.current);
    }
    hoverTimeoutRef.current = setTimeout(() => {
      // Keep stats open while a DateRangeSelector popover/menu is open
      const hasOpenDateMenu = Boolean(
        document.querySelector(
          `.${JOURNEY_EDITOR_CLICKAWAY_EXEMPT_CLASS}.MuiPopover-root, .${JOURNEY_EDITOR_CLICKAWAY_EXEMPT_CLASS} .MuiMenu-paper`,
        ),
      );
      if (!hasOpenDateMenu) {
        setIsHovered(false);
      }
    }, 250);
  }, []);

  const journeyId =
    typeof path.query.id === "string" ? path.query.id : undefined;
  const config = useMemo(
    () => journNodeTypeToConfig(data.nodeTypeProps),
    [data.nodeTypeProps],
  );
  const clickInsideHandler = useCallback(() => {
    setSelectedNodeId(id);
  }, [id, setSelectedNodeId]);

  const { data: journeyData } = useJourneyQuery(journeyId);
  const definitionNode = useMemo<JourneyDefinitionNode | null>(() => {
    const definition = journeyData?.definition;
    if (!definition) {
      return null;
    }
    if (id === AdditionalJourneyNodeType.EntryUiNode) {
      return definition.entryNode;
    }
    if (id === JourneyNodeType.ExitNode) {
      return definition.exitNode;
    }
    return definition.nodes.find((n) => n.id === id) ?? null;
  }, [journeyData, id]);

  const isSelected = selectedNodeId === id;
  const hasPublishedStats = definitionNode !== null;
  const areStatsEnabled = (isSelected || isHovered) && hasPublishedStats;

  // New journey stats query
  const { data: journeyStatsData, isLoading: isStatsLoading } =
    useJourneyStatsQueryV2(
      {
        journeyId: typeof journeyId === "string" ? journeyId : "",
        startDate: dateRangeValue.startDate.toISOString(),
        endDate: dateRangeValue.endDate.toISOString(),
      },
      {
        enabled: areStatsEnabled,
        placeholderData: (previousData) => previousData,
      },
    );

  const clickOutsideHandler = useCallback(
    (event: MouseEvent | TouchEvent) => {
      // Clicking on another node should not trigger the node editor to close.
      if (!isSelected) {
        return;
      }

      const insideReactFlowRenderer = event
        .composedPath()
        .some(
          (el) =>
            el instanceof HTMLElement &&
            el.classList.contains("react-flow__renderer"),
        );

      const insideJourneyNodeFooter = event
        .composedPath()
        .some(
          (el) =>
            el instanceof HTMLElement &&
            el.classList.contains(JOURNEY_EDITOR_CLICKAWAY_EXEMPT_CLASS),
        );

      if (!insideReactFlowRenderer || insideJourneyNodeFooter) {
        return;
      }
      setSelectedNodeId(null);
    },
    [isSelected, setSelectedNodeId],
  );
  const isComplete = useMemo(
    () =>
      isNodeComplete(data.nodeTypeProps, {
        segments: segmentsResult?.segments ?? [],
        messages: messagesResult ?? [],
      }),
    [data.nodeTypeProps, messagesResult, segmentsResult],
  );

  // Process the journey stats data for any published node type
  const metricCards = useMemo<MetricCardData[] | null>(() => {
    const definition = journeyData?.definition;
    if (!areStatsEnabled || !definition || !definitionNode) {
      return null;
    }

    return buildMetricCards({
      definition,
      definitionNode,
      allNodeStats: journeyStatsData?.nodeStats ?? {},
      showPercentage: displayMode === "percentage",
    });
  }, [
    areStatsEnabled,
    journeyData,
    definitionNode,
    journeyStatsData,
    displayMode,
  ]);

  const borderColor: string =
    isSelected || (isHovered && hasPublishedStats)
      ? theme.palette.blue[200]
      : theme.palette.grey[200];

  const body = !isComplete ? (
    <Stack direction="row">
      <Box
        sx={{
          paddingLeft: 1,
          paddingRight: 1,
          backgroundColor: theme.palette.warning.postIt,
          color: theme.palette.warning.postItContrastText,
          borderRadius: 1,
        }}
      >
        You still have work to do
      </Box>
      <Box sx={{ flex: 1 }} />
    </Stack>
  ) : (
    config.body
  );

  const isStatsOpen = metricCards !== null;

  const mainContent = (
    <Box
      onClick={clickInsideHandler}
      sx={{
        width: JOURNEY_NODE_WIDTH,
        display: "flex",
        flexDirection: "row",
        backgroundColor: "white",
        justifyItems: "stretch",
        cursor: "pointer",
        borderStyle: "solid",
        borderRadius,
        borderBottomLeftRadius: isStatsOpen ? 0 : borderRadius,
        borderBottomRightRadius: isStatsOpen ? 0 : borderRadius,
        borderColor,
        borderWidth: 2,
      }}
    >
      <Box
        sx={{
          backgroundColor: config.sidebarColor,
          width: 5,
          borderTopLeftRadius: borderRadius,
          borderBottomLeftRadius: isStatsOpen ? 0 : borderRadius,
          borderWidth: "1px 0 1px 1px",
          borderColor,
        }}
      />
      <Stack direction="column" spacing={1} sx={{ padding: 2, width: "100%" }}>
        <Stack direction="row" spacing={1} alignItems="center">
          <config.icon />
          <Typography
            variant="h5"
            sx={{
              height: "1.5rem",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {config.title}
          </Typography>
        </Stack>
        {body}
      </Stack>
    </Box>
  );

  const clickAwayMain = isSelected ? (
    <ClickAwayListener onClickAway={clickOutsideHandler}>
      {mainContent}
    </ClickAwayListener>
  ) : (
    mainContent
  );

  const contents = (
    <Stack
      id={`journey-node-${id}`}
      data-stats-open={isStatsOpen ? "true" : "false"}
      direction="column"
      justifyContent="top"
      className="nodrag"
      onMouseEnter={hasPublishedStats ? handleMouseEnter : undefined}
      onMouseLeave={hasPublishedStats ? handleMouseLeave : undefined}
      sx={{
        position: "relative",
        zIndex: isStatsOpen ? 20 : undefined,
      }}
    >
      {clickAwayMain}
      <Stack
        className={JOURNEY_EDITOR_CLICKAWAY_EXEMPT_CLASS}
        direction="column"
        onClick={(e) => e.stopPropagation()}
        sx={{
          position: "absolute",
          top: "calc(100% - 2px)",
          left: 0,
          padding: isStatsOpen ? 1 : 0,
          backgroundColor: "white",
          borderStyle: "solid",
          width: JOURNEY_NODE_WIDTH,
          borderBottomLeftRadius: 8,
          borderBottomRightRadius: 8,
          borderColor,
          borderWidth: "0 2px 2px 2px",
          opacity: isStatsOpen ? 1 : 0,
          visibility: isStatsOpen ? "visible" : "hidden",
          pointerEvents: isStatsOpen ? "auto" : "none",
          boxShadow: isStatsOpen
            ? "0 8px 20px rgba(15, 23, 42, 0.14)"
            : undefined,
          transition: "opacity .15s ease",
        }}
      >
        {metricCards ? (
          <>
            {/* Metric Cards Row */}
            <Box
              sx={{
                display: "flex",
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 0.5,
                mb: 1,
              }}
            >
              {metricCards.map((card, idx) => (
                <SmallMetricCard
                  key={`${card.title}-${idx}`}
                  title={card.title}
                  value={card.value}
                  isLoading={isStatsLoading}
                  isPercentage={card.isPercentage}
                />
              ))}
            </Box>

            {/* Date Range Selector */}
            <DateRangeSelector
              value={dateRangeValue}
              onChange={setDateRangeValue}
              sx={{ width: "100%", mb: 0.5 }}
            />

            {/* Display Mode Toggle */}
            <FormControlLabel
              control={
                <Switch
                  checked={displayMode === "percentage"}
                  onChange={(e) =>
                    setDisplayMode(e.target.checked ? "percentage" : "absolute")
                  }
                  size="small"
                />
              }
              label="Show %"
              sx={{
                m: 0,
                "& .MuiFormControlLabel-label": {
                  fontSize: "0.7rem",
                },
              }}
            />
          </>
        ) : null}
      </Stack>
    </Stack>
  );

  return (
    <>
      {!config.disableTopHandle && (
        <Handle
          type="target"
          position={Position.Top}
          id="top"
          className={styles.handle}
        />
      )}
      {contents}
      {!config.disableBottomHandle && (
        <Handle
          type="source"
          id="bottom"
          position={Position.Bottom}
          className={styles.handle}
        />
      )}
    </>
  );
}
