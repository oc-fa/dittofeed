export interface UserGuideHeading {
  level: number;
  id: string;
  text: string;
}

export interface UserGuideCodeBlock {
  type: "code";
  language: string;
  label: string;
  code: string;
}

export type UserGuideBlock =
  | { type: "divider" }
  | { type: "heading"; level: number; id: string; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | UserGuideCodeBlock
  | { type: "codeGroup"; items: UserGuideCodeBlock[] }
  | { type: "callout"; variant: "note" | "info" | "warning"; text: string }
  | { type: "image"; alt: string; src: string; caption: string }
  | { type: "card"; title: string; href: string; description: string }
  | { type: "accordion"; title: string; blocks: UserGuideBlock[] }
  | { type: "video"; src: string; title: string }
  | { type: "table"; headers: string[]; rows: string[][] };

export interface UserGuidePage {
  slug: string;
  title: string;
  description: string;
  section: string;
  sourceUrl: string;
  headings: UserGuideHeading[];
  blocks: UserGuideBlock[];
}

export type UserGuideNavNode =
  | { type: "page"; slug: string; title: string }
  | { type: "group"; title: string; children: UserGuideNavNode[] };

export interface UserGuideNeighbor {
  slug: string;
  title: string;
}

export interface UserGuideDataset {
  generatedAt: string;
  sourceDocsBaseUrl: string;
  totalPages: number;
  navTree: UserGuideNavNode[];
  pages: UserGuidePage[];
}
