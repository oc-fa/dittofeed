import { GetServerSideProps } from "next";
import React from "react";

import DashboardContent from "../components/dashboardContent";
import EmailChannelsView from "../components/emailChannels/emailChannelsView";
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

export default function EmailChannelsPage() {
  return (
    <DashboardContent>
      <EmailChannelsView />
    </DashboardContent>
  );
}
