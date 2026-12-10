import { Box, Stack, Typography } from "@mui/material";
import { GetServerSideProps } from "next";

import { AnalysisChart } from "../../components/analysisChart";
import DashboardContent from "../../components/dashboardContent";
import UserGuideLink from "../../components/userGuide/userGuideLink";
import { addInitialStateToProps } from "../../lib/addInitialStateToProps";
import { requestContext } from "../../lib/requestContext";
import { PropsWithInitialState } from "../../lib/types";

export const getServerSideProps: GetServerSideProps<PropsWithInitialState> =
  requestContext(async (ctx, dfContext) => {
    return {
      props: addInitialStateToProps({
        serverInitialState: {},
        props: {},
        dfContext,
      }),
    };
  });

export default function AnalysisOverviewPage() {
  return (
    <DashboardContent>
      <Stack
        spacing={1}
        sx={{ width: "100%", height: "100%", pl: 2, pr: 2, pt: 1.5 }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Typography variant="h4">Analysis</Typography>
          <UserGuideLink slug="introduction" label="Workspace Guide" />
        </Stack>
        <Box sx={{ width: "100%", flex: 1, minHeight: 0 }}>
          <AnalysisChart />
        </Box>
      </Stack>
    </DashboardContent>
  );
}
