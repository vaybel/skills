import { callMCPTool } from "../../client.js";

export type InsightRange = "7d" | "28d";
export type InsightChannel = "all" | "tiktok" | "etsy" | "shopify" | "instagram";
export type InsightSort = "gmv" | "orders" | "views";
export type MetricCoverage = "complete" | "partial" | "unavailable";

export interface InsightKpis {
  orders?: number | null;
  gmv?: number | null;
  gmv_cents?: number | null;
  views?: number | null;
  // Percentage points (e.g. 0.85 means 0.85%, 2.40 means 2.40%).
  cvr?: number | null;
  [key: string]: unknown;
}

export interface ChannelInsightRow {
  key?: string;
  channel?: string;
  name?: string;
  orders?: number | null;
  gmv?: number | null;
  gmv_cents?: number | null;
  views?: number | null;
  impressions?: number | null;
  listings?: number | null;
  cvr?: number | null;
  ctr?: number | null;
  metric_coverage?: MetricCoverage;
  [key: string]: unknown;
}

export interface InsightOverview {
  has_data: boolean;
  range?: InsightRange | string;
  channel?: InsightChannel | string;
  period?: {
    start_date: string;
    end_date: string;
    previous_start_date?: string;
    previous_end_date?: string;
  };
  message?: string;
  // "partial": a channel or day did not report, so the KPIs are a floor.
  metric_coverage?: MetricCoverage;
  delta_unit?: string;
  kpis: InsightKpis;
  deltas: Record<string, unknown>;
  per_channel: ChannelInsightRow[];
  insights: Array<Record<string, unknown>>;
  [key: string]: unknown;
}

export interface DesignPerformanceRow {
  id?: string;
  product_design_id?: string | null;
  design_id?: string;
  title?: string;
  image_url?: string;
  views?: number | null;
  impressions?: number | null;
  orders?: number | null;
  gmv?: number | null;
  gmv_cents?: number | null;
  metric_coverage?: MetricCoverage;
  [key: string]: unknown;
}

export interface DesignPerformanceResponse {
  has_data?: boolean;
  results: DesignPerformanceRow[];
  caveat: string;
  total: number;
  page: number;
  page_size: number;
}

export interface GuidanceSnapshot {
  next_action: {
    key?: string;
    title?: string;
    reason?: string;
    confidence?: number;
    requires_credits?: boolean;
    [key: string]: unknown;
  } | null;
  stage: Record<string, unknown>;
  revenue: Record<string, unknown>;
  streak: Record<string, unknown>;
  [key: string]: unknown;
}

export function getInsightOverview(input: {
  range?: InsightRange | string;
  channel?: InsightChannel | string;
} = {}): Promise<InsightOverview> {
  return callMCPTool<InsightOverview>("insight.get_overview", input);
}

export function listDesignPerformance(input: {
  range?: InsightRange | string;
  sort?: InsightSort | string;
  page?: number;
  page_size?: number;
} = {}): Promise<DesignPerformanceResponse> {
  return callMCPTool<DesignPerformanceResponse>("insight.list_design_performance", input);
}

export function getInsightGuidance(): Promise<GuidanceSnapshot> {
  return callMCPTool<GuidanceSnapshot>("insight.get_guidance");
}
