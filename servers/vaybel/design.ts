import { type AsyncWriteOptions, callMCPTool, pollToolUntilDone } from "../../client.js";
import type { GarmentColor } from "./catalog.js";

// An image to design from. `download_url` is a public https link to a PNG or JPEG under
// 20 MB, or the file itself as a `data:image/...;base64,` URL. `file_id` can be any name.
export interface DesignImageInput {
  download_url: string;
  file_id: string;
  mime_type?: string;
  file_name?: string;
}

export interface GenerateDesignInput extends AsyncWriteOptions {
  product_uuid: string;
  prompt: string;
  // A `colors[].variant_group_uuid` from catalog.get_blank. Omit to let Vaybel pick a color.
  variant_group_uuid?: string;
  // Keyword id (`keywords[].id` from trend.get or `id` from trend.list_keywords), never a named trend id.
  trend_match_uuid?: string;
  // A logo or photo to design from. Say in `prompt` how to use it.
  image?: DesignImageInput;
  // "logo" when the image is a logo. Defaults to "photo".
  image_type?: "photo" | "logo";
}

export interface GenerateDesignResponse {
  handle: string;
  task_id?: string;
  status: "pending";
  message?: string;
}

// Set when the request was stopped before any design was made (for example a brand,
// celebrity or character name). No credits are charged.
export interface DesignScreening {
  decision: string;
  category: string;
  message: string;
  question: string | null;
  // Offer these to the user; each prompt runs as a new design.generate.
  alternatives: Array<{ label: string; prompt: string }>;
}

export interface DesignPlacementImage {
  placement: string;
  image_url: string;
}

export type DesignImageView = "product" | "artwork";

export interface DesignStatus {
  status: "pending" | "running" | "complete" | "failed";
  handle?: string;
  task_id?: string;
  resource_id?: string | null;
  done?: boolean;
  design_id: string | null;
  progress: number | null;
  stage: string;
  product_images?: DesignPlacementImage[];
  image_view?: DesignImageView;
  image_url: string | null;
  images?: DesignPlacementImage[];
  url?: string | null;
  error: string;
  screening?: DesignScreening | null;
  // The color the finished design is on. Compare it with the one the user asked for.
  garment_color?: GarmentColor | null;
  // Every color the product can be designed on. Empty until the design is complete.
  garment_color_names?: string[];
  // Pass on to the user: after a color change, the artwork may be hard to see on the new color.
  color_note?: string | null;
  next_action?: Record<string, unknown> | null;
}

export function generateDesign(input: GenerateDesignInput): Promise<GenerateDesignResponse> {
  return callMCPTool<GenerateDesignResponse>("design.generate", input);
}

export function getDesignStatus(
  taskId: string,
  imageView?: DesignImageView,
): Promise<DesignStatus> {
  return callMCPTool<DesignStatus>("design.get_generation", {
    handle: taskId,
    ...(imageView ? { image_view: imageView } : {}),
  });
}

export function waitForDesign(
  taskId: string,
  timeoutSec = 300,
  imageView?: DesignImageView,
): Promise<DesignStatus> {
  return pollToolUntilDone<DesignStatus>(
    "design.get_generation",
    {
      handle: taskId,
      ...(imageView ? { image_view: imageView } : {}),
    },
    timeoutSec,
  );
}

export interface EditDesignInput extends AsyncWriteOptions {
  design_id: string;
  // What to change in the artwork. Leave out to change only the garment color, which is free.
  instruction?: string;
  // A `colors[].variant_group_uuid` from catalog.get_blank. Omit to keep the base design's color.
  variant_group_uuid?: string;
  // An image for this change, such as a logo to add. Say in `instruction` what to do with it.
  image?: DesignImageInput;
  // "logo" when the image is a logo. Defaults to "photo".
  image_type?: "photo" | "logo";
}

// design.edit saves a new design linked to the base; the base is kept.
export function editDesign(input: EditDesignInput): Promise<GenerateDesignResponse> {
  return callMCPTool<GenerateDesignResponse>("design.edit", input);
}

export interface Design {
  id: string;
  url: string;
  title: string;
  type: string;
  generation_status: string;
  generation_stage: string;
  generation_progress: number | null;
  generation_error: string;
  prompt: string;
  catalog_product: { uuid: string; title: string; vaybel_sku: string } | null;
  catalog_variant_group_uuid: string | null;
  garment_color?: GarmentColor | null;
  master_design_uuid: string | null;
  referenced_product_design_uuid: string | null;
  trend_match_uuid: string | null;
  created_at: string;
}

export interface DesignDetail extends Design {
  // The design on the garment, front first. Empty when no preview is saved.
  product_images: DesignPlacementImage[];
  // Raw artwork for each placement.
  images: DesignPlacementImage[];
  image_view: DesignImageView;
}

export interface DesignPage {
  results: Design[];
  total: number;
  page: number;
  page_size: number;
}

export function getDesign(
  designId: string,
  imageView: DesignImageView = "product",
): Promise<DesignDetail> {
  return callMCPTool<DesignDetail>("design.get", { design_id: designId, image_view: imageView });
}

export function listDesigns(
  input: { page?: number; page_size?: number; search?: string } = {},
): Promise<DesignPage> {
  return callMCPTool<DesignPage>("design.list", input);
}

// Earlier edits and colorway siblings of one design, oldest first.
export function getDesignHistory(designId: string): Promise<{ results: Design[] }> {
  return callMCPTool<{ results: Design[] }>("design.get_history", { design_id: designId });
}

export type FeedbackValue = "like" | "dislike" | null;
export type DesignFeedbackReason =
  | "not_what_i_asked"
  | "wrong_style"
  | "low_quality"
  | "text_off"
  | "other";

export interface DesignFeedback {
  feedback: FeedbackValue;
  reason: DesignFeedbackReason | null;
  note: string;
}

// Replaces the caller's earlier rating of the design; `feedback: null` removes it.
export function submitDesignFeedback(input: {
  design_id: string;
  feedback: FeedbackValue;
  reason?: DesignFeedbackReason;
  note?: string;
}): Promise<DesignFeedback> {
  return callMCPTool<DesignFeedback>("design.submit_feedback", input);
}
