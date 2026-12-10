import { GetServerSideProps } from "next";

import ApiReferenceView from "../../components/apiReference/apiReferenceView";
import DashboardContent from "../../components/dashboardContent";
import { addInitialStateToProps } from "../../lib/addInitialStateToProps";
import {
  getApiReferenceEndpoint,
  getApiReferenceNavItems,
} from "../../lib/apiReferenceLoader";
import {
  ApiReferenceEndpoint,
  ApiReferenceNavItem,
} from "../../lib/apiReferenceTypes";
import { requestContext } from "../../lib/requestContext";
import { PropsWithInitialState } from "../../lib/types";

interface ApiReferencePageProps {
  endpoint: ApiReferenceEndpoint;
  navItems: ApiReferenceNavItem[];
}

export const getServerSideProps: GetServerSideProps<
  PropsWithInitialState<ApiReferencePageProps>
> = requestContext(async (ctx, dfContext) => {
  const slugParam = ctx.params?.slug;
  const slug = Array.isArray(slugParam)
    ? slugParam.join("/")
    : slugParam ?? "";

  const endpoint = getApiReferenceEndpoint(slug);
  if (!endpoint) {
    return {
      notFound: true,
    };
  }

  return {
    props: addInitialStateToProps({
      props: {
        endpoint,
        navItems: getApiReferenceNavItems(),
      },
      dfContext,
    }),
  };
});

export default function ApiReferenceSlugPage({
  endpoint,
  navItems,
}: ApiReferencePageProps) {
  return (
    <DashboardContent>
      <ApiReferenceView endpoint={endpoint} navItems={navItems} />
    </DashboardContent>
  );
}
