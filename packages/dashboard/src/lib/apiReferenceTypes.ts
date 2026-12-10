export interface ApiSchemaNode {
  type?: string;
  format?: string;
  description?: string;
  const?: unknown;
  enum?: unknown[];
  default?: unknown;
  examples?: unknown[];
  required?: string[];
  properties?: Record<string, ApiSchemaNode>;
  items?: ApiSchemaNode;
  anyOf?: ApiSchemaNode[];
  oneOf?: ApiSchemaNode[];
  allOf?: ApiSchemaNode[];
  additionalProperties?: boolean | ApiSchemaNode;
  refName?: string;
}

export interface ApiParameter {
  name: string;
  in: string;
  required: boolean;
  description: string;
  schema: ApiSchemaNode | null;
}

export interface ApiCodeBlock {
  language: string;
  label: string;
  code: string;
}

export interface ApiResponseSpec {
  statusCode: string;
  description: string;
  schema: ApiSchemaNode | null;
}

export interface ApiRequestBodySpec {
  required: boolean;
  contentType: string;
  schema: ApiSchemaNode;
}

export type ApiAuthType =
  | "writeKey"
  | "adminBearer"
  | "segmentSignature"
  | "none";

export interface ApiReferenceEndpoint {
  slug: string;
  sourceUrl: string;
  title: string;
  method: string;
  path: string;
  category: string;
  authType: ApiAuthType;
  description: string;
  prose: string;
  codeBlocks: ApiCodeBlock[];
  parameters: ApiParameter[];
  requestBody: ApiRequestBodySpec | null;
  responses: ApiResponseSpec[];
  exampleBody: string | null;
}

export interface ApiReferenceNavItem {
  slug: string;
  title: string;
  method: string;
  path: string;
  category: string;
}

export interface ApiReferenceDataset {
  generatedAt: string;
  sourceDocsBaseUrl: string;
  totalEndpoints: number;
  endpoints: ApiReferenceEndpoint[];
}
