export type Session = {
  authenticated: boolean;
  csrf_token: string | null;
};

export type Capabilities = {
  upstream_reachable: boolean;
  compatible: boolean;
  version: string | null;
  backend: string | null;
  indices: { id: number; name: string }[];
  models: {
    id: number;
    name: string;
    text_encoder_registered: boolean;
    size: number | null;
  }[];
  features: {
    lexical_search: boolean;
    thumbnail_preview: boolean;
    text_preview: boolean;
    visual_search: boolean;
    trash: boolean;
    reconcile: boolean;
    refresh: boolean;
    reason: string | null;
  };
};

export type Facets = {
  mime_types: { mime_type: string; count: number }[];
  tags: { tag: string; count: number }[];
};

export type IndexStatus = {
  pending_reconciliation: number;
  refresh_available: boolean;
};

export type Segment = { id: string; text: string; match: "true" | "false" };

export type SearchItem = {
  ref: string;
  index_id: string;
  name: string;
  display_path: string;
  mime_type: string | null;
  size_bytes: number | null;
  modified_at: string | null;
  snippet: Segment[] | null;
  tags: string[];
  thumbnail_available: boolean;
  archive_member: boolean;
  thumbnail_url: string | null;
  actions: { preview: boolean; download: boolean; trash: boolean };
  /** Why the file cannot be sent to Trash; null when it can. */
  trash_reason?: string | null;
};

export type SearchResponse = {
  items: SearchItem[];
  next_cursor: string | null;
  total: number | null;
  total_relation: "eq" | "unknown";
  warnings: string[];
};

export type Preview =
  | { kind: "image"; thumbnail_url: string }
  | { kind: "text"; content: string };

export type TrashReviewItem = {
  ref: string;
  index_id: string;
  name: string;
  display_path: string;
  size_bytes: number | null;
  eligible: boolean;
  reason: string | null;
  local_path?: string;
};

export type TrashReview = {
  intent_id: string | null;
  expires_at: number | null;
  eligible_count: number;
  eligible_bytes: number;
  items: TrashReviewItem[];
};

export type Operation = {
  operation_id: string;
  status: "prepared" | "committing" | "completed" | "unknown";
  expires_at: number;
  items: {
    ref: string;
    name: string;
    display_path: string;
    local_path: string;
    size_bytes: number | null;
    outcome:
      | "pending"
      | "processing"
      | "trashed"
      | "refused"
      | "failed"
      | "missing"
      | "unknown";
    reason: string | null;
  }[];
};
