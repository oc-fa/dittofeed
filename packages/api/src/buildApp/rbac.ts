import logger from "backend-lib/src/logger";
import { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { Role, RoleEnum } from "isomorphic-lib/src/types";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// POST endpoints under /api that are read-only queries (allowed for Viewer)
const READ_ONLY_POST_PREFIXES = [
  "/api/users",
  "/api/deliveries",
  "/api/events",
  "/api/analysis",
];

function getRequiredRoles(method: string, rawUrl: string): Role[] | null {
  const path = rawUrl.split("?")[0] ?? rawUrl;

  // Webhooks are authenticated via provider signatures, not user roles
  if (path.startsWith("/api/webhooks")) {
    return null;
  }

  // Permissions & role management
  if (path.startsWith("/api/permissions")) {
    return READ_METHODS.has(method)
      ? [RoleEnum.Admin, RoleEnum.WorkspaceManager]
      : [RoleEnum.Admin];
  }

  // Admin API keys
  if (path.startsWith("/api/admin-keys")) {
    return [RoleEnum.Admin];
  }

  // Secrets CRUD (including GET which returns secret values)
  if (path.startsWith("/api/secrets")) {
    return [RoleEnum.Admin, RoleEnum.WorkspaceManager];
  }

  // Settings, email channels, integrations mutations
  if (
    !READ_METHODS.has(method) &&
    (path.startsWith("/api/settings") ||
      path.startsWith("/api/email-channels") ||
      path.startsWith("/api/integrations"))
  ) {
    return [RoleEnum.Admin, RoleEnum.WorkspaceManager];
  }

  // Allow all other read-only GET/HEAD/OPTIONS requests for any workspace member
  if (READ_METHODS.has(method)) {
    return null;
  }

  // Allow read-only POST search endpoints (except explicit delete/mutation subpaths)
  if (
    method === "POST" &&
    READ_ONLY_POST_PREFIXES.some(
      (prefix) => path === prefix || path === `${prefix}/count`,
    )
  ) {
    return null;
  }

  // All other mutating operations require Author or higher
  return [RoleEnum.Admin, RoleEnum.WorkspaceManager, RoleEnum.Author];
}

export function requireRoles(allowedRoles: Role[]) {
  const allowedSet = new Set<Role>(allowedRoles);
  return async (request: FastifyRequest, reply: FastifyReply) => {
    const workspace = request.requestContext.get("workspace");
    const memberRoles = request.requestContext.get("memberRoles");

    if (!workspace || !memberRoles) {
      return reply.status(403).send({ message: "Forbidden" });
    }

    const activeRoles = memberRoles
      .filter((r) => r.workspaceId === workspace.id)
      .map((r) => r.role);

    const hasRole = activeRoles.some((role) => allowedSet.has(role));
    if (!hasRole) {
      logger().warn(
        {
          workspaceId: workspace.id,
          method: request.method,
          url: request.url,
          activeRoles,
          allowedRoles,
        },
        "RBAC authorization denied",
      );
      return reply.status(403).send({ message: "Insufficient permissions." });
    }
    return undefined;
  };
}

// eslint-disable-next-line @typescript-eslint/require-await
const rbac = fp(async (fastify: FastifyInstance) => {
  fastify.addHook("preHandler", async (request, reply) => {
    const required = getRequiredRoles(request.method, request.url);
    if (!required) {
      return;
    }
    await requireRoles(required)(request, reply);
  });
});

export default rbac;
