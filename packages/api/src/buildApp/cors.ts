import fastifyCors from "@fastify/cors";
import backendConfig from "backend-lib/src/config";
import { FastifyInstance } from "fastify";
import fp from "fastify-plugin";

// eslint-disable-next-line @typescript-eslint/require-await
// Using fastify-plugin to ensure it is installed globally
const cors = fp(async (fastify: FastifyInstance) => {
  await fastify.register(fastifyCors, {
    delegator: (req, callback) => {
      const url = req.url ?? "";
      // Public SDK ingestion endpoints (identify/track/page/screen/batch/group) allow browser origins
      if (url.startsWith("/api/public/apps")) {
        callback(null, {
          origin: "*",
          methods: ["GET", "POST", "OPTIONS"],
          allowedHeaders: "*",
          exposedHeaders: ["Content-Disposition"],
        });
        return;
      }

      const { allowedOrigins, dashboardUrl } = backendConfig();
      const allowedSet = new Set(
        [...allowedOrigins, dashboardUrl]
          .map((o) => o.trim().replace(/\/+$/, ""))
          .filter(Boolean),
      );
      const requestOrigin = req.headers.origin?.replace(/\/+$/, "");

      if (!requestOrigin || allowedSet.has("*") || allowedSet.has(requestOrigin)) {
        callback(null, {
          origin: requestOrigin || true,
          credentials: true,
          methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
          allowedHeaders: [
            "Content-Type",
            "Authorization",
            "X-Requested-With",
            "df-workspace-id",
            "df-segment-id",
            "df-subscription-group-id",
            "df-manual-segment-append",
          ],
          exposedHeaders: ["Content-Disposition"],
        });
        return;
      }

      callback(null, {
        origin: false,
      });
    },
  });
});
export default cors;
