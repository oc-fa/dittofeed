import { GetServerSideProps } from "next";

import { DEFAULT_USER_GUIDE_SLUG } from "../../lib/userGuideLoader";

export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: {
    destination: `/user-guide/${DEFAULT_USER_GUIDE_SLUG}`,
    permanent: false,
  },
});

export default function UserGuideIndexPage() {
  return null;
}
