import { GetServerSideProps } from "next";

import { DEFAULT_API_REFERENCE_SLUG } from "../../lib/apiReferenceLoader";

export const getServerSideProps: GetServerSideProps = async () => ({
  redirect: {
    destination: `/api-reference/${DEFAULT_API_REFERENCE_SLUG}`,
    permanent: false,
  },
});

export default function ApiReferenceIndexPage() {
  return null;
}
