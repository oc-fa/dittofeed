import { TypeBoxTypeProvider } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import {
  getEmailWarmupStatus,
  resetEmailWarmupCounters,
  upsertEmailWarmupConfig,
} from "backend-lib/src/emailWarmup";
import {
  createEmailProviderAccount,
  deleteEmailProviderAccount,
  listEmailProviderAccounts,
  updateEmailProviderAccount,
} from "backend-lib/src/messaging/email";
import { FastifyInstance } from "fastify";
import {
  CreateEmailChannelRequest,
  EmailChannelSummary,
  EmailWarmupStatusResponse,
  UpdateEmailChannelRequest,
  UpsertEmailWarmupConfigRequest,
} from "isomorphic-lib/src/emailWarmupTypes";
import { BadRequestResponse, EmptyResponse } from "isomorphic-lib/src/types";

// eslint-disable-next-line @typescript-eslint/require-await
export default async function emailChannelsController(
  fastify: FastifyInstance,
) {
  fastify.withTypeProvider<TypeBoxTypeProvider>().get(
    "/",
    {
      schema: {
        description:
          "List all outbound email channels configured for a workspace.",
        tags: ["Email Channels"],
        querystring: Type.Object({
          workspaceId: Type.String(),
        }),
        response: {
          200: Type.Object({
            channels: Type.Array(EmailChannelSummary),
          }),
        },
      },
    },
    async (request, reply) => {
      const channels = await listEmailProviderAccounts({
        workspaceId: request.query.workspaceId,
      });
      return reply.status(200).send({ channels });
    },
  );

  fastify.withTypeProvider<TypeBoxTypeProvider>().post(
    "/",
    {
      schema: {
        description:
          "Create a new outbound email provider account in a workspace (supports multiple accounts of the same provider).",
        tags: ["Email Channels"],
        body: CreateEmailChannelRequest,
        response: {
          201: Type.Object({ channel: EmailChannelSummary }),
          400: BadRequestResponse,
          409: BadRequestResponse,
        },
      },
    },
    async (request, reply) => {
      const result = await createEmailProviderAccount(request.body);
      if (result.isErr()) {
        const status = result.error.type === "DuplicateName" ? 409 : 400;
        return reply.status(status).send({ message: result.error.message });
      }
      return reply.status(201).send({ channel: result.value });
    },
  );

  fastify.withTypeProvider<TypeBoxTypeProvider>().put(
    "/:id",
    {
      schema: {
        description: "Update an outbound email provider account.",
        tags: ["Email Channels"],
        params: Type.Object({
          id: Type.String(),
        }),
        body: UpdateEmailChannelRequest,
        response: {
          200: Type.Object({ channel: EmailChannelSummary }),
          404: BadRequestResponse,
          409: BadRequestResponse,
        },
      },
    },
    async (request, reply) => {
      const result = await updateEmailProviderAccount({
        ...request.body,
        id: request.params.id,
      });
      if (result.isErr()) {
        const status = result.error.type === "DuplicateName" ? 409 : 404;
        return reply.status(status).send({ message: result.error.message });
      }
      return reply.status(200).send({ channel: result.value });
    },
  );

  fastify.withTypeProvider<TypeBoxTypeProvider>().delete(
    "/:id",
    {
      schema: {
        description: "Delete an outbound email provider account.",
        tags: ["Email Channels"],
        params: Type.Object({
          id: Type.String(),
        }),
        querystring: Type.Object({
          workspaceId: Type.String(),
        }),
        response: {
          204: EmptyResponse,
          404: BadRequestResponse,
        },
      },
    },
    async (request, reply) => {
      const result = await deleteEmailProviderAccount({
        workspaceId: request.query.workspaceId,
        id: request.params.id,
      });
      if (result.isErr()) {
        return reply.status(404).send({ message: result.error.message });
      }
      return reply.status(204).send();
    },
  );

  fastify.withTypeProvider<TypeBoxTypeProvider>().get(
    "/:id/warmup",
    {
      schema: {
        description:
          "Get IP warming configuration, live UTC daily/hourly progress, and Days 1-30 counts for an outbound email channel.",
        tags: ["Email Channels"],
        params: Type.Object({
          id: Type.String(),
        }),
        querystring: Type.Object({
          workspaceId: Type.String(),
        }),
        response: {
          200: EmailWarmupStatusResponse,
          404: BadRequestResponse,
        },
      },
    },
    async (request, reply) => {
      const status = await getEmailWarmupStatus({
        workspaceId: request.query.workspaceId,
        emailProviderId: request.params.id,
      });
      if (!status) {
        return reply.status(404).send({
          message: "Email channel not found in this workspace.",
        });
      }
      return reply.status(200).send(status);
    },
  );

  fastify.withTypeProvider<TypeBoxTypeProvider>().put(
    "/:id/warmup",
    {
      schema: {
        description:
          "Save IP warming configuration and per-domain Day 1-30 schedules for an outbound email channel.",
        tags: ["Email Channels"],
        params: Type.Object({
          id: Type.String(),
        }),
        body: UpsertEmailWarmupConfigRequest,
        response: {
          200: EmailWarmupStatusResponse,
          404: BadRequestResponse,
        },
      },
    },
    async (request, reply) => {
      const saved = await upsertEmailWarmupConfig({
        emailProviderId: request.params.id,
        request: request.body,
      });
      if (!saved) {
        return reply.status(404).send({
          message: "Email channel not found in this workspace.",
        });
      }
      const status = await getEmailWarmupStatus({
        workspaceId: request.body.workspaceId,
        emailProviderId: request.params.id,
      });
      if (!status) {
        return reply.status(404).send({
          message: "Email channel not found in this workspace.",
        });
      }
      return reply.status(200).send(status);
    },
  );

  fastify.withTypeProvider<TypeBoxTypeProvider>().post(
    "/:id/warmup/reset",
    {
      schema: {
        description:
          "Reset all tracked warmup send/deferred counters for an outbound email channel.",
        tags: ["Email Channels"],
        params: Type.Object({
          id: Type.String(),
        }),
        body: Type.Object({
          workspaceId: Type.String(),
        }),
        response: {
          200: EmailWarmupStatusResponse,
          404: BadRequestResponse,
        },
      },
    },
    async (request, reply) => {
      await resetEmailWarmupCounters({
        workspaceId: request.body.workspaceId,
        emailProviderId: request.params.id,
      });
      const status = await getEmailWarmupStatus({
        workspaceId: request.body.workspaceId,
        emailProviderId: request.params.id,
      });
      if (!status) {
        return reply.status(404).send({
          message: "Email channel not found in this workspace.",
        });
      }
      return reply.status(200).send(status);
    },
  );
}
