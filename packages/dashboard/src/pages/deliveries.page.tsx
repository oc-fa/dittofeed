import { Box, Stack, Typography } from "@mui/material";
import { GetServerSideProps } from "next";

import DashboardContent from "../components/dashboardContent";
import UserGuideLink from "../components/userGuide/userGuideLink";
import {
  DEFAULT_DELIVERIES_TABLE_V2_PROPS,
  DeliveriesTableV2,
} from "../components/deliveriesTableV2";
import { addInitialStateToProps } from "../lib/addInitialStateToProps";
import { requestContext } from "../lib/requestContext";
import { PropsWithInitialState } from "../lib/types";

export const getServerSideProps: GetServerSideProps<PropsWithInitialState> =
  requestContext(async (_ctx, dfContext) => {
    return {
      props: addInitialStateToProps({
        props: {},
        dfContext,
      }),
    };
  });

export default function DeliveriesPage() {
  return (
    <DashboardContent>
      <Stack
        spacing={1}
        sx={{ width: "100%", pr: 2, pl: 2, pt: 1.5, height: "100%" }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Typography variant="h4">Deliveries</Typography>
          <UserGuideLink slug="templates" label="Messaging Guide" />
        </Stack>
        <Box sx={{ width: "100%", flex: 1, minHeight: 0 }}>
          <DeliveriesTableV2 {...DEFAULT_DELIVERIES_TABLE_V2_PROPS} />
        </Box>
      </Stack>
    </DashboardContent>
  );
}
