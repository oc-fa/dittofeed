import { Box, Stack, Typography } from "@mui/material";
import { toBroadcastResource } from "backend-lib/src/broadcasts";
import { db } from "backend-lib/src/db";
import * as schema from "backend-lib/src/db/schema";
import { toJourneyResource } from "backend-lib/src/journeys";
import { findMessageTemplates } from "backend-lib/src/messaging";
import { eq } from "drizzle-orm";
import { CompletionStatus } from "isomorphic-lib/src/types";
import { GetServerSideProps } from "next";
import React from "react";

import DashboardContent from "../components/dashboardContent";
import { UserEventsTable } from "../components/userEventsTable";
import UserGuideLink from "../components/userGuide/userGuideLink";
import { addInitialStateToProps } from "../lib/addInitialStateToProps";
import { requestContext } from "../lib/requestContext";
import { PreloadedState, PropsWithInitialState } from "../lib/types";

export const getServerSideProps: GetServerSideProps<PropsWithInitialState> =
  requestContext(async (ctx, dfContext) => {
    const [messageTemplates, broadcasts, journeys] = await Promise.all([
      findMessageTemplates({
        workspaceId: dfContext.workspace.id,
      }),
      db().query.broadcast.findMany({
        where: eq(schema.broadcast.workspaceId, dfContext.workspace.id),
      }),
      db().query.journey.findMany({
        where: eq(schema.journey.workspaceId, dfContext.workspace.id),
      }),
    ]);
    const serverInitialState: PreloadedState = {
      messages: {
        type: CompletionStatus.Successful,
        value: messageTemplates,
      },
      broadcasts: broadcasts.map(toBroadcastResource),
      journeys: {
        type: CompletionStatus.Successful,
        value: journeys.flatMap((j) => toJourneyResource(j).unwrapOr([])),
      },
    };
    return {
      props: addInitialStateToProps({
        serverInitialState,
        props: {},
        dfContext,
      }),
    };
  });

export default function Events() {
  return (
    <DashboardContent>
      <Stack
        direction="column"
        spacing={1.5}
        sx={{ width: "100%", height: "100%", padding: 3 }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Typography variant="h4">Events</Typography>
          <UserGuideLink
            slug="user-property-types/performed"
            label="Events Guide"
          />
        </Stack>
        <Box sx={{ width: "100%", flex: 1, minHeight: 0 }}>
          <UserEventsTable />
        </Box>
      </Stack>
    </DashboardContent>
  );
}
