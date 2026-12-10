import { GetServerSideProps } from "next";

import DashboardContent from "../../components/dashboardContent";
import UserGuideView from "../../components/userGuide/userGuideView";
import { addInitialStateToProps } from "../../lib/addInitialStateToProps";
import { requestContext } from "../../lib/requestContext";
import { PropsWithInitialState } from "../../lib/types";
import {
  getUserGuideNavTree,
  getUserGuideNeighbors,
  getUserGuidePage,
  getUserGuideTotalPages,
} from "../../lib/userGuideLoader";
import {
  UserGuideNavNode,
  UserGuideNeighbor,
  UserGuidePage,
} from "../../lib/userGuideTypes";

interface UserGuideSlugPageProps {
  page: UserGuidePage;
  navTree: UserGuideNavNode[];
  totalPages: number;
  prev: UserGuideNeighbor | null;
  next: UserGuideNeighbor | null;
}

export const getServerSideProps: GetServerSideProps<
  PropsWithInitialState<UserGuideSlugPageProps>
> = requestContext(async (ctx, dfContext) => {
  const slugParam = ctx.params?.slug;
  const slug = Array.isArray(slugParam)
    ? slugParam.join("/")
    : slugParam ?? "";

  const page = getUserGuidePage(slug);
  if (!page) {
    return {
      notFound: true,
    };
  }

  const { prev, next } = getUserGuideNeighbors(slug);

  return {
    props: addInitialStateToProps({
      props: {
        page,
        navTree: getUserGuideNavTree(),
        totalPages: getUserGuideTotalPages(),
        prev,
        next,
      },
      dfContext,
    }),
  };
});

export default function UserGuideSlugPage({
  page,
  navTree,
  totalPages,
  prev,
  next,
}: UserGuideSlugPageProps) {
  return (
    <DashboardContent>
      <UserGuideView
        page={page}
        navTree={navTree}
        totalPages={totalPages}
        prev={prev}
        next={next}
      />
    </DashboardContent>
  );
}
