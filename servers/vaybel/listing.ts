import { type AsyncWriteOptions, callMCPTool, pollToolUntilDone } from "../../client.js";

export type ListingChannel = "tiktok_shop" | "etsy" | "shopify";

export interface CreateListingInput extends AsyncWriteOptions {
  design_id: string;
  channel: ListingChannel | string;
  gender?: "mens" | "womens";
}

export interface ListingTask {
  handle?: string;
  task_id?: string;
  status?: "pending";
  channel: string;
  category: "listing";
  task_type: "create_listing_draft" | "publish_listing_draft" | string;
  message?: string;
}

export interface ListingTaskStatus {
  status: "pending" | "running" | "complete" | "failed" | string;
  handle?: string;
  task_id?: string;
  resource_id?: string | null;
  done?: boolean;
  task_type: string;
  progress: number;
  message: string;
  listing_id: string | null;
  error: string;
}

export interface ListingSizePrice {
  size: string | null;
  // US dollars as text, such as "34.50".
  price: string;
  cost: string | null;
  below_cost: boolean;
  // The size's colors have different prices; `price` is the lowest.
  mixed: boolean;
  // Included on listing.get's draftPrices rows.
  skus?: string[];
}

export interface ListingDetail {
  id: string;
  channel: ListingChannel | "tiktok" | string;
  status: string;
  content?: Record<string, unknown> | null;
  // Set on drafts before publishing: price and cost per size.
  draftPrices?: ListingSizePrice[] | null;
  priceBreakdown?: Record<string, unknown> | null;
  [key: string]: unknown;
}

export interface ListingIndexResponse {
  results: ListingDetail[];
  total_count: number;
}

export function createListing(input: CreateListingInput): Promise<ListingTask> {
  return callMCPTool<ListingTask>("listing.create", input);
}

export function getListing(listingId: string): Promise<ListingDetail> {
  return callMCPTool<ListingDetail>("listing.get", {
    listing_id: listingId,
  });
}

export function listListings(input: {
  design_id?: string;
  channel?: string;
  status?: string;
  page?: number;
  page_size?: number;
} = {}): Promise<ListingIndexResponse> {
  return callMCPTool<ListingIndexResponse>("listing.list", input);
}

export interface UpdateListingResponse {
  ok: boolean;
  updated_fields: string[];
  // Only when prices were changed.
  prices?: ListingSizePrice[];
  // Names the sizes that sell for less than they cost. Pass it on to the user.
  warning?: string;
}

export function updateListing(input: {
  listing_id: string;
  title?: string;
  description?: string;
  tags?: string[];
  // TikTok Shop only - assign a warehouse before listing.publish.
  warehouse_id?: string;
  // Drafts only, in US dollars: one price for every size.
  price?: number;
  // Drafts only, in US dollars by size. Sizes left out take `price`, or keep their own.
  size_prices?: Record<string, number>;
}): Promise<UpdateListingResponse> {
  return callMCPTool<UpdateListingResponse>("listing.update", input);
}

export interface TikTokWarehouse {
  warehouse_id: string;
  name: string;
  region: string;
  status: string;
  is_default: boolean;
}

export function listWarehouses(): Promise<{ warehouses: TikTokWarehouse[] }> {
  return callMCPTool<{ warehouses: TikTokWarehouse[] }>("listing.list_warehouses", {});
}

export function syncWarehouses(): Promise<{ warehouses: TikTokWarehouse[] }> {
  return callMCPTool<{ warehouses: TikTokWarehouse[] }>("listing.sync_warehouses", {});
}

export function regenerateListingField(
  listingId: string,
  field: "title" | "description" | "tags",
): Promise<{ field: string; value: string | string[] }> {
  return callMCPTool<{ field: string; value: string | string[] }>(
    "listing.regenerate_field",
    { listing_id: listingId, field },
  );
}

export function publishListing(
  listingId: string,
  // Shopify only - `live` puts the product on sale; without it the product stays a draft.
  options: AsyncWriteOptions & { live?: boolean } = {},
): Promise<ListingTask> {
  return callMCPTool<ListingTask>("listing.publish", { listing_id: listingId, ...options });
}

export function deleteListing(listingId: string): Promise<{ ok: boolean; channel: string }> {
  return callMCPTool<{ ok: boolean; channel: string }>("listing.delete", {
    listing_id: listingId,
  });
}

export function getListingTaskStatus(taskId: string): Promise<ListingTaskStatus> {
  return callMCPTool<ListingTaskStatus>("listing.get_generation", { handle: taskId });
}

export function waitForListingTask(taskId: string, timeoutSec = 180): Promise<ListingTaskStatus> {
  return pollToolUntilDone<ListingTaskStatus>(
    "listing.get_generation",
    { handle: taskId },
    timeoutSec,
  );
}
