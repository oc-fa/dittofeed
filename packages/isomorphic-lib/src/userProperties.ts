import { err, ok, Result } from "neverthrow";

import {
  jsonParseSafe,
  schemaValidateWithErr,
} from "./resultHandling/schemaValidation";
import {
  FileUserPropertyDefinition,
  InternalEventType,
  JSONValue,
  PerformedManyValueItem,
  PerformedUserPropertyDefinition,
  UserPropertyDefinition,
  UserPropertyDefinitionType,
} from "./types";

function processUserProperty(
  definition: UserPropertyDefinition,
  value: JSONValue,
): Result<JSONValue, Error> {
  switch (definition.type) {
    case UserPropertyDefinitionType.File: {
      if (typeof value !== "object") {
        return err(new Error("file user property value is not an object"));
      }
      return ok({ ...value, name: definition.name });
    }
    case UserPropertyDefinitionType.PerformedMany: {
      let parsedValue: JSONValue;
      // deprecated format for performedmany events
      if (typeof value === "string") {
        const jsonParsedValue = jsonParseSafe(value);
        if (jsonParsedValue.isErr()) {
          return err(jsonParsedValue.error);
        }
        parsedValue = jsonParsedValue.value;
      } else {
        // new format for performedmany user properties
        parsedValue = value;
      }

      if (!(parsedValue instanceof Array)) {
        return err(
          new Error("performed many json parsed value is not an array"),
        );
      }

      return ok(
        parsedValue.flatMap((item) => {
          const result = schemaValidateWithErr(item, PerformedManyValueItem);
          if (result.isErr()) {
            return [];
          }
          const parsedProperties = jsonParseSafe(result.value.properties);
          if (parsedProperties.isErr()) {
            return [];
          }
          return {
            ...result.value,
            properties: parsedProperties.value,
          };
        }),
      );
    }
  }
  return ok(value);
}

export function parseUserProperty(
  definition: UserPropertyDefinition,
  value: string,
): Result<JSONValue, Error> {
  const parsed = jsonParseSafe(value);
  if (parsed.isErr()) {
    return ok(value);
  }
  const processed = processUserProperty(definition, parsed.value);
  if (processed.isErr()) {
    return err(processed.error);
  }
  return ok(processed.value);
}

export function fileUserPropertyToPerformed({
  userProperty,
}: {
  userProperty: FileUserPropertyDefinition;
}): PerformedUserPropertyDefinition {
  const path = `$.${InternalEventType.AttachedFiles}["${userProperty.name}"]`;
  return {
    type: UserPropertyDefinitionType.Performed,
    id: userProperty.id,
    skipReCompute: userProperty.skipReCompute,
    event: "*",
    path,
  };
}

function inferExampleFromKey(rawKey: string): JSONValue {
  const key = rawKey
    .replace(/^\$\.?/, "")
    .replace(/\[[^\]]*\]/g, "")
    .split(".")
    .filter(Boolean)
    .pop()
    ?.trim() ?? rawKey.trim();

  const lower = key.toLowerCase();

  if (!lower) return "exampleValue";
  if (lower.includes("email")) return "user@example.com";
  if (lower.includes("phone") || lower.includes("mobile") || lower.includes("sms")) {
    return "+15551234567";
  }
  if (
    lower.includes("timezone") ||
    lower.includes("timzone") ||
    lower === "tz" ||
    lower.endsWith("_tz")
  ) {
    return "America/New_York";
  }
  if (lower === "firstname" || lower === "first_name" || lower === "fname") {
    return "Alex";
  }
  if (lower === "lastname" || lower === "last_name" || lower === "lname") {
    return "Rivera";
  }
  if (lower === "name" || lower === "fullname" || lower === "full_name") {
    return "Alex Rivera";
  }
  if (lower.includes("city")) return "New York";
  if (lower === "state" || lower === "region" || lower === "province") {
    return "NY";
  }
  if (lower.includes("country")) return "US";
  if (lower.includes("zip") || lower.includes("postal")) return "10001";
  if (lower.includes("lang") || lower.includes("locale")) return "en-US";
  if (
    lower.includes("url") ||
    lower.includes("website") ||
    lower.includes("link") ||
    lower.includes("avatar")
  ) {
    return "https://example.com";
  }
  if (
    lower.includes("date") ||
    lower.includes("timestamp") ||
    lower.endsWith("at") ||
    lower.endsWith("_at")
  ) {
    return "2026-01-01T00:00:00.000Z";
  }
  if (
    lower.startsWith("is_") ||
    lower.startsWith("has_") ||
    /^is[A-Z]/.test(key) ||
    /^has[A-Z]/.test(key) ||
    lower === "enabled" ||
    lower === "active" ||
    lower === "verified" ||
    lower === "subscribed"
  ) {
    return true;
  }
  if (
    lower.includes("count") ||
    lower.includes("amount") ||
    lower.includes("price") ||
    lower.includes("total") ||
    lower.includes("score") ||
    lower.includes("balance") ||
    lower === "age"
  ) {
    return 100;
  }
  if (lower.includes("plan") || lower.includes("tier")) return "pro";
  if (lower.includes("company") || lower.includes("org")) return "Acme Corp";
  if (lower.endsWith("id") || lower.endsWith("_id")) return "example-id-123";

  return `example_${key.replace(/\s+/g, "_")}`;
}

export function generateUserPropertyExampleValue({
  name,
  definition,
}: {
  name: string;
  definition: UserPropertyDefinition;
}): string {
  switch (definition.type) {
    case UserPropertyDefinitionType.Id:
      return JSON.stringify("user-12345");
    case UserPropertyDefinitionType.AnonymousId:
      return JSON.stringify("anon-12345");
    case UserPropertyDefinitionType.File:
      return JSON.stringify(
        {
          name: definition.name || name || "document.pdf",
          mimeType: "application/pdf",
        },
        null,
        2,
      );
    case UserPropertyDefinitionType.PerformedMany:
      return JSON.stringify(
        [
          {
            event: "exampleEvent",
            timestamp: "2026-01-01T00:00:00.000Z",
            properties: {},
          },
        ],
        null,
        2,
      );
    case UserPropertyDefinitionType.Trait: {
      const hint = definition.path.trim() || name.trim();
      return JSON.stringify(inferExampleFromKey(hint));
    }
    case UserPropertyDefinitionType.Performed: {
      const hint = definition.path.trim() || definition.event.trim() || name.trim();
      return JSON.stringify(inferExampleFromKey(hint));
    }
    case UserPropertyDefinitionType.KeyedPerformed: {
      const hint =
        definition.path.trim() ||
        definition.key.trim() ||
        definition.event.trim() ||
        name.trim();
      return JSON.stringify(inferExampleFromKey(hint));
    }
    case UserPropertyDefinitionType.Group: {
      const leaf = definition.nodes.find(
        (n) => n.type !== UserPropertyDefinitionType.AnyOf,
      );
      if (leaf && "path" in leaf && leaf.path.trim()) {
        return JSON.stringify(inferExampleFromKey(leaf.path.trim()));
      }
      if (leaf && leaf.type === UserPropertyDefinitionType.File) {
        return JSON.stringify(
          {
            name: leaf.name || name || "document.pdf",
            mimeType: "application/pdf",
          },
          null,
          2,
        );
      }
      return JSON.stringify(inferExampleFromKey(name));
    }
  }
}
